import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { authenticateStaff } from "@/lib/auth/staff";
import { isValidOfficerToken, requireStaffAuth } from "@/lib/auth/officer";
import { NextResponse } from "next/server";
import {
  applyRateLimitHeaders,
  checkDistributedRateLimit,
  hashActorKey,
} from "@/lib/http/rate-limit-redis";
import { exportOtlpLogHttp, redactTelemetryAttributes } from "@/lib/telemetry/otel-edge";

function stubSupabase(params: {
  userId?: string | null;
  anonymous?: boolean;
  memberships?: Array<{
    member_id: string;
    person: string;
    role: "officer" | "department" | "worker" | "admin";
    department: string | null;
    district: string;
    clearance: boolean;
    can_review_appeals: boolean;
  }>;
}): SupabaseClient {
  return {
    auth: {
      async getUser(jwt: string) {
        if (!params.userId || jwt !== "valid-jwt") {
          return { data: { user: null }, error: new Error("invalid") };
        }
        return {
          data: {
            user: {
              id: params.userId,
              is_anonymous: params.anonymous ?? false,
            },
          },
          error: null,
        };
      },
    },
    async rpc() {
      return { data: params.memberships ?? [], error: null };
    },
  } as unknown as SupabaseClient;
}

test("Task 4: production strictly rejects OFFICER_DEMO_TOKEN", () => {
  const prevNode = process.env.NODE_ENV;
  const prevToken = process.env.OFFICER_DEMO_TOKEN;
  const prevHook = process.env.NIVARAN_ENABLE_TEST_DB_HOOK;
  try {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.NIVARAN_ENABLE_TEST_DB_HOOK = "true";
    process.env.OFFICER_DEMO_TOKEN = "prod-should-reject";
    assert.equal(isValidOfficerToken("prod-should-reject"), false);
  } finally {
    (process.env as Record<string, string | undefined>).NODE_ENV = prevNode;
    process.env.OFFICER_DEMO_TOKEN = prevToken;
    process.env.NIVARAN_ENABLE_TEST_DB_HOOK = prevHook;
  }
});

test("Task 4: live resolution_members RBAC covers 401, 403, scopes, clearance, and multi-membership", async () => {
  const officerId = "11111111-1111-4111-8111-111111111111";
  const deptId = "22222222-2222-4222-8222-222222222222";

  // 401 unauthenticated
  const noJwt = await authenticateStaff(
    new Request("http://localhost/api/v1/officer/queue"),
    { allowedRoles: ["officer"] },
    stubSupabase({ userId: null })
  );
  assert.equal(noJwt.ok, false);
  assert.equal(noJwt.response.status, 401);

  // 403 authenticated with no active membership (revoked / citizen)
  const noMember = await authenticateStaff(
    new Request("http://localhost/api/v1/officer/queue", {
      headers: { authorization: "Bearer valid-jwt" },
    }),
    { allowedRoles: ["officer"] },
    stubSupabase({ userId: "u1", memberships: [] })
  );
  assert.equal(noMember.ok, false);
  assert.equal(noMember.response.status, 403);

  // Multi-membership requires explicit selection when ambiguous
  const dbMulti = stubSupabase({
    userId: "u1",
    memberships: [
      { member_id: officerId, person: "Mira", role: "officer", department: null, district: "Nanded", clearance: true, can_review_appeals: true },
      { member_id: deptId, person: "Mira", role: "department", department: "D002", district: "Nanded", clearance: false, can_review_appeals: false },
    ],
  });
  const pickNeeded = await authenticateStaff(
    new Request("http://localhost/api/v1/officer/queue", {
      headers: { authorization: "Bearer valid-jwt" },
    }),
    {},
    dbMulti
  );
  assert.equal(pickNeeded.ok, false);
  assert.equal(pickNeeded.response.status, 403);

  // Cross-department denial when dept membership selected
  const wrongDept = await authenticateStaff(
    new Request("http://localhost/api/v1/officer/queue", {
      headers: { authorization: "Bearer valid-jwt", "x-staff-member-id": deptId },
    }),
    { allowedRoles: ["department"], department: "D003" },
    dbMulti
  );
  assert.equal(wrongDept.ok, false);
  assert.equal(wrongDept.response.status, 403);

  // Cross-district & missing clearance denied
  const wrongDistrict = await authenticateStaff(
    new Request("http://localhost/api/v1/officer/queue", {
      headers: { authorization: "Bearer valid-jwt", "x-staff-member-id": deptId },
    }),
    { district: "Pune", requireClearance: true },
    dbMulti
  );
  assert.equal(wrongDistrict.ok, false);
  assert.equal(wrongDistrict.response.status, 403);

  // Valid officer selection succeeds with appeal authority
  const ok = await authenticateStaff(
    new Request("http://localhost/api/v1/officer/queue", {
      headers: { authorization: "Bearer valid-jwt", "x-staff-member-id": officerId },
    }),
    { allowedRoles: ["officer"], district: "Nanded", requireClearance: true, requireAppeals: true },
    dbMulti
  );
  assert.equal(ok.ok, true);
  assert.equal(ok.member.role, "officer");

  // Stale selected member_id after revocation -> 403
  const revoked = await authenticateStaff(
    new Request("http://localhost/api/v1/officer/queue", {
      headers: { authorization: "Bearer valid-jwt", "x-staff-member-id": officerId },
    }),
    { allowedRoles: ["officer"] },
    stubSupabase({ userId: "u1", memberships: [
      { member_id: deptId, person: "Mira", role: "department", department: "D002", district: "Nanded", clearance: false, can_review_appeals: false },
    ] })
  );
  assert.equal(revoked.ok, false);
  assert.equal(revoked.response.status, 403);
});

