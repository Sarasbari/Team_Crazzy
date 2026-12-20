import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { recordHttpRequestMetric } from "@/lib/telemetry/otel";

export const dynamic = "force-dynamic";

/**
 * Lightweight liveness/readiness probe. Public and intentionally discloses no
 * configuration details beyond whether the database is reachable.
 */
export async function GET() {
  const startedAt = Date.now();
  let dbStatus: "ok" | "error" = "ok";
  let dbError: string | null = null;

  try {
    const supabase = getSupabaseAdmin();
    const { error } = await supabase
      .from("departments")
      .select("department_id", { count: "exact", head: true });
    if (error) {
      dbStatus = "error";
      dbError = error.message;
    }
  } catch (err) {
    dbStatus = "error";
    dbError = err instanceof Error ? err.message : "Unknown database error";
  }

  const healthy = dbStatus === "ok";
  const latencyMs = Date.now() - startedAt;
  recordHttpRequestMetric({
    route: "/api/v1/system/health",
    method: "GET",
    status: healthy ? 200 : 503,
    durationMs: latencyMs,
  });

  return NextResponse.json(
    {
      status: healthy ? "ok" : "degraded",
      checks: { database: dbStatus },
      ...(dbError ? { error: dbError } : {}),
      latency_ms: latencyMs,
      timestamp: new Date().toISOString(),
    },
    { status: healthy ? 200 : 503 }
  );
}
