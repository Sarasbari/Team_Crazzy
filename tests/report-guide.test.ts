import {test} from "node:test";
import assert from "node:assert/strict";
import {urgencyAlert,reportChecklist} from "@/lib/engines/report-guide";
import {reportFields} from "@/lib/engines/report-chat";
import {reviewDictation} from "@/lib/ai/dictation";

test("dangerous reports are flagged in all three languages",()=>{
 assert.equal(urgencyAlert("There is a live wire on the road"),"wire");
 assert.equal(urgencyAlert("रस्त्यावर उघडी तार आहे"),"wire");
 assert.equal(urgencyAlert("हमारे घर में पानी घुस गया"),"flood");
 assert.equal(urgencyAlert("Gas leak near the school"),"gas");
 assert.equal(urgencyAlert("There is an open manhole"),"fall");
 assert.equal(urgencyAlert("The garbage heap caught fire"),"fire");
});
test("ordinary reports are not flagged",()=>{
 assert.equal(urgencyAlert("Pothole near the fire station"),null);
 assert.equal(urgencyAlert("काम पूर्ण झाले नाही"),null);
 assert.equal(urgencyAlert(""),null);
});
test("the checklist asks for proof only where it helps",()=>{
 const leak=reportChecklist(reportFields("Pipe leak","CIDCO","C003"),"C003",0);
 assert.deepEqual(leak.map(x=>[x.key,x.done]),[["problem",true],["location",true],["since",false],["impact",false],["evidence",false]]);
 const outage=reportChecklist(reportFields("No water","","C004"),"C004",0);
 assert.equal(outage.some(x=>x.key==="evidence"),false);
});
test("voice cleanup drops fillers and stutters but keeps meaning",()=>{
 assert.equal(reviewDictation("Hmm, the the pipe is, you know, leaking").draft,"The pipe is leaking");
 assert.equal(reviewDictation("अँ, पाईप गळत आहे").draft,"पाईप गळत आहे");
 assert.equal(reviewDictation("धीरे धीरे पानी बह रहा है").draft,"धीरे धीरे पानी बह रहा है");
 assert.equal(reviewDictation("I like this road").draft,"I like this road");
});
