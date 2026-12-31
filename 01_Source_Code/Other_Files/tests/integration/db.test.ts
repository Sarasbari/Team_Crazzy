/**
 * Real-Postgres integration tests for the NivaranOS SQL layer.
 *
 * These run against PGlite (WASM PostgreSQL) loaded with the actual
 * `Database/supabase/migrations`, so RPC bodies, constraints, triggers, and RLS policies
 * are exercised instead of being stubbed. Run with `npm run test:db`.
 */
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import type { PGlite } from "@electric-sql/pglite";
import {
  applyAllMigrations,
  callAssignTx,
  countRows,
  createSupabaseRoles,
  createTestDb,
  grantSupabasePrivileges,
  insertCategory,
  insertDepartment,
  insertGrievance,
  toVectorLiteral,
  vecAt,
} from "./pg-harness";

let db: PGlite;

before(async () => {
  db = await createTestDb();
  // Applying twice proves the migrations are re-runnable (deploy safety).
  await applyAllMigrations(db);
  await applyAllMigrations(db);
  await createSupabaseRoles(db);
  await grantSupabasePrivileges(db);
});

after(async () => {
  await db.close();
});

test("DB1: migrations create the schema, RPCs, and RLS policies idempotently", async () => {
  const tables = await db.query<{ tablename: string }>(
    `select tablename from pg_tables where schemaname = 'public'`
  );
  const tableNames = tables.rows.map((row) => row.tablename);
  for (const expected of [
    "departments",
    "category_master",
    "locality_aliases",
    "grievances",
    "incident_groups",
    "incident_members",
    "action_logs",
    "notification_outbox",
    "webhook_deliveries",
  ]) {
    assert.ok(tableNames.includes(expected), `missing table ${expected}`);
  }

  const functions = await db.query<{ proname: string }>(
    `select p.proname
       from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'`
  );
  const functionNames = functions.rows.map((row) => row.proname);
  for (const expected of [
    "match_similar_grievances",
    "find_recent_category_candidates",
    "compute_department_sla_stats",
    "assign_grievance_tx",
    "sync_grievance_sequence",
    "set_grievance_updated_at",
  ]) {
    assert.ok(functionNames.includes(expected), `missing function ${expected}`);
  }

  const policies = await db.query<{ policyname: string; tablename: string }>(
    `select policyname, tablename from pg_policies where schemaname = 'public'`
  );
  assert.deepEqual(policies.rows.map((row) => row.tablename).sort(), [
    "category_master",
    "departments",
    "locality_aliases",
  ]);
});

test("DB2: grievance_id_seq starts at 801 and explicit seed IDs do not advance it", async () => {
  const fresh = await createTestDb();
  try {
    await applyAllMigrations(fresh);

    const first = await fresh.query<{ grievance_id: string }>(
      `insert into grievances (complaint_text) values ('first') returning grievance_id`
    );
    const second = await fresh.query<{ grievance_id: string }>(
      `insert into grievances (complaint_text) values ('second') returning grievance_id`
    );
    assert.equal(first.rows[0]!.grievance_id, "GRV-00801");
    assert.equal(second.rows[0]!.grievance_id, "GRV-00802");
  } finally {
    await fresh.close();
  }

  const seeded = await createTestDb();
  try {
    await applyAllMigrations(seeded);
    await insertGrievance(seeded, {
      id: "GRV-00800",
      dataOrigin: "SYNTHETIC_DEMO",
    });

    const next = await seeded.query<{ grievance_id: string }>(
      `insert into grievances (complaint_text) values ('live') returning grievance_id`
    );
    assert.equal(next.rows[0]!.grievance_id, "GRV-00801");
  } finally {
    await seeded.close();
  }
});

