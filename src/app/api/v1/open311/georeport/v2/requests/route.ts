import { NextResponse } from "next/server";
import { z } from "zod";
import { citizenId } from "@/lib/auth/citizen";
import { digest, newReceipt } from "@/lib/auth/receipt";
import { runPreLlmSafetyScreen } from "@/lib/ai/safety";
import { flagInjection } from "@/lib/ai/injection-log";
import { inferTalukaFromLocality, normalizeLocality, normalizeTaluka } from "@/lib/constants/nanded";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import {
  applyRateLimitHeaders,
  enforceDistributedRateLimitDecision,
  ROUTE_RATE_BUDGETS,
} from "@/lib/http/rate-limit-redis";
import { jsonError } from "@/lib/http/responses";
import { toPublicOpen311Request } from "@/lib/open311";

/**
 * Open311 GeoReport v2 — masked allowlisted public list & intake adapter (Task 8).
 *
 * Privacy invariants (identical on list and detail endpoints):
 * - Excludes sensitive/protected rows completely.
 * - Excludes exact coordinates, free text, contact details, evidence and internal notes.
 * - Uses `public_request_id` (UUID), never exposing private receipt credentials.
 */

export async function GET(request: Request) {
  const rateLimit = await enforceDistributedRateLimitDecision(
    request,
    "open311:read",
    ROUTE_RATE_BUDGETS["open311:read"]
  );
  if (rateLimit.response) return rateLimit.response;

  const url = new URL(request.url);
  const serviceCode = url.searchParams.get("service_code")?.trim() || null;
  const rawLimit = Number(url.searchParams.get("limit") ?? 25);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(rawLimit, 100)) : 25;

  const supabase = getSupabaseAdmin();
  let query = supabase
    .from("grievances")
    .select(
      "public_request_id, category_id, category, status, normalized_taluka, normalized_locality, submission_date, updated_at"
    )
    .eq("sensitive", false)
    .eq("identity_hiding", false)
    .is("erased_at", null)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (serviceCode) query = query.eq("category_id", serviceCode);

  const { data, error } = await query;
  if (error) return jsonError("Could not load Open311 requests.", 500, "DB_ERROR");

  return applyRateLimitHeaders(
    NextResponse.json((data ?? []).map(toPublicOpen311Request), {
      status: 200,
      headers: { "Cache-Control": "public, max-age=60" },
    }),
    rateLimit
  );
}

const open311CreateSchema = z.object({
  service_code: z.string().regex(/^C\d{3}$/).optional(),
  description: z.string().trim().min(10).max(2000),
  area: z.string().trim().max(120).optional(),
  taluka: z.string().trim().max(120).optional(),
  consent: z.literal(true),
});

export async function POST(request: Request) {
  const rateLimit = await enforceDistributedRateLimitDecision(
    request,
    "open311:write",
    ROUTE_RATE_BUDGETS["open311:write"]
  );
  if (rateLimit.response) return rateLimit.response;

  const supabase = getSupabaseAdmin();
  const actor = await citizenId(supabase, request);
  if (!actor) return jsonError("Verified sign-in required.", 401, "SIGN_IN");

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("Invalid JSON body.", 400, "INVALID_JSON");
  }

  const parsed = open311CreateSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(parsed.error.issues.map((i) => i.message).join("; "), 400, "VALIDATION_ERROR");
  }

  const normalizedLocality = normalizeLocality(parsed.data.area ?? null);
  const normalizedTaluka =
    normalizeTaluka(parsed.data.taluka ?? null) ?? inferTalukaFromLocality(normalizedLocality);
  const receipt = newReceipt(request);
  const screen = runPreLlmSafetyScreen(parsed.data.description);
  const idemKey = request.headers.get("idempotency-key")?.trim() || null;

  const { data, error } = await supabase.rpc("create_intake", {
    p_key: idemKey ? `open311:${digest(`${actor}:${idemKey}`)}` : null,
    p_hash: digest(JSON.stringify(parsed.data)),
    p_row: {
      complaint_text: parsed.data.description,
      language: "en-IN",
      broad_location_taluka: parsed.data.taluka ?? normalizedTaluka,
      broad_location_locality: parsed.data.area ?? normalizedLocality,
      normalized_taluka: normalizedTaluka,
      normalized_locality: normalizedLocality,
      receipt_hash: digest(receipt),
      sensitive: screen.pre_screen_sensitive,
      identity_hiding: true,
    },
  });
  if (error || !data) return jsonError("Could not submit Open311 request.", 500, "DB_ERROR");

  await flagInjection(supabase, data.grievance_id, "complaint", [parsed.data.description]);

  // Tag channel=open311 and fetch public_request_id without exposing receipt_hash.
  const { data: pubRow } = await supabase
    .from("grievances")
    .update({ channel: "open311" })
    .eq("grievance_id", data.grievance_id)
    .select("public_request_id")
    .single();

  return applyRateLimitHeaders(
    NextResponse.json(
      [
        {
          service_request_id: pubRow?.public_request_id ?? null,
          service_notice: "Request recorded via Open311 adapter and queued for policy review.",
        },
      ],
      { status: 201, headers: { "Cache-Control": "no-store" } }
    ),
    rateLimit
  );
}
