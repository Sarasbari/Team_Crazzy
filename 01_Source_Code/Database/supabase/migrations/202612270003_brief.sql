-- Only enrich reports already visible through the district workspace.
create or replace function district_interventions(p_auth text,p_source text)
returns jsonb language sql stable set search_path=public as $$
  select coalesce(jsonb_object_agg(c.report,jsonb_strip_nulls(jsonb_build_object(
    'priority',g.priority,
    'impact',case when not (g.sensitive or g.identity_hiding) then g.decision_evidence#>'{reported_impact,count}' end,
    'recurrence',case when not (g.sensitive or g.identity_hiding) then g.decision_evidence->'recurrence' end,
    'alert',(select l.action from action_logs l where l.grievance_id=c.report and l.actor='SLA_MONITOR'
      and l.created_at>=g.created_at and l.result->>'due' is not null
      and (l.result->>'due')::timestamptz=g.due_at order by l.created_at desc limit 1)
  ))),'{}'::jsonb)
  from resolution_sessions s join resolution_members m on s.member=m.id
    join resolution_cases c on c.district=m.district join grievances g on g.grievance_id=c.report
  where s.token=p_auth and s.expires>now() and m.active and m.role='admin' and m.valid_from<=now()
    and (m.valid_until is null or m.valid_until>now()) and g.data_origin=p_source and c.stage<>'CLOSED'
$$;
revoke execute on function district_interventions(text,text) from public,anon,authenticated;
do $$ begin
 if exists(select 1 from pg_roles where rolname='service_role') then
   grant execute on function district_interventions(text,text) to service_role;
 end if;
end $$;
