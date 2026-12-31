import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import sharp from "sharp";
import type {SupabaseClient} from "@supabase/supabase-js";
import {POST} from "../../Frontend/app/api/v1/collective/route";
import {setSupabaseAdminForTest} from "../../Backend/lib/db/supabase";

test("M3 API enforces flag, actor, content bounds, image sanitization and review consent",async()=>{
  const flags=["NEXT_PUBLIC_M2_PREVIEW","NEXT_PUBLIC_M3_COLLECTIVE","NIVARAN_ENABLE_TEST_DB_HOOK"];
  const old=flags.map(k=>process.env[k]);
  for(const key of flags)process.env[key]="true";
  const issue=randomUUID(),actor=randomUUID();
  const calls:{p_input:{image:string};p_actor:string}[]=[];
  setSupabaseAdminForTest({
    auth:{getUser:async()=>({data:{user:{id:actor,phone:"verified",phone_confirmed_at:"today"}}})},
    rpc:async (_:string,args:typeof calls[number])=>{calls.push(args);return {data:{ok:true}};}
  } as unknown as SupabaseClient);
  const post=(data:object,auth=true)=>POST(new Request("https://test.invalid/api/v1/collective",{
    method:"POST",headers:auth?{Authorization:"Bearer valid"}:{},body:JSON.stringify(data)}));
  const photo={op:"submit",kind:"photo",issue,lang:"mr",body:"गळती",request:randomUUID()};
  try{
    process.env.NEXT_PUBLIC_M3_COLLECTIVE="false";
    assert.equal((await post({op:"read",issue})).status,404);
    process.env.NEXT_PUBLIC_M3_COLLECTIVE="true";
    assert.equal((await post({op:"queue"},false)).status,401);
    assert.equal((await post({op:"read",issue,actor})).status,400);
    assert.equal((await post({...photo,image:Buffer.from("not a jpeg").toString("base64")})).status,400);
    assert.equal((await post({...photo,image:Buffer.alloc(2097153).toString("base64")})).status,400);
    assert.equal((await post({...photo,kind:"comment",body:"x".repeat(601)})).status,400);
    assert.equal((await post({op:"review",issue,request:randomUUID(),entry:randomUUID(),version:1,
      decision:"approve",reason:"checked",screened:false})).status,400);
    assert.equal(calls.length,0);
    const bytes=await sharp({create:{height:50,width:1600,channels:3,background:"#abc"}})
      .withExif({IFD0:{Artist:"Private Photographer"}}).png().toBuffer();
    const result=await post({...photo,image:bytes.toString("base64")});
    assert.equal(result.status,200);
    assert.match(result.headers.get("cache-control")!,/no-store/);
    assert.equal(calls[0]?.p_actor,actor);
    const info=await sharp(Buffer.from(calls[0]!.p_input.image,"base64")).metadata();
    assert.equal(info.format,"jpeg");
    assert.equal(info.width,1024);
    assert.equal(info.exif,undefined);
    assert.equal((await post({op:"read",issue},false)).status,200);
    assert.equal(calls.at(-1)?.p_actor,null);
  }finally{
    setSupabaseAdminForTest(null);
    flags.forEach((key,i)=>{if(old[i]===undefined)delete process.env[key];else process.env[key]=old[i];});
  }
});
