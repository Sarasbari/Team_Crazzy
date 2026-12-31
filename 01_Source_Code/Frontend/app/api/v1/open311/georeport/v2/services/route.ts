import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import {
  applyRateLimitHeaders,
  enforceDistributedRateLimitDecision,
  ROUTE_RATE_BUDGETS,
} from "@/lib/http/rate-limit-redis";
import { jsonError } from "@/lib/http/responses";

/**
 * Open311 GeoReport v2 — GET /services.json (Task 8).
 * Exposes the authoritative 30 civic categories (C001–C030) with zero internal/PII data.
 */
export async function GET(request: Request) {
  const limit = await enforceDistributedRateLimitDecision(
    request,
    "open311:read",
    ROUTE_RATE_BUDGETS["open311:read"]
  );
  if (limit.response) return limit.response;

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("category_master")
    .select("category_id, category, subcategory, responsible_department, sla_days")
    .order("category_id", { ascending: true });

  if (error) return jsonError("Could not load Open311 services.", 500, "DB_ERROR");

  const services = (data ?? []).map((row) => ({
    service_code: row.category_id,
    service_name: `${row.category} — ${row.subcategory}`,
    description: `Handled by ${row.responsible_department} (target SLA: ${row.sla_days} days).`,
    metadata: false,
    type: "realtime",
    group: row.category,
  }));

  return applyRateLimitHeaders(
    NextResponse.json(services, {
      status: 200,
      headers: { "Cache-Control": "public, max-age=300" },
    }),
    limit
  );
}
