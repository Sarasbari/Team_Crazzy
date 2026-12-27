import { isVerifiedStaff, verifyOfficerAuth } from "@/lib/auth/officer";
import { ownsReceipt } from "@/lib/auth/receipt";
import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import {
  applyRateLimitHeaders,
  enforceDistributedRateLimitDecision,
  ROUTE_RATE_BUDGETS,
} from "@/lib/http/rate-limit-redis";
import { jsonError, normalizeGrievanceIdParam } from "@/lib/http/responses";
import { logEvent } from "@/lib/observability/logger";
import { analyzeGrievancePipeline } from "@/lib/orchestrator/analyze";
import { enqueueAnalysisJob, isAsyncAnalyzeEnabled } from "@/lib/orchestrator/async-jobs";
import { scheduleLangfuseFlush } from "@/lib/telemetry/langfuse";

export const maxDuration = 60;

const ANALYZABLE_STAGES = new Set(["ANALYSIS_PENDING", "FAILED_ANALYSIS"]);

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const startedAt = Date.now();
  const limit = await enforceDistributedRateLimitDecision(
    request,
    "grievances:analyze",
    ROUTE_RATE_BUDGETS["grievances:analyze"]
  );
  if (limit.response) return limit.response;

  scheduleLangfuseFlush();

  const { id } = await context.params;
  const grievanceId = normalizeGrievanceIdParam(id);

  if (!/^GRV-\d{5,}$/.test(grievanceId)) {
    return jsonError("Invalid grievance ID format.", 400, "INVALID_GRIEVANCE_ID");
  }

  const url = new URL(request.url);
  const officer =
    (await isVerifiedStaff(request)) || verifyOfficerAuth(request).authorized;
  const simulation = request.headers.get("x-demo-failure");
  if (
    simulation &&
    (!officer ||
      process.env.NIVARAN_DEMO_SIMULATIONS !== "true" ||
      !["offline", "invalid", "notification"].includes(simulation) ||
      !request.headers.get("x-receipt-token"))
  ) {
    return jsonError("Demo unavailable.", 403, "DEMO_DISABLED");
  }
  const claim = crypto.randomUUID();
  const retry = url.searchParams.get("retry") === "1";
  const wantsAsync = url.searchParams.get("async") === "1";

  // Async mode (Task 6): persist durable job before returning 202 (feature-flagged).
  if (wantsAsync && isAsyncAnalyzeEnabled()) {
    try {
      const supabase = getSupabaseAdmin();
      const { data: current, error } = await supabase
        .from("grievances")
        .select("grievance_id, receipt_hash, input_revision, status")
        .eq("grievance_id", grievanceId)
        .maybeSingle();
      if (error) return jsonError(`DB query failed: ${error.message}`, 500, "DB_ERROR");
      if (!current) return jsonError(`Grievance ${grievanceId} not found.`, 404, "NOT_FOUND");
      if (!officer && !ownsReceipt(request, current.receipt_hash)) {
        return jsonError("Private receipt required.", 403, "RECEIPT_REQUIRED");
      }
      if (current.status === "Resolved" || current.status === "Closed") {
        return jsonError(`Grievance ${grievanceId} is already ${current.status}.`, 409, "GRIEVANCE_FINALIZED");
      }
      const job = await enqueueAnalysisJob(supabase, {
        grievanceId,
        inputRevision: Number(current.input_revision ?? 1),
      });
      return applyRateLimitHeaders(
        NextResponse.json(
          {
            job_id: job.job_id,
            status: job.status,
            deduplicated: job.deduplicated,
            status_url: `/api/v1/grievances/${grievanceId}`,
          },
          { status: 202, headers: { "Cache-Control": "no-store" } }
        ),
        limit
      );
    } catch (err) {
      return jsonError(err instanceof Error ? err.message : "Could not enqueue analysis job", 500, "ENQUEUE_FAILED");
    }
  }

  // Guard against re-running the (paid, 2-call) pipeline on cases that already
  // have a decision. `?retry=1` is the explicit override for officers/operators.
  try {
    const supabase = getSupabaseAdmin();
    if (retry && !officer) return jsonError("Officer required.", 401, "OFFICER_REQUIRED");
    const { data: current, error } = await supabase
      .from("grievances")
      .select("grievance_id, workflow_stage, status, receipt_hash, updated_at, data_origin")
      .eq("grievance_id", grievanceId)
      .maybeSingle();

    if (error) {
      return jsonError(`DB query failed: ${error.message}`, 500, "DB_ERROR");
    }
    if (!current) {
      return jsonError(`Grievance ${grievanceId} not found.`, 404, "NOT_FOUND");
    }

    if ((!officer || simulation) && !ownsReceipt(request, current.receipt_hash))
      return jsonError("Private receipt required.", 403, "RECEIPT_REQUIRED");
    const stage = String(current.workflow_stage);
    const status = String(current.status);

    if (status === "Resolved" || status === "Closed") {
      return jsonError(
        `Grievance ${grievanceId} is already ${status}.`,
        409,
        "GRIEVANCE_FINALIZED"
      );
    }
    if (stage === "ANALYZING") {
      return jsonError(
        `Grievance ${grievanceId} is already being analyzed. Wait for recovery if it is stuck.`,
        409,
        "ANALYSIS_IN_PROGRESS"
      );
    }
    if (!retry && !ANALYZABLE_STAGES.has(stage)) {
      return jsonError(
        `Grievance ${grievanceId} is at ${stage}; analysis is not required. Use ?retry=1 to force a re-run.`,
        409,
        "ANALYSIS_NOT_REQUIRED"
      );
    }
    if (status !== "Submitted" || current.data_origin !== "LIVE")
      return jsonError("Case is not eligible.", 409, "CASE_BUSY");
    const { data: claimed, error: claimError } = await supabase
      .from("grievances")
      .update({ workflow_stage: "ANALYZING", analysis_claim: claim, identity_hiding: true })
      .eq("grievance_id", grievanceId)
      .eq("workflow_stage", stage)
      .eq("updated_at", current.updated_at)
      .select("grievance_id")
      .maybeSingle();
    if (claimError || !claimed)
      return jsonError("Case changed. Refresh first.", 409, "CASE_BUSY");
  } catch (err) {
    return jsonError(
      err instanceof Error ? err.message : "Analysis pre-check failed",
      500,
      "ANALYSIS_PRECHECK_FAILED"
    );
  }

  let requestOrigin: string | null = null;
  try {
    requestOrigin = new URL(request.url).origin;
  } catch {
    requestOrigin = null;
  }

  try {
    const result = await analyzeGrievancePipeline({
      citizenCategory: request.headers.get("x-citizen-category"),
      grievanceId,
      requestOrigin,
      claim,
      simulation,
    });
    logEvent("info", "analyze.completed", {
      grievance_id: grievanceId,
      workflow_stage: result.workflow_stage,
      category_id: result.category_id,
      department_id: result.department_id,
      retry,
      duration_ms: Date.now() - startedAt,
    });
    return applyRateLimitHeaders(
      NextResponse.json(
        {
          ...result,
          officer_rationale: null,
          trace_id: null,
          similar_cases: [],
          duplicate_candidates: [],
          recurrence_90d_count: 0,
          incident_id: null,
          sla_assessment: null,
          ...(result.identity_hiding || result.sensitive
            ? {
                summary_en: null,
                citizen_ack: null,
                missing_fields: [],
                normalized_taluka: null,
                normalized_locality: null,
              }
            : {}),
        },
        { headers: { "Cache-Control": "no-store" } }
      ),
      limit
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unexpected analysis error";
    logEvent("error", "analyze.failed", {
      grievance_id: grievanceId,
      duration_ms: Date.now() - startedAt,
      error: err,
    });
    if (msg.startsWith("NOT_FOUND:")) {
      return jsonError(`Grievance ${grievanceId} not found.`, 404, "NOT_FOUND");
    }
    await getSupabaseAdmin()
      .from("grievances")
      .update({
        workflow_stage: "FAILED_ANALYSIS",
        identity_hiding: true,
        analysis_claim: null,
      })
      .eq("grievance_id", grievanceId)
      .eq("analysis_claim", claim)
      .eq("workflow_stage", "ANALYZING");
    return jsonError("Complaint saved. Analysis requires review.", 500, "ANALYZE_FAILED");
  }
}