test("DB3: sync_grievance_sequence clamps to 801 and repairs drifted sequences", async () => {
  const empty = await createTestDb();
  try {
    await applyAllMigrations(empty);
    const synced = await empty.query<{ sync_grievance_sequence: number }>(
      `select sync_grievance_sequence()`
    );
    assert.equal(synced.rows[0]!.sync_grievance_sequence, 801);

    const nextVal = await empty.query<{ nextval: number }>(
      `select nextval('grievance_id_seq') as nextval`
    );
    assert.equal(nextVal.rows[0]!.nextval, 801);
  } finally {
    await empty.close();
  }

  const drifted = await createTestDb();
  try {
    await applyAllMigrations(drifted);
    await insertGrievance(drifted, { id: "GRV-00999", dataOrigin: "SYNTHETIC_DEMO" });
    await drifted.query(`select setval('grievance_id_seq', 5, true)`);

    const synced = await drifted.query<{ sync_grievance_sequence: number }>(
      `select sync_grievance_sequence()`
    );
    assert.equal(synced.rows[0]!.sync_grievance_sequence, 1000);

    const inserted = await drifted.query<{ grievance_id: string }>(
      `insert into grievances (complaint_text) values ('after sync') returning grievance_id`
    );
    assert.equal(inserted.rows[0]!.grievance_id, "GRV-01000");
  } finally {
    await drifted.close();
  }
});

test("DB4: assign_grievance_tx writes grievance, audit log, and outbox atomically", async () => {
  await insertDepartment(db, { department_id: "D901" });
  await insertCategory(db, {
    category_id: "C901",
    responsible_department_id: "D901",
  });
  await insertGrievance(db, {
    id: "GRV-09001",
    categoryId: "C901",
    category: "Water Leakage",
    subcategory: "Pipeline",
    taluka: "Biloli",
    locality: "Kuntur",
    priority: "HIGH",
    slaDays: 3,
  });

  const row = await callAssignTx(db, {
    grievanceId: "GRV-09001",
    departmentId: "D901",
    idempotencyKey: "idem-db4",
  });

  assert.equal(row.grievance_id, "GRV-09001");
  assert.equal(row.department_id, "D901");
  assert.equal(row.workflow_stage, "HUMAN_ASSIGNED");
  assert.equal(row.status, "In Progress");
  assert.equal(row.mock_webhook_id, "MOCK-WEBHOOK-D901");
  assert.equal(row.outbox_status, "PENDING");
  assert.equal(row.deduplicated, false);

  const grievance = await db.query<{
    department_id: string;
    workflow_stage: string;
    status: string;
  }>(
    `select department_id, workflow_stage, status
       from grievances where grievance_id = $1`,
    ["GRV-09001"]
  );
  assert.deepEqual(grievance.rows[0], {
    department_id: "D901",
    workflow_stage: "HUMAN_ASSIGNED",
    status: "In Progress",
  });

  const audit = await db.query<{
    actor: string;
    action: string;
    idempotency_key: string;
    result: { workflow_stage: string; status: string };
  }>(
    `select actor, action, idempotency_key, result
       from action_logs where grievance_id = $1`,
    ["GRV-09001"]
  );
  assert.equal(audit.rows.length, 1);
  assert.equal(audit.rows[0]!.actor, "OFFICER_TEST");
  assert.equal(audit.rows[0]!.action, "GRIEVANCE_ASSIGNED");
  assert.equal(audit.rows[0]!.idempotency_key, "idem-db4");
  assert.equal(audit.rows[0]!.result.workflow_stage, "HUMAN_ASSIGNED");

  const outbox = await db.query<{
    event_type: string;
    status: string;
    mock_webhook_id: string;
    payload: { department_id: string; complaint_text: string };
  }>(
    `select event_type, status, mock_webhook_id, payload
       from notification_outbox where grievance_id = $1`,
    ["GRV-09001"]
  );
  assert.equal(outbox.rows.length, 1);
  assert.equal(outbox.rows[0]!.event_type, "GRIEVANCE_ASSIGNED");
  assert.equal(outbox.rows[0]!.status, "PENDING");
  assert.equal(outbox.rows[0]!.mock_webhook_id, "MOCK-WEBHOOK-D901");
  assert.equal(outbox.rows[0]!.payload.department_id, "D901");
  assert.match(outbox.rows[0]!.payload.complaint_text, /leaking pipeline/);
});

