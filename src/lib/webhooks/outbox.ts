import { withTracedSpan } from "@/lib/telemetry/langfuse";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { REDACTED_COMPLAINT_PLACEHOLDER, type OutboxStatus } from "@/lib/constants/enums";
import type { NotificationOutboxRow } from "@/lib/db/types";

export interface WebhookDispatchResult {
  outbox_id: string;
  mock_webhook_id: string;
  outbox_status: OutboxStatus;
  http_status: number;
  latency_ms: number;
}

export function sanitizeWebhookPayload(
  payload: Record<string, unknown>
): Record<string, unknown> {
  if (payload.identity_hiding === true) {
    return {
      event_type: payload.event_type,
      grievance_id: payload.grievance_id,
      department_id: payload.department_id,
      mock_webhook_id: payload.mock_webhook_id,
      outbox_id: payload.outbox_id,
      identity_hiding: true,
      status: payload.status,
      workflow_stage: payload.workflow_stage,
      sensitive: payload.sensitive,
      complaint_text: REDACTED_COMPLAINT_PLACEHOLDER,
    };
  }
  return payload;
}

/**
 * Records a delivery inside webhook_deliveries for a valid MOCK-WEBHOOK-D001..D020.
 * Used by POST /api/v1/mock-webhook/[mock_webhook_id].
 */
export async function recordMockWebhookDelivery(params: {
  mockWebhookId: string;
  payload: Record<string, unknown>;
  simulateFailure?: boolean;
  startTimeMs?: number;
}): Promise<{ ok: boolean; status: number; latency_ms: number; delivery_id: string | null }> {
  const startedAt = params.startTimeMs ?? Date.now();
  const supabase = getSupabaseAdmin();

  const { data: dept, error: deptErr } = await supabase
    .from("departments")
    .select("department_id, mock_webhook_id")
    .eq("mock_webhook_id", params.mockWebhookId)
    .maybeSingle();

  if (deptErr) {
    throw new Error(`Department webhook lookup failed: ${deptErr.message}`);
  }
  if (!dept) {
    return { ok: false, status: 404, latency_ms: Date.now() - startedAt, delivery_id: null };
  }

  const sanitized = sanitizeWebhookPayload(params.payload);
  const grievanceId = String(sanitized.grievance_id ?? "");
  const outboxId =
    typeof sanitized.outbox_id === "string" && sanitized.outbox_id.length > 0
      ? sanitized.outbox_id
      : null;

  const responseStatus = params.simulateFailure ? 503 : 200;
  const latencyMs = Math.max(1, Date.now() - startedAt);

  const { data: delivery, error: insErr } = await supabase
    .from("webhook_deliveries")
    .insert({
      outbox_id: outboxId,
      delivery_key: responseStatus === 200 ? outboxId : null,
      mock_webhook_id: params.mockWebhookId,
      grievance_id: grievanceId,
      request_payload: sanitized,
      response_status: responseStatus,
      latency_ms: latencyMs,
    })
    .select("id")
    .single();

  if (insErr?.code === "23505" && outboxId) {
    const { data: prior } = await supabase
      .from("webhook_deliveries")
      .select("id")
      .eq("delivery_key", outboxId)
      .maybeSingle();
    if (prior) return { ok: true, status: 200, latency_ms: latencyMs, delivery_id: prior.id };
  }
  if (insErr) {
    throw new Error(`Failed recording webhook_deliveries: ${insErr.message}`);
  }

  return {
    ok: !params.simulateFailure,
    status: responseStatus,
    latency_ms: latencyMs,
    delivery_id: (delivery?.id as string) ?? null,
  };
}

export function isDispatchDue(
  row: Pick<NotificationOutboxRow, "status" | "attempts" | "created_at" | "next_retry_at">,
  now = Date.now()
) {
  if (row.status !== "PENDING" && row.status !== "RETRYING") return false;
  // The DB stamps both columns in the same transaction for immediate delivery.
  // A slower app clock must not skip that first attempt. Leases change next_retry_at.
  if (row.status === "PENDING" && row.attempts === 0 && row.created_at === row.next_retry_at)
    return true;
  return Date.parse(row.next_retry_at) <= now;
}

/**
 * Dispatches an outbox row to POST /api/v1/mock-webhook/[mock_webhook_id]
 * with bounded exponential backoff retry tracking on failure.
 */
