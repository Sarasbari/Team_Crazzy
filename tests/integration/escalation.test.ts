/** A dispute and then missed deadlines move one case up a level at a time, each trigger once. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { digest } from "@/lib/auth/receipt";
import { resolutionFixture } from "./resolution-fixture";

interface Step {
  level: number;
  trigger: string;
  owner: string | null;
  previousDue: string | null;
  due: string | null;
  reason: string | null;
}
interface Listed {
  report: string;
  mine: boolean;
  filed: string;
  originalDue: string;
  steps: Step[];
}

test("dispute, then missed deadlines, escalate the same case", async (t) => {
  const { db, members, codes, rpc } = await resolutionFixture();
  t.after(() => db.close());
  await db.query("update resolution_members set level='supervisor' where person='Inspector'");
  await db.query(
    "insert into resolution_members(person,role,district,credential,clearance,level) values('Senior','officer','Nanded',$1,true,'senior')",
    [digest(randomUUID())],
  );
  const login = async (person: string) => {
    const id = members.find((m) => m.person === person)!.id;
    const session = digest(randomUUID());
    await rpc(digest(codes[id]!), "login", { member: id, session });
    return session;
  };
  const officer = await login("Mira");
  const supervisor = await login("Inspector");
  const lead = await login("Lead D002");

  const check = async <T = { cases: Listed[] }>(auth: string, op: string, input: Record<string, unknown> = {}) =>
    (await db.query<{ result: T }>("select escalation_check($1,$2,$3) result", [auth, op, JSON.stringify(input)])).rows[0]!.result;

  const residentId = randomUUID();
  const profile = { op: "profile", name: "Sample", surname: "Resident", taluka: "Nanded", locality: "New village", address: "Private house", phone: "9000000000" };
  await db.query("select citizen_account($1,$2)", [residentId, JSON.stringify(profile)]);
  const owner = digest(randomUUID());
  const { report } = await rpc(owner, "demo_intake", { residentId, key: randomUUID(), category: "C003", description: "Broken water main near east gate" });
  const rid = String(report);

  // Nothing is overdue yet.
  assert.deepEqual((await check(officer, "list")).cases, []);

  // The office closes it; the citizen disputes.
  await db.query("begin");
  await db.query("select set_config('nivaran.resolution',$1,true)", [rid]);
  await db.query("update resolution_cases set stage='CLOSED',outcome='OFFICER_COMPLETED',closed_at=now() where report=$1", [rid]);
  await db.query("commit");
  const { revision } = await rpc(owner, "track", { report: rid });
  const dispute = { report: rid, key: randomUUID(), revision, action: "APPEAL", note: "Water is still leaking" };
  await rpc(owner, "respond", dispute);
  await rpc(owner, "respond", dispute);

  let [row] = (await check(officer, "list")).cases;
  assert.equal(row!.report, rid);
  assert.deepEqual(row!.steps.map((s) => [s.level, s.trigger, s.owner, s.reason]), [[1, "DISPUTE", "Inspector", "Water is still leaking"]]);
  assert.equal(row!.steps[0]!.previousDue, row!.originalDue);
  assert.equal((await check(supervisor, "list")).cases[0]!.mine, true);
  const inbox = async (auth: string) =>
    ((await rpc(auth, "list", {})).escalatedToMe as { report: string }[]).map((c) => c.report);
  assert.deepEqual(await inbox(supervisor), [rid]);
  assert.deepEqual(await inbox(officer), []);

  // Officer rows carry the AI's reading once there is one.
  await db.query("begin");
  await db.query("select set_config('nivaran.resolution',$1,true)", [rid]);
  await db.query("update grievances set summary_en='Water main broken',decision_evidence=$2 where grievance_id=$1", [
    rid,
    JSON.stringify({ model: "test-model", confidence: 0.9, sentiment: "FRUSTRATED", reasons: ["Needs review."], duplicate_candidates: ["GRV-00001"] }),
  ]);
  await db.query("commit");
  const rows = (await rpc(officer, "list", {})).cases as { report: string; ai?: unknown }[];
  assert.deepEqual(rows.find((c) => c.report === rid)!.ai, {
    summary: "Water main broken", confidence: 0.9, sentiment: "FRUSTRATED", reason: "Needs review.", duplicates: ["GRV-00001"],
  });

  // A malformed AI record must not take the whole queue down.
  await db.query("begin");
  await db.query("select set_config('nivaran.resolution',$1,true)", [rid]);
  await db.query("update grievances set decision_evidence=decision_evidence||'{\"duplicate_candidates\":2}'::jsonb where grievance_id=$1", [rid]);
  await db.query("commit");
  const odd = (await rpc(officer, "list", {})).cases as { report: string; ai?: { duplicates: string[] } }[];
  assert.deepEqual(odd.find((c) => c.report === rid)!.ai!.duplicates, []);

  // The supervisor misses it; listing again does not escalate a second time.
  [row] = (await check(officer, "jump", { report: rid })).cases;
  await check(officer, "list");
  [row] = (await check(officer, "list")).cases;
  assert.deepEqual(row!.steps.map((s) => [s.level, s.trigger, s.owner]), [[1, "DISPUTE", "Inspector"], [2, "DEADLINE", "Senior"]]);
  assert.equal(row!.steps[1]!.previousDue, row!.steps[0]!.due);
  assert.deepEqual(await inbox(supervisor), []);

  // The senior officer misses it: a person has to step in, and it stops there.
  await check(officer, "jump", { report: rid });
  [row] = (await check(officer, "jump", { report: rid })).cases;
  assert.deepEqual(row!.steps.map((s) => s.level), [1, 2, 3]);
  assert.equal(row!.steps[2]!.owner, null);
  assert.equal(row!.steps[2]!.due, null);

  const events = await db.query<{ n: number }>("select count(*)::int n from resolution_events where report=$1 and action='ESCALATE'", [rid]);
  assert.equal(events.rows[0]!.n, 3);
  const notices = await db.query<{ n: number }>("select count(*)::int n from notification_outbox where grievance_id=$1 and event_type='GRIEVANCE_ESCALATED'", [rid]);
  assert.equal(notices.rows[0]!.n, 3);

  // Each step with an owner tells that owner; the last step has none.
  const told = await db.query<{ owner: string }>(
    "select payload->>'owner' owner from notification_outbox where grievance_id=$1 and event_type='ESCALATION_OWNER_NOTICE' order by (payload->>'escalation_level')::int",
    [rid],
  );
  assert.deepEqual(told.rows.map((r) => r.owner), ["Inspector", "Senior"]);
  // The citizen sees the steps without staff names; others see nothing.
  const mine = await check<{ steps: Step[] }>(owner, "mine", { report: rid });
  assert.deepEqual(mine.steps.map((s) => [s.level, s.owner]), [[1, null], [2, null], [3, null]]);
  await assert.rejects(check(digest(randomUUID()), "mine", { report: rid }));
  await assert.rejects(check(lead, "list"));
});

test("only deadlines that pass after switch-on escalate, and the demo clock leaves real cases alone", async (t) => {
  const { db, members, codes, rpc } = await resolutionFixture();
  t.after(() => db.close());
  const id = members.find((m) => m.person === "Mira")!.id;
  const officer = digest(randomUUID());
  await rpc(digest(codes[id]!), "login", { member: id, session: officer });
  await db.query("update resolution_members set level='senior' where person='Inspector'");
  await db.exec(`insert into grievances(grievance_id,complaint_text,category_id,normalized_taluka,data_origin,due_at)
    values('GRV-70001','Old overdue case','C003','Nanded','LIVE',now()-interval '30 days'),
      ('GRV-70002','Newly overdue case','C003','Nanded','LIVE',now());
    insert into resolution_cases(report,district,stage,observed) select grievance_id,'Nanded','ROUTING',now() from grievances;`);
  await db.query("select escalate_sweep()");
  await db.query("select escalate_sweep()");
  const rows = await db.query<{ report: string; level: number }>("select report,level from case_escalations");
  // No supervisor exists, so the senior officer takes it directly.
  assert.deepEqual(rows.rows, [{ report: "GRV-70002", level: 2 }]);
  await assert.rejects(db.query("select escalation_check($1,'jump',$2)", [officer, JSON.stringify({ report: "GRV-70002" })]));
});