test("DB5: replaying the same idempotency key is a no-op; a new key mutates again", async () => {
  const before = {
    logs: await countRows(db, "action_logs", "where grievance_id = $1", ["GRV-09001"]),
    outbox: await countRows(db, "notification_outbox", "where grievance_id = $1", [
      "GRV-09001",
    ]),
  };

  const replay = await callAssignTx(db, {
    grievanceId: "GRV-09001",
    departmentId: "D901",
    idempotencyKey: "idem-db4",
  });
  assert.equal(replay.deduplicated, true);
  assert.equal(replay.audit_id !== "", true);

  assert.equal(
    await countRows(db, "action_logs", "where grievance_id = $1", ["GRV-09001"]),
    before.logs,
    "replay must not append an audit log"
  );
  assert.equal(
    await countRows(db, "notification_outbox", "where grievance_id = $1", ["GRV-09001"]),
    before.outbox,
    "replay must not append an outbox row"
  );

  const fresh = await callAssignTx(db, {
    grievanceId: "GRV-09001",
    departmentId: "D901",
    idempotencyKey: "idem-db5",
    note: "reassign",
  });
  assert.equal(fresh.deduplicated, false);
  assert.equal(
    await countRows(db, "action_logs", "where grievance_id = $1", ["GRV-09001"]),
    before.logs + 1
  );
  assert.equal(
    await countRows(db, "notification_outbox", "where grievance_id = $1", ["GRV-09001"]),
    before.outbox + 1
  );
});

test("DB6: assign_grievance_tx rolls back every write when the update fails", async () => {
  await insertGrievance(db, { id: "GRV-09002" });

  await assert.rejects(
    () =>
      callAssignTx(db, {
        grievanceId: "GRV-09002",
        departmentId: "D901",
        idempotencyKey: "idem-db6",
        newStatus: "BOGUS_STATUS",
      }),
    (err: unknown) => {
      const error = err as { code?: string; message?: string };
      assert.equal(error.code, "23514");
      assert.match(error.message ?? "", /check constraint/);
      return true;
    }
  );

  const grievance = await db.query<{
    department_id: string | null;
    workflow_stage: string;
    status: string;
  }>(
    `select department_id, workflow_stage, status
       from grievances where grievance_id = $1`,
    ["GRV-09002"]
  );
  assert.deepEqual(grievance.rows[0], {
    department_id: null,
    workflow_stage: "ANALYSIS_PENDING",
    status: "Submitted",
  });
  assert.equal(
    await countRows(db, "action_logs", "where grievance_id = $1", ["GRV-09002"]),
    0
  );
  assert.equal(
    await countRows(db, "notification_outbox", "where grievance_id = $1", ["GRV-09002"]),
    0
  );
});

test("DB7: assign_grievance_tx reports missing grievances and departments", async () => {
  await assert.rejects(
    () =>
      callAssignTx(db, {
        grievanceId: "GRV-09999",
        departmentId: "D901",
        idempotencyKey: "idem-db7a",
      }),
    (err: unknown) => {
      const error = err as { code?: string; message?: string };
      assert.equal(error.code, "P0002");
      assert.match(error.message ?? "", /Grievance GRV-09999 not found/);
      return true;
    }
  );

  await insertGrievance(db, { id: "GRV-09003" });
  await assert.rejects(
    () =>
      callAssignTx(db, {
        grievanceId: "GRV-09003",
        departmentId: "D999",
        idempotencyKey: "idem-db7b",
      }),
    (err: unknown) => {
      const error = err as { code?: string; message?: string };
      assert.equal(error.code, "P0002");
      assert.match(error.message ?? "", /Department D999 not found/);
      return true;
    }
  );

  const grievance = await db.query<{ department_id: string | null }>(
    `select department_id from grievances where grievance_id = $1`,
    ["GRV-09003"]
  );
  assert.equal(grievance.rows[0]!.department_id, null);
});

