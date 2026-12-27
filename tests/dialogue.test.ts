import test from "node:test";
import assert from "node:assert/strict";
import {relevantTurns,redactTurns,type Exchange} from "@/lib/engines/dialogue";
const at=new Date().toISOString();
const pair:Exchange[]=[{speaker:"assistant",body:"What happened?",via:"prompt",at},
 {speaker:"citizen",body:"Water stopped in Kinwat and potholes near school",via:"voice",at}];
test("split conversations keep the actual prompt and in-scope excerpt only",()=>{
 const water=relevantTurns(pair,"Water stopped in Kinwat");
 assert.equal(water.length,2);
 assert.equal(water[1]?.body,"Water stopped in Kinwat");
 assert.equal(water[1]?.via,"voice");
 assert.equal(relevantTurns(pair,"potholes near school")[1]?.body,"potholes near school");
 assert.deepEqual(relevantTurns(pair,"Edited away"),[]);
});
test("private identifiers are masked before storage",()=>{
 const safe=redactTurns([{...pair[1]!,body:"Contact test@example.com or 9000000000"}]);
 assert.doesNotMatch(JSON.stringify(safe),/9000000000|example/);
});
