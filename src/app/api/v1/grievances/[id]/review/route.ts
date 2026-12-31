import { NextResponse } from "next/server";
import { requireOfficerAuth } from "@/lib/auth/officer";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import type { AssignTxRow, GrievanceRow } from "@/lib/db/types";
import { jsonError, normalizeGrievanceIdParam } from "@/lib/http/responses";
import { reviewGrievanceRequestSchema } from "@/lib/schemas";
import { scheduleLangfuseFlush, withTracedSpan } from "@/lib/telemetry/langfuse";
import { dispatchOutboxItem } from "@/lib/webhooks/outbox";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  scheduleLangfuseFlush();

  const authError = await requireOfficerAuth(request);
  if (authError) return authError;

  const { id } = await context.params;
  const grievanceId = normalizeGrievanceIdParam(id);
  if (!/^GRV-\d{5,}$/.test(grievanceId)) {
    return jsonError("Invalid grievance ID format.", 400, "INVALID_GRIEVANCE_ID");
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("Invalid JSON request body.", 400, "INVALID_JSON");
  }

  const parsed = reviewGrievanceRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(
      parsed.error.issues.map((i) => i.message).join("; "),
      400,
      "VALIDATION_ERROR",
      parsed.error.issues
    );
  }

  const idempotencyKey = request.headers.get("x-idempotency-key")?.trim() || null;
  const supabase = getSupabaseAdmin();

  const { data: existingGrv, error: grvErr } = await supabase
    .from("grievances")
    .select("*")
    .eq("grievance_id", grievanceId)
    .maybeSingle();

  if (grvErr) {
    return jsonError(`DB lookup failed: ${grvErr.message}`, 500, "DB_ERROR");
  }
  if (!existingGrv) {
    return jsonError(`Grievance ${grievanceId} not found.`, 404, "NOT_FOUND");
  }

  const current = existingGrv as GrievanceRow;
  const { action, department_id, note, resolution_text, missing_fields } = parsed.data;

  let requestOrigin: string | null = null;
  try {
    requestOrigin = new URL(request.url).origin;
  } catch {
    requestOrigin = null;
  }

  try {
    const { result } = await withTracedSpan(
      {
        name: "nivaran.officer.review",
        observationType: "tool",
        sessionId: grievanceId,
        attributes: {
          "langfuse.trace.name": "nivaran_officer_review",
          "nivaran.grievance_id": grievanceId,
          "nivaran.review_action": action,
        },
      },
      async () => {
        if (action === "reassign_department" && department_id) {
          const { data: txData, error: txErr } = await supabase.rpc("assign_grievance_tx", {
            p_grievance_id: grievanceId,
            p_department_id: department_id,
            p_actor: "HUMAN_OFFICER",
            p_workflow_stage: "HUMAN_ASSIGNED",
            p_new_status: "In Progress",
            p_idempotency_key:
              idempotencyKey ?? `review-reassign:${grievanceId}:${Date.now()}`,
            p_note: note,
            p_event_type: "GRIEVANCE_REASSIGNED",
            p_extra_args: { previous_department_id: current.department_id },
            p_extra_result: {},
          });
          if (txErr) throw txErr;
          const txRow = (Array.isArray(txData) ? txData[0] : txData) as AssignTxRow;

          let webhookStatus = txRow.outbox_status;
          if (txRow.outbox_id && !txRow.deduplicated) {
            const dispatch = await dispatchOutboxItem({
              outboxId: txRow.outbox_id,
              origin: requestOrigin,
            });
            webhookStatus = dispatch.outbox_status;
          }

          return {
            grievance_id: txRow.grievance_id,
            department_id: txRow.department_id,
            workflow_stage: txRow.workflow_stage,
            status: txRow.status,
            audit_id: txRow.audit_id,
            mock_webhook_id: txRow.mock_webhook_id,
            webhook_status: webhookStatus,
            deduplicated: txRow.deduplicated,
          };
        }

        const updates: Record<string, unknown> = {};
        let actionName = "OFFICER_REVIEWED";

        if (action === "escalate") {
          updates.priority = "CRITICAL";
          updates.workflow_stage = "REVIEW_PENDING";
          actionName = "GRIEVANCE_ESCALATED";
        } else if (action === "request_info") {
          updates.workflow_stage = "ACTION_PENDING";
          if (missing_fields) updates.missing_fields = missing_fields;
          actionName = "CITIZEN_INFO_REQUESTED";
        } else if (action === "set_in_progress") {
          updates.status = "In Progress";
          updates.workflow_stage = "HUMAN_ASSIGNED";
          actionName = "STATUS_IN_PROGRESS";
        } else if (action === "mark_resolved" || action === "close") {
          updates.status = action === "close" ? "Closed" : "Resolved";
          updates.resolution_date = new Date().toISOString().slice(0, 10);
          updates.resolution_text = resolution_text;
          updates.resolution_actor = "HUMAN_OFFICER";
          updates.ai_auto_closed = false;
          updates.workflow_stage = "HUMAN_ASSIGNED";
          actionName = action === "close" ? "GRIEVANCE_CLOSED" : "GRIEVANCE_RESOLVED";
        }

        const { data: updated, error } = await supabase.rpc("review_case", {
          p_id: grievanceId,
          p_action: actionName,
          p_key: idempotencyKey,
          p_args: parsed.data,
          p_updates: updates,
        });
        if (error) throw error;
        return updated;
      }
    );

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      ["23505", "23514"].includes(String(err.code))
    )
      return jsonError("Review conflicts with existing action.", 409, "CONFLICT");
    return jsonError(
      err instanceof Error ? err.message : "Officer review failed",
      500,
      "REVIEW_FAILED"
    );
  }
}
