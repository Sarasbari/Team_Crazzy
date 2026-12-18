import test from "node:test";
import { summarizeEvidence } from "../scripts/cleanup-evidence";

test("evidence keeps missed visits in the denominator and absent economics unknown", () => {
  const row = {
    source: "SYNTHETIC",
    comparisons: [],
    economics: null,
    dueVisits: [
      { arm: "ASSISTED", at48h: "DIRTY", at7d: "CLEAN" },
      { arm: "ASSISTED", at48h: "UNKNOWN", at7d: "MISSING" },
    ],
  };
  const stats = summarizeEvidence(row);
  assert.equal(stats.assisted.at7d.cleanShare, 0.5);
  assert.equal(stats.differencePoints, null);
  assert.equal(stats.economics, null);
  assert.throws(() => summarizeEvidence({ ...row, complaint_text: "private" }));
});
import assert from "node:assert/strict";
import { proposeCleanup, type CleanupRun } from "@/lib/engines/cleanup-decision";
import { metered } from "@/lib/observability/provider-usage";

test("60 synthetic site and time pairs after officer confirmation", () => {
  // Exercises decision boundaries, not speech, extraction or field accuracy.
  for (let i = 0; i < 20; i++) {
    const day = Date.UTC(2026, 0, i + 1);
    const time = (minutes: number) => new Date(day + minutes * 60000).toISOString();
    const run: CleanupRun = {
      scope: "fixture",
      locality: "Vazirabad",
      version: i,
      sites: [
        { code: "S1", label: "Rear" },
        { code: "S2", label: "Front" },
      ],
      reports: [{ id: "new", scene: "B", observed: time(61 + i), job: null }],
      jobs: [
        {
          id: "old",
          site: "S1",
          state: i % 2 ? "OPEN" : "IN_PROGRESS",
          previous: null,
          delivery: "ACCEPTED",
          receiver: "test",
          opened: time(0),
          checks: [],
        },
      ],
    };
    assert.equal(proposeCleanup(run, "new", "S1"), "ATTACH");
    assert.equal(proposeCleanup(run, "new", "S2"), "OPEN");
    run.jobs[0]!.state = "VERIFIED_CLEAR";
    run.jobs[0]!.checks.push({
      stage: "CLEARANCE",
      observed: time(60),
      result: "CLEAN",
      evidence: "SIM",
    });
    assert.equal(proposeCleanup(run, "new", "S1"), "RECUR");
    run.reports[0]!.observed = time(60 - i);
    assert.equal(proposeCleanup(run, "new", "S1"), "REVIEW");
  }
});

test("usage telemetry counts attempts without logging speech, credentials or provider errors", async (t) => {
  const lines: string[] = [];
  t.mock.method(console, "info", (line: string) => lines.push(line));
  const prev = process.env.NIVARAN_USAGE_METRICS;
  try {
    process.env.NIVARAN_USAGE_METRICS = "false";
    await metered("embed", 1, async () => ({}));
    assert.equal(lines.length, 0);
    process.env.NIVARAN_USAGE_METRICS = "true";
    await metered("classify", 2, async () => ({
      text: "private",
      usageMetadata: { totalTokenCount: 34, other: "private" },
    }));
    await assert.rejects(
      metered(
        "speech",
        1,
        async () => {
          throw Error("private");
        },
        3.25,
      ),
    );
    assert.equal(lines.length, 2);
    assert.ok(!lines.join("").includes("private"));
    assert.equal(JSON.parse(lines[0]!).totalTokens, 34);
    assert.equal(JSON.parse(lines[1]!).audioSeconds, 3.25);
    assert.equal(JSON.parse(lines[1]!).returned, false);
  } finally {
    if (prev === undefined) delete process.env.NIVARAN_USAGE_METRICS;
    else process.env.NIVARAN_USAGE_METRICS = prev;
  }
});
