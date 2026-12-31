import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {resolutionFixture} from "./resolution-fixture";
import {evaluateDeterministicPolicy} from "@/lib/engines/policy";
import {categories} from "./cleanup-fixture";

test("a citizen correction blocks autonomous routing even with high confidence",()=>{
  const result=evaluateDeterministicPolicy({categoryRow:categories[0]!,llmConfidence:.99,
    categoryConflict:true,llmUrgencyCandidate:"HIGH",preScreenSensitive:false,preScreenSignals:[]});
  assert.equal(result.workflow_stage,"REVIEW_PENDING");
  assert.ok(result.rule_ids.includes("CATEGORY_CONFLICT"));
  assert.equal(result.resolution_eligible,false);
});

test("Paper claim preserves language, receipt, protection and one analysis lease",async t=>{
  const {db,rpc}=await resolutionFixture();
  t.after(()=>db.close());
  await db.exec(readFileSync("Other_Files/scripts/paper-intake.sql","utf8"));
  const auth="a".repeat(64),key=randomUUID(),lease=randomUUID();
  const take=(token=auth)=>db.query<{r:{report:string;claimed:boolean}}>(
    "select paper_claim($1,$2,$3,$4,$5,$6,$7,$8,$9) r",
    [key,"b".repeat(64),token,"किनवट उघडी तार","C010",false,"mr-IN",lease,"Kinwat"]);
  const {report,claimed}=(await take()).rows[0]!.r;
  assert.ok(claimed);
  await assert.rejects(take(),/already running/);
  await assert.rejects(take("e".repeat(64)));
  const row=(await db.query("select language,normalized_taluka,sensitive,workflow_stage from grievances where grievance_id=$1",[report])).rows[0];
  assert.deepEqual(row,{language:"mr-IN",normalized_taluka:"Kinwat",sensitive:true,workflow_stage:"ANALYZING"});
  await db.query("update grievances set analysis_claim=null,workflow_stage='FAILED_ANALYSIS' where grievance_id=$1",[report]);
  const result=await rpc(auth,"finalize",{report,category:"C010"});
  assert.equal(result.report,report);
  assert.equal((await take()).rows[0]!.r.claimed,false);
});
