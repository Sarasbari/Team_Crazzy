import { z } from "zod";
import { citizenId } from "@/lib/auth/citizen";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { NANDED_TALUKAS, TALUKA_LOCALITIES } from "@/lib/constants/nanded";
import { enforceRateLimit } from "@/lib/http/guards";

const home = { taluka: z.enum(NANDED_TALUKAS), locality: z.string().trim().max(80) };
const input = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("read") }),
  z.strictObject({ op: z.literal("profile"), name: z.string().trim().max(60),
    taluka: home.taluka.nullable(), locality: home.locality.nullable() }),
  z.strictObject({ op: z.literal("apply"), ...home, consent: z.literal(true) }),
  z.strictObject({ op: z.literal("review"), id: z.uuid(),
    decision: z.enum(["verified","rejected","revoked"]), reason: z.string().trim().min(4).max(180) }),
]).refine(x => !("taluka" in x) || (x.taluka === null ? x.locality === null :
  !!x.locality && TALUKA_LOCALITIES[x.taluka].includes(x.locality)));

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const limited = enforceRateLimit(request, "citizen-account", { limit: 60, windowMs: 60000 });
  if (limited) return limited;
  try {
    const db = getSupabaseAdmin();
    const actor = await citizenId(db, request);
    if (!actor) return reply({ error: "SIGN_IN" }, 401);
    const body = await request.text();
    if (body.length > 2048) return reply({ error: "SIZE" }, 413);
    const parsed = input.safeParse(JSON.parse(body));
    if (!parsed.success) return reply({ error: "INVALID" }, 400);
    const { data, error } = await db.rpc("citizen_account", { p_actor: actor, p_input: parsed.data });
    if (error?.code === "42501") return reply({ error: "DENIED" }, 403);
    if (error?.code === "23514") return reply({ error: "REFRESH" }, 409);
    if (error || !data) throw Error();
    return reply(data);
  } catch (error) {
    return error instanceof SyntaxError ? reply({ error: "INVALID" }, 400) : reply({ error: "UNAVAILABLE" }, 503);
  }
}
