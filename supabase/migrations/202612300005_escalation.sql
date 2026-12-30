-- A citizen dispute or a missed deadline moves the same case up one level:
-- duty officer -> supervisor -> senior officer -> human intervention. Each trigger counts once.
-- Ownership is accountability only: it does not stop another officer acting on the case.

-- Deadlines that had already passed before this was switched on are left alone.
create table if not exists escalation_settings(
  one boolean primary key default true check(one),
  active_since timestamptz not null default now()
);
insert into escalation_settings default values on conflict do nothing;

create table if not exists case_escalations(
  id bigint generated always as identity primary key,
  report text not null references resolution_cases on delete cascade,
  level int not null check(level between 1 and 3),
  trigger text not null check(trigger in ('DISPUTE','DEADLINE')),
  trigger_key text not null unique,
  owner uuid references resolution_members,
  -- The deadline in force when this step happened; kept as history.
  previous_due timestamptz,
  due timestamptz,
  reason text,
  created timestamptz not null,
  unique(report,level)
);
alter table escalation_settings enable row level security;
alter table case_escalations enable row level security;
revoke all on escalation_settings,case_escalations from public,anon,authenticated;

create or replace function escalate_case(rid text,why text,key text,note text,clock timestamptz)
returns void language plpgsql set search_path=public as $$
declare
  c resolution_cases; g grievances; last case_escalations; next_level int; holder uuid;
begin
  select * into c from resolution_cases where report=rid for update;
  if not found then return; end if;
  if exists(select from case_escalations where trigger_key=key) then return; end if;
  select * into g from grievances where grievance_id=rid;
  select * into last from case_escalations where report=rid order by level desc limit 1;
  next_level:=coalesce(last.level,0)+1;
  if next_level>3 then return; end if;

  -- A level with nobody to take it is passed over rather than left waiting.
  while next_level<3 loop
    select id into holder from resolution_members where active and role='officer' and district=c.district
      and level=case next_level when 1 then 'supervisor' else 'senior' end
      and valid_from<=now() and (valid_until is null or valid_until>now())
      and (clearance or not (g.sensitive or g.identity_hiding)) order by person limit 1;
    exit when holder is not null;
    next_level:=next_level+1;
  end loop;

  insert into case_escalations(report,level,trigger,trigger_key,owner,previous_due,due,reason,created)
    values(rid,next_level,why,key,holder,case when last.level is null then g.due_at else last.due end,
      case when next_level<3 then clock+interval '48 hours' end,note,clock);
  update resolution_cases set escalated=true,
    revision=revision+case when why='DEADLINE' then 1 else 0 end where report=rid;
  -- Appears on the case timeline and queues the existing mock notification.
  insert into resolution_events(district,report,job,actor,action,stage,reason,revision,department,created)
    values(c.district,rid,c.job,'SYSTEM','ESCALATE',c.stage,
      case why when 'DISPUTE' then 'Citizen disputed the result' else 'Deadline missed' end,
      c.revision,c.department,clock);
end $$;

-- Reopening the case is the dispute. The case keeps its number and history.
create or replace function escalate_dispute() returns trigger language plpgsql set search_path=public as $$
begin
  perform escalate_case(new.report,'DISPUTE','dispute:'||new.id,new.reason,now());
  return new;
end $$;
drop trigger if exists escalation_on_dispute on resolution_events;
create trigger escalation_on_dispute after insert on resolution_events for each row
  when (new.report is not null and new.action in ('APPEAL','DISPUTE'))
  execute function escalate_dispute();

-- One level at most per case in a run: the next deadline starts from the clock.
create or replace function escalate_overdue(scope_district text,clock timestamptz,only_report text)
returns void language plpgsql set search_path=public as $$
declare item record;
begin
  for item in
    select c.report,coalesce(e.level,0) as level
    from resolution_cases c join grievances g on g.grievance_id=c.report
    left join lateral (select level,due from case_escalations x where x.report=c.report
      order by level desc limit 1) e on true
    where c.district=scope_district and c.stage not in ('CLOSED','RESPONSE')
      and (only_report is null or c.report=only_report)
      and case when e.level is null
        then g.due_at<=clock and g.due_at>=(select active_since from escalation_settings)
        else e.level<3 and e.due<=clock end
    order by c.report limit 200
  loop
    perform escalate_case(item.report,'DEADLINE','deadline:'||item.report||':'||item.level,
      'Deadline missed',clock);
  end loop;
