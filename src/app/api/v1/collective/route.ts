import {z} from "zod";
import sharp from "sharp";
import {citizenId} from "@/lib/auth/citizen";
import {getSupabaseAdmin} from "@/lib/db/supabase";
import {checkRateLimit,enforceRateLimit} from "@/lib/http/guards";

const issue=z.uuid(),entry=z.uuid(),version=z.int().positive(),lang=z.enum(["en","hi","mr"]);
const write={issue,request:z.uuid()};
const body=z.string().trim().min(1).max(600).refine(value=>!value.includes("\0"));
const translation=z.strictObject({en:body.optional(),hi:body.optional(),mr:body.optional()});
const input=z.union([
  z.strictObject({op:z.literal("read"),issue}),
  z.strictObject({op:z.literal("media"),issue,entry}),
  z.strictObject({op:z.enum(["mine","queue"])}),
  z.strictObject({...write,op:z.literal("respond"),kind:z.enum(["affected","observed"]),enabled:z.boolean()}),
  z.strictObject({...write,op:z.literal("submit"),kind:z.enum(["comment","progress"]),body,lang}),
  z.strictObject({...write,op:z.literal("submit"),kind:z.enum(["photo","before","after"]),body,lang,
    image:z.string().max(2800000).base64()}),
  z.strictObject({...write,op:z.literal("submit"),kind:z.literal("link"),receipt:z.string().regex(/^GRV-\d{5,12}$/)}),
  z.strictObject({...write,op:z.literal("submit"),kind:z.literal("dispute"),target:entry.optional(),body,lang,
    choice:z.enum(["location","duplicate","outdated","misleading","abuse"])}),
  z.strictObject({...write,op:z.literal("submit"),kind:z.literal("repair"),choice:z.enum(["fixed","unresolved"]),body:body.optional(),lang}),
  z.strictObject({...write,op:z.enum(["appeal","retract"]),entry,version}),
  z.strictObject({...write,op:z.literal("review"),entry,version,
    decision:z.enum(["approve","deny","split","remove","reopen","partial","new_incident","upheld"]),
    reason:z.enum(["checked","privacy","unsafe","wrong_issue","insufficient","duplicate","investigate"]),
    screened:z.boolean(),translations:translation.optional()}).refine(x=>x.decision!=="approve"||x.screened),
]);

function reply(data:unknown,status=200){
  return Response.json(data,{status,headers:{"Cache-Control":"private, no-store",Vary:"Authorization"}});
}

async function readBody(request:Request){
  const reader=request.body?.getReader();
  if(!reader) return;
  const chunks:Uint8Array[]=[];
  let size=0;
  while(true){
    const {done,value}=await reader.read();
    if(done)break;
    size+=value.byteLength;
    if(size>2810000){await reader.cancel();return;}
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function cleanImage(encoded:string){
  const bytes=Buffer.from(encoded,"base64");
  if(bytes.length>2097152 || !(bytes[0]===255 && bytes[1]===216 || bytes.readUInt32BE(0)===0x89504e47))return;
  const picture=sharp(bytes,{limitInputPixels:12000000,failOn:"warning"});
  const info=await picture.metadata();
  if(!["jpeg","png"].includes(info.format) || (info.pages??1)>1) return;
  // Decode and re-encode into one bounded image. No original file, EXIF or client URL survives.
  const jpeg=await picture.rotate().resize(1024,1024,{fit:"inside",withoutEnlargement:true})
    .flatten({background:"#ffffff"}).jpeg({quality:78}).toBuffer();
  return jpeg.length<=524288?jpeg.toString("base64"):undefined;
}

export async function POST(request:Request){
  const unavailable=()=>reply({error:"UNAVAILABLE"},404);
  const invalid=()=>reply({error:"INVALID"},400);
  if(process.env.NEXT_PUBLIC_M3_COLLECTIVE!=="true"||process.env.NEXT_PUBLIC_M2_PREVIEW!=="true")return unavailable();
  if(enforceRateLimit(request,"collective",{limit:150,windowMs:60000}))return reply({error:"LIMIT"},429);
  try{
    const db=getSupabaseAdmin();
    const actor=await citizenId(db,request);
    const parsed=input.safeParse(await readBody(request));
    if(!parsed.success)return invalid();
    const action=parsed.data;
    if(!actor && (request.headers.has("authorization") || !["read","media"].includes(action.op)))
      return reply({error:"SIGN_IN"},401);
    if("request" in action && !checkRateLimit({key:"collective:"+actor,limit:30,windowMs:60000}).allowed)
      return reply({error:"LIMIT"},429);
    if("image" in action){
      const cleaned=await cleanImage(action.image).catch(()=>undefined);
      if(!cleaned)return invalid();
      action.image=cleaned;
    }
    const {data,error}=await db.rpc("collective",{p_actor:actor,p_input:action});
    if(error?.code==="23505")return reply({error:"REFRESH"},409);
    if(error)return reply({error:"RETRY"},503);
    if(data==null)return unavailable();
    return reply(data);
  }catch(error){return error instanceof SyntaxError?invalid():reply({error:"RETRY"},503);}
}
