/** Administrator only. Lives under /resolution so the desk's session cookie reaches it. */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { portalSession } from "@/lib/auth/portal-session";
import { digest } from "@/lib/auth/receipt";
import { enforceRateLimit, rejectOversizedBody } from "@/lib/http/guards";
import { applyPolicy, markDemoCase, policyOverview, previewPolicy } from "@/lib/policy-pack/admin";
import { rewindPolicy, ruleWall, tryBrokenUpdate, verifyPolicy } from "@/lib/policy-pack/wall";
import { resolutionEnabled, resolutionRpc } from "@/lib/services/resolution";

const csv = z.string().max(400_000);
const files = z.strictObject({
  departments: csv.optional(),
  categories: csv.optional(),
  fields: csv.optional(),
  localRules: csv.optional(),
});
const version = z.number().int().min(1).max(6);
const requestSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("overview") }),
  z.strictObject({ op: z.literal("preview"), version, files }),
  z.strictObject({ op: z.literal("activate"), version, files }),
  z.strictObject({ op: z.literal("reset") }),
  z.strictObject({ op: z.literal("wall") }),
  z.strictObject({ op: z.literal("verify") }),
  z.strictObject({ op: z.literal("rewind") }),
  z.strictObject({ op: z.literal("broken") }),
  z.strictObject({
    op: z.literal("mark"),
    report: z.string().regex(/^GRV-\d{5,}$/),
    submittedOn: z.iso.date().nullable(),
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
    rejectOversizedBody(request, 1_700_000) ??
    enforceRateLimit(request, "policy-admin", { limit: 60, windowMs: 60_000 });
  if (blocked) return blocked;

  const { session } = portalSession(request);
  if (!session || !/^[a-f0-9]{64}$/.test(session)) return reply({}, 401);
  let actor: string;
  try {
    const desk = await resolutionRpc(digest(session), "list", { filter: "all", offset: 0, limit: 1, search: "" });
    if (desk.role !== "admin") return reply({}, 403);
    actor = String(desk.person ?? "admin");
  } catch {
    return reply({}, 401);
  }

  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply({}, 422);
  const body = parsed.data;
  try {
    if (body.op === "overview") return reply(await policyOverview());
    if (body.op === "preview") return reply(await previewPolicy(body.version, body.files));
    if (body.op === "activate") return reply(await applyPolicy(body.version, body.files, actor, false));
    if (body.op === "reset") return reply(await applyPolicy(1, {}, actor, true));
    if (body.op === "wall") return reply(await ruleWall());
    if (body.op === "verify") return reply(await verifyPolicy());
    if (body.op === "rewind") return reply(await rewindPolicy(actor));
    if (body.op === "broken") return reply(await tryBrokenUpdate(actor));
    await markDemoCase(body.report, body.submittedOn);
    return reply({});
  } catch (error: unknown) {
    const code = (error as { code?: string }).code;
    // 40001: a case moved while deciding. P0002: no open case with that ID.
    return reply({}, code === "40001" ? 409 : code === "P0002" || code === "23514" ? 422 : 503);
  }
}
