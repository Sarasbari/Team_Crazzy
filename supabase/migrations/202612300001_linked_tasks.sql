-- Linked department tasks under one grievance. Worker subtasks (resolution_tasks) are unchanged.
alter table resolution_members add column if not exists level text not null default 'duty'
  check(level in ('duty','supervisor','senior'));

create table if not exists case_tasks(
  id uuid primary key default gen_random_uuid(),
  report text not null references resolution_cases on delete cascade,
  department text not null references departments(department_id),
  title text not null check(length(trim(title)) between 2 and 150),
  due timestamptz not null,
  required boolean not null default true,
  state text not null default 'OPEN' check(state in ('OPEN','ACTIVE','DONE','FROZEN')),
  -- Departments that held the task since work last happened on it.
  visited text[] not null default '{}',
  progressed boolean not null default false,
  senior uuid references resolution_members,
  revision int not null default 0,
  request uuid not null unique,
  created timestamptz not null default now()
);
create index if not exists case_tasks_report on case_tasks(report);
create index if not exists case_tasks_department on case_tasks(department,state);
-- Prerequisites are chosen when a task is created and can only name older tasks,
-- so a circle of waiting tasks cannot be formed.
create table if not exists case_task_prerequisites(
  task uuid not null references case_tasks on delete cascade,
  prerequisite uuid not null references case_tasks on delete cascade,
  primary key(task,prerequisite), check(task<>prerequisite)
);
create table if not exists case_task_history(
  id bigint generated always as identity primary key,
  task uuid not null references case_tasks on delete cascade,
  actor text not null, action text not null,
  from_department text, to_department text, note text,
  created timestamptz not null default now()
);
alter table case_tasks enable row level security;
alter table case_task_prerequisites enable row level security;
alter table case_task_history enable row level security;
revoke all on case_tasks,case_task_prerequisites,case_task_history from public,anon,authenticated;

create or replace function case_task_ready(p_task uuid) returns boolean
language sql stable set search_path=public as $$
  select not exists(select from case_task_prerequisites p join case_tasks t on t.id=p.prerequisite
    where p.task=p_task and t.state<>'DONE')
$$;

create or replace function case_task(p_auth text,p_op text,p_input jsonb) returns jsonb
language plpgsql security definer set search_path=public as $$
declare
  m resolution_members; c resolution_cases; t case_tasks; prior case_tasks; head resolution_members;
  rid text:=p_input->>'report'; act text:=p_input->>'action'; note text:=nullif(trim(p_input->>'note'),'');
  target text:=p_input->>'department'; restricted boolean; pre uuid; due_at timestamptz;
