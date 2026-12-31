-- Versioned policy activation. Additive: no existing table, function or row is altered here.
-- The application computes decisions; this file applies them in one transaction.
create table if not exists policy_state(
  id boolean primary key default true check(id), version int not null default 1, hash text
);
insert into policy_state(id) values(true) on conflict do nothing;
create table if not exists policy_versions(
  version int primary key, hash text not null, snapshot jsonb not null,
  activated_by text not null, activated_at timestamptz not null default now()
);
create table if not exists policy_log(
  id bigint generated always as identity primary key, version int not null, hash text,
  outcome text not null check(outcome in ('ACTIVATED','UNCHANGED','REJECTED','RESET')),
  actor text not null, errors jsonb not null default '[]', cases_changed int not null default 0,
  created_at timestamptz not null default now()
);
-- Saved answers for any case. Only rows with reevaluate set (demo cases) are re-decided on activation.
create table if not exists policy_cases(
  report text primary key references grievances(grievance_id) on delete cascade,
  answers jsonb not null default '{}', version int, decision jsonb,
  reevaluate boolean not null default false
);
create table if not exists policy_decisions(
  id bigint generated always as identity primary key, log bigint not null references policy_log,
  report text not null references grievances(grievance_id) on delete cascade,
  version int not null, decision jsonb, held text, previous jsonb not null,
  created_at timestamptz not null default now()
);
alter table policy_state enable row level security;
alter table policy_versions enable row level security;
alter table policy_log enable row level security;
alter table policy_cases enable row level security;
alter table policy_decisions enable row level security;
revoke all on policy_state,policy_versions,policy_log,policy_cases,policy_decisions from public,anon,authenticated;

create or replace function policy_open_cases() returns jsonb
language sql stable security invoker set search_path=public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'report',p.report,'categoryId',g.category_id,'taluka',g.normalized_taluka,
    'submittedOn',g.submission_date,'answers',p.answers) order by p.report),'[]'::jsonb)
  from policy_cases p join grievances g on g.grievance_id=p.report
  where p.reevaluate and g.status in ('Submitted','In Progress') and g.category_id is not null
    and g.normalized_taluka is not null and g.workflow_stage not in ('ANALYSIS_PENDING','ANALYZING')
$$;

-- Demo-only. Marks a case for re-evaluation and may move its filing date earlier.
create or replace function policy_mark_demo_case(p_report text,p_answers jsonb,p_submitted_on date default null)
returns void language plpgsql security invoker set search_path=public as $$
declare g grievances; shift int;
begin
  perform 1 from policy_state for update;
  select * into strict g from grievances where grievance_id=p_report and status in ('Submitted','In Progress') for update;
  shift:=g.submission_date-coalesce(p_submitted_on,g.submission_date);
  if shift<0 then raise check_violation; end if;
  if shift>0 then
    perform set_config('nivaran.resolution',p_report,true);
    update grievances set submission_date=p_submitted_on,created_at=created_at-make_interval(days=>shift),
      due_at=due_at-make_interval(days=>shift) where grievance_id=p_report;
    perform set_config('nivaran.resolution','',true);
  end if;
  insert into policy_cases(report,answers,reevaluate) values(p_report,coalesce(p_answers,'{}'),true)
    on conflict(report) do update set answers=policy_cases.answers||excluded.answers,reevaluate=true;
end $$;

create or replace function policy_log_rejection(p_version int,p_actor text,p_errors jsonb) returns void
language sql security invoker set search_path=public as $$
  insert into policy_log(version,outcome,actor,errors) values(p_version,'REJECTED',p_actor,p_errors)
$$;

create or replace function policy_activate(p_input jsonb) returns jsonb
language plpgsql security invoker set search_path=public as $$
declare
  st policy_state; g grievances; c resolution_cases;
  v int:=(p_input->>'version')::int; h text:=p_input->>'hash'; who text:=p_input->>'actor';
  is_reset boolean:=coalesce((p_input->>'reset')::boolean,false);
  entry bigint; item jsonb; d jsonb; rid text; hold text; target text; new_due timestamptz; new_missing jsonb;
  enrolled boolean; changed int:=0; held jsonb:='[]'; kept jsonb:='[]'; old record; cause text; previous jsonb;
