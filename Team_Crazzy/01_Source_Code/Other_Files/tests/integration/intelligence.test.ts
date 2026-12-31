import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createTestDb,applyAllMigrations,insertDepartment,insertCategory,insertGrievance} from "./pg-harness";
import type {Snapshot} from "../../../Backend/lib/intelligence";

test("M5 verifies sources, private ownership, imports, event leases and suppression",async()=>{
  const db=await createTestDb();
  try{
    await applyAllMigrations(db);
    const staff=randomUUID(),owner=randomUUID(),other=randomUUID(),id=randomUUID();
    const area={taluka:"Nanded",locality:"CIDCO"};
    const call=async<T=unknown>(actor:string|null,op:string,args={})=>
      (await db.query<{v:T}>("select civic_intelligence($1,$2) v",[actor,{op,...area,...args}])).rows[0]!.v;
    const board=async(op:string,args={})=>db.query("select village_board($1,$2)",[staff,{op,...area,...args}]);
    await db.query("insert into village_grants values($1,'Nanded','CIDCO','publish','Water office',now()+interval '1 day')",[staff]);
    const content={title:"Pipe work",body:"Survey",source:"https://example.invalid/project",milestone:"Survey",department:"Water",lang:"en"};
    await db.query("insert into civic_project_register(id,taluka,locality,content,verified_by,valid_until) values($1,'Nanded','CIDCO',$2,$3,now()+interval '1 day')",[id,content,owner]);
    assert.equal(await call(owner,"register"),null);
    assert.equal(await call(staff,"import",{id,content:{...content,title:"Wrong"}}),null);
    assert.ok(await call(staff,"import",{id,content}));
    assert.deepEqual(await call(staff,"register"),[]);
    assert.deepEqual((await call<Snapshot>(null,"sources")).notices,[]);
    const notice=randomUUID();
    await board("create",{id:notice,kind:"notice",starts:new Date(Date.now()-10000),ends:new Date(Date.now()+3600000),
      content:{title:"Water",body:"Interruption",lang:"en",urgent:true,topic:"emergency"}});
    await board("publish",{id:notice,screened:true,version:1});
    assert.equal((await call<Snapshot>(null,"sources")).notices.length,1);
    assert.deepEqual((await call<Snapshot>(null,"sources",{locality:"Taroda"})).notices,[]);
    const prefs={weekly:false,nearby:false,urgent:true,desktop:true};
    await call(owner,"preferences",prefs);
    assert.deepEqual(await call(other,"inbox"),[]);
    const claim=()=>call<{key:string;lease:string}>(owner,"claim");
    const first=await claim();
    assert.match(first.key,/^urgent/);
    const ready=()=>call(owner,"ready",{lease:first.lease});
    assert.deepEqual(await ready(),{ready:true});
    await call(owner,"preferences",{...prefs,urgent:false});
    assert.deepEqual(await ready(),{ready:false});
    await call(owner,"preferences",prefs);
    assert.deepEqual(await claim(),{});
    for(let attempt=1;attempt<=3;attempt++){
      const job=attempt===1?first:await claim();
      assert.ok(job.lease);
      await call(owner,"ack",{lease:job.lease,result:"retry"});
      assert.deepEqual(await claim(),{});
      await db.exec("update civic_delivery set next_try=now()-interval '1 minute'");
    }
    const inbox=()=>call<{failed:boolean;read:boolean}[]>(owner,"inbox");
    assert.equal((await inbox())[0]!.failed,true);
    await call(owner,"seen",{key:first.key});
    assert.equal((await inbox())[0]!.read,true);
    await call(other,"preferences",prefs);
    const sent=await call<{lease:string}>(other,"claim");
    await call(other,"ack",{lease:sent.lease,result:"sent"});
    await db.exec("update civic_delivery set next_try=now()-interval '1 hour'");
    assert.deepEqual(await call(other,"claim"),{});
    await board("cancel",{id:notice,version:2,reason:"Withdrawn"});
    assert.deepEqual(await inbox(),[]);
    await insertDepartment(db,{department_id:"D002"});
    await insertCategory(db,{category_id:"C003",responsible_department_id:"D002"});
    await db.exec("insert into issue_policy values('C003','public')");
    const receipt=await insertGrievance(db,{...area,categoryId:"C003",departmentId:"D002",workflowStage:"HUMAN_ASSIGNED"});
    await db.query("insert into citizen_cases(grievance_id,citizen_id) values($1,$2)",[receipt,owner]);
    assert.ok(await call(owner,"receipt",{receipt}));
    assert.equal(await call(other,"receipt",{receipt}),null);
    assert.equal(await call(null,"receipt",{receipt}),null);
    await db.query("insert into issue_publications(grievance_id,owner_id,audience,revision,decision,decided_at,reviewer) select grievance_id,citizen_id,'public',revision,'release',now(),$1 from issue_candidates where grievance_id=$2",[staff,receipt]);
    const trends=async()=>(await call<Snapshot>(null,"summary")).trends;
    assert.equal((await trends()).current,1);
    assert.deepEqual((await trends()).backlog,[]);
    assert.equal((await trends()).disputed,null);
    await db.exec("update issue_publications set decided_at=now()-interval '9 days'");
    assert.equal((await trends()).previous,1);
    await db.exec("insert into discovery_threshold values(true,3) on conflict(pilot) do update set minimum=3");
    for(let i=0;i<2;i++){
      const another=await insertGrievance(db,{...area,categoryId:"C003",departmentId:"D002",workflowStage:"HUMAN_ASSIGNED"});
      await db.query("insert into citizen_cases(grievance_id,citizen_id) values($1,$2)",[another,owner]);
      await db.query("insert into issue_publications(grievance_id,owner_id,audience,revision,decision,decided_at,reviewer) select grievance_id,citizen_id,'public',revision,'release',now(),$1 from issue_candidates where grievance_id=$2",[staff,another]);
    }
    assert.equal((await trends()).backlog[0]?.active,3);
    await db.query("insert into discovery_preferences values($1,false,true)",[owner]);
    await call(owner,"preferences",{...prefs,nearby:true,weekly:true});
    await board("publish",{id,version:1,screened:true});
    const check=await db.query<{eligible:boolean}>("select desktop=(extract(hour from now() at time zone 'Asia/Kolkata') between 8 and 21) eligible from civic_events($1) where kind='notice'",[owner]);
    assert.equal(check.rows[0]?.eligible,true);
    await db.exec("update grievances set sensitive=true");
    assert.equal((await trends()).total,0);
    assert.equal(await call(owner,"receipt",{receipt}),null);
    for(const role of ["anon","authenticated"]){
      await db.exec("set role "+role);
      await assert.rejects(call(owner,"inbox"),/permission denied/);
      await assert.rejects(db.exec("select * from civic_project_register"),/permission denied/);
      await db.exec("reset role");
    }
  }finally{await db.close();}
});
