import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { digest } from "@/lib/auth/receipt";
import { resolutionFixture } from "./resolution-fixture";

test("main portal requires draft ownership, commits evidence atomically and preserves safety holds", async (t) => {
  const { db, rpc } = await resolutionFixture();
  t.after(async () => db.close());
  const owner = digest(randomUUID());
  async function draft(sensitive: boolean) {
    const { rows } = await db.query<{ report: string }>(
      "select create_intake($1,$2,$3)->>'grievance_id' report",
      [
        randomUUID(),
        digest(randomUUID()),
        JSON.stringify({
          receipt_hash: owner,
          complaint_text: "Water leak beside gate",
          sensitive,
          normalized_taluka: "Nanded",
          normalized_locality: "Vazirabad",
        }),
      ],
    );
    return rows[0]!.report;
  }
  const report = await draft(false);
  const finalize = async (id: string, auth = owner, category = "C003", consent = true) => {
    const { rows } = await db.query<{ result: { siteSaved: boolean; protected: boolean } }>(
      "select resolution_finalize($1,$2) result",
      [auth, JSON.stringify({ report: id, category, siteProof: { consent, landmark: "Gate" } })],
    );
    return rows[0]!.result;
  };
  await assert.rejects(finalize(report, digest(randomUUID())), { code: "P0002" });
  await assert.rejects(finalize(report, owner, "C003", false), { code: "42501" });
  assert.equal((await db.query("select * from resolution_cases")).rows.length, 0);
  assert.equal(
    (await db.query<{ category_id: string | null }>(
      "select category_id from grievances where grievance_id=$1", [report],
    )).rows[0]!.category_id,
    null,
  );
  await db.query(
    "update grievances set workflow_stage='ANALYZING',analysis_claim=$2 where grievance_id=$1",
    [report, randomUUID()],
  );
  await assert.rejects(finalize(report), { code: "23514" });
  await db.query(
    "update grievances set workflow_stage='FAILED_ANALYSIS',analysis_claim=null where grievance_id=$1",
    [report],
  );
  const first = await finalize(report);
  assert.equal(first.siteSaved, true);
  assert.deepEqual(await finalize(report), first);
  await assert.rejects(finalize(report, owner, "C004"), { code: "23514" });
  const row = await rpc(owner, "track", { report });
  assert.equal(row.stage, "ROUTING");
  assert.equal(row.hasSite, true);
  assert.equal(
    (await db.query("select * from resolution_events where action='ENROLL'")).rows.length,
    1,
  );
  const protectedResult = await finalize(await draft(true));
  assert.equal(protectedResult.protected, true);
  assert.equal(protectedResult.siteSaved, false);
  assert.equal((await db.query("select * from resolution_site_reports")).rows.length, 1);
});
