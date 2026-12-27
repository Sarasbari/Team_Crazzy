import test from "node:test";
import assert from "node:assert/strict";
import {requestedActions} from "@/lib/services/staff-assistant";
for(const action of ["ASSIGN","ACCEPT","START","ESCALATE"])test("intent "+action,()=>{
 const available=[action];
 assert.deepEqual(requestedActions("What should I do next?",available),[]);
 assert.deepEqual(requestedActions("Please "+action+" this case.",available),[action]);
 assert.deepEqual(requestedActions("Do not "+action+" this case.",available),[]);
 assert.deepEqual(requestedActions("What should I do next? Please "+action+" this case.",available),[]);
 assert.deepEqual(requestedActions("Please "+action+" and then close the case.",available),[]);
});
