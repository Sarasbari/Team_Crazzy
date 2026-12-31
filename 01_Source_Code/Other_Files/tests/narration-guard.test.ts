import test from "node:test";
import assert from "node:assert/strict";
import {checkNarration,type GeminiCall2Params} from "../../Backend/lib/ai/gemini";
const call:GeminiCall2Params={grievanceId:"GRV-00801",categoryId:"C004",categoryName:"Water supply",subcategory:null,
 language:"mr-IN",summaryEn:"Water outage",departmentId:"D002",departmentName:"Water",
 slaDays:5,workflowStage:"REVIEW_PENDING",status:"Submitted",sensitive:false,identityHiding:false,
 policyReasons:[],similarCaseIds:["GRV-00016"],duplicateCandidateIds:[],recurrence90dCount:0,slaAssessment:null};
const ok={citizen_ack:"GRV-00801 नोंदवली. कालावधी ५ दिवस.",officer_rationale:"Review C004 with D002. Historical reference GRV-00016."};
test("Marathi receipt and grounded officer precedent pass",()=>assert.equal(checkNarration(call,ok),null));
test("narrator rejects unsupported IDs, claims, languages and wrong SLA",()=>{
 for(const text of ["GRV-76543","C003","D005","resolved","closed","85%","rejected"])
  assert.ok(checkNarration(call,{...ok,officer_rationale:text}));
 for(const text of ["GRV-00801 assigned 5 days","GRV-00801 ७ दिवस","GRV-00016 ५ दिवस","५ दिवस","GRV-00801 ५ दिवस GRV-00016"])
  assert.ok(checkNarration(call,{...ok,citizen_ack:text}));
 assert.equal(checkNarration({...call,language:"en-IN"},{...ok,citizen_ack:"GRV-00801 assigned in 5 days"}),"UNCONFIRMED_ASSIGNMENT");
});
