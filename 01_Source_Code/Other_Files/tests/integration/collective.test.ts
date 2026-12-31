import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {applyAllMigrations,createTestDb,insertCategory,insertDepartment,insertGrievance} from "./pg-harness";

test("M3 collective work keeps receipts independent, gates moderation and routes contested repairs",async()=>{
  const db=await createTestDb();
  try {
    await applyAllMigrations(db);
    await applyAllMigrations(db);
    const a=randomUUID(),b=randomUUID(),c=randomUUID(),mod=randomUUID(),appeals=randomUUID(),officer=randomUUID();
    await insertDepartment(db,{department_id:"D002"});
    await insertCategory(db,{category_id:"C003",responsible_department_id:"D002"});
    await db.exec("insert into issue_policy values('C003','public'); insert into discovery_threshold(minimum) values(3)");
    const file=async(owner:string)=>{
      const id=await insertGrievance(db,{taluka:"Nanded",locality:"CIDCO",categoryId:"C003",departmentId:"D002",workflowStage:"HUMAN_ASSIGNED"});
      await db.query("insert into citizen_cases(grievance_id,citizen_id) values($1,$2)",[id,owner]);
      return id;
    };
    const root=await file(a),child=await file(b);
    await db.query("insert into issue_publications(grievance_id,owner_id,audience,revision,decision,decided_at,reviewer) select grievance_id,$1,'public',revision,'release',now(),$2 from issue_candidates where grievance_id=$3",[a,officer,root]);
    const issue=(await db.query<{issue_id:string}>("select issue_id from issue_publications")).rows[0]!.issue_id;
    for(const [person,duty] of [[officer,"officer"],[mod,"moderator"],[appeals,"moderator"],[a,"moderator"]]){
      await db.query("insert into collective_staff values($1,'CIDCO','D002',$2,now()+interval '1 day')",[person,duty]);
    }
    const call=async<T=unknown>(actor:string|null,op:string,params={})=>
      (await db.query<{v:T}>("select collective($1,$2) v",[actor,{op,issue,request:randomUUID(),...params}])).rows[0]!.v;
    type Row={entry:string;version:number;kind:string;state:string;reason:string};
    const queue=(who:string)=>call<Row[]>(who,"queue");
    const read=(who:string|null=null)=>call<{counts:Record<string,number>;posts:Row[];matches:string[]}>(who,"read");
    const review=(person:string,row:Row,decision:string)=>call(person,"review",{entry:row.entry,version:row.version,decision,screened:true,reason:"checked",translations:{hi:"पानी"}});
    const unchanged=async()=>db.query("select * from grievances where grievance_id=$1",[child]).then(r=>r.rows);
    const original=await unchanged();
    const join={kind:"affected",enabled:true};
    await Promise.all([call(a,"respond",join),call(a,"respond",join),call(b,"respond",join)]);
    await call(a,"respond",{kind:"observed",enabled:true});
    await db.query("insert into discovery_subscriptions(actor,kind,target,alerts) values($1,'issue',$2,true)",[c,issue]);
    assert.deepEqual((await read()).counts,{});
    assert.deepEqual((await read(b)).matches,[child]);
    assert.equal(await call(a,"submit",{kind:"link",receipt:child}),null);
    await call(b,"submit",{kind:"link",receipt:child});
    const link=(await queue(officer))[0]!;
    assert.equal(await review(mod,link,"approve"),null);
    await review(officer,link,"approve");
    assert.equal(await review(officer,link,"split"),null);
    const totals=async()=> (await db.query(`select
      (select count(*)::int from collective_current where kind='affected' and state='active') affected,
      (select count(*)::int from discovery_subscriptions where kind='issue') followers,
      (select count(*)::int+1 from collective_current where kind='link' and state='approved') linked`)).rows[0];
    assert.deepEqual(await totals(),{affected:2,followers:1,linked:2});
    assert.match(JSON.stringify(await queue(officer)),/"cases":2/);
    await review(officer,(await queue(officer))[0]!,"split");
    assert.deepEqual(await totals(),{affected:2,followers:1,linked:1});
    assert.deepEqual(await unchanged(),original);
    assert.equal((await call<Row[]>(b,"mine")).find(x=>x.kind==="link")?.state,"split");
    assert.equal((await call<Row[]>(a,"mine")).find(x=>x.kind==="link")?.state,"split");
    await call(c,"respond",join);
    assert.equal((await read()).counts.affected,3);
    await call(c,"respond",{...join,enabled:false});
    assert.deepEqual((await read()).counts,{});
    const post={kind:"photo",body:"Water here",lang:"en",image:"YQ==",request:randomUUID()};
    await call(a,"submit",post);
    await call(a,"submit",post);
    assert.equal((await queue(mod)).length,1);
    const photo=(await queue(mod))[0]!;
    assert.deepEqual((await read()).posts,[]);
    assert.equal(await call(null,"media",{entry:photo.entry}),null);
    assert.equal(await review(a,photo,"approve"),null);
    await review(mod,photo,"approve");
    assert.ok(await call(null,"media",{entry:photo.entry}));
    assert.match(JSON.stringify(await read()),/पानी/);
    await call(b,"submit",{kind:"dispute",choice:"misleading",body:"secret explanation",target:photo.entry});
    assert.doesNotMatch(JSON.stringify(await read()),/secret explanation/);
    await review(mod,(await queue(mod)).find(x=>x.kind==="photo")!,"remove");
    assert.equal(await call(null,"media",{entry:photo.entry}),null);
    assert.doesNotMatch(JSON.stringify(await read()),/पानी|Water here/);
    await call(a,"appeal",{entry:photo.entry,version:3});
    assert.ok(!(await queue(mod)).some(x=>x.kind==="photo"));
    await review(appeals,(await queue(appeals)).find(x=>x.kind==="photo")!,"approve");
    assert.equal((await read()).posts.length,1);
    const worker=randomUUID();
    await db.query("insert into collective_staff values($1,'CIDCO','D002','worker',now()+interval '1 day')",[worker]);
    const progress={kind:"progress",body:"Crew on site",lang:"en"};
    assert.equal(await call(b,"submit",progress),null);
    await call(worker,"submit",progress);
    const update=(await queue(officer)).find(x=>x.kind==="progress")!;
    await review(officer,update,"approve");
    for(const person of [a,b,c]){
      assert.equal((await call<Row[]>(person,"mine")).filter(x=>x.kind==="progress").length,1);
    }
    await call(b,"submit",{kind:"comment",body:"Contact someone@example.org",lang:"en"});
    const privateText=(await queue(mod)).find(x=>x.kind==="comment")!;
    assert.equal(await review(mod,privateText,"approve"),null);
    assert.doesNotMatch(JSON.stringify(await read()),/someone@example/);
    assert.doesNotMatch(JSON.stringify(await queue(mod)),/GRV-/);
    assert.equal(await call(a,"submit",{kind:"repair",choice:"unresolved"}),null);
    await db.query("update grievances set status='Closed' where grievance_id=$1",[root]);
    await call(a,"submit",{kind:"repair",choice:"unresolved"});
    await call(a,"submit",{kind:"repair",choice:"fixed"});
    // The remaining participants simulate a contested closure without touching a real queue.
    await db.query(`with participants as (select gen_random_uuid() as who, n from generate_series(1,20) n)
      insert into collective_entries(issue,author,kind,choice,state)
      select $1::uuid,who,'affected','yes','active' from participants union all
      select $1::uuid,who,'repair',case when n<=18 then 'fixed' else 'unresolved' end,'pending' from participants`,[issue]);
    assert.equal((await read()).counts.fixed,18);
    assert.equal((await read()).counts.unresolved,3);
    const repairs=(await queue(officer)).filter(x=>x.kind==="repair");
    assert.equal(repairs.length,21);
    assert.equal(repairs.filter(x=>JSON.stringify(x).includes("unresolved")).length,3);
    await review(officer,repairs[0]!,"partial");
    assert.equal((await db.query<{status:string}>("select status from grievances where grievance_id=$1",[root])).rows[0]!.status,"Closed");
    await db.exec("update issue_publications set withdrawn_at=now()");
    assert.equal(await call(null,"read"),null);
    assert.deepEqual(await queue(mod),[]);
    assert.deepEqual(await call(a,"mine"),[]);
    for(const role of ["anon","authenticated"]){
      await db.exec("set role "+role);
      await assert.rejects(call(a,"read"),/permission denied/);
      await assert.rejects(db.exec("select * from collective_entries"),/permission denied/);
      await db.exec("reset role");
    }
  }finally{await db.close();}
});
