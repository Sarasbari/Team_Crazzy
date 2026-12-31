import assert from "node:assert/strict";
import { test } from "node:test";

import { nextStepByRule } from "@/lib/engines/next-step";
import { splitIssues } from "@/lib/engines/split-issues";

test("a water or drain repair that damaged a road suggests Public Works next", () => {
  for (const text of [
    "A water pipe burst and has damaged the road near the school",
    "A water pipe is leaking. The road above it is broken",
    "Pipe leak has left a big pothole",
    "The drain burst and the road has caved in",
    "पाइप फटने से सड़क खराब हो गई है",
    "पाइप फुटल्यामुळे रस्ता खचला आहे",
  ]) {
    assert.equal(nextStepByRule("D002", text)?.department, "D001", text);
  }
  assert.equal(nextStepByRule("D003", "Blocked drain broke up the road")?.department, "D001");
});

test("no follow-up is suggested without reported road damage", () => {
  for (const text of [
    "A water pipe is leaking near the road",
    "A damaged pipe near the road is leaking",
    "The streetlight is broken and water is leaking",
    "No water since yesterday",
  ]) {
    assert.equal(nextStepByRule("D002", text), null, text);
  }
  assert.equal(nextStepByRule("D001", "The road is broken with potholes"), null);
  assert.equal(nextStepByRule("D005", "The pole fell and damaged the road"), null);
});

test("a road damaged by the leak stays one report, in whichever order it is written", () => {
  for (const text of [
    "A water pipe is leaking. The road above it is broken with potholes",
    "The road is broken with potholes. A water pipe is leaking under it",
    "A water pipe is leaking and because of that there are potholes on the road",
  ]) {
    assert.deepEqual(splitIssues(text), [], text);
  }
});

test("separate road and water problems are still two reports", () => {
  for (const text of [
    "A water pipe is leaking. There is also a pothole near the bus stand",
    "Water pipe leaking in Ward 4. Potholes on the market road",
  ]) {
    assert.deepEqual(splitIssues(text).map((issue) => issue.category), ["C003", "C001"], text);
  }
});
