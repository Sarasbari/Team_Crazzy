import {buildLangfuseTraceUrl} from "../../Backend/lib/telemetry/langfuse";
import type { IncomingMessage } from "node:http";
import type { seededCity } from "./seed-city";
import { digest } from "../../Backend/lib/auth/receipt";
import { evaluateSlaBandFromStats } from "../../Backend/lib/engines/sla";
import { computeDuplicateScore } from "../../Backend/lib/engines/duplicates";
import { runPreLlmSafetyScreen } from "../../Backend/lib/ai/safety";
import type {CategoryMasterRow} from "../../Backend/lib/db/types";

type City = Awaited<ReturnType<typeof seededCity>>;
type Source={id:string;category:string;locality:string;taluka:string;filed:string;description:string;department:string;days:number;status:string};
const denied={status:403,data:{}};
const ok=(data:unknown)=>({status:200,data});
const providers=()=>process.env.PAPER_PROVIDERS==="1"&&!process.env.PAPER_QA;

// Binary bag-of-words cosine, solely for local training. No raw complaint is sent to a client as a match.
function tokens(s:string){
  return new Set(s.toLowerCase().match(/[\p{L}\p{M}\p{N}]{3,}/gu)?.filter(w=>!["the","and","near","for","has","are","with","from"].includes(w)));
}
function similarity(a:Set<string>,b:Set<string>){
  return [...a].filter(w=>b.has(w)).length/Math.sqrt((a.size||1)*(b.size||1));
}