export async function dispatchOutboxItem(params: {
  outboxId: string;
  origin?: string | null;
  simulateFailure?: boolean;
}): Promise<WebhookDispatchResult> {
  const {result} = await withTracedSpan({name:"action.webhook_dispatch",observationType:"tool"},async span=>{
    const delivery = await deliverOutbox(params);
    span.setAttribute("langfuse.observation.output",JSON.stringify({
      target:delivery.mock_webhook_id, status:delivery.outbox_status, http:delivery.http_status,
    }));
    return delivery;
  });
  return result;
}

async function deliverOutbox(params: {
  outboxId: string;
  origin?: string | null;
  simulateFailure?: boolean;
}): Promise<WebhookDispatchResult> {
  const supabase = getSupabaseAdmin();
  const { data: outbox, error } = await supabase
    .from("notification_outbox")
    .select("*")
    .eq("id", params.outboxId)
    .single();

  if (error || !outbox) {
    throw new Error(`Outbox row ${params.outboxId} not found: ${error?.message}`);
  }

  const row = outbox as NotificationOutboxRow;
  const lease = crypto.randomUUID();
  if (!isDispatchDue(row)) {
    return {
      outbox_id: row.id,
      mock_webhook_id: row.mock_webhook_id,
      outbox_status: row.status,
      http_status: 0,
      latency_ms: 0,
    };
  }
  const { data: locked, error: lockError } = await supabase
    .from("notification_outbox")
    .update({ lease_id: lease, next_retry_at: new Date(Date.now() + 60000).toISOString() })
    .eq("id", row.id)
    .eq("status", row.status)
    .eq("next_retry_at", row.next_retry_at)
    .eq("attempts", row.attempts)
    .select("id")
    .maybeSingle();
  if (lockError) throw new Error("Outbox lease failed");
  if (!locked)
    return {
      outbox_id: row.id,
      mock_webhook_id: row.mock_webhook_id,
      outbox_status: row.status,
      http_status: 0,
      latency_ms: 0,
    };
  const startedAt = Date.now();
  const sanitizedPayload = sanitizeWebhookPayload({
    ...row.payload,
    outbox_id: row.id,
    ...(params.simulateFailure ? { simulate_failure: true } : {}),
  });

  let httpStatus = 500;
  let delivered = false;

  try {
    const trusted = process.env.NIVARAN_INTERNAL_ORIGIN?.trim();
    if (trusted && params.origin === trusted) {
      const targetUrl = new URL(
        `/api/v1/mock-webhook/${encodeURIComponent(row.mock_webhook_id)}`,
        trusted
      );
      const res = await fetch(targetUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-outbox-lease": lease,
          ...(params.simulateFailure ? { "x-simulate-webhook-failure": "true" } : {}),
        },
        body: JSON.stringify(sanitizedPayload),
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
      httpStatus = res.status;
      delivered = res.ok;
    } else {
      const direct = await recordMockWebhookDelivery({
        mockWebhookId: row.mock_webhook_id,
        payload: sanitizedPayload,
        simulateFailure: params.simulateFailure,
        startTimeMs: startedAt,
      });
      httpStatus = direct.status;
      delivered = direct.ok;
    }
  } catch {
    httpStatus = 503;
    delivered = false;
  }

  const nextAttempts = row.attempts + 1;
  let nextStatus: OutboxStatus;
  let nextRetryAt = new Date().toISOString();

  if (delivered) {
    nextStatus = "DELIVERED";
  } else if (nextAttempts >= 3) {
    nextStatus = "FAILED";
  } else {
    nextStatus = "RETRYING";
    const delaySeconds = 15 * 2 ** (nextAttempts - 1);
    nextRetryAt = new Date(Date.now() + delaySeconds * 1000).toISOString();
  }

  const { error: saveError } = await supabase
    .from("notification_outbox")
    .update({
      status: nextStatus,
      lease_id: null,
      attempts: nextAttempts,
      next_retry_at: nextRetryAt,
    })
    .eq("id", row.id)
    .eq("lease_id", lease)
    .select("id")
    .single();
  if (saveError) throw new Error("Outbox result could not be saved");

  return {
    outbox_id: row.id,
    mock_webhook_id: row.mock_webhook_id,
    outbox_status: nextStatus,
    http_status: httpStatus,
    latency_ms: Math.max(1, Date.now() - startedAt),
  };
}
