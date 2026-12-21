import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { applyAllMigrations, createTestDb } from "./pg-harness";

test("residence checks require an independent scoped reviewer and current home", async () => {
  const db = await createTestDb();
  try {
    await applyAllMigrations(db);
    await applyAllMigrations(db);
    const citizen = randomUUID(), reviewer = randomUUID(), outsider = randomUUID();
    const call = async (actor: string, input: object) => {
      const result = await db.query<{result: {state:string; reference:string; queue: unknown[]}}>(
        "select citizen_account($1,$2) as result",[actor,JSON.stringify(input)]);
      return result.rows[0]!.result;
    };
    const read = {op:"read"};
    const home = {taluka:"Nanded", locality:"CIDCO"};
    const apply = {op:"apply", ...home, consent:true};
    await db.query("insert into residence_reviewers values ($1,'Nanded',now()+interval '1 day'),($2,'Nanded',now()+interval '1 day'),($3,'Loha',now()+interval '1 day')",[citizen,reviewer,outsider]);
    await assert.rejects(call(citizen, apply));
    await call(citizen,{op:"profile",name:"Resident",...home});
    const pending = await call(citizen,apply);
    assert.equal(pending.state,"pending");
    await assert.rejects(call(citizen,apply));
    assert.equal((await call(outsider,read)).queue.length,0);
    assert.equal((await call(reviewer,read)).queue.length,1);
    const approve = {op:"review",id:pending.reference,decision:"verified",reason:"Office visit"};
    await assert.rejects(call(citizen,approve));
    await assert.rejects(call(outsider,approve));
    await call(reviewer,approve);
    await assert.rejects(call(reviewer,approve));
    assert.equal((await call(citizen,read)).state,"verified");
    await call(reviewer,{...approve,decision:"revoked"});
    assert.equal((await call(citizen,read)).state,"revoked");
    const retry = await call(citizen,apply);
    await call(reviewer,{...approve,id:retry.reference,decision:"rejected"});
    assert.equal((await call(citizen,read)).state,"rejected");
    const renewal = await call(citizen,apply);
    await call(reviewer,{...approve,id:renewal.reference});
    await db.exec("update residence_requests set expires=now()-interval '1 day' where state='verified'");
    assert.equal((await call(citizen,read)).state,"expired");
    const moved = await call(citizen,apply);
    await call(citizen,{op:"profile",name:"Resident",...home,locality:"Taroda"});
    await assert.rejects(call(reviewer,{...approve,id:moved.reference}));
    assert.equal((await call(citizen,read)).state,"none");
    assert.ok((await db.query("select * from residence_events")).rows.length >= 9);
    for (const role of ["anon","authenticated"]) {
      await db.exec("set role " + role);
      await assert.rejects(call(citizen,read),/permission denied/);
      await assert.rejects(db.exec("select * from citizen_profiles"),/permission denied/);
      await db.exec("reset role");
    }
  } finally { await db.close(); }
});
