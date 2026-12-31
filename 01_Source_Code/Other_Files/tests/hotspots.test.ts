import assert from "node:assert/strict";
import { test } from "node:test";

import { analyzeHotspots, type HotspotReport } from "@/lib/engines/hotspots";

const TODAY = "2026-12-30";
let next = 0;
const row = (filed: string, repaired: string | null, extra: Partial<HotspotReport> = {}): HotspotReport => ({
  report: "GRV-" + String(++next).padStart(5, "0"),
  category: "C003",
  categoryName: "Pipeline leakage",
  taluka: "Nanded",
  locality: "Sample Nagar",
  origin: "SYNTHETIC_DEMO",
  filed,
  repaired,
  incident: null,
  ...extra,
});

test("several reports of one leak are one incident", () => {
  const rows = ["2026-09-01", "2026-09-01", "2026-09-02", "2026-09-03"].map((d) => row(d, "2026-09-06"));
  const { recurring, single } = analyzeHotspots(rows, TODAY);
  assert.equal(recurring.length, 0);
  assert.equal(single.length, 1);
  assert.equal(single[0]!.incidents[0]!.reports.length, 4);
});

test("a leak that returns months after repair is recurring", () => {
  const rows = [row("2026-03-01", "2026-03-05"), row("2026-07-03", "2026-07-08")];
  const [spot] = analyzeHotspots(rows, TODAY).recurring;
  assert.equal(spot!.incidents.length, 2);
  assert.equal(spot!.incidents[1]!.daysAfterRepair, 120);
});

test("road damage between two leaks counts in the same area", () => {
  const rows = [
    row("2026-03-01", "2026-03-05"),
    row("2026-05-01", "2026-05-09", { category: "C001" }),
    row("2026-08-01", null),
  ];
  assert.equal(analyzeHotspots(rows, TODAY).recurring[0]!.incidents.length, 3);
});

test("no repair, a distant return, another place or another problem is not a return", () => {
  const stillOpen = [row("2026-08-01", null), row("2026-09-15", null)];
  const distant = [row("2024-01-01", "2024-01-05"), row("2026-09-01", "2026-09-05")];
  const elsewhere = [row("2026-03-01", "2026-03-05"), row("2026-07-01", null, { locality: "Other Nagar" })];
  const unrelated = [row("2026-03-01", "2026-03-05"), row("2026-07-01", null, { category: "C009" })];
  const stale = [row("2023-03-01", "2023-03-05"), row("2023-07-01", "2023-07-05")];
  for (const rows of [stillOpen, distant, elsewhere, unrelated, stale])
    assert.deepEqual(analyzeHotspots(rows, TODAY).recurring, []);
});

test("officer-confirmed duplicates stay one incident whatever their dates", () => {
  const rows = [
    row("2026-03-01", "2026-03-05", { incident: "INC-1" }),
    row("2026-07-01", "2026-07-05", { incident: "INC-1" }),
  ];
  assert.equal(analyzeHotspots(rows, TODAY).recurring.length, 0);
});
