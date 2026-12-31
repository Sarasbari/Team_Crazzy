/** Burst pipe: Water Supply fixes it, the officer checks, then Public Works repairs the road. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { digest } from "@/lib/auth/receipt";
import { resolutionFixture } from "./resolution-fixture";

interface Step {
  id: number;
  department: string;
  from: string | null;
  title: string;
  days: number;
  state: "WAITING" | "SENT" | "CANCELLED";
}

interface Answer {
  report: string;
  stage: string;
  department: string;
  revision: number;
  total: number;
  done: number;
  description: string;
  category: string;
  steps: Step[];
}

test("a case passes from one department to the next, checked by an officer each time", async (t) => {
  const { db, members, codes, rpc } = await resolutionFixture();
  t.after(async () => db.close());
  // Someone to escalate to, so a missed deadline gets a time limit of its own.
  await db.query(
    "insert into resolution_members(person,role,district,credential,clearance,level) values('Supervisor','officer','Nanded',$1,true,'supervisor')",
    [digest("s".repeat(64))],
  );

  const sessions: Record<string, string> = {};
  for (const member of members) {
    const session = digest(randomUUID());
    sessions[member.person] = session;
    await rpc(digest(codes[member.id]!), "login", { member: member.id, session });
  }
  const officer = sessions.Mira!;
  const water = sessions["Lead D002"]!;
  const roads = sessions["Lead D001"]!;
  const worker = (department: string) => members.find((m) => m.person === "Crew " + department)!.id;

  const step = async (auth: string, op: string, input: Record<string, unknown>) =>
    (await db.query<{ result: Answer }>("select case_step($1,$2,$3) result", [auth, op, JSON.stringify(input)]))
      .rows[0]!.result;
  const row = async (report: string) =>
    (
      await db.query<{ stage: string; department: string; job: string | null; escalated: boolean; revision: number; due: string; status: string }>(
        "select c.stage,c.department,c.job,c.escalated,c.revision,g.due_at due,g.status from resolution_cases c join grievances g on g.grievance_id=c.report where c.report=$1",
        [report],
      )
    ).rows[0]!;

  async function act(auth: string, report: string, action: string, extra: Record<string, unknown> = {}) {
    const { revision } = await row(report);
    return rpc(auth, "command", { report, revision, key: randomUUID(), action, note: "Work reference", ...extra });
  }
  /** Department accepts, a worker does the job and submits proof. */
  async function work(lead: string, department: string, report: string) {
    const crew = sessions["Crew " + department]!;
    await act(lead, report, "ACCEPT");
    await act(lead, report, "ALLOCATE", { worker: worker(department), site: "Rear", relation: "NEW" });
    await act(crew, report, "START");
    for (const kind of ["before", "after"]) await act(crew, report, "PHOTO", { kind, image: kind, checksum: kind });
    await act(crew, report, "SUBMIT");
  }

  const owner = digest(randomUUID());
  async function file(): Promise<string> {
    const { report } = await rpc(owner, "demo_intake", {
      key: randomUUID(),
      description: "A water pipe burst and has damaged the road",
      category: "C003",
    });
    await act(officer, String(report), "ASSIGN");
    return String(report);
  }

  const report = await file();
  const add = (department: string, title: string, key = randomUUID()) =>
    step(officer, "add", { report, department, title, days: 5, key });

  await assert.rejects(add("D002", "Same department again"), { code: "23514" });
  await assert.rejects(step(water, "add", { report, department: "D001", title: "Not an officer", days: 5, key: randomUUID() }), { code: "42501" });
  const key = randomUUID();
  await add("D001", "Repair the road", key);
  await add("D001", "Repair the road", key);
  assert.equal((await step(officer, "list", { report })).steps.length, 1);

  // Public Works sees it coming; Water Supply has nothing waiting on it.
  assert.deepEqual((await step(roads, "list", { report: null })).steps.map((s) => s.title), ["Repair the road"]);
  assert.equal((await step(water, "list", { report: null })).steps.length, 0);
  const context = await step(officer, "context", { report });
  assert.equal(context.category, "C003");
  assert.match(context.description, /burst/);

  await work(water, "D002", report);
  assert.equal((await row(report)).stage, "VERIFY");

  // Cannot be completed while another department is still to work.
  await assert.rejects(act(officer, report, "VERIFY"), { code: "23514" });
  await assert.rejects(db.query("update resolution_cases set stage='CLOSED' where report=$1", [report]), /still to work/);

  // A missed deadline on the first department must not follow the second.
  await db.query("select escalate_case($1,'DEADLINE',$2,'Deadline missed',now()-interval '5 days')", [report, "relay-" + report]);

  const before = await row(report);
  const send = { report, revision: before.revision, key: randomUUID(), note: "Pipe joint checked" };
  await assert.rejects(step(officer, "send", { ...send, note: "" }), { code: "23514" });
  await assert.rejects(step(officer, "send", { ...send, revision: before.revision - 1 }), { code: "23505" });
  await assert.rejects(step(water, "send", send), { code: "42501" });
  const sent = await step(officer, "send", send);
  assert.equal(sent.department, "D001");
  assert.equal((await step(officer, "send", send)).revision, sent.revision, "a repeated press changes nothing");

  const after = await row(report);
  assert.deepEqual(
    { stage: after.stage, department: after.department, job: after.job, escalated: after.escalated, status: after.status },
    { stage: "ASSIGNED", department: "D001", job: null, escalated: false, status: "In Progress" },
  );
  const daysLeft = (new Date(after.due).getTime() - Date.now()) / 86_400_000;
  assert.ok(daysLeft > 4.9 && daysLeft <= 5, "the deadline starts at hand-over");
  const escalation = await db.query<{ late: boolean }>(
    "select due<now() late from case_escalations where report=$1 order by level desc limit 1",
    [report],
  );
  assert.equal(escalation.rows[0]!.late, false);

  // Public Works is told what was finished, and Water Supply is out of the case.
  const inbox = await rpc(roads, "list", {});
  assert.match(JSON.stringify(inbox.cases), /Repair the road/);
  assert.match(JSON.stringify(inbox.cases), /Pipe joint checked/);
  await assert.rejects(act(water, report, "ACCEPT"), { code: "42501" });
  assert.equal((await step(roads, "list", { report: null })).steps.length, 0);
  assert.equal(
    (await db.query("select 1 from notification_outbox where grievance_id=$1 and event_type='GRIEVANCE_ASSIGNED'", [report])).rows.length,
    2,
  );
  assert.deepEqual(
    await step(owner, "mine", { report }).then(({ total, done, department }) => ({ total, done, department })),
    { total: 2, done: 1, department: "D001" },
  );

  await work(roads, "D001", report);
  await act(officer, report, "VERIFY");
  assert.equal((await row(report)).stage, "CLOSED");
  assert.equal((await step(owner, "mine", { report })).done, 2);
  await assert.rejects(add("D005", "Too late"), { code: "23514" });
  await assert.rejects(step(digest("someone else"), "mine", { report }), { code: "P0002" });

  // A step added by mistake can be withdrawn, and then the case completes as usual.
  const second = await file();
  await step(officer, "add", { report: second, department: "D001", title: "Not needed", days: 3, key: randomUUID() });
  const [mistake] = (await step(officer, "list", { report: second })).steps;
  await assert.rejects(step(officer, "remove", { report: second, step: mistake!.id, note: "" }), { code: "23514" });
  await step(officer, "remove", { report: second, step: mistake!.id, note: "Road is fine" });
  await work(water, "D002", second);
  await act(officer, second, "VERIFY");

  // Protected complaints stay with the specialist channel.
  const third = await file();
  await db.query("select set_config('nivaran.resolution',$1,false)", [third]);
  await db.query("update grievances set sensitive=true where grievance_id=$1", [third]);
  await assert.rejects(step(officer, "add", { report: third, department: "D001", title: "Road", days: 3, key: randomUUID() }), { code: "23514" });
});
