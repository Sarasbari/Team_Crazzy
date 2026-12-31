/** Staff view of blocked instruction attempts. Signals only, never the text. */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { INJECTION_ACTION } from "@/lib/ai/injection-log";
import { portalSession } from "@/lib/auth/portal-session";
import { digest } from "@/lib/auth/receipt";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { enforceRateLimit, rejectOversizedBody } from "@/lib/http/guards";
import { resolutionEnabled, resolutionRpc } from "@/lib/services/resolution";

const requestSchema = z.strictObject({ report: z.string().regex(/^GRV-\d{5,}$/).nullable() });

const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "cache-control": "private, no-store" } });

export async function POST(request: NextRequest) {
  if (!resolutionEnabled()) return reply({}, 404);
  const origin = request.headers.get("origin");
  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    (origin && new URL(origin).host !== request.headers.get("host"))
  )
    return reply({}, 403);
  const blocked =
    rejectOversizedBody(request, 500) ??
    enforceRateLimit(request, "safety-log", { limit: 120, windowMs: 60_000 });
  if (blocked) return blocked;
  const { session } = portalSession(request);
  if (!session || !/^[a-f0-9]{64}$/.test(session)) return reply({}, 401);
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply({}, 422);
  const { report } = parsed.data;

  try {
    const desk = await resolutionRpc(digest(session), "list", {
      filter: "all",
      offset: 0,
      limit: 10,
      search: report ?? "",
    });
    // The whole log is the administrator's. An officer sees only a case their desk returns.
    const allowed =
      desk.role === "admin" ||
      (desk.role === "officer" && !!report && desk.cases.some((c: { report: string }) => c.report === report));
    if (!allowed) return reply({}, 403);
  } catch {
    return reply({}, 401);
  }

  let query = getSupabaseAdmin()
    .from("action_logs")
    .select("grievance_id,arguments,created_at")
    .eq("action", INJECTION_ACTION)
    .order("created_at", { ascending: false })
    .limit(20);
  if (report) query = query.eq("grievance_id", report);
  const { data, error } = await query;
  if (error) return reply({}, 503);
  return reply({
    flags: data.map((row) => {
      const args = (row.arguments ?? {}) as { injection_signals?: string[]; source?: string; retrieved_from?: string };
      return {
        report: row.grievance_id as string,
        at: row.created_at as string,
        signals: args.injection_signals ?? [],
        source: args.source ?? "complaint",
        retrievedFrom: args.retrieved_from ?? null,
      };
    }),
  });
}
