import { z } from "zod";
import { citizenId } from "@/lib/auth/citizen";
import { getSupabaseAdmin } from "@/lib/db/supabase";
import { enforceRateLimit } from "@/lib/http/guards";
import { rankFeed } from "@/lib/discovery";
import { NANDED_HQ_LOCALITIES } from "@/lib/constants/nanded";
import { OFFICIAL_STATUSES } from "@/lib/constants/enums";

const area=z.enum(NANDED_HQ_LOCALITIES);
const category=z.enum(["C001","C003","C007"]);
const event=z.string().regex(/^[0-9a-f-]{32,36}$/);
const input=z.union([
  z.strictObject({op:z.literal("feed"),view:z.enum(["home","nearby","following","resolved"]),
    sort:z.enum(["rank","nearest","latest","impact","resolved"]),area:area.optional(),
    radius:z.union([z.literal(500),z.literal(1000),z.literal(5000),z.literal(10000)]),
    point:z.tuple([z.number().min(-90).max(90),z.number().min(-180).max(180)]).optional(),
    located:z.number().optional(),category:category.optional(),department:z.enum(["D001","D002","D003"]).optional(),
    status:z.enum(OFFICIAL_STATUSES).optional(),urgency:z.enum(["LOW","MEDIUM","HIGH","CRITICAL"]).optional(),
    days:z.int().min(1).max(365).optional(),confirmed:z.boolean().optional(),query:z.string().max(80).optional(),
    after:z.uuid().optional(),asOf:z.int().optional()}),
  z.strictObject({op:z.literal("detail"),id:z.uuid()}),
  z.strictObject({op:z.literal("preferences"),daily:z.boolean(),quiet:z.boolean()}),
  z.strictObject({op:z.literal("subscribe"),enabled:z.boolean(),alerts:z.boolean(),
    kind:z.enum(["issue","area","category"]),target:z.string().max(80)}).refine(v=>
      ({area,category,issue:z.uuid()})[v.kind].safeParse(v.target).success),
  z.strictObject({op:z.literal("inbox"),after:z.iso.datetime({offset:true}).optional(),event:event.optional()}),
  z.strictObject({op:z.literal("seen"),event}),
]);

function reply(body:unknown,status=200){
  return Response.json(body,{status,headers:{"Cache-Control":"private, no-store",Vary:"Authorization"}});
}

export async function POST(request:Request){
  const missing=()=>reply({error:"NOT_FOUND"},404);
  if(process.env.NEXT_PUBLIC_M2_PREVIEW!=="true") return missing();
  if(enforceRateLimit(request,"discovery",{limit:150,windowMs:60000})) return reply({error:"LIMIT"},429);
  const invalid=()=>reply({error:"INVALID"},400);
  try {
    const raw=await request.text();
    if(raw.length>1536) return invalid();
    const parsed=input.safeParse(JSON.parse(raw));
    if(!parsed.success) return invalid();
    const action=parsed.data;
    const now=Date.now();
    if(action.op==="feed"){
      if(action.point && (!action.located || now-action.located>300000 || action.located>now+10000)) return invalid();
      if(action.view==="nearby" && !action.point && !action.area) return invalid();
      if(action.sort==="nearest" && !action.point) return invalid();
      if(action.after && (!action.asOf || action.asOf>now || action.asOf<now-900000)) return invalid();
    }
    const db=getSupabaseAdmin();
    const actor=await citizenId(db,request);
    if(!actor && (request.headers.has("authorization") || !["feed","detail"].includes(action.op)))
      return reply({error:"SIGN_IN"},401);
    // GPS stays in request memory. No coordinate ever reaches the database or a map provider.
    const {data,error}=await db.rpc("discovery",{p_actor:actor,p_input:action.op==="feed"?{op:"feed"}:action});
    if(error) return reply({error:"UNAVAILABLE"},503);
    if(data==null) return missing();
    if(action.op==="feed") return reply(rankFeed(data,action,action.after?action.asOf!:now));
    if(action.op==="inbox") return reply({messages:data.slice(0,20),more:data.length>20});
    return reply(data);
  } catch(error){
    return error instanceof SyntaxError || error instanceof RangeError?invalid():reply({error:"UNAVAILABLE"},503);
  }
}
