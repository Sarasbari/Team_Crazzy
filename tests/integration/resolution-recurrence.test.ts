import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { digest } from "@/lib/auth/receipt";
import { resolutionFixture } from "./resolution-fixture";

test("C007 across four independent owners, three physical orders, timed closure and reinspection", async (t) => {
  const { rpc, db, members, codes } = await resolutionFixture();
  t.after(async () => db.close());
  async function signIn(name: string) {
    const m = members.find((a) => a.person === name)!;
    const session = digest(randomUUID());
    await rpc(digest(codes[m.id]!), "login", { member: m.id, session });
    return { session, id: m.id };
  }
  const officer = await signIn("Mira"),
    lead = await signIn("Lead D003"),
    worker = await signIn("Crew D003");
  async function create(text: string, observed?: string) {
    const secret = digest(randomUUID());
    const { report } = await rpc(secret, "demo_intake", {
      key: randomUUID(),
      category: "C007",
      description: text,
      observed,
    });
    const track = () => rpc(secret, "track", { report });
    const act = async (
      user: { session: string } | null,
      action: string,
      params: Record<string, unknown> = {},
    ) =>
      rpc(user?.session ?? secret, user ? "command" : "respond", {
        key: randomUUID(),
        report,
        revision: (await track()).revision,
        action,
        note: "Verified reference",
        ...params,
      });
    await act(officer, "ASSIGN");
    await act(lead, "ACCEPT");
    const allocate = (site: string, relation: string) =>
      act(lead, "ALLOCATE", { site, relation, worker: worker.id });
    return { act, track, allocate, secret, report };
  }
  const a = await create("मागच्या जागेत कचरा आहे");
  await a.allocate("rear plot", "NEW");
  const b = await create("पीछे कचरा है");
  await assert.rejects(b.allocate("rear plot", "NEW"), { code: "23514" });
  await b.allocate("Rear Plot", "SHARE");
  const c = await create("Front entrance on the opposite side");
  await c.allocate("front", "NEW");
  const late = await create("Reported later but observed before clearance", "2025-01-01T00:00:00Z");
  await a.act(worker, "START");
  for(const kind of ["before","after"])await a.act(worker,"PHOTO",{kind,image:kind,checksum:kind});
  await a.act(worker, "SUBMIT");
  assert.equal((await b.track()).stage, "VERIFY");
  await a.act(officer, "VERIFY");
  await b.act(officer, "VERIFY");
  const inspector = await signIn("Inspector");
  const check = { hours: 48, outcome: "CLEAN" };
  assert.equal((await db.query("select * from resolution_checks")).rows.length, 2);
  await assert.rejects(a.act(inspector, "CHECK", check), { code: "23514" });
  await db.query("update resolution_checks set due=now()-interval '1 hour'");
  await assert.rejects(a.act(officer, "CHECK", check), { code: "23514" });
  await a.act(inspector, "CHECK", check);
  await assert.rejects(b.act(inspector, "CHECK", check), { code: "23514" });
  await b.act(inspector, "CHECK", { hours: 168, outcome: "UNKNOWN" });
  await assert.rejects(late.allocate("rear plot", "RECUR"), { code: "23514" });
  const d = await create("कचरा पुन्हा आला");
  await d.allocate("rear plot", "RECUR");
  assert.equal((await db.query("select * from resolution_orders")).rows.length, 3);
  assert.equal(
    (await db.query("select * from resolution_orders where predecessor is not null")).rows.length,
    1,
  );
  assert.equal(
    (await db.query("select * from resolution_messages where kind='WORK_ORDER'")).rows.length,
    3,
  );
  await assert.rejects(a.act(officer, "ADMIN_CLOSE"), { code: "23514" });
  assert.equal((await a.track()).stage,"CLOSED");
  // Exercise response windows for grandfathered cases.
  await db.exec("update resolution_cases set stage='RESPONSE',outcome=null,deadline=null,closed_at=null where stage='CLOSED'");
  await a.act(null, "READ");
  await b.act(null, "READ");
  await db.query(
    "update resolution_cases set delivered_at=now()-interval '25 hours' where report=$1",
    [a.report],
  );
  await a.track();
  await a.track();
  assert.equal(
    (await db.query("select * from resolution_messages where kind='REMINDER'")).rows.length,
    1,
  );
  await assert.rejects(a.act(officer, "ADMIN_CLOSE"), { code: "23514" });
  await db.query("update resolution_cases set deadline=now()-interval '1 hour' where report=$1", [
    a.report,
  ]);
  await a.act(officer, "ADMIN_CLOSE");
  await b.act(null, "DISPUTE");
  assert.equal((await d.track()).disputed, true);
  assert.equal((await a.track()).outcome, "ADMINISTRATIVE");
  assert.equal((await b.track()).stage, "DISPUTED");
  await assert.rejects(rpc(a.secret, "track", { report: b.report }), { code: "42501" });
});
