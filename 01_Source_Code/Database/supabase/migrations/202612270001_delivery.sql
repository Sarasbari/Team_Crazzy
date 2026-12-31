-- Both review desks use the existing leased delivery queue. Never enqueue free text.
create or replace function enqueue_case_event(rid text, kind text, dept text, audit uuid default null)
returns uuid language plpgsql set search_path=public as $$
declare delivery uuid;
begin
  insert into notification_outbox(grievance_id,mock_webhook_id,event_type,payload,audit_id)
  select g.grievance_id,d.mock_webhook_id,kind,jsonb_build_object(
    'grievance_id',rid,'event_type',kind,'department_id',d.department_id,
    'mock_webhook_id',d.mock_webhook_id,'status',g.status,'workflow_stage',g.workflow_stage,
    'sensitive',g.sensitive,'identity_hiding',g.identity_hiding),audit
  from grievances g join departments d on d.department_id=coalesce(dept,g.department_id,'D020')
  where g.grievance_id=rid returning id into delivery;
  return delivery;
end $$;

create or replace function dispatch_review_event() returns trigger
language plpgsql set search_path=public as $$
begin
  perform enqueue_case_event(new.grievance_id,new.action,null,new.id);
  return new;
end $$;
drop trigger if exists review_delivery on action_logs;
create trigger review_delivery after insert on action_logs for each row
when (new.action in ('GRIEVANCE_RESOLVED','GRIEVANCE_ESCALATED','GRIEVANCE_CLOSED'))
execute function dispatch_review_event();

create or replace function dispatch_field_event() returns trigger
language plpgsql set search_path=public as $$
begin
  perform enqueue_case_event(new.report,case new.action
    when 'ESCALATE' then 'GRIEVANCE_ESCALATED'
    when 'VERIFY' then 'GRIEVANCE_RESOLVED'
    when 'CONFIRM' then 'GRIEVANCE_CONFIRMED'
    else 'GRIEVANCE_REOPENED' end,new.department);
  return new;
end $$;
drop trigger if exists field_delivery on resolution_events;
create trigger field_delivery after insert on resolution_events for each row
when (new.report is not null and new.action in ('VERIFY','ESCALATE','CONFIRM','APPEAL','DISPUTE'))
execute function dispatch_field_event();
revoke execute on function enqueue_case_event(text,text,text,uuid),dispatch_review_event(),dispatch_field_event() from public,anon,authenticated;
do $$ begin
  if exists(select 1 from pg_roles where rolname='service_role') then
    grant execute on function enqueue_case_event(text,text,text,uuid) to service_role;
  end if;
end $$;
