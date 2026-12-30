import test from "node:test";
import assert from "node:assert/strict";
import {
  dayInIndia,
  departmentLoad,
  monthlyFlow,
  phaseOf,
  talukaCounts,
  type OverviewRow,
} from "@/lib/engines/overview";
import { withHistory } from "@/lib/services/staff-dashboard";

const row = (over: Partial<OverviewRow> = {}): OverviewRow => ({
  stage: "ROUTING",
  department: "D002",
  area: "Bhokar",
  reported: "2026-12-01",
  solved: null,
  ...over,
});

test("every case stage falls into one of four plain phases", () => {
  for (const stage of ["ROUTING", "NEEDS_INFO", "MISROUTED", "ASSIGNED", "ACKNOWLEDGED", "ALLOCATED"])
    assert.equal(phaseOf(stage), "waiting", stage);
  for (const stage of ["STARTED", "BLOCKED", "QUALITY", "RETURNED", "INSPECTION"])
    assert.equal(phaseOf(stage), "working", stage);
  for (const stage of ["VERIFY", "RESPONSE", "DISPUTED", "APPEAL"]) assert.equal(phaseOf(stage), "checking", stage);
  assert.equal(phaseOf("CLOSED"), "closed");
});

test("a timestamp is dated by the day in India, a plain date is kept", () => {
  assert.equal(dayInIndia("2026-11-30T19:00:00Z"), "2026-12-01");
  assert.equal(dayInIndia("2026-11-30"), "2026-11-30");
  assert.equal(dayInIndia(null), null);
  assert.equal(dayInIndia("not a date"), null);
});

test("monthly flow counts arrivals and solutions in their own months, empty months included", () => {
  const rows = [
    row({ reported: "2026-10-05", solved: "2026-12-02" }),
    row({ reported: "2026-12-10" }),
    row({ reported: "2025-01-01", solved: "2025-01-05" }),
  ];
  assert.deepEqual(monthlyFlow(rows, Date.parse("2026-12-30T12:00:00Z"), 3), [
    { month: "2026-10", came: 1, solved: 0 },
    { month: "2026-11", came: 0, solved: 0 },
    { month: "2026-12", came: 1, solved: 1 },
  ]);
});

test("monthly flow crosses a year boundary", () => {
  const months = monthlyFlow([], Date.parse("2027-01-15T12:00:00Z"), 3).map((m) => m.month);
  assert.deepEqual(months, ["2026-11", "2026-12", "2027-01"]);
});

test("taluka counts keep reports without a taluka apart", () => {
  const { counts, unknown } = talukaCounts([row(), row(), row({ area: "Mahur" }), row({ area: null })]);
  assert.equal(counts.get("Bhokar"), 2);
  assert.equal(counts.get("Mahur"), 1);
  assert.equal(unknown, 1);
});

test("departments are ordered by the work still open", () => {
  const rows = [
    row({ department: "D002", stage: "CLOSED" }),
    row({ department: "D002", stage: "STARTED" }),
    row({ department: "D003", stage: "ROUTING" }),
    row({ department: "D003", stage: "ASSIGNED" }),
    row({ department: "D003", stage: "RESPONSE" }),
    row({ department: null }),
  ];
  assert.deepEqual(departmentLoad(rows), [
    { department: "D003", done: 1, open: 2 },
    { department: "D002", done: 1, open: 1 },
  ]);
});

test("history is added beside live work and marked apart", async () => {
  const board = { items: [{ id: "GRV-00801" }], limited: false };
  const both = await withHistory(board, async (source) => {
    assert.equal(source, "SYNTHETIC_DEMO");
    return { items: [{ id: "GRV-00001" }], limited: true };
  });
  assert.deepEqual(both.items, [
    { id: "GRV-00801", live: true },
    { id: "GRV-00001", live: false },
  ]);
  assert.equal(both.limited, true);
  assert.deepEqual(board.items, [{ id: "GRV-00801" }]);
});
