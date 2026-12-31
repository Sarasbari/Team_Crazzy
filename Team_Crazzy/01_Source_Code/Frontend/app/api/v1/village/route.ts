import {citizenId} from "@/lib/auth/citizen";
import {getSupabaseAdmin} from "@/lib/db/supabase";
import {checkRateLimit,enforceRateLimit} from "@/lib/http/guards";
import {villageInput} from "@/lib/village";

function reply(data:unknown,status=200){
  return Response.json(data,{status,headers:{"Cache-Control":"private, no-store",Vary:"Authorization"}});
}

export async function POST(request:Request){
  if(process.env.NEXT_PUBLIC_M4_VILLAGE!=="true")return reply({error:"OFF"},404);
  if(enforceRateLimit(request,"village",{limit:160,windowMs:60000}))return reply({error:"LIMIT"},429);
  try{
    const reader=request.body?.getReader();
    if(!reader)return reply({error:"INVALID"},400);
    const chunks:Uint8Array[]=[];
    let size=0;
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>40000){await reader.cancel();return reply({error:"SIZE"},413);}
      chunks.push(value);
    }
    const parsed=villageInput.safeParse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
    if(!parsed.success)return reply({error:"INVALID"},400);
    const db=getSupabaseAdmin();
    const actor=await citizenId(db,request);
    const input=parsed.data;
    if(!actor && (input.op!=="board" || request.headers.has("authorization")))return reply({error:"SIGN_IN"},401);
    if(!["board","inbox"].includes(input.op) && !checkRateLimit({key:"village:"+actor,limit:35,windowMs:60000}).allowed)
      return reply({error:"LIMIT"},429);
    const {data,error}=await db.rpc("village_board",{p_actor:actor,p_input:input});
    if(error)return reply({error:"RETRY"},503);
    if(!data)return reply({error:"REFRESH"},409);
    return reply(data);
  }catch(error){
    return error instanceof SyntaxError?reply({error:"INVALID"},400):reply({error:"RETRY"},503);
  }
}
