import { z } from "zod";
import { citizenId } from "@/lib/auth/citizen";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { enforceRateLimit } from "@/lib/http/guards";

const id = z.uuid();
const receipt = z.string().regex(/^GRV-\d{5,12}$/);
const actions = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("preview"), receipt }),
  z.strictObject({ op: z.literal("submit"), receipt, revision: z.string().regex(/^[a-f0-9]{32}$/),
    audience: z.enum(["public","local"]), consent: z.literal(true) }),
  z.strictObject({ op: z.literal("withdraw"), id }),
  z.strictObject({ op: z.literal("queue") }),
  z.strictObject({ op: z.literal("hold"), id }),
  z.strictObject({ op: z.literal("release"), id, screened: z.literal(true) }),
]);

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: {
    "Cache-Control": "private, no-store", Vary: "Authorization",
  } });
}

async function issues(request: Request, read: boolean) {
  const missing = () => reply({error:"NOT_FOUND"},404);
  if (process.env.NEXT_PUBLIC_M2_PREVIEW !== "true") return missing();
  const limit = enforceRateLimit(request,"issue-" + (read ? "read" : "review"),
    {limit: read ? 90 : 30,windowMs:60000});
  if (limit) return reply({error:"LIMIT"},429);
  try {
    const db = getSupabaseAdmin();
    const actor = await citizenId(db,request);
    if (!read && !actor) return reply({error:"SIGN_IN"},401);
    let input;
    if (read) {
      const key = id.safeParse(new URL(request.url).searchParams.get("id"));
      if (!key.success) return missing();
      input = { op:"read", id:key.data };
    } else {
      const raw = await request.text();
      if (raw.length > 1024) return reply({error:"INVALID"},400);
      const parsed = actions.safeParse(JSON.parse(raw));
      if (!parsed.success) return reply({error:"INVALID"},400);
      input = parsed.data;
    }
    const {data,error} = await db.rpc("publication_review",{p_actor:actor,p_input:input});
    if (error) return reply({error:"UNAVAILABLE"},503);
    return data == null ? missing() : reply(data);
  } catch (error) {
    return error instanceof SyntaxError ? reply({error:"INVALID"},400) : reply({error:"UNAVAILABLE"},503);
  }
}

export function GET(request: Request) { return issues(request,true); }
export function POST(request: Request) { return issues(request,false); }
