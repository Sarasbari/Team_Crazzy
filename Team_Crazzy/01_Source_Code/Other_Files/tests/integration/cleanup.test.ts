import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { categories, policy, rehearsal } from "./cleanup-fixture";
import { cleanupScope, dispatchCleanup, type Payload } from "@/lib/services/cleanup-jobs";
import {
  eligibleForCleanup,
  proposeCleanup,
  type CleanupRun,
} from "@/lib/engines/cleanup-decision";
import { GET, POST } from "@/app/api/v1/officer/cleanup/[...path]/route";
import {
  applyAllMigrations,
  grantSupabasePrivileges,
  insertGrievance,
  callAssignTx,
} from "./pg-harness";

test("every category retains ordinary assignment with and without sanitation enabled", async (t) => {
  const { db, call, scope } = await rehearsal();
  t.after(async () => db.close());
  for (const enabled of ["false", "true"]) {
    process.env.SANITATION_JOBS_ENABLED = enabled;
    process.env.SANITATION_DEMO_SCOPE = scope;
    assert.equal(cleanupScope(), enabled === "true" ? scope : null);
    for (const c of categories) {
      const p = policy(c);
      const id = await insertGrievance(db, {
        categoryId: p.category_id,
        category: p.category,
        subcategory: p.subcategory,
        priority: p.priority,
        slaDays: p.sla_days,
        sensitive: p.sensitive,
        identityHiding: p.identity_hiding,
        workflowStage: "REVIEW_PENDING",
      });
      await callAssignTx(db, {
        grievanceId: id,
        departmentId: c.responsible_department_id,
        idempotencyKey: randomUUID(),
      });
      const { rows } = await db.query(
        "select category_id,department_id,sla_days,sensitive,identity_hiding from grievances where grievance_id=$1",
        [id],
      );
      assert.deepEqual(rows[0], {
        category_id: c.category_id,
        department_id: c.responsible_department_id,
        sla_days: c.sla_days,
        sensitive: c.sensitive,
        identity_hiding: c.identity_hiding,
      });
      await assert.rejects(call("read", { report: id }), { code: "P0002" });
    }
  }
  assert.equal((await db.query("select * from cleanup_jobs")).rows.length, 0);
  assert.equal((await db.query("select * from notification_outbox")).rows.length, 64);
});

test("30 category contracts, disabled flag, protected cases, officer boundary", async () => {
  assert.equal(categories.length, 30);
  for (const [i, c] of categories.entries()) {
    assert.equal(c.category_id, "C" + String(i + 1).padStart(3, "0"));
    const p = policy(c);
    assert.deepEqual(
      [
        p.department_id,
        p.sla_days,
        p.sensitive,
        p.identity_hiding,
        p.auto_close_blocked,
        p.priority,
      ],
      [
        c.responsible_department_id,
        c.sla_days,
        c.sensitive,
        c.identity_hiding,
        true,
        c.default_priority === "LOW" ? "MEDIUM" : c.default_priority,
      ],
    );
    assert.equal(
      eligibleForCleanup({ ...p, workflow_stage: "HUMAN_ASSIGNED" }),
      c.category_id === "C007",
    );
    assert.equal(eligibleForCleanup({ ...p, sensitive: true }), false);
    assert.equal(eligibleForCleanup({ ...p, identity_hiding: true }), false);
  }
  const context = { params: Promise.resolve({ path: ["reports", "GRV-00801"] }) };
  process.env.SANITATION_JOBS_ENABLED = "false";
  assert.equal(cleanupScope(), null);
  const request = new Request("http://localhost/");
  assert.equal((await GET(request, context)).status, 404);
  process.env.SANITATION_JOBS_ENABLED = "true";
  process.env.SANITATION_DEMO_SCOPE = randomUUID();
  assert.equal((await GET(request, context)).status, 401);
  process.env.NIVARAN_ENABLE_TEST_DB_HOOK = "true";
  process.env.OFFICER_DEMO_TOKEN = randomUUID();
  const bad = new Request("http://localhost/", {
    method: "POST",
    headers: {
      "x-officer-token": process.env.OFFICER_DEMO_TOKEN,
      "x-idempotency-key": randomUUID(),
    },
    body: "{}",
  });
  assert.equal(
    (await POST(bad, { params: Promise.resolve({ path: ["reports", "GRV-00801", "decision"] }) }))
      .status,
    422,
  );
});

