import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { parse } from "csv-parse/sync";
import { insertCategory, type CategoryFixture } from "./pg-harness";
import { digest } from "@/lib/auth/receipt";
import { resolutionFixture } from "./resolution-fixture";

const HASH = "a".repeat(64);

async function fixture() {
  const f = await resolutionFixture();
  const master: CategoryFixture[] = parse(readFileSync("Database/data/grievance_category_master.csv"), {
    columns: true, bom: true, skip_empty_lines: true,
    cast: (value, context) => (value === "True" ? true : value === "False" ? false : context.column === "sla_days" ? Number(value) : value),
  });
  await f.db.exec("delete from category_master where category_id in ('C014','C017')");
  for (const row of master.filter((c) => ["C014", "C017"].includes(c.category_id))) await insertCategory(f.db, row);
  const query = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) =>
    (await f.db.query<T>(sql, params)).rows;
  async function file(category: string) {
    const claim = randomUUID();
    const [created] = await query<{ result: { grievance_id: string } }>(
      "select create_intake($1,$1,$2) result",
      [randomUUID(), JSON.stringify({ complaint_text: "How do I correct a land record?", receipt_hash: HASH, language: "en-IN", sensitive: false })],
    );
    const id = created!.result.grievance_id;
    await query("update grievances set workflow_stage='ANALYZING',analysis_claim=$2 where grievance_id=$1", [id, claim]);
    const [cat] = await query<{ responsible_department_id: string; sensitive: boolean }>(
      "select * from category_master where category_id=$1", [category]) as [{ responsible_department_id: string; sensitive: boolean }];
    await query("select finish_analysis($1,$2,$3,$4)", [id, claim, JSON.stringify({
      category_id: category, sensitive: cat.sensitive, identity_hiding: cat.sensitive, priority: "MEDIUM",
      sla_days: 15, workflow_stage: cat.sensitive ? "REVIEW_PENDING" : "AUTO_ASSIGNED",
      decision_evidence: { model: "test-model", confidence: 0.95, reasoning: "Test reasoning." },
    }), cat.responsible_department_id]);
    return id;
  }
  const resolve = async (id: string) => (await query<{ result: { resolved: boolean } }>(
    "select auto_resolve_case($1,'Submit a written request.',$2) result",
    [id, JSON.stringify({ model: "test-model", confidence: 0.95, reasoning: "Routine." })]))[0]!.result;
  const state = async (id: string) => (await query<{ status: string; resolution_actor: string; ai_auto_closed: boolean }>(
    "select status,resolution_actor,ai_auto_closed from grievances where grievance_id=$1", [id]))[0]!;
  const respond = async (id: string, action: string, note?: string) => {
    const track = await f.rpc(HASH, "track", { report: id });
    return f.rpc(HASH, "respond", { report: id, action, note, key: randomUUID(), revision: track.revision });
  };
  return { ...f, query, file, resolve, state, respond };
}

test("an answered case waits for the citizen and keeps the AI as its actor", async (t) => {
  const f = await fixture();
  t.after(() => f.db.close());
  const id = await f.file("C014");
  assert.equal((await f.resolve(id)).resolved, true);
  assert.deepEqual(await f.state(id), { status: "Resolved", resolution_actor: "AI_SYSTEM", ai_auto_closed: false });
  assert.equal((await f.resolve(id)).resolved, false, "a repeat does nothing");
  await f.respond(id, "READ");
  await f.respond(id, "CONFIRM");
  assert.deepEqual(await f.state(id), { status: "Closed", resolution_actor: "AI_SYSTEM", ai_auto_closed: false });

  const logs = await f.query<{ result: Record<string, unknown> }>(
    "select result from action_logs where grievance_id=$1 and actor='AI_SYSTEM'", [id]);
  assert.ok(logs.length >= 2);
  for (const { result } of logs)
    for (const key of ["actor", "model", "confidence", "timestamp", "reasoning"]) assert.ok(result[key] != null, key);

  const [extras] = await f.query<{ result: { automated: boolean; messages: { channel: string; kind: string }[] } }>(
    "select receipt_extras($1,$2) result", [id, HASH]);
  const { result } = extras!;
  assert.equal(result.automated, true);
  assert.deepEqual(
    result.messages.filter((m) => m.kind === "ANSWERED").map((m) => m.channel).sort(),
    ["EMAIL", "WHATSAPP"],
    "an automatic answer asks the citizen to act",
  );
});

