import test from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { POST } from "../../Frontend/app/api/v1/citizen/account/route";
import { setSupabaseAdminForTest } from "../../Backend/lib/db/supabase";

test("account actions require verified identities, valid home pairs and explicit consent", async () => {
  const old = process.env.NIVARAN_ENABLE_TEST_DB_HOOK;
  process.env.NIVARAN_ENABLE_TEST_DB_HOOK = "true";
  const calls: unknown[] = [];
  const db = {
    auth: {
      getUser: async (token: string) => ({
        data: { user: {
          id: "signed-in", email_confirmed_at: "confirmed",
          user_metadata: { provider: "google", reviewer: true },
          identities: [{ provider: "google", identity_data: { email_verified: token === "valid" } }],
        } },
      }),
    },
    rpc: async (name: string, args: unknown) => {
      calls.push([name, args]);
      return { data: { state: "none", queue: [] } };
    },
  };
  setSupabaseAdminForTest(db as unknown as SupabaseClient);
  const send = (input: object, token = "valid") => POST(new Request("https://example.test/api/v1/citizen/account", {
    method:"POST", headers: { authorization: "Bearer " + token }, body: JSON.stringify(input),
  }));
  try {
    const home = { taluka: "Nanded", locality: "CIDCO" };
    const profile = { op: "profile", name: "Resident",surname:"Test",avatar:null,address:"Example street",phone:"9000000000", ...home };
    assert.equal((await send(profile, "unverified")).status, 401);
    assert.equal((await send({ ...profile, owner: "other" })).status, 400);
    assert.equal((await send({ ...profile, state: "verified" })).status, 400);
    assert.equal((await send({ ...profile, taluka: "Loha" })).status, 400);
    assert.equal((await send({ ...home, op: "apply", consent: false })).status, 400);
    assert.equal(calls.length, 0);
    const result = await send(profile);
    assert.equal(result.status, 200);
    assert.match(result.headers.get("cache-control")!, /no-store/);
    assert.deepEqual(calls,[["citizen_account", { p_actor: "signed-in", p_input: profile }]]);
  } finally {
    setSupabaseAdminForTest(null);
    if (old === undefined) delete process.env.NIVARAN_ENABLE_TEST_DB_HOOK;
    else process.env.NIVARAN_ENABLE_TEST_DB_HOOK = old;
  }
});