test("DB8: match_similar_grievances ranks by cosine, respects filters, and hides protected rows", async () => {
  await insertDepartment(db, { department_id: "D902" });
  await insertCategory(db, {
    category_id: "C902",
    responsible_department_id: "D902",
  });

  const base = {
    categoryId: "C902",
    category: "Water Leakage",
    embedding: vecAt(0),
  } as const;

  await insertGrievance(db, {
    ...base,
    id: "GRV-09010",
    text: "normal Biloli leak",
    taluka: "Biloli",
  });
  await insertGrievance(db, {
    ...base,
    id: "GRV-09011",
    text: "sensitive Biloli leak",
    taluka: "Biloli",
    sensitive: true,
  });
  await insertGrievance(db, {
    ...base,
    id: "GRV-09012",
    text: "identity protected complaint",
    taluka: "Biloli",
    identityHiding: true,
  });
  await insertGrievance(db, {
    ...base,
    id: "GRV-09013",
    text: "other taluka leak",
    taluka: "Nanded",
    embedding: vecAt(1),
  });
  await insertGrievance(db, {
    ...base,
    id: "GRV-09014",
    text: "probe row",
    taluka: "Biloli",
  });

  const query = toVectorLiteral(vecAt(0));

  const defaults = await db.query<{
    grievance_id: string;
    similarity: number;
    complaint_text: string;
  }>(
    `select grievance_id, similarity, complaint_text
       from match_similar_grievances($1::vector, 5, $2, null, false)`,
    [query, "GRV-09014"]
  );
  assert.deepEqual(
    defaults.rows.map((row) => row.grievance_id),
    ["GRV-09010", "GRV-09013"],
    "sensitive and identity-hiding rows must be withheld and the probe excluded"
  );
  assert.ok(Math.abs(defaults.rows[0]!.similarity - 1) < 1e-9);
  assert.ok(Math.abs(defaults.rows[1]!.similarity - 0) < 1e-9);

  const taluka = await db.query<{ grievance_id: string }>(
    `select grievance_id
       from match_similar_grievances($1::vector, 5, $2, $3, false)`,
    [query, "GRV-09014", "Biloli"]
  );
  assert.deepEqual(
    taluka.rows.map((row) => row.grievance_id),
    ["GRV-09010"]
  );

  const withSensitive = await db.query<{
    grievance_id: string;
    complaint_text: string;
  }>(
    `select grievance_id, complaint_text
       from match_similar_grievances($1::vector, 5, $2, null, true)`,
    [query, "GRV-09014"]
  );
  assert.deepEqual(withSensitive.rows.map((row) => row.grievance_id).sort(), [
    "GRV-09010",
    "GRV-09011",
    "GRV-09012",
    "GRV-09013",
  ]);
  const hidden = withSensitive.rows.find((row) => row.grievance_id === "GRV-09012");
  assert.equal(hidden!.complaint_text, "[IDENTITY PROTECTED — REDACTED]");
  const sensitive = withSensitive.rows.find((row) => row.grievance_id === "GRV-09011");
  assert.equal(sensitive!.complaint_text, "sensitive Biloli leak");

  const clamped = await db.query<{ grievance_id: string }>(
    `select grievance_id from match_similar_grievances($1::vector, 0, $2, null, false)`,
    [query, "GRV-09014"]
  );
  assert.equal(clamped.rows.length, 1, "match_count must be clamped to at least 1");
});

