import test from "node:test";
import assert from "node:assert/strict";
import {createTestDb,applyAllMigrations,insertDepartment,insertGrievance} from "./pg-harness";

test("scheduled escalation is proactive, repeat-safe and isolated per confirmed receipt",async t=>{
 const db=await createTestDb(); t.after(()=>db.close());
 await applyAllMigrations(db);
 await insertDepartment(db,{department_id:"D001"});
 const ids=[];
 for(const link of ["CONFIRMED","CONFIRMED","CANDIDATE","CONFIRMED"]){
   const id=await insertGrievance(db,{departmentId:"D001",workflowStage:"HUMAN_ASSIGNED",slaDays:5,sensitive:ids.length===3});
   ids.push(id);
   await db.exec("insert into incident_groups(incident_id) values('INC-00001') on conflict do nothing");
   await db.query("insert into incident_members(incident_id,grievance_id,score_total,link_status) values ('INC-00001',$1,1,$2)",[id,link]);
 }
 await db.query("update grievances set due_at=now()+interval '20 hours',decision_evidence=$2 where grievance_id=$1",[ids[0],JSON.stringify({recurrence:4})]);
 const sweep=async()=> (await db.query("select monitor_deadlines() as count")).rows[0];
 assert.deepEqual(await sweep(),{count:2});
 assert.deepEqual(await sweep(),{count:0});
 assert.deepEqual((await db.query<{report:string}>("select distinct report from receipt_updates order by report")).rows.map(r=>r.report),ids.slice(0,2));
 assert.deepEqual((await db.query("select receipt_activity($1,'wrong') as result",[ids[1]])).rows,[{result:[]}]);
 assert.deepEqual((await db.query<{event_type:string}>("select event_type from notification_outbox order by event_type")).rows.map(x=>x.event_type),["RECURRENCE_REVIEW","SLA_SUPERVISOR"]);
});
