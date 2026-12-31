import test from "node:test";
import assert from "node:assert/strict";
import {morningBrief,inspectionRates} from "@/lib/engines/brief";
test("brief omits completed cases and surfaces danger before volume",()=>{
 const row={returned:false,id:"a",stage:"ASSIGNED",department:"D001",due:"2020-01-01"};
 const brief=morningBrief([row,{...row,id:"b",priority:"CRITICAL"},{...row,id:"c",stage:"CLOSED",priority:"CRITICAL"},
 {...row,id:"d",stage:"APPEAL"},{...row,id:"e",department:null}],Date.parse("2026-01-01"));
 assert.deepEqual(brief.map(x=>x.row.id),["b","d","e"]);
});
test("follow-up rate does not count missing inspections as evidence",()=>{
 assert.deepEqual(inspectionRates(100,20,72),{inspected:80,coverage:80,durable:90});
 assert.equal(inspectionRates(0,0,0).durable,null);
 assert.equal(inspectionRates(3,3,0).durable,null);
});