test("DB9: find_recent_category_candidates applies the window, category, and incident link", async () => {
  await insertDepartment(db, { department_id: "D903" });
  await insertCategory(db, {
    category_id: "C903",
    responsible_department_id: "D903",
  });

  const embedding = vecAt(0);
  await insertGrievance(db, {
    id: "GRV-09020",
    categoryId: "C903",
    submissionDate: "2026-12-06",
    embedding,
  });
  await insertGrievance(db, {
    id: "GRV-09021",
    categoryId: "C903",
    submissionDate: "2026-10-17",
    embedding,
  });
  await insertGrievance(db, {
    id: "GRV-09022",
    categoryId: "C903",
    submissionDate: "2026-09-07",
    embedding,
  });
  await insertGrievance(db, {
    id: "GRV-09023",
    categoryId: "C902",
    submissionDate: "2026-12-06",
    embedding,
  });

  await db.query(
    `insert into incident_groups (incident_id, category_id, normalized_locality, case_count)
     values ($1, $2, $3, $4)`,
    ["INC-09001", "C903", "Kuntur", 2]
  );
  await db.query(
    `insert into incident_members (incident_id, grievance_id, score_total, link_status)
     values ($1, $2, $3, $4)`,
    ["INC-09001", "GRV-09020", 0.91, "CONFIRMED"]
  );

  const candidates = await db.query<{
    grievance_id: string;
    submission_date: string;
    existing_incident_id: string | null;
  }>(
    `select grievance_id, submission_date::text as submission_date, existing_incident_id
       from find_recent_category_candidates($1::vector, $2, $3, $4::date, $5, $6)`,
    [toVectorLiteral(embedding), "C903", "GRV-09099", "2026-12-16", 90, 25]
  );

  assert.deepEqual(
    candidates.rows.map((row) => row.grievance_id).sort(),
    ["GRV-09020", "GRV-09021"],
    "only in-window rows of the requested category should return"
  );
  const linked = candidates.rows.find((row) => row.grievance_id === "GRV-09020");
  assert.equal(linked!.existing_incident_id, "INC-09001");
  const unlinked = candidates.rows.find((row) => row.grievance_id === "GRV-09021");
  assert.equal(unlinked!.existing_incident_id, null);

  const shortWindow = await db.query<{ grievance_id: string }>(
    `select grievance_id
       from find_recent_category_candidates($1::vector, $2, $3, $4::date, $5, $6)`,
    [toVectorLiteral(embedding), "C903", "GRV-09099", "2026-12-16", 30, 25]
  );
  assert.deepEqual(
    shortWindow.rows.map((row) => row.grievance_id),
    ["GRV-09020"]
  );

  const limited = await db.query<{ grievance_id: string }>(
    `select grievance_id
       from find_recent_category_candidates($1::vector, $2, $3, $4::date, $5, $6)`,
    [toVectorLiteral(embedding), "C903", "GRV-09099", "2026-12-16", 90, 1]
  );
  assert.equal(limited.rows.length, 1);
});

test("DB10: compute_department_sla_stats returns exact backlog, breach, and percentiles", async () => {
  await insertDepartment(db, { department_id: "D904" });

  const resolved: Array<[string, string]> = [
    ["2026-11-01", "2026-11-03"],
    ["2026-11-01", "2026-11-05"],
    ["2026-11-01", "2026-11-07"],
    ["2026-11-01", "2026-11-09"],
  ];
  let index = 0;
  for (const [submitted, resolvedOn] of resolved) {
    index += 1;
    await insertGrievance(db, {
      id: `GRV-0903${index}`,
      departmentId: "D904",
      status: "Resolved",
      submissionDate: submitted,
      resolutionDate: resolvedOn,
      slaDays: 3,
    });
  }
  await insertGrievance(db, { id: "GRV-09035", departmentId: "D904", status: "Submitted" });
  await insertGrievance(db, { id: "GRV-09036", departmentId: "D904", status: "Submitted" });
  await insertGrievance(db, { id: "GRV-09037", departmentId: "D904", status: "In Progress" });

  const stats = await db.query<{
    department_id: string;
    open_backlog: number;
    resolved_count: number;
    breach_count: number;
    p50_resolution_days: number;
    p75_resolution_days: number;
  }>(`select * from compute_department_sla_stats($1)`, ["D904"]);

  const row = stats.rows[0]!;
  assert.equal(row.department_id, "D904");
  assert.equal(row.open_backlog, 3);
  assert.equal(row.resolved_count, 4);
  assert.equal(row.breach_count, 3);
  assert.ok(Math.abs(row.p50_resolution_days - 5) < 1e-9, "p50 should be 5 days");
  assert.ok(Math.abs(row.p75_resolution_days - 6.5) < 1e-9, "p75 should be 6.5 days");
});