begin
  -- One activation at a time.
  select * into strict st from policy_state for update;
  if not is_reset then
    if v=st.version and h=st.hash then
      insert into policy_log(version,hash,outcome,actor) values(v,h,'UNCHANGED',who);
      return jsonb_build_object('outcome','UNCHANGED','casesChanged',0);
    end if;
    cause:=case when v<st.version then 'V'||v||' is older than the active V'||st.version
      when v=st.version and st.hash is not null then 'V'||v||' is already active with different contents' end;
    if cause is not null then
      insert into policy_log(version,hash,outcome,actor,errors)
        values(v,h,'REJECTED',who,jsonb_build_array(jsonb_build_object('file','','row',0,'cause',cause)));
      return jsonb_build_object('outcome','REJECTED','casesChanged',0,
        'errors',jsonb_build_array(jsonb_build_object('file','','row',0,'cause',cause)));
    end if;
  end if;

  -- Decisions were computed outside this transaction. Refuse them if any open demo case moved since.
  perform 1 from grievances where grievance_id in (select report from policy_cases) order by grievance_id for update;
  if coalesce((select jsonb_agg(e-'decision' order by e->>'report') from jsonb_array_elements(p_input->'cases') e),'[]'::jsonb)
     is distinct from policy_open_cases() then
    raise exception 'Cases changed during activation' using errcode='40001';
  end if;

  insert into departments
    select * from jsonb_populate_recordset(null::departments,p_input->'departments')
  on conflict(department_id) do update set
    department_name=excluded.department_name,service_scope=excluded.service_scope,
    jurisdiction_type=excluded.jurisdiction_type,jurisdiction_mapping=excluded.jurisdiction_mapping,
    contact_email_demo=excluded.contact_email_demo,contact_channel=excluded.contact_channel,
    mock_webhook_id=excluded.mock_webhook_id,is_real_contact=excluded.is_real_contact,notes=excluded.notes;
  insert into category_master
    select * from jsonb_populate_recordset(null::category_master,p_input->'categories')
  on conflict(category_id) do update set
    category=excluded.category,subcategory=excluded.subcategory,
    responsible_department_id=excluded.responsible_department_id,
    responsible_department=excluded.responsible_department,default_assignee=excluded.default_assignee,
    sla_days=excluded.sla_days,sensitive=excluded.sensitive,identity_hiding=excluded.identity_hiding,
    default_priority=excluded.default_priority,auto_resolution_allowed=excluded.auto_resolution_allowed,
    policy_note=excluded.policy_note;

  insert into policy_versions(version,hash,snapshot,activated_by) values(v,h,p_input->'snapshot',who)
    on conflict(version) do update set hash=excluded.hash,snapshot=excluded.snapshot,
      activated_by=excluded.activated_by,activated_at=now();
  update policy_state set version=v,hash=h;
  insert into policy_log(version,hash,outcome,actor)
    values(v,h,case when is_reset then 'RESET' else 'ACTIVATED' end,who) returning id into entry;

  for item in select value from jsonb_array_elements(p_input->'cases') loop
    rid:=item->>'report'; d:=nullif(item->'decision','null'::jsonb); hold:=null;
    select * into strict g from grievances where grievance_id=rid;
    previous:=jsonb_build_object('department',g.department_id,'slaDays',g.sla_days,'dueAt',g.due_at,'missing',g.missing_fields);
    if d is null then
      held:=held||jsonb_build_object('report',rid,'reason','CATEGORY_NOT_IN_VERSION');
      insert into policy_decisions(log,report,version,held,previous) values(entry,rid,v,'CATEGORY_NOT_IN_VERSION',previous);
      continue;
    end if;
    select * into c from resolution_cases where report=rid for update;
    enrolled:=found;
    target:=d->>'departmentId';
    -- A change of owner never rewrites finished field work or another report's work order.
    if enrolled and c.department is not null and c.department<>target then
      if c.stage in ('VERIFY','RESPONSE','DISPUTED','APPEAL','INSPECTION') then hold:='WORK_AWAITING_REVIEW';
      elsif c.job is not null and exists(select from resolution_cases where job=c.job and report<>rid) then
        hold:='SHARED_WORK_ORDER';
      elsif c.job is not null and exists(select from resolution_orders where id=c.job and site is not null) then
        hold:='SITE_WORK_ORDER';
      end if;
    end if;
    if hold is not null then
      target:=g.department_id;
      held:=held||jsonb_build_object('report',rid,'reason',hold);
    end if;
    new_due:=((g.submission_date+(d->>'slaDays')::int)+(g.created_at at time zone 'Asia/Kolkata')::time)
      at time zone 'Asia/Kolkata';
    new_missing:=(d->'missingFields')||(d->'invalidFields');

    perform set_config('nivaran.resolution',rid,true);
    update grievances set department_id=target,sla_days=(d->>'slaDays')::int,due_at=new_due,missing_fields=new_missing,
      sensitive=sensitive or (d->'reviewReasons') ? 'SENSITIVE',
      identity_hiding=identity_hiding or (d->>'protected')::boolean,
      workflow_stage=case when (d->>'reviewRequired')::boolean and workflow_stage='AUTO_ASSIGNED'
        then 'REVIEW_PENDING' else workflow_stage end
    where grievance_id=rid;
    perform set_config('nivaran.resolution','',true);

    if enrolled and hold is null and c.department is not null and c.department<>target then
      update resolution_cases set department=target,assigned_at=now(),accepted_at=null,
        -- A question still waiting on the citizen or the officer stays open.
        stage=case when c.stage in ('NEEDS_INFO','ROUTING') then c.stage else 'ASSIGNED' end,
        acknowledged_by=null,revision=revision+1 where report=rid;
      -- The same work order moves with the case, so no second one is created.
      update resolution_orders set department=target,worker=null,stage='ACCEPTED',revision=revision+1 where id=c.job;
    end if;

    insert into policy_decisions(log,report,version,decision,held,previous) values(entry,rid,v,d,hold,previous);
    update policy_cases set version=v,decision=d where report=rid;

    if g.department_id is distinct from target or g.sla_days is distinct from (d->>'slaDays')::int
       or g.due_at is distinct from new_due or g.missing_fields is distinct from new_missing then
      changed:=changed+1;
      insert into action_logs(grievance_id,actor,action,arguments,result,idempotency_key)
        values(rid,'POLICY','POLICY_REEVALUATED',jsonb_build_object('version',v),previous,'policy:'||entry||':'||rid);
      if enrolled then
        insert into resolution_events(district,report,job,actor,action,stage,revision,department)
          select district,report,job,who,'POLICY_UPDATE',stage,revision,department from resolution_cases where report=rid;
      end if;
      perform enqueue_case_event(rid,'POLICY_UPDATED',target);
    end if;
  end loop;

  -- Rehearsal reset: drop later categories that nothing refers to.
  if is_reset then
    for old in select category_id from category_master where category_id not in
      (select value->>'category_id' from jsonb_array_elements(p_input->'categories')) order by 1 loop
      begin
        delete from category_master where category_id=old.category_id;
      exception when foreign_key_violation then kept:=kept||to_jsonb(old.category_id);
      end;
    end loop;
  end if;

  update policy_log set cases_changed=changed where id=entry;
  return jsonb_build_object('outcome',case when is_reset then 'RESET' else 'ACTIVATED' end,
    'casesChanged',changed,'held',held,'keptCategories',kept);
end $$;

revoke execute on function policy_open_cases(),policy_mark_demo_case(text,jsonb,date),
  policy_log_rejection(int,text,jsonb),policy_activate(jsonb) from public,anon,authenticated;
do $$ begin
  if exists(select from pg_roles where rolname='service_role') then
    grant select,insert,update on policy_state,policy_versions,policy_log,policy_cases to service_role;
    grant select,insert on policy_decisions to service_role;
    grant execute on function policy_open_cases(),policy_mark_demo_case(text,jsonb,date),
      policy_log_rejection(int,text,jsonb),policy_activate(jsonb) to service_role;
  end if;
end $$;
