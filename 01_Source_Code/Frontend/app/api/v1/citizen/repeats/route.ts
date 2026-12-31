/** Before a report is filed: has this account already reported it, and add to that one instead. */
import { z } from "zod";

import { citizenId } from "@/lib/auth/citizen";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { enforceRateLimit, rejectOversizedBody } from "@/lib/http/guards";
import { addToOwnReport, NotAdded, openOwnReports } from "@/lib/services/own-reports";

const requestSchema = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.literal("open"),
    taluka: z.string().max(100).nullable(),
    locality: z.string().max(200).nullable(),
    category: z.string().regex(/^C\d{3}$/).nullable(),
  }),
  z.strictObject({
    op: z.literal("add"),
    report: z.string().regex(/^GRV-\d{5,12}$/),
    note: z.string().trim().min(5).max(5000),
  }),
]);

const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "cache-control": "private, no-store" } });

export async function POST(request: Request): Promise<Response> {
  const origin = request.headers.get("origin");
  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    (origin && new URL(origin).host !== request.headers.get("host"))
  )
    return reply({}, 403);
  const blocked =
    rejectOversizedBody(request, 24_000) ??
    enforceRateLimit(request, "citizen-repeats", { limit: 30, windowMs: 60_000 });
  if (blocked) return blocked;
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply({}, 422);

  try {
    const db = getSupabaseAdmin();
    const owner = await citizenId(db, request);
    if (!owner) return reply({ error: "SIGN_IN" }, 401);
    if (parsed.data.op === "open") return reply({ reports: await openOwnReports(db, owner, parsed.data) });
    await addToOwnReport(db, owner, parsed.data.report, { note: parsed.data.note });
    return reply({ report: parsed.data.report });
  } catch (error: unknown) {
    if (error instanceof NotAdded) return reply({ error: error.reason }, 422);
    return reply({ error: "SERVICE_UNAVAILABLE" }, 503);
  }
}
