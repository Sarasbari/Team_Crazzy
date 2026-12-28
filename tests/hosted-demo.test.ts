import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { digest } from "../src/lib/auth/receipt";
import { setSupabaseAdminForTest } from "../src/lib/db/supabase";
import { resetRateLimitsForTest } from "../src/lib/http/guards";
import { POST } from "../src/app/api/v1/resolution/route";
import {
  hostedDemo,
  localTraining,
  resolutionCookieSecure,
  training,
} from "../src/lib/services/resolution";

const ENV_KEYS = [
  "NODE_ENV",
  "NIVARAN_ENABLE_TEST_DB_HOOK",
  "NEXT_PUBLIC_SUPABASE_URL",
  "RESOLUTION_ENABLED",
  "RESOLUTION_TRAINING",
  "NIVARAN_HOSTED_DEMO",
  "RESOLUTION_DEMO_ACCESS",
  "RESOLUTION_MEMBERS",
  "RESOLUTION_CODES",
  "RESOLUTION_LOCAL_RESIDENT",
] as const;

function snapshotEnv() {
  const saved: Record<string, string | undefined> = {};
  for (const key of ENV_KEYS) saved[key] = process.env[key];
  return saved;
}

function restoreEnv(saved: Record<string, string | undefined>) {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else (process.env as Record<string, string | undefined>)[key] = saved[key];
  }
}

function clearDemoEnv() {
  delete process.env.RESOLUTION_TRAINING;
  delete process.env.NIVARAN_HOSTED_DEMO;
  delete process.env.RESOLUTION_DEMO_ACCESS;
  delete process.env.RESOLUTION_MEMBERS;
  delete process.env.RESOLUTION_CODES;
  delete process.env.RESOLUTION_LOCAL_RESIDENT;
}

test("hosted demo requires both explicit flags; local training requires loopback", () => {
  const saved = snapshotEnv();
  try {
    clearDemoEnv();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.supabase.co";
    assert.equal(localTraining(), false);
    assert.equal(hostedDemo(), false);
    assert.equal(training(), false);

    process.env.RESOLUTION_TRAINING = "hosted-demo";
    assert.equal(hostedDemo(), false);
    assert.equal(training(), false);

    process.env.NIVARAN_HOSTED_DEMO = "true";
    assert.equal(hostedDemo(), true);
    assert.equal(localTraining(), false);
    assert.equal(training(), true);

    process.env.RESOLUTION_TRAINING = "local";
    process.env.NIVARAN_HOSTED_DEMO = "true";
    assert.equal(localTraining(), false);
    assert.equal(hostedDemo(), false);
    assert.equal(training(), false);

    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
    assert.equal(localTraining(), true);
    assert.equal(hostedDemo(), false);
    assert.equal(training(), true);
  } finally {
    restoreEnv(saved);
  }
});

test("staff cookie Secure follows HTTPS for demos and defaults Secure in production", () => {
  const saved = snapshotEnv();
  try {
    (process.env as Record<string, string | undefined>).NODE_ENV = "test";
    assert.equal(resolutionCookieSecure(new Request("http://localhost/api/v1/resolution"), true), false);
    assert.equal(
      resolutionCookieSecure(
        new NextRequest("http://localhost/api/v1/resolution", {
          headers: { "x-forwarded-proto": "https" },
        }),
        true,
      ),
      true,
    );
    assert.equal(resolutionCookieSecure(new Request("https://app.example.com"), true), true);

    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    assert.equal(resolutionCookieSecure(new Request("http://localhost/api/v1/resolution"), false), true);
    assert.equal(
      resolutionCookieSecure(
        new NextRequest("http://localhost/api/v1/resolution", {
          headers: { "x-forwarded-proto": "http" },
        }),
        false,
      ),
      true,
    );
    assert.equal(
      resolutionCookieSecure(new Request("http://localhost/api/v1/resolution"), true),
      false,
    );
    assert.equal(
      resolutionCookieSecure(
        new NextRequest("http://localhost/api/v1/resolution", {
          headers: { "x-forwarded-proto": "https" },
        }),
        true,
      ),
      true,
    );
  } finally {
    restoreEnv(saved);
  }
});

