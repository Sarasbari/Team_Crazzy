-- A missing reply earns a reminder, then human attention. It never closes, confirms or changes a case.

create table if not exists resolution_followups(
  report text not null references resolution_cases,
  reason text not null check(reason in ('QUESTION','CONFIRMATION','DETAILS')),
  since timestamptz not null,
  reminded_at timestamptz not null,
  flagged_at timestamptz,
  primary key(report,reason,since)
);
alter table resolution_followups enable row level security;
revoke all on resolution_followups from public,anon,authenticated;

-- What each case is waiting on the citizen for, and since when.
create or replace function followup_waits(scope_district text)
returns table(report text, reason text, since timestamptz, urgent_priority boolean, due timestamptz, open boolean, demo boolean)
language sql stable set search_path=public as $$
  select c.report,
    w.reason,
    w.since,
    coalesce(g.priority in ('HIGH','CRITICAL'),false),
    g.due_at,
    c.stage<>'CLOSED',
    g.data_origin='SYNTHETIC_DEMO'
  from resolution_cases c join grievances g on g.grievance_id=c.report
  cross join lateral (
    select 'QUESTION' as reason,
      coalesce((select max(e.created) from resolution_events e where e.report=c.report and e.stage='NEEDS_INFO'
        and e.action='ASK'),c.observed) as since
      where c.stage='NEEDS_INFO'
    union all
    select 'CONFIRMATION', c.closed_at
      where c.stage='CLOSED' and c.outcome='OFFICER_COMPLETED' and c.closed_at is not null
    union all
    -- Only details the active policy actually asks the citizen for; analysis notes are not questions.
    select 'DETAILS', g.created_at
      where c.stage not in ('CLOSED','NEEDS_INFO') and exists(
        select from jsonb_array_elements_text(coalesce(g.missing_fields,'[]'::jsonb)) missing
        where (policy_category(g.category_id)->'requiredFields') ? missing)
  ) w
  where c.district=scope_district
$$;

-- Repeated runs add nothing: each wait is reminded once and flagged once.
create or replace function followup_tick(scope_district text, clock timestamptz, demo_only boolean, only_report text)
returns void language plpgsql set search_path=public as $$
begin
  insert into resolution_followups(report,reason,since,reminded_at)
    select w.report,w.reason,w.since,clock from followup_waits(scope_district) w
    where w.since<=clock-interval '24 hours' and (w.demo or not demo_only)
      and (only_report is null or w.report=only_report)
  on conflict do nothing;

  with flagged as (
    update resolution_followups f set flagged_at=clock from followup_waits(scope_district) w
    where f.report=w.report and f.reason=w.reason and f.since=w.since and f.flagged_at is null
      and w.since<=clock-interval '48 hours' and (w.demo or not demo_only)
      and (only_report is null or w.report=only_report)
      and (w.urgent_priority or (w.open and w.due<clock))
    returning f.report
  )
  insert into resolution_events(district,report,job,actor,action,stage,revision,department)
    select c.district,c.report,c.job,'SYSTEM','NO_REPLY',c.stage,c.revision,c.department
    from flagged join resolution_cases c on c.report=flagged.report;
end $$;

create or replace function followup_check(p_auth text,p_op text,p_input jsonb) returns jsonb
language plpgsql security definer set search_path=public as $$
declare
  m resolution_members; c resolution_cases; rid text:=p_input->>'report'; ahead int;
begin
  if p_op='mine' then
    -- The private receipt code is the citizen's proof of ownership.
    select x.* into strict c from resolution_cases x join grievances g on g.grievance_id=x.report
      where x.report=rid and g.receipt_hash=p_auth;
    perform followup_tick(c.district,now(),false,c.report);
    return jsonb_build_object('waiting',(
      select jsonb_build_object('reason',w.reason,'since',w.since,'remindedAt',f.reminded_at)
      from followup_waits(c.district) w
      join resolution_followups f on f.report=w.report and f.reason=w.reason and f.since=w.since
      where w.report=c.report limit 1));
  end if;

  select a.* into strict m from resolution_sessions s join resolution_members a on a.id=s.member
    where s.token=p_auth and s.expires>now() and a.active and a.valid_from<=now()
      and (a.valid_until is null or a.valid_until>now());
  if m.role<>'officer' then raise insufficient_privilege; end if;

  if p_op='advance' then
    -- A demo clock. It only ever moves made-up cases.
    ahead:=(p_input->>'hours')::int;
    if ahead is null or ahead<1 or ahead>720 then raise check_violation; end if;
    perform followup_tick(m.district,now()+make_interval(hours=>ahead),true,null);
  elsif p_op='list' then
    perform followup_tick(m.district,now(),false,null);
  else
    raise check_violation;
  end if;

  return jsonb_build_object('waiting',coalesce((
    select jsonb_agg(jsonb_build_object('report',w.report,'reason',w.reason,'since',w.since,
        'remindedAt',f.reminded_at,'flaggedAt',f.flagged_at,'demo',w.demo)
      order by f.flagged_at nulls last,w.since,w.report)
    from followup_waits(m.district) w
    join resolution_followups f on f.report=w.report and f.reason=w.reason and f.since=w.since
    join grievances g on g.grievance_id=w.report
    where m.clearance or not (g.sensitive or g.identity_hiding)),'[]'::jsonb));
end $$;

revoke execute on function followup_waits(text),followup_tick(text,timestamptz,boolean,text),
  followup_check(text,text,jsonb) from public,anon,authenticated;
do $$ begin
  if exists(select from pg_roles where rolname='service_role') then
    grant select,insert,update on resolution_followups to service_role;
    grant execute on function followup_check(text,text,jsonb) to service_role;
  end if;
end $$;