test("DB11: RLS exposes reference tables but withholds grievance data from anon", async () => {
  await insertDepartment(db, { department_id: "D905" });
  await insertCategory(db, {
    category_id: "C905",
    responsible_department_id: "D905",
  });
  await insertGrievance(db, {
    id: "GRV-09040",
    categoryId: "C905",
    departmentId: "D905",
  });
  await callAssignTx(db, {
    grievanceId: "GRV-09040",
    departmentId: "D905",
    idempotencyKey: "idem-db11",
  });

  assert.equal(await countRows(db, "grievances", "where grievance_id = $1", ["GRV-09040"]), 1);

  try {
    await db.exec("set role anon");

    const departments = await db.query<{ count: number }>(
      `select count(*)::int as count from departments`
    );
    assert.ok(departments.rows[0]!.count >= 1, "anon keeps public reference reads");

    for (const table of ["grievances", "action_logs", "notification_outbox"] as const) {
      const result = await db.query<{ count: number }>(
        `select count(*)::int as count from ${table}`
      );
      assert.equal(result.rows[0]!.count, 0, `anon must not read ${table}`);
    }

    await assert.rejects(
      () => db.query(`insert into grievances (complaint_text) values ('rls probe')`),
      (err: unknown) => {
        const error = err as { code?: string; message?: string };
        assert.equal(error.code, "42501");
        assert.match(error.message ?? "", /row-level security/);
        return true;
      }
    );
  } finally {
    await db.exec("reset role");
  }

  try {
    await db.exec("set role authenticated");
    const grievances = await db.query<{ count: number }>(
      `select count(*)::int as count from grievances`
    );
    assert.equal(grievances.rows[0]!.count, 0);
  } finally {
    await db.exec("reset role");
  }
});

test("DB12: schema constraints and the updated_at trigger hold", async () => {
  await assert.rejects(
    () => db.query(`insert into grievances (complaint_text, status) values ('x', 'Bogus')`),
    (err: unknown) => {
      const error = err as { code?: string };
      assert.equal(error.code, "23514");
      return true;
    }
  );

  await assert.rejects(
    () =>
      db.query(`insert into grievances (complaint_text, data_origin) values ('x', 'REAL')`),
    (err: unknown) => {
      const error = err as { code?: string };
      assert.equal(error.code, "23514");
      return true;
    }
  );

  await assert.rejects(
    () =>
      db.query(
        `insert into grievances (complaint_text, category_id) values ('x', 'UNCLASSIFIED')`
      ),
    (err: unknown) => {
      const error = err as { code?: string; message?: string };
      assert.equal(error.code, "23514");
      assert.match(error.message ?? "", /chk_category_not_unclassified_literal/);
      return true;
    }
  );

  // Two PGlite transactions can share a millisecond. Seed an earlier baseline.
  await db.query(`insert into grievances
    (grievance_id, complaint_text, data_origin, created_at, updated_at)
    values ('GRV-09050', 'Original complaint', 'LIVE', now() - interval '1 day', now() - interval '1 day')`);
  const created = await db.query<{ created_at: string; updated_at: string }>(
    `select created_at::text as created_at, updated_at::text as updated_at
       from grievances where grievance_id = $1`,
    ["GRV-09050"]
  );
  await db.query(`update grievances set complaint_text = $1 where grievance_id = $2`, [
    "edited complaint",
    "GRV-09050",
  ]);
  const updated = await db.query<{ created_at: string; updated_at: string }>(
    `select created_at::text as created_at, updated_at::text as updated_at
       from grievances where grievance_id = $1`,
    ["GRV-09050"]
  );

  assert.equal(updated.rows[0]!.created_at, created.rows[0]!.created_at);
  assert.ok(
    new Date(updated.rows[0]!.updated_at).getTime() >
      new Date(created.rows[0]!.updated_at).getTime(),
    "trigger must advance updated_at"
  );
});

