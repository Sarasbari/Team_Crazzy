import test from "node:test";
import assert from "node:assert/strict";
import {createTestDb, applyAllMigrations, insertDepartment, insertGrievance} from "./pg-harness";

test("review and field events enqueue only safe metadata, once on replay", async t=>{
  const db=await createTestDb();
  t.after(()=>db.close());
  await applyAllMigrations(db);
  await insertDepartment(db,{department_id:"D001"});
  const id=await insertGrievance(db,{departmentId:"D001",workflowStage:"HUMAN_ASSIGNED",text:"private complaint",identityHiding:true});
  for(const kind of ["GRIEVANCE_ESCALATED","GRIEVANCE_RESOLVED"]){
    for(let n=0;n<2;n++) await db.query("select review_case($1,$2,$2,$3,$4)",[id,kind,JSON.stringify({note:"private reason"}),JSON.stringify(kind.endsWith("RESOLVED")?{status:"Resolved"}:{})]);
  }
  for(const action of ["VERIFY","ESCALATE","APPEAL"]) await db.query("insert into resolution_events(district,report,actor,action,stage) values('Nanded',$1,'staff',$2,'VERIFY')",[id,action]);
  const {rows}=await db.query("select payload from notification_outbox where grievance_id=$1",[id]);
  assert.equal(rows.length,5);
  assert.doesNotMatch(JSON.stringify(rows),/private/);
});
