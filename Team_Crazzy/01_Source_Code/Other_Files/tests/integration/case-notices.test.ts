/** Each key moment of a case sends its own notice to the citizen and, when due, to an officer. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { digest } from "@/lib/auth/receipt";
import { resolutionFixture } from "./resolution-fixture";

interface Notice {
  id: number;
  kind: string;
  channel: "EMAIL" | "WHATSAPP";
  body: string;
}

async function fixture() {
  const f = await resolutionFixture();
  const query = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
    (await f.db.query<T>(sql, params)).rows;
  const login = async (person: string) => {
    const id = f.members.find((m) => m.person === person)!.id;
    const session = digest(randomUUID());
    await f.rpc(digest(f.codes[id]!), "login", { member: id, session });
    return session;
  };
  const residentId = randomUUID();
  const profile = { op: "profile", name: "Sample", surname: "Resident", taluka: "Nanded", locality: "New village", address: "Private house", phone: "9000000000" };
  await query("select citizen_account($1,$2)", [residentId, JSON.stringify(profile)]);
  const owner = digest(randomUUID());
  const file = async (extra: Record<string, unknown> = {}) =>
    String((await f.rpc(owner, "demo_intake", { residentId, key: randomUUID(), category: "C003", description: "Broken water main near east gate", ...extra })).report);
  const act = async (who: string, report: string, action: string, params: Record<string, unknown> = {}) => {
    const { revision } = await f.rpc(owner, "track", { report });
    return f.rpc(who, who === owner ? "respond" : "command", {
      report, key: randomUUID(), revision, action, note: "Checked at the site", ...params,
    });
  };

  /** Messages queued since the previous call, as "KIND CHANNEL" strings. */
  const seen = { citizen_messages: 0, staff_messages: 0 };
  const drain = async (table: keyof typeof seen, report: string) => {
    const rows = await query<Notice>(
      `select id::int,kind,channel,body from ${table} where report=$1 and id>$2 order by id`,
      [report, seen[table]],
    );
    seen[table] = rows.at(-1)?.id ?? seen[table];
    return rows;
  };
  const tags = (rows: Notice[]) => rows.map((r) => `${r.kind} ${r.channel}`).sort();
  return { ...f, query, login, owner, file, act, drain, tags };
}

test("each moment of a case sends one notice of its own", async (t) => {
  const f = await fixture();
  t.after(() => f.db.close());
  const officer = await f.login("Mira");
  const lead = await f.login("Lead D002");
  const crew = await f.login("Crew D002");
  const report = await f.file();
  const citizen = async () => f.tags(await f.drain("citizen_messages", report));
  const staff = async () => f.tags(await f.drain("staff_messages", report));

  await citizen();
  await f.query("select save_contact($1,$2,'a@example.test','919876543210')", [report, f.owner]);
  assert.deepEqual(await citizen(), ["SUBSCRIBED EMAIL"]);

  await f.act(officer, report, "ASK");
  assert.deepEqual(await citizen(), ["NEEDS_INFO EMAIL", "NEEDS_INFO WHATSAPP"]);
  await f.act(f.owner, report, "CLARIFY");

  await f.act(officer, report, "ASSIGN", { department: "D002" });
  assert.deepEqual(await citizen(), ["DEPARTMENT_ASSIGNED WHATSAPP", "GRIEVANCE_ASSIGNED EMAIL"]);

  await f.act(lead, report, "ACCEPT");
  await f.act(lead, report, "ALLOCATE", { worker: f.members.find((m) => m.person === "Crew D002")!.id });
  await f.act(crew, report, "START");
  for (const kind of ["before", "after"]) {
    await f.act(crew, report, "PHOTO", { kind, image: kind, checksum: digest(kind), capturedAt: new Date().toISOString() });
  }
  await f.act(crew, report, "SUBMIT", { clip: "video" });
  const ids = (await f.query<{ id: string }>("select id from resolution_proof")).map((p) => p.id);
  for (const image of ids) await f.rpc(officer, "image", { report, image });
  await citizen();
  await f.act(officer, report, "VERIFY", { release: ids });
  assert.deepEqual(await citizen(), ["GRIEVANCE_RESOLVED EMAIL", "GRIEVANCE_RESOLVED WHATSAPP"]);

  await f.act(f.owner, report, "CONFIRM");
  assert.deepEqual(await citizen(), ["GRIEVANCE_CONFIRMED EMAIL"]);
  assert.deepEqual(await staff(), [], "routine progress never alerts an officer");

  await f.act(f.owner, report, "APPEAL", { note: "Water is still leaking" });
  const escalated = await f.drain("citizen_messages", report);
  assert.deepEqual(f.tags(escalated), ["GRIEVANCE_ESCALATED EMAIL", "GRIEVANCE_ESCALATED WHATSAPP"]);
  const alerts = await f.drain("staff_messages", report);
  assert.deepEqual(f.tags(alerts), ["ESCALATED EMAIL", "ESCALATED WHATSAPP"]);
  for (const { body } of [...escalated, ...alerts]) {
    assert.match(body, new RegExp(report));
    assert.doesNotMatch(body, /leaking|water main|Sample|Resident/i);
  }
});