test("a dispute reopens the same case and escalates it", async (t) => {
  const f = await fixture();
  t.after(() => f.db.close());
  const id = await f.file("C014");
  await f.resolve(id);
  await f.respond(id, "DISPUTE", "This does not answer my question.");
  assert.deepEqual(await f.state(id), { status: "In Progress", resolution_actor: "NOT_RESOLVED", ai_auto_closed: false });
  assert.equal((await f.query("select 1 from case_escalations where report=$1", [id])).length, 1);

  async function signIn(person: string) {
    const member = f.members.find((m) => m.person === person)!;
    const token = randomUUID().replaceAll("-", "").repeat(2);
    await f.rpc(digest(f.codes[member.id]!), "login", { member: member.id, session: token });
    return token;
  }
  const officer = await signIn("Mira");
  const lead = await signIn("Lead D006");
  const act = async (who: string, action: string, note?: string) => {
    const [row] = await f.query<{ revision: number }>("select revision from resolution_cases where report=$1", [id]);
    return f.rpc(who, "command", { report: id, action, note, key: randomUUID(), revision: row!.revision });
  };
  assert.equal((await act(officer, "REWORK", "Needs a person.")).stage, "ASSIGNED");
  assert.equal((await act(lead, "ACCEPT")).stage, "ACKNOWLEDGED");
});

test("sensitive cases are never answered and still reach the human queue", async (t) => {
  const f = await fixture();
  t.after(() => f.db.close());
  const id = await f.file("C017");
  assert.equal((await f.resolve(id)).resolved, false);
  assert.equal((await f.state(id)).status, "Submitted");
  const events = await f.query<{ event_type: string }>(
    "select event_type from notification_outbox where grievance_id=$1", [id]);
  assert.deepEqual(events.map((e) => e.event_type), ["GRIEVANCE_QUEUED_FOR_REVIEW"]);
});

test("contacts are opt-in and protected reports are never messaged", async (t) => {
  const f = await fixture();
  t.after(() => f.db.close());
  const save = (id: string) => f.query("select save_contact($1,$2,'a@example.test','919876543210')", [id, HASH]);
  const claim = async () => (await f.query<{ result: { channel: string; id: number }[] }>(
    "select claim_citizen_messages(50) result"))[0]!.result;

  const open = await f.file("C014");
  await f.query("update grievances set identity_hiding=false where grievance_id=$1", [open]);
  assert.deepEqual(await claim(), [], "no contact means nothing is sent");
  await f.query(`insert into citizen_messages(report,channel,kind,body,source)
    select $1,'EMAIL','X','backlog','backlog:'||n from generate_series(1,60) n`, [open]);
  await claim();
  assert.equal((await f.query("select 1 from citizen_messages where status='PENDING'")).length, 0,
    "a backlog is cleared in one pass");
  await save(open);
  const claimed = await claim();
  assert.deepEqual(claimed.map((m) => m.channel), ["EMAIL"], "opting in is confirmed by email only");
  assert.deepEqual(await claim(), [], "a claimed message is not handed out twice");

  const secret = await f.file("C017");
  await assert.rejects(save(secret));
  assert.deepEqual(await claim(), []);
  const statuses = await f.query<{ status: string }>(
    "select distinct status from citizen_messages where report=$1", [secret]);
  assert.deepEqual(statuses, [{ status: "WITHHELD" }]);
});

test("new training cases get a pre-breach alert and old history does not", async (t) => {
  const f = await fixture();
  t.after(() => f.db.close());
  const id = await f.file("C014");
  await f.query("update grievances set data_origin='SYNTHETIC_DEMO',due_at=now()+interval '1 day' where grievance_id=$1", [id]);
  const sweep = async () => (await f.query<{ n: number }>("select monitor_deadlines() n"))[0]!.n;
  assert.equal(await sweep(), 1);
  assert.equal(await sweep(), 0);
  await f.query("update grievances set due_at=now()-interval '400 days' where grievance_id=$1", [id]);
  assert.equal(await sweep(), 0);
});
