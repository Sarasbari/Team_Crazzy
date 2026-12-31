import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import type {SupabaseClient} from "@supabase/supabase-js";
import {POST} from "../../Frontend/app/api/v1/village/route";
import {setSupabaseAdminForTest} from "../../Backend/lib/db/supabase";
import {villageInput} from "../../Backend/lib/village";

const area={taluka:"Nanded",locality:"CIDCO"};
const draft={...area,op:"create",kind:"notice",id:randomUUID(),
  starts:new Date(Date.now()-1000).toISOString(),ends:new Date(Date.now()+3600000).toISOString()};
const content={title:"Local works",body:"Inspecting the pipeline",lang:"en"};

test("M4 rejects misleading sources, duplicate poll choices, personal data and invalid areas",()=>{
  const valid=(kind:string,extra={})=>villageInput.safeParse({...draft,kind,content:{...content,...extra}}).success;
  assert.equal(valid("scheme"),true);
  assert.equal(valid("community",{urgent:true}),false);
  assert.equal(valid("community",{body:"Call 9000000000"}),false);
  assert.equal(valid("notice",{attachment:"javascript:alert(1)"}),false);
  assert.equal(valid("notice",{translations:{en:"Replaced"}}),false);
  assert.equal(valid("poll",{options:[" Friday","friday"]}),false);
  assert.equal(valid("meeting",{venue:"Town hall"}),false);
  const project={department:"Water",source:"https://example.invalid/project",milestone:"Planning"};
  assert.equal(valid("project",project),true);
  assert.equal(valid("project",{...project,budget:"5000"}),false);
  assert.equal(valid("project",{...project,attachment:"https://example.invalid/photo"}),false);
  assert.equal(villageInput.safeParse({...draft,taluka:"Loha",content}).success,false);
  assert.equal(villageInput.safeParse({...draft,office:"Fake",content}).success,false);
});

test("village endpoint gates access and authenticates actors without trusting browser claims",async()=>{
  const flags=["NEXT_PUBLIC_M4_VILLAGE","NIVARAN_ENABLE_TEST_DB_HOOK"];
  const old=flags.map(k=>process.env[k]);
  const actor=randomUUID(),calls:unknown[]=[];
  process.env.NIVARAN_ENABLE_TEST_DB_HOOK="true";
  setSupabaseAdminForTest({
    auth:{getUser:async()=>({data:{user:{id:actor,phone:"yes",phone_confirmed_at:"today"}}})},
    rpc:async (name:string,args:unknown)=>{calls.push([name,args]);return {data:{ok:true}};}
  } as unknown as SupabaseClient);
  const post=(body:object,auth=false)=>POST(new Request("https://test.invalid/api/v1/village",{
    method:"POST",headers:auth?{Authorization:"Bearer valid"}:{},body:JSON.stringify(body)}));
  try{
    const board={op:"board",...area};
    process.env.NEXT_PUBLIC_M4_VILLAGE="false";
    assert.equal((await post(board)).status,404);
    process.env.NEXT_PUBLIC_M4_VILLAGE="true";
    assert.equal((await post({op:"inbox"})).status,401);
    assert.equal((await post({...draft,content})).status,401);
    assert.equal((await post({...board,actor},true)).status,400);
    assert.equal((await post({...board,extra:"a".repeat(40100)})).status,413);
    assert.equal(calls.length,0);
    const guest=await post(board);
    assert.match(guest.headers.get("cache-control")!,/no-store/);
    assert.equal((await post({...draft,content},true)).status,200);
    assert.deepEqual(calls,[["village_board",{p_actor:null,p_input:board}],["village_board",{p_actor:actor,p_input:{...draft,content}}]]);
  }finally{
    setSupabaseAdminForTest(null);
    flags.forEach((k,i)=>{if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i];});
  }
});