test("deadline warnings reach the officer only", async (t) => {
  const f = await fixture();
  t.after(() => f.db.close());
  const officer = await f.login("Mira");
  const report = await f.file();
  await f.act(officer, report, "ASSIGN", { department: "D002" });
  await f.drain("citizen_messages", report);

  await f.query("begin");
  await f.query("select set_config('nivaran.resolution',$1,true)", [report]);
  await f.query("update grievances set due_at=now()+interval '2 hours' where grievance_id=$1", [report]);
  await f.query("commit");
  await f.query("select monitor_deadlines()");

  assert.deepEqual(f.tags(await f.drain("citizen_messages", report)), []);
  assert.deepEqual(f.tags(await f.drain("staff_messages", report)), ["DEADLINE_WARNING EMAIL"]);
});

test("a protected case tells the citizen nothing and the officer only the number", async (t) => {
  const f = await fixture();
  t.after(() => f.db.close());
  const officer = await f.login("Mira");
  const report = await f.file({ protect: true });
  await f.act(officer, report, "ASSIGN", { department: "D002" });
  await f.query("begin");
  await f.query("select set_config('nivaran.resolution',$1,true)", [report]);
  await f.query(
    "update grievances set due_at=(select active_since from escalation_settings) where grievance_id=$1",
    [report],
  );
  await f.query("commit");
  await f.query("select escalate_sweep()");

  const claimed = (await f.query<{ result: unknown[] }>("select claim_citizen_messages(50) result"))[0]!.result;
  assert.deepEqual(claimed, []);
  const alerts = await f.drain("staff_messages", report);
  assert.deepEqual(f.tags(alerts), ["ESCALATED EMAIL", "ESCALATED WHATSAPP"]);
  for (const { body } of alerts) {
    assert.equal(body, `Grievance ${report} needs your attention. Open the officer desk.`);
  }

  const [extras] = await f.query<{ result: { messages: unknown[] } }>("select receipt_extras($1,$2) result", [report, f.owner]);
  assert.deepEqual(extras!.result.messages, []);
});

test("officer alerts are handed out once and never appear on a receipt", async (t) => {
  const f = await fixture();
  t.after(() => f.db.close());
  const report = await f.file();
  await f.query("insert into staff_messages(report,channel,kind,body,source) values($1,'EMAIL','ESCALATED','Officer only','t:1')", [report]);
  const claim = async () =>
    (await f.query<{ result: { id: number; channel: string; body: string }[] }>("select claim_staff_messages(50) result"))[0]!.result;

  const [alert, ...rest] = await claim();
  assert.equal(alert!.body, "Officer only");
  assert.deepEqual(rest, []);
  assert.deepEqual(await claim(), []);
  await f.query("select finish_staff_message($1,'SENT',null)", [alert!.id]);
  assert.deepEqual(await f.query("select status from staff_messages"), [{ status: "SENT" }]);

  const [extras] = await f.query<{ result: unknown }>("select receipt_extras($1,$2) result", [report, f.owner]);
  assert.doesNotMatch(JSON.stringify(extras), /Officer only/);
});

test("the demo clock expires one named citizen report and refuses the rest", async (t) => {
  const f = await fixture();
  t.after(() => f.db.close());
  const officer = await f.login("Mira");
  const report = await f.file();
  await f.act(officer, report, "ASSIGN", { department: "D002" });
  const expire = async (id: string) => f.query("select demo_expire_deadline($1)", [id]);
  const level = async () =>
    (await f.query<{ level: number }>("select coalesce(max(level),0)::int level from case_escalations where report=$1", [report]))[0]!.level;
  await f.query("update resolution_members set level='supervisor' where person='Inspector'");

  await f.drain("citizen_messages", report);
  await expire(report);
  await f.query("select escalate_sweep()");
  assert.equal(await level(), 1);
  assert.deepEqual(f.tags(await f.drain("citizen_messages", report)), [
    "GRIEVANCE_ESCALATED EMAIL",
    "GRIEVANCE_ESCALATED WHATSAPP",
  ]);
  assert.deepEqual(f.tags(await f.drain("staff_messages", report)), ["ESCALATED EMAIL", "ESCALATED WHATSAPP"]);
  await f.query("select escalate_sweep()");
  assert.equal(await level(), 1, "one expiry moves one level");

  await expire(report);
  await f.query("select escalate_sweep()");
  assert.ok((await level()) > 1);

  const protectedReport = await f.file({ protect: true });
  await assert.rejects(expire(protectedReport), { code: "23514" });
  await assert.rejects(expire("GRV-99999"), { code: "23514" });
  const seeded = await f.file();
  await f.query("begin");
  await f.query("select set_config('nivaran.resolution',$1,true)", [seeded]);
  await f.query("update grievances set receipt_hash=null where grievance_id=$1", [seeded]);
  await f.query("commit");
  await assert.rejects(expire(seeded), { code: "23514" });
});
