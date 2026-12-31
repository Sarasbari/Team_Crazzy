/** A citizen files the same pipe twice: warned, or closed by the officer as a duplicate. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { digest } from "@/lib/auth/receipt";
import { resolutionFixture } from "./resolution-fixture";

interface View {
  duplicateOf: string | null;
  reason: string | null;
  canClose: boolean;
  canReopen: boolean;
  duplicates: string[];
  candidates: { report: string; categoryName: string; stage: string }[];
}

interface Own {
  report: string;
  category: string;
  categoryName: string;
  filed: string;
}

test("an officer closes a repeat as a duplicate, and the citizen can contest it", async (t) => {
  const { db, members, codes, rpc } = await resolutionFixture();
  t.after(async () => db.close());

  const sessions: Record<string, string> = {};
  for (const member of members) {
    const session = digest(randomUUID());
    sessions[member.person] = session;
    await rpc(digest(codes[member.id]!), "login", { member: member.id, session });
  }
  const officer = sessions.Mira!;
  const water = sessions["Lead D002"]!;

  const one = async <T>(sql: string, args: unknown[] = []) => (await db.query<T>(sql, args)).rows[0]!;
  const call = async <T>(auth: string, op: string, input: Record<string, unknown>) =>
    (await one<{ result: T }>("select case_duplicate($1,$2,$3) result", [auth, op, JSON.stringify(input)])).result;
  const own = async <T = Own[]>(person: string, op: string, input: Record<string, unknown>) =>
    (await one<{ result: T }>("select own_report($1,$2,$3) result", [person, op, JSON.stringify(input)])).result;
  const row = (report: string) =>
    one<{ stage: string; outcome: string | null; revision: number; note: string | null; status: string; resolved: string | null }>(
      "select c.stage,c.outcome,c.revision,c.public_note note,g.status,g.resolution_date resolved from resolution_cases c join grievances g on g.grievance_id=c.report where c.report=$1",
      [report],
    );
  async function act(auth: string, report: string, action: string, extra: Record<string, unknown> = {}) {
    const { revision } = await row(report);
    return rpc(auth, "command", { report, revision, key: randomUUID(), action, note: "Work reference", ...extra });
  }

  const citizen = randomUUID();
  const receipt = digest(randomUUID());
  async function file(category = "C003"): Promise<string> {
    const { report } = await rpc(receipt, "demo_intake", {
      key: randomUUID(),
      description: "A water pipe burst near the school",
      category,
    });
    await db.query("select save_citizen_case($1,$2,$3)", [citizen, report, receipt]);
    return String(report);
  }
  const close = async (report: string, original: string, extra: Record<string, unknown> = {}) =>
    call(officer, "close", {
      report,
      original,
      reason: "Same burst pipe, filed twice",
      revision: (await row(report)).revision,
      key: randomUUID(),
      ...extra,
    });
  const reopen = async (report: string) =>
    call(officer, "reopen", { report, reason: "A different pipe", revision: (await row(report)).revision });
  const appeal = async (report: string) =>
    rpc(receipt, "respond", {
      report,
      action: "APPEAL",
      note: "This is a different pipe",
      revision: (await row(report)).revision,
      key: randomUUID(),
    });

  const first = await file();
  await act(officer, first, "ASSIGN");
  const second = await file();
  const here = { locality: "Vazirabad", taluka: "Nanded" };

  // Only the citizen's own open reports of that kind in that place are offered.
  assert.deepEqual((await own(citizen, "open", here)).map((x) => x.report).sort(), [first, second]);
  assert.equal((await own(randomUUID(), "open", here)).length, 0);
  assert.equal((await own(citizen, "open", { locality: "Kuntur", taluka: "Naigaon" })).length, 0);
  assert.equal((await own(citizen, "open", {})).length, 0);
  assert.equal((await own(citizen, "open", { ...here, category: "C007" })).length, 0);
  assert.equal((await own(citizen, "open", { taluka: "nanded", category: "C003" })).length, 2);

  // Adding to the first report instead of filing again.
  const additions = async () => (await one<{ n: number }>("select count(*)::int n from case_additions where report=$1", [first])).n;
  await own(citizen, "add", { report: first, note: "Still leaking today" });
  await own(citizen, "add", { report: first, note: "Still leaking today" });
  assert.equal(await additions(), 1);
  await own(citizen, "add", { report: first, note: "x".repeat(900), photos: ["aGVsbG8="] });
  assert.equal(await additions(), 3);
  await assert.rejects(own(randomUUID(), "add", { report: first, note: "Not mine" }), { code: "42501" });

  const view = await call<View>(officer, "view", { report: second });
  assert.equal(view.canClose, true);
  assert.deepEqual(view.candidates.map((x) => x.report), [first]);
  await assert.rejects(call(water, "view", { report: second }), { code: "42501" });
  await assert.rejects(close(second, second), { code: "23514" });
  await assert.rejects(close(second, first, { reason: "no" }), { code: "23514" });
  await assert.rejects(close(second, first, { revision: 99 }), { code: "23505" });

  // A planned later department is dropped with the duplicate.
  await db.query("select case_step($1,'add',$2)", [
    officer,
    JSON.stringify({ report: second, department: "D001", title: "Repair the road", days: 5, key: randomUUID() }),
  ]);
  const press = randomUUID();
  const revision = (await row(second)).revision;
  await close(second, first, { key: press });
  await close(second, first, { key: press, revision });
  const closed = await row(second);
  assert.deepEqual(
    [closed.stage, closed.outcome, closed.status, closed.resolved],
    ["CLOSED", "DUPLICATE", "Closed", null],
  );
  assert.equal(closed.note, `Closed as a duplicate of ${first}. Same burst pipe, filed twice`);
  assert.equal((await one<{ state: string }>("select state from case_steps where report=$1", [second])).state, "CANCELLED");
  const sent = await one<{ n: number }>(
    "select count(*)::int n from citizen_messages where report=$1 and kind='CLOSED_DUPLICATE'",
    [second],
  );
  assert.equal(sent.n, 2);
  assert.deepEqual((await call<View>(officer, "view", { report: first })).duplicates, [second]);
  assert.equal((await call<View>(officer, "view", { report: first })).canClose, false);
  await assert.rejects(close(first, second), { code: "23514" });
  assert.deepEqual((await own(citizen, "open", here)).map((x) => x.report), [first]);

  // It is not a repair, and it is not a second sighting.
  const repeats = await one<{ n: number }>(
    "select count_recurrences('GRV-99999','C003',current_date+1,'Nanded','Vazirabad',false) n",
  );
  assert.equal(repeats.n, 0);
  const hotspots = await one<{ result: { reports: { report: string }[] } }>(
    "select hotspot_check($1,'list','{}') result",
    [officer],
  );
  assert.ok(!hotspots.result.reports.some((x) => x.report === second));

  // The citizen contests it; no work can start until the officer reopens it.
  await appeal(second);
  assert.equal((await row(second)).stage, "APPEAL");
  await assert.rejects(act(officer, second, "REWORK"), { code: "23514" });
  await assert.rejects(act(officer, second, "REINSPECT"), { code: "23514" });
  await reopen(second);
  const reopened = await row(second);
  assert.deepEqual([reopened.stage, reopened.status, reopened.outcome, reopened.note], ["ROUTING", "Submitted", null, null]);
  assert.equal((await call<View>(officer, "view", { report: second })).duplicateOf, null);

  // Closed again, contested again, and this time the officer stands by it.
  await close(second, first);
  await appeal(second);
  await act(officer, second, "UPHOLD");
  assert.deepEqual([(await row(second)).stage, (await row(second)).status], ["CLOSED", "Closed"]);
  assert.equal((await call<View>(officer, "view", { report: second })).canReopen, true);

  // Reopening goes back to where the report was.
  const third = await file();
  await act(officer, third, "ASSIGN");
  await close(third, first);
  await reopen(third);
  assert.equal((await row(third)).stage, "ASSIGNED");

  // Once a worker has the job it can no longer be written off as a duplicate.
  await act(water, third, "ACCEPT");
  await act(water, third, "ALLOCATE", {
    worker: members.find((m) => m.person === "Crew D002")!.id,
    site: "Rear",
    relation: "NEW",
  });
  await assert.rejects(close(third, first), { code: "23514" });

  // Contact details of a duplicate are dropped a week later.
  await db.query("insert into citizen_contacts(report,email) values($1,'someone@example.test') on conflict(report) do update set email=excluded.email", [second]);
  const contacts = async () => (await one<{ n: number }>("select count(*)::int n from citizen_contacts where report=$1", [second])).n;
  await db.query("select claim_citizen_messages(1)");
  assert.equal(await contacts(), 1);
  await db.query("update case_duplicates set created=now()-interval '8 days' where report=$1", [second]);
  await db.query("select claim_citizen_messages(1)");
  assert.equal(await contacts(), 0);

  // A protected report is never closed this way.
  const answer = await rpc(receipt, "demo_intake", {
    key: randomUUID(),
    description: "A water pipe burst near the school",
    category: "C003",
    protect: true,
  });
  await assert.rejects(close(String(answer.report), first));
});
