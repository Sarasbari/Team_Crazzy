/** Linked department tasks. The database function decides who may do what. */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { portalSession } from "@/lib/auth/portal-session";
import { digest } from "@/lib/auth/receipt";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { enforceRateLimit, rejectOversizedBody } from "@/lib/http/guards";
import { resolutionEnabled } from "@/lib/services/resolution";

const report = z.string().regex(/^GRV-\d{5,}$/);
const department = z.string().regex(/^D\d{3}$/);
const requestSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("list"), report: report.nullable() }),
  z.strictObject({
    op: z.literal("add"),
    report,
    department,
    title: z.string().trim().min(2).max(150),
    due: z.iso.datetime(),
    required: z.boolean(),
    after: z.array(z.uuid()).max(10),
    key: z.uuid(),
  }),
  z.strictObject({
    op: z.literal("act"),
    task: z.uuid(),
    revision: z.int().nonnegative(),
    action: z.enum(["START", "NOTE", "DONE", "TRANSFER", "RESOLVE", "CANCEL"]),
    note: z.string().trim().max(500).optional(),
    department: department.optional(),
  }),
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
    rejectOversizedBody(request, 3000) ??
    enforceRateLimit(request, "linked-tasks", { limit: 180, windowMs: 60_000 });
  if (blocked) return blocked;
  const { session } = portalSession(request);
  if (!session || !/^[a-f0-9]{64}$/.test(session)) return reply({}, 401);
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply({}, 422);
  const { op, ...input } = parsed.data;

  const { data, error } = await getSupabaseAdmin().rpc("case_task", {
    p_auth: digest(session),
    p_op: op,
    p_input: input,
  });
  if (!error) return reply(data);
  const { code } = error;
  return reply(
    {},
    code === "42501" ? 403 : code === "23505" || code === "40001" ? 409 : code?.startsWith("23") || code?.startsWith("22") ? 422 : code === "P0002" ? 401 : 503,
  );
}
