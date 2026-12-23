import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import {
  applyRateLimitHeaders,
  enforceDistributedRateLimitDecision,
  ROUTE_RATE_BUDGETS,
} from "@/lib/http/rate-limit-redis";
import { jsonError } from "@/lib/http/responses";
import { toPublicOpen311Request } from "@/lib/open311";

/**
 * Open311 GeoReport v2 — single masked request lookup by public_request_id (UUID).
 * Applies the exact same privacy rules as the list endpoint.
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const limit = await enforceDistributedRateLimitDecision(
    request,
    "open311:read",
    ROUTE_RATE_BUDGETS["open311:read"]
  );
  if (limit.response) return limit.response;

  const { id } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    return jsonError("Invalid Open311 service_request_id.", 400, "INVALID_ID");
  }

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("grievances")
    .select(
      "public_request_id, category_id, category, status, normalized_taluka, normalized_locality, submission_date, updated_at"
    )
    .eq("public_request_id", id)
    .eq("sensitive", false)
    .eq("identity_hiding", false)
    .is("erased_at", null)
    .maybeSingle();

  if (error) return jsonError("Could not load request.", 500, "DB_ERROR");
  if (!data) return jsonError("Request not found.", 404, "NOT_FOUND");

  return applyRateLimitHeaders(
    NextResponse.json([toPublicOpen311Request(data)], {
      status: 200,
      headers: { "Cache-Control": "public, max-age=60" },
    }),
    limit
  );
}
