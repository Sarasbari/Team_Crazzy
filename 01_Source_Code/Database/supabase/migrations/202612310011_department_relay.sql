-- One complaint, several departments in turn. The case moves to the next
-- department only when an officer accepts the finished work. It stays one case
-- for the citizen and cannot be completed while a department is still to work.
create table if not exists case_steps(
  id bigint generated always as identity primary key,
  report text not null references resolution_cases on delete cascade,
  department text not null references departments(department_id),
  title text not null check(length(trim(title)) between 2 and 150),
  -- The deadline starts when the case is handed over, not when the step is planned.
  days int not null check(days between 1 and 90),
  state text not null default 'WAITING' check(state in ('WAITING','SENT','CANCELLED')),
  request uuid not null unique,
  added_by text not null,
  created timestamptz not null default now(),
  from_department text references departments(department_id),
  handover uuid unique,
  sent timestamptz,
  note text
);
create index if not exists case_steps_report on case_steps(report,state);
create index if not exists case_steps_waiting on case_steps(department) where state='WAITING';
alter table case_steps enable row level security;
revoke all on case_steps from public,anon,authenticated;

create or replace function case_steps_hold_case() returns trigger
language plpgsql set search_path=public as $$
begin
  if exists(select from case_steps where report=new.report and state='WAITING') then
    raise check_violation using message='Another department is still to work on this case';
  end if;
  return new;
end $$;
drop trigger if exists case_steps_hold on resolution_cases;
create trigger case_steps_hold before update of stage on resolution_cases for each row
  when (new.stage is distinct from old.stage and new.stage in ('RESPONSE','CLOSED'))
  execute function case_steps_hold_case();

create or replace function case_steps_hold_grievance() returns trigger
language plpgsql set search_path=public as $$
begin
  if exists(select from case_steps where report=new.grievance_id and state='WAITING') then
    raise check_violation using message='Another department is still to work on this case';
  end if;
  return new;
end $$;
drop trigger if exists case_steps_hold on grievances;
create trigger case_steps_hold before update of status on grievances for each row
  when (new.status is distinct from old.status and new.status in ('Resolved','Closed'))
  execute function case_steps_hold_grievance();

create or replace function case_step(p_auth text,p_op text,p_input jsonb) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  m resolution_members; c resolution_cases; g grievances; s case_steps; j resolution_orders;
  rid text:=p_input->>'report'; said text:=nullif(trim(p_input->>'note'),''); target text:=p_input->>'department';
  restricted boolean; previous text; words text; finished text; due_new timestamptz; press uuid;
