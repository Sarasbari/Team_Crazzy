import {test} from "node:test";
import assert from "node:assert/strict";
import {caseHeading, catalogLabel, translatedRows} from "../../Backend/lib/i18n/catalog";
import {localize} from "../../Frontend/components/resolution/model";

test("All category and department codes retain their values in all languages", () => {
  for (const [kind,size] of [["C",30],["D",20]] as const) {
    const records=Array.from({length:size},(_,i)=>({
      id:kind+String(i+1).padStart(3,"0"), name:"Source "+i, days:String(i)
    }));
    assert.deepEqual(translatedRows(localize("en"),records),records);
    for (const lang of ["hi","mr"] as const) {
      const result=translatedRows(localize(lang),records);
      result.forEach((row,i)=>{
        assert.match(row.name,/\p{Script=Devanagari}/u);
        assert.deepEqual({...row,name:"Source "+i},records[i]);
      });
    }
  }
});
test("Unknown IDs, including inherited object keys, fall back to source",()=>{
  for(const id of ["C099","constructor","__proto__",""]) {
    assert.equal(catalogLabel(localize("hi"),id,"Original"),"Original");
  }
  assert.equal(catalogLabel(localize("hi"),"D002"),"जल आपूर्ति विभाग");
  assert.equal(catalogLabel(localize("mr"),"D002"),"पाणीपुरवठा विभाग");
});
test("Staff localization preserves restricted and missing case titles",()=>{
  const row={category:"C003",title:"Pipeline leakage",protected:false};
  for(const lang of ["hi","mr"] as const){
    const t=localize(lang);
    assert.equal(caseHeading(t,row),catalogLabel(t,row.category));
    assert.equal(caseHeading(t,{...row,title:"Restricted",protected:true}),"गोपनीय");
    assert.equal(caseHeading(t,{...row,title:""}),"");
  }
});
