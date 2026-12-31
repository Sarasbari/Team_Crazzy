import assert from "node:assert/strict";
import { test } from "node:test";

import { timelineSteps } from "@/lib/engines/timeline";

const event = (action: string, stage: string) => ({ action, stage, at: "2026-12-30T00:00:00Z" });

test("photo uploads collapse; returns and escalations stay visible", () => {
  const steps = timelineSteps([
    event("START", "STARTED"),
    event("PHOTO", "STARTED"),
    event("PHOTO", "STARTED"),
    event("SUBMIT", "VERIFY"),
    event("REWORK", "ACKNOWLEDGED"),
    event("ESCALATE", "ACKNOWLEDGED"),
  ]);
  assert.deepEqual(steps.map((step) => step.action), ["START", "SUBMIT", "REWORK", "ESCALATE"]);
});
