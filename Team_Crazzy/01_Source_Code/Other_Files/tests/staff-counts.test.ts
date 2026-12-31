import test from "node:test";
import assert from "node:assert/strict";
import {clockReport,staffDashboard,judgeOutcomes} from "@/lib/services/staff-dashboard";
import {taskQueue} from "@/lib/engines/staff-queue";
import type {Desk} from "@/components/resolution/model";

test("judge includes only its clock report, with enrichment, once",async()=>{
  const clock={id:clockReport,alert:"SLA_SUPERVISOR"};
  const board=await staffDashboard(true,true,async source=>({
    items:source==="LIVE"?[clock,{id:"unrelated"}]:[{id:"demo"}],limited:false
  }));
  assert.deepEqual(board.items,[{id:"demo"},clock]);
  const dedup=await staffDashboard(true,true,async source=>{
    assert.equal(source,"SYNTHETIC_DEMO");
    return board;
  });
  assert.deepEqual(dedup,board);
});

test("ordinary training and production stay on their own sources",async()=>{
  for(const [local,judge] of [[false,false],[false,true],[true,false]] as const){
    const calls:string[]=[];
    await staffDashboard(local,judge,async source=>{
      calls.push(source);
      return {items:[],limited:false};
    });
    assert.deepEqual(calls,[local?"SYNTHETIC_DEMO":"LIVE"]);
  }
});

test("outcomes honor exclusions, department grouping and weighted duration",async()=>{
  const metric=(n:number,h:number)=>({reports:n,accepted:n,acceptance_hours:h,as_of:"today",
    breakdown:[{department:"D001",reports:n,closed:0,waiting:0,disputed:0}]});
  const base=metric(3,10), clock=[{id:clockReport}];
  const result=await judgeOutcomes(base,clock,async()=>metric(1,6));
  assert.equal(result.reports,4);
  assert.equal(result.acceptance_hours,9);
  assert.equal(result.breakdown[0]?.reports,4);
  assert.equal(await judgeOutcomes(base,clock,async()=>metric(0,0)),base);
  assert.equal(await judgeOutcomes(base,[...clock,{id:"other"}],async()=>assert.fail()),base);
});

test("task filters run before paging even when the first 100 cases do not match",async()=>{
  const cases=Array.from({length:125},(_,i)=>({report:String(i),escalated:i>=100}));
  const read=async (_:string,start:number,size:number)=>({
    member:"Dev",role:"admin",total:cases.length,cases:cases.slice(start,start+size)
  } as Desk);
  const result=await taskQueue("escalations",20,10,read);
  assert.equal(result.total,25);
  assert.deepEqual(result.cases.map(r=>r.report),["120","121","122","123","124"]);
  await assert.rejects(taskQueue("map",0,10,read),{code:"42501"});
  await assert.rejects(taskQueue("constructor",0,10,read),{code:"22023"});
  await assert.rejects(taskQueue("escalations",0,10,async(f,_,n)=>read(f,0,n)),{code:"40001"});
});
