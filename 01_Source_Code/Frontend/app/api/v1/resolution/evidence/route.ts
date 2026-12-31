/** Repair evidence for staff. The database function decides who may do what. */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { portalSession } from "@/lib/auth/portal-session";
import { digest } from "@/lib/auth/receipt";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { citizenCopy, visualComparison, type EvidenceImages } from "@/lib/evidence/compare";
import { enforceRateLimit, rejectOversizedBody } from "@/lib/http/guards";
import { hideCitizen } from "@/lib/privacy/citizen";
import { proofBlockers, resolutionEnabled } from "@/lib/services/resolution";

const report = z.string().regex(/^GRV-\d{5,}$/);
const requestSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("view"), report }),
  z.strictObject({ op: z.literal("assess"), report, language: z.enum(["en", "hi", "mr"]) }),
  z.strictObject({ op: z.literal("accept"), report, reason: z.string().trim().min(5).max(500) }),
]);

const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "cache-control": "private, no-store" } });

async function check(auth: string, op: string, input: Record<string, unknown>) {
  const { data, error } = await getSupabaseAdmin().rpc("evidence_check", { p_auth: auth, p_op: op, p_input: input });
  if (error) throw error;
  return data;
}

/** The kind of problem reported, so the AI can say when a photo shows something else. */
async function jobName(rid: string): Promise<string | null> {
  const db = getSupabaseAdmin();
  const report = await db.from("grievances").select("category_id").eq("grievance_id", rid).maybeSingle();
  if (!report.data?.category_id) return null;
  const category = await db.from("category_master").select("subcategory")
    .eq("category_id", report.data.category_id).maybeSingle();
  return category.data?.subcategory ?? null;
}

async function assess(auth: string, rid: string, language: "en" | "hi" | "mr") {
  // "images" checks that this officer may see the report, so it runs before anything else is read.
  const images = (await check(auth, "images", { report: rid })) as EvidenceImages;
  const job = await jobName(rid).catch(() => null);
  const copies = await citizenCopy(images);
  // The AI's summary is shown to staff, so it is never given the citizen's name.
  const visual = await hideCitizen(getSupabaseAdmin(), [{ report: rid, text: images.complaint }])
    .then(([complaint]) => visualComparison({ ...images, job, complaint: complaint! }, language))
    .catch(() => null);
  // Nothing is stored when there is nothing to say, so a later visit tries again.
  if (visual || copies.length)
    await check(auth, "ai", {
      report: rid,
      proofs: images.photos.map((p) => p.id),
      findings: [...copies, ...(visual?.findings ?? [])],
      summary: visual?.summary ?? "",
    });
  return { compared: !!visual };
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
    rejectOversizedBody(request, 3000) ??
    enforceRateLimit(request, "evidence", { limit: 120, windowMs: 60_000 });
  if (blocked) return blocked;
  const { session } = portalSession(request);
  if (!session || !/^[a-f0-9]{64}$/.test(session)) return reply({}, 401);
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply({}, 422);
  const body = parsed.data;
  const auth = digest(session);

  try {
    if (body.op === "assess") {
      const limited = enforceRateLimit(request, "evidence-ai", { limit: 12, windowMs: 60_000 });
      return limited ?? reply(await assess(auth, body.report, body.language));
    }
    if (body.op === "accept" && (await proofBlockers(auth, body.report)).length) return reply({}, 422);
    const { op, ...input } = body;
    return reply(await check(auth, op, input));
  } catch (e) {
    const code = (e as { code?: string }).code;
    return reply(
      {},
      code === "42501" ? 403 : code?.startsWith("23") || code?.startsWith("22") ? 422 : code === "P0002" ? 401 : 503,
    );
  }
}
