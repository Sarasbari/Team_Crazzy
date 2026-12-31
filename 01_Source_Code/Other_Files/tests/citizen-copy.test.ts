import assert from "node:assert/strict";
import test from "node:test";
import {publicLabel,sampleNotice} from "@/components/citizen/public-label";
import {UI_LABELS} from "@/lib/i18n/ui-labels";

test("citizen category and department names are readable in every portal language",()=>{
 for(const [prefix,count] of [["C",30],["D",20]] as const){
  for(let i=1;i<=count;i++){
   const id=prefix+String(i).padStart(3,"0");
   for(const language of [0,1,2]){
    const name=publicLabel((...names)=>names[language]!,id);
    assert.ok(name&&!/^[CD]\d{3}$/.test(name),id);
   }
  }
 }
 for(const labels of Object.values(UI_LABELS))assert.notEqual(labels.slaLabel,"SLA");
});
test("only the built-in sample receives simplified instructions",()=>{
 const text="84 reports in the training history belong to the Water Supply Department. Use C003 for a pipeline leak.";
 assert.equal(sampleNotice("District office",text),text);
 assert.equal(sampleNotice("Nanded training office","A real update"),"A real update");
 assert.match(sampleNotice("Nanded training office",text),/^84 sample reports/);
 assert.doesNotMatch(sampleNotice("Nanded training office",text),/C003/);
});
