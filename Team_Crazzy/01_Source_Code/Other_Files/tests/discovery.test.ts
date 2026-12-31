import test from "node:test";
import assert from "node:assert/strict";
import type {SupabaseClient} from "@supabase/supabase-js";
import {metres,rankFeed,type Issue,type Filters,type Source} from "../../Backend/lib/discovery";
import {POST} from "../../Frontend/app/api/v1/discovery/route";
import {setSupabaseAdminForTest} from "../../Backend/lib/db/supabase";

const now=Date.parse("2026-12-19T12:00:00Z");
const filters:Filters={view:"home",sort:"rank",radius:500};
function card(n:number,props:Partial<Issue>={}):Issue{
  const stamp=new Date(now-1000).toISOString();
  return {id:String(n).padStart(3,"0"),category:"C003",department:"D002",point:[19.12,77.3],
    locality:"CIDCO",audience:"public",urgency:"MEDIUM",status:"Submitted",updated:stamp,published:stamp,...props};
}
function source(...cards:Issue[]):Source{return {cards,subscriptions:[],home:null,unread:0};}

test("Nearby uses inclusive great-circle radii, excludes unknown points, and supports manual fallback",()=>{
  for(const radius of [500,1000,5000,10000] as const){
    const lat=19.12+(radius/6371000)*180/Math.PI;
    const items=source(card(1,{point:[lat,77.30]}),card(2,{point:[lat+0.00001,77.30]}),card(3,{point:null}));
    const page=rankFeed(items,{...filters,view:"nearby",point:[19.12,77.30],radius},now);
    assert.deepEqual(page.cards.map(c=>c.id),["001"]);
    assert.equal(page.cards[0]!.distance,radius);
    assert.equal(rankFeed(items,{...filters,view:"nearby",area:"CIDCO"},now).cards.length,3);
    assert.equal(rankFeed(items,{...filters,view:"nearby"},now).cards.length,0);
  }
  assert.equal(metres([0,0],[0,0]),0);
});

test("Home normalizes missing signals, promotes saved home and interests, and preserves stable pages",()=>{
  const items=source(card(1),card(2,{locality:"Taroda"}),card(3,{locality:"Itwara"}));
  items.home="Taroda";
  items.subscriptions=[{kind:"area",target:"Itwara",alerts:false}];
  assert.deepEqual(rankFeed(items,filters,now).cards.map(x=>x.id),["002","003","001"]);
  assert.deepEqual(rankFeed(items,{...filters,view:"following"},now).cards.map(x=>x.id),["003"]);
  const list=source(...Array.from({length:21},(_,i)=>card(21-i)));
  list.cards.push(card(30,{updated:new Date(now-14*86400000).toISOString()}));
  const p1=rankFeed(list,filters,now);
  assert.equal(p1.cards[9]!.reason,"older");
  const p2=rankFeed(list,{...filters,after:p1.after!},now);
  const p3=rankFeed(list,{...filters,after:p2.after!},now);
  assert.equal(new Set([...p1.cards,...p2.cards,...p3.cards].map(x=>x.id)).size,22);
  assert.equal(p3.after,null);
  list.cards.reverse();
  assert.deepEqual(rankFeed(list,filters,now),p1);
  assert.throws(()=>rankFeed(list,{...filters,after:"missing"},now),RangeError);
  const counts=source(card(1),card(2,{affected:10,confirmations:3}));
  assert.equal(rankFeed(counts,{...filters,sort:"impact"},now).cards[0]?.id,"002");
  assert.equal(rankFeed(counts,{...filters,confirmed:true},now).cards.length,1);
  assert.equal(rankFeed(counts,{...filters,department:"D001"},now).cards.length,0);
});

test("discovery requires valid sessions for private operations and keeps GPS out of database calls",async()=>{
  const flags=["NEXT_PUBLIC_M2_PREVIEW","NIVARAN_ENABLE_TEST_DB_HOOK"];
  const previous=flags.map(k=>process.env[k]);
  process.env.NIVARAN_ENABLE_TEST_DB_HOOK="true";
  process.env.NEXT_PUBLIC_M2_PREVIEW="true";
  const calls:unknown[]=[];
  setSupabaseAdminForTest({rpc:async (_:string,args:unknown)=>{
    calls.push(args);return {data:source(card(1))};
  }} as unknown as SupabaseClient);
  const post=(input:object)=>POST(new Request("https://test.invalid/api/v1/discovery",{method:"POST",body:JSON.stringify(input)}));
  try{
    const input={op:"feed",...filters,view:"nearby",point:[19.12,77.30]};
    assert.equal((await post({...input,located:Date.now()-301000})).status,400);
    assert.equal((await post({...input,actor:"spoofed"})).status,400);
    assert.equal((await post({op:"inbox"})).status,401);
    assert.equal((await post({op:"subscribe",kind:"area",target:"CIDCO",alerts:true,enabled:true})).status,401);
    const response=await post({...input,located:Date.now()});
    assert.equal(response.status,200);
    assert.match(response.headers.get("cache-control")!,/no-store/);
    assert.deepEqual(calls,[{p_actor:null,p_input:{op:"feed"}}]);
  }finally{
    setSupabaseAdminForTest(null);
    flags.forEach((key,i)=>{if(previous[i]===undefined)delete process.env[key];else process.env[key]=previous[i];});
  }
});
