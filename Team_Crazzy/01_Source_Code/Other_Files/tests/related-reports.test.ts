import assert from "node:assert/strict";
import test from "node:test";
import type { Desk } from "../../Frontend/components/resolution/model";
import { taskQueue } from "../../Backend/lib/engines/staff-queue";
import { departmentTurn, earlierReports, officerTurn, overdueDays, returnedReports, sameReports, villageOf } from "../../Backend/lib/engines/related-reports";
import type { HotspotReport } from "../../Backend/lib/engines/hotspots";

const area = (report: string, filed: string, repaired: string | null, extra: Partial<HotspotReport> = {}): HotspotReport => ({
  report, filed, repaired, category: "C003", categoryName: "Pipeline leakage", taluka: "Nanded", locality: "Vishnupuri",
  origin: "LIVE", incident: null, ...extra,
});

test("the officer's turn follows the stage, a closing deadline or a due inspection", () => {
  assert.equal(officerTurn({ stage: "ROUTING" }, ["ASSIGN"]), "yours");
  assert.equal(officerTurn({ stage: "VERIFY" }, ["VERIFY", "REWORK"]), "yours");
  assert.equal(officerTurn({ stage: "ASSIGNED" }, []), "waiting");
  // Waiting on the citizen: the officer may reinspect, but nothing is due.
  assert.equal(officerTurn({ stage: "RESPONSE" }, ["REINSPECT"]), "waiting");
  assert.equal(officerTurn({ stage: "RESPONSE" }, ["ADMIN_CLOSE", "REINSPECT"]), "yours");
  assert.equal(officerTurn({ stage: "STARTED", checks: [{ mine: true, ready: true, outcome: null }] }, []), "yours");
  assert.equal(officerTurn({ stage: "CLOSED" }, []), "done");
});

test("overdue days round up and are zero before the deadline", () => {
  const now = Date.parse("2026-12-30T12:00:00Z");
  assert.equal(overdueDays("2026-12-31T12:00:00Z", now), 0);
  assert.equal(overdueDays("2026-12-30T11:00:00Z", now), 1);
  assert.equal(overdueDays("2026-12-28T11:00:00Z", now), 3);
  assert.equal(overdueDays("", now), 0);
});

test("other reports in the same group are listed, strongest unchecked first", () => {
  const list = sameReports("GRV-00001", [
    { report: "GRV-00001", incident: "INC-00001", status: "CANDIDATE", score: 0.9 },
    { report: "GRV-00005", incident: "INC-00001", status: "CONFIRMED", score: 0.95 },
    { report: "GRV-00007", incident: "INC-00001", status: "CANDIDATE", score: 0.72 },
    { report: "GRV-00004", incident: "INC-00001", status: "CANDIDATE", score: 0.91 },
    { report: "GRV-00008", incident: "INC-00001", status: "REJECTED", score: 0.99 },
    { report: "GRV-00009", incident: "INC-00002", status: "CANDIDATE", score: 0.99 },
  ], [{ report: "GRV-00007", meters: 120 }, { report: "GRV-00011", meters: 40 }]);
  assert.deepEqual(list.map((x) => [x.report, x.match, x.meters]), [
    ["GRV-00004", "strong", undefined],
    ["GRV-00007", "possible", 120],
    ["GRV-00005", "confirmed", undefined],
    ["GRV-00011", "nearby", 40],
  ]);
});

test("a report removed from its group shows no group matches", () => {
  const list = sameReports("GRV-00001", [
    { report: "GRV-00001", incident: "INC-00001", status: "REJECTED", score: 0.9 },
    { report: "GRV-00004", incident: "INC-00001", status: "CANDIDATE", score: 0.91 },
  ], []);
  assert.deepEqual(list, []);
});

test("a problem reported again after its repair lists the earlier report", () => {
  const rows = [area("GRV-00002", "2026-11-20", "2026-12-08"), area("GRV-00001", "2026-12-30", null)];
  assert.deepEqual(returnedReports("GRV-00001", rows, "2026-12-30"), [
    { report: "GRV-00002", repaired: "2026-12-08", days: 22 },
  ]);
});

test("reports of one unrepaired problem, or from another data source, are not a return", () => {
  assert.deepEqual(returnedReports("GRV-00001", [area("GRV-00002", "2026-12-20", null), area("GRV-00001", "2026-12-30", null)], "2026-12-30"), []);
  assert.deepEqual(returnedReports("GRV-00001", [
    area("GRV-00002", "2026-11-20", "2026-12-08", { origin: "SYNTHETIC_DEMO" }),
    area("GRV-00001", "2026-12-30", null),
  ], "2026-12-30"), []);
});

