import { getSupabaseAdmin } from "@/lib/db/supabase";
import { AI_MODELS } from "@/lib/constants/enums";
import {
  inferTalukaFromLocality,
  normalizeLocality,
  normalizeTaluka,
} from "@/lib/constants/nanded";
import { isInformationRequest, planAutoResolution } from "@/lib/engines/auto-resolution";
import { deliverCitizenMessages } from "@/lib/services/citizen-delivery";
import { reportedImpact } from "@/lib/engines/impact";
import { evaluateDeterministicPolicy } from "@/lib/engines/policy";
import {
  buildDeterministicCall2Fallback,
  GeminiAnalysisError,
  embedText768,
  runGeminiCall1,
  runGeminiCall2,
} from "@/lib/ai/gemini";
import { runPreLlmSafetyScreen } from "@/lib/ai/safety";
import { retrieveSimilarCases, type SimilarCaseResult } from "@/lib/engines/rag";
import {
  evaluateAndLinkDuplicates,
  type DuplicateEngineResult,
} from "@/lib/engines/duplicates";
import { computeDepartmentSlaRisk } from "@/lib/engines/sla";
import { flagInjection, hasInjectionFlag } from "@/lib/ai/injection-log";
import { activeLocalRule } from "@/lib/policy-pack/active";
import { dispatchOutboxItem } from "@/lib/webhooks/outbox";
import { withTracedSpan } from "@/lib/telemetry/langfuse";
import type { CategoryMasterRow, DepartmentRow, GrievanceRow } from "@/lib/db/types";
import type { AnalyzeGrievanceResponse, SlaAssessmentDto } from "@/lib/schemas";

// If Call 1 (and the vector tools) already consumed most of the budget, skip
// the optional narrative call and use the deterministic narrator instead.
const CALL_2_SKIP_AFTER_MS = 7_000;