end $$;

-- For the scheduled maintenance run.
create or replace function escalate_sweep() returns void language plpgsql set search_path=public as $$
declare area text;
begin
  for area in select distinct district from resolution_cases loop
    perform escalate_overdue(area,now(),null);
  end loop;
end $$;

create or replace function escalation_steps(rid text,named boolean) returns jsonb
language sql stable set search_path=public as $$
  select coalesce(jsonb_agg(jsonb_build_object('level',e.level,'trigger',e.trigger,'at',e.created,
      'previousDue',e.previous_due,'due',e.due,'owner',case when named then x.person end,
      'reason',e.reason) order by e.level),'[]'::jsonb)
  from case_escalations e left join resolution_members x on x.id=e.owner where e.report=rid
$$;

create or replace function escalation_check(p_auth text,p_op text,p_input jsonb) returns jsonb
language plpgsql security definer set search_path=public as $$
declare
  m resolution_members; c resolution_cases; g grievances; rid text:=p_input->>'report'; clock timestamptz;
begin
  if p_op='mine' then
    -- The private receipt code is the citizen's proof of ownership.
    select * into strict g from grievances where grievance_id=rid and receipt_hash=p_auth;
    return jsonb_build_object('filed',g.created_at,'originalDue',g.due_at,'steps',escalation_steps(rid,false));
  end if;

  select a.* into strict m from resolution_sessions s join resolution_members a on a.id=s.member
    where s.token=p_auth and s.expires>now() and a.active and a.valid_from<=now()
      and (a.valid_until is null or a.valid_until>now());
  if m.role<>'officer' then raise insufficient_privilege; end if;

  if p_op='jump' then
    -- A demo clock for one made-up case: move just past the deadline now in force.
    select * into strict c from resolution_cases where report=rid and district=m.district;
    select * into strict g from grievances where grievance_id=rid;
    if g.data_origin<>'SYNTHETIC_DEMO' or c.stage in ('CLOSED','RESPONSE')
      or ((g.sensitive or g.identity_hiding) and not m.clearance) then
      raise check_violation;
    end if;
    select coalesce((select due from case_escalations where report=rid order by level desc limit 1),g.due_at)
      into clock;
    if clock is null then raise check_violation; end if;
    perform escalate_overdue(m.district,greatest(clock+interval '1 minute',now()),rid);
  elsif p_op='list' then
    perform escalate_overdue(m.district,now(),null);
  else
    raise check_violation;
  end if;

  return jsonb_build_object('cases',coalesce((
    select jsonb_agg(row order by mine desc,latest desc) from (
      select jsonb_build_object('report',x.report,'stage',x.stage,'filed',b.created_at,'originalDue',b.due_at,
          'demo',b.data_origin='SYNTHETIC_DEMO','mine',coalesce(e.owner=m.id,false) and x.stage<>'CLOSED',
          'steps',escalation_steps(x.report,true),
          'timeline',(select jsonb_agg(jsonb_build_object('action',v.action,'stage',v.stage,'at',v.created)
            order by v.id) from resolution_events v where v.report=x.report)) as row,
        coalesce(e.owner=m.id,false) and x.stage<>'CLOSED' as mine, e.created as latest
      from resolution_cases x join grievances b on b.grievance_id=x.report
      join lateral (select owner,created from case_escalations where report=x.report
        order by level desc limit 1) e on true
      where x.district=m.district and (m.clearance or not (b.sensitive or b.identity_hiding))
      order by mine desc,latest desc limit 50
    ) listed),'[]'::jsonb));
end $$;

revoke execute on function escalate_case(text,text,text,text,timestamptz),escalate_dispute(),
  escalate_overdue(text,timestamptz,text),escalate_sweep(),escalation_steps(text,boolean),
  escalation_check(text,text,jsonb) from public,anon,authenticated;
do $$ begin
  if exists(select from pg_roles where rolname='service_role') then
    grant select,insert on case_escalations to service_role;
    grant select on escalation_settings to service_role;
    grant execute on function escalate_case(text,text,text,text,timestamptz),
      escalate_overdue(text,timestamptz,text),escalate_sweep(),escalation_steps(text,boolean),
      escalation_check(text,text,jsonb) to service_role;
  end if;
end $$;
