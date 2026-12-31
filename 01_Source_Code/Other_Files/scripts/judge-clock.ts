import type {seededCity} from "./seed-city";
import {dispatchOutboxItem} from "../../Backend/lib/webhooks/outbox";
type City=Awaited<ReturnType<typeof seededCity>>;
import {clockReport} from "../../Backend/lib/services/staff-dashboard";
export {clockReport};

// A disposable, explicitly marked training fixture. The monitor filters on LIVE.
// The HTTP bridge and the monitor must point at the same in-memory database.
export async function prepareClock(city:City){
  await city.db.query(`insert into grievances(grievance_id,complaint_text,category_id,category,subcategory,
    normalized_taluka,normalized_locality,department_id,status,workflow_stage,priority,sla_days,
    submission_date,created_at,due_at,sensitive,identity_hiding,data_origin)
    select $1,'Deadline rehearsal: pothole near the market in Kinwat',category_id,category,subcategory,
    'Kinwat','Kinwat Town',responsible_department_id,'In Progress','HUMAN_ASSIGNED',default_priority,sla_days,
    (now()+interval '20 hours'-make_interval(days=>sla_days))::date,now()+interval '20 hours'-make_interval(days=>sla_days),
    now()+interval '20 hours',false,false,'LIVE' from category_master where category_id='C001'`,[clockReport]);
  await city.db.query(`insert into resolution_cases(report,district,stage,department,observed,assigned_at)
    select grievance_id,'Nanded','ASSIGNED',department_id,created_at,created_at from grievances where grievance_id=$1`,[clockReport]);
}

export async function checkClock(city:City){
  if(process.env.PAPER_JUDGE!=="1"||!/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.NEXT_PUBLIC_SUPABASE_URL??""))throw Error("Training server required");
  await city.db.exec("select monitor_deadlines()");
  const events=await city.db.query<{id:string;event_type:string;status:string}>(`select id,event_type,status from notification_outbox
    where grievance_id=$1 and event_type like 'SLA_%' order by created_at desc`,[clockReport]);
  const latest=events.rows[0];
  if(!latest)return null;
  const delivery=await dispatchOutboxItem({outboxId:latest.id});
  return {event:latest.event_type,count:events.rows.length,delivery:delivery.outbox_status};
}
