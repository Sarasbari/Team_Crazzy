/** The wall: what an update would do, what it did, and whether the database agrees. */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { loadSnapshot } from "@/lib/policy-pack/files";
import { fromDecisions, rehearse, storedSnapshot, verifyCases, type CaseState } from "@/lib/policy-pack/proof";

const data = path.join(process.cwd(), "Database", "data");
const skip = !existsSync(path.join(data, "V2"));

const road = (report: string, extra: Partial<CaseState> = {}): CaseState => ({
  report,
  categoryId: "C001",
  taluka: "Nanded",
  submittedOn: "2026-12-01",
  answers: {},
  departmentId: "D001",
  slaDays: 5,
  dueOn: "2026-12-06",
  missing: [],
  protected: false,
  ...extra,
});

const snapshot = (version: number) => {
  const loaded = loadSnapshot(data, version);
  assert.ok(loaded.ok);
  return loaded.snapshot;
};

test("a rehearsal says how each report would change and why", { skip }, () => {
  const [moved, hidden] = rehearse(snapshot(2), [road("GRV-00001"), road("GRV-00002", { protected: true })]);
  assert.equal(moved!.effect, "department");
  assert.equal(moved!.before.departmentId, "D001");
  assert.equal(moved!.after.departmentId, "D021");
  assert.equal(moved!.after.dueOn, "2026-12-05");
  assert.deepEqual(moved!.after.missing, ["landmark"]);
  assert.equal(typeof moved!.local, "boolean");
  // A protected report never says what it is about or where it happened.
  assert.equal(hidden!.categoryId, null);
  assert.equal(hidden!.taluka, null);
  // Nor which desk has it: the department and the questions give the subject away.
  assert.equal(hidden!.hidden, true);
  assert.equal(hidden!.effect, "department");
  assert.deepEqual([hidden!.before.departmentId, hidden!.after.departmentId], [null, null]);
  assert.deepEqual([hidden!.before.missing, hidden!.after.missing], [[], []]);
  assert.equal(hidden!.after.dueOn, "2026-12-05");
  assert.equal(moved!.hidden, false);
});

test("proof comes from the recorded decision, and a held case keeps its department", { skip }, () => {
  const tiles = fromDecisions(
    [
      {
        report: "GRV-00001",
        held: "SHARED_WORK_ORDER",
        previous: { department: "D001", slaDays: 5, dueAt: "2026-12-06T04:30:00+00:00", missing: [] },
        decision: { categoryId: "C001", departmentId: "D021", slaDays: 4, dueOn: "2026-12-05", missingFields: ["landmark"], invalidFields: [], reviewReasons: [] },
      },
      {
        report: "GRV-00002",
        held: "CATEGORY_NOT_IN_VERSION",
        previous: { department: "D001", slaDays: 5, dueAt: "2026-12-06T04:30:00+00:00", missing: {} },
        decision: null,
      },
    ],
    snapshot(2),
    [road("GRV-00001")],
  );
  assert.deepEqual(tiles.map((x) => [x.effect, x.held, x.after.departmentId, x.before.dueOn]), [
    ["held", "SHARED_WORK_ORDER", "D001", "2026-12-06"],
    // No longer open, so whether it was protected cannot be told: its desk stays hidden.
    ["held", "CATEGORY_NOT_IN_VERSION", null, "2026-12-06"],
  ]);
  assert.equal(tiles[1]!.after.dueOn, "2026-12-06");
});

test("verification compares the database with the rules in force", { skip }, () => {
  const v2 = snapshot(2);
  const good = rehearse(v2, [road("GRV-00001")])[0]!.after;
  const result = verifyCases(
    v2,
    [
      road("GRV-00001", { departmentId: good.departmentId, slaDays: good.slaDays, dueOn: good.dueOn }),
      road("GRV-00002"),
      road("GRV-00003"),
    ],
    new Set(["GRV-00003"]),
  );
  assert.deepEqual(result, { checked: 3, matches: 1, held: 1, mismatched: ["GRV-00002"] });
});

test("a stored snapshot decides exactly like the files it came from", { skip }, () => {
  const v2 = snapshot(2);
  const stored = storedSnapshot(
    JSON.parse(
      JSON.stringify({
        version: 2,
        departments: [...v2.departments.values()],
        categories: [...v2.categories.values()],
        fields: [...v2.fields.values()],
        localRules: [...v2.localRules].map(([key, rule]) => {
          const [categoryId, taluka] = key.split("\u0000");
          return { categoryId, taluka, ...rule };
        }),
      }),
    ),
  );
  const cases = [road("GRV-00001"), road("GRV-00002", { categoryId: "C003", taluka: "Degloor" })];
  assert.deepEqual(rehearse(stored, cases), rehearse(v2, cases));
});
