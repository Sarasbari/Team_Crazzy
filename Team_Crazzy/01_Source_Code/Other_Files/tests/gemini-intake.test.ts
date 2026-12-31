import test from "node:test";
import assert from "node:assert/strict";
import {validateIntake} from "@/lib/services/gemini-intake";
import {verifyAssessment} from "@/lib/services/visual-review";
import {createHmac} from "node:crypto";
import {resolutionRequest} from "@/lib/services/resolution";
const master=[{category_id:"C001",subcategory:"Roads",sensitive:false,identity_hiding:false},
 {category_id:"C010",subcategory:"Electrical",sensitive:true,identity_hiding:true}];
const issue=(quote:string,category="C001")=>({category,quotes:[quote],hint:"Check site"});
const response={reply:"Review both drafts. Where?",ready:false,suggestions:["Tomorrow"],issues:[issue("Hole at A"),issue("Hole at B")]};
test("distinct sites can use one category, stop questions and preserve source",()=>{
 const out=validateIntake(response,"Hole at A and Hole at B",master);
 assert.equal(out.ready,true);
 assert.equal(out.reply,"Review both drafts.");
 assert.deepEqual(out.suggestions,[]);
 assert.deepEqual(out.issues.map(i=>i.body),["Hole at A","Hole at B"]);
});
test("reject invented, dropped, overlapping, unknown and protected multi-case output",()=>{
 for(const bad of [issue("Invented"),issue("Hole at A"),issue("Hole"),issue("Hole at B","C010"),issue("Hole at B","C007")])
  assert.throws(()=>validateIntake({...response,issues:[issue("Hole at A"),bad]},"Hole at A and Hole at B",master));
});
test("one issue always keeps the entire citizen text including corrections",()=>{
 const text="Hole at A\nCorrection: B";
 assert.equal(validateIntake({...response,issues:[issue("Hole at A")]},text,master).issues[0]?.body,text);
});
test("media assessment is bound to content, complaint, category and verdict",()=>{
 const key=process.env.GEMINI_API_KEY;
 try{
  process.env.GEMINI_API_KEY="synthetic";
  const src="data:video/webm;base64,example";
  const signature=createHmac("sha256","synthetic").update(JSON.stringify(["C001","Road",src,"related","Visible"])).digest("hex");
  const v={signature,state:"related" as const,reason:"Visible"};
  assert.equal(verifyAssessment("C001",src,v,"Road").state,"related");
  for(const result of [verifyAssessment("C002",src,v,"Road"),verifyAssessment("C001",src+"A",v,"Road"),verifyAssessment("C001",src,v,"Else"),verifyAssessment("C001",src,{...v,state:"mismatch"},"Road")])assert.equal(result.state,"unchecked");
 }finally{if(key===undefined)delete process.env.GEMINI_API_KEY;else process.env.GEMINI_API_KEY=key}
});
test("no frame substitution or client-supplied staff summary context",()=>{
 assert.equal(resolutionRequest.safeParse({op:"draft",description:"Test roads",visual:{category:"C001",frames:["data:image/jpeg;base64,AA=="],language:"en"}}).success,false);
 assert.equal(resolutionRequest.safeParse({op:"staff_chat",brief:true,question:"Summarize",history:[],member:crypto.randomUUID(),revision:0,language:"en",report:"GRV-00001",dialogue:[]}).success,false);
});

test("the assistant cannot issue a receipt or keep asking after a complete Hindi report",()=>{
 const result=validateIntake({...response,reply:"आपकी समस्या दर्ज कर ली गई है। किस वार्ड में है?",issues:[issue("गांव")]},
 "हमारे गांव किनवट में तीन दिन से पानी नहीं आ रहा है। लगभग 80 परिवार प्रभावित हैं।",master);
 assert.equal(result.ready,true);
 assert.doesNotMatch(result.reply,/दर्ज कर|\?/);
 assert.equal(result.suggestions.length,0);
});
