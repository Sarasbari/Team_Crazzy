import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { GET, POST } from "../../Frontend/app/api/v1/resolution/route";
import { setSupabaseAdminForTest } from "../../Backend/lib/db/supabase";
import { deskFromPath, deskHeaders, deskPath } from "../../Backend/lib/live-portals";

process.env.RESOLUTION_ENABLED = "true";
process.env.RESOLUTION_TRAINING = "";
process.env.NIVARAN_ENABLE_TEST_DB_HOOK = "true";

const calls: { fn: string; args: Record<string, unknown> }[] = [];
let answer: Record<string, unknown> = {};
setSupabaseAdminForTest({
  rpc: async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args });
    return { data: answer, error: null };
  },
} as unknown as SupabaseClient);

// A deployed site: one address for every desk.
const SITE = "nivaran.example.test";
let visitor = 0;

interface Sent {
  desk?: string;
  host?: string;
  cookie?: string;
}

function headers({ desk, host = SITE, cookie }: Sent): Record<string, string> {
  return {
    host,
    "content-type": "application/json",
    "x-forwarded-for": `10.1.0.${++visitor}`,
    ...(desk ? { "x-nivaran-desk": desk } : {}),
    ...(cookie ? { cookie } : {}),
  };
}

const send = (body: Record<string, unknown>, from: Sent = {}) =>
  POST(new NextRequest(`https://${from.host ?? SITE}/api/v1/resolution`, {
    method: "POST", headers: headers(from), body: JSON.stringify(body),
  }));
const seen = async (from: Sent) =>
  (await GET(new NextRequest(`https://${from.host ?? SITE}/api/v1/resolution`, { headers: headers(from) }))).json();

const signin = { op: "signin", username: "mira", password: "river-stone-42" };
const list = { op: "list", filter: "all", offset: 0, limit: 10, search: "" };

test("each desk has its own page address", () => {
  assert.equal(deskPath("officer"), "/resolution/officer");
  assert.equal(deskFromPath("/resolution/admin"), "admin");
  for (const path of ["/", "/resolution", "/resolution/citizen", "/resolution/officer/x", "/my-cases/officer"]) {
    assert.equal(deskFromPath(path), undefined, path);
  }
  assert.deepEqual(deskHeaders("/resolution/worker"), { "x-nivaran-desk": "worker" });
  assert.deepEqual(deskHeaders("/resolution"), {});
});

test("signing in at a desk page asks for that role and keeps a cookie of its own", async () => {
  for (const desk of ["officer", "department", "worker", "admin"]) {
    calls.length = 0;
    answer = { role: desk };
    const response = await send(signin, { desk });
    assert.equal(response.status, 200, desk);
    assert.equal(calls[0]!.args.p_role, desk);
    const cookie = response.headers.get("set-cookie")!;
    assert.match(cookie, new RegExp(`^nivaran_desk_${desk}=[a-f0-9]{64};`));
    assert.match(cookie, /HttpOnly/i);
    assert.doesNotMatch(cookie, /Domain=/i);
  }
});

test("desks on one site are signed in and out separately", async () => {
  answer = { role: "officer" };
  const officer = (await send(signin, { desk: "officer" })).headers.get("set-cookie")!.split(";")[0]!;
  assert.deepEqual(await seen({ desk: "officer", cookie: officer }), { enabled: true, authenticated: true });
  assert.deepEqual(await seen({ desk: "worker", cookie: officer }), { enabled: true, authenticated: false });
  assert.deepEqual(await seen({ cookie: officer }), { enabled: true, authenticated: false });
});

// The page address picks a sign-in screen, never a permission.
test("one desk's session is worth nothing under another desk's name", async () => {
  answer = { role: "worker" };
  const token = (await send(signin, { desk: "worker" })).headers.get("set-cookie")!.split(";")[0]!.split("=")[1]!;
  calls.length = 0;
  await send(list, { desk: "worker", cookie: `nivaran_desk_worker=${token}` });
  await send(list, { desk: "officer", cookie: `nivaran_desk_officer=${token}` });
  assert.notEqual(calls[0]!.args.p_auth, calls.at(-1)!.args.p_auth, "the renamed cookie is a different session");
});

test("a desk page only shows its own role", async () => {
  answer = { role: "worker", cases: [] };
  const response = await send(list, { desk: "officer", cookie: "nivaran_desk_officer=" + "a".repeat(64) });
  assert.equal(response.status, 403);
});

test("an unknown desk name is ignored, and a local port still decides its own desk", async () => {
  calls.length = 0;
  answer = { role: "officer" };
  await send(signin, { desk: "root" });
  assert.equal(calls[0]!.args.p_role, null);
  calls.length = 0;
  await send(signin, { desk: "worker", host: "127.0.0.1:3201" });
  assert.equal(calls[0]!.args.p_role, "officer");
});
