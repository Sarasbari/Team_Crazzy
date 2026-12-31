/** The training launcher runs V2 rules over the original history. Needs the organizer packs in Database/data/. */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";

import { seededCity } from "../../scripts/seed-city";
import { activateTrainingPolicy } from "../../scripts/training-policy";

test("V2 adds its categories and departments and keeps the 800 history rows", { skip: !existsSync("Database/data/V2") }, async (t) => {
  const city = await seededCity();
  t.after(() => city.db.close());
  await activateTrainingPolicy(city, 2);
  const [counts] = (
    await city.db.query<Record<string, number>>(`select
      (select count(*)::int from grievances) history,
      (select count(*)::int from category_master) categories,
      (select count(*)::int from departments) departments,
      (select version from policy_state) version,
      (select count(*)::int from departments d where (select count(*) from resolution_members m
         where m.department=d.department_id and m.role in ('department','worker'))>=2) staffed`)
  ).rows;
  assert.deepEqual(counts, { history: 800, categories: 40, departments: 28, version: 2, staffed: 28 });
  await assert.rejects(activateTrainingPolicy(city, 9), /not in Database.data/);
});
