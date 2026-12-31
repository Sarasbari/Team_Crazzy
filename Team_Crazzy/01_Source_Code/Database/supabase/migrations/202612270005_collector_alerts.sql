-- The authenticated list is authoritative for district, membership and clearance.
do $$
begin
 if to_regprocedure('public.workspace_before_alerts(text,text,jsonb)') is null then
   alter function public.resolution_workspace(text,text,jsonb) rename to workspace_before_alerts;
 end if;
end $$;
revoke execute on function workspace_before_alerts(text,text,jsonb) from public,anon,authenticated;

create or replace function resolution_workspace(p_auth text,p_op text,p_input jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare r jsonb; alerts jsonb;
begin
 r:=workspace_before_alerts(p_auth,p_op,p_input);
 if p_op='list' and r->>'role'='admin' then
   with active as (
     select distinct on (c.report) c.report,c.stage,g.priority,g.due_at due,l.action event,
       case l.action when 'SLA_BREACHED' then 3 else 2 end urgency
     from resolution_members m join resolution_cases c on c.district=m.district
     join grievances g on g.grievance_id=c.report
     join category_master k on k.category_id=g.category_id
     join action_logs l on l.grievance_id=c.report and l.actor='SLA_MONITOR'
       and l.idempotency_key=concat('monitor:',c.report,':',extract(epoch from g.due_at),':',l.action)
     where m.id=(r->>'member')::uuid and m.active and m.role='admin'
       and c.stage<>'CLOSED' and g.status in ('Submitted','In Progress')
       and (m.clearance or not(g.sensitive or g.identity_hiding or k.sensitive or k.identity_hiding))
       and l.action in ('SLA_BREACHED','SLA_DEPARTMENT_HEAD','SLA_SUPERVISOR','SLA_PREDICTED','RECURRENCE_REVIEW')
     order by c.report,case l.action when 'SLA_BREACHED' then 1 when 'SLA_DEPARTMENT_HEAD' then 2
       when 'SLA_SUPERVISOR' then 3 when 'SLA_PREDICTED' then 4 else 5 end
   ), ranked as (select *,row_number() over(order by urgency desc,due,report) pos from active)
   select jsonb_build_object('alertCount',count(*),'focus',coalesce(jsonb_agg(to_jsonb(x)-'pos' order by pos)
      filter(where pos<=10),'[]'::jsonb)) into alerts from ranked x;
   return r||alerts;
 end if;
 return r;
end $$;
revoke execute on function resolution_workspace(text,text,jsonb) from public,anon,authenticated;
do $$ begin
 if exists(select from pg_roles where rolname='service_role') then
   revoke execute on function workspace_before_alerts(text,text,jsonb) from service_role;
   grant execute on function resolution_workspace(text,text,jsonb) to service_role;
 end if;
end $$;
