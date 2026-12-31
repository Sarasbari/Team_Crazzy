import { NextResponse } from "next/server";
import { z } from "zod";
import { ownsReceipt } from "@/lib/auth/receipt";
import { citizenId } from "@/lib/auth/citizen";
import { appealDeadlineFrom, isWithinAppealWindow } from "@/lib/engines/appeals";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import {
  applyRateLimitHeaders,
  enforceDistributedRateLimitDecision,
  ROUTE_RATE_BUDGETS,
} from "@/lib/http/rate-limit-redis";
import { jsonError, normalizeGrievanceIdParam } from "@/lib/http/responses";

const appealSchema = z.object({
  reason: z.string().trim().min(10).max(1000),
  decision_revision: z.number().int().positive().default(1),
});

/**
 * Formal 30-day appellate review endpoint (Task 8).
 * Authenticated receipt holder only; idempotent; prevents duplicates on same decision.
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const limit = await enforceDistributedRateLimitDecision(
    request,
    "appeals:create",
    ROUTE_RATE_BUDGETS["appeals:create"]
  );
  if (limit.response) return limit.response;

  const { id } = await context.params;
  const grievanceId = normalizeGrievanceIdParam(id);
  if (!/^GRV-\d{5,}$/.test(grievanceId)) {
    return jsonError("Invalid grievance ID format.", 400, "INVALID_GRIEVANCE_ID");
  }

  const idemKey = request.headers.get("x-idempotency-key")?.trim();
  if (!idemKey || idemKey.length < 8) {
    return jsonError("Missing x-idempotency-key header (min 8 chars).", 400, "MISSING_IDEMPOTENCY_KEY");
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("Invalid JSON body.", 400, "INVALID_JSON");
  }
  const parsed = appealSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(parsed.error.issues.map((i) => i.message).join("; "), 400, "VALIDATION_ERROR");
  }

  const supabase = getSupabaseAdmin();
  const { data: grievance, error: grvErr } = await supabase
    .from("grievances")
    .select("grievance_id, status, receipt_hash, resolution_date, updated_at")
    .eq("grievance_id", grievanceId)
    .maybeSingle();
  if (grvErr) return jsonError("DB lookup failed.", 500, "DB_ERROR");
  if (!grievance) return jsonError("Grievance not found.", 404, "NOT_FOUND");
  if (!ownsReceipt(request, grievance.receipt_hash)) {
    return jsonError("Private receipt required to file an appeal.", 403, "RECEIPT_REQUIRED");
  }
  if (grievance.status !== "Resolved" && grievance.status !== "Closed") {
    return jsonError("Appeals apply only after a final decision.", 409, "APPEAL_NOT_FINAL");
  }

  const finalAt = new Date(
    String(grievance.resolution_date ? `${grievance.resolution_date}T00:00:00+05:30` : grievance.updated_at)
  );
  const window = isWithinAppealWindow({ finalDecisionAt: finalAt });
  if (!window.allowed) {
    return jsonError("The 30-day appeal window has closed.", 409, window.reason ?? "APPEAL_WINDOW_EXPIRED");
  }

  // Idempotent replay check.
  const { data: existing } = await supabase
    .from("grievance_appeals")
    .select("id, state, sla_due, grievance_id")
    .eq("idempotency_key", idemKey)
    .maybeSingle();
  if (existing) {
    if (existing.grievance_id !== grievanceId) {
      return jsonError(
        "This idempotency key was already used for a different grievance.",
        409,
        "IDEMPOTENCY_KEY_CONFLICT"
      );
    }
    return applyRateLimitHeaders(
      NextResponse.json(
        { id: existing.id, state: existing.state, sla_due: existing.sla_due, deduplicated: true },
        { status: 200 }
      ),
      limit
    );
  }

  const actor = await citizenId(supabase, request);
  const slaDue = appealDeadlineFrom(new Date()).toISOString();
  const { data: appeal, error: insErr } = await supabase
    .from("grievance_appeals")
    .insert({
      grievance_id: grievanceId,
      decision_revision: parsed.data.decision_revision,
      appellant_auth_id: actor,
      reason: parsed.data.reason,
      state: "OPEN",
      sla_due: slaDue,
      idempotency_key: idemKey,
    })
    .select("id, state, sla_due")
    .single();

  if (insErr) {
    if (insErr.code === "23505") {
      return jsonError("An appeal is already open for this decision.", 409, "APPEAL_ALREADY_OPEN");
    }
    return jsonError("Could not file appeal.", 500, "DB_ERROR");
  }

  return applyRateLimitHeaders(
    NextResponse.json({ ...appeal, deduplicated: false }, { status: 201 }),
    limit
  );
}
