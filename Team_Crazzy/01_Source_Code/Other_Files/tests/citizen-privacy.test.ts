import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hideCitizen } from "../../Backend/lib/privacy/citizen";

const client = (result: { data: unknown; error: unknown }, seen: unknown[] = []) =>
  ({ rpc: async (name: string, args: unknown) => (seen.push([name, args]), result) }) as unknown as SupabaseClient;

test("server routes ask the database to clean each report's text", async () => {
  const seen: unknown[] = [];
  const items = [{ report: "GRV-00001", text: "raw" }];
  assert.deepEqual(await hideCitizen(client({ data: ["clean"], error: null }, seen), items), ["clean"]);
  assert.deepEqual(seen, [["citizen_safe_texts", { p_items: items }]]);
});

test("nothing to clean asks the database nothing", async () => {
  const seen: unknown[] = [];
  assert.deepEqual(await hideCitizen(client({ data: null, error: null }, seen), []), []);
  assert.equal(seen.length, 0);
});

test("raw words are never returned when cleaning fails", async () => {
  const items = [{ report: "GRV-00001", text: "raw" }];
  await assert.rejects(hideCitizen(client({ data: null, error: { code: "PGRST202" } }), items));
  await assert.rejects(hideCitizen(client({ data: [], error: null }), items));
});
