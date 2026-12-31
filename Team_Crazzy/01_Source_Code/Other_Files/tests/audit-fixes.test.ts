import assert from "node:assert/strict";
import { test } from "node:test";

import { analyzeHotspots, matchReview } from "@/lib/engines/hotspots";
import { seededCity } from "../scripts/seed-city";

const row = (report: string, locality: string, filed: string, repaired: string | null) => ({
  report, category: "C003", categoryName: "Leak", taluka: "Nanded", locality,
  origin: "LIVE" as const, filed, repaired, incident: null,
});

test("a hotspot decision survives a new report and names it", () => {
  const rows = [row("GRV-1", "X Nagar", "2026-05-01", "2026-05-05"), row("GRV-2", "X Nagar", "2026-09-01", "2026-09-05")];
  const before = analyzeHotspots(rows, "2026-12-30").recurring[0]!;
  const reviews = [{ key: before.key }];
  assert.deepEqual(matchReview(before, reviews)?.newReports, []);
  const after = analyzeHotspots([...rows, row("GRV-3", "X Nagar", "2026-12-01", null)], "2026-12-30").recurring[0]!;
  assert.deepEqual(matchReview(after, reviews)?.newReports, ["GRV-3"]);
  const elsewhere = analyzeHotspots(rows.map((r) => ({ ...r, locality: "Y Nagar" })), "2026-12-30").recurring[0]!;
  assert.equal(matchReview(elsewhere, reviews), null);
});

test("every demo department has a head and field worker, including ones added later", async (t) => {
  const city = await seededCity();
  t.after(() => city.db.close());
  const has = (person: string) => city.members.some((m) => m.person === person);
  assert.ok(has("Lead D001") && has("Crew D005"));
  await city.db.query("insert into departments select (jsonb_populate_record(d,'{\"department_id\":\"D021\",\"mock_webhook_id\":\"MOCK-WEBHOOK-D021\"}')).* from departments d where department_id='D001'");
  await Promise.all([city.ensureStaff(), city.ensureStaff()]);
  assert.equal(city.members.filter((m) => m.department === "D021").length, 2);
  assert.match(await city.sessionFor("department", "Lead D021"), /./);
});
