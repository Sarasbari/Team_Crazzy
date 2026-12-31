import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { parse } from "csv-parse/sync";
import type { SupabaseClient } from "@supabase/supabase-js";
import { POST as submit } from "@/app/api/v1/grievances/route";
import { GET as track } from "@/app/api/v1/grievances/[id]/route";
import { ownsReceipt } from "@/lib/auth/receipt";
import { setSupabaseAdminForTest } from "@/lib/db/supabase";
import { evaluateDeterministicPolicy } from "@/lib/engines/policy";
import type { CleanupCall } from "@/lib/services/cleanup-jobs";
import scenarios from "../fixtures/cleanup/four-reports.json";
import {
  applyAllMigrations,
  createTestDb,
  insertDepartment,
  insertCategory,
  callAssignTx,
  type CategoryFixture,
  type DepartmentFixture,
} from "./pg-harness";

function csv<T>(name: string): T[] {
  return parse(readFileSync("Database/data/" + name + ".csv"), {
    columns: true,
    bom: true,
    skip_empty_lines: true,
    cast: (v: string, c: { column: string | number }) =>
      v === "True" ? true : v === "False" ? false : c.column === "sla_days" ? Number(v) : v,
  });
}
export const categories = csv<CategoryFixture>("grievance_category_master");
export function policy(categoryRow: CategoryFixture) {
  return evaluateDeterministicPolicy({
    categoryRow,
    preScreenSensitive: false,
    preScreenSignals: [],
    llmUrgencyCandidate: "MEDIUM",
    llmConfidence: 1,
  });
}

export async function rehearsal(classify?: (text: string) => Promise<CategoryFixture>) {
  const db = await createTestDb();
  const scope = randomUUID();
  const call: CleanupCall = async (op, data) => {
    const { rows } = await db.query<{ result: Record<string, unknown> }>(
      "select cleanup_api($1,$2,$3) result",
      [scope, op, JSON.stringify(data)],
    );
    return rows[0]!.result;
  };
  const ids: string[] = [];
  const tokens: string[] = [];
  const original = process.env.NIVARAN_ENABLE_TEST_DB_HOOK;
  process.env.NIVARAN_ENABLE_TEST_DB_HOOK = "true";
  try {
    await applyAllMigrations(db);
    for (const d of csv<DepartmentFixture>("department_directory")) await insertDepartment(db, d);
    for (const c of categories) await insertCategory(db, c);
    // Run the application's create handler with the real intake RPC on disposable PostgreSQL.
    await db.query("insert into citizen_profiles(owner_id,display_name,surname,taluka,locality,address,phone) values($1,'Test','Resident','Nanded','CIDCO','Test site','9000000000')",[scope]);
    setSupabaseAdminForTest({
      auth:{getUser:async()=>({data:{user:{id:scope,phone_confirmed_at:"2026-01-01",phone:"+919000000000"}}})},
      from: (table: string) => ({
        select: () => ({
          eq: (column: string, value: string) => ({
            maybeSingle: async () => {
              const sql =
                table === "grievances" && column === "grievance_id"
                  ? "select to_jsonb(g) record from grievances g where grievance_id=$1"
                  : table === "departments" && column === "department_id"
                    ? "select to_jsonb(d) record from departments d where department_id=$1"
                    : "";
              assert.ok(sql);
              const result = await db.query<{ record: unknown }>(sql, [value]);
              return { data: result.rows[0]?.record, error: null };
            },
          }),
        }),
      }),
      rpc: async (name: string, args: Record<string, unknown>) => {
        if(name==="citizen_account")return {data:(await db.query<{v:unknown}>("select citizen_account($1,$2) v",[args.p_actor,JSON.stringify(args.p_input)])).rows[0]!.v,error:null};
        assert.equal(name, "create_intake");
        const result = await db.query<{ result: unknown }>(
          "select create_intake($1,$2,$3) result",
          [args.p_key, args.p_hash, JSON.stringify(args.p_row)],
        );
        return { data: result.rows[0]!.result, error: null };
      },
    } as unknown as SupabaseClient);
    await db.query(
      "insert into cleanup_runs(scope,locality,taluka) values($1,'Vazirabad','Nanded')",
      [scope],
    );
    await db.query(
      "insert into cleanup_sites(scope,code,landmark) values($1,'S1','Rear plot'),($1,'S2','Front gate across the road')",
      [scope],
    );
    const start = Date.parse("2026-01-01T08:00:00+05:30");
    const category = categories.find((c) => c.category_id === "C007")!;
    for (const fixture of scenarios) {
      const response = await submit(
        new Request("http://localhost/api/v1/grievances", {
          method: "POST",
          headers: { "x-citizen-confirmed":"1", authorization:"Bearer fixture", "Idempotency-Key": randomUUID() },
          body: JSON.stringify({
            complaint_text: fixture.text,
            language: fixture.language,
            broad_location_taluka: "Nanded",
            broad_location_locality: "Vazirabad",
          }),
        }),
      );
      const receipt = await response.json();
      assert.equal(response.status, 201, JSON.stringify(receipt.error));
      const id = receipt.grievance_id;
      ids.push(id);
      tokens.push(receipt.receipt_token);
      const p = policy(classify ? await classify(fixture.text) : category);
      assert.equal(p.category_id, "C007", "Classifier mismatch, rehearsal stopped");
      await db.query(
        `update grievances set data_origin='SYNTHETIC_DEMO',category_id=$2,category=$3,subcategory=$4,
        priority=$5,sla_days=$6,identity_hiding=$7,workflow_stage='REVIEW_PENDING' where grievance_id=$1`,
        [id, p.category_id, p.category, p.subcategory, p.priority, p.sla_days, p.identity_hiding],
      );
      await callAssignTx(db, {
        grievanceId: id,
        departmentId: p.department_id!,
        idempotencyKey: randomUUID(),
      });
      for (const owner of [false, true]) {
        const request = new Request("http://localhost", {
          headers: owner ? { "x-receipt-token": receipt.receipt_token } : {},
        });
        const tracked = await track(request, {
          params: Promise.resolve({ id: owner ? id : String(Number(id.slice(4))) }),
        });
        assert.equal(tracked.status, 200);
        const body = await tracked.json();
        assert.equal(body.complaint_text === fixture.text, owner);
        assert.equal(body.grievance_id, id);
        assert.ok(!("job" in body));
      }
      await db.query(
        `insert into cleanup_assessments(scope,report,scene,observed,fingerprint)
        select $1,grievance_id,$2,$3,cleanup_fingerprint(g) from grievances g where grievance_id=$4`,
        [scope, fixture.scene, new Date(start + fixture.minutes * 60000).toISOString(), id],
      );
    }
    const verify = async () => {
      assert.equal(new Set(ids).size, 4);
      const result = await db.query<{ grievance_id: string; receipt_hash: string }>(
        "select grievance_id,receipt_hash from grievances where grievance_id=any($1::text[])",
        [ids],
      );
      assert.equal(result.rows.length, 4);
      for (const row of result.rows)
        tokens.forEach((token, i) => {
          assert.equal(
            ownsReceipt(
              new Request("http://localhost", { headers: { "x-receipt-token": token } }),
              row.receipt_hash,
            ),
            ids[i] === row.grievance_id,
          );
        });
    };
    await verify();
    return { db, scope, call, ids, verify };
  } catch (e) {
    await db.close();
    throw e;
  } finally {
    setSupabaseAdminForTest(null);
    if (original === undefined) delete process.env.NIVARAN_ENABLE_TEST_DB_HOOK;
    else process.env.NIVARAN_ENABLE_TEST_DB_HOOK = original;
  }
}
