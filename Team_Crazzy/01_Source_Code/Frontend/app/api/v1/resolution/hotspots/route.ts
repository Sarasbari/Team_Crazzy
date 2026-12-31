/** Recurring hotspots for officers. The database function decides who may read and decide. */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { portalSession } from "@/lib/auth/portal-session";
import { digest } from "@/lib/auth/receipt";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { analyzeHotspots, type HotspotReport } from "@/lib/engines/hotspots";
import { enforceRateLimit, rejectOversizedBody } from "@/lib/http/guards";
import { resolutionEnabled } from "@/lib/services/resolution";

const reason = z.string().trim().min(5).max(500);
const key = z.string().min(1).max(4000);
const requestSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("list") }),
  z.strictObject({
    op: z.literal("approve"),
    key,
    reason,
    department: z.string().regex(/^D\d{3}$/),
    due: z.iso.date(),
  }),
  z.strictObject({ op: z.literal("dismiss"), key, reason }),
]);

interface Stored {
  reports: HotspotReport[];
  departments: { id: string; name: string }[];
  reviews: { key: string }[];
}

const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "cache-control": "private, no-store" } });

async function check(auth: string, op: string, input: Record<string, unknown>): Promise<Stored> {
  const { data, error } = await getSupabaseAdmin().rpc("hotspot_check", { p_auth: auth, p_op: op, p_input: input });
  if (error) throw error;
  return data as Stored;
}

function view(stored: Stored) {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const analysis = analyzeHotspots(stored.reports, today);
  return {
    recurring: analysis.recurring.slice(0, 50),
    recurringTotal: analysis.recurring.length,
    single: analysis.single.slice(0, 10),
    departments: stored.departments,
    reviews: stored.reviews,
  };
}

export async function POST(request: NextRequest) {
  if (!resolutionEnabled()) return reply({}, 404);
  const origin = request.headers.get("origin");
  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    (origin && new URL(origin).host !== request.headers.get("host"))
  )
    return reply({}, 403);
  const blocked =
    rejectOversizedBody(request, 6000) ??
    enforceRateLimit(request, "hotspots", { limit: 60, windowMs: 60_000 });
  if (blocked) return blocked;
  const { session } = portalSession(request);
  if (!session || !/^[a-f0-9]{64}$/.test(session)) return reply({}, 401);
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply({}, 422);
  const body = parsed.data;
  const auth = digest(session);

  try {
    const stored = await check(auth, "list", {});
    if (body.op === "list") return reply(view(stored));
    // Only a pattern that exists right now can be decided, with the cases it was built from.
    const found = view(stored).recurring.find((h) => h.key === body.key);
    if (!found) return reply({}, 409);
    const { op, ...input } = body;
    return reply(
      view(
        await check(auth, "decide", {
          ...input,
          decision: op === "approve" ? "APPROVED" : "DISMISSED",
          reports: found.incidents.flatMap((i) => i.reports.map((r) => r.report)),
        }),
      ),
    );
  } catch (e) {
    const code = (e as { code?: string }).code;
    return reply(
      {},
      code === "42501" ? 403 : code?.startsWith("23") || code?.startsWith("22") ? 422 : code === "P0002" ? 401 : 503,
    );
  }
}
