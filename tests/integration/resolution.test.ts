import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { digest } from "@/lib/auth/receipt";
import { resolutionFixture } from "./resolution-fixture";
import { categories } from "./cleanup-fixture";
import { grantSupabasePrivileges } from "./pg-harness";

test("all 30 policies, human handoff, citizen ownership, appeals and departmental boundaries", async (t) => {
  const { db, rpc, members, codes } = await resolutionFixture();
  t.after(async () => db.close());
  const member = (name: string) => members.find((a) => a.person === name)!;
  const sessions: Record<string, string> = {};
  for (const a of members) {
    const session = digest(randomUUID());
    sessions[a.person] = session;
    await rpc(digest(codes[a.id]!), "login", { member: a.id, session });
  }
  const officer = sessions.Mira!,
    admin = sessions.Dev!;
  const owner = digest(randomUUID());
  for (const category of categories) {
    const dept = category.responsible_department_id;
    const lead = sessions["Lead " + dept]!,
      worker = sessions["Crew " + dept]!;
    const { report } = await rpc(owner, "demo_intake", {
      key: randomUUID(),
      description: "Local test only",
      category: category.category_id,
    });
    let revision = 0;
    async function act(token: string, action: string, extra: Record<string, unknown> = {}) {
      const payload = {
        report,
        key: randomUUID(),
        revision,
        action,
        note: "Tested work reference",
        ...extra,
      };
      const result = await rpc(token, token === owner ? "respond" : "command", payload);
      assert.equal(result.revision, ++revision);
      if (action === "ASSIGN") assert.deepEqual(await rpc(token, "command", payload), result);
    }
    await assert.rejects(rpc(admin, "track", { report }), { code: "42501" });
    await act(officer, "ASSIGN");
    const inbox = await rpc(lead, "list", {});
    assert.ok(JSON.stringify(inbox.cases).includes(String(report)));
    const other = sessions[dept === "D003" ? "Lead D002" : "Lead D003"]!;
    await assert.rejects(
      rpc(other, "command", { report, revision, key: randomUUID(), action: "ACCEPT" }),
      { code: "42501" },
    );
    await assert.rejects(
      db.query("update grievances set status='Closed' where grievance_id=$1", [report]),
      { code: "23514" },
    );
    await act(lead, "ACCEPT");
    await act(lead, "ALLOCATE", {
      worker: member("Crew " + dept).id,
      site: "Rear",
      relation: "NEW",
    });
    await act(worker, "START");
    if(!category.sensitive&&!category.identity_hiding&&/^C0(01|02|03|06|07|08|09|10|11|12|16|20|21|23|27)$/.test(category.category_id)){
      for(const kind of ["before","after"])await act(worker,"PHOTO",{kind,image:kind,checksum:kind});
      await act(worker,"SUBMIT");
    }else await act(worker,"SUBMIT",{exception:"No physical evidence permitted or applicable"});
    await act(lead, "QUALITY_OK");
    await act(officer, "VERIFY");
    await act(owner, "READ");
    await act(owner, "CONFIRM");
    const tracked = await rpc(owner, "track", { report });
    assert.equal(tracked.status, "Closed");
    assert.equal(tracked.days, category.sla_days);
    assert.equal(tracked.protected, category.sensitive);
    assert.equal(tracked.department, category.sensitive ? null : dept);
    if (category.category_id === "C003") {
      await act(owner, "APPEAL");
      await act(officer, "REWORK");
      assert.equal((await rpc(owner, "track", { report })).status, "In Progress");
    }
  }
  assert.equal((await rpc(admin, "list", {})).total, 30);
  await rpc(admin, "admin", { action: "PROPOSE", hours: 96 });
  await assert.rejects(rpc(admin, "admin", { action: "PUBLISH", hours: 96 }), { code: "23514" });
  await rpc(sessions.Asha!, "admin", { action: "PUBLISH", hours: 96 });
  await rpc(admin, "admin", { action: "REVOKE", member: member("Crew D003").id });
  await assert.rejects(rpc(sessions["Crew D003"]!, "list", {}), { code: "P0002" });
  await grantSupabasePrivileges(db);
  await db.exec("set role anon");
  assert.equal((await db.query("select * from resolution_members")).rows.length, 0);
  await assert.rejects(rpc(officer, "list", {}), { code: "42501" });
});
