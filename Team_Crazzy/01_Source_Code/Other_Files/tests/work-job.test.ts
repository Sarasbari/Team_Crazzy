import assert from "node:assert/strict";
import test from "node:test";
import { instructionLines, jobStep, jobSteps, metersBetween } from "../../Backend/lib/engines/work-job";
import { readChecklist, saveChecklist, type ChecklistDeps } from "../../Backend/lib/services/work-checklist";

test("the job moves from travel to before photo, work and finish", () => {
  assert.equal(jobStep("ALLOCATED", true, []), "go");
  assert.equal(jobStep("RETURNED", true, ["before", "after"]), "go");
  assert.equal(jobStep("BLOCKED", true, []), "go");
  assert.equal(jobStep("STARTED", true, []), "before");
  assert.equal(jobStep("STARTED", true, ["before"]), "fix");
  assert.equal(jobStep("STARTED", true, ["before", "after"]), "finish");
  // Work that is not proved by photos skips the photo steps.
  assert.equal(jobStep("STARTED", false, []), "finish");
  assert.equal(jobStep("VERIFY", true, []), "done");
  assert.deepEqual(jobSteps(false), ["go", "fix", "finish"]);
  assert.deepEqual(jobSteps(true), ["go", "before", "fix", "finish"]);
});

test("the checklist is the latest department instruction, one line each", () => {
  const list = instructionLines([
    { action: "REWORK", note: "Redo the joint", at: "2026-12-30T09:00:00Z" },
    { action: "ALLOCATE", note: "Make the spot safe.\n\n Take photos. ", at: "2026-12-30T08:00:00Z" },
    { action: "ALLOCATE", note: "Older", at: "2026-12-29T08:00:00Z" },
  ]);
  assert.deepEqual(list, { since: "2026-12-30T08:00:00Z", lines: ["Make the spot safe.", "Take photos."] });
  assert.deepEqual(instructionLines(undefined), { since: "", lines: [] });
});

test("distance between two points is in metres", () => {
  const meters = metersBetween({ latitude: 19.1383, longitude: 77.321 }, { latitude: 19.1392, longitude: 77.321 });
  assert.ok(meters > 95 && meters < 105, String(meters));
});

function deps(role: string, member: string) {
  const saved: unknown[] = [];
  const row = {
    report: "GRV-1", worker: "w1", job: "job-1", stage: "STARTED",
    instructions: [{ action: "ALLOCATE", note: "A\nB", at: "2026-12-30T08:00:00Z" }],
  };
  const fake: ChecklistDeps = {
    desk: async () => ({ role, member, cases: [row] }) as never,
    latest: async () => (saved.at(-1) as never) ?? null,
    insert: async (entry) => void saved.push(entry.arguments),
  };
  return { fake, saved };
}

test("the assigned worker ticks a line and the department reads it", async () => {
  const worker = deps("worker", "w1");
  const result = await saveChecklist("auth", "GRV-1", "2026-12-30T08:00:00Z", [1, 1, 7], worker.fake);
  assert.deepEqual(result.done, [1]);
  assert.deepEqual(worker.saved, [{ since: "2026-12-30T08:00:00Z", done: [1], job: "job-1", member: "w1" }]);

  const department = deps("department", "d1");
  department.fake.latest = async () => ({ since: "2026-12-30T08:00:00Z", done: [0] });
  assert.deepEqual((await readChecklist("auth", "GRV-1", department.fake)).done, [0]);
});

test("ticks from an earlier instruction do not carry over", async () => {
  const worker = deps("worker", "w1");
  worker.fake.latest = async () => ({ since: "2026-12-29T00:00:00Z", done: [0, 1] });
  assert.deepEqual((await readChecklist("auth", "GRV-1", worker.fake)).done, []);
  await assert.rejects(saveChecklist("auth", "GRV-1", "2026-12-29T00:00:00Z", [0], worker.fake), { code: "40001" });
});

test("only the assigned worker can tick", async () => {
  for (const [role, member] of [["worker", "w2"], ["department", "d1"], ["officer", "o1"]] as const) {
    const other = deps(role, member);
    await assert.rejects(saveChecklist("auth", "GRV-1", "2026-12-30T08:00:00Z", [0], other.fake), { code: "42501" });
    assert.equal(other.saved.length, 0);
  }
  await assert.rejects(readChecklist("auth", "GRV-1", deps("officer", "o1").fake), { code: "42501" });
});
