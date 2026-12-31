import test from "node:test";
import assert from "node:assert/strict";
import { priorityIds } from "../../Backend/lib/officer-priority";
import { projectHistory, readHistory } from "../../Backend/lib/services/officer-history";
import { stats, groupReports, quarter } from "../../Backend/lib/officer-history";
import { GET } from "../../Frontend/app/api/v1/officer/history/route";

test("overview ranks five open cases before pagination", () => {
  const rows = ["a", "b", "late", "review", "demo", "urgent", "closed"].map((id) => ({
    grievance_id: id,
    priority: ["urgent", "closed"].includes(id) ? "CRITICAL" : null,
    data_origin: id === "demo" ? "SYNTHETIC_DEMO" : "LIVE",
    workflow_stage: id === "review" ? "NEEDS_REVIEW" : "AUTO_ASSIGNED",
    created_at: "2026-01-01",
    status: id === "closed" ? "Resolved" : "Submitted",
  }));
  assert.deepEqual(priorityIds(rows, new Set(["late"]), ["NEEDS_REVIEW"]), [
    "urgent",
    "late",
    "review",
    "a",
    "b",
  ]);
});

test("archive rejects anonymous requests", async () => {
  const response = await GET(new Request("http://localhost/api/v1/officer/history"));
  assert.ok([401, 403, 503].includes(response.status));
});

test("archive excludes private, missing privacy flags and live rows and omits free text", () => {
  const header =
    "data_origin,sensitive,identity_hiding,department_id,grievance_id,broad_location_taluka,submission_date,status,sla_days,resolution_date,text";
  const rows = [
    "SYNTHETIC_DEMO,False,False",
    "LIVE,False,False",
    "SYNTHETIC_DEMO,True,False",
    "SYNTHETIC_DEMO,False,True",
    "SYNTHETIC_DEMO,,False",
  ].map((flags) => flags + ",D002,123,Biloli,2026-04-01,Resolved,2,2026-04-03,private");
  const reports = projectHistory(
    [header, ...rows].join("\n"),
    "department_id,department_name\nD002,Water Supply Department"
  );
  assert.deepEqual(reports, [
    {
      id: "123",
      area: "Biloli",
      department: "Water Supply",
      submitted: "2026-04-01",
      status: "Resolved",
      days: 2,
      target: 2,
    },
  ]);
  assert.equal(quarter(reports[0]!), "2026 Q2");
  assert.equal(stats(reports).rate, 100);
  assert.equal(stats([{ ...reports[0]!, days: null }]).rate, null);
});

test("shipped archive aggregates completed reports consistently", async () => {
  const reports = await readHistory();
  assert.deepEqual(stats(reports), { count: 673, done: 435, onTime: 161, open: 238, rate: 37 });
  assert.equal(groupReports(reports, "area").length, 16);
  assert.equal(
    groupReports(reports, "department").reduce((n, g) => n + g.count, 0),
    reports.length
  );
});
