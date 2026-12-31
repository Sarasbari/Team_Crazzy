import assert from "node:assert/strict";
import { test } from "node:test";
import { citizenFor, clerkEnabled, googleEmail, type AccountStore, type ClerkPerson } from "../../Backend/lib/auth/clerk-citizen";
import { citizenId } from "../../Backend/lib/auth/citizen";

const google = (status = "verified", email = "Asha@Example.com") =>
  ({ provider: "oauth_google", emailAddress: email, verification: { status } });

function person(over: Partial<ClerkPerson> = {}): ClerkPerson {
  return { id: "user_1", privateMetadata: {}, externalAccounts: [google()], ...over };
}

const ID = "11111111-1111-4111-8111-111111111111";
const NEW = "22222222-2222-4222-8222-222222222222";

function store(accounts: { id: string; email: string; confirmed: boolean }[] = []) {
  const calls = { created: [] as string[], remembered: [] as string[] };
  const api: AccountStore = {
    byId: async (id) => accounts.find((a) => a.id === id) ?? null,
    byEmail: async (email) => accounts.find((a) => a.email === email) ?? null,
    create: async (email) => {
      calls.created.push(email);
      return NEW;
    },
  };
  const remember = async (id: string) => { calls.remembered.push(id); };
  return { api, calls, remember };
}

test("only a verified Google email identifies a citizen", () => {
  assert.equal(googleEmail(person()), "asha@example.com");
  assert.equal(googleEmail(person({ externalAccounts: [google("unverified")] })), null);
  assert.equal(googleEmail(person({ externalAccounts: [] })), null);
  assert.equal(googleEmail(person({ externalAccounts: [{ ...google(), provider: "oauth_github" }] })), null);
});

test("a new Google user gets a citizen account that is remembered", async () => {
  const { api, calls, remember } = store();
  assert.equal(await citizenFor(person(), api, remember), NEW);
  assert.deepEqual(calls.created, ["asha@example.com"]);
  assert.deepEqual(calls.remembered, [NEW]);
});

test("an existing confirmed account with the same email keeps its cases", async () => {
  const { api, calls, remember } = store([{ id: ID, email: "asha@example.com", confirmed: true }]);
  assert.equal(await citizenFor(person(), api, remember), ID);
  assert.deepEqual(calls.created, []);
});

test("an unconfirmed account with the same email is not taken over", async () => {
  const { api, calls, remember } = store([{ id: ID, email: "asha@example.com", confirmed: false }]);
  assert.equal(await citizenFor(person(), api, remember), null);
  assert.deepEqual(calls.created, []);
  assert.deepEqual(calls.remembered, []);
});

test("a remembered account is reused, and replaced if it was deleted", async () => {
  const kept = store([{ id: ID, email: "old@example.com", confirmed: true }]);
  assert.equal(await citizenFor(person({ privateMetadata: { citizenId: ID } }), kept.api, kept.remember), ID);
  assert.deepEqual(kept.calls.remembered, []);
  const gone = store();
  assert.equal(await citizenFor(person({ privateMetadata: { citizenId: ID } }), gone.api, gone.remember), NEW);
});

test("two requests creating the same account end up with one", async () => {
  const accounts: { id: string; email: string; confirmed: boolean }[] = [];
  const { api, remember } = store(accounts);
  const racing: AccountStore = {
    ...api,
    create: async (email) => {
      accounts.push({ id: ID, email, confirmed: true });
      return null;
    },
  };
  assert.equal(await citizenFor(person(), racing, remember), ID);
});

test("a non-Google Clerk user is refused without touching accounts", async () => {
  const { api, calls, remember } = store();
  assert.equal(await citizenFor(person({ externalAccounts: [] }), api, remember), null);
  assert.deepEqual(calls.created, []);
});

test("Clerk is used only with both keys, outside training and test backends", () => {
  const env = { NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_x", CLERK_SECRET_KEY: "sk_test_x",
    NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co" };
  assert.equal(clerkEnabled(env), true);
  assert.equal(clerkEnabled({ ...env, CLERK_SECRET_KEY: "" }), false);
  assert.equal(clerkEnabled({ ...env, RESOLUTION_TRAINING: "local" }), false);
  assert.equal(clerkEnabled({ ...env, NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:38912" }), false);
});

test("a Clerk session header never reaches the Supabase token check", async () => {
  const request = new Request("https://nivaran.example/api/v1/citizen/account", {
    headers: { authorization: "Bearer clerk-session:user_1", host: "nivaran.example" },
  });
  const db = { auth: { getUser: async () => assert.fail("not a Supabase token") } };
  const keys = [process.env.CLERK_SECRET_KEY, process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY];
  delete process.env.CLERK_SECRET_KEY;
  delete process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  try {
    assert.equal(await citizenId(db as never, request), null);
  } finally {
    if (keys[0]) process.env.CLERK_SECRET_KEY = keys[0];
    if (keys[1]) process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = keys[1];
  }
});

test("a request with no token is a guest, even if it carries cookies", async () => {
  const request = new Request("https://nivaran.example/api/v1/citizen/account", {
    headers: { cookie: "__session=abc", host: "nivaran.example" },
  });
  assert.equal(await citizenId({} as never, request), null);
});
