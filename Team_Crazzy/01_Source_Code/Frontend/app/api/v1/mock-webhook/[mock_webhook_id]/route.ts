import { getSupabaseAdmin } from "@/lib/db/supabase";
import { NextResponse } from "next/server";
import { jsonError } from "@/lib/http/responses";
import { enforceRateLimit, rejectOversizedBody } from "@/lib/http/guards";
import { mockWebhookIdSchema, mockWebhookPayloadSchema } from "@/lib/schemas";
import { recordMockWebhookDelivery } from "@/lib/webhooks/outbox";

export async function POST(
  request: Request,
  context: { params: Promise<{ mock_webhook_id: string }> }
) {
  const rateLimited = enforceRateLimit(request, "mock-webhook", {
    limit: 120,
    windowMs: 60_000,
  });
  if (rateLimited) return rateLimited;

  const oversized = rejectOversizedBody(request, 64 * 1024);
  if (oversized) return oversized;

  const startedAt = Date.now();
  const { mock_webhook_id } = await context.params;
  const normalizedWebhookId = decodeURIComponent(mock_webhook_id).trim().toUpperCase();

  const idCheck = mockWebhookIdSchema.safeParse(normalizedWebhookId);
  if (!idCheck.success) {
    return jsonError(
      "Invalid mock_webhook_id; expected an ID like MOCK-WEBHOOK-D001.",
      400,
      "INVALID_MOCK_WEBHOOK_ID"
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("Invalid JSON payload.", 400, "INVALID_JSON");
  }

  const parsed = mockWebhookPayloadSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(
      parsed.error.issues.map((i) => i.message).join("; "),
      400,
      "VALIDATION_ERROR",
      parsed.error.issues
    );
  }

  const lease = request.headers.get("x-outbox-lease");
  if (!lease || !parsed.data.outbox_id)
    return jsonError("Delivery lease required.", 401, "NO_LEASE");
  const { data: event } = await getSupabaseAdmin()
    .from("notification_outbox")
    .select("payload,next_retry_at")
    .eq("id", parsed.data.outbox_id)
    .eq("mock_webhook_id", idCheck.data)
    .eq("grievance_id", parsed.data.grievance_id)
    .eq("event_type", parsed.data.event_type)
    .eq("lease_id", lease)
    .maybeSingle();
  if (!event || Date.parse(event.next_retry_at) <= Date.now())
    return jsonError("Delivery unavailable.", 403, "INVALID_LEASE");
  const simulateFailure =
    request.headers.get("x-simulate-webhook-failure")?.toLowerCase() === "true" ||
    parsed.data.simulate_failure === true;

  try {
    const delivery = await recordMockWebhookDelivery({
      mockWebhookId: idCheck.data,
      payload: { ...event.payload, outbox_id: parsed.data.outbox_id },
      simulateFailure,
      startTimeMs: startedAt,
    });

    if (delivery.status === 404) {
      return jsonError(`Unknown mock webhook receiver ${idCheck.data}.`, 404, "NOT_FOUND");
    }

    return NextResponse.json(
      {
        received: delivery.ok,
        delivery_id: delivery.delivery_id,
        mock_webhook_id: idCheck.data,
        status: delivery.status,
        latency_ms: delivery.latency_ms,
      },
      { status: delivery.status }
    );
  } catch (err) {
    return jsonError(
      err instanceof Error ? err.message : "Mock webhook delivery error",
      500,
      "WEBHOOK_ERROR"
    );
  }
}
