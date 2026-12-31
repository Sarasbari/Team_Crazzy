import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { digest } from "@/lib/auth/receipt";
import { resolutionFixture } from "./resolution-fixture";

test("ordinary receipt enrollment, migration replay, stale commands and worker reassignment", async (t) => {
  const { db, members, codes, rpc } = await resolutionFixture();
  t.after(async () => db.close());
  const owner = digest(randomUUID());
  const { rows } = await db.query<{ report: string }>(
    "select create_intake($1,$2,$3)->>'grievance_id' report",
    [
      randomUUID(),
      digest("test"),
      JSON.stringify({
        complaint_text: "Blocked street drain",
        language: "en-IN",
        receipt_hash: owner,
        normalized_taluka: "Nanded",
        normalized_locality: "Vazirabad",
        sensitive: false,
      }),
    ],
  );
  const report = rows[0]!.report;
  // Use the ordinary classification transaction, including its initial identity hold.
  const claim = randomUUID();
  await db.query(
    "update grievances set workflow_stage='ANALYZING',analysis_claim=$2 where grievance_id=$1",
    [report, claim],
  );
  await db.query("select finish_analysis($1,$2,$3,null)", [
    report,
    claim,
    JSON.stringify({
      category_id: "C007",
      workflow_stage: "REVIEW_PENDING",
      identity_hiding: false,
      sla_days: 4,
      due_at: new Date(Date.now() + 4 * 86400000).toISOString(),
    }),
  ]);
  const snapshot = async () =>
    (
      await db.query(
        "select grievance_id,category_id,created_at,sla_days,due_at,receipt_hash from grievances where grievance_id=$1",
        [report],
      )
    ).rows;
  const before = await snapshot();
  await assert.rejects(rpc(digest(randomUUID()), "enroll", { report }), { code: "42501" });
  await rpc(owner, "enroll", { report });
  await db.exec(readFileSync("Database/supabase/migrations/202612180002_resolution.sql", "utf8"));
  await db.exec(readFileSync("Database/supabase/migrations/202612180003_operations.sql", "utf8"));
  await rpc(owner, "enroll", { report });
  assert.equal((await db.query("select * from resolution_cases")).rows.length, 1);
  const member = (person: string) => members.find((m) => m.person === person)!;
  async function login(person: string) {
    const id = member(person).id;
    const session = digest(randomUUID());
    await rpc(digest(codes[id]!), "login", { member: id, session });
    return session;
  }
  const officer = await login("Mira");
  const lead = await login("Lead D003");
  const first = await login("Crew D003");
  const relief = await login("Relief D003");
  await assert.rejects(rpc(first, "switch", { member: member("Dev").id }), { code: "P0002" });
  const act = (session: string, revision: number, action: string, extra = {}) =>
    rpc(session, "command", { report, key: randomUUID(), revision, action, ...extra });
  await act(officer, 0, "ASSIGN");
  await assert.rejects(act(officer, 0, "ASSIGN"), { code: "23505" });
  await act(lead, 1, "RETURN", { note: "Check ownership" });
  await act(officer, 2, "ASSIGN");
  await act(lead, 3, "ACCEPT");
  await act(lead, 4, "ALLOCATE", { worker: member("Crew D003").id, site: "Rear", relation: "NEW" });
  await act(first, 5, "BLOCK", { note: "Equipment unavailable" });
  await rpc(lead, "list", {});
  await act(lead, 7, "ALLOCATE", { worker: member("Relief D003").id });
  await assert.rejects(act(first, 8, "START"), { code: "42501" });
  await assert.rejects(rpc(first, "image", { report, image: randomUUID() }), { code: "42501" });
  await act(relief, 8, "START");
  assert.deepEqual(await snapshot(), before);
  assert.equal((await rpc(await login("Lead D009"), "list", {})).total, 0);
});
