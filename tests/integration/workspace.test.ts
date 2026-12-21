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
  const residentId=randomUUID();
  await assert.rejects(rpc(owner,"demo_intake",{residentId,key:randomUUID(),category:"C003",description:"Test water leak"}),{code:"23514"});
  const profile={op:"profile",name:"Sample",surname:"Resident",taluka:"Nanded",locality:"New village",address:"Private house",phone:"9000000000"};
  await db.query("select citizen_account($1,$2)",[residentId,JSON.stringify(profile)]);
  const input = {
    residentId,attachments:[{src:"private",share:false},{src:"work",share:true}],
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
  assert.deepEqual(evidence.attachments,["private","work"]);
  assert.match(JSON.stringify(inbox),/Sample Resident/);
  assert.doesNotMatch(JSON.stringify(inbox),/Private house|9000000000/);
  const other=await login("Inspector");
  assert.doesNotMatch(JSON.stringify(await rpc(other,"list",{})),/Sample Resident/);
  assert.deepEqual((await rpc(other,"site_view",{report})).attachments,["work"]);
  const restricted=await rpc(digest(randomUUID()),"demo_intake",{...input,protect:true,key:randomUUID()});
  assert.equal((await db.query("select report from case_intake_private where report=$1",[restricted.report])).rows.length,0);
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
  assert.doesNotMatch(JSON.stringify(await rpc(crew,"list",{})),/Sample Resident/);
  assert.deepEqual((await rpc(crew,"site_view",{report})).attachments,["work"]);
  await act(crew, "START");
  await assert.rejects(act(crew,"SUBMIT",{exception:"attempted bypass"}),{code:"23514"});
  for (const kind of ["before", "after"])
    await act(crew, "PHOTO", { kind, image: kind, checksum: digest(kind), capturedAt });
  await act(crew, "SUBMIT",{clip:"video"});
  assert.deepEqual((await rpc(lead,"site_view",{report})).clips,["video"]);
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