test("Privacy: replay binds the payload, reveal binds the case and reason, stale claims cannot commit", async () => {
  const create = async (key: string, hash: string) =>
    (
      await db.query<{ r: { grievance_id: string; deduplicated: boolean } }>(
        "select create_intake($1,$2,$3::jsonb) r",
        [
          key,
          hash,
          JSON.stringify({
            complaint_text: "Private test report",
            receipt_hash: "fixture",
            sensitive: false,
          }),
        ]
      )
    ).rows[0]!.r;
  const a = await create("privacy-a", "first");
  const b = await create("privacy-b", "second");
  assert.equal((await create("privacy-a", "first")).grievance_id, a.grievance_id);
  await assert.rejects(create("privacy-a", "mismatch"));
  const reveal = (id: string, reason: string) =>
    db.query("select reveal_identity($1,$2,'privacy-reveal')", [id, reason]);
  await reveal(a.grievance_id, "Verify safety");
  await reveal(a.grievance_id, "Verify safety");
  await assert.rejects(reveal(b.grievance_id, "Verify safety"));
  await assert.rejects(reveal(a.grievance_id, "Different reason"));
  assert.equal(
    await countRows(db, "action_logs", "where idempotency_key='privacy-reveal'"),
    1
  );
  const claim = crypto.randomUUID();
  await db.query(
    "update grievances set workflow_stage='ANALYZING',analysis_claim=$2 where grievance_id=$1",
    [a.grievance_id, claim]
  );
  const finish = (department: string) =>
    db.query("select finish_analysis($1,$2,$3::jsonb,$4)", [
      a.grievance_id,
      claim,
      JSON.stringify({ workflow_stage: "AUTO_ASSIGNED", identity_hiding: false }),
      department,
    ]);
  await assert.rejects(finish("D9999"));
  assert.equal(
    await countRows(
      db,
      "grievances",
      "where grievance_id=$1 and workflow_stage='ANALYZING' and identity_hiding",
      [a.grievance_id]
    ),
    1
  );
  await finish("D901");
  await assert.rejects(finish("D901"));
  assert.equal(
    await countRows(db, "notification_outbox", "where grievance_id=$1", [a.grievance_id]),
    1
  );
});

test("Review and assignment enforce replay scope, terminal states and audit rollback", async () => {
  const id = "GRV-09587";
  await insertGrievance(db, { id });
  const review = (key: string, note: string, status: string) =>
    db.query("select review_case($1,$2,$3,$4::jsonb,$5::jsonb)", [
      id,
      status === "Closed" ? "GRIEVANCE_CLOSED" : "STATUS_IN_PROGRESS",
      key,
      JSON.stringify({ note }),
      JSON.stringify({ status, workflow_stage: "HUMAN_ASSIGNED" }),
    ]);
  await assert.rejects(
    callAssignTx(db, { grievanceId: id, departmentId: "D901", idempotencyKey: "idem-db4" })
  );
  await review("progress-one", "Verified", "In Progress");
  await review("progress-one", "Verified", "In Progress");
  await assert.rejects(review("progress-one", "Changed", "Closed"));
  assert.equal(await countRows(db, "action_logs", "where grievance_id=$1", [id]), 1);
  await db.exec(
    "alter table action_logs add constraint test_audit_failure check (action <> 'GRIEVANCE_CLOSED') not valid"
  );
  try {
    await assert.rejects(review("close-case", "Completed", "Closed"));
  } finally {
    await db.exec("alter table action_logs drop constraint test_audit_failure");
  }
  assert.equal(
    await countRows(db, "grievances", "where grievance_id=$1 and status='In Progress'", [id]),
    1
  );
  await review("close-case", "Completed", "Closed");
  await assert.rejects(
    callAssignTx(db, { grievanceId: id, departmentId: "D901", idempotencyKey: "after-close" })
  );
});

test("The 90-day recurrence count is independent of vector top-k and excludes later and protected cases", async () => {
  await db.exec(`insert into grievances(grievance_id,complaint_text,category_id,normalized_taluka,submission_date,resolution_date,sensitive,identity_hiding)
 select 'GRV-'||(20000+i),'Test report','C901','Taluka fixture',date '2026-12-16'-(i-1),date '2026-12-16'-(i-1),i=2,i=3
 from generate_series(0,93) i`);
  const result = await db.query<{ n: number }>(
    "select count_recurrences('GRV-00000','C901','2026-12-16','Taluka fixture',null,false) n"
  );
  // A problem repaired on the day of the new report is not yet a repeat.
  assert.equal(result.rows[0]?.n, 88);
});
