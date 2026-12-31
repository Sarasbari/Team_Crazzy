import test from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { GET, POST } from "../../Frontend/app/api/v1/issues/route";
import { setSupabaseAdminForTest } from "../../Backend/lib/db/supabase";

test("issue routes default off, derive identity and never cache a visibility decision", async () => {
  const flags = ["NEXT_PUBLIC_M2_PREVIEW","NIVARAN_ENABLE_TEST_DB_HOOK"];
  const old = flags.map(key=>process.env[key]);
  process.env.NIVARAN_ENABLE_TEST_DB_HOOK="true";
  delete process.env.NEXT_PUBLIC_M2_PREVIEW;
  const calls: unknown[] = [];
  const id = "11111111-1111-4111-8111-111111111111";
  const db = {
    auth:{getUser:async()=>({data:{user:{id:"actor",phone:"verified",phone_confirmed_at:"today"}}})},
    rpc:async (name:string,params:unknown)=>{
      calls.push([name,params]);
      return {data:null};
    },
  };
  setSupabaseAdminForTest(db as unknown as SupabaseClient);
  const url = "https://example.test/api/v1/issues?id="+id;
  const post = (body:unknown,signed=true)=>POST(new Request(url,{
    method:"POST",headers:signed?{Authorization:"Bearer valid"}:{},body:JSON.stringify(body),
  }));
  try {
    assert.equal((await GET(new Request(url))).status,404);
    assert.equal((await post({op:"queue"})).status,404);
    process.env.NEXT_PUBLIC_M2_PREVIEW="true";
    assert.equal((await post({op:"queue"},false)).status,401);
    assert.equal((await post({op:"queue",actor:"staff"})).status,400);
    assert.equal((await post({op:"release",id})).status,400);
    assert.equal((await post({op:"preview",receipt:"GRV-00801",title:"raw"})).status,400);
    assert.equal(calls.length,0);
    for(const response of [await GET(new Request(url)),await post({op:"queue"})]){
      assert.equal(response.status,404);
      assert.deepEqual(await response.json(),{error:"NOT_FOUND"});
      assert.match(response.headers.get("cache-control")!,/no-store/);
      assert.equal(response.headers.get("vary"),"Authorization");
    }
    assert.deepEqual(calls,[
      ["publication_review",{p_actor:null,p_input:{op:"read",id}}],
      ["publication_review",{p_actor:"actor",p_input:{op:"queue"}}],
    ]);
  } finally {
    setSupabaseAdminForTest(null);
    flags.forEach((key,i)=>{ if(old[i]===undefined) delete process.env[key]; else process.env[key]=old[i]; });
  }
});
