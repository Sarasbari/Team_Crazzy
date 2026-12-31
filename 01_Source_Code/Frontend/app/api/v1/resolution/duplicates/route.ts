/** Closing a repeat report as a duplicate. The database function decides who may do what. */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { portalSession } from "@/lib/auth/portal-session";
import { digest } from "@/lib/auth/receipt";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { enforceRateLimit, rejectOversizedBody } from "@/lib/http/guards";
import { resolutionEnabled } from "@/lib/services/resolution";

const report = z.string().regex(/^GRV-\d{5,}$/);
const reason = z.string().trim().min(5).max(400);
const revision = z.int().nonnegative();
const requestSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("view"), report }),
  z.strictObject({ op: z.literal("close"), report, original: report, reason, revision, key: z.uuid() }),
  z.strictObject({ op: z.literal("reopen"), report, reason, revision }),
]);

const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "cache-control": "private, no-store" } });

const failure = (code: string | undefined) =>
  reply(
    {},
    code === "42501" ? 403 : code === "23505" || code === "40001" ? 409 : code?.startsWith("23") || code?.startsWith("22") ? 422 : code === "P0002" ? 401 : 503,
  );

export async function POST(request: NextRequest): Promise<NextResponse | Response> {
  if (!resolutionEnabled()) return reply({}, 404);
  const origin = request.headers.get("origin");
  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    (origin && new URL(origin).host !== request.headers.get("host"))
  )
    return reply({}, 403);
  const blocked =
    rejectOversizedBody(request, 2000) ??
    enforceRateLimit(request, "case-duplicates", { limit: 120, windowMs: 60_000 });
  if (blocked) return blocked;
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply({}, 422);
  const credential = portalSession(request).session;
  if (!credential || !/^[a-f0-9]{64}$/.test(credential)) return reply({}, 401);

  const { op, ...input } = parsed.data;
  const { data, error } = await getSupabaseAdmin().rpc("case_duplicate", {
    p_auth: digest(credential),
    p_op: op,
    p_input: input,
  });
  return error ? failure(error.code) : reply(data);
}
