import { getSupabaseAdmin } from "@/lib/db/supabase";
import { AI_MODELS, REDACTED_COMPLAINT_PLACEHOLDER } from "@/lib/constants/enums";
import {
  inferTalukaFromLocality,
  normalizeLocality,
  normalizeTaluka,
} from "@/lib/constants/nanded";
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
import { dispatchOutboxItem } from "@/lib/webhooks/outbox";
import { redactPiiText, withTracedSpan } from "@/lib/telemetry/langfuse";
import type {
  AssignTxRow,
  CategoryMasterRow,
  DepartmentRow,
  GrievanceRow,
} from "@/lib/db/types";
import type { AnalyzeGrievanceResponse, SlaAssessmentDto } from "@/lib/schemas";

// If Call 1 (and the vector tools) already consumed most of the budget, skip
// the optional narrative call and use the deterministic narrator instead.
const CALL_2_SKIP_AFTER_MS = 7_000;

export async function analyzeGrievancePipeline(params: {
  grievanceId: string;
  requestOrigin?: string | null;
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
    throw new Error(
      `Failed loading master tables: ${catsErr?.message ?? deptsErr?.message}`
    );
  }

  const categories = (catsData ?? []) as CategoryMasterRow[];
  const departments = (deptsData ?? []) as DepartmentRow[];
  const categoryMap = new Map(categories.map((c) => [c.category_id, c]));
  const deptMap = new Map(departments.map((d) => [d.department_id, d]));

  await supabase
    .from("grievances")
    .update({ workflow_stage: "ANALYZING" })
    .eq("grievance_id", grievance.grievance_id);

  // Stage 1: Deterministic Pre-LLM Safety Screen
  const preScreen = runPreLlmSafetyScreen(grievance.complaint_text);

  const { result } = await withTracedSpan(
    {
      name: "nivaran.grievance.analyze",
      observationType: "chain",
      attributes: {
        "langfuse.trace.name": "nivaran_grievance_analyze",
        "nivaran.grievance_id": grievance.grievance_id,
        "nivaran.pre_screen_sensitive": preScreen.pre_screen_sensitive,
        "nivaran.prompt_injection_detected": preScreen.prompt_injection_detected,
      },
      input: {
        grievance_id: grievance.grievance_id,
        taluka: grievance.broad_location_taluka,
        locality: grievance.broad_location_locality,
        complaint_preview: preScreen.pre_screen_sensitive
          ? REDACTED_COMPLAINT_PLACEHOLDER
          : redactPiiText(preScreen.normalized_text).slice(0, 280),
      },
    },
    async (rootSpan): Promise<AnalyzeGrievanceResponse> => {
      const traceId = rootSpan.spanContext().traceId;

      if (preScreen.prompt_injection_detected) {
        await supabase.from("action_logs").insert({
          grievance_id: grievance.grievance_id,
          actor: "SAFETY_GATE",
          action: "PROMPT_INJECTION_BLOCKED",
          arguments: { injection_signals: preScreen.injection_signals },
          result: { status_preserved: "Submitted" },
        });
      }

      // Stage 2: Gemini Call 1 (Extract & Triage)
      let call1Output;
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
            const res = await runGeminiCall1({
              normalizedText: preScreen.normalized_text,
              categories,
              talukaHint: grievance.broad_location_taluka,
              localityHint: grievance.broad_location_locality,
            });
            span.setAttribute("langfuse.observation.model.name", res.modelUsed);
            span.setAttribute(
              "langfuse.observation.output",
              JSON.stringify({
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
      } catch (err) {
        const reasonMsg =
          err instanceof GeminiAnalysisError
            ? err.message
            : err instanceof Error
              ? err.message
              : "Gemini Call 1 failed";

        const failedSensitive = preScreen.pre_screen_sensitive;
        await supabase
          .from("grievances")
          .update({
            workflow_stage: "FAILED_ANALYSIS",
            sensitive: failedSensitive,
            identity_hiding: failedSensitive,
            priority: failedSensitive ? "CRITICAL" : grievance.priority,
            trace_id: traceId,
          })
          .eq("grievance_id", grievance.grievance_id);

        await supabase.from("action_logs").insert({
          grievance_id: grievance.grievance_id,
          actor: "AI_ORCHESTRATOR",
          action: "AI_ANALYSIS_FAILED",
          arguments: { pre_screen_sensitive: failedSensitive },
          result: { workflow_stage: "FAILED_ANALYSIS", error: reasonMsg },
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
          identity_hiding: failedSensitive,
          language: grievance.language as AnalyzeGrievanceResponse["language"],
          summary_en: null,
          citizen_ack:
            "Your grievance is safely saved and queued for manual officer triage.",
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
      const mappedCategory =
        call1Output.category_id === "UNCLASSIFIED"
          ? null
          : (categoryMap.get(call1Output.category_id) ?? null);

      const rawLocality =
        grievance.broad_location_locality ?? call1Output.locality_extracted;
      const normalizedLocality = normalizeLocality(rawLocality);
      const rawTaluka =
        grievance.broad_location_taluka ??
        call1Output.taluka_extracted ??
        inferTalukaFromLocality(normalizedLocality);
      const normalizedTaluka = normalizeTaluka(rawTaluka);

      const initialPolicy = evaluateDeterministicPolicy({
        categoryRow: mappedCategory,
        preScreenSensitive: preScreen.pre_screen_sensitive,
        preScreenSignals: preScreen.signals,
        llmUrgencyCandidate: call1Output.urgency_candidate,
        llmConfidence: call1Output.confidence,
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
      let slaAssessment: SlaAssessmentDto | null = null;

      const embeddingInput = [
        initialPolicy.category,
        initialPolicy.subcategory,
        normalizedLocality,
        normalizedTaluka,
        call1Output.summary_en,
        initialPolicy.identity_hiding ? "" : preScreen.normalized_text,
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
            async () =>
              retrieveSimilarCases({
                embedding: embeddingVector!,
                excludeGrievanceId: grievance.grievance_id,
                matchCount: 5,
              })
          ),
          withTracedSpan(
            {
              name: "tool.duplicate_engine",
              observationType: "tool",
              attributes: {
                category_id: initialPolicy.category_id ?? "UNCLASSIFIED",
              },
            },
            async () =>
              evaluateAndLinkDuplicates({
                grievanceId: grievance.grievance_id,
                categoryId: initialPolicy.category_id,
                embedding: embeddingVector!,
                normalizedTaluka,
                normalizedLocality,
                submissionDate: grievance.submission_date,
                sensitive: initialPolicy.sensitive,
              })
          ),
          withTracedSpan(
            {
              name: "tool.sla_risk",
              observationType: "tool",
              attributes: {
                department_id: initialPolicy.department_id ?? "NONE",
              },
            },
            async () =>
              computeDepartmentSlaRisk(
                initialPolicy.department_id,
                initialPolicy.sla_days
              )
          ),
        ]);

        similarCases = ragRes.result;
        duplicateResult = dupRes.result;
        slaAssessment = slaRes.result;
      } catch (err) {
        await supabase.from("action_logs").insert({
          grievance_id: grievance.grievance_id,
          actor: "AI_ORCHESTRATOR",
          action: "VECTOR_ENGINE_DEGRADED",
          arguments: {},
          result: {
            warning: err instanceof Error ? err.message : "Vector search degraded",
          },
        });
      }

      // Stage 5: Final Deterministic Action Gate
      const finalPolicy = evaluateDeterministicPolicy({
        categoryRow: mappedCategory,
        preScreenSensitive: preScreen.pre_screen_sensitive,
        preScreenSignals: preScreen.signals,
        llmUrgencyCandidate: call1Output.urgency_candidate,
        llmConfidence: call1Output.confidence,
        hasHighConfidenceDuplicate: duplicateResult.has_high_confidence_duplicate,
      });

      const dueAt =
        finalPolicy.sla_days !== null
          ? new Date(
              new Date(`${grievance.submission_date.slice(0, 10)}T00:00:00.000Z`).getTime() +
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
        similarCaseIds: similarCases.map((s) => s.grievance_id),
        duplicateCandidateIds: duplicateResult.candidates.map(
          (c) => c.grievance_id
        ),
        recurrence90dCount: duplicateResult.recurrence_90d_count,
        slaAssessment,
      };

      const call2Promise =
        Date.now() - analysisStartedAt > CALL_2_SKIP_AFTER_MS
          ? Promise.resolve({
              result: {
                output: buildDeterministicCall2Fallback(call2Params),
                modelUsed: "deterministic-fallback",
                fallbackUsed: true,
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
                span.setAttribute(
                  "langfuse.observation.model.name",
                  res.modelUsed
                );
                span.setAttribute(
                  "langfuse.observation.output",
                  JSON.stringify({
                    fallback_used: res.fallbackUsed,
                    officer_rationale: res.output.officer_rationale,
                  })
                );
                return res;
              }
            );

      // Persist all classification, policy, normalized location, and vector fields first
      const { error: updErr } = await supabase
        .from("grievances")
        .update({
          category_id: finalPolicy.category_id,
          category: finalPolicy.category,
          subcategory: finalPolicy.subcategory,
          department_id:
            finalPolicy.workflow_stage === "AUTO_ASSIGNED"
              ? finalPolicy.department_id
              : null,
          broad_location_taluka:
            grievance.broad_location_taluka ?? normalizedTaluka,
          broad_location_locality:
            grievance.broad_location_locality ?? normalizedLocality,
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
            : {}),
          trace_id: traceId,
        })
        .eq("grievance_id", grievance.grievance_id);

      if (updErr) {
        throw new Error(`Failed persisting analyzed grievance: ${updErr.message}`);
      }

      let dispatchPromise: Promise<unknown> | null = null;

      if (
        finalPolicy.workflow_stage === "AUTO_ASSIGNED" &&
        finalPolicy.department_id
      ) {
        const { data: txData, error: txErr } = await supabase.rpc(
          "assign_grievance_tx",
          {
            p_grievance_id: grievance.grievance_id,
            p_department_id: finalPolicy.department_id,
            p_actor: "AI_ORCHESTRATOR",
            p_workflow_stage: "AUTO_ASSIGNED",
            p_new_status: "Submitted",
            p_idempotency_key: `auto-assign:${grievance.grievance_id}`,
            p_note: `Policy-approved auto-assignment (${finalPolicy.category_id})`,
            p_event_type: "GRIEVANCE_AUTO_ASSIGNED",
            p_extra_args: {
              category_id: finalPolicy.category_id,
              incident_id: duplicateResult.incident_id,
            },
            p_extra_result: { trace_id: traceId },
          }
        );

        if (txErr) {
          throw new Error(`assign_grievance_tx failed: ${txErr.message}`);
        }
        const txRow = (Array.isArray(txData) ? txData[0] : txData) as
          | AssignTxRow
          | undefined;

        if (txRow?.outbox_id && !txRow.deduplicated) {
          dispatchPromise = dispatchOutboxItem({
            outboxId: txRow.outbox_id,
            origin: params.requestOrigin ?? null,
          });
        }
      } else {
        await supabase.from("action_logs").insert({
          grievance_id: grievance.grievance_id,
          actor: "POLICY_GATE",
          action: `AI_TRIAGE_${finalPolicy.workflow_stage}`,
          arguments: {
            suggested_category_id: finalPolicy.category_id,
            suggested_department_id: finalPolicy.department_id,
            sensitive: finalPolicy.sensitive,
            identity_hiding: finalPolicy.identity_hiding,
            pre_screen_signals: preScreen.signals,
            prompt_injection_detected: preScreen.prompt_injection_detected,
          },
          result: {
            workflow_stage: finalPolicy.workflow_stage,
            status: "Submitted",
            auto_close_blocked: true,
          },
        });
      }

      // Await the narrative call started before the DB writes. Webhook delivery
      // also overlaps it and is awaited before returning so delivery is durable.
      const call2Res = await call2Promise;
      if (dispatchPromise) {
        await dispatchPromise;
      }

      await supabase
        .from("grievances")
        .update({
          officer_rationale: call2Res.result.output.officer_rationale,
          citizen_ack: call2Res.result.output.citizen_ack,
        })
        .eq("grievance_id", grievance.grievance_id);

      const finalResponse: AnalyzeGrievanceResponse = {
        grievance_id: grievance.grievance_id,
        status: "Submitted",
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
        citizen_ack: call2Res.result.output.citizen_ack,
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