begin
  if p_op='mine' then
    -- The private receipt code is the citizen's proof of ownership.
    select * into strict g from grievances where grievance_id=rid and receipt_hash=p_auth;
    select * into c from resolution_cases where report=rid;
    if not found or case_protected(g) then return jsonb_build_object('total',1,'done',0); end if;
    return jsonb_build_object('department',c.department,
      'total',1+(select count(*) from case_steps where report=rid and state<>'CANCELLED'),
      'done',(select count(*) from case_steps where report=rid and state='SENT')
        +case when c.stage in ('RESPONSE','CLOSED') then 1 else 0 end);
  end if;

  select a.* into strict m from resolution_sessions x join resolution_members a on a.id=x.member
    where x.token=p_auth and x.expires>now() and a.active and a.valid_from<=now()
      and (a.valid_until is null or a.valid_until>now());
  if m.role not in ('officer','department','admin') then raise insufficient_privilege; end if;

  -- Without a case: what is coming to this department later.
  if p_op='list' and rid is null then
    return jsonb_build_object('role',m.role,'steps',coalesce((
      select jsonb_agg(jsonb_build_object('id',w.id,'report',w.report,'department',w.department,
          -- Before routing, name the department the category belongs to.
          'from',coalesce(x.department,
            (select responsible_department_id from category_master where category_id=b.category_id)),
          'title',w.title,'days',w.days,'state',w.state) order by w.created,w.id)
      from case_steps w join resolution_cases x on x.report=w.report
        join grievances b on b.grievance_id=w.report
      where w.state='WAITING' and m.role='department' and w.department=m.department
        and x.district=m.district and x.stage<>'CLOSED'
        and (m.clearance or not (b.sensitive or b.identity_hiding))),'[]'::jsonb));
  end if;

  select * into strict c from resolution_cases where report=rid and district=m.district for update;
  select * into strict g from grievances where grievance_id=rid;
  restricted:=g.sensitive or g.identity_hiding;
  if restricted and not m.clearance then raise insufficient_privilege; end if;

  if p_op='list' then
    if m.role='department' and c.department is distinct from m.department then raise insufficient_privilege; end if;
    return jsonb_build_object('role',m.role,'stage',c.stage,'department',c.department,'steps',coalesce((
      select jsonb_agg(jsonb_build_object('id',w.id,'report',w.report,'department',w.department,
          'from',w.from_department,'title',w.title,'days',w.days,'state',w.state,'sent',w.sent) order by w.id)
      from case_steps w where w.report=rid and w.state<>'CANCELLED'),'[]'::jsonb));
  end if;

  if m.role<>'officer' then raise insufficient_privilege; end if;

  -- What the suggestion needs to read. Protected complaints are never sent to a model.
  if p_op='context' then
    if restricted then raise check_violation; end if;
    return jsonb_build_object('category',g.category_id,'stage',c.stage,
      'department',coalesce(c.department,
        (select responsible_department_id from category_master where category_id=g.category_id)),
      'description',citizen_safe_text(rid,g.complaint_text),
      'planned',(select count(*) from case_steps where report=rid and state<>'CANCELLED'));
  end if;

  if p_op='add' then
    if restricted then raise check_violation; end if;
    select * into s from case_steps where request=(p_input->>'key')::uuid;
    if found then
      if s.report<>rid then raise unique_violation; end if;
      return jsonb_build_object('id',s.id);
    end if;
    if c.stage in ('RESPONSE','CLOSED') then raise check_violation; end if;
    select department into previous from case_steps where report=rid and state='WAITING' order by id desc limit 1;
    previous:=coalesce(previous,c.department,
      (select responsible_department_id from category_master where category_id=g.category_id));
    if target is not distinct from previous
      or (select count(*) from case_steps where report=rid and state<>'CANCELLED')>=3 then
      raise check_violation;
    end if;
    insert into case_steps(report,department,title,days,request,added_by)
      values(rid,target,trim(p_input->>'title'),(p_input->>'days')::int,(p_input->>'key')::uuid,m.person)
      returning * into s;
    insert into resolution_events(district,report,actor,action,stage,department)
      values(c.district,rid,m.id::text,'STEP_ADDED',c.stage,target);
    return jsonb_build_object('id',s.id);
  end if;

  if p_op='remove' then
    update case_steps set state='CANCELLED',note=said
      where id=(p_input->>'step')::bigint and report=rid and state='WAITING' and said is not null
      returning * into s;
    if not found then raise check_violation; end if;
    insert into resolution_events(district,report,actor,action,stage,reason,department)
      values(c.district,rid,m.id::text,'STEP_CANCELLED',c.stage,said,s.department);
    return jsonb_build_object('id',s.id);
  end if;

  if p_op<>'send' then raise check_violation; end if;
  press:=(p_input->>'key')::uuid;
  select * into s from case_steps where handover=press;
  if found then
    if s.report<>rid then raise unique_violation; end if;
    return jsonb_build_object('report',rid,'stage',c.stage,'department',c.department,'revision',c.revision);
  end if;
  if c.revision is distinct from (p_input->>'revision')::int then raise unique_violation; end if;
  select * into s from case_steps where report=rid and state='WAITING' order by id limit 1 for update;
  if not found or c.stage<>'VERIFY' or said is null then raise check_violation; end if;

  -- The same checks as completing a case: finished work, checked by someone else.
  select * into strict j from resolution_orders where id=c.job for update;
  if j.stage not in ('VERIFY','VERIFIED') or j.disputed or j.evidence is null
    or not coalesce(coalesce(j.supervisor,c.acknowledged_by)<>m.person
      and j.proof_by<>m.person and c.acknowledged_by<>m.person,false) then
    raise check_violation;
  end if;
  if evidence_doubtful(c.job) and not exists(select from resolution_evidence_decisions
      where job=c.job and proofs=evidence_proofs(c.job)) then
    raise check_violation using message='Doubtful repair evidence needs an officer reason';
  end if;
  update resolution_orders set verified=coalesce(verified,now()),stage='VERIFIED' where id=c.job;

  select department_name into finished from departments where department_id=c.department;
  words:=left(s.title||'. '||finished||' finished: '||j.evidence||' Officer: '||said,500);
  due_new:=now()+make_interval(days=>s.days);

  perform set_config('nivaran.resolution',rid,true);
  perform assign_grievance_tx(rid,s.department,m.person,'HUMAN_ASSIGNED','In Progress','relay:'||press,words);
  update grievances set due_at=due_new where grievance_id=rid;
  -- A deadline the previous department missed does not count against this one.
  update case_escalations set due=due_new
    where id=(select id from case_escalations where report=rid order by level desc limit 1) and due is not null;
  update resolution_cases set stage='ASSIGNED',department=s.department,job=null,assigned_at=now(),
    accepted_at=null,acknowledged_by=null,verified_at=null,deadline=null,delivered_at=null,note=words,
    public_note=null,reminder_at=null,escalated=false,cycle=cycle+1,revision=revision+1
    where report=rid returning * into c;
  perform set_config('nivaran.resolution','',true);

  update case_steps set state='SENT',from_department=j.department,handover=press,sent=now(),
    note=said where id=s.id;
  -- Recorded as an assignment, so it reads as an instruction and leads the new queue.
  insert into resolution_events(district,report,actor,action,stage,reason,revision,department)
    values(c.district,rid,m.id::text,'ASSIGN','ASSIGNED',words,c.revision,s.department);
  return jsonb_build_object('report',rid,'stage',c.stage,'department',c.department,'revision',c.revision);
end $$;

revoke execute on function case_step(text,text,jsonb),case_steps_hold_case(),case_steps_hold_grievance()
  from public,anon,authenticated;
do $$ begin
  if exists(select from pg_roles where rolname='service_role') then
    grant select on case_steps to service_role;
    grant execute on function case_step(text,text,jsonb) to service_role;
  end if;
end $$;
