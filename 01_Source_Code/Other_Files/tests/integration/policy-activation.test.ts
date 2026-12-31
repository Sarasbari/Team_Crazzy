/**
 * Policy activation against real Postgres (PGlite) with the shipped migrations.
 * Needs the organizer packs in Database/data/.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { digest } from "@/lib/auth/receipt";
import { activatePolicy, type PolicyGateway } from "@/lib/policy-pack/activate";
import { readPolicyFiles } from "@/lib/policy-pack/files";
import { resolutionFixture } from "./resolution-fixture";

const MIGRATION = "Database/supabase/migrations/202612290001_policy_activation.sql";
const data = path.join(process.cwd(), "Database", "data");
const ALL_OPEN = "Database/supabase/migrations/202612310012_policy_all_open.sql";

test("activation is atomic, idempotent and re-evaluates every open case", { skip: !existsSync(path.join(data, "V4")) }, async (t) => {
  const { db, members, codes, rpc } = await resolutionFixture();
  t.after(async () => db.close());
  await db.exec(readFileSync(MIGRATION, "utf8")); // Replaying the migrations in order must be safe.
  await db.exec(readFileSync(ALL_OPEN, "utf8"));

  const gateway: PolicyGateway = {
    async rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
      const names = Object.keys(args);
      const call = names.map((name, i) => `${name} => $${i + 1}`).join(",");
      const values = names.map((n) => (typeof args[n] === "object" ? JSON.stringify(args[n]) : args[n]));
      const { rows } = await db.query<{ result: T }>(`select ${fn}(${call}) result`, values);
      return rows[0]!.result;
    },
  };
  const activate = (version: number, extra: { categories?: string; reset?: boolean } = {}) =>
    activatePolicy(gateway, {
      version,
      actor: "test-admin",
      reset: extra.reset,
      files: {
        ...readPolicyFiles(data, version),
        ...(extra.categories === undefined ? {} : { categories: extra.categories }),
      },
    });
  const rows = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
  const count = async (table: string) => (await rows<{ n: number }>(`select count(*)::int n from ${table}`))[0]!.n;

  async function intake() {
    const owner = digest(randomUUID());
    const [created] = await rows<{ report: string }>("select create_intake($1,$2,$3)->>'grievance_id' report", [
      randomUUID(),
      digest(randomUUID()),
      JSON.stringify({
        complaint_text: "Pothole on the main road",
        language: "en-IN",
        receipt_hash: owner,
        normalized_taluka: "Nanded",
        normalized_locality: "Vazirabad",
        sensitive: false,
      }),
    ]);
    const report = created!.report;
    await db.query(
      `update grievances set category_id='C001', department_id='D001', sla_days=5,
         due_at=created_at + interval '5 days', workflow_stage='AUTO_ASSIGNED',
         sensitive=false, identity_hiding=false where grievance_id=$1`,
      [report],
    );
    return { report, owner };
  }
  const caseRow = async (report: string) =>
    (
      await rows<{ department_id: string; sla_days: number; age: number; stage: string; missing_fields: string[] }>(
        `select department_id, sla_days, (due_at at time zone 'Asia/Kolkata')::date - submission_date age,
           workflow_stage stage, missing_fields from grievances where grievance_id=$1`,
        [report],
      )
    )[0]!;

  const baseline = await activate(1);
  assert.equal(baseline.outcome, "ACTIVATED", JSON.stringify(baseline));

  const demo = await intake();
  // Like a history row: not on any list, yet every update reaches it.
  const bystander = await intake();
  await db.query("delete from policy_cases where report=$1", [bystander.report]);
  await gateway.rpc("policy_mark_demo_case", { p_report: demo.report, p_answers: {}, p_submitted_on: "2026-12-01" });
  await rpc(demo.owner, "enroll", { report: demo.report });

  // Put a real work order on the demo case under V1.
  const member = (person: string) => members.find((m) => m.person === person)!;
  const session = digest(randomUUID());
  await rpc(digest(codes[member("Lead D001").id]!), "login", { member: member("Lead D001").id, session });
  const revision = async () =>
    (await rows<{ revision: number }>("select revision from resolution_cases where report=$1", [demo.report]))[0]!
      .revision;
  const act = async (action: string, extra = {}) =>
    rpc(session, "command", { report: demo.report, key: randomUUID(), revision: await revision(), action, ...extra });
  await act("ACCEPT");
  await act("ALLOCATE", { worker: member("Crew D001").id });
  const order = async () =>
    rows<{ id: string; department: string; worker: string | null }>(
      "select id, department, worker from resolution_orders",
    );
  const [before] = await order();
  assert.equal(before!.department, "D001");

  const v2 = await activate(2);
  assert.equal(v2.outcome, "ACTIVATED", JSON.stringify(v2));
  assert.equal(v2.casesChanged, 2);
  assert.deepEqual(await caseRow(demo.report), {
    department_id: "D021",
    sla_days: 4,
    age: 4,
    stage: "AUTO_ASSIGNED",
    missing_fields: ["landmark"],
  });
  assert.deepEqual(await order(), [{ id: before!.id, department: "D021", worker: null }], "same work order, new owner");
  assert.equal((await caseRow(bystander.report)).department_id, "D021");
  const notices = () =>
    rows<{ mock_webhook_id: string }>("select mock_webhook_id from notification_outbox where event_type='POLICY_UPDATED'");
  const moved = { mock_webhook_id: "MOCK-WEBHOOK-D021" };
  assert.deepEqual(await notices(), [moved, moved]);

  const decisions = await count("policy_decisions");
  assert.equal((await activate(2)).outcome, "UNCHANGED");
  assert.equal(await count("policy_decisions"), decisions);
  assert.equal(await count("resolution_orders"), 1);
  assert.equal((await notices()).length, 2);

  const state = () => rows("select version, hash from policy_state");
  const master = () => rows("select * from category_master order by category_id");
  const [stateBefore, masterBefore, caseBefore] = [await state(), await master(), await caseRow(demo.report)];
  const bad = await activate(3, { categories: readFileSync("Database/data/invalid_V3/unknown_department.csv", "utf8") });
  assert.equal(bad.outcome, "REJECTED");
  assert.equal(bad.errors[0]!.row, 9);
  assert.deepEqual(await state(), stateBefore);
  assert.deepEqual(await master(), masterBefore);
  assert.deepEqual(await caseRow(demo.report), caseBefore);
  assert.equal((await notices()).length, 2);

  assert.equal((await activate(3)).outcome, "ACTIVATED");
  assert.equal((await caseRow(demo.report)).age, 2);
  assert.equal((await activate(4)).outcome, "ACTIVATED");
  assert.equal((await caseRow(demo.report)).age, 3);
  assert.deepEqual((await caseRow(demo.report)).missing_fields, ["landmark", "access_blocked", "days_seen"]);

  const stale = await activate(2);
  assert.equal(stale.outcome, "REJECTED");
  assert.match(stale.errors[0]!.cause, /older/);

  const reset = await activate(1, { reset: true });
  assert.equal(reset.outcome, "RESET", JSON.stringify(reset));
  assert.equal((await caseRow(demo.report)).department_id, "D001");
  assert.equal((await caseRow(demo.report)).age, 5);
  assert.equal(await count("category_master"), 30);

  const log = await rows<{ outcome: string }>("select outcome from policy_log order by id");
  assert.deepEqual(
    log.map((l) => l.outcome),
    ["ACTIVATED", "ACTIVATED", "UNCHANGED", "REJECTED", "ACTIVATED", "ACTIVATED", "REJECTED", "RESET"],
  );

  // A change made after the decisions were computed aborts the whole activation.
  const racing: PolicyGateway = {
    async rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
      const result = await gateway.rpc<T>(fn, args);
      if (fn === "policy_open_cases")
        await db.query("update policy_cases set answers = answers || jsonb_build_object('n', gen_random_uuid())");
      return result;
    },
  };
  await assert.rejects(
    activatePolicy(racing, { version: 2, actor: "test-admin", files: readPolicyFiles(data, 2) }),
    { code: "40001" },
  );
  assert.equal(await count("category_master"), 30);

  // Field work awaiting review keeps its department; the deadline still follows the new rules.
  await db.query("update resolution_cases set stage='VERIFY' where report=$1", [demo.report]);
  const later = await activate(2);
  assert.deepEqual(later.held, [{ report: demo.report, reason: "WORK_AWAITING_REVIEW" }]);
  assert.equal((await caseRow(demo.report)).department_id, "D001");
  assert.equal((await caseRow(demo.report)).age, 4);

  const [grant] = await rows<{ anon: boolean }>(
    "select has_function_privilege('anon','policy_activate(jsonb)','execute') anon",
  );
  assert.equal(grant!.anon, false);
});
