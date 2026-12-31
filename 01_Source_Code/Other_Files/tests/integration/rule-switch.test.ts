/**
 * Applying a version moves every open report, leaves finished ones alone, and
 * can be rewound exactly. Real Postgres (PGlite) with the shipped migrations.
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

const data = path.join(process.cwd(), "Database", "data");
const MIGRATION = "Database/supabase/migrations/202612310012_policy_all_open.sql";

test("every open report follows the new rules and a rewind restores it exactly", { skip: !existsSync(path.join(data, "V4")) }, async (t) => {
  const { db, members, codes, rpc } = await resolutionFixture();
  t.after(async () => db.close());
  await db.exec(readFileSync(MIGRATION, "utf8")); // Replaying must be safe.

  const gateway: PolicyGateway = {
    async rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
      const names = Object.keys(args);
      const call = names.map((name, i) => `${name} => $${i + 1}`).join(",");
      const values = names.map((n) => (typeof args[n] === "object" ? JSON.stringify(args[n]) : args[n]));
      const { rows } = await db.query<{ result: T }>(`select ${fn}(${call}) result`, values);
      return rows[0]!.result;
    },
  };
  const apply = (version: number) =>
    activatePolicy(gateway, { version, actor: "test-admin", files: readPolicyFiles(data, version) });
  const rows = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;

  /** A history row: filed long ago, never put on any re-check list. */
  async function history(report: string, status = "Submitted") {
    await db.query(
      `insert into grievances(grievance_id,submission_date,complaint_text,language,category_id,normalized_taluka,
         status,data_origin,workflow_stage,sla_days,due_at,department_id,resolution_date)
       values($1,date '2026-12-01','History row','en-IN','C001','Nanded',$2::text,'SYNTHETIC_DEMO','REVIEW_PENDING',
         5,timestamptz '2026-12-06 10:00+05:30','D001',case when $2::text in ('Resolved','Closed') then date '2026-12-03' end)`,
      [report, status],
    );
    return report;
  }
  const open = await history("GRV-00001");
  const finished = await history("GRV-00002", "Closed");

  // A second open report with real field work on it.
  const owner = digest(randomUUID());
  const [created] = await rows<{ report: string }>("select create_intake($1,$2,$3)->>'grievance_id' report", [
    randomUUID(),
    digest(randomUUID()),
    JSON.stringify({ complaint_text: "Pothole", language: "en-IN", receipt_hash: owner, normalized_taluka: "Nanded", sensitive: false }),
  ]);
  const working = created!.report;
  await db.query(
    `update grievances set category_id='C001', department_id='D001', sla_days=5,
       due_at=created_at + interval '5 days', workflow_stage='AUTO_ASSIGNED', sensitive=false, identity_hiding=false
     where grievance_id=$1`,
    [working],
  );
  await rpc(owner, "enroll", { report: working });
  const member = (person: string) => members.find((m) => m.person === person)!;
  const session = digest(randomUUID());
  await rpc(digest(codes[member("Lead D001").id]!), "login", { member: member("Lead D001").id, session });
  const act = async (action: string, extra = {}) => {
    const [c] = await rows<{ revision: number }>("select revision from resolution_cases where report=$1", [working]);
    return rpc(session, "command", { report: working, key: randomUUID(), revision: c!.revision, action, ...extra });
  };
  await act("ACCEPT");
  await act("ALLOCATE", { worker: member("Crew D001").id });

  /** Everything an update may touch, without the revision counters. */
  const picture = async () => ({
    cases: await rows(
      `select grievance_id,department_id,sla_days,due_at,missing_fields,sensitive,identity_hiding,workflow_stage,status
         from grievances order by grievance_id`,
    ),
    desk: await rows("select report,department,stage,assigned_at,accepted_at,acknowledged_by from resolution_cases order by report"),
    jobs: await rows("select id,department,worker,stage from resolution_orders order by id"),
    categories: await rows("select * from category_master order by category_id"),
    state: await rows("select version,hash from policy_state"),
  });
  const row = async (report: string) =>
    (await rows<{ department_id: string; sla_days: number }>("select department_id,sla_days from grievances where grievance_id=$1", [report]))[0]!;

  const before = await picture();
  const result = await apply(2);
  assert.equal(result.outcome, "ACTIVATED", JSON.stringify(result));
  assert.equal(result.casesChanged, 2);
  assert.deepEqual(await row(open), { department_id: "D021", sla_days: 4 });
  assert.deepEqual(await row(working), { department_id: "D021", sla_days: 4 });
  assert.deepEqual(await row(finished), { department_id: "D001", sla_days: 5 });

  interface State {
    open: { report: string; departmentId: string; dueOn: string }[];
    finished: string[];
    outside: number;
    rewindTo: number | null;
    lastUpdate: { report: string }[];
  }
  const caseState = await gateway.rpc<State>("policy_case_state", {});
  assert.deepEqual(caseState.open.map((c) => c.report).sort(), [open, working].sort());
  assert.equal(caseState.open.find((c) => c.report === open)!.dueOn, "2026-12-05");
  assert.deepEqual(caseState.finished, [finished]);
  assert.equal(caseState.outside, 0);
  assert.equal(caseState.rewindTo, 1);
  assert.deepEqual(caseState.lastUpdate.map((d) => d.report).sort(), [open, working].sort());

  // A different session time zone must not make every case look touched.
  await db.exec("set timezone='Asia/Kolkata'");
  const rewound = await gateway.rpc<{ version: number; restored: number; kept: string[] }>("policy_rewind", { p_actor: "test-admin" });
  assert.deepEqual(rewound, { version: 1, restored: 2, kept: [] });
  await db.exec("set timezone='UTC'");
  assert.deepEqual(await picture(), before);
  const after = await gateway.rpc<State>("policy_case_state", {});
  assert.deepEqual([after.rewindTo, after.lastUpdate], [null, []]);
  await assert.rejects(gateway.rpc("policy_rewind", { p_actor: "test-admin" }), { code: "P0002" });

  // Work done after an update is real: the rewind leaves that report as it is.
  assert.equal((await apply(2)).outcome, "ACTIVATED");
  await db.query("update resolution_cases set revision=revision+1, stage='STARTED' where report=$1", [working]);
  const partial = await gateway.rpc<{ restored: number; kept: string[] }>("policy_rewind", { p_actor: "test-admin" });
  assert.deepEqual(partial.kept, [working]);
  assert.equal(partial.restored, 1);
  assert.equal((await row(open)).department_id, "D001");
  assert.equal((await row(working)).department_id, "D021");

  const [grant] = await rows<{ rewind: boolean; core: boolean; state: boolean }>(
    `select has_function_privilege('anon','policy_rewind(text)','execute') rewind,
       has_function_privilege('anon','policy_activate_core(jsonb)','execute') core,
       has_function_privilege('anon','policy_case_state()','execute') state`,
  );
  assert.deepEqual(grant, { rewind: false, core: false, state: false });
});
