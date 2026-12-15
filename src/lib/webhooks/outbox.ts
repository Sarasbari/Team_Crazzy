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
      ...payload,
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
      mock_webhook_id: params.mockWebhookId,
      grievance_id: grievanceId,
      request_payload: sanitized,
      response_status: responseStatus,
      latency_ms: latencyMs,
    })
    .select("id")
    .single();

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

/**
 * Dispatches an outbox row to POST /api/v1/mock-webhook/[mock_webhook_id]
 * with bounded exponential backoff retry tracking on failure.
 */
export async function dispatchOutboxItem(params: {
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
  const startedAt = Date.now();
  const sanitizedPayload = sanitizeWebhookPayload({
    ...row.payload,
    outbox_id: row.id,
    ...(params.simulateFailure ? { simulate_failure: true } : {}),
  });

  let httpStatus = 500;
  let delivered = false;

  try {
    if (params.origin && /^https?:\/\//i.test(params.origin)) {
      const targetUrl = new URL(
        `/api/v1/mock-webhook/${encodeURIComponent(row.mock_webhook_id)}`,
        params.origin
      );
      const res = await fetch(targetUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(params.simulateFailure ? { "x-simulate-webhook-failure": "true" } : {}),
        },
        body: JSON.stringify(sanitizedPayload),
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

  await supabase
    .from("notification_outbox")
    .update({
      status: nextStatus,
      attempts: nextAttempts,
      next_retry_at: nextRetryAt,
    })
    .eq("id", row.id);

  return {
    outbox_id: row.id,
    mock_webhook_id: row.mock_webhook_id,
    outbox_status: nextStatus,
    http_status: httpStatus,
    latency_ms: Math.max(1, Date.now() - startedAt),
  };
}