test("Task 4: legacy test-harness token still honors role, district and appeal constraints", async () => {
  const prevNode = process.env.NODE_ENV;
  const prevToken = process.env.OFFICER_DEMO_TOKEN;
  const prevHook = process.env.NIVARAN_ENABLE_TEST_DB_HOOK;
  try {
    (process.env as Record<string, string | undefined>).NODE_ENV = "test";
    process.env.NIVARAN_ENABLE_TEST_DB_HOOK = "true";
    process.env.OFFICER_DEMO_TOKEN = "legacy-test-token";
    const request = (headers: Record<string, string> = {}) =>
      new Request("http://localhost/api/v1/officer/queue", {
        headers: { "x-officer-token": "legacy-test-token", ...headers },
      });

    const ok = await requireStaffAuth(request());
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.member.role, "officer");
      assert.equal(ok.member.can_review_appeals, false);
    }

    const wrongRole = await requireStaffAuth(request(), { allowedRoles: ["admin"] });
    assert.equal(wrongRole.ok, false);
    assert.equal(wrongRole.response.status, 403);

    const appeals = await requireStaffAuth(request(), { requireAppeals: true });
    assert.equal(appeals.ok, false);
    assert.equal(appeals.response.status, 403);

    const wrongDistrict = await requireStaffAuth(request(), { district: "Pune" });
    assert.equal(wrongDistrict.ok, false);
    assert.equal(wrongDistrict.response.status, 403);

    const staleMember = await requireStaffAuth(request({ "x-staff-member-id": "11111111-1111-4111-8111-111111111111" }));
    assert.equal(staleMember.ok, false);
    assert.equal(staleMember.response.status, 403);
  } finally {
    (process.env as Record<string, string | undefined>).NODE_ENV = prevNode;
    process.env.OFFICER_DEMO_TOKEN = prevToken;
    process.env.NIVARAN_ENABLE_TEST_DB_HOOK = prevHook;
  }
});