for (const verified of [true, false])
  test(
    "Four receipts with " + (verified ? "verified recurrence" : "disputed completion"),
    async (t) => {
      const { db, ids, call, verify } = await rehearsal();
      t.after(async () => db.close());
      const run = async () => (await call("run", {})) as unknown as CleanupRun;
      await applyAllMigrations(db);
      const [a, b, c, d] = ids as [string, string, string, string];
      const decision = async (report: string, site: string) => {
        const view = await run();
        return {
          report,
          site,
          target: view.jobs.filter((j) => j.site === site).at(-1)?.id ?? null,
          action: proposeCleanup(view, report, site),
          key: randomUUID(),
          version: view.version,
          reason: "LANDMARK",
        };
      };
      const cmd = await decision(a, "S1");
      assert.equal(cmd.action, "OPEN");
      assert.equal(proposeCleanup(await run(), a, ""), "CLARIFY");
      const [first, replay] = await Promise.all([call("decision", cmd), call("decision", cmd)]);
      assert.deepEqual(first, replay);
      await assert.rejects(call("decision", { ...cmd, site: "S2" }), { code: "23505" });
      await assert.rejects(call("decision", { ...cmd, key: randomUUID(), report: b }), {
        code: "23505",
      });
      // Drop an acknowledgment after receipt and retry with a new lease.
      await dispatchCleanup(async (op, data) => {
        if (op === "ack") throw Error("lost ack");
        return call(op, data);
      });
      assert.equal((await run()).jobs[0]?.delivery, "RETRYING");
      await db.exec("update cleanup_dispatches set due=now()");
      await dispatchCleanup(call);
      assert.equal((await run()).jobs[0]?.delivery, "ACCEPTED");
      const attach = await decision(b, "S1");
      assert.equal(attach.action, "ATTACH");
      await call("decision", attach);
      await call("decision", await decision(c, "S2"));
      const check = async (action: string, more: Payload = {}) =>
        call("check", {
          action,
          report: a,
          job: first.job,
          reason: "FIELD_CHECK",
          version: (await run()).version,
          key: randomUUID(),
          ...more,
        });
      await assert.rejects(check("FINISH"), { code: "23514" });
      await check("START");
      await check("FINISH");
      const evidence = {
        observed: "2026-01-01T12:00:00+05:30",
        result: "CLEAN",
        evidence: "SIM-A",
      };
      if (verified) {
        await check("CLEARANCE", evidence);
        await assert.rejects(check("7D", evidence), { code: "23514" });
        await check("48H", { ...evidence, result: "DIRTY", observed: "2026-01-03T12:00:00+05:30" });
        await db.query(
          "update cleanup_assessments set observed='2026-01-01T04:30Z' where report=$1",
          [d],
        );
        const late = await decision(d, "S1");
        assert.equal(late.action, "REVIEW");
        await assert.rejects(call("decision", { ...late, action: "RECUR" }), { code: "23514" });
        await db.query(
          "update cleanup_assessments set observed='2026-01-03T06:30Z' where report=$1",
          [d],
        );
      }
      const next = await decision(d, "S1");
      assert.equal(next.action, verified ? "RECUR" : "DISPUTE");
      if (!verified)
        await assert.rejects(call("decision", { ...next, action: "RECUR" }), { code: "23514" });
      await call("decision", next);
      await dispatchCleanup(call);
      const view = await run();
      assert.equal(view.jobs.length, verified ? 3 : 2);
      assert.equal(view.jobs.filter((j) => j.previous === first.job).length, verified ? 1 : 0);
      assert.equal(view.jobs[0]?.state, verified ? "VERIFIED_CLEAR" : "DISPUTED");
      assert.deepEqual(
        view.reports.map((r) => r.job),
        [first.job, first.job, view.jobs[1]?.id, verified ? view.jobs[2]?.id : first.job],
      );
      assert.equal(new Set(view.jobs.map((j) => j.receiver)).size, view.jobs.length);
      assert.ok(view.jobs.every((j) => j.receiver));
      assert.equal(
        (await db.query("select * from cleanup_receipts")).rows.length,
        view.jobs.length,
      );
      assert.equal((await db.query("select * from notification_outbox")).rows.length, 4);
      await verify();
      await call("correction", {
        report: b,
        job: first.job,
        key: randomUUID(),
        reason: "WRONG_SITE",
        action: "UNLINK",
        version: view.version,
      });
      assert.equal((await run()).reports[1]?.job, null);
      await verify();
      if (verified) {
        await call("correction", {
          report: a,
          job: first.job,
          key: randomUUID(),
          reason: "INVALID_PROOF",
          action: "INVALIDATE",
          version: view.version + 1,
        });
        assert.equal((await run()).sites[0]?.held, true);
      }
      await assert.rejects(db.query("select cleanup_api($1,'run','{}')", [randomUUID()]), {
        code: "P0002",
      });
      await db.query("update grievances set sensitive=true where grievance_id=$1", [a]);
      await assert.rejects(call("read", { report: b }), { code: "P0002" });
      await assert.rejects(call("claim", {}), { code: "P0002" });
      await grantSupabasePrivileges(db);
      await db.exec("set role anon");
      assert.equal((await db.query("select * from cleanup_jobs")).rows.length, 0);
      await assert.rejects(call("run", {}), { code: "42501" });
      await db.exec("reset role");
    },
  );
