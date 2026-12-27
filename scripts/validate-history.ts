import assert from "node:assert/strict";
import {writeFile} from "node:fs/promises";
import {seededCity} from "./seed-city";

async function validateHistory(){
 const {db}=await seededCity(800);
 try{
 const totals=await db.query(`select count(*)::int total,count(embedding)::int indexed,
 count(distinct complaint_text)::int distinct_texts, count(*) filter(where sensitive or identity_hiding)::int protected,
 count(*) filter(where not(sensitive or identity_hiding) and status in ('Resolved','Closed') and resolution_text is not null)::int with_outcomes
 from grievances`);
 console.log(totals.rows[0]);
 const {rows}=await db.query<{id:string;cat:string;protected:boolean;hits:number;rank:number|null;leaks:number;self:number;neighbors:number;outcomes:number;different:number}>(`
 select q.grievance_id id,q.category_id cat,q.sensitive or q.identity_hiding protected,
 count(*)::int neighbors,count(*) filter(where m.sensitive or m.identity_hiding)::int leaks,
 count(*) filter(where m.grievance_id=q.grievance_id)::int self,
 count(*) filter(where m.category_id=q.category_id)::int hits,
 min(m.ordinality) filter(where m.category_id=q.category_id)::int rank,
 count(*) filter(where m.category_id=q.category_id and m.complaint_text<>q.complaint_text)::int different,
 count(*) filter(where m.category_id=q.category_id and m.status in ('Resolved','Closed') and g.resolution_text is not null)::int outcomes
 from grievances q cross join lateral match_similar_grievances(q.embedding,5,q.grievance_id,null,false) with ordinality m
 join grievances g on g.grievance_id=m.grievance_id group by q.grievance_id order by q.grievance_id`);
 assert.equal(rows.length,800);
 assert.ok(rows.every(r=>r.neighbors===5&&r.leaks===0&&r.self===0));
 const safe=rows.filter(r=>!r.protected);
 const metrics=(list:typeof rows)=>({n:list.length,top1:list.filter(r=>r.rank===1).length,top5:list.filter(r=>r.hits).length,
 matches:list.reduce((n,r)=>n+r.hits,0),differentTextHit:list.filter(r=>r.different).length,
 withOutcome:list.filter(r=>r.outcomes).length});
 const stats=metrics(safe);
 const result={totals:totals.rows[0],queries:rows.length,leaks:0,self:0,stats,
 categories:Object.fromEntries([...new Set(safe.map(r=>r.cat))].sort().map(c=>[c,metrics(safe.filter(r=>r.cat===c))])),
 top1Misses:safe.filter(r=>r.rank!==1).map(r=>r.id)};
 console.log(JSON.stringify(stats));
 await writeFile("docs/history-audit.json",JSON.stringify(result,null,2)+"\n");
 }finally{await db.close()}
}
validateHistory().catch(e=>{console.error(e.message);process.exitCode=1});
