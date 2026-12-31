/** Departments that work on one case in turn. The database function decides who may do what. */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { portalSession } from "@/lib/auth/portal-session";
import { digest } from "@/lib/auth/receipt";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { nextStepByRule } from "@/lib/engines/next-step";
import { enforceRateLimit, rejectOversizedBody } from "@/lib/http/guards";
import { followUpStep } from "@/lib/services/gemini-intake";
import { resolutionEnabled } from "@/lib/services/resolution";
import { resolutionCatalog } from "@/lib/services/resolution-catalog";

const report = z.string().regex(/^GRV-\d{5,}$/);
const note = z.string().trim().max(500);
const requestSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("list"), report: report.nullable() }),
  z.strictObject({ op: z.literal("mine"), report }),
  z.strictObject({ op: z.literal("suggest"), report, language: z.enum(["en", "hi", "mr"]) }),
  z.strictObject({
    op: z.literal("add"),
    report,
    department: z.string().regex(/^D\d{3}$/),
    title: z.string().trim().min(2).max(150),
    days: z.int().min(1).max(90),
    key: z.uuid(),
  }),
  z.strictObject({ op: z.literal("remove"), report, step: z.int().positive(), note }),
  z.strictObject({ op: z.literal("send"), report, revision: z.int().nonnegative(), key: z.uuid(), note }),
]);

interface SuggestionContext {
  stage: string;
  department: string | null;
  description: string;
  planned: number;
}

const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "cache-control": "private, no-store" } });

const failure = (code: string | undefined) =>
  reply(
    {},
    code === "42501" ? 403 : code === "23505" || code === "40001" ? 409 : code?.startsWith("23") || code?.startsWith("22") ? 422 : code === "P0002" ? 401 : 503,
  );

/** The model first; fixed rules when it cannot be asked. Asked only while the officer is routing. */
async function suggest(context: SuggestionContext, language: string, signal: AbortSignal) {
  const { stage, department, description, planned } = context;
  if (planned || !department || stage === "CLOSED") return null;
  if (stage === "ROUTING") {
    try {
      const { departments } = await resolutionCatalog();
      return await followUpStep({ description, current: department, departments, language }, signal);
    } catch {
      // Fall through to the rules.
    }
  }
  return nextStepByRule(department, description);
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
    rejectOversizedBody(request, 2000) ??
    enforceRateLimit(request, "case-steps", { limit: 180, windowMs: 60_000 });
  if (blocked) return blocked;
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply({}, 422);
  const { op, ...input } = parsed.data;

  // A citizen proves ownership with the receipt code; staff with their session.
  const credential =
    op === "mine" ? request.headers.get("x-receipt-token") : portalSession(request).session;
  if (!credential || !/^[a-f0-9]{64}$/.test(credential)) return reply({}, 401);

  const call = (operation: string, body: Record<string, unknown>) =>
    getSupabaseAdmin().rpc("case_step", { p_auth: digest(credential), p_op: operation, p_input: body });

  if (parsed.data.op === "suggest") {
    const { data, error } = await call("context", { report: parsed.data.report });
    if (error) return failure(error.code);
    return reply({
      suggestion: await suggest(data as SuggestionContext, parsed.data.language, request.signal),
    });
  }

  const { data, error } = await call(op, input);
  return error ? failure(error.code) : reply(data);
}
