/** An officer corrects a wrong category while routing; crews read the instructions and rework reason. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

import { digest } from "@/lib/auth/receipt";
import { resolutionFixture } from "./resolution-fixture";

interface Case {
  report: string;
  category: string;
  revision: number;
  stage: string;
  instructions?: { action: string; note: string }[];
}

test("category correction and instructions that reach the field worker", async (t) => {
  const { db, members, codes, rpc } = await resolutionFixture();
  t.after(() => db.close());
  const login = async (person: string) => {
    const id = members.find((m) => m.person === person)!.id;
    const session = digest(randomUUID());
    await rpc(digest(codes[id]!), "login", { member: id, session });
    return session;
  };
  const officer = await login("Mira");
  const lead = await login("Lead D002");
  const crew = await login("Crew D002");

  const residentId = randomUUID();
  const profile = { op: "profile", name: "Sample", surname: "Resident", taluka: "Nanded", locality: "New village", address: "Private house", phone: "9000000000" };
  await db.query("select citizen_account($1,$2)", [residentId, JSON.stringify(profile)]);
  const { report } = await rpc(digest(randomUUID()), "demo_intake", { residentId, key: randomUUID(), category: "C027", description: "Water main broken and the road is under water" });
  const rid = String(report);
  const row = async (auth: string) =>
    ((await rpc(auth, "list", { filter: "all", offset: 0, limit: 25, search: rid })).cases as Case[])[0]!;
  const act = async (auth: string, action: string, extra: Record<string, unknown> = {}) =>
    rpc(auth, "command", { report: rid, key: randomUUID(), revision: (await row(auth)).revision, action, ...extra });

  const fix = { category: "C003", department: "D002" };
  await assert.rejects(act(officer, "ASSIGN", fix), "a correction needs a reason");
  await assert.rejects(act(officer, "ASSIGN", { category: "C017", department: "D017", note: "Protected" }), "protected categories are out of reach");
  await assert.rejects(act(lead, "ASSIGN", { ...fix, note: "Not an officer" }));
  assert.equal((await row(officer)).category, "C027");

  await act(officer, "ASSIGN", { ...fix, note: "Pipe fault, not storm damage" });
  assert.equal((await row(officer)).category, "C003");
  const saved = await db.query<{ ok: boolean; days: number }>(
    `select g.subcategory=m.subcategory and g.category=m.category as ok, g.sla_days days
     from grievances g join category_master m on m.category_id=g.category_id where grievance_id=$1`,
    [rid],
  );
  assert.equal(saved.rows[0]!.ok, true);

  await act(lead, "ACCEPT");
  const worker = members.find((m) => m.person === "Crew D002")!.id;
  await act(lead, "ALLOCATE", { worker });
  assert.deepEqual((await row(crew)).instructions!.map((i) => [i.action, i.note]), [["ASSIGN", "Pipe fault, not storm damage"]]);

  // A rework reason survives the department allocating again without a note.
  await act(crew, "START");
  await db.query(
    `insert into resolution_proof(job,uploader,kind,image,checksum)
     select job,$2,kind,'x',repeat(n,64) from resolution_cases, (values('before','a'),('after','b')) p(kind,n) where report=$1`,
    [rid, worker],
  );
  await act(crew, "SUBMIT", { note: "Joint replaced" });
  await act(officer, "REWORK", { note: "After photo shows the leak" });
  await act(lead, "ALLOCATE", { worker });
  assert.deepEqual((await row(crew)).instructions![0], { ...(await row(crew)).instructions![0]!, action: "REWORK", note: "After photo shows the leak" });
});

test("disputed queue holds appeals, fresh work leads, receipt names each step", async (t) => {
  const { db, members, codes, rpc } = await resolutionFixture();
  t.after(() => db.close());
  const login = async (person: string) => {
    const id = members.find((m) => m.person === person)!.id;
    const session = digest(randomUUID());
    await rpc(digest(codes[id]!), "login", { member: id, session });
    return session;
  };
  const officer = await login("Mira");
  const lead = await login("Lead D002");
  const residentId = randomUUID();
  const profile = { op: "profile", name: "Sample", surname: "Resident", taluka: "Nanded", locality: "New village", address: "Private house", phone: "9000000000" };
  await db.query("select citizen_account($1,$2)", [residentId, JSON.stringify(profile)]);
  const file = async () => {
    const receipt = digest(randomUUID());
    const { report } = await rpc(receipt, "demo_intake", { residentId, key: randomUUID(), category: "C003", description: "Broken water main near the gate" });
    return { receipt, report: String(report) };
  };
  const list = async (auth: string, filter: string) =>
    ((await rpc(auth, "list", { filter, offset: 0, limit: 25, search: "" })).cases as Case[]).map((c) => c.report);
  const assign = async (report: string) => {
    const { revision } = ((await rpc(officer, "list", { filter: "all", offset: 0, limit: 25, search: report })).cases as Case[])[0]!;
    await rpc(officer, "command", { report, key: randomUUID(), revision, action: "ASSIGN", department: "D002" });
  };

  const older = await file();
  const newer = await file();
  await assign(older.report);
  await assign(newer.report);
  // The older due date led the queue while both handovers were recent.
  await db.query("update resolution_events set created=now()-interval '2 days' where report=$1", [older.report]);
  assert.deepEqual(await list(lead, "all"), [newer.report, older.report]);
  assert.deepEqual(await list(officer, "all"), [older.report, newer.report]);

  await db.query("begin");
  await db.query("select set_config('nivaran.resolution',$1,true)", [older.report]);
  await db.query("update resolution_cases set stage='APPEAL' where report=$1", [older.report]);
  await db.query("commit");
  assert.deepEqual(await list(officer, "DISPUTED"), [older.report]);

  const receipt = await rpc(newer.receipt, "track", { report: newer.report });
  assert.ok((receipt.timeline as { action?: string }[]).some((e) => e.action === "ASSIGN"));
});
