import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { enforceRateLimit } from "@/lib/http/guards";
import { jsonError, normalizeGrievanceIdParam } from "@/lib/http/responses";
import { logEvent, logRequest } from "@/lib/observability/logger";
import { analyzeGrievancePipeline } from "@/lib/orchestrator/analyze";
import { scheduleLangfuseFlush } from "@/lib/telemetry/langfuse";

export const maxDuration = 60;

const ANALYZABLE_STAGES = new Set([
  "ANALYSIS_PENDING",
  "FAILED_ANALYSIS",
]);

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const startedAt = Date.now();
  const rateLimited = enforceRateLimit(request, "grievances:analyze", {
    limit: 30,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  scheduleLangfuseFlush();

  const { id } = await context.params;
  const grievanceId = normalizeGrievanceIdParam(id);

  if (!/^GRV-\d{5,}$/.test(grievanceId)) {
    return jsonError("Invalid grievance ID format.", 400, "INVALID_GRIEVANCE_ID");
  }

  const url = new URL(request.url);
  const retry = url.searchParams.get("retry") === "1";

  // Guard against re-running the (paid, 2-call) pipeline on cases that already
  // have a decision. `?retry=1` is the explicit override for officers/operators.
  try {
    const supabase = getSupabaseAdmin();
    const { data: current, error } = await supabase
      .from("grievances")
      .select("grievance_id, workflow_stage, status")
      .eq("grievance_id", grievanceId)
      .maybeSingle();

    if (error) {
      return jsonError(`DB query failed: ${error.message}`, 500, "DB_ERROR");
    }
    if (!current) {
      return jsonError(`Grievance ${grievanceId} not found.`, 404, "NOT_FOUND");
    }

    const stage = String(current.workflow_stage);
    const status = String(current.status);

    if (status === "Resolved" || status === "Closed") {
      return jsonError(
        `Grievance ${grievanceId} is already ${status}.`,
        409,
        "GRIEVANCE_FINALIZED"
      );
    }
    if (!retry && stage === "ANALYZING") {
      return jsonError(
        `Grievance ${grievanceId} is already being analyzed. Retry with ?retry=1 if it is stuck.`,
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
      grievanceId,
      requestOrigin,
    });
    logRequest({
      route: "/api/v1/grievances/[id]/analyze",
      method: "POST",
      status: 200,
      durationMs: Date.now() - startedAt,
      fields: {
        grievance_id: grievanceId,
        workflow_stage: result.workflow_stage,
        category_id: result.category_id,
        department_id: result.department_id,
        retry,
      },
    });
    return NextResponse.json(result, { status: 200 });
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
    return jsonError(msg, 500, "ANALYZE_FAILED");
  }
}
