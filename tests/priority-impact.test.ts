import assert from "node:assert/strict";
import test from "node:test";
import {operationalPriority,reportedImpact} from "@/lib/engines/impact";
test("only explicit population estimates affect priority, without inventing an emergency",()=>{
 const impact=reportedImpact("सुमारे १०० घरांना पाणी नाही");
 assert.equal(impact?.count,100);
 assert.equal(reportedImpact("500 reports over 3 days"),null);
 assert.equal(operationalPriority("MEDIUM","LOW",impact,0),"HIGH");
 assert.equal(operationalPriority("LOW","CRITICAL",null,0),"CRITICAL");
 assert.equal(operationalPriority("HIGH","LOW",impact,20),"HIGH");
});
