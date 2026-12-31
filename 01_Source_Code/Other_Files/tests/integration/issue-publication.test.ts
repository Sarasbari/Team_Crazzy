import test from "node:test";
import assert from "node:assert/strict";
import { createTestDb, applyAllMigrations, insertGrievance, insertCategory, insertDepartment } from "./pg-harness";

test("publication requires scoped review and rechecks the viewer, source and policy on every read", async () => {
  const db = await createTestDb();
  try {
    await applyAllMigrations(db);
    await applyAllMigrations(db);
    const owner = "11111111-1111-4111-8111-111111111111";
    const staff = "22222222-2222-4222-8222-222222222222";
    const viewer = "33333333-3333-4333-8333-333333333333";
    const call = async (actor: string | null, op: string, input = {}) =>
      (await db.query<{v: Record<string,string> | null}>("select publication_review($1,$2) v",
        [actor, {op,...input}])).rows[0]!.v;
    await insertDepartment(db,{department_id:"D002"});
    await insertCategory(db,{category_id:"C003", responsible_department_id:"D002"});
    const receipt = await insertGrievance(db,{text:"PRIVATE 9999999999", taluka:"Nanded",
      locality:"CIDCO", categoryId:"C003",departmentId:"D002",workflowStage:"HUMAN_ASSIGNED"});
    await db.query("insert into citizen_cases(grievance_id,citizen_id) values($1,$2)",[receipt,owner]);
    const preview = () => call(owner,"preview",{receipt});
    assert.equal(await preview(),null);
    await db.exec("insert into issue_policy values('C003','local')");
    assert.equal(await call(viewer,"preview",{receipt}),null);
    const card = await preview();
    assert.equal(card?.category,"C003");
    const consent = {receipt,revision:card!.revision,audience:"local",consent:true};
    assert.equal(await call(owner,"submit",{...consent,audience:"public"}),null);
    assert.equal(await call(owner,"submit",{...consent,consent:false}),null);
    const pending = await call(owner,"submit",consent);
    assert.deepEqual(await call(owner,"submit",consent),pending);
    const id = pending!.id;
    assert.ok(id);
    const discover = async <T = unknown>(actor:string|null, op:string, args={}) =>
      (await db.query<{v:T}>("select discovery($1,$2) v",[actor,{op,...args}])).rows[0]!.v;
    const feed = (actor:string|null) => discover<{cards:unknown[];subscriptions:unknown[];unread:number}>(actor,"feed");
    const inbox = () => discover<{event:string;seen:boolean;label:string}[]>(viewer,"inbox");
    const follow = (kind:string,target:string) => discover(viewer,"subscribe",{kind,target,enabled:true,alerts:true});
    const release = {id,screened:true};
    assert.equal(await call(staff,"release",release),null);
    for (const actor of [owner,staff]) await db.query(
      "insert into issue_reviewers values($1,'D002','Nanded',now()+interval '1 day')",[actor]);
    assert.deepEqual(await call(owner,"queue"),[]);
    assert.equal(await call(owner,"release",release),null);
    assert.equal(await call(staff,"release",{id}),null);
    const queue = JSON.stringify(await call(staff,"queue"));
    assert.ok(queue.includes(id) && !queue.includes(receipt) && !queue.includes(owner) && !queue.includes("PRIVATE"));
    assert.equal(await call(null,"read",{id}),null);
    assert.deepEqual(await call(staff,"release",release),{state:"release"});
    assert.equal(await call(null,"read",{id}),null);
    assert.equal(await call(viewer,"read",{id}),null);
    await db.query("insert into citizen_profiles values($1,'Test','Nanded','CIDCO')",[viewer]);
    await db.query("insert into residence_requests(applicant,taluka,locality,state,expires) values($1,'Nanded','CIDCO','verified',now()+interval '1 day')",[viewer]);
    assert.equal((await call(viewer,"read",{id}))?.id,id);
    assert.equal((await feed(viewer)).cards.length,1);
    assert.equal((await feed(null)).cards.length,0);
    await follow("issue",id);
    await follow("area","CIDCO");
    await follow("category","C003");
    await follow("issue",id);
    assert.equal((await feed(viewer)).subscriptions.length,3);
    await db.exec("update grievances set status='In Progress'");
    assert.equal((await call(viewer,"read",{id}))?.status,"In Progress");
    assert.equal((await inbox()).length,1);
    await discover(viewer,"preferences",{daily:true,quiet:false});
    assert.deepEqual(await inbox(),[]);
    await discover(viewer,"preferences",{daily:false,quiet:false});
    await db.query("insert into discovery_counts values($1,2,5)",[id]);
    assert.equal((await discover<{confirmations?:number}>(viewer,"detail",{id})).confirmations,undefined);
    await db.exec("insert into discovery_threshold(minimum) values(3)");
    const totals=await discover<{affected?:number;confirmations?:number}>(viewer,"detail",{id});
    assert.equal(totals.affected,undefined);
    assert.equal(totals.confirmations,5);
    await discover(viewer,"subscribe",{kind:"issue",target:id,enabled:true,alerts:false});
    assert.deepEqual(await inbox(),[]);
    await discover(viewer,"subscribe",{kind:"issue",target:id,enabled:true,alerts:true});
    assert.equal((await feed(viewer)).unread,1);
    assert.equal((await discover<{timeline:unknown[]}>(viewer,"detail",{id})).timeline.length,1);
    await discover(viewer,"seen",{event:(await inbox())[0]!.event});
    assert.equal((await feed(viewer)).unread,0);
    await db.exec("update residence_requests set expires=now()-interval '1 second'");
    assert.equal(await call(viewer,"read",{id}),null);
    assert.equal(await discover(viewer,"detail",{id}),null);
    assert.equal((await feed(viewer)).cards.length,0);
    assert.equal((await feed(viewer)).subscriptions.length,2);
    assert.deepEqual(await inbox(),[]);
    assert.equal(await call(viewer,"withdraw",{id}),null);
    await call(owner,"withdraw",{id});
    assert.equal(await call(owner,"submit",consent),null);
    await db.exec("update issue_policy set max_audience='public'");
    const publish = async () => {
      const next = await call(owner,"submit",{...consent,audience:"public",revision:(await preview())!.revision});
      const key = {id:next!.id};
      await call(staff,"release",{...key,screened:true});
      assert.deepEqual(Object.keys((await call(null,"read",key))!).sort(),
        ["audience","category","department","id","locality","published","status","taluka"]);
      return key;
    };
    const first = await publish();
    assert.equal((await inbox()).length,1);
    await call(owner,"withdraw",first);
    assert.equal(await call(null,"read",first),null);
    assert.deepEqual(await inbox(),[]);
    const second = await publish();
    assert.notEqual(first.id,second.id);
    await db.exec("update issue_policy set max_audience='local'");
    assert.equal(await call(null,"read",second),null);
    await db.exec("update issue_policy set max_audience='public'");
    assert.equal(await call(null,"read",second),null);
    await call(owner,"withdraw",second);
    const last = await publish();
    await db.exec("update grievances set sensitive=true");
    assert.equal(await call(null,"read",last),null);
    assert.equal((await preview())?.state,"stale");
    await call(owner,"withdraw",last);
    assert.equal(await preview(),null);
    for (const role of ["anon","authenticated"]) {
      await db.exec("set role "+role);
      await assert.rejects(call(null,"read",last),/permission denied/);
      await assert.rejects(feed(viewer),/permission denied/);
      await assert.rejects(db.exec("select * from issue_candidates"),/permission denied/);
      await db.exec("reset role");
    }
  } finally { await db.close(); }
});