type RpcCall = {
  fn: string;
  args: {
    p_auth: string;
    p_op?: string;
    p_input?: Record<string, unknown>;
    p_key?: string;
    p_text?: string;
    p_category?: string;
    [key: string]: unknown;
  };
};

test("hosted demo gates presenter login, role switch, synthetic source and demo intake", async () => {
  const saved = snapshotEnv();
  const member = "11111111-1111-4111-8111-111111111111";
  const other = "22222222-2222-4222-8222-222222222222";
  const secret = "s".repeat(40);
  const access = "12345678";
  const resident = "33333333-3333-4333-8333-333333333333";
  const calls: RpcCall[] = [];
  const stub = {
    auth: {
      async getUser(token: string) {
        if (token !== "valid") return { data: { user: null }, error: new Error("invalid") };
        return {
          data: {
            user: {
              id: "44444444-4444-4444-8444-444444444444",
              phone: "9000000000",
              phone_confirmed_at: "2026-01-01T00:00:00Z",
            },
          },
          error: null,
        };
      },
    },
    async rpc(fn: string, args: RpcCall["args"]) {
      calls.push({ fn, args });
      if (fn === "paper_claim") {
        return { data: { report: "GRV-00999", claimed: false, fallback: true }, error: null };
      }
      switch (args.p_op) {
        case "login":
          return { data: { role: "officer" }, error: null };
        case "list":
          return { data: { total: 0, cases: [] }, error: null };
        case "logout":
          return { data: {}, error: null };
        case "community":
          return { data: { items: [] }, error: null };
        case "finalize":
          return { data: { report: "GRV-00999" }, error: null };
        default:
          throw new Error("unexpected op " + args.p_op);
      }
    },
  };
  function post(
    body: Record<string, unknown>,
    headers: Record<string, string> = {},
  ) {
    return POST(
      new NextRequest("http://localhost/api/v1/resolution", {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(body),
      }),
    );
  }
  try {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    process.env.NIVARAN_ENABLE_TEST_DB_HOOK = "true";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://project.supabase.co";
    process.env.RESOLUTION_ENABLED = "true";
    clearDemoEnv();
    setSupabaseAdminForTest(stub as unknown as SupabaseClient);
    resetRateLimitsForTest();

    // Production/default mode: presenter code is not accepted and demo_intake is absent.
    const nonDemoLogin = await post({ op: "login", member, credential: access });
    assert.equal(nonDemoLogin.status, 401);
    assert.equal(calls.length, 0);

    const nonDemoProduction = await post({
      op: "login",
      member,
      credential: "k".repeat(40),
    });
    assert.equal(nonDemoProduction.status, 200);
    assert.match(nonDemoProduction.headers.get("set-cookie") ?? "", /;\s*Secure\b/i);
    calls.length = 0;

    const nonDemoIntake = await post(
      {
        op: "demo_intake",
        confirmed: true,
        description: "water pipe leaking near the school",
        category: "C003",
        key: "55555555-5555-4555-8555-555555555555",
      },
      { "x-receipt-token": "a".repeat(64), authorization: "Bearer valid" },
    );
    assert.equal(nonDemoIntake.status, 404);
    assert.equal(calls.length, 0);

    const nonDemoCommunity = await post({
      op: "community",
      offset: 0,
      search: "",
      view: "all",
    });
    assert.equal(nonDemoCommunity.status, 200);
    assert.equal(calls[0]?.args.p_op, "community");
    assert.equal(calls[0]?.args.p_input?.source, "LIVE");
    calls.length = 0;

    // Hosted demo requires both flags plus presenter/code configuration.
    process.env.RESOLUTION_TRAINING = "hosted-demo";
    const missingSecondFlag = await post({ op: "login", member, credential: access });
    assert.equal(missingSecondFlag.status, 401);
    process.env.NIVARAN_HOSTED_DEMO = "true";
    process.env.RESOLUTION_DEMO_ACCESS = access;
    process.env.RESOLUTION_CODES = JSON.stringify({ [member]: secret, [other]: secret });
    process.env.RESOLUTION_LOCAL_RESIDENT = resident;

    const wrongCode = await post({ op: "login", member, credential: "87654321" });
    assert.equal(wrongCode.status, 401);
    assert.equal(calls.length, 0);

    const login = await post({ op: "login", member, credential: access });
    assert.equal(login.status, 200);
    assert.deepEqual(await login.json(), { role: "officer" });
    const setCookie = login.headers.get("set-cookie") ?? "";
    assert.match(setCookie, /nivaran_staff=[a-f0-9]{64}/);
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /Path=\/api\/v1\/resolution/i);
    assert.doesNotMatch(setCookie, /;\s*Secure\b/i);
    const token = /nivaran_staff=([a-f0-9]{64})/.exec(setCookie)?.[1];
    assert.ok(token);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.fn, "resolution_workspace");
    assert.equal(calls[0]?.args.p_auth, digest(secret));
    assert.equal(calls[0]?.args.p_op, "login");
    assert.equal(calls[0]?.args.p_input.member, member);
    assert.equal(calls[0]?.args.p_input.session, digest(token));
    calls.length = 0;

    const secureLogin = await post(
      { op: "login", member, credential: access },
      { "x-forwarded-proto": "https" },
    );
    assert.equal(secureLogin.status, 200);
    assert.match(secureLogin.headers.get("set-cookie") ?? "", /;\s*Secure\b/i);
    calls.length = 0;

    // Switching persona with an existing session may omit the presenter code.
    const switched = await post(
      { op: "login", member: other },
      { cookie: `nivaran_staff=${token}` },
    );
    assert.equal(switched.status, 200);
    assert.deepEqual(
      calls.map((call) => call.args.p_op),
      ["list", "login", "logout"],
    );
    assert.equal(calls[0]?.args.p_auth, digest(token!));
    assert.equal(calls[1]?.args.p_auth, digest(secret));
    assert.equal(calls[1]?.args.p_input?.member, other);
    assert.equal(calls[2]?.args.p_auth, digest(token!));
    calls.length = 0;

    const demoCommunity = await post({
      op: "community",
      offset: 0,
      search: "",
      view: "all",
    });
    assert.equal(demoCommunity.status, 200);
    assert.equal(calls[0]?.args.p_input?.source, "SYNTHETIC_DEMO");
    calls.length = 0;

    // demo_intake uses the configured demo resident even without a Supabase JWT.
    const demoIntake = await post(
      {
        op: "demo_intake",
        confirmed: true,
        description: "water pipe leaking near the school",
        category: "C003",
        key: "66666666-6666-4666-8666-666666666666",
      },
      { "x-receipt-token": "b".repeat(64) },
    );
    assert.equal(demoIntake.status, 200);
    assert.deepEqual(await demoIntake.json(), { report: "GRV-00999", analysis: "manual" });
    assert.equal(calls.length, 2);
    assert.equal(calls[0]?.fn, "paper_claim");
    assert.equal(calls[0]?.args.p_auth, digest("b".repeat(64)));
    assert.equal(calls[0]?.args.p_key, "66666666-6666-4666-8666-666666666666");
    assert.equal(calls[0]?.args.p_category, "C003");
    assert.equal(calls[1]?.fn, "resolution_workspace");
    assert.equal(calls[1]?.args.p_op, "finalize");
    assert.equal(calls[1]?.args.p_auth, digest("b".repeat(64)));
    assert.equal(calls[1]?.args.p_input?.residentId, resident);
    assert.equal(calls[1]?.args.p_input?.category, "C003");
  } finally {
    setSupabaseAdminForTest(null);
    resetRateLimitsForTest();
    restoreEnv(saved);
  }
});
