/** Escalations after a dispute or missed deadline. The database function decides who may see and do what. */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { portalSession } from "@/lib/auth/portal-session";
import { digest } from "@/lib/auth/receipt";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { enforceRateLimit, rejectOversizedBody } from "@/lib/http/guards";
import { resolutionEnabled } from "@/lib/services/resolution";

const report = z.string().regex(/^GRV-\d{5,}$/);
const requestSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("mine"), report }),
  z.strictObject({ op: z.literal("list") }),
  z.strictObject({ op: z.literal("jump"), report }),
]);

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
    enforceRateLimit(request, "escalation", { limit: 120, windowMs: 60_000 });
  if (blocked) return blocked;
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply({}, 422);
  const { op, ...input } = parsed.data;

  // A citizen proves ownership with the receipt code; staff with their session.
  const credential =
    op === "mine" ? request.headers.get("x-receipt-token") : portalSession(request).session;
  if (!credential || !/^[a-f0-9]{64}$/.test(credential)) return reply({}, 401);

  const { data, error } = await getSupabaseAdmin().rpc("escalation_check", {
    p_auth: digest(credential),
    p_op: op,
    p_input: input,
  });
  if (!error) return reply(data);
  const code = error.code;
  return reply(
    {},
    code === "42501" ? 403 : code?.startsWith("23") || code?.startsWith("22") ? 422 : code === "P0002" ? 404 : 503,
  );
}
