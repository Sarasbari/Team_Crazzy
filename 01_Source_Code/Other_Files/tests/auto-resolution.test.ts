import test from "node:test";
import assert from "node:assert/strict";
import { isInformationRequest, planAutoResolution } from "../../Backend/lib/engines/auto-resolution";
import { evaluateDeterministicPolicy } from "../../Backend/lib/engines/policy";
import { schedulerIntervalMs } from "../../Backend/lib/services/scheduler";
import type { CategoryMasterRow } from "../../Backend/lib/db/types";

const category: CategoryMasterRow = {
  category_id: "C014", category: "Revenue and Land Records", subcategory: "Land record correction request",
  responsible_department_id: "D006", responsible_department: "Revenue Department", default_assignee: "Officer",
  sla_days: 15, sensitive: false, identity_hiding: false, default_priority: "MEDIUM",
  auto_resolution_allowed: true, policy_note: "",
};

function plan(text: string, over: { confidence?: number; language?: string; row?: CategoryMasterRow; duplicate?: boolean } = {}) {
  const confidence = over.confidence ?? 0.95;
  return planAutoResolution({
    decision: evaluateDeterministicPolicy({
      categoryRow: over.row ?? category, preScreenSensitive: false, preScreenSignals: [],
      llmUrgencyCandidate: "LOW", llmConfidence: confidence, hasHighConfidenceDuplicate: over.duplicate,
    }),
    confidence, text, language: over.language ?? "en-IN", departmentName: "Revenue Department",
  });
}

test("routine information requests get the fixed answer in the citizen's language", () => {
  for (const [text, language, expected] of [
    ["How do I correct a land record entry in Islapur?", "en-IN", /pdeigr.*Source: https:\/\/nanded/s],
    ["भूमि अभिलेख कैसे सुधारें?", "hi-IN", /तलाठी/],
    ["जमिनीची नोंद कशी दुरुस्त करावी? माहिती हवी.", "mr-IN", /तलाठी/],
  ] as const) {
    const result = plan(text, { language });
    assert.ok(result.eligible, text);
    assert.match(result.answer, expected);
  }
});

test("problems, doubt and policy blocks stay with a person", () => {
  const ask = "How do I correct a land record entry?";
  assert.equal(plan("My land record has not changed for several weeks. How do I fix it?").eligible, false);
  assert.equal(plan("The office refused. What is the process?").eligible, false);
  assert.equal(plan("माझी नोंद अजून झालेली नाही, कशी करावी?").eligible, false);
  assert.equal(plan("Please correct my land record.").eligible, false);
  assert.equal(plan(ask, { confidence: 0.8 }).eligible, false);
  assert.equal(plan(ask, { duplicate: true }).eligible, false);
  assert.equal(plan(ask, { row: { ...category, auto_resolution_allowed: false } }).eligible, false);
  assert.equal(plan(ask, { row: { ...category, identity_hiding: true } }).eligible, false);
  assert.equal(plan("How do I get the pothole fixed?", { row: { ...category, category_id: "C001" } }).eligible, false);
});

test("the model reads intent but a reported problem always vetoes it", () => {
  assert.equal(isInformationRequest("Tell me the steps for a land record change.", true), true);
  assert.equal(isInformationRequest("How do I fix this?", false), false);
  assert.equal(isInformationRequest("My record is wrong, what do I do?", true), false);
});

test("the scheduler runs by default and can be turned off", () => {
  assert.equal(schedulerIntervalMs(undefined), 60_000);
  assert.equal(schedulerIntervalMs("0"), null);
  assert.equal(schedulerIntervalMs("1"), 5_000);
  assert.equal(schedulerIntervalMs("abc"), 60_000);
});
