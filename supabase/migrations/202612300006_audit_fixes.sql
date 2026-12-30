-- Fixes found by the end-to-end audit: policy escalation windows, task cancellation,
-- hand-offs stopped with no senior officer, and scheduled citizen reminders.

alter table case_tasks drop constraint if exists case_tasks_state_check;
alter table case_tasks add constraint case_tasks_state_check
  check(state in ('OPEN','ACTIVE','DONE','FROZEN','CANCELLED'));

create or replace function case_task_ready(p_task uuid) returns boolean
language sql stable set search_path=public as $$
  select not exists(select from case_task_prerequisites p join case_tasks t on t.id=p.prerequisite
    where p.task=p_task and t.state not in ('DONE','CANCELLED'))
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
    return jsonb_build_object('role',m.role,'level',m.level,'department',m.department,
      -- With no senior officer named, any officer may decide a stopped hand-off.
      'seniorNamed',exists(select from resolution_members s where s.active and s.district=m.district and s.role='officer'
        and s.level='senior' and s.valid_from<=now() and (s.valid_until is null or s.valid_until>now())),
      'tasks',(
      select coalesce(jsonb_agg(q.item order by q.created),'[]'::jsonb) from (
        select u.created, jsonb_build_object(
          'id',u.id,'report',u.report,'department',u.department,'title',u.title,'due',u.due,
          'required',u.required,'state',u.state,'revision',u.revision,'ready',case_task_ready(u.id),
          'waitingFor',(select coalesce(jsonb_agg(w.title order by w.created),'[]'::jsonb)
             from case_task_prerequisites p join case_tasks w on w.id=p.prerequisite
             where p.task=u.id and w.state not in ('DONE','CANCELLED')),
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

  if act='CANCEL' then
    -- A task that should not exist is withdrawn with a reason. It stays in the history.
    if m.role<>'officer' then raise insufficient_privilege; end if;
    if t.state in ('DONE','CANCELLED') or note is null then raise check_violation; end if;
    update case_tasks set state='CANCELLED',revision=revision+1 where id=t.id returning * into t;
    insert into case_task_history(task,actor,action,note) values(t.id,m.person,'CANCELLED',note);
    insert into resolution_events(district,report,actor,action,stage,department)
      values(c.district,t.report,m.id::text,'TASK_CANCELLED',c.stage,t.department);
  elsif act='RESOLVE' then
    -- A senior officer ends a stopped hand-off by naming the responsible department.
    if m.role<>'officer' or (m.level<>'senior' and exists(select from resolution_members s where s.active
        and s.district=m.district and s.role='officer' and s.level='senior' and s.valid_from<=now()
        and (s.valid_until is null or s.valid_until>now()) and (s.clearance or not restricted))) then
      raise insufficient_privilege;
    end if;
    if t.state<>'FROZEN' or note is null or target is null then raise check_violation; end if;
    insert into case_task_history(task,actor,action,from_department,to_department,note)
      values(t.id,m.person,'SENIOR_DECIDED',t.department,target,note);
    update case_tasks set department=target,state='OPEN',visited='{}',progressed=false,senior=null,
      revision=revision+1 where id=t.id returning * into t;
  else
    if m.role<>'department' or m.department is distinct from t.department then raise insufficient_privilege; end if;
    if t.state in ('DONE','FROZEN','CANCELLED') then raise check_violation; end if;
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
          and valid_from<=now() and (valid_until is null or valid_until>now())
          and (clearance or not restricted)
          -- Without a senior officer, the next most senior one takes it.
          order by case level when 'senior' then 1 when 'supervisor' then 2 else 3 end,person limit 1;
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

create or replace function case_tasks_hold_case() returns trigger
language plpgsql set search_path=public as $$
begin
  if exists(select from case_tasks where report=new.report and required and state not in ('DONE','CANCELLED')) then
    raise check_violation using message='Required department tasks are not finished';
  end if;
  return new;
end $$;

create or replace function case_tasks_hold_grievance() returns trigger
language plpgsql set search_path=public as $$
begin
  if exists(select from case_tasks where report=new.grievance_id and required and state not in ('DONE','CANCELLED')) then
    raise check_violation using message='Required department tasks are not finished';
  end if;
  return new;
end $$;

create or replace function escalate_case(rid text,why text,key text,note text,clock timestamptz)
returns void language plpgsql set search_path=public as $$
declare
  c resolution_cases; g grievances; last case_escalations; next_level int; holder uuid; hours int;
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

  -- Supervisor and senior windows come from the active policy; before one is active, 24 and 12.
  hours:=case next_level
    when 1 then coalesce((policy_category(g.category_id)->'escalationHours'->>0)::int,24)
    when 2 then coalesce((policy_category(g.category_id)->'escalationHours'->>1)::int,12) end;

  insert into case_escalations(report,level,trigger,trigger_key,owner,previous_due,due,reason,created)
    values(rid,next_level,why,key,holder,case when last.level is null then g.due_at else last.due end,
      case when next_level<3 then clock+make_interval(hours=>hours) end,note,clock);
  update resolution_cases set escalated=true,
    revision=revision+case when why='DEADLINE' then 1 else 0 end where report=rid;
  -- Appears on the case timeline and queues the existing mock notification.
  insert into resolution_events(district,report,job,actor,action,stage,reason,revision,department,created)
    values(c.district,rid,c.job,'SYSTEM','ESCALATE',c.stage,
      case why when 'DISPUTE' then 'Citizen disputed the result' else 'Deadline missed' end,
      c.revision,c.department,clock);
end $$;

-- For the scheduled maintenance run. Each wait is still reminded once and flagged once.
create or replace function followup_sweep() returns void language plpgsql security definer set search_path=public as $$
declare area text;
begin
  for area in select distinct district from resolution_cases loop
    perform followup_tick(area,now(),false,null);
  end loop;
end $$;

revoke execute on function followup_sweep() from public,anon,authenticated;
do $$ begin
  if exists(select from pg_roles where rolname='service_role') then
    grant execute on function followup_sweep() to service_role;
  end if;
end $$;
