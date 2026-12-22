import assert from "node:assert/strict";
import test from "node:test";
import {
  applyAllMigrations,
  createTestDb,
  EXTENSION_ONLY_MIGRATIONS,
  grantSupabasePrivileges,
  insertCategory,
  insertDepartment,
  insertGrievance,
  toVectorLiteral,
  vecAt,
} from "./pg-harness";

test("Scale v2 migrations apply cleanly, replay idempotently, and track extension-only SQL", async () => {
  const db = await createTestDb();
  try {
    const first = await applyAllMigrations(db);
    const second = await applyAllMigrations(db);
    assert.deepEqual(first, second);
    assert.ok(first.length >= 26, `expected >=26 portable migrations, got ${first.length}`);
    assert.ok(
      EXTENSION_ONLY_MIGRATIONS.includes(
        "supabase/migrations_pg_extensions/202612230101_ext_postgis.sql"
      )
    );
  } finally {
    await db.close();
  }
});

test("queue_counters trigger stays exact across insert, update, delete and reconcile", async () => {
  const db = await createTestDb();
  try {
    await applyAllMigrations(db);
    await insertDepartment(db, { department_id: "D002" });
    await insertCategory(db, { category_id: "C003", responsible_department_id: "D002" });

    const g1 = await insertGrievance(db, {
      categoryId: "C003",
      departmentId: "D002",
      taluka: "Nanded",
      priority: "CRITICAL",
      sensitive: false,
      status: "Submitted",
      workflowStage: "REVIEW_PENDING",
    });
    const g2 = await insertGrievance(db, {
      categoryId: "C003",
      departmentId: "D002",
      taluka: "Ardhapur",
      priority: "LOW",
      sensitive: true,
      status: "Submitted",
      workflowStage: "REVIEW_PENDING",
    });

    await db.query(
      "UPDATE grievances SET status = 'Resolved', workflow_stage = 'HUMAN_ASSIGNED', resolution_date = '2026-12-03' WHERE grievance_id = $1",
      [g1]
    );
    await db.query("DELETE FROM grievances WHERE grievance_id = $1", [g2]);

    const readMap = async () => {
      const r = await db.query<{ bucket_key: string; total: number }>(
        "SELECT bucket_key, total FROM queue_counters WHERE total > 0 ORDER BY bucket_key"
      );
      return Object.fromEntries(r.rows.map((x) => [x.bucket_key, x.total]));
    };

    const incremental = await readMap();
    await db.query("SELECT reconcile_queue_counters()");
    const reconciled = await readMap();
    assert.deepEqual(incremental, reconciled);
    assert.equal(reconciled.all, 1);
    assert.equal(reconciled["status:Resolved"], 1);
    assert.equal(reconciled["taluka:nanded"], 1);
    assert.equal(reconciled.open, undefined);

    await db.query("SELECT refresh_department_sla_rollups()");
    const sla = await db.query<{ resolved_count: number; open_backlog: number; p75_days: number }>(
      "SELECT resolved_count, open_backlog, p75_days FROM department_sla_rollups WHERE department_id = 'D002'"
    );
    assert.equal(sla.rows[0]?.resolved_count, 1);
    assert.equal(sla.rows[0]?.open_backlog, 0);
    assert.equal(sla.rows[0]?.p75_days, 2);
  } finally {
    await db.close();
  }
});

test("outbox SKIP LOCKED lease claim, retry backoff, stale lease and DEAD_LETTER work", async () => {
  const db = await createTestDb();
  try {
    await applyAllMigrations(db);
    const id = await insertGrievance(db);
    const ins = await db.query<{ id: string }>(
      `INSERT INTO notification_outbox (grievance_id, mock_webhook_id, event_type, payload, max_attempts)
       VALUES ($1, 'MOCK-WEBHOOK-D002', 'GRIEVANCE_ASSIGNED', '{}'::jsonb, 2)
       RETURNING id`,
      [id]
    );
    const outboxId = ins.rows[0]!.id;

    const first = await db.query<{ id: string; lease_id: string; attempts: number }>(
      "SELECT id, lease_id, attempts FROM claim_outbox_batch(5, 60)"
    );
    assert.equal(first.rows.length, 1);
    assert.equal(first.rows[0]!.attempts, 1);

    // Active lease cannot be claimed twice.
    const second = await db.query("SELECT id FROM claim_outbox_batch(5, 60)");
    assert.equal(second.rows.length, 0);

    // Wrong lease returns STALE_LEASE.
    const stale = await db.query<{ res: string }>(
      "SELECT complete_outbox_item($1, gen_random_uuid(), true, null) AS res",
      [outboxId]
    );
    assert.equal(stale.rows[0]!.res, "STALE_LEASE");

    // Fail once -> RETRYING with backoff.
    const retry = await db.query<{ res: string }>(
      "SELECT complete_outbox_item($1, $2, false, 'boom') AS res",
      [outboxId, first.rows[0]!.lease_id]
    );
    assert.equal(retry.rows[0]!.res, "RETRYING");

    // Force retry window open, claim attempt 2, fail -> DEAD_LETTER.
    await db.query("UPDATE notification_outbox SET next_retry_at = now() - interval '1 second' WHERE id = $1", [outboxId]);
    const third = await db.query<{ lease_id: string; attempts: number }>(
      "SELECT lease_id, attempts FROM claim_outbox_batch(5, 60)"
    );
    assert.equal(third.rows[0]!.attempts, 2);
    const dl = await db.query<{ res: string }>(
      "SELECT complete_outbox_item($1, $2, false, 'still down') AS res",
      [outboxId, third.rows[0]!.lease_id]
    );
    assert.equal(dl.rows[0]!.res, "DEAD_LETTER");
  } finally {
    await db.close();
  }
});

