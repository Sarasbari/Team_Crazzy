import { z } from "zod";
import { NextResponse } from "next/server";

import { flagInjection } from "@/lib/ai/injection-log";
import { ownsReceipt } from "@/lib/auth/receipt";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { enforceRateLimit, rejectOversizedBody } from "@/lib/http/guards";
import { jsonError, normalizeGrievanceIdParam } from "@/lib/http/responses";
import { isValidAnswer } from "@/lib/policy-pack/evaluate";
import { outstandingQuestions, type ActivePolicy } from "@/lib/policy-pack/questions";

type Context = { params: Promise<{ id: string }> };

const answersSchema = z.strictObject({
  answers: z.record(z.string().max(40), z.union([z.string().max(300), z.number(), z.boolean()])),
});

/** The case, its saved answers and the active policy, for the holder of its receipt only. */
async function load(request: Request, context: Context) {
  const id = normalizeGrievanceIdParam((await context.params).id);
  const supabase = getSupabaseAdmin();
  const { data: row } = await supabase
    .from("grievances")
    .select("grievance_id,category_id,status,receipt_hash")
    .eq("grievance_id", id)
    .maybeSingle();
  if (!row || !ownsReceipt(request, row.receipt_hash)) return null;
  const open = row.status === "Submitted" || row.status === "In Progress";
  // Errors here mean activation is not installed: there is nothing to ask.
  const { data: state } = await supabase.from("policy_state").select("version").maybeSingle();
  if (!open || !row.category_id || !state) return { supabase, id, category: "", policy: null, answers: {} };
  const [{ data: version }, { data: saved }] = await Promise.all([
    supabase.from("policy_versions").select("snapshot").eq("version", state.version).maybeSingle(),
    supabase.from("policy_cases").select("answers").eq("report", id).maybeSingle(),
  ]);
  return {
    supabase,
    id,
    category: row.category_id as string,
    policy: (version?.snapshot ?? null) as ActivePolicy | null,
    answers: (saved?.answers ?? {}) as Record<string, unknown>,
  };
}

const reply = (questions: unknown[]) =>
  NextResponse.json({ questions }, { headers: { "cache-control": "no-store" } });

export async function GET(request: Request, context: Context) {
  const limited = enforceRateLimit(request, "policy-questions", { limit: 60, windowMs: 60_000 });
  if (limited) return limited;
  const found = await load(request, context);
  if (!found) return jsonError("Report not found.", 404, "NOT_FOUND");
  return reply(found.policy ? outstandingQuestions(found.policy, found.category, found.answers) : []);
}

export async function POST(request: Request, context: Context) {
  const blocked =
    rejectOversizedBody(request, 4000) ??
    enforceRateLimit(request, "policy-answers", { limit: 30, windowMs: 60_000 });
  if (blocked) return blocked;
  const body = answersSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return jsonError("Invalid answers.", 422, "INVALID_ANSWERS");
  const found = await load(request, context);
  if (!found) return jsonError("Report not found.", 404, "NOT_FOUND");
  const { policy, category, answers, supabase, id } = found;
  if (!policy) return reply([]);

  const asked = outstandingQuestions(policy, category, answers);
  const accepted: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body.data.answers)) {
    const field = asked.find((f) => f.id === key);
    if (!field || !isValidAnswer(field, value)) return jsonError(`Invalid answer: ${field?.id ?? "unknown"}`, 422, "INVALID_ANSWERS");
    accepted[key] = value;
  }
  const merged = { ...answers, ...accepted };
  const remaining = outstandingQuestions(policy, category, merged);
  const { error } = await supabase.rpc("policy_save_answers", {
    p_report: id,
    p_answers: accepted,
    p_missing: remaining.map((f) => f.id),
  });
  if (error) return jsonError("Answers could not be saved. Try again.", 503, "SAVE_FAILED");
  await flagInjection(supabase, id, "follow_up", Object.values(accepted).filter((v) => typeof v === "string"));
  return reply(remaining);
}
