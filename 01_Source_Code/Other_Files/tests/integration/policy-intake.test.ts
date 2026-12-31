/**
 * The active version applies on every intake path. Needs the organizer packs in Database/data/.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { digest } from "@/lib/auth/receipt";
import { activatePolicy, type PolicyGateway } from "@/lib/policy-pack/activate";
import { readPolicyFiles } from "@/lib/policy-pack/files";
import { outstandingQuestions, type ActivePolicy } from "@/lib/policy-pack/questions";
import { resolutionFixture } from "./resolution-fixture";

const data = path.join(process.cwd(), "Database", "data");

test("new reports follow local rules, review flags and questions", { skip: !existsSync(path.join(data, "V4")) }, async (t) => {
  const { db, members, codes, rpc } = await resolutionFixture();
  t.after(async () => db.close());
  for (const file of ["202612290001_policy_activation.sql", "202612290002_policy_intake.sql", "202612310012_policy_all_open.sql"])
    await db.exec(readFileSync(`Database/supabase/migrations/${file}`, "utf8"));

  const gateway: PolicyGateway = {
    async rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
      const names = Object.keys(args);
      const { rows } = await db.query<{ result: T }>(
        `select ${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(",")}) result`,
        names.map((n) => (typeof args[n] === "object" ? JSON.stringify(args[n]) : args[n])),
      );
      return rows[0]!.result;
    },
  };
  const rows = async <T>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;

  async function intake(category: string, taluka: string, stage = "REVIEW_PENDING", department: string | null = null) {
    const owner = digest(randomUUID());
    const [created] = await rows<{ report: string }>("select create_intake($1,$2,$3)->>'grievance_id' report", [
      randomUUID(),
      digest(randomUUID()),
      JSON.stringify({
        complaint_text: "Pothole on the main road",
        language: "en-IN",
        receipt_hash: owner,
        normalized_taluka: taluka,
        normalized_locality: "Vazirabad",
        sensitive: false,
      }),
    ]);
    await db.query(
      `update grievances set category_id=$2, workflow_stage=$3, department_id=$4, sla_days=5,
         sensitive=false, identity_hiding=false where grievance_id=$1`,
      [created!.report, category, stage, department],
    );
    return { report: created!.report, owner };
  }
  const read = async (report: string) =>
    (
      await rows<{ department_id: string | null; sla_days: number; stage: string; missing_fields: string[] }>(
        "select department_id, sla_days, workflow_stage stage, missing_fields from grievances where grievance_id=$1",
        [report],
      )
    )[0]!;

  // Before any activation nothing changes.
  const early = await intake("C001", "Degloor");
  assert.equal((await read(early.report)).sla_days, 5);

  const activated = await activatePolicy(gateway, { version: 4, actor: "test", files: readPolicyFiles(data, 4) });
  assert.equal(activated.outcome, "ACTIVATED", JSON.stringify(activated));

  const local = await intake("C001", "Degloor");
  assert.deepEqual(await read(local.report), {
    department_id: null,
    sla_days: 2,
    stage: "REVIEW_PENDING",
    missing_fields: ["landmark", "access_blocked", "days_seen"],
  });
  assert.equal((await read((await intake("C001", "Degloor", "AUTO_ASSIGNED", "D021")).report)).department_id, "D001");

  // An officer's assignment defaults to the local department, not the master one.
  await rpc(local.owner, "enroll", { report: local.report });
  const officer = members.find((m) => m.person === "Mira")!;
  const session = digest(randomUUID());
  await rpc(digest(codes[officer.id]!), "login", { member: officer.id, session });
  await rpc(session, "command", { report: local.report, key: randomUUID(), revision: 0, action: "ASSIGN" });
  assert.equal((await read(local.report)).department_id, "D001");

  // A category that disables auto-resolution is never left auto-assigned.
  const [manual] = await rows<{ category_id: string }>(
    "select category_id from category_master where not auto_resolution_allowed and not sensitive and not identity_hiding order by 1 limit 1",
  );
  const held = await intake(manual!.category_id, "Nanded", "AUTO_ASSIGNED", "D001");
  assert.equal((await read(held.report)).stage, "REVIEW_PENDING");

  // Valid answers are saved and not asked again.
  await gateway.rpc("policy_save_answers", {
    p_report: local.report,
    p_answers: { landmark: "Bus stand" },
    p_missing: ["access_blocked", "days_seen"],
  });
  assert.deepEqual((await read(local.report)).missing_fields, ["access_blocked", "days_seen"]);
  // Every open report is decided again, history rows included.
  const listed = async () =>
    (await gateway.rpc<{ report: string }[]>("policy_open_cases", {})).map((c) => c.report);
  assert.ok((await listed()).includes(local.report));
  assert.ok((await listed()).includes(held.report));
  await db.query(
    `insert into grievances(grievance_id,submission_date,complaint_text,language,category_id,normalized_taluka,
       status,data_origin,workflow_stage,receipt_hash,sla_days,due_at)
     values('GRV-00001',date '2026-12-01','History row','en-IN','C001','Nanded','Submitted','SYNTHETIC_DEMO',
       'REVIEW_PENDING',$1,5,now())`,
    [digest(randomUUID())],
  );
  assert.ok((await listed()).includes("GRV-00001"));
  const [active] = await rows<{ snapshot: ActivePolicy }>("select snapshot from policy_versions where version=4");
  assert.deepEqual(
    outstandingQuestions(active!.snapshot, "C001", { landmark: "Bus stand", days_seen: 999 }).map((q) => q.id),
    ["access_blocked", "days_seen"],
  );

  assert.equal((await rows<{ mode: string }>("select policy_evidence_mode('C001') mode"))[0]!.mode, "before_after");
  const patched = await rows("select proname from pg_proc where strpos(prosrc,'policy_evidence_mode(g.category_id)')>0");
  assert.equal(patched.length, 1, "the photo rule reads evidence_mode");
});