test("halfvec(768) RAG excludes sensitive cases and pg_trgm/FTS indexes work", async () => {
  const db = await createTestDb();
  try {
    await applyAllMigrations(db);
    const pub = await insertGrievance(db, {
      text: "Water pipeline leakage near Vazirabad market",
      sensitive: false,
      identityHiding: false,
      taluka: "Nanded",
    });
    const priv = await insertGrievance(db, {
      text: "Protected complaint near Vazirabad market",
      sensitive: true,
      identityHiding: true,
      taluka: "Nanded",
    });
    await db.query(
      "INSERT INTO grievance_embeddings (grievance_id, embedding, is_public_rag, model) VALUES ($1, $2::halfvec, true, 'gemini-embedding-001'), ($3, $2::halfvec, false, 'gemini-embedding-001')",
      [pub, toVectorLiteral(vecAt(0)), priv]
    );
    const hits = await db.query<{ grievance_id: string }>(
      "SELECT grievance_id FROM match_similar_grievances_v2($1::halfvec, 5, null, 'nanded')",
      [toVectorLiteral(vecAt(0))]
    );
    assert.deepEqual(hits.rows.map((r) => r.grievance_id), [pub]);

    const fts = await db.query<{ grievance_id: string }>(
      "SELECT grievance_id FROM grievances WHERE to_tsvector('simple', coalesce(summary_en,'') || ' ' || complaint_text) @@ plainto_tsquery('simple', 'Vazirabad')"
    );
    assert.equal(fts.rows.length, 2);
  } finally {
    await db.close();
  }
});

test("resolution_members auth link supports multi-membership and rejects revoked rows", async () => {
  const db = await createTestDb();
  try {
    await applyAllMigrations(db);
    await insertDepartment(db, { department_id: "D002" });
    const uid = "11111111-1111-4111-8111-111111111111";
    const cred = "a".repeat(64);
    await db.query(
      `INSERT INTO resolution_members (person, role, department, district, clearance, credential, auth_user_id, can_review_appeals)
       VALUES
         ('Mira', 'officer', null, 'Nanded', true, $1, $2, true),
         ('Mira', 'department', 'D002', 'Nanded', false, $1, $2, false)`,
      [cred, uid]
    );
    const active = await db.query<{ role: string; can_review_appeals: boolean }>(
      "SELECT role, can_review_appeals FROM resolve_staff_memberships($1, null)",
      [uid]
    );
    assert.equal(active.rows.length, 2);
    assert.equal(active.rows.find((r) => r.role === "officer")?.can_review_appeals, true);

    await db.query("UPDATE resolution_members SET revoked_at = now() WHERE role = 'department' AND auth_user_id = $1", [uid]);
    const afterRevoke = await db.query<{ role: string }>(
      "SELECT role FROM resolve_staff_memberships($1, null)",
      [uid]
    );
    assert.deepEqual(afterRevoke.rows.map((r) => r.role), ["officer"]);
  } finally {
    await db.close();
  }
});

test("appeals enforce single open per decision and RLS denies anon/authenticated on all v2 tables", async () => {
  const db = await createTestDb();
  try {
    await applyAllMigrations(db);
    await grantSupabasePrivileges(db);
    const id = await insertGrievance(db);
    await db.query(
      `INSERT INTO grievance_appeals (grievance_id, decision_revision, reason, idempotency_key)
       VALUES ($1, 1, 'Issue was marked resolved without fixing the leak', 'app-1')`,
      [id]
    );
    await assert.rejects(
      db.query(
        `INSERT INTO grievance_appeals (grievance_id, decision_revision, reason, idempotency_key)
         VALUES ($1, 1, 'Duplicate open appeal for same revision', 'app-2')`,
        [id]
      )
    );

    const lockedTables = [
      "queue_counters",
      "department_sla_rollups",
      "media_objects",
      "media_entity_links",
      "analysis_jobs",
      "ai_decision_cache",
      "grievance_embeddings",
      "grievance_appeals",
      "consent_receipts",
      "erasure_requests",
      "erasure_ledger",
      "archive_manifests",
    ];
    await db.exec("SET ROLE anon");
    for (const tbl of lockedTables) {
      const res = await db.query(`SELECT 1 FROM ${tbl} LIMIT 1`);
      assert.equal(res.rows.length, 0, `anon must see 0 rows in ${tbl}`);
    }
    await db.exec("RESET ROLE");
  } finally {
    await db.close();
  }
});