export async function deskTool(city:City,role:string,session:string,path:string,req:IncomingMessage){
  const {db,rpc}=city;
  if(role!=="officer"||req.method!=="POST"||!req.headers["content-type"]?.startsWith("application/json"))return denied;
  let raw="";
  req.setEncoding("utf8");
  for await(const part of req){raw+=part;if(raw.length>1024)return denied}
  const input=JSON.parse(raw);
  const desk=await rpc(digest(session),"list",{filter:"all",offset:0,limit:1,search:""});
  if(desk.role!==role)return denied;
  if(path==="/training/incidents"){
    const {rows}=await db.query(`select i.incident_id id,i.normalized_locality locality,i.category_id category,
        array_agg(m.grievance_id order by m.grievance_id) reports
      from incident_groups i join incident_members m using(incident_id) join grievances g using(grievance_id)
      where not(g.sensitive or g.identity_hiding) and m.link_status='CONFIRMED'
      group by i.incident_id having count(*)>1 order by i.incident_id desc`);
    return ok(rows);
  }
  if(path!=="/training/review"||!/^GRV-\d{5,12}$/.test(input.report))return denied;
  const {rows}=await db.query<Source>(`select grievance_id id,g.category_id category,normalized_locality locality,
    normalized_taluka taluka,submission_date::text filed,complaint_text description,
    coalesce(c.department,m.responsible_department_id) department,g.sla_days days,g.status
    from grievances g join resolution_cases c on c.report=g.grievance_id join category_master m on m.category_id=g.category_id
    where not(g.sensitive or g.identity_hiding or m.sensitive or m.identity_hiding) and c.district=$1
    and (g.data_origin='SYNTHETIC_DEMO' or g.grievance_id=$2) order by grievance_id`,[desk.district,process.env.PAPER_JUDGE==="1"?"GRV-90001":null]);
  const row=rows.find(r=>r.id===input.report);
  if(!row)return denied;
  const safety=runPreLlmSafetyScreen(row.description);
  if(safety.pre_screen_sensitive||safety.prompt_injection_detected)return denied;
  const words=tokens(row.description);
  const ranked=rows.filter(other=>other!==row).map(other=>({other,cosine:similarity(words,tokens(other.description))})).sort((a,b)=>b.cosine-a.cosine);
  const related=ranked.filter(({other})=>other.category===row.category&&row.locality&&row.taluka&&other.locality===row.locality&&other.taluka===row.taluka)
    .map(({other,cosine})=>{
      const daysDiff=Math.abs(Date.parse(row.filed)-Date.parse(other.filed))/86400000;
      const score=computeDuplicateScore({cosineSimilarity:cosine,scoreG:1,daysDiff});
      return {id:other.id,status:other.status,daysDiff,...score};
    }).filter(x=>x.daysDiff<=90&&x.scoreS>=0.25).sort((a,b)=>b.scoreTotal-a.scoreTotal).slice(0,8);
  const candidates=await db.query<{id:string;score:number;group_id:string}>(`select b.grievance_id id,b.score_total::float score,b.incident_id group_id
    from incident_members a join incident_members b using(incident_id)
    where a.grievance_id=$1 and b.grievance_id<>$1 and a.link_status<>'REJECTED' and b.link_status<>'REJECTED'`,[row.id]);
  for(const c of candidates.rows){
    const match=rows.find(x=>x.id===c.id);
    if(match&&!related.some(x=>x.id===match.id))related.unshift({id:match.id,status:match.status,daysDiff:0,
      scoreTotal:c.score,scoreS:c.score,scoreG:null,scoreT:0});
  }
  if(input.link){
    const other=related.find(x=>x.id===input.link);
    if(!other)return denied;
    await db.transaction(async tx=>{
      const ids=[row.id,other.id];
      const existing=await tx.query<{id:string}>("select distinct incident_id id from incident_members where grievance_id=any($1::text[]) and link_status='CONFIRMED'",[ids]);
      if(existing.rows.length>1)throw Error("Separate incidents");
      const id=existing.rows[0]?.id??candidates.rows.find(c=>c.id===other.id)?.group_id??(await tx.query<{id:string}>("insert into incident_groups(category_id,normalized_locality,normalized_taluka) values($1,$2,$3) returning incident_id id",[row.category,row.locality,row.taluka])).rows[0]!.id;
      for(const report of ids){
        const added=await tx.query("insert into incident_members(incident_id,grievance_id,score_total,score_s,score_g,score_t,link_status,confirmed_by) values($1,$2,$3,$4,1,$5,'CONFIRMED',$6) on conflict (incident_id,grievance_id) do update set link_status='CONFIRMED',confirmed_by=excluded.confirmed_by where incident_members.link_status='CANDIDATE' returning grievance_id",[id,report,other.scoreTotal,other.scoreS,other.scoreT,desk.person]);
        if(added.rows.length)await tx.query("insert into resolution_events(district,report,actor,action,stage,reason,department) select district,report,$2,'INCIDENT_LINK',stage,$3,department from resolution_cases where report=$1",[report,desk.person,id]);
      }
      await tx.query("update incident_groups set case_count=(select count(*) from incident_members where incident_id=$1),last_seen=now() where incident_id=$1",[id]);
    });
  }
  const stats=await db.query<Parameters<typeof evaluateSlaBandFromStats>[0]>("select * from compute_department_sla_stats($1)",[row.department]);
  const sla=evaluateSlaBandFromStats(stats.rows[0]!,row.days);
  const incident=(await db.query<{id:string}>("select incident_id id from incident_members where grievance_id=$1 and link_status='CONFIRMED'",[row.id])).rows[0]?.id;
  const ai=providers()&&!!process.env.GEMINI_API_KEY;
  let assessment:{confidence:number; sentiment?:string;summary:string}|undefined;
  let suggestion=ranked[0]&&ranked[0].cosine>=.3?ranked[0].other.category:null;
  if(input.ai){
    if(!ai)return denied;
    const {runGeminiCall1}=await import("../../Backend/lib/ai/gemini");
    const categories=(await db.query<CategoryMasterRow>("select * from category_master")).rows;
    const {output}=await runGeminiCall1({normalizedText:safety.normalized_text,categories,talukaHint:row.taluka,localityHint:row.locality});
    suggestion=output.category_id;
    assessment={confidence:output.confidence,sentiment:output.sentiment,summary:output.summary_en};
  }
  const archive=ranked.filter(x=>x.cosine>0&&["Resolved","Closed"].includes(x.other.status)).slice(0,5).map(x=>({id:x.other.id,similarity:x.cosine}));
  const evidence=(await db.query<{narration?:string;fallback?:boolean;reason?:string;retrieval?:{id:string;similarity:number}[];proposal?:{id:string;intervention:string};trace_id:string;rules:string[];confidence:number|null;sentiment:string;summary:string}>(
    `select officer_rationale narration,decision_evidence->'fallback' fallback,decision_evidence->>'narration_reason' reason,
    decision_evidence->'retrieval' retrieval,trace_id,decision_evidence->'proposal' proposal,decision_evidence->'policy_rule_ids' rules, (decision_evidence->>'confidence')::float confidence,
    decision_evidence->>'sentiment' sentiment,summary_en summary from grievances where grievance_id=$1
    and not(sensitive or identity_hiding) and data_origin='SYNTHETIC_DEMO'`,[row.id])).rows[0];
  if(!input.ai && evidence?.confidence!=null) assessment={confidence:evidence.confidence,summary:evidence.summary,sentiment:evidence.sentiment};
  const deadline=process.env.PAPER_JUDGE==="1"&&row.id==="GRV-90001"?
    await (await import("./judge-clock")).checkClock(city):null;
  return ok({deadline,narration:evidence?.narration,fallback:evidence?.fallback,reason:evidence?.reason,retrieval:evidence?.retrieval,proposal:evidence?.proposal,trace:buildLangfuseTraceUrl(evidence?.trace_id),rules:evidence?.rules,incident,related,sla,department:row.department,ai,suggestion,assessment,archive});
}
