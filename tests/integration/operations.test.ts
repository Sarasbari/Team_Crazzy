import { randomUUID } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { digest } from "@/lib/auth/receipt";
import { resolutionFixture } from "./resolution-fixture";

test("parallel evidence, scoped task access, stale retries, independent review and outcome cohorts", async (t) => {
  const { db, rpc, members, codes } = await resolutionFixture();
  t.after(async () => db.close());
  const id = (name: string) => members.find((m) => m.person === name)!.id;
  async function login(name: string) {
    const session = digest(randomUUID());
    await rpc(digest(codes[id(name)]!), "login", { member: id(name), session });
    return session;
  }
  const lead = await login("Lead D003"),
    worker = await login("Crew D003"),
    relief = await login("Relief D003");
  const officer = await login("Mira"),
    admin = await login("Dev"),
    other = await login("Lead D002");
  const owner = digest(randomUUID());
  const { report } = await rpc(owner, "demo_intake", {
    key: randomUUID(),
    category: "C007",
    description: "Waste near lane",
  });
  async function command(user: string, action: string, extra = {}) {
    const { revision } = await rpc(owner, "track", { report });
    return rpc(user, user === owner ? "respond" : "command", {
      key: randomUUID(),
      report,
      revision,
      action,
      note: "Reference",
      ...extra,
    });
  }
  await command(officer, "ASSIGN");
  await command(lead, "ACCEPT");
  await db.exec("insert into resolution_evidence_policy values ('Nanded',30,true,'Test policy')");
  await assert.rejects(
    command(lead, "ALLOCATE", { worker: id("Crew D003"), relation: "NEW", site: "unknown" }),
    { code: "23514" },
  );
  await db.query(
    "insert into resolution_sites values ('Nanded','D003','vazirabad / rear','SITE-01',$1,true)",
    [id("Dev")],
  );
  await command(lead, "ALLOCATE", { worker: id("Crew D003"), relation: "NEW", site: "rear" });
  const create = {
    key: randomUUID(),
    action: "ADD",
    worker: id("Relief D003"),
    revision: 3,
    title: "Check lane",
    report,
  };
  await assert.rejects(rpc(other, "task", create));
  const first = await rpc(lead, "task", create);
  assert.deepEqual(await rpc(lead, "task", create), first);
  await assert.rejects(rpc(lead, "task", { ...create, title: "Altered" }), { code: "23505" });
  await assert.rejects(rpc(lead, "task", { ...create, key: randomUUID() }), { code: "23505" });
  assert.deepEqual(await rpc(worker, "tasks", {}), []);
  assert.deepEqual(await rpc(other, "tasks", {}), []);
  const task = (user: string, revision: number, action: string) =>
    rpc(user, "task", {
      task: first.id,
      report,
      revision,
      action,
      key: randomUUID(),
      note: "Observation",
      minutes: 15,
    });
  await assert.rejects(task(worker, 0, "START"), { code: "42501" });
  await task(relief, 0, "START");
  await command(worker, "START");
  await command(worker,"PHOTO",{kind:"before",image:"synthetic-before",checksum:"before"});
  await command(worker, "PHOTO", { kind: "after", image: "synthetic", checksum: "test-only" });
  await command(worker, "SUBMIT");
  await assert.rejects(command(lead, "QUALITY_OK"), { code: "23514" });
  await task(relief, 1, "SUBMIT");
  await assert.rejects(task(relief, 2, "APPROVE"));
  await task(lead, 2, "RETURN");
  await task(relief, 3, "START");
  await task(relief, 4, "SUBMIT");
  await task(lead, 5, "APPROVE");
  await command(lead, "QUALITY_OK");
  await command(officer, "VERIFY");
  await command(owner, "READ");
  await command(owner, "CONFIRM");
  const query = { from: "2020-01-01", to: "2099-12-31", source: "SYNTHETIC_DEMO" };
  await assert.rejects(rpc(worker, "outcomes", query), { code: "42501" });
  assert.equal((await rpc(admin, "outcomes", { ...query, source: "LIVE" })).reports, 0);
  assert.equal((await rpc(admin, "outcomes", query)).eligible, 0);
  await db.exec(
    "update resolution_cases set deadline=now()-interval '1 day'; update resolution_orders set verified=now()-interval '8 days'; update resolution_checks set due=now()-interval '1 day'",
  );
  const stats = await rpc(admin, "outcomes", query);
  assert.equal(stats.confirmed, 1);
  assert.equal(stats.eligible, 1);
  assert.equal(stats.missing, 1);
  assert.equal(stats.due_checks, 1);
  assert.equal(stats.staff_minutes, 15);
  assert.equal(stats.rework, 1);
  assert.equal(stats.jobs, 1);
  assert.equal(stats.tasks, 1);
  const eligible = async (apply = false) =>
    (await db.query<{ n: number }>("select resolution_expire_evidence($1) as n", [apply])).rows[0]!
      .n;
  assert.equal(await eligible(), 0);
  await db.exec(
    "update resolution_cases set closed_at=now()-interval '31 days';update resolution_checks set outcome='CLEAN';update resolution_orders set evidence_hold=true",
  );
  assert.equal(await eligible(true), 0);
  await db.exec("update resolution_orders set evidence_hold=false");
  assert.equal(await eligible(), 2);
  assert.equal(await eligible(true), 2);
  assert.equal(await eligible(true), 0);
  assert.equal((await db.query("select * from resolution_erasure_log")).rows.length, 2);
  const masked = (await rpc(admin, "export", {
    from: query.from,
    to: query.to,
    note: "Quality assurance",
  })) as unknown as Record<string, unknown>[];
  assert.ok(masked.length > 0);
  for (const event of masked) {
    assert.deepEqual(Object.keys(event).sort(), ["action", "created", "department", "id", "stage"]);
  }
  const request = {
    action: "ISSUE",
    person: "Worker 452",
    role: "worker",
    department: "D003",
    days: 10,
    credential: digest(randomUUID()),
    note: "Approved service visit",
  };
  await assert.rejects(rpc(lead, "provision", request), { code: "42501" });
  await assert.rejects(rpc(admin, "provision", { ...request, role: "admin" }), { code: "42501" });
  const issued = await rpc(admin, "provision", request);
  const session = digest(randomUUID());
  await rpc(request.credential, "login", { member: issued.member, session });
  assert.equal((await rpc(session, "list", {})).department, "D003");
  await rpc(admin, "provision", {
    ...request,
    action: "ROTATE",
    member: issued.member,
    credential: digest(randomUUID()),
  });
  await assert.rejects(rpc(session, "list", {}), { code: "P0002" });
  assert.equal((await rpc(admin, "outcomes", { ...query, department: "D009" })).reports, 0);
  await db.query("update resolution_members set valid_until=now()-interval '1 hour' where id=$1", [
    id("Dev"),
  ]);
  await assert.rejects(rpc(admin, "outcomes", query), { code: "P0002" });
});
