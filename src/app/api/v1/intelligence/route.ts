import {z} from "zod";
import {citizenId} from "@/lib/auth/citizen";
import {getSupabaseAdmin} from "@/lib/db/supabase";
import {enforceRateLimit} from "@/lib/http/guards";
import {NANDED_TALUKAS,TALUKA_LOCALITIES} from "@/lib/constants/nanded";
import {villageInput} from "@/lib/village";
import {answer,privateAnswer,receiptQuery,summarise} from "@/lib/intelligence";
import {civicPrompt,generateCivicText} from "@/lib/ai/civic-gemini";

const area={taluka:z.enum(NANDED_TALUKAS),locality:z.string().max(80)};
const lang=z.enum(["en","mr","hi"]);
const schema=z.discriminatedUnion("op",[
  z.strictObject({op:z.literal("ask"),...area,lang,ai:z.boolean().optional(),question:z.string().trim().min(1).max(400)}),
  z.strictObject({op:z.literal("summary"),...area,lang,ai:z.boolean().optional()}),
  z.strictObject({op:z.literal("register"),...area}),
  z.strictObject({op:z.literal("import"),...area,id:z.uuid(),checked:z.literal(true),content:z.record(z.string(),z.unknown())}),
  z.strictObject({op:z.literal("preferences"),...area,weekly:z.boolean(),nearby:z.boolean(),urgent:z.boolean(),desktop:z.boolean()}),
  z.strictObject({op:z.literal("inbox")}),
  z.strictObject({op:z.literal("seen"),key:z.string().max(240)}),
  z.strictObject({op:z.literal("claim")}),
  z.strictObject({op:z.literal("ready"),lease:z.uuid()}),
  z.strictObject({op:z.literal("ack"),lease:z.uuid(),result:z.enum(["sent","retry","failed"])}),
]);
function reply(data:unknown,status=200){
  return Response.json(data,{status,headers:{"Cache-Control":"private, no-store",Vary:"Authorization"}});
}
export async function POST(request:Request){
  if(process.env.NEXT_PUBLIC_M5_INTELLIGENCE!=="true"||process.env.NEXT_PUBLIC_M4_VILLAGE!=="true")return reply({error:"OFF"},404);
  if(enforceRateLimit(request,"intelligence",{limit:120,windowMs:60000}))return reply({error:"LIMIT"},429);
  const reader=request.body?.getReader();
  if(!reader)return reply({error:"INVALID"},400);
  try{
    let size=0;
    const parts:Uint8Array[]=[];
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.length;
      if(size>40000){await reader.cancel();return reply({error:"SIZE"},413);}
      parts.push(value);
    }
    const parsed=schema.safeParse(JSON.parse(Buffer.concat(parts).toString("utf8")));
    if(!parsed.success)return reply({error:"INVALID"},400);
    const x=parsed.data;
    if("taluka" in x&&!TALUKA_LOCALITIES[x.taluka].includes(x.locality))return reply({error:"AREA"},400);
    if((x.op==="claim"||x.op==="ready"||x.op==="ack"||x.op==="preferences"&&x.desktop)&&process.env.NEXT_PUBLIC_M5_BROWSER_ALERTS!=="true")
      return reply({error:"OFF"},403);
    const db=getSupabaseAdmin();
    const actor=await citizenId(db,request);
    const receipt=x.op==="ask"?receiptQuery(x.question):null;
    if(!actor&&(request.headers.has("authorization")||receipt||(x.op!=="ask"&&x.op!=="summary")))return reply({error:"SIGN_IN"},401);
    if(receipt==="missing")return reply({error:"RECEIPT"},400);
    const rpc=async(input:unknown)=>{
      const {data,error}=await db.rpc("civic_intelligence",{p_actor:actor,p_input:input});
      if(error)throw new Error("Unavailable");
      return data;
    };
    const unavailable=()=>reply({error:"UNAVAILABLE"},404);
    if(x.op==="ask"||x.op==="summary"){
      if(receipt){
        const record=await rpc({op:"receipt",receipt});
        return record?reply(privateAnswer(record,x.lang)):unavailable();
      }
      const scope={locality:x.locality,taluka:x.taluka};
      const canGenerate=!!actor&&process.env.M5_GEMINI_ENABLED==="true"&&!!process.env.GEMINI_API_KEY?.trim();
      const load=async()=>{
        const data=await rpc({op:x.op==="ask"?"sources":"summary",...scope});
        return x.op==="ask"?answer(data,x.question,x.lang):summarise(data,scope,x.lang);
      };
      const local=await load();
      if(!x.ai)return reply({...local,canGenerate});
      const question=x.op==="ask"?x.question:undefined;
      const prompt=canGenerate?civicPrompt(local,x.lang,question):null;
      if(!prompt||enforceRateLimit(request,"civic-gemini",{limit:10,windowMs:60000}))
        return reply({...local,canGenerate,ai:null});
      const ai=await generateCivicText(prompt,request.signal).catch(()=>null);
      // Visibility, end times and corrections can change during generation.
      const fresh=await load();
      const unchanged=JSON.stringify(prompt)===JSON.stringify(civicPrompt(fresh,x.lang,question))&&
        JSON.stringify(local.refs)===JSON.stringify(fresh.refs);
      return reply({...fresh,canGenerate,ai:unchanged?ai:null});
    }
    if(x.op==="import"||x.op==="register"){
      const rows=await rpc({op:"register",taluka:x.taluka,locality:x.locality});
      if(!rows)return unavailable();
      const valid=rows.filter((r:{id:string;content:unknown;valid_until:string})=>villageInput.safeParse({
        op:"create",kind:"project",id:r.id,taluka:x.taluka,locality:x.locality,content:r.content,
        starts:new Date().toISOString(),ends:new Date(r.valid_until).toISOString(),
      }).success);
      if(x.op==="register")return reply(valid);
      if(!valid.some((r:{id:string})=>r.id===x.id))return unavailable();
    }
    const result=await rpc(x);
    return result==null?unavailable():reply(result);
  }catch(error){return error instanceof SyntaxError?reply({error:"INVALID"},400):reply({error:"UNAVAILABLE"},503);}
}
