import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import type {SupabaseClient} from "@supabase/supabase-js";
import {civicPrompt,validateCivicText} from "../../Backend/lib/ai/civic-gemini";
import {POST} from "../../Frontend/app/api/v1/intelligence/route";
import {setSupabaseAdminForTest} from "../../Backend/lib/db/supabase";
import type {Answer} from "../../Backend/lib/intelligence";

const ref={id:randomUUID(),title:"Water supply",quote:"Pipe inspection",authority:"Office",updated:"today"};
const local:Answer={text:"internal text",conflict:false,refs:[{...ref,type:"notice"}]};
const sentence={key:"S1",support:"Pipe inspection",text:"The notice mentions a pipe inspection."};
test("Civic Gemini filters private material, rejects invented support, dates, links and unknown citations",()=>{
  for(const type of ["issue","receipt"] as const)assert.equal(civicPrompt({...local,refs:[{...ref,type}]},"en"),null);
  assert.equal(civicPrompt({...local,conflict:true},"en"),null);
  assert.equal(civicPrompt({...local,refs:[{...ref,type:"notice",quote:"Contact me@example.org"}]},"en"),null);
  const prompt=civicPrompt(local,"en","when will supply resume for personal-name?")!;
  assert.doesNotMatch(JSON.stringify(prompt),/internal text|personal-name|Office|today/);
  const validate=(override:object)=>validateCivicText(prompt,JSON.stringify({sentences:[{...sentence,...override}]}));
  assert.equal(validate({}),sentence.text+" [S1]");
  for(const change of [{key:"S2"},{support:"Invented"},{text:"Tomorrow"},{text:"At ३ pm"},{text:"Visit https://example.org"}])
    assert.throws(()=>validate(change));
});

test("Civic route skips private and guest generation, falls back on outage and rechecks withdrawal after AI",async t=>{
  const env={NIVARAN_ENABLE_TEST_DB_HOOK:"true",NEXT_PUBLIC_M4_VILLAGE:"true",NEXT_PUBLIC_M5_INTELLIGENCE:"true",
    M5_GEMINI_ENABLED:"true",GEMINI_API_KEY:"isolated"};
  const old=Object.keys(env).map(k=>[k,process.env[k]] as const);
  Object.assign(process.env,env);
  const actor=randomUUID();
  let visible=true,requests=0,offline=false;
  const notice={id:ref.id,office:"Office",kind:"notice",updated:new Date().toISOString(),
    ends:new Date(Date.now()+60000).toISOString(),content:{title:ref.title,body:ref.quote,lang:"en"}};
  setSupabaseAdminForTest({
    auth:{getUser:async()=>({data:{user:{id:actor,phone:"yes",phone_confirmed_at:"today"}}})},
    rpc:async(_:string,args:{p_input:{op:string}})=>({data:args.p_input.op==="receipt"?
      {status:"Submitted",updated:notice.updated}:{notices:visible?[notice]:[],issues:[]}}),
  } as unknown as SupabaseClient);
  t.mock.method(globalThis,"fetch",async()=>{
    requests++;
    if(offline)return Response.json({error:{code:403,message:"denied"}},{status:403});
    visible=false;
    return Response.json({candidates:[{finishReason:"STOP",content:{parts:[{text:JSON.stringify({sentences:[sentence]})}]}}]});
  });
  const post=async(question:string,auth=true)=>(await POST(new Request("https://test.invalid/api/v1/intelligence",{
    method:"POST",headers:auth?{Authorization:"Bearer valid"}:{},
    body:JSON.stringify({op:"ask",question,lang:"en",taluka:"Nanded",locality:"CIDCO",ai:true})}))).json();
  try{
    assert.equal((await post("GRV-12345")).refs[0].type,"receipt");
    assert.equal((await post("water",false)).ai,null);
    assert.equal(requests,0);
    offline=true;
    const fallback=await post("water");
    assert.equal(fallback.ai,null);
    assert.equal(fallback.refs[0].quote,ref.quote);
    assert.ok(requests>0);
    offline=false;
    const withdrawn=await post("water");
    assert.equal(withdrawn.ai,null);
    assert.deepEqual(withdrawn.refs,[]);
  }finally{
    setSupabaseAdminForTest(null);
    for(const [k,v] of old){if(v===undefined)delete process.env[k];else process.env[k]=v;}
  }
});
