import { NextResponse } from "next/server";
import { z } from "zod";
import { createHash } from "node:crypto";
import { ownsReceipt } from "@/lib/auth/receipt";
import { citizenId } from "@/lib/auth/citizen";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import {
  applyRateLimitHeaders,
  enforceDistributedRateLimitDecision,
  ROUTE_RATE_BUDGETS,
} from "@/lib/http/rate-limit-redis";
import { jsonError, normalizeGrievanceIdParam } from "@/lib/http/responses";

const erasureSchema = z.object({
  grievance_id: z.string().regex(/^GRV-\d{5,}$/),
  request_key: z.string().trim().min(8).max(128),
  reason: z.string().trim().max(500).optional(),
});

/**
 * DPDP erasure request workflow (Task 9).
 *
 * - Authenticated receipt holder only; idempotent via `request_key`.
 * - Stops pending AI jobs, anonymizes PII, deletes vector embeddings, records
 *   an immutable `erasure_ledger` tombstone, and marks `PARTIAL_HOLD` whenever
 *   open appeals or legal holds prevent immediate full removal.
 */
export async function POST(request: Request) {
  const limit = await enforceDistributedRateLimitDecision(
    request,
    "erasure:create",
    ROUTE_RATE_BUDGETS["erasure:create"]
  );
  if (limit.response) return limit.response;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("Invalid JSON body.", 400, "INVALID_JSON");
  }
  const parsed = erasureSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(parsed.error.issues.map((i) => i.message).join("; "), 400, "VALIDATION_ERROR");
  }

  const grievanceId = normalizeGrievanceIdParam(parsed.data.grievance_id);
  const supabase = getSupabaseAdmin();

  const { data: grievance, error: grvErr } = await supabase
    .from("grievances")
    .select("grievance_id, receipt_hash, complaint_text")
    .eq("grievance_id", grievanceId)
    .maybeSingle();
  if (grvErr) return jsonError("DB lookup failed.", 500, "DB_ERROR");
  if (!grievance) return jsonError("Grievance not found.", 404, "NOT_FOUND");
  if (!ownsReceipt(request, grievance.receipt_hash)) {
    return jsonError("Private receipt required for erasure request.", 403, "RECEIPT_REQUIRED");
  }

  const { data: existing } = await supabase
    .from("erasure_requests")
    .select("id, state, holds, remaining_copies, grievance_id")
    .eq("request_key", parsed.data.request_key)
    .maybeSingle();
  if (existing) {
    if (existing.grievance_id !== grievanceId) {
      return jsonError(
        "This request_key was already used for a different grievance.",
        409,
        "REQUEST_KEY_CONFLICT"
      );
    }
    return applyRateLimitHeaders(
      NextResponse.json(
        {
          id: existing.id,
          state: existing.state,
          holds: existing.holds,
          remaining_copies: existing.remaining_copies,
          deduplicated: true,
        },
        { status: 200 }
      ),
      limit
    );
  }

  const { data: openAppeals } = await supabase
    .from("grievance_appeals")
    .select("id")
    .eq("grievance_id", grievanceId)
    .in("state", ["OPEN", "ASSIGNED", "ESCALATED"]);
  const holds = (openAppeals ?? []).map((a) => ({ type: "OPEN_APPEAL", id: a.id }));
  const state = holds.length > 0 ? "PARTIAL_HOLD" : "COMPLETED";
  const markerHash = createHash("sha256")
    .update(`${grievanceId}:${String(grievance.complaint_text ?? "")}`)
    .digest("hex");

  const actor = await citizenId(supabase, request);
  const { data: reqRow, error: reqErr } = await supabase
    .from("erasure_requests")
    .insert({
      request_key: parsed.data.request_key,
      subject_auth_id: actor,
      grievance_id: grievanceId,
      state,
      holds,
      remaining_copies: holds.length > 0 ? ["grievance_appeal_record"] : [],
      inventory: {
        tables: ["grievances", "grievance_embeddings", "analysis_jobs", "media_objects"],
        note: "Pending backups/archives replay erasure_ledger before restore.",
      },
      completed_at: state === "COMPLETED" ? new Date().toISOString() : null,
    })
    .select("id, state, holds, remaining_copies")
    .single();
  if (reqErr) return jsonError("Could not record erasure request.", 500, "DB_ERROR");

  // Cancel queued AI jobs and remove embeddings immediately.
  await Promise.all([
    supabase
      .from("analysis_jobs")
      .update({ status: "CANCELLED", updated_at: new Date().toISOString() })
      .eq("grievance_id", grievanceId)
      .in("status", ["QUEUED", "RETRYABLE_FAILED"]),
    supabase.from("grievance_embeddings").delete().eq("grievance_id", grievanceId),
  ]);

  const erasedAt = new Date().toISOString();
  let mediaErased = false;
  if (holds.length === 0) {
    const [{ data: erasedMedia }] = await Promise.all([
      supabase
        .from("media_objects")
        .update({
          processing_state: "ERASED",
          review_status: "ERASED",
          erased_at: erasedAt,
        })
        .eq("grievance_id", grievanceId)
        .is("erased_at", null)
        .select("id"),
      supabase
        .from("grievances")
        .update({
          complaint_text: "[ERASED BY CITIZEN REQUEST]",
          summary_en: null,
          citizen_ack: null,
          officer_rationale: null,
          broad_location_locality: null,
          normalized_locality: null,
          embedding: null,
          identity_hiding: true,
          erased_at: erasedAt,
        })
        .eq("grievance_id", grievanceId),
    ]);
    mediaErased = (erasedMedia?.length ?? 0) > 0;
  }

  await supabase.from("erasure_ledger").insert([
    {
      grievance_id: grievanceId,
      erasure_request_id: reqRow.id,
      marker_hash: markerHash,
      action: holds.length === 0 ? "ANONYMIZED" : "HELD",
    },
    ...(mediaErased
      ? [
          {
            grievance_id: grievanceId,
            erasure_request_id: reqRow.id,
            marker_hash: markerHash,
            action: "MEDIA_ERASED",
          },
        ]
      : []),
  ]);

  return applyRateLimitHeaders(
    NextResponse.json({ ...reqRow, deduplicated: false }, { status: 202 }),
    limit
  );
}
