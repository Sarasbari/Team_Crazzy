/** Fixes from the end-to-end audit: task cancel, stuck hand-off, escalation windows, reminders. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { digest } from "@/lib/auth/receipt";
import { resolutionFixture } from "./resolution-fixture";

interface Listing {
  seniorNamed: boolean;
  tasks: { id: string; state: string; revision: number; ready: boolean; senior: string | null }[];
}

async function setup() {
  const fixture = await resolutionFixture();
  const { db, members, codes, rpc } = fixture;
  const login = async (person: string) => {
    const id = members.find((m) => m.person === person)!.id;
    const session = digest(randomUUID());
    await rpc(digest(codes[id]!), "login", { member: id, session });
    return session;
  };
  const residentId = randomUUID();
  const profile = { op: "profile", name: "Sample", surname: "Resident", taluka: "Nanded", locality: "New village", address: "Private house", phone: "9000000000" };
  await db.query("select citizen_account($1,$2)", [residentId, JSON.stringify(profile)]);
  const owner = digest(randomUUID());
  const { report } = await rpc(owner, "demo_intake", { residentId, key: randomUUID(), category: "C003", description: "Broken water main near east gate" });
  const task = async <T = { id: string; state: string; revision: number }>(auth: string, op: string, input: Record<string, unknown>) =>
    (await db.query<{ r: T }>("select case_task($1,$2,$3) r", [auth, op, JSON.stringify(input)])).rows[0]!.r;
  return { ...fixture, login, task, owner, rid: String(report) };
}

const due = () => new Date(Date.now() + 86_400_000).toISOString();

test("a cancelled task needs a reason, stops blocking and frees the tasks after it", async (t) => {
  const { db, login, task, rid } = await setup();
  t.after(() => db.close());
  const officer = await login("Mira");
  const lead = await login("Lead D002");
  const first = await task(officer, "add", { report: rid, key: randomUUID(), department: "D002", title: "Added by mistake", due: due() });
  await task(officer, "add", { report: rid, key: randomUUID(), department: "D002", title: "Road", due: due(), after: [first.id] });

  await assert.rejects(task(lead, "act", { task: first.id, revision: 0, action: "CANCEL", note: "not ours" }));
  await assert.rejects(task(officer, "act", { task: first.id, revision: 0, action: "CANCEL" }));
  const cancelled = await task(officer, "act", { task: first.id, revision: 0, action: "CANCEL", note: "Added by mistake" });
  assert.equal(cancelled.state, "CANCELLED");

  const list = await task<Listing>(officer, "list", { report: rid });
  assert.equal(list.tasks[1]!.ready, true);
  await assert.rejects(task(lead, "act", { task: first.id, revision: 1, action: "START" }));
});

test("with no senior officer, a stopped hand-off can still be decided", async (t) => {
  const { db, members, login, task, rid } = await setup();
  t.after(() => db.close());
  const officer = await login("Mira");
  const lead = await login("Lead D002");
  const other = members.find((m) => m.role === "department" && m.person !== "Lead D002")!;
  const otherLead = await login(other.person);
  const unit = (await db.query<{ department: string }>("select department from resolution_members where id=$1", [other.id])).rows[0]!.department;

  const added = await task(officer, "add", { report: rid, key: randomUUID(), department: "D002", title: "Who owns this", due: due() });
  await task(lead, "act", { task: added.id, revision: 0, action: "TRANSFER", department: unit, note: "not ours" });
  const stopped = await task(otherLead, "act", { task: added.id, revision: 1, action: "TRANSFER", department: "D002", note: "not ours either" });
  assert.equal(stopped.state, "FROZEN");
  const list = await task<Listing>(officer, "list", { report: rid });
  assert.equal(list.seniorNamed, false);
  assert.ok(list.tasks[0]!.senior);
  const decided = await task(officer, "act", { task: added.id, revision: 2, action: "RESOLVE", department: "D002", note: "Water owns it" });
  assert.equal(decided.state, "OPEN");
});

test("escalation windows follow the active policy and default to 24 then 12 hours", async (t) => {
  const { db, rid } = await setup();
  t.after(() => db.close());
  await db.query("update resolution_members set level='supervisor' where person='Inspector'");
  await db.query("insert into resolution_members(person,role,district,credential,clearance,level) values('Senior','officer','Nanded',$1,true,'senior')", [digest(randomUUID())]);
  const hours = async (report: string) =>
    (await db.query<{ h: number }>("select extract(epoch from due-created)/3600 h from case_escalations where report=$1 and level<3 order by level", [report])).rows.map((r) => Number(r.h));
  const escalate = (key: string) => db.query("select escalate_case($1,'DEADLINE',$2,'test',now())", [rid, key]);

  await escalate("a");
  await escalate("b");
  assert.deepEqual(await hours(rid), [24, 12]);

  await db.query("delete from case_escalations");
  await db.query("insert into policy_versions(version,hash,snapshot,activated_by) values(4,'h',$1,'test')", [
    JSON.stringify({ categories: [{ id: "C003", escalationHours: [12, 6], requiredFields: [] }], localRules: [] }),
  ]);
  await db.query("update policy_state set version=4");
  await escalate("c");
  await escalate("d");
  assert.deepEqual(await hours(rid), [12, 6]);
});

test("the scheduled follow-up run reminds once", async (t) => {
  const { db } = await resolutionFixture();
  t.after(() => db.close());
  await db.exec(`insert into grievances(grievance_id,complaint_text,category_id,normalized_taluka,data_origin)
    values('GRV-70003','Needs a reply','C003','Nanded','LIVE');
    insert into resolution_cases(report,district,stage,observed) values('GRV-70003','Nanded','NEEDS_INFO',now()-interval '30 hours');`);
  await db.query("select followup_sweep()");
  await db.query("select followup_sweep()");
  const rows = await db.query<{ n: number }>("select count(*)::int n from resolution_followups");
  assert.equal(rows.rows[0]!.n, 1);
});
