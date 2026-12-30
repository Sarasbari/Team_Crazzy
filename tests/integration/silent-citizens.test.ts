/** A repeated submission makes one case; a silent citizen is reminded and flagged, never counted as agreeing. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { digest } from "@/lib/auth/receipt";
import { resolutionFixture } from "./resolution-fixture";

interface Waiting {
  report: string;
  reason: string;
  remindedAt: string;
  flaggedAt: string | null;
}

test("one case per submission, then reminders for a citizen who never replies", async (t) => {
  const { db, members, codes, rpc } = await resolutionFixture();
  t.after(() => db.close());
  const id = members.find((m) => m.person === "Mira")!.id;
  const officer = digest(randomUUID());
  await rpc(digest(codes[id]!), "login", { member: id, session: officer });

  const followup = async (auth: string, op: string, input: Record<string, unknown> = {}) =>
    (
      await db.query<{ result: { waiting: unknown } }>("select followup_check($1,$2,$3) result", [
        auth,
        op,
        JSON.stringify(input),
      ])
    ).rows[0]!.result.waiting;

  const residentId = randomUUID();
  const profile = { op: "profile", name: "Sample", surname: "Resident", taluka: "Nanded", locality: "New village", address: "Private house", phone: "9000000000" };
  await db.query("select citizen_account($1,$2)", [residentId, JSON.stringify(profile)]);

  async function report(category: string) {
    const owner = digest(randomUUID());
    const submission = { residentId, key: randomUUID(), category, description: "Water problem near the east gate" };
    const first = await rpc(owner, "demo_intake", submission);
    // The reply was lost and the phone sends the same report again.
    const again = await rpc(owner, "demo_intake", submission);
    assert.equal(again.report, first.report);
    const rid = String(first.report);
    const { revision } = await rpc(owner, "track", { report: rid });
    await rpc(officer, "command", { report: rid, key: randomUUID(), revision, action: "ASK", note: "Which side of the gate?" });
    return { owner, rid };
  }

  const urgent = await report("C003");
  const routine = await report("C004");
  const { rows } = await db.query<{ n: number }>("select count(*)::int n from grievances");
  assert.equal(rows[0]!.n, 2);

  assert.deepEqual(await followup(officer, "list"), []);
  assert.equal(await followup(urgent.owner, "mine", { report: urgent.rid }), null);

  const reminded = (await followup(officer, "advance", { hours: 25 })) as Waiting[];
  assert.equal(reminded.length, 2);
  assert.ok(reminded.every((w) => w.reason === "QUESTION" && w.remindedAt && !w.flaggedAt));

  await followup(officer, "advance", { hours: 49 });
  const flagged = (await followup(officer, "advance", { hours: 49 })) as Waiting[];
  assert.deepEqual(
    flagged.filter((w) => w.flaggedAt).map((w) => w.report),
    [urgent.rid],
  );
  const events = await db.query<{ report: string }>("select report from resolution_events where action='NO_REPLY'");
  assert.deepEqual(events.rows.map((e) => e.report), [urgent.rid]);

  // Silence changed nothing about the case.
  const row = await rpc(urgent.owner, "track", { report: urgent.rid });
  assert.equal(row.stage, "NEEDS_INFO");
  assert.equal(row.outcome ?? null, null);
  assert.equal(((await followup(urgent.owner, "mine", { report: urgent.rid })) as Waiting).reason, "QUESTION");

  // One citizen cannot read another's reminder, and a reply ends the wait.
  await assert.rejects(followup(routine.owner, "mine", { report: urgent.rid }));
  const { revision } = await rpc(urgent.owner, "track", { report: urgent.rid });
  await rpc(urgent.owner, "respond", { report: urgent.rid, key: randomUUID(), revision, action: "CLARIFY", note: "North side" });
  const left = (await followup(officer, "list")) as Waiting[];
  assert.deepEqual(left.map((w) => w.report), [routine.rid]);

  // Notes from analysis are not questions, so they never count as waiting on the citizen.
  await db.query("begin");
  await db.query("select set_config('nivaran.resolution',$1,true)", [routine.rid]);
  await db.query(`update grievances set missing_fields='["exact spot"]' where grievance_id=$1`, [routine.rid]);
  await db.query("commit");
  const reasons = (await followup(officer, "advance", { hours: 72 })) as Waiting[];
  assert.deepEqual(reasons.map((w) => w.reason), ["QUESTION"]);

  // The demo clock never moves a real citizen's case.
  await db.query("delete from resolution_followups");
  await db.query("begin");
  await db.query("select set_config('nivaran.resolution',$1,true)", [routine.rid]);
  await db.query("update grievances set data_origin='LIVE' where grievance_id=$1", [routine.rid]);
  await db.query("commit");
  assert.deepEqual(await followup(officer, "advance", { hours: 72 }), []);
});
