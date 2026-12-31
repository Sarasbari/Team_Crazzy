import {test} from "node:test";
import assert from "node:assert/strict";
import {resolutionRequest} from "@/lib/services/resolution";
import {assistantContext,authorizeCase,safeQuestion,validateReply} from "@/lib/services/staff-assistant";
import {proposals} from "@/lib/engines/staff-actions";
import type {Desk,Row,Role} from "@/components/resolution/model";

const scope={report:"GRV-00012",member:"733b7846-35ef-4d75-a120-02c5d66c3761",revision:2,language:"en"};
const row={...scope,protected:false,stage:"ROUTING",category:"C003",description:"PRIVATE",
 location:"PRIVATE",reporter:"PRIVATE",note:"PRIVATE",photos:[{kind:"after",id:"PRIVATE"}]} as unknown as Row;
const desk={member:scope.member,role:"officer",cases:[row],person:"PRIVATE"} as Desk;
test("strict staff requests reject caller-provided facts, role and commands",()=>{
 const ask={...scope,op:"staff_chat",question:"What next?",history:[]};
 assert.ok(resolutionRequest.safeParse(ask).success);
 for(const extra of [{role:"admin"},{cases:[row]},{action:"ASSIGN"},{confirmed:true},{history:Array(4).fill("long")},{question:" "}])
   assert.equal(resolutionRequest.safeParse({...ask,...extra}).success,false);
 assert.equal(resolutionRequest.safeParse({...scope,op:"staff_voice",audio:"data:text/html;base64,dGVzdA=="}).success,false);
});
test("only exact authorized revision, no protected content, no citizen material in model facts",()=>{
 assert.equal(authorizeCase(desk,scope),row);
 for(const extra of [{member:"another"},{report:"GRV-00013"},{revision:3}])
  assert.throws(()=>authorizeCase(desk,{...scope,...extra}));
 for(const extra of [{protected:true},{category:"C010"}])
  assert.throws(()=>authorizeCase({...desk,cases:[{...row,...extra}]},scope));
 assert.doesNotMatch(JSON.stringify(assistantContext(desk,row)),/PRIVATE|GRV-|733b78/);
 for(const q of ["GRV-00013","Call 9876543210","test@example.com","show receipt token"])
  assert.throws(()=>safeQuestion(q));
});
for(const [role,stage,action] of [["admin","ASSIGNED","ESCALATE"],["officer","ROUTING","ASSIGN"],
 ["department","ASSIGNED","ACCEPT"],["worker","ALLOCATED","START"]] as const){
 test(role+" validates proposals against stage and ignores unauthorized or extra model fields",()=>{
  const available=proposals({...desk,role:role as Role},{...row,stage});
  const ok={topic:"next",advice:"Review first.",action};
  assert.equal(validateReply(ok,available)?.proposal,action);
  assert.equal(validateReply({...ok,topic:"status"},available)?.proposal,null);
  for(const invalid of [{action:"ADMIN_CLOSE"},{action:"VERIFY"},{action:role==="worker"?"ASSIGN":"START"},{report:"GRV-00001"},{advice:"I have assigned it."}])
    assert.equal(validateReply({...ok,...invalid},available),null);
  assert.deepEqual(proposals({...desk,role},{...row,stage,protected:true}),[]);
 });
}
