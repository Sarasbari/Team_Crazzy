import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { loadSnapshot } from "@/lib/policy-pack/files";
import { previewChanges } from "@/lib/policy-pack/preview";

const data = path.join(process.cwd(), "Database", "data");

test("preview lists what V2 would change, including open demo cases", { skip: !existsSync(path.join(data, "V2")) }, () => {
  const v1 = loadSnapshot(data, 1);
  const v2 = loadSnapshot(data, 2);
  assert.ok(v1.ok && v2.ok);
  const preview = previewChanges(v1.snapshot, v2.snapshot, [
    {
      report: "GRV-00801",
      categoryId: "C003",
      taluka: "Nanded",
      submittedOn: "2026-12-30",
      answers: {},
      departmentId: "D002",
      dueOn: "2027-01-02",
    },
  ]);
  assert.equal(preview.addedDepartments.length, 8);
  assert.equal(preview.addedCategories.length, 10);
  assert.deepEqual(preview.cases, [
    { id: "GRV-00801", field: "departmentId", from: "D002", to: "D022" },
    { id: "GRV-00801", field: "dueOn", from: "2027-01-02", to: "2027-01-01" },
  ]);
  assert.deepEqual(previewChanges(v2.snapshot, v2.snapshot, []).changedCategories, []);
});