test("the repeat queue looks up related reports once, across every page", async () => {
  const rows = Array.from({ length: 230 }, (_, i) => ({ report: `GRV-${i}`, stage: "ROUTING" }));
  const read = async (_: string, offset: number, limit: number) =>
    ({ role: "officer", member: "officer", total: rows.length, cases: rows.slice(offset, offset + limit) }) as unknown as Desk;
  const prepared: number[] = [];

  const queue = await taskQueue("repeat", 0, 10, read, async (desk) => {
    prepared.push(desk.cases.length);
    return {
      ...desk,
      cases: desk.cases.map((row, i) => ({ ...row, related: { same: i === 5 || i === 220 ? 1 : 0, returned: false } })),
    };
  });

  assert.deepEqual(prepared, [230]);
  assert.equal(queue.total, 2);
  assert.deepEqual(queue.cases.map((row) => row.report), ["GRV-5", "GRV-220"]);
});

test("the department's turn is a new, accepted or blocked case", () => {
  for (const stage of ["ASSIGNED", "ACKNOWLEDGED", "BLOCKED"]) assert.equal(departmentTurn(stage), "yours", stage);
  for (const stage of ["ALLOCATED", "STARTED", "RETURNED", "VERIFY", "RESPONSE"]) assert.equal(departmentTurn(stage), "waiting", stage);
  assert.equal(departmentTurn("CLOSED"), "done");
});

test("the to-assign queue holds new and accepted cases, for the department only", async () => {
  const rows = ["ASSIGNED", "STARTED", "ACKNOWLEDGED", "BLOCKED"].map((stage, i) => ({ report: `GRV-${i}`, stage }));
  const read = (role: string) => async () =>
    ({ role, member: "m", total: rows.length, cases: rows }) as unknown as Desk;

  const queue = await taskQueue("toAssign", 0, 10, read("department"));

  assert.deepEqual(queue.cases.map((row) => row.report), ["GRV-0", "GRV-2"]);
  await assert.rejects(taskQueue("toAssign", 0, 10, read("officer")), { code: "42501" });
});

test("the village is read even when a landmark is typed with it", () => {
  for (const text of [
    "Vishnupuri", "vishnupuri ", "Vishnupuri, near Shri Guru Gobind Singh College", "Vishnupuri near the college gate",
    "Near Shri Guru Gobind Singh College, Vishnupuri", "Vishnupuri (opposite the bus stand)", "Vishnupuri, Nanded",
  ]) assert.equal(villageOf(text)?.toLowerCase(), "vishnupuri", text);
  // A known locality wins over an unrecognised landmark written first.
  assert.equal(villageOf("East gate, Vazirabad"), "Vazirabad");
  assert.equal(villageOf("Vazirabad main road"), "Vazirabad");
  assert.equal(villageOf("विष्णुपुरी, बस स्थानक जवळ"), "विष्णुपुरी");
  assert.equal(villageOf("Nanded"), "Nanded");
  assert.equal(villageOf("  "), null);
  assert.equal(villageOf(null), null);
});

test("earlier reports are the same type, filed before, open or repaired, newest first", () => {
  const reports = [
    area("GRV-00001", "2026-01-05", "2026-01-09"),
    area("GRV-00002", "2026-03-01", null),
    area("GRV-00003", "2026-04-01", null, { category: "C007" }),
    area("GRV-00004", "2026-05-01", null),
    area("GRV-00005", "2026-06-01", null),
    area("GRV-00006", "2026-06-01", null),
    area("GRV-00007", "2026-07-01", null),
  ];
  const ids = (found: HotspotReport[]) => found.map((r) => r.report);
  const mine = area("GRV-00006", "2026-06-01", null);
  // Not itself, not another type, not later; a same-day lower number counts as earlier.
  assert.deepEqual(ids(earlierReports(mine, reports, new Set())), ["GRV-00005", "GRV-00004", "GRV-00002", "GRV-00001"]);
  // Reports already listed above are not repeated.
  assert.deepEqual(ids(earlierReports(mine, reports, new Set(["GRV-00004", "GRV-00001"]))), ["GRV-00005", "GRV-00002"]);
});
