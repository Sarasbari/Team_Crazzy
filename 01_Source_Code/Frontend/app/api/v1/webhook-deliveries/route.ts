import { NextResponse } from "next/server";
import { requireOfficerAuth } from "@/lib/auth/officer";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { jsonError } from "@/lib/http/responses";
import { hideCitizen } from "@/lib/privacy/citizen";
import { webhookDeliveriesQuerySchema } from "@/lib/schemas";
import { sanitizeWebhookPayload } from "@/lib/webhooks/outbox";

export async function GET(request: Request) {
  const authError = await requireOfficerAuth(request);
  if (authError) return authError;

  const url = new URL(request.url);
  const parsed = webhookDeliveriesQuerySchema.safeParse({
    limit: url.searchParams.get("limit") ?? undefined,
  });
  if (!parsed.success) {
    return jsonError(
      parsed.error.issues.map((i) => i.message).join("; "),
      400,
      "VALIDATION_ERROR"
    );
  }

  const supabase = getSupabaseAdmin();
  const [{ data: deliveries, error: delErr }, { data: outbox, error: obErr }] =
    await Promise.all([
      supabase
        .from("webhook_deliveries")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(parsed.data.limit),
      supabase
        .from("notification_outbox")
        .select("id, grievance_id, mock_webhook_id, event_type, status, attempts, next_retry_at, created_at")
        .order("created_at", { ascending: false })
        .limit(parsed.data.limit),
    ]);

  if (delErr || obErr) {
    return jsonError(
      `Failed fetching webhook deliveries: ${delErr?.message ?? obErr?.message}`,
      500,
      "DB_ERROR"
    );
  }

  const sanitizedDeliveries = ((deliveries ?? []) as Array<{
    id: string;
    outbox_id: string | null;
    mock_webhook_id: string;
    grievance_id: string;
    request_payload: Record<string, unknown>;
    response_status: number;
    latency_ms: number;
    created_at: string;
  }>).map((d) => ({
    ...d,
    request_payload: sanitizeWebhookPayload(d.request_payload),
  }));

  // Payloads stored before the database began cleaning them still hold the citizen's own words.
  const words = await hideCitizen(
    supabase,
    sanitizedDeliveries.map((d) => ({
      report: d.grievance_id,
      text: typeof d.request_payload.complaint_text === "string" ? d.request_payload.complaint_text : null,
    }))
  );

  return NextResponse.json(
    {
      deliveries: sanitizedDeliveries.map((d, i) =>
        typeof d.request_payload.complaint_text === "string"
          ? { ...d, request_payload: { ...d.request_payload, complaint_text: words[i] } }
          : d
      ),
      outbox: outbox ?? [],
    },
    { status: 200 }
  );
}
