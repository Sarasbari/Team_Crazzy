import { NextResponse } from "next/server";
import { requireOfficerAuth } from "@/lib/auth/officer";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import type { AssignTxRow } from "@/lib/db/types";
import { jsonError, normalizeGrievanceIdParam } from "@/lib/http/responses";
import {
  assignGrievanceRequestSchema,
  assignGrievanceResponseSchema,
  idempotencyKeySchema,
} from "@/lib/schemas";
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

  const rawIdemKey = request.headers.get("x-idempotency-key");
  const idemParsed = idempotencyKeySchema.safeParse(rawIdemKey);
  if (!idemParsed.success) {
    return jsonError(
      "Missing or invalid x-idempotency-key header (min 8 chars).",
      400,
      "MISSING_IDEMPOTENCY_KEY"
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("Invalid JSON request body.", 400, "INVALID_JSON");
  }

  const parsed = assignGrievanceRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(
      parsed.error.issues.map((i) => i.message).join("; "),
      400,
      "VALIDATION_ERROR",
      parsed.error.issues
    );
  }

  const { department_id, note } = parsed.data;
  const supabase = getSupabaseAdmin();
  const simulateFailure =
    process.env.NIVARAN_DEMO_SIMULATIONS === "true" &&
    request.headers.get("x-simulate-webhook-failure")?.toLowerCase() === "true";

  let requestOrigin: string | null = null;
  try {
    requestOrigin = new URL(request.url).origin;
  } catch {
    requestOrigin = null;
  }

  try {
    const { result } = await withTracedSpan(
      {
        name: "nivaran.officer.assign",
        observationType: "tool",
        sessionId: grievanceId,
        attributes: {
          "langfuse.trace.name": "nivaran_officer_assign",
          "nivaran.grievance_id": grievanceId,
          "nivaran.department_id": department_id,
        },
      },
      async (span) => {
        const { data: txData, error: txErr } = await supabase.rpc("assign_grievance_tx", {
          p_grievance_id: grievanceId,
          p_department_id: department_id,
          p_actor: "HUMAN_OFFICER",
          p_workflow_stage: "HUMAN_ASSIGNED",
          p_new_status: "In Progress",
          p_idempotency_key: idemParsed.data,
          p_note: note ?? null,
          p_event_type: "GRIEVANCE_HUMAN_ASSIGNED",
          p_extra_args: {},
          p_extra_result: {},
        });

        if (txErr) {
          if (["23505", "23514"].includes(txErr.code)) throw new Error("CONFLICT");
          throw new Error(txErr.message);
        }

        const txRow = (Array.isArray(txData) ? txData[0] : txData) as AssignTxRow | undefined;
        if (!txRow) {
          throw new Error("assign_grievance_tx returned empty result.");
        }

        let finalWebhookStatus = txRow.outbox_status;
        if (txRow.outbox_id && !txRow.deduplicated) {
          const dispatch = await dispatchOutboxItem({
            outboxId: txRow.outbox_id,
            origin: requestOrigin,
            simulateFailure,
          });
          finalWebhookStatus = dispatch.outbox_status;
        }

        const responsePayload = assignGrievanceResponseSchema.parse({
          grievance_id: txRow.grievance_id,
          department_id: txRow.department_id,
          workflow_stage: txRow.workflow_stage,
          status: txRow.status,
          audit_id: txRow.audit_id,
          outbox_id: txRow.outbox_id,
          mock_webhook_id: txRow.mock_webhook_id,
          webhook_status: finalWebhookStatus,
          deduplicated: txRow.deduplicated,
        });

        span.setAttribute("langfuse.observation.output", JSON.stringify(responsePayload));
        return responsePayload;
      }
    );

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Assignment failed";
    if (msg === "CONFLICT")
      return jsonError("Assignment conflicts with existing action.", 409, "CONFLICT");
    if (msg.includes("not found")) {
      return jsonError(msg, 404, "NOT_FOUND");
    }
    return jsonError(msg, 500, "ASSIGN_FAILED");
  }
}
