import assert from "node:assert/strict";
import test from "node:test";
import {seededCity} from "../../scripts/seed-city";
import {digest} from "@/lib/auth/receipt";
import type {Desk} from "@/components/resolution/model";
import {authorizeCase,assistantContext,requestedActions} from "@/lib/services/staff-assistant";

test("each assistant gets the signed-in member's projection and no write through chat",async t=>{
 const city=await seededCity(0);
 t.after(()=>city.db.close());
 const list=async(role:string,person:string,search:string)=>{
   const auth=digest(await city.sessionFor(role,person));
   return await city.rpc(auth,"list",{filter:"all",search,limit:10,offset:0}) as Desk;
 };
 for(const [role,person,report,action] of [
   ["officer","Mira","GRV-00049","ASSIGN"],
   ["department","Lead D003","GRV-00083","ACCEPT"],
   ["worker","Crew D003","GRV-00012","START"],
   ["admin","Dev","GRV-00083","ESCALATE"],
 ] as const){
   await t.test(role,async()=>{
     const desk=await list(role,person,report);
     assert.equal(desk.role,role);
     const scope={report,revision:desk.cases[0]!.revision,member:desk.member};
     const row=authorizeCase(desk,scope);
     const facts=assistantContext(desk,row);
     assert.ok(facts.available.includes(action));
     assert.deepEqual(requestedActions("What should I do next?",facts.available),[]);
     assert.deepEqual(requestedActions("What should I do next? Please "+action+" this case.",facts.available),[]);
     assert.deepEqual(requestedActions("Please "+action+" this case",facts.available),[action]);
     assert.deepEqual(requestedActions("Do not "+action,facts.available),[]);
     assert.deepEqual(requestedActions("Close and reject this case",facts.available),[]);
     assert.throws(()=>authorizeCase(desk,{...scope,member:crypto.randomUUID()}));
     assert.throws(()=>authorizeCase(desk,{...scope,revision:scope.revision+1}));
     const again=await list(role,person,report);
     assert.equal(again.cases[0]?.revision,scope.revision);
   });
 }
 const away=await list("department","Lead D002","GRV-00083");
 const other=await list("worker","Relief D003","GRV-00012");
 assert.equal(away.cases.length,0);
 assert.equal(other.cases.length,0);
 const restricted=(await city.db.query<{id:string}>("select grievance_id id from grievances where sensitive limit 1")).rows[0]!.id;
 for(const [role,name] of [["officer","Mira"],["admin","Dev"]] as const){
   const d=await list(role,name,restricted);
   assert.throws(()=>authorizeCase(d,{report:restricted,member:d.member,revision:d.cases[0]!.revision}));
 }
});
