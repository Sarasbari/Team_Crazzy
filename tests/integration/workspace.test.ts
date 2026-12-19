import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { digest } from "@/lib/auth/receipt";
import { resolutionFixture } from "./resolution-fixture";

test("intake through photo review, confirmation and reopening with scoped evidence", async (t) => {
  const { members, codes, rpc, db } = await resolutionFixture();
  t.after(() => db.close());
  async function login(person: string) {
    const id = members.find((m) => m.person === person)!.id,
      token = digest(randomUUID());
    await rpc(digest(codes[id]!), "login", { member: id, session: token });
    return token;
  }
  const officer = await login("Mira"),
    lead = await login("Lead D002"),
    crew = await login("Crew D002"),
    admin = await login("Dev");
  const owner = digest(randomUUID()),
    capturedAt = new Date().toISOString();
  const input = {
    category: "C003",
    description: "Broken water main near east gate",
    siteProof: { consent: true, latitude: 19.14, longitude: 77.31, source: "device", capturedAt },
  };
  const { report } = await rpc(owner, "demo_intake", { ...input, key: randomUUID() });
  await rpc(digest(randomUUID()), "demo_intake", { ...input, key: randomUUID() });
  const inbox = await rpc(officer, "list", {});
  assert.equal((inbox.hotspots as unknown[]).length, 1);
  assert.equal((inbox.cases as { nearby: unknown[] }[])[0]!.nearby.length, 1);
  const evidence = await rpc(officer, "site_view", { report });
  assert.equal(Date.parse(String(evidence.capturedAt)), Date.parse(capturedAt));
  const act = async (auth: string, action: string, params = {}) => {
    const { revision } = await rpc(owner, "track", { report });
    return rpc(auth, auth === owner ? "respond" : "command", {
      report,
      key: randomUUID(),
      revision,
      action,
      note: "Pipe repair inspected at site",
      ...params,
    });
  };
  await act(officer, "ASSIGN", { department: "D002" });
  await act(lead, "ACCEPT");
  const worker = members.find((m) => m.person === "Crew D002")!.id;
  await act(lead, "ALLOCATE", { worker });
  assert.equal(((await rpc(lead, "list", {})).loads as Record<string, number>)[worker], 1);
  await act(crew, "START");
  for (const kind of ["before", "after"])
    await act(crew, "PHOTO", { kind, image: kind, checksum: digest(kind), capturedAt });
  await act(crew, "SUBMIT");
  await act(lead, "QUALITY_OK");
  const ids = (await db.query<{ id: string }>("select id from resolution_proof")).rows.map(
    (p) => p.id,
  );
  await assert.rejects(act(officer, "VERIFY", { release: ids }));
  for (const image of ids) await rpc(officer, "image", { report, image });
  await act(officer, "VERIFY", { release: ids });
  await assert.rejects(rpc(digest(randomUUID()), "comparison", { report }));
  assert.equal(((await rpc(owner, "comparison", { report })).photos as unknown[]).length, 2);
  await act(owner, "READ");
  await act(owner, "CONFIRM");
  assert.equal((await rpc(owner, "track", { report })).stage, "CLOSED");
  const audit = await rpc(admin, "list", {});
  assert.ok((audit.access as unknown[]).length >= 6);
  assert.ok(audit.performance);
  await act(owner, "APPEAL");
  await assert.rejects(rpc(owner, "comparison", { report }));
  await act(officer, "REWORK");
  assert.equal((await rpc(owner, "track", { report })).stage, "ACKNOWLEDGED");
});
