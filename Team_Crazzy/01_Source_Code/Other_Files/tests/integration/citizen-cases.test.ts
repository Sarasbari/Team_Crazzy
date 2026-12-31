import test from "node:test";
import assert from "node:assert/strict";
import { createTestDb, applyAllMigrations, insertGrievance } from "./pg-harness";

test("private receipt links have one owner, recheck protection and deny browser roles", async () => {
  const db = await createTestDb();
  try {
    await applyAllMigrations(db);
    await applyAllMigrations(db);
    const id = await insertGrievance(db);
    const a = "11111111-1111-1111-1111-111111111111";
    const b = "22222222-2222-2222-2222-222222222222";
    const hash = "a".repeat(64);
    const save = async (owner: string, proof = hash) =>
      (await db.query("select save_citizen_case($1,$2,$3) as ok", [owner,id,proof])).rows[0];
    const list = async (owner: string) =>
      (await db.query("select * from list_citizen_cases($1,null)", [owner])).rows;
    await db.query("update grievances set receipt_hash=$1, workflow_stage='REVIEW_PENDING' where grievance_id=$2",[hash,id]);
    assert.deepEqual(await save(a,"wrong"),{ok:false});
    assert.deepEqual(await save(a),{ok:true});
    assert.deepEqual(await save(a),{ok:true});
    assert.deepEqual(await save(b),{ok:false});
    assert.deepEqual(await list(b),[]);
    assert.equal((await list(a)).length,1);
    await db.query("update grievances set sensitive=true where grievance_id=$1",[id]);
    assert.deepEqual(await list(a),[]);
    assert.deepEqual(await save(a),{ok:false});
    for (const role of ["anon","authenticated"]) {
      await db.exec("set role " + role);
      await assert.rejects(list(a),/permission denied/);
      await assert.rejects(save(a),/permission denied/);
      await assert.rejects(db.exec("select * from citizen_cases"),/permission denied/);
      await db.exec("reset role");
    }
  } finally {
    await db.close();
  }
});
