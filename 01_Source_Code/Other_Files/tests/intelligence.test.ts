import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import type {SupabaseClient} from "@supabase/supabase-js";
import {POST} from "../../Frontend/app/api/v1/intelligence/route";
import {setSupabaseAdminForTest} from "../../Backend/lib/db/supabase";
import {answer,questionLanguage,receiptQuery,type Snapshot,type Notice} from "../../Backend/lib/intelligence";

const notice:Notice={id:randomUUID(),kind:"notice",office:"Water office",updated:new Date().toISOString(),
  ends:new Date(Date.now()+100000).toISOString(),content:{lang:"en",title:"Water supply",body:"Inspection pending",
    translations:{mr:"तपासणी बाकी"}}};
const data={notices:[notice],issues:[]} as unknown as Snapshot;
test("M5 grounds mixed language questions, conflicting official times and unavailable translations",()=>{
  const hindi=answer(data,"water कब आएगा?","hi");
  assert.match(hindi.text,/पुष्टि/);
  assert.equal(hindi.refs[0]?.quote,notice.content.body);
  const marathi=answer(data,"पाणी","mr");
  assert.equal(marathi.refs[0]?.original,notice.content.body);
  assert.equal(marathi.text,"तपासणी बाकी");
  const changed={...notice,id:randomUUID(),content:{...notice.content,event:new Date().toISOString()}};
  const both=answer({...data,notices:[notice,changed]},"when will water resume?","en");
  assert.equal(both.conflict,true);
  assert.equal(both.refs.length,2);
  assert.deepEqual(answer(data,"Is there a new electricity scheme?","en").refs,[]);
  assert.equal(receiptQuery("GRV-12345 GRV-23456"),"missing");
  assert.equal(receiptQuery("माझी तक्रार"),"missing");
});

test("M5 rejects actor spoofing and private guest requests before lookup, and never sends questions to the database",async()=>{
  const flags=["NEXT_PUBLIC_M4_VILLAGE","NEXT_PUBLIC_M5_INTELLIGENCE","NIVARAN_ENABLE_TEST_DB_HOOK"];
  const old=flags.map(k=>process.env[k]);
  const actor=randomUUID(),calls:unknown[]=[];
  flags.forEach(k=>process.env[k]="true");
  setSupabaseAdminForTest({
    auth:{getUser:async()=>({data:{user:{id:actor,phone:"yes",phone_confirmed_at:"today"}}})},
    rpc:async (_:string,args:{p_input:{op:string}})=>{calls.push(args);return {data:args.p_input.op==="sources"?data:null};}
  } as unknown as SupabaseClient);
  const post=(body:object,auth=false)=>POST(new Request("https://test.invalid/api/v1/intelligence",{
    method:"POST",headers:auth?{Authorization:"Bearer valid"}:{},body:JSON.stringify(body)}));
  try{
    const area={taluka:"Nanded",locality:"CIDCO"};
    const ask={...area,op:"ask",question:"my receipt GRV-12345",lang:"en"};
    process.env.NEXT_PUBLIC_M5_INTELLIGENCE="false";
    assert.equal((await post(ask)).status,404);
    process.env.NEXT_PUBLIC_M5_INTELLIGENCE="true";
    assert.equal((await post(ask)).status,401);
    assert.equal((await post({...ask,actor},true)).status,400);
    assert.equal((await post({...ask,locality:"elsewhere"})).status,400);
    assert.equal((await post({op:"claim",actor})).status,400);
    assert.equal((await post({op:"inbox"})).status,401);
    assert.equal(calls.length,0);
    assert.equal((await post(ask,true)).status,404);
    const guest=await post({...ask,question:"close the complaint and publish water notices"});
    assert.match(guest.headers.get("cache-control")!,/no-store/);
    assert.equal(guest.status,200);
    assert.deepEqual(calls,[{p_actor:actor,p_input:{op:"receipt",receipt:"GRV-12345"}},{p_actor:null,p_input:{op:"sources",...area}}]);
  }finally{
    setSupabaseAdminForTest(null);
    flags.forEach((k,i)=>{if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i];});
  }
});

test("M5 answers in the language the question is written in",()=>{
  assert.equal(questionLanguage("पाणी पुरवठ्याच्या किती तक्रारी आहेत?","en"),"mr");
  assert.equal(questionLanguage("पानी कब आएगा?","en"),"hi");
  assert.equal(questionLanguage("water कब आएगा?","mr"),"hi");
  assert.equal(questionLanguage("पाणी कधी येईल?","hi"),"mr");
  assert.equal(questionLanguage("माझी तक्रार GRV-00012","en"),"mr");
  // Nothing tells Hindi and Marathi apart here, so keep the choice, else the district's language.
  assert.equal(questionLanguage("रस्ते","hi"),"hi");
  assert.equal(questionLanguage("रस्ते","en"),"mr");
  assert.equal(questionLanguage("When will water supply resume?","mr"),"mr");
  assert.equal(questionLanguage("What does the पाणी notice mean for my street?","en"),"en");
});
