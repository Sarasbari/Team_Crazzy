/** The demo patterns, read through the database as an officer, and the officer's decision. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { digest } from "@/lib/auth/receipt";
import { analyzeHotspots, type HotspotReport } from "@/lib/engines/hotspots";
import { seedHotspotExamples } from "../../scripts/demo-hotspots";
import { resolutionFixture } from "./resolution-fixture";

interface Stored {
  reports: HotspotReport[];
  reviews: { key: string; decision: string; department: string | null; reason: string }[];
}

test("only the problem that came back is flagged, and an officer decides", async (t) => {
  const { db, members, codes, rpc } = await resolutionFixture();
  t.after(() => db.close());
  await seedHotspotExamples(db);
  const login = async (person: string) => {
    const id = members.find((m) => m.person === person)!.id;
    const session = digest(randomUUID());
    await rpc(digest(codes[id]!), "login", { member: id, session });
    return session;
  };
  const officer = await login("Mira");
  const check = async (auth: string, op: string, input: Record<string, unknown> = {}) =>
    (await db.query<{ result: Stored }>("select hotspot_check($1,$2,$3) result", [auth, op, JSON.stringify(input)])).rows[0]!.result;

  const today = new Date().toISOString().slice(0, 10);
  const { recurring, single } = analyzeHotspots((await check(officer, "list")).reports, today);
  assert.deepEqual(recurring.map((h) => h.locality), ["Ganesh Nagar"]);
  assert.deepEqual(recurring[0]!.incidents.map((i) => i.reports[0]!.report), ["GRV-90011", "GRV-90012", "GRV-90013"]);
  assert.deepEqual(single.map((h) => h.locality), ["Shivaji Chowk"]);
  assert.equal(single[0]!.incidents[0]!.reports.length, 5);

  const spot = recurring[0]!;
  const decision = {
    key: spot.key,
    reports: ["GRV-90011", "GRV-90012", "GRV-90013"],
    decision: "APPROVED",
    department: "D002",
    due: "2099-01-01",
    reason: "Check the pipe joints",
  };
  await assert.rejects(check(officer, "decide", { ...decision, due: "2000-01-01" }));
  await assert.rejects(check(await login("Lead D002"), "decide", decision));
  await check(officer, "decide", decision);
  // Deciding again changes nothing.
  const { reviews } = await check(officer, "decide", { ...decision, decision: "DISMISSED" });
  assert.deepEqual(reviews.map((r) => [r.decision, r.department]), [["APPROVED", "D002"]]);

  // A protected report is never compared, even for an officer with clearance.
  await db.query("begin");
  await db.query("select set_config('nivaran.resolution','GRV-90013',true)");
  await db.query("update grievances set sensitive=true where grievance_id='GRV-90013'");
  await db.query("commit");
  const ids = (await check(officer, "list")).reports.map((r) => r.report);
  assert.ok(!ids.includes("GRV-90013"));
});