export async function analyzeGrievancePipeline(params: {
  grievanceId: string;
  claim: string;
  citizenCategory?: string | null;
  simulation?: string | null;
  requestOrigin?: string | null;
  /** Runs after the decision is saved and before any automatic answer. */
  onCommitted?: () => Promise<void>;
}): Promise<AnalyzeGrievanceResponse> {
  const analysisStartedAt = Date.now();
  const supabase = getSupabaseAdmin();

  const { data: grvData, error: grvErr } = await supabase
    .from("grievances")
    .select("*")
    .eq("grievance_id", params.grievanceId)
    .maybeSingle();

  if (grvErr) {
    throw new Error(`Failed loading grievance ${params.grievanceId}: ${grvErr.message}`);
  }
  if (!grvData) {
    throw new Error(`NOT_FOUND:${params.grievanceId}`);
  }

  const grievance = grvData as GrievanceRow;

  const [{ data: catsData, error: catsErr }, { data: deptsData, error: deptsErr }] =
    await Promise.all([
      supabase.from("category_master").select("*").order("category_id"),
      supabase.from("departments").select("*").order("department_id"),
    ]);

  if (catsErr || deptsErr) {
    throw new Error(`Failed loading master tables: ${catsErr?.message ?? deptsErr?.message}`);
  }

  const categories = (catsData ?? []) as CategoryMasterRow[];
  const departments = (deptsData ?? []) as DepartmentRow[];
  const categoryMap = new Map(categories.map((c) => [c.category_id, c]));
  const selected = categoryMap.get(params.citizenCategory ?? "");
  const deptMap = new Map(departments.map((d) => [d.department_id, d]));

  // Stage 1: Deterministic Pre-LLM Safety Screen
  const preScreen = runPreLlmSafetyScreen(
    [
      grievance.complaint_text,
      grievance.broad_location_taluka,
      grievance.broad_location_locality,
    ]
      .filter(Boolean)
      .join(" ")
  );

  const { result } = await withTracedSpan(
    {
      name: "nivaran.grievance.analyze",
      observationType: "chain",
      sessionId: grievance.grievance_id,
      attributes: {
        "langfuse.trace.name": "nivaran_grievance_analyze",
        "nivaran.grievance_id": grievance.grievance_id,
        "nivaran.pre_screen_sensitive": preScreen.pre_screen_sensitive,
        "nivaran.prompt_injection_detected": preScreen.prompt_injection_detected,
      },
      input: {
        grievance_id: grievance.grievance_id,
      },
    },
    async (rootSpan): Promise<AnalyzeGrievanceResponse> => {
      const traceId = rootSpan.isRecording() ? rootSpan.spanContext().traceId : null;

      await flagInjection(supabase, grievance.grievance_id, "complaint", [
        grievance.complaint_text,
        grievance.broad_location_taluka,
        grievance.broad_location_locality,
      ]);
      // Also true when a follow-up reply or comment on this report was flagged earlier.
      const injected =
        preScreen.prompt_injection_detected ||
        (await hasInjectionFlag(supabase, grievance.grievance_id));

      if (params.simulation) {
        const { error } = await supabase
          .from("action_logs")
          .insert({
            grievance_id: grievance.grievance_id,
            actor: "HUMAN_OFFICER",
            action: "DEMO_" + params.simulation.toUpperCase(),
            arguments: {},
            result: { simulated: true },
          });
        if (error) throw new Error("Demo audit unavailable");
      }
      // Stage 2: Gemini Call 1 (Extract & Triage)
      let call1Output;
      let extractionAttempts = 0;
      let modelUsed: string = AI_MODELS.PRIMARY;
      try {
        const call1Res = await withTracedSpan(
          {
            name: "gemini.call_1.extract_triage",
            observationType: "generation",
            attributes: {
              "langfuse.observation.model.name": AI_MODELS.PRIMARY,
            },
            input: {
              grievance_id: grievance.grievance_id,
              pre_screen_sensitive: preScreen.pre_screen_sensitive,
            },
          },
          async (span) => {
            if (params.simulation === "offline")
              throw new GeminiAnalysisError("DEMO_OFFLINE", "Simulated outage");
            if (params.simulation === "invalid") {
              const { geminiCall1OutputSchema } = await import("@/lib/schemas/grievance");
              if (!geminiCall1OutputSchema.safeParse({ category_id: "missing" }).success)
                throw new GeminiAnalysisError("DEMO_INVALID", "Simulated invalid output");
            }
            const res = await runGeminiCall1({
              normalizedText: grievance.complaint_text.normalize("NFKC"),
              categories,
              talukaHint: grievance.broad_location_taluka,
              localityHint: grievance.broad_location_locality,
            });
            span.setAttribute("langfuse.observation.model.name", res.modelUsed);
            span.setAttribute(
              "langfuse.observation.output",
              JSON.stringify({
                agent: "Intake Agent",
                // Protected reports never put their wording into a trace.
                summary: preScreen.pre_screen_sensitive || grievance.sensitive || res.output.sensitive_signals.length ||
                  categoryMap.get(res.output.category_id)?.identity_hiding ? "[protected]" : res.output.summary_en,
                confidence: res.output.confidence,
                category_id: res.output.category_id,
                language: res.output.language,
                urgency_candidate: res.output.urgency_candidate,
                attempts: res.attempts,
              })
            );
            return res;
          }
        );
        call1Output = call1Res.result.output;
        extractionAttempts = call1Res.result.attempts;
        modelUsed = call1Res.result.modelUsed;
      } catch (err) {
        const reasonMsg =
          err instanceof GeminiAnalysisError ? err.code : "PROVIDER_UNAVAILABLE";
        const failedSensitive = !!selected?.sensitive || !!selected?.identity_hiding || grievance.sensitive || preScreen.pre_screen_sensitive;
        const { error: failureError } = await supabase
          .from("grievances")
          .update({
            analysis_claim: null,
            decision_evidence: {
              failure: reasonMsg,
              duration_ms: Date.now() - analysisStartedAt,
            },
            workflow_stage: "FAILED_ANALYSIS",
            sensitive: failedSensitive,
            identity_hiding: true,
            priority: failedSensitive ? "CRITICAL" : grievance.priority,
            trace_id: traceId,
          })
          .eq("grievance_id", grievance.grievance_id)
          .eq("analysis_claim", params.claim)
          .eq("workflow_stage", "ANALYZING")
          .select("grievance_id")
          .single();
        if (failureError) throw new Error("Analysis claim expired");

        await supabase.from("action_logs").insert({
          grievance_id: grievance.grievance_id,
          actor: "AI_SYSTEM",
          action: "AI_ANALYSIS_FAILED",
          arguments: { pre_screen_sensitive: failedSensitive },
          result: {
            actor: "AI_SYSTEM", model: modelUsed, confidence: null, timestamp: new Date().toISOString(),
            reasoning: `Analysis failed (${reasonMsg}); queued for manual triage.`,
            workflow_stage: "FAILED_ANALYSIS", error: reasonMsg,
          },
        });

        rootSpan.setAttribute(
          "langfuse.observation.output",
          JSON.stringify({ workflow_stage: "FAILED_ANALYSIS", error: reasonMsg })
        );

        return {
          grievance_id: grievance.grievance_id,
          status: grievance.status,
          workflow_stage: "FAILED_ANALYSIS",
          category_id: null,
          category: null,
          subcategory: null,
          department_id: null,
          department_name: null,
          priority: failedSensitive ? "CRITICAL" : grievance.priority,
          sla_days: null,
          sensitive: failedSensitive,
          identity_hiding: true,
          language: grievance.language as AnalyzeGrievanceResponse["language"],
          summary_en: null,
          citizen_ack: "Your grievance is safely saved and queued for manual officer triage.",
          officer_rationale: `Automated analysis failed (${reasonMsg}); complaint preserved for officer review.`,
          missing_fields: [],
          normalized_taluka: normalizeTaluka(grievance.broad_location_taluka),
          normalized_locality: normalizeLocality(grievance.broad_location_locality),
          similar_cases: [],
          duplicate_candidates: [],
          recurrence_90d_count: 0,
          sla_assessment: null,
          trace_id: traceId,
          incident_id: null,
        };
      }

      // Stage 3: Deterministic Category Master lookup & Location normalization
      const inferredCategory =
        call1Output.category_id === "UNCLASSIFIED"
          ? null
          : (categoryMap.get(call1Output.category_id) ?? null);

      const chosenCategory = selected ?? inferredCategory;
      const categoryConflict = !!selected && selected.category_id !== inferredCategory?.category_id;
      const protectEither = !!inferredCategory?.sensitive || !!inferredCategory?.identity_hiding;
      const rawLocality = grievance.broad_location_locality ?? call1Output.locality_extracted;
      const normalizedLocality = normalizeLocality(rawLocality);
      const rawTaluka =
        grievance.broad_location_taluka ??
        call1Output.taluka_extracted ??
        inferTalukaFromLocality(normalizedLocality);
      const normalizedTaluka = normalizeTaluka(rawTaluka);

      const localRule = chosenCategory && normalizedTaluka
        ? await activeLocalRule(supabase, chosenCategory.category_id, normalizedTaluka)
        : null;
      const mappedCategory = chosenCategory && localRule
        ? { ...chosenCategory, responsible_department_id: localRule.departmentId, sla_days: localRule.slaDays }
        : chosenCategory;

      const initialPolicy = evaluateDeterministicPolicy({
        categoryRow: mappedCategory, categoryConflict,
        injectionDetected: injected,
        preScreenSensitive:
          protectEither || grievance.sensitive ||
          preScreen.pre_screen_sensitive ||
          call1Output.sensitive_signals.length > 0,
        preScreenSignals: preScreen.signals,
        llmUrgencyCandidate: call1Output.urgency_candidate,
        llmConfidence: call1Output.confidence,
        localReview: localRule?.requireReview,
      });

      // Stage 4: Embedding + pgvector RAG + Duplicate Engine + SLA Engine
      let embeddingVector: number[] | null = null;
      let similarCases: SimilarCaseResult[] = [];
      let duplicateResult: DuplicateEngineResult = {
        candidates: [],
        recurrence_90d_count: 0,
        incident_id: null,
        has_high_confidence_duplicate: false,
      };
      let vectorsAvailable = false;
      let slaAssessment: SlaAssessmentDto | null = null;

      const embeddingInput = [
        initialPolicy.category,
        initialPolicy.subcategory,
        normalizedLocality,
        normalizedTaluka,
        initialPolicy.identity_hiding ? "" : call1Output.summary_en,
        initialPolicy.identity_hiding ? "" : grievance.complaint_text,
      ]
        .filter((v): v is string => Boolean(v && v.trim().length > 0))
        .join(" | ");

      try {
        const embedRes = await withTracedSpan(
          {
            name: "gemini.embedding_768d",
            observationType: "span",
            attributes: { "langfuse.observation.model.name": AI_MODELS.EMBEDDING },
          },
          async () => embedText768(embeddingInput)
        );
        embeddingVector = embedRes.result;

        const [ragRes, dupRes, slaRes] = await Promise.all([
          withTracedSpan(
            {
              name: "tool.pgvector_rag",
              observationType: "tool",
              attributes: { include_sensitive: false, top_k: 5 },
            },
            async span => {
              const value=await retrieveSimilarCases({
                embedding: embeddingVector!,
                excludeGrievanceId: grievance.grievance_id,
                matchCount: 5,
              });
              span.setAttribute("langfuse.observation.output",JSON.stringify({matches:initialPolicy.identity_hiding?[]:value.map(c=>({id:c.grievance_id,similarity:c.similarity}))}));
              return value;
            }
          ),
          withTracedSpan(
            {
              name: "tool.duplicate_engine",
              observationType: "tool",
              attributes: {
                category_id: initialPolicy.category_id ?? "UNCLASSIFIED",
              },
            },
            async span => {
              const value=await evaluateAndLinkDuplicates({
                grievanceId: grievance.grievance_id,
                categoryId: initialPolicy.category_id,
                embedding: embeddingVector!,
                normalizedTaluka,
                normalizedLocality,
                submissionDate: grievance.submission_date,
                sensitive: initialPolicy.sensitive,
              });
              span.setAttribute("langfuse.observation.output",JSON.stringify({candidates:value.candidates.length,recurrence:value.recurrence_90d_count}));
              return value;
            }
          ),
          withTracedSpan(
            {
              name: "tool.sla_risk",
              observationType: "tool",
              attributes: {
                department_id: initialPolicy.department_id ?? "NONE",
              },
            },
            async span => {
              const value=await computeDepartmentSlaRisk(initialPolicy.department_id, initialPolicy.sla_days);
              span.setAttribute("langfuse.observation.output",JSON.stringify({band:value?.risk_band,sample:value?.resolved_sample_size}));
              return value;
            }
          ),
        ]);

        // An old case's text is data too: flagged resolutions never reach the model.
        similarCases = await Promise.all(
          ragRes.result.map(async (c) => {
            const signals = await flagInjection(supabase, grievance.grievance_id, "retrieved_case", [c.resolution], c.grievance_id);
            return signals.length ? { ...c, resolution: undefined } : c;
          }),
        );
        duplicateResult = dupRes.result;
        slaAssessment = slaRes.result;
        vectorsAvailable = true;
      } catch (err) {
        await supabase.from("action_logs").insert({
          grievance_id: grievance.grievance_id,
          actor: "AI_SYSTEM",
          action: "VECTOR_ENGINE_DEGRADED",
          arguments: {},
          result: {
            actor: "AI_SYSTEM", model: AI_MODELS.EMBEDDING, confidence: null, timestamp: new Date().toISOString(),
            reasoning: "Similarity checks unavailable; officer confirmation required.",
            warning: err instanceof Error ? err.message : "Vector search degraded",
          },
        });
      }

      const impact = reportedImpact(grievance.complaint_text);
      // Stage 5: Final Deterministic Action Gate
      const {result: finalPolicy} = await withTracedSpan({
        name: "policy.master_gate", observationType: "tool",
      }, async span => {
        const decision = evaluateDeterministicPolicy({
        categoryRow: mappedCategory, categoryConflict,
        injectionDetected: injected,
        preScreenSensitive:
          protectEither || grievance.sensitive ||
          preScreen.pre_screen_sensitive ||
          call1Output.sensitive_signals.length > 0,
        preScreenSignals: preScreen.signals,
        llmUrgencyCandidate: call1Output.urgency_candidate,
        llmConfidence: call1Output.confidence,
        impact, recurrence:duplicateResult.recurrence_90d_count,
        localReview: localRule?.requireReview,
        vectorUnavailable: !vectorsAvailable,
        // Two people asking the same question are not one duplicated complaint.
        hasHighConfidenceDuplicate: duplicateResult.has_high_confidence_duplicate &&
          !isInformationRequest(grievance.complaint_text, call1Output.information_request),
      });

        span.setAttribute("langfuse.observation.input", JSON.stringify({
          from: "Intake Agent", to: "Policy Agent", category: call1Output.category_id,
          confidence: call1Output.confidence, urgency: call1Output.urgency_candidate,
          retrieved_cases: decision.identity_hiding ? [] : similarCases.map(c=>({id:c.grievance_id,similarity:c.similarity})),
          duplicate_candidates: duplicateResult.candidates.length,
        }));
        span.setAttribute("langfuse.observation.output", JSON.stringify({
          agent: "Policy Agent", reasons: decision.reasons,
          category: decision.category_id, stage: decision.workflow_stage,
          confidence: call1Output.confidence, protected: decision.identity_hiding,
          evidence: decision.identity_hiding ? [] : similarCases.map(c=>c.grievance_id),
          rules: decision.rule_ids, priority:decision.priority, eligible:decision.resolution_eligible,
        }));
        return decision;
      });

      const dueAt =
        finalPolicy.sla_days !== null
          ? new Date(
              new Date(grievance.created_at || grievance.submission_date).getTime() +
                finalPolicy.sla_days * 86_400_000
            ).toISOString()
          : null;

      const deptRow = finalPolicy.department_id
        ? (deptMap.get(finalPolicy.department_id) ?? null)
        : null;

      // Stage 6 starts here and runs concurrently with the DB persist/assign
      // below; it only needs the deterministic policy result, not the writes.
      const call2Params = {
        grievanceId: grievance.grievance_id,
        language: call1Output.language,
        summaryEn: call1Output.summary_en,
        categoryId: finalPolicy.category_id,
        categoryName: finalPolicy.category,
        subcategory: finalPolicy.subcategory,
        departmentId: finalPolicy.department_id,
        departmentName: deptRow?.department_name ?? null,
        slaDays: finalPolicy.sla_days,
        workflowStage: finalPolicy.workflow_stage,
        status: "Submitted" as const,
        sensitive: finalPolicy.sensitive,
        identityHiding: finalPolicy.identity_hiding,
        policyReasons: finalPolicy.reasons,
        similarCaseIds: finalPolicy.identity_hiding ? [] : similarCases.map((s) => s.grievance_id),
        precedents: finalPolicy.identity_hiding ? [] : similarCases.flatMap(s=>s.category_id===finalPolicy.category_id && s.resolution?[{id:s.grievance_id, intervention:s.resolution}]:[]),
        duplicateCandidateIds: duplicateResult.candidates.map((c) => c.grievance_id),
        recurrence90dCount: duplicateResult.recurrence_90d_count,
        slaAssessment,
      };

      const call2Promise =
        extractionAttempts >= 2 ||
        finalPolicy.identity_hiding ||
        injected ||
        Date.now() - analysisStartedAt > (process.env.RESOLUTION_TRAINING==='local'?20000:CALL_2_SKIP_AFTER_MS)
          ? Promise.resolve({
              result: {
                output: buildDeterministicCall2Fallback(call2Params),
                modelUsed: "deterministic-fallback",
                fallbackUsed: true,attempts:0,
                reason:finalPolicy.identity_hiding?"PROTECTED":injected?"UNTRUSTED":extractionAttempts>=2?"EXTRACTION_RETRY":"TIME_BUDGET",
              },
              traceId,
            })
          : withTracedSpan(
              {
                name: "gemini.call_2.grounded_narrate",
                observationType: "generation",
                attributes: {
                  "langfuse.observation.model.name": AI_MODELS.PRIMARY,
                },
              },
              async (span) => {
                const res = await runGeminiCall2(call2Params);
                span.setAttribute("langfuse.observation.model.name", res.modelUsed);
                span.setAttribute(
                  "langfuse.observation.output",
                  JSON.stringify({
                    fallback_used: res.fallbackUsed,
                    generated: !res.fallbackUsed,
                    reason:res.reason,attempts:res.attempts,
                  })
                );
                return res;
              }
            );

      const reference=finalPolicy.resolution_eligible && !finalPolicy.identity_hiding
        ? similarCases.find(c=>c.category_id===finalPolicy.category_id && c.resolution && c.similarity>=0.65)
        : undefined;
      const proposal=reference?{id:reference.grievance_id,similarity:reference.similarity,
        intervention:reference.resolution,department:finalPolicy.department_id,requires_verification:true}:null;
      const call2Res = await call2Promise;
      const plan = planAutoResolution({
        decision: finalPolicy,
        confidence: call1Output.confidence,
        text: grievance.complaint_text,
        language: call1Output.language,
        departmentName: deptRow?.department_name ?? null,
        informationRequest: call1Output.information_request,
      });
      const reasoning = [...finalPolicy.reasons, plan.reasoning].join(" ");
      const { data: tx, error: txError } = await supabase.rpc("finish_analysis", {
        p_id: grievance.grievance_id,
        p_claim: params.claim,
        p_department: finalPolicy.department_id,
        p_fields: {
          category_id: finalPolicy.category_id,
          category: finalPolicy.category,
          subcategory: finalPolicy.subcategory,
          department_id:
            finalPolicy.workflow_stage === "AUTO_ASSIGNED" ? finalPolicy.department_id : null,
          broad_location_taluka: grievance.broad_location_taluka ?? normalizedTaluka,
          broad_location_locality: grievance.broad_location_locality ?? normalizedLocality,
          normalized_taluka: normalizedTaluka,
          normalized_locality: normalizedLocality,
          workflow_stage: finalPolicy.workflow_stage,
          priority: finalPolicy.priority,
          sla_days: finalPolicy.sla_days,
          due_at: dueAt,
          sensitive: finalPolicy.sensitive,
          identity_hiding: finalPolicy.identity_hiding,
          ai_auto_closed: false,
          resolution_actor: "NOT_RESOLVED",
          language: call1Output.language,
          summary_en: call1Output.summary_en,
          missing_fields: call1Output.missing_fields,
          ...(embeddingVector
            ? {
                embedding: `[${embeddingVector.join(",")}]`,
                embedding_model: AI_MODELS.EMBEDDING,
              }
            : { embedding: null, embedding_model: null }),
          trace_id: traceId,
          decision_evidence: {
            category_id: finalPolicy.category_id,
            workflow_stage: finalPolicy.workflow_stage,
            department_id: finalPolicy.department_id,
            reasons: finalPolicy.reasons,
            citizen_category: selected?.category_id ?? null,
            model_category: inferredCategory?.category_id ?? null,
            policy_rule_ids: finalPolicy.rule_ids,
            resolution_eligible:finalPolicy.resolution_eligible,
            reported_impact: finalPolicy.identity_hiding ? null : impact,
            proposal,
            precedents:call2Params.precedents,
            retrieval:finalPolicy.identity_hiding?[]:similarCases.map(c=>({id:c.grievance_id,similarity:c.similarity})),
            urgency:call1Output.urgency_candidate,
            model: modelUsed,
            reasoning,
            confidence: call1Output.confidence,
            sentiment: call1Output.sentiment ?? "UNKNOWN",
            extraction_attempts: extractionAttempts,
            fallback: call2Res.result.fallbackUsed,
            narration_reason:call2Res.result.reason,narration_attempts:call2Res.result.attempts,
            simulation: params.simulation ?? null,
            recurrence: vectorsAvailable ? duplicateResult.recurrence_90d_count : null,
            duplicate_candidates: finalPolicy.identity_hiding ? [] : duplicateResult.candidates.map((c) => c.grievance_id),
            duration_ms: Date.now() - analysisStartedAt,
            safety: preScreen.signals,
            injection: injected,
          },
          officer_rationale: call2Res.result.output.officer_rationale,
          citizen_ack: call2Res.result.output.citizen_ack,
        },
      });
      if (txError || !tx) throw new Error("Analysis commit failed");
      if (tx.outbox_id) {
        await dispatchOutboxItem({
          outboxId: tx.outbox_id,
          origin: params.requestOrigin,
          simulateFailure: params.simulation === "notification",
        });
      }
      await params.onCommitted?.();

      const { result: resolved } = await withTracedSpan(
        { name: "decision.auto_resolve_or_human_queue", observationType: "tool" },
        async (span) => {
          let applied = false;
          let outboxId: string | null = null;
          if (plan.eligible) {
            const { data, error } = await supabase.rpc("auto_resolve_case", {
              p_id: grievance.grievance_id,
              p_answer: plan.answer,
              p_audit: { model: modelUsed, confidence: call1Output.confidence, reasoning },
            });
            // A failed answer leaves the case assigned, which is the safe outcome.
            if (!error) {
              applied = data?.resolved === true;
              outboxId = data?.outbox_id ?? null;
            }
          }
          span.setAttribute("langfuse.observation.output", JSON.stringify({
            decision: applied ? "AUTO_RESOLVED_AWAITING_CITIZEN"
              : finalPolicy.workflow_stage === "AUTO_ASSIGNED" ? "ASSIGNED_TO_DEPARTMENT" : "HUMAN_QUEUE",
            why: plan.eligible && !applied ? "The database guard held the case for a person." : plan.reasoning,
          }));
          if (outboxId) await dispatchOutboxItem({ outboxId, origin: params.requestOrigin });
          return applied;
        },
      );

      await withTracedSpan(
        { name: "action.citizen_notification", observationType: "tool" },
        async (span) => {
          await deliverCitizenMessages();
          const { data } = await supabase
            .from("citizen_messages")
            .select("channel,kind,status")
            .eq("report", grievance.grievance_id);
          span.setAttribute("langfuse.observation.output", JSON.stringify({ sent: data ?? [] }));
        },
      );

      const finalResponse: AnalyzeGrievanceResponse = {
        grievance_id: grievance.grievance_id,
        status: resolved ? "Resolved" : "Submitted",
        workflow_stage: finalPolicy.workflow_stage,
        category_id: finalPolicy.category_id,
        category: finalPolicy.category,
        subcategory: finalPolicy.subcategory,
        department_id: finalPolicy.department_id,
        department_name: deptRow?.department_name ?? null,
        priority: finalPolicy.priority,
        sla_days: finalPolicy.sla_days,
        sensitive: finalPolicy.sensitive,
        identity_hiding: finalPolicy.identity_hiding,
        language: call1Output.language,
        summary_en: call1Output.summary_en,
        citizen_ack: resolved && plan.eligible ? plan.answer : call2Res.result.output.citizen_ack,
        officer_rationale: call2Res.result.output.officer_rationale,
        missing_fields: call1Output.missing_fields,
        normalized_taluka: normalizedTaluka,
        normalized_locality: normalizedLocality,
        similar_cases: similarCases,
        duplicate_candidates: duplicateResult.candidates,
        recurrence_90d_count: duplicateResult.recurrence_90d_count,
        sla_assessment: slaAssessment,
        trace_id: traceId,
        incident_id: duplicateResult.incident_id,
      };

      rootSpan.setAttribute(
        "langfuse.observation.output",
        JSON.stringify({
          grievance_id: finalResponse.grievance_id,
          workflow_stage: finalResponse.workflow_stage,
          category_id: finalResponse.category_id,
          department_id: finalResponse.department_id,
          sensitive: finalResponse.sensitive,
          identity_hiding: finalResponse.identity_hiding,
          sla_band: slaAssessment?.risk_band ?? null,
          incident_id: finalResponse.incident_id,
        })
      );

      return finalResponse;
    }
  );

  return result;
}
