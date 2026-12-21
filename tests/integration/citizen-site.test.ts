import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { digest } from "@/lib/auth/receipt";
import { resolutionFixture } from "./resolution-fixture";

test("citizen site consent, restricted referrals, scoped photos and worker removal", async (t) => {
  const { members, codes, db, rpc } = await resolutionFixture();
  t.after(async () => db.close());
  const member = (name: string) => members.find((m) => m.person === name)!;
  async function login(person: string) {
    const id = member(person).id,
      session = digest(randomUUID());
    await rpc(digest(codes[id]!), "login", { member: id, session });
    return session;
  }
  const owner = digest(randomUUID()),
    officer = await login("Mira"),
    lead = await login("Lead D002");
  const water = await login("Crew D002"),
    other = await login("Lead D003"),
    admin = await login("Dev");
  const siteProof = {
    photo: "sample",
    landmark: "East gate",
    source: "device",
    latitude: 19.153894123,
    longitude: 77.300123456,
    accuracy: 6.375,
    consent: true,
  };
  const input = { description: "Leaking pipe", category: "C003", siteProof };
  await assert.rejects(
    rpc(owner, "demo_intake", {
      ...input,
      key: randomUUID(),
      siteProof: { ...siteProof, consent: false },
    }),
    { code: "42501" },
  );
  const restricted = await rpc(owner, "demo_intake", {
    ...input,
    protect: true,
    key: randomUUID(),
  });
  assert.equal(restricted.siteSaved, false);
  await assert.rejects(rpc(officer, "site_view", { report: restricted.report }), { code: "42501" });
  const { report } = await rpc(owner, "demo_intake", { ...input, key: randomUUID() });
  const view = (session: string) => rpc(session, "site_view", { report });
  const evidence = await view(officer);
  for (const field of ["landmark", "photo", "latitude", "longitude", "accuracy", "source"] as const)
    assert.equal(evidence[field], siteProof[field]);
  const inbox = await rpc(officer, "list", {});
  assert.ok(
    (inbox.cases as { report: string; hasSite: boolean }[]).some(
      (c) => c.report === report && c.hasSite,
    ),
  );
  for (const session of [lead, water, other, admin, owner]) await assert.rejects(view(session));
  for (const session of [admin, officer, other]) {
    const queue = await rpc(session, "list", {});
    assert.ok(!JSON.stringify(queue).includes("East gate"));
  }
  const act = (who: string, action: string, revision: number, params = {}) =>
    rpc(who, "command", { report, revision, key: randomUUID(), action, ...params });
  await act(officer, "ASSIGN", 0);
  assert.equal((await view(lead)).latitude, siteProof.latitude);
  await assert.rejects(view(other));
  await act(lead, "ACCEPT", 1);
  await act(lead, "ALLOCATE", 2, { worker: member("Crew D002").id });
  assert.equal((await view(water)).photo, "sample");
  await act(water, "START", 3);
  await assert.rejects(act(water,"SUBMIT",4,{note:"Pipe fixed"}),{code:"23514"});
  await act(water,"PHOTO",4,{kind:"before",image:"before",checksum:"before"});
  await act(water,"PHOTO",5,{kind:"after",image:"after",checksum:"after"});
  await act(water,"SUBMIT",6,{note:"Pipe fixed"});
  await act(lead, "QUALITY_OK", 7);
  await assert.rejects(view(water));
  assert.ok(!JSON.stringify(await rpc(owner, "track", { report })).includes("East gate"));
  assert.equal((await db.query("select * from resolution_site_reports")).rows.length, 1);
});
