import { NextResponse } from "next/server";
import { jsonError, normalizeGrievanceIdParam } from "@/lib/http/responses";
import { analyzeGrievancePipeline } from "@/lib/orchestrator/analyze";
import { scheduleLangfuseFlush } from "@/lib/telemetry/langfuse";

export const maxDuration = 60;

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  scheduleLangfuseFlush();

  const { id } = await context.params;
  const grievanceId = normalizeGrievanceIdParam(id);

  if (!/^GRV-\d{5,}$/.test(grievanceId)) {
    return jsonError("Invalid grievance ID format.", 400, "INVALID_GRIEVANCE_ID");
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
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unexpected analysis error";
    if (msg.startsWith("NOT_FOUND:")) {
      return jsonError(`Grievance ${grievanceId} not found.`, 404, "NOT_FOUND");
    }
    return jsonError(msg, 500, "ANALYZE_FAILED");
  }
}
