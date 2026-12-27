-- Delivery is simulated. Each receipt has its own log. A sibling never sees the source ID.
create table if not exists receipt_updates(
  delivery uuid references notification_outbox(id) on delete cascade,
  report text references grievances(grievance_id) on delete cascade,
  event_kind text not null, created timestamptz not null default now(),
  primary key(delivery,report)
);
create index if not exists receipt_update_order on receipt_updates(report,created desc);
alter table receipt_updates enable row level security;
revoke all on receipt_updates from public,anon,authenticated;
create or replace function fan_out_receipts() returns trigger language plpgsql set search_path=public as $$
begin
  insert into receipt_updates(delivery,report,event_kind) values(new.id,new.grievance_id,new.event_type);
  insert into receipt_updates(delivery,report,event_kind)
    select distinct new.id,b.grievance_id,'INCIDENT_UPDATE'
    from incident_members a join incident_members b using(incident_id)
    join grievances g on g.grievance_id=a.grievance_id
    join grievances h on h.grievance_id=b.grievance_id
    where a.grievance_id=new.grievance_id and b.grievance_id<>a.grievance_id
    and a.link_status='CONFIRMED' and b.link_status='CONFIRMED'
    and not(g.identity_hiding or g.sensitive or h.sensitive or h.identity_hiding)
    and g.data_origin=h.data_origin on conflict do nothing;
  return new;
end $$;
drop trigger if exists notify_receipts on notification_outbox;
create trigger notify_receipts after insert on notification_outbox for each row execute function fan_out_receipts();

create or replace function receipt_activity(p_id text,p_hash text) returns jsonb language sql stable set search_path=public as $$
  select coalesce(jsonb_agg(jsonb_build_object('event',event_kind,'at',created) order by created desc),'[]'::jsonb)
  from (select u.created,u.event_kind from receipt_updates u join grievances g on u.report=g.grievance_id
    where u.report=p_id and g.receipt_hash=p_hash order by u.created desc limit 20) events
$$;

-- Evaluate each tier once per deadline. Use a separate recurring-incident alert.
create or replace function monitor_deadlines() returns integer language plpgsql set search_path=public as $$
declare item record; total integer:=0; entry uuid;
begin
  for item in
    with stats as materialized (
      select d.department_id,s.resolved_count,s.p75_resolution_days
      from departments d cross join lateral compute_department_sla_stats(d.department_id) s
    ), active as (
      select g.grievance_id,g.due_at,g.department_id,g.sla_days,g.decision_evidence,
        s.resolved_count,s.p75_resolution_days,
        extract(epoch from (g.due_at-now()))/86400 as remaining
      from grievances g left join stats s on s.department_id=g.department_id
      where g.status in ('Submitted','In Progress') and g.due_at is not null and g.sla_days>0
        and g.workflow_stage not in ('ANALYSIS_PENDING','ANALYZING')
        and g.data_origin='LIVE'
    )
    select a.*,v.kind from active a cross join lateral (values
      (case when remaining<=0 then 'SLA_BREACHED'
            when remaining<=sla_days*0.10 then 'SLA_DEPARTMENT_HEAD'
            when remaining<=sla_days*0.25 then 'SLA_SUPERVISOR'
            when resolved_count>=10 and p75_resolution_days>remaining then 'SLA_PREDICTED' end),
      (case when jsonb_typeof(decision_evidence->'recurrence')='number'
        and (decision_evidence->'recurrence')>='3'::jsonb then 'RECURRENCE_REVIEW' end)
    ) v(kind)
    where v.kind is not null and not exists(select 1 from action_logs l where
      l.idempotency_key=concat('monitor:',a.grievance_id,':',extract(epoch from a.due_at),':',v.kind))
    order by a.due_at limit 200
  loop
    insert into action_logs(grievance_id,actor,action,result,idempotency_key)
      values(item.grievance_id,'SLA_MONITOR',item.kind,jsonb_build_object('due',item.due_at,
        'sample',item.resolved_count,'p75_days',item.p75_resolution_days),
        concat('monitor:',item.grievance_id,':',extract(epoch from item.due_at),':',item.kind))
      on conflict(idempotency_key) do nothing returning id into entry;
    if entry is not null then
      if enqueue_case_event(item.grievance_id,item.kind,item.department_id,entry) is null then
        raise exception 'No escalation destination';
      end if;
      total:=total+1;
    end if;
  end loop;
  return total;
end $$;
revoke execute on function monitor_deadlines(),receipt_activity(text,text),fan_out_receipts() from public,anon,authenticated;
do $$ begin
 if exists(select 1 from pg_roles where rolname='service_role') then
   grant select,insert on receipt_updates to service_role;
   grant execute on function monitor_deadlines(),receipt_activity(text,text) to service_role;
 end if;
end $$;
