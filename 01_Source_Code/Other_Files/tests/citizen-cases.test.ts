import test from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { GET, POST } from "../../Frontend/app/api/v1/citizen/cases/route";
import { setSupabaseAdminForTest } from "../../Backend/lib/db/supabase";
import { digest } from "../../Backend/lib/auth/receipt";

test("citizen routes derive ownership from a verified phone and return bounded summaries", async () => {
  const previous = process.env.NIVARAN_ENABLE_TEST_DB_HOOK;
  process.env.NIVARAN_ENABLE_TEST_DB_HOOK = "true";
  const calls: unknown[] = [];
  const code = "a".repeat(64);
  const user = { id: "owner", phone: "test", phone_confirmed_at: "confirmed" };
  const client = {
    auth: {
      getUser: async (token: string) => ({
        data: { user: token === "verified" ? user : { ...user, phone_confirmed_at: null } },
      }),
    },
    rpc: async (name: string, args: unknown) => {
      calls.push([name, args]);
      return { data: name === "save_citizen_case" ? true : Array.from({ length: 21 }, (_, i) => ({
        case_id: "GRV-" + (90000 - i), case_status: "Submitted", filed: "2026-12-19",
        complaint_text: "private",
      })) };
    },
  };
  setSupabaseAdminForTest(client as unknown as SupabaseClient);
  try {
    const url = "https://example.test/api/v1/citizen/cases?owner=someone-else";
    const headers = { authorization: "Bearer verified" };
    assert.equal((await GET(new Request(url))).status, 401);
    assert.equal((await GET(new Request(url, { headers: { authorization: "Bearer unverified" } }))).status, 401);
    assert.equal((await POST(new Request(url, { method: "POST", headers }))).status, 400);
    assert.equal(calls.length, 0);
    const response = await GET(new Request(url, { headers }));
    assert.match(response.headers.get("cache-control")!, /no-store/);
    const page = await response.json();
    assert.equal(page.items.length, 20);
    assert.equal(page.next, "GRV-89981");
    assert.deepEqual(page.items[0], { id: "GRV-90000", status: "Submitted", filed: "2026-12-19" });
    const saved = await POST(new Request(url, {
      method: "POST",
      headers: { ...headers, "x-receipt-token": code, "x-grievance-id": "GRV-90000" },
    }));
    assert.equal(saved.status, 200);
    assert.deepEqual(calls, [
      ["list_citizen_cases", { p_owner: "owner", p_after: null }],
      ["save_citizen_case", { p_owner: "owner", p_case: "GRV-90000", p_digest: digest(code) }],
    ]);
  } finally {
    setSupabaseAdminForTest(null);
    if (previous === undefined) delete process.env.NIVARAN_ENABLE_TEST_DB_HOOK;
    else process.env.NIVARAN_ENABLE_TEST_DB_HOOK = previous;
  }
});
