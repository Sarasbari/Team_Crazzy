-- The new owner of an escalated case is told directly, and officer queue rows carry
-- the AI's unverified reading so it is visible before a case is opened.

-- One notice per escalation step that has an owner, on the same delivery queue.
create or replace function notify_escalation_owner() returns trigger language plpgsql set search_path=public as $$
begin
  insert into notification_outbox(grievance_id,mock_webhook_id,event_type,payload)
  select g.grievance_id,d.mock_webhook_id,'ESCALATION_OWNER_NOTICE',jsonb_build_object(
    'grievance_id',g.grievance_id,'event_type','ESCALATION_OWNER_NOTICE','department_id',d.department_id,
    'mock_webhook_id',d.mock_webhook_id,'owner_member',o.id,'owner',o.person,'owner_level',o.level,
    'escalation_level',new.level,'trigger',new.trigger,'due',new.due,
    'sensitive',g.sensitive,'identity_hiding',g.identity_hiding)
  from grievances g join resolution_members o on o.id=new.owner
    join departments d on d.department_id='D020'
  where g.grievance_id=new.report;
  return new;
end $$;
drop trigger if exists escalation_owner_notice on case_escalations;
create trigger escalation_owner_notice after insert on case_escalations for each row
  when (new.owner is not null)
  execute function notify_escalation_owner();

do $$ begin
 if to_regprocedure('public.workspace_before_row_ai(text,text,jsonb)') is null then
   alter function public.resolution_workspace(text,text,jsonb) rename to workspace_before_row_ai;
 end if;
end $$;
revoke execute on function workspace_before_row_ai(text,text,jsonb) from public,anon,authenticated;

create or replace function resolution_workspace(p_auth text,p_op text,p_input jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare r jsonb; m resolution_members;
begin
 r:=workspace_before_row_ai(p_auth,p_op,p_input);
 if p_op<>'list' or r->>'role'<>'officer' then return r; end if;
 select * into m from resolution_members where id=(r->>'member')::uuid;

 -- Protected rows stay as they were: nothing derived from their text is added.
 r:=jsonb_set(r,'{cases}',coalesce((select jsonb_agg(
   case when g.grievance_id is null or coalesce(g.decision_evidence->>'model','')='' then x
   else x||jsonb_build_object('ai',jsonb_build_object(
     'summary',g.summary_en,
     'confidence',g.decision_evidence->'confidence',
     'sentiment',g.decision_evidence->>'sentiment',
     'reason',g.decision_evidence->'reasons'->>0,
     'duplicates',coalesce((select jsonb_agg(distinct other) from (
         select jsonb_array_elements_text(case when jsonb_typeof(g.decision_evidence->'duplicate_candidates')='array'
           then g.decision_evidence->'duplicate_candidates' else '[]'::jsonb end) as other
         union
         select b.grievance_id from incident_members a join incident_members b on b.incident_id=a.incident_id
           where a.grievance_id=g.grievance_id and b.grievance_id<>a.grievance_id
             and a.link_status<>'REJECTED' and b.link_status<>'REJECTED') found),'[]'))) end order by n)
   from jsonb_array_elements(r->'cases') with ordinality q(x,n)
   left join grievances g on g.grievance_id=x->>'report' and x->>'protected'='false'),'[]'));

 -- Cases whose latest escalation step belongs to this officer.
 return r||jsonb_build_object('escalatedToMe',coalesce((
   select jsonb_agg(to_jsonb(mine)-'created' order by mine.created desc) from (
     select c.report,c.stage,e.level,e.trigger,e.due,e.created
     from resolution_cases c join grievances g on g.grievance_id=c.report
     join lateral (select * from case_escalations where report=c.report order by level desc limit 1) e on true
     where c.district=m.district and c.stage<>'CLOSED' and e.owner=m.id
       and (m.clearance or not (g.sensitive or g.identity_hiding))
     order by e.created desc limit 10) mine),'[]'));
end $$;
revoke execute on function resolution_workspace(text,text,jsonb),notify_escalation_owner() from public,anon,authenticated;
do $$ begin
 if exists(select from pg_roles where rolname='service_role') then
  revoke execute on function workspace_before_row_ai(text,text,jsonb) from service_role;
  grant execute on function resolution_workspace(text,text,jsonb) to service_role;
 end if;
end $$;
