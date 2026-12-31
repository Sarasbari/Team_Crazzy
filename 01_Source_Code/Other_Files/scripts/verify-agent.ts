import assert from "node:assert/strict";
import {randomUUID,randomBytes} from "node:crypto";
import {dispatchOutboxItem} from "../../Backend/lib/webhooks/outbox";
import {insertGrievance} from "../tests/integration/pg-harness";
import {digest} from "../../Backend/lib/auth/receipt";
import {ensureLangfuseTelemetry,flushLangfuse,buildLangfuseTraceUrl} from "../../Backend/lib/telemetry/langfuse";
import {analyzePaperReport} from "../../Backend/lib/services/paper-analysis";
import type {seededCity} from "./seed-city";

export async function verifyAgent(city:Awaited<ReturnType<typeof seededCity>>){
  assert.equal(process.env.PAPER_PROVIDERS,"1","Explicit provider opt-in required");
  assert.ok(ensureLangfuseTelemetry(),"Langfuse unavailable");
  const auth=digest(randomBytes(32).toString("hex"));
  const input={key:randomUUID(),description:"Water supply has stopped for five days in Kinwat near the school. 400 households affected.",
    language:"en",category:"C004",residentId:city.actor,confirmed:true};
  // Direct handler check with a synthetic body, prior to creating a receipt.
  const {POST}=await import("../../Frontend/app/api/v1/resolution/route");
  const {NextRequest}=await import("next/server");
  const draft=await POST(new NextRequest("http://127.0.0.1/api/v1/resolution",{
    method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({op:"draft",description:input.description})}));
  assert.equal((await draft.json()).category,"C004");
  assert.equal((await city.db.query<{n:number}>("select count(*)::int n from grievances")).rows[0]?.n,800);
  const result=await analyzePaperReport(auth,input);
  const evidence=(await city.db.query<{ids:string[];proposal:string}>(`
    select array(select p->>'id' from jsonb_array_elements(decision_evidence->'precedents') p) ids,
    decision_evidence->'proposal'->>'id' proposal from grievances where grievance_id=$1`,[result.report])).rows[0]!;
  console.log("Retrieved history",evidence.ids,"proposed precedent",evidence.proposal);
  assert.ok(evidence.ids.length>0,"Empty history");
  assert.ok(evidence.ids.includes(evidence.proposal),"No supported proposal");
  const duplicate=await analyzePaperReport(digest(randomUUID()),{...input,key:randomUUID(),
    description:"No water supply near the school in Kinwat for the last five days, 400 households affected."});
  assert.notEqual(result.report,duplicate.report);
  const linked=await city.db.query(`select 1 from incident_members a join incident_members b using(incident_id)
      where a.grievance_id=$1 and b.grievance_id=$2`,[result.report,duplicate.report]);
  assert.ok(linked.rows.length,"No duplicate candidate");
  console.log("Separate receipts, shared candidate",result.report,duplicate.report);
  const danger=await analyzePaperReport(digest(randomUUID()),{...input,key:randomUUID(),category:"C010",
    description:"A live exposed electrical wire is hanging outside the school in Kinwat."});
  const gate=await city.db.query("select 1 from grievances where grievance_id=$1 and sensitive and identity_hiding and workflow_stage='REVIEW_PENDING' and not ai_auto_closed",[danger.report]);
  assert.equal(gate.rows.length,1);
  console.log("Protected review verified");
  const pending=(await city.db.query<{report:string}>("select report from resolution_cases where stage='RESPONSE' and report=any($1) limit 1",[[...city.receipts.keys()]])).rows[0]!;
  const owner=digest(city.receipts.get(pending.report)!);
  const {revision}=await city.rpc(owner,"track",pending);
  await city.rpc(owner,"respond",{...pending,revision,key:randomUUID(),action:"DISPUTE",note:"Water is still unavailable"});
  assert.equal((await city.rpc(owner,"track",pending)).stage,"DISPUTED");
  console.log("Seeded response disputed on original receipt",pending.report);
  // The isolated process has no hosted database credentials. Exercise the LIVE-only clock
  // with an artificial row and check the actual outbox, delivery and citizen log.
  const late=await insertGrievance(city.db,{departmentId:"D001",workflowStage:"HUMAN_ASSIGNED",slaDays:5});
  await city.db.query("update grievances set due_at=now()+interval '20 hours' where grievance_id=$1",[late]);
  await city.db.exec("select monitor_deadlines();select monitor_deadlines()");
  const alerts=await city.db.query<{id:string}>("select id from notification_outbox where grievance_id=$1 and event_type='SLA_SUPERVISOR'",[late]);
  assert.equal(alerts.rows.length,1);
  const delivered=await dispatchOutboxItem({outboxId:alerts.rows[0]!.id});
  assert.equal(delivered.outbox_status,"DELIVERED");
  assert.equal((await city.db.query("select 1 from receipt_updates where report=$1",[late])).rows.length,1);
  console.log("Two monitor runs, one alert, one mock delivery, one receipt update");
  await flushLangfuse();
  const row=(await city.db.query<{trace_id:string;workflow_stage:string;failure:string;rules:string[];vectors:boolean}>(
    `select trace_id,workflow_stage,decision_evidence->>'failure' failure,decision_evidence->'policy_rule_ids' rules,
    embedding is not null vectors from grievances where grievance_id=$1`,[result.report])).rows[0]!;
  console.log(result.report,result.analysis,row.workflow_stage,row.failure,row.rules,row.vectors);
  const trace=buildLangfuseTraceUrl(row.trace_id);
  assert.ok(trace,"No trace recorded");
  console.log("Private trace",trace);
  const base=new URL(trace);
  assert.equal(base.protocol,"https:");
  const key=Buffer.from(process.env.LANGFUSE_PUBLIC_KEY+":"+process.env.LANGFUSE_SECRET_KEY).toString("base64");
  for(const delay of [2000,5000,10000]){
    await new Promise(resolve=>setTimeout(resolve,delay));
    const response=await fetch(new URL("/api/public/v2/observations?fields=core,basic,metadata,io&traceId="+row.trace_id,base),{
      headers:{Authorization:"Basic "+key},redirect:"error",signal:AbortSignal.timeout(12000)});
    if(!response.ok){console.log("Trace lookup",response.status);continue}
    const data=await response.json();
    const names:string[]=data.data.map((o:{name:string})=>o.name);
    console.log("Verified trace spans",names.join(", "));
    if(!names.includes("nivaran.grievance.analyze"))continue;
    assert.ok(data.data.every((o:{traceId:string})=>o.traceId===row.trace_id));
    if(!["policy.master_gate","tool.pgvector_rag","tool.sla_risk","tool.duplicate_engine","gemini.call_1.extract_triage","action.webhook_dispatch"].every(n=>names.includes(n)))continue;
    assert.ok(row.vectors,"No embeddings");
    assert.ok(!JSON.stringify(data.data).match(/resourceAttributes\.(host|process)\.|receipt_hash|api-subscription-key/i),"Review private metadata before sharing");
    console.log("No host/process fields in observations");
    return;
  }
  throw Error("Complete trace unavailable");
}
