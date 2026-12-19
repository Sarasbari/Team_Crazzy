import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createTestDb,applyAllMigrations,insertDepartment,insertCategory,insertGrievance} from "./pg-harness";

test("M4 scopes publications, reminders, appeals, revisions and one verified vote",async()=>{
  const db=await createTestDb();
  try{
    await applyAllMigrations(db);
    await applyAllMigrations(db);
    const publisher=randomUUID(),moderator=randomUUID(),resident=randomUUID(),other=randomUUID();
    const area={taluka:"Nanded",locality:"CIDCO"};
    const adjacent={taluka:"Nanded",locality:"Taroda"};
    type Row={id:string;state:string;office:string;version:number;content:{title:string};voted:boolean;results:unknown};
    type Board={items:Row[];work:Row[];verified:boolean;stats:{reported:number}};
    const call=async<T=Row|null>(actor:string|null,op:string,args={})=>
      (await db.query<{v:T}>("select village_board($1,$2) v",[actor,{op,...area,...args}])).rows[0]!.v;
    const board=(actor:string|null=null,args={})=>call<Board>(actor,"board",args);
    const inbox=()=>call<Row[]>(resident,"inbox");
    for(const [user,duty,place] of [[publisher,"publish","CIDCO"],[moderator,"moderate","CIDCO"],
      [resident,"moderate","CIDCO"],[other,"publish","Taroda"],[publisher,"moderate","CIDCO"]]){
      await db.query("insert into village_grants values($1,'Nanded',$2,$3,'Water office',now()+interval '1 day')",[user,place,duty]);
    }
    for(const [person,place] of [[resident,"CIDCO"],[other,"Taroda"]]){
      await db.query("insert into citizen_profiles values($1,'Test','Nanded',$2)",[person,place]);
      await db.query("insert into residence_requests(applicant,taluka,locality,state,expires) values($1,'Nanded',$2,'verified',now()+interval '1 day')",[person,place]);
    }
    const time=(minutes:number)=>new Date(Date.now()+60000*minutes).toISOString();
    const id=randomUUID();
    const draft={id,kind:"notice",starts:time(-1),ends:time(180),content:{title:"Maintenance",event:time(25),body:"Water shutdown"}};
    assert.equal(await call(other,"create",draft),null);
    await call(publisher,"create",draft);
    assert.deepEqual((await board()).items,[]);
    assert.equal((await board(publisher)).work[0]!.state,"draft");
    assert.equal(await call(other,"publish",{id,version:1,screened:true}),null);
    assert.equal(await call(publisher,"publish",{id,version:1,screened:false}),null);
    await call(publisher,"publish",{id,version:1,screened:true});
    assert.equal((await board()).items[0]!.office,"Water office");
    assert.deepEqual((await board(null,adjacent)).items,[]);
    assert.equal(await call(resident,"save",{...adjacent,id,version:2,saved:true,remind:true}),null);
    await call(resident,"save",{id,version:2,saved:true,remind:true});
    assert.equal((await inbox())[0]!.state,"reminder");
    const correction={...draft,version:2,screened:true,reason:"New time",content:{title:"Updated",body:"Later",event:time(90)}};
    assert.equal((await call(publisher,"edit",correction))?.version,3);
    assert.equal(await call(publisher,"edit",correction),null);
    assert.equal((await inbox())[0]!.state,"corrected");
    assert.equal((await board()).items[0]!.content.title,"Updated");
    await call(publisher,"cancel",{id,version:3,reason:"Work postponed"});
    assert.equal((await inbox())[0]!.state,"cancelled");
    assert.deepEqual((await board()).items,[]);
    const later=randomUUID();
    await call(publisher,"create",{...draft,id:later,starts:time(40)});
    await call(publisher,"publish",{id:later,version:1,screened:true});
    assert.deepEqual((await board()).items,[]);
    await db.query("update village_items set starts=now()-interval '1 day',ends=now()-interval '1 hour' where id=$1",[later]);
    assert.equal((await board()).items[0]!.state,"expired");
    const post={...draft,kind:"community",id:randomUUID()};
    await call(resident,"create",post);
    const review={id:post.id,version:1,decision:"published",reason:"Checked",screened:true};
    assert.equal(await call(resident,"review",review),null);
    assert.equal(await call(other,"review",review),null);
    const visible=async()=> (await board()).items.find(i=>i.id===post.id);
    assert.equal(await visible(),undefined);
    await call(moderator,"review",{...review,decision:"returned",reason:"Add date"});
    await call(resident,"edit",{...post,version:2});
    await call(moderator,"review",{...review,version:3});
    assert.equal((await visible())!.office,null);
    await call(resident,"edit",{...post,version:4});
    assert.equal(await visible(),undefined);
    await call(moderator,"review",{...review,version:5,decision:"denied"});
    await call(resident,"appeal",{id:post.id,version:6});
    assert.equal(await call(moderator,"review",{...review,version:7}),null);
    await call(publisher,"review",{...review,version:7});
    assert.equal((await visible())!.version,8);
    const poll={...draft,id:randomUUID(),kind:"poll",content:{title:"Choose a day",options:["Friday","Sunday"]}};
    await call(publisher,"create",poll);
    await call(publisher,"publish",{id:poll.id,version:1,screened:true});
    const vote={id:poll.id,version:2,choice:1};
    for(const user of [null,other,publisher,moderator]) assert.equal(await call(user,"vote",vote),null);
    assert.equal(await call(resident,"vote",{...vote,choice:2}),null);
    const requests=await Promise.all([call(resident,"vote",vote),call(resident,"vote",{...vote,choice:0})]);
    assert.equal(requests.filter(Boolean).length,1);
    assert.equal((await board(resident)).items.find(i=>i.id===poll.id)!.voted,true);
    assert.equal((await board()).items.find(i=>i.id===poll.id)!.results,null);
    assert.equal(await call(publisher,"edit",{...poll,version:2,screened:true,reason:"Replace"}),null);
    await db.exec("update residence_requests set expires=now()-interval '1 minute'");
    assert.equal((await board(resident)).verified,false);
    const second=randomUUID();
    await call(publisher,"create",{...poll,id:second});
    await call(publisher,"publish",{id:second,version:1,screened:true});
    assert.equal(await call(resident,"vote",{...vote,id:second}),null);
    await db.exec("insert into discovery_threshold(minimum) values(3)");
    await db.query("insert into village_ballots(item,voter,choice) select $1,gen_random_uuid(),1 from generate_series(1,3)",[poll.id]);
    await db.query("update village_items set starts=now()-interval '1 day',ends=now()-interval '1 hour' where id=$1",[poll.id]);
    const closed=(await board()).items.find(i=>i.id===poll.id)!;
    assert.equal(closed.state,"expired");
    assert.equal(Object.keys(closed.results as object).length,1);
    assert.doesNotMatch(JSON.stringify(await board()),new RegExp(resident));
    await insertDepartment(db,{department_id:"D002"});
    await insertCategory(db,{category_id:"C003",responsible_department_id:"D002"});
    await db.exec("insert into issue_policy values('C003','public')");
    for(const audience of ["public","local"]){
      const issue=await insertGrievance(db,{taluka:"Nanded",locality:"CIDCO",categoryId:"C003",departmentId:"D002",workflowStage:"HUMAN_ASSIGNED"});
      await db.query("update grievances set due_at=now()-interval '1 hour' where grievance_id=$1",[issue]);
      await db.query("insert into citizen_cases(grievance_id,citizen_id) values($1,$2)",[issue,resident]);
      await db.query(`insert into issue_publications(grievance_id,owner_id,audience,revision,decision,decided_at,reviewer)
        select grievance_id,citizen_id,$1,revision,'release',now(),$2 from issue_candidates where grievance_id=$3`,[audience,publisher,issue]);
    }
    assert.deepEqual((await board()).stats,{reported:1,active:1,overdue:1,resolved:0});
    assert.equal((await board(null,adjacent)).stats.reported,0);
    await db.exec("update grievances set status='Resolved'");
    assert.deepEqual((await board()).stats,{reported:1,active:0,overdue:0,resolved:1});
    await db.exec("update grievances set sensitive=true");
    assert.equal((await board()).stats.reported,0);
    await db.exec("update village_grants set expires=now()-interval '1 minute'");
    assert.equal(await call(publisher,"create",{...draft,id:randomUUID()}),null);
    for(const role of ["anon","authenticated"]){
      await db.exec("set role "+role);
      await assert.rejects(board(),/permission denied/);
      await assert.rejects(db.exec("select * from village_ballots"),/permission denied/);
      await db.exec("reset role");
    }
  }finally{await db.close();}
});