begin
  select a.* into strict m from resolution_sessions s join resolution_members a on a.id=s.member
    where s.token=p_auth and s.expires>now() and a.active and a.valid_from<=now()
      and (a.valid_until is null or a.valid_until>now());

  if p_op='list' then
    if m.role not in ('officer','department','admin') then raise insufficient_privilege; end if;
    return jsonb_build_object('role',m.role,'level',m.level,'department',m.department,'tasks',(
      select coalesce(jsonb_agg(q.item order by q.created),'[]'::jsonb) from (
        select u.created, jsonb_build_object(
          'id',u.id,'report',u.report,'department',u.department,'title',u.title,'due',u.due,
          'required',u.required,'state',u.state,'revision',u.revision,'ready',case_task_ready(u.id),
          'waitingFor',(select coalesce(jsonb_agg(w.title order by w.created),'[]'::jsonb)
             from case_task_prerequisites p join case_tasks w on w.id=p.prerequisite
             where p.task=u.id and w.state<>'DONE'),
          'senior',(select person from resolution_members where id=u.senior),
          'history',(select coalesce(jsonb_agg(jsonb_build_object('at',h.created,'actor',h.actor,'action',h.action,
             'from',h.from_department,'to',h.to_department,'note',h.note) order by h.id),'[]'::jsonb)
             from case_task_history h where h.task=u.id)) item
        from case_tasks u join resolution_cases x on x.report=u.report
          join grievances g on g.grievance_id=u.report
        where x.district=m.district and (m.clearance or not (g.sensitive or g.identity_hiding))
          and (rid is null or u.report=rid)
          and (m.role='admin'
            or (m.role='officer' and (rid is not null or u.state='FROZEN'))
            or (m.role='department' and u.department=m.department))
      ) q));
  end if;

  if p_op='add' then
    if m.role<>'officer' then raise insufficient_privilege; end if;
    select * into strict c from resolution_cases where report=rid and district=m.district for update;
    select sensitive or identity_hiding into strict restricted from grievances where grievance_id=rid;
    if restricted and not m.clearance then raise insufficient_privilege; end if;
    select * into prior from case_tasks where request=(p_input->>'key')::uuid;
    if found then
      if prior.report<>rid then raise unique_violation; end if;
      return jsonb_build_object('id',prior.id);
    end if;
    due_at:=(p_input->>'due')::timestamptz;
    if c.stage='CLOSED' or due_at<=now() then raise check_violation; end if;
    insert into case_tasks(report,department,title,due,required,request)
      values(rid,target,trim(p_input->>'title'),due_at,coalesce((p_input->>'required')::boolean,true),
        (p_input->>'key')::uuid) returning * into t;
    for pre in select value::uuid from jsonb_array_elements_text(coalesce(p_input->'after','[]'::jsonb)) loop
      -- Same case only, and a task cannot be due before what it waits for.
      perform 1 from case_tasks where id=pre and report=rid and id<>t.id and due<=t.due;
      if not found then raise check_violation; end if;
      insert into case_task_prerequisites values(t.id,pre);
    end loop;
    insert into case_task_history(task,actor,action,to_department) values(t.id,m.person,'ADDED',target);
    insert into resolution_events(district,report,actor,action,stage,department)
      values(c.district,rid,m.id::text,'TASK_ADDED',c.stage,target);
    return jsonb_build_object('id',t.id);
  end if;

  if p_op<>'act' then raise check_violation; end if;
  select * into strict t from case_tasks where id=(p_input->>'task')::uuid for update;
  select * into strict c from resolution_cases where report=t.report and district=m.district for update;
  select sensitive or identity_hiding into strict restricted from grievances where grievance_id=t.report;
  if restricted and not m.clearance then raise insufficient_privilege; end if;
  if t.revision is distinct from (p_input->>'revision')::int then raise unique_violation; end if;

  if act='RESOLVE' then
    -- Only a senior officer ends a stopped hand-off, by naming the responsible department.
    if m.role<>'officer' or m.level<>'senior' then raise insufficient_privilege; end if;
    if t.state<>'FROZEN' or note is null or target is null then raise check_violation; end if;
    insert into case_task_history(task,actor,action,from_department,to_department,note)
      values(t.id,m.person,'SENIOR_DECIDED',t.department,target,note);
    update case_tasks set department=target,state='OPEN',visited='{}',progressed=false,senior=null,
      revision=revision+1 where id=t.id returning * into t;
  else
    if m.role<>'department' or m.department is distinct from t.department then raise insufficient_privilege; end if;
    if t.state in ('DONE','FROZEN') then raise check_violation; end if;
    if act='START' and t.state='OPEN' and case_task_ready(t.id) then
      update case_tasks set state='ACTIVE',progressed=true,revision=revision+1 where id=t.id returning * into t;
      insert into case_task_history(task,actor,action) values(t.id,m.person,'STARTED');
    elsif act='NOTE' and note is not null then
      update case_tasks set progressed=true,revision=revision+1 where id=t.id returning * into t;
      insert into case_task_history(task,actor,action,note) values(t.id,m.person,'PROGRESS',note);
    elsif act='DONE' and t.state='ACTIVE' and note is not null and case_task_ready(t.id) then
      update case_tasks set state='DONE',progressed=true,revision=revision+1 where id=t.id returning * into t;
      insert into case_task_history(task,actor,action,note) values(t.id,m.person,'DONE',note);
    elsif act='TRANSFER' and note is not null and target is not null and target<>t.department then
      if not t.progressed and target=any(t.visited) then
        -- Sent back to a department that already held it, with no work in between.
        select * into head from resolution_members where active and district=m.district and role='officer'
          and level='senior' and valid_from<=now() and (valid_until is null or valid_until>now())
          and (clearance or not restricted) order by person limit 1;
        insert into case_task_history(task,actor,action,from_department,to_department,note)
          values(t.id,m.person,'LOOP_STOPPED',t.department,target,note);
        update case_tasks set state='FROZEN',senior=head.id,revision=revision+1 where id=t.id returning * into t;
        insert into resolution_events(district,report,actor,action,stage,department)
          values(c.district,t.report,m.id::text,'TASK_LOOP_STOPPED',c.stage,t.department);
        perform enqueue_case_event(t.report,'GRIEVANCE_ESCALATED',t.department);
      else
        insert into case_task_history(task,actor,action,from_department,to_department,note)
          values(t.id,m.person,'TRANSFERRED',t.department,target,note);
        update case_tasks set department=target,state='OPEN',progressed=false,
          visited=case when t.progressed then array[t.department] else array_append(t.visited,t.department) end,
          revision=revision+1 where id=t.id returning * into t;
      end if;
    else raise check_violation; end if;
  end if;
  return jsonb_build_object('id',t.id,'state',t.state,'revision',t.revision);
end $$;

-- A case stays open until every required task is done, whichever path tries to close it.
create or replace function case_tasks_hold_case() returns trigger
language plpgsql set search_path=public as $$
begin
  if exists(select from case_tasks where report=new.report and required and state<>'DONE') then
    raise check_violation using message='Required department tasks are not finished';
  end if;
  return new;
end $$;
drop trigger if exists case_tasks_hold on resolution_cases;
create trigger case_tasks_hold before update of stage on resolution_cases for each row
  when (new.stage is distinct from old.stage and new.stage in ('RESPONSE','CLOSED'))
  execute function case_tasks_hold_case();

create or replace function case_tasks_hold_grievance() returns trigger
language plpgsql set search_path=public as $$
begin
  if exists(select from case_tasks where report=new.grievance_id and required and state<>'DONE') then
    raise check_violation using message='Required department tasks are not finished';
  end if;
  return new;
end $$;
drop trigger if exists case_tasks_hold on grievances;
create trigger case_tasks_hold before update of status on grievances for each row
  when (new.status is distinct from old.status and new.status in ('Resolved','Closed'))
  execute function case_tasks_hold_grievance();

revoke execute on function case_task(text,text,jsonb),case_task_ready(uuid),case_tasks_hold_case(),
  case_tasks_hold_grievance() from public,anon,authenticated;
do $$ begin
  if exists(select from pg_roles where rolname='service_role') then
    grant select on case_tasks,case_task_prerequisites,case_task_history to service_role;
    grant execute on function case_task(text,text,jsonb),case_task_ready(uuid) to service_role;
  end if;
end $$;
