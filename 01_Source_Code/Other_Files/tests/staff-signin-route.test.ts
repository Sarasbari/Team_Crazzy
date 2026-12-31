import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { GET, POST } from "../../Frontend/app/api/v1/resolution/route";
import { setSupabaseAdminForTest } from "../../Backend/lib/db/supabase";

process.env.RESOLUTION_ENABLED = "true";
process.env.RESOLUTION_TRAINING = "";
process.env.NIVARAN_ENABLE_TEST_DB_HOOK = "true";
// The old free entry is switched on to show staff desks no longer answer to it.
process.env.LIVE_NO_AUTH = "1";

const calls: { fn: string; args: Record<string, unknown> }[] = [];
let answer: Record<string, unknown> = {};
setSupabaseAdminForTest({
  rpc: async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args });
    return { data: answer, error: null };
  },
} as unknown as SupabaseClient);

const OFFICER_DESK = "127.0.0.1:3201";
let visitor = 0;

function send(body: Record<string, unknown>, host = OFFICER_DESK, cookie = "") {
  return POST(new NextRequest(`http://${host}/api/v1/resolution`, {
    method: "POST",
    headers: {
      host, "content-type": "application/json", "x-forwarded-for": `10.0.0.${++visitor}`,
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  }));
}
const signin = { op: "signin", username: "mira", password: "river-stone-42" };

test("a staff desk gives no access to someone who has not signed in", async () => {
  calls.length = 0;
  const seen = await GET(new NextRequest(`http://${OFFICER_DESK}/api/v1/resolution`, { headers: { host: OFFICER_DESK } }));
  assert.deepEqual(await seen.json(), { enabled: true, authenticated: false });
  assert.equal(seen.headers.get("set-cookie"), null);
  const list = await send({ op: "list", filter: "all", offset: 0, limit: 10, search: "" });
  assert.equal(list.status, 401);
  assert.equal((await send({ op: "account", action: "list" })).status, 401);
  assert.equal(calls.length, 0);
});

// Browsers still hold the sessions the old automatic sign-in made, for up to 8 hours.
test("a session cookie left by the old automatic sign-in opens nothing", async () => {
  calls.length = 0;
  for (const [host, cookie] of [[OFFICER_DESK, "nivaran_staff_officer="], ["127.0.0.1:3200", "nivaran_staff="]] as const) {
    const old = cookie + "a".repeat(64);
    const seen = await GET(new NextRequest(`http://${host}/api/v1/resolution`, { headers: { host, cookie: old } }));
    assert.deepEqual(await seen.json(), { enabled: true, authenticated: false });
    const list = await send({ op: "list", filter: "all", offset: 0, limit: 10, search: "" }, host, old);
    assert.equal(list.status, 401);
  }
  assert.equal(calls.length, 0);
});

test("signing in asks for this desk's role and keeps the session in its own cookie", async () => {
  calls.length = 0;
  answer = { role: "officer" };
  const response = await send(signin);
  assert.equal(response.status, 200);
  assert.equal(calls[0]!.fn, "staff_password_login");
  assert.equal(calls[0]!.args.p_role, "officer");
  assert.match(String(calls[0]!.args.p_session), /^[a-f0-9]{64}$/);
  const cookie = response.headers.get("set-cookie")!;
  assert.match(cookie, /^nivaran_desk_officer=[a-f0-9]{64};/);
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=strict/i);
  assert.ok(!cookie.includes(String(calls[0]!.args.p_session)), "the cookie is not the stored token");
});

test("each refusal has its own answer and sets no cookie", async () => {
  for (const [error, status] of [["invalid", 401], ["wrong_desk", 403], ["locked", 423]] as const) {
    answer = { error };
    const response = await send(signin);
    assert.equal(response.status, status, error);
    assert.equal(response.headers.get("set-cookie"), null);
  }
});

test("a desk cannot be changed into another role's desk", async () => {
  calls.length = 0;
  const cookie = "nivaran_desk_officer=" + "a".repeat(64);
  const response = await send({ op: "switch", member: "12345678-1234-4123-8123-123456789012" }, OFFICER_DESK, cookie);
  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test("a department desk moves between the signed-in head's departments", async () => {
  calls.length = 0;
  answer = {};
  const cookie = "nivaran_desk_department=" + "a".repeat(64);
  const member = "12345678-1234-4123-8123-123456789012";
  const response = await send({ op: "switch", member }, "127.0.0.1:3202", cookie);
  assert.equal(response.status, 200);
  assert.deepEqual(calls.map((c) => c.fn), ["staff_switch"]);
  assert.equal(calls[0]!.args.p_member, member);
  assert.match(String(calls[0]!.args.p_auth), /^[a-f0-9]{64}$/);
});

test("the administrator's department choice reaches the database as sent", async () => {
  calls.length = 0;
  answer = { member: "12345678-1234-4123-8123-123456789012" };
  const cookie = "nivaran_desk_admin=" + "a".repeat(64);
  const response = await send(
    { op: "account", action: "departments", member: answer.member, departments: ["D002", "D003"] },
    "127.0.0.1:3204", cookie);
  assert.equal(response.status, 200);
  assert.equal(calls[0]!.fn, "staff_account");
  assert.deepEqual((calls[0]!.args.p_input as { departments: string[] }).departments, ["D002", "D003"]);
});

test("an old access key for another role is refused at this desk", async () => {
  calls.length = 0;
  answer = { role: "worker" };
  const response = await send({ op: "login", member: "12345678-1234-4123-8123-123456789012", credential: "b".repeat(64) });
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("set-cookie"), null);
  assert.deepEqual(calls.map((c) => c.args.p_op), ["login", "logout"]);
});