test("Task 5: distributed sliding window allows exact 20/25 across two processes and fails closed on sensitive outage", async () => {
  // In-memory mock Upstash Redis sorted-set shared by two simulated app processes.
  const store = new Map<string, string[]>();
  const mockRedisFetch: typeof fetch = async (_url, init) => {
    const args = JSON.parse(String(init?.body)) as string[];
    assert.equal(args[0], "EVAL");
    const key = args[3]!;
    const now = Number(args[4]);
    const windowMs = Number(args[5]);
    const limit = Number(args[6]);
    const member = args[7]!;
    const entries = (store.get(key) ?? []).filter((m) => Number(m.split(":")[0]) > now - windowMs);
    if (entries.length >= limit) {
      return new Response(JSON.stringify({ result: [0, 0, 60, now + windowMs] }), { status: 200 });
    }
    entries.push(member);
    store.set(key, entries);
    return new Response(JSON.stringify({ result: [1, limit - entries.length, 60, now + windowMs] }), { status: 200 });
  };

  const results = await Promise.all(
    Array.from({ length: 25 }, () =>
      checkDistributedRateLimit({
        scope: "grievances:analyze",
        actor: "203.0.113.10",
        limit: 20,
        windowMs: 60_000,
        failClosed: true,
        now: 1_700_000_000_000,
        redisUrl: "https://mock-redis.local",
        redisToken: "tok",
        fetchImpl: mockRedisFetch,
      })
    )
  );
  assert.equal(results.filter((r) => r.allowed).length, 20);
  assert.equal(results.filter((r) => !r.allowed).length, 5);

  // Raw IP must never appear inside hashed key.
  const hashed = await hashActorKey("grievances:analyze", "203.0.113.10");
  assert.ok(!hashed.includes("203.0.113.10"));

  // Outage on failClosed route -> unavailable (503).
  const downFetch: typeof fetch = async () => {
    throw new Error("redis unreachable");
  };
  const sensitiveOutage = await checkDistributedRateLimit({
    scope: "grievances:analyze",
    actor: "203.0.113.10",
    limit: 20,
    windowMs: 60_000,
    failClosed: true,
    redisUrl: "https://mock-redis.local",
    redisToken: "tok",
    fetchImpl: downFetch,
  });
  assert.equal(sensitiveOutage.unavailable, true);

  // Outage on low-risk route -> degraded local fallback.
  const readOutage = await checkDistributedRateLimit({
    scope: "open311:read",
    actor: "203.0.113.11",
    limit: 20,
    windowMs: 60_000,
    failClosed: false,
    redisUrl: "https://mock-redis.local",
    redisToken: "tok",
    fetchImpl: downFetch,
  });
  assert.equal(readOutage.unavailable, false);
  assert.equal(readOutage.degraded, true);
  assert.equal(readOutage.allowed, true);
});

test("Task 5: degraded rate-limit fallback is visible on allowed responses", () => {
  const degraded = applyRateLimitHeaders(NextResponse.json({ ok: true }), {
    response: null,
    degraded: true,
  });
  assert.equal(degraded.headers.get("x-ratelimit-degraded"), "1");
  assert.equal(degraded.status, 200);

  const healthy = applyRateLimitHeaders(NextResponse.json({ ok: true }), {
    response: null,
    degraded: false,
  });
  assert.equal(healthy.headers.get("x-ratelimit-degraded"), null);
});

test("Task 5: OTLP HTTP exporter strips sensitive fields and swallows outages", async () => {
  const safe = redactTelemetryAttributes({
    route: "/api/v1/grievances",
    status: 201,
    complaint_text: "SECRET_MARKER_TEXT",
    prompt: "SECRET_PROMPT",
    authorization: "Bearer eyJabc",
    latitude: 19.15,
    receipt_token: "abc",
  });
  assert.deepEqual(safe, { route: "/api/v1/grievances", status: 201 });

  let captured = "";
  const ok = await exportOtlpLogHttp({
    endpoint: "https://otel.local",
    event: "intake.saved",
    level: "info",
    fields: { route: "/api/v1/grievances", complaint_text: "DO_NOT_LEAK" },
    fetchImpl: async (_url, init) => {
      captured = String(init?.body ?? "");
      return new Response("", { status: 200 });
    },
  });
  assert.equal(ok, true);
  assert.ok(!captured.includes("DO_NOT_LEAK"));

  const down = await exportOtlpLogHttp({
    endpoint: "https://otel.local",
    event: "intake.saved",
    level: "info",
    fetchImpl: async () => {
      throw new Error("collector down");
    },
  });
  assert.equal(down, false);
});
