-- A policy update decides every open report again, not only listed ones.
-- Finished reports are never touched. Each update saves what it changed, so it
-- can be rewound exactly. Safe to replay.

create or replace function policy_open_cases() returns jsonb
language sql stable security invoker set search_path=public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'report',g.grievance_id,'categoryId',g.category_id,'taluka',g.normalized_taluka,
    'submittedOn',g.submission_date,'answers',coalesce(p.answers,'{}'::jsonb)) order by g.grievance_id),'[]'::jsonb)
  from grievances g left join policy_cases p on p.report=g.grievance_id
  where g.status in ('Submitted','In Progress') and g.category_id is not null
    and g.normalized_taluka is not null and g.workflow_stage not in ('ANALYSIS_PENDING','ANALYZING')
$$;

-- One row per update that changed reports: the rules and version it replaced.
create table if not exists policy_rewinds(
  log bigint primary key references policy_log, from_version int not null, from_hash text,
  categories jsonb not null, rewound_at timestamptz
);
create table if not exists policy_rewind_cases(
  log bigint not null references policy_rewinds, report text not null references grievances(grievance_id) on delete cascade,
  before jsonb not null, after jsonb not null, primary key(log,report)
);
alter table policy_rewinds enable row level security;
alter table policy_rewind_cases enable row level security;
revoke all on policy_rewinds,policy_rewind_cases from public,anon,authenticated;

-- Everything an update may change on one report. A fixed time zone keeps two
-- pictures comparable whichever session takes them.
create or replace function policy_case_image(p_report text) returns jsonb
language sql stable security invoker set search_path=public set timezone='UTC' as $$
  select jsonb_build_object(
    'case',jsonb_build_object('department_id',g.department_id,'sla_days',g.sla_days,'due_at',g.due_at,
      'missing_fields',g.missing_fields,'sensitive',g.sensitive,'identity_hiding',g.identity_hiding,
      'workflow_stage',g.workflow_stage,'status',g.status),
    'desk',(select jsonb_build_object('department',c.department,'stage',c.stage,'assigned_at',c.assigned_at,
      'accepted_at',c.accepted_at,'acknowledged_by',c.acknowledged_by,'revision',c.revision)
      from resolution_cases c where c.report=g.grievance_id),
    'job',(select jsonb_build_object('id',o.id,'department',o.department,'worker',o.worker,'stage',o.stage,
      'revision',o.revision)
      from resolution_cases c join resolution_orders o on o.id=c.job where c.report=g.grievance_id))
  from grievances g where g.grievance_id=p_report
$$;

do $$ begin
  if to_regprocedure('public.policy_activate_core(jsonb)') is null then
    alter function policy_activate(jsonb) rename to policy_activate_core;
  end if;
end $$;

create or replace function policy_activate(p_input jsonb) returns jsonb
language plpgsql security invoker set search_path=public as $$
declare st policy_state; result jsonb; entry bigint; master jsonb; pictures jsonb;
begin
  select * into strict st from policy_state for update;
  -- Every open report gets a row, so the update locks, records and versions it.
  insert into policy_cases(report) select value->>'report' from jsonb_array_elements(policy_open_cases())
    on conflict(report) do nothing;
  perform 1 from grievances where grievance_id in (select report from policy_cases) order by grievance_id for update;
  select coalesce(jsonb_agg(to_jsonb(m)),'[]'::jsonb) into master from category_master m;
  select coalesce(jsonb_object_agg(value->>'report',policy_case_image(value->>'report')),'{}'::jsonb)
    into pictures from jsonb_array_elements(policy_open_cases());

  result:=policy_activate_core(p_input);

  if result->>'outcome'='ACTIVATED' then
    -- The state lock makes the newest entry this update's own.
    select id into strict entry from policy_log where outcome='ACTIVATED' order by id desc limit 1;
    insert into policy_rewinds(log,from_version,from_hash,categories) values(entry,st.version,st.hash,master);
    insert into policy_rewind_cases(log,report,before,after)
      select entry,key,value,policy_case_image(key) from jsonb_each(pictures);
  elsif result->>'outcome'='RESET' then
    update policy_rewinds set rewound_at=now() where rewound_at is null;
  end if;
  return result;
end $$;

-- Undoes the newest update. A report touched since then is real work and stays.
create or replace function policy_rewind(p_actor text) returns jsonb
language plpgsql security invoker set search_path=public as $$
declare
  step policy_rewinds; item policy_rewind_cases; old record; entry bigint;
  restored int:=0; kept jsonb:='[]'; g grievances; desk jsonb; work jsonb;
begin
  perform 1 from policy_state for update;
  select * into step from policy_rewinds where rewound_at is null order by log desc limit 1 for update;
  if not found then raise no_data_found; end if;

  insert into category_master select * from jsonb_populate_recordset(null::category_master,step.categories)
  on conflict(category_id) do update set
    category=excluded.category,subcategory=excluded.subcategory,
    responsible_department_id=excluded.responsible_department_id,
    responsible_department=excluded.responsible_department,default_assignee=excluded.default_assignee,
    sla_days=excluded.sla_days,sensitive=excluded.sensitive,identity_hiding=excluded.identity_hiding,
    default_priority=excluded.default_priority,auto_resolution_allowed=excluded.auto_resolution_allowed,
    policy_note=excluded.policy_note;
  update policy_state set version=step.from_version,hash=step.from_hash;
  insert into policy_log(version,hash,outcome,actor) values(step.from_version,step.from_hash,'RESET',p_actor)
    returning id into entry;

  for item in select * from policy_rewind_cases where log=step.log order by report loop
    perform 1 from grievances where grievance_id=item.report for update;
    perform 1 from resolution_cases where report=item.report for update;
    if policy_case_image(item.report) is distinct from item.after then
      kept:=kept||to_jsonb(item.report);
      continue;
    end if;
    if item.before=item.after then continue; end if;
    desk:=nullif(item.before->'desk','null'::jsonb);
    work:=nullif(item.before->'job','null'::jsonb);
    select * into strict g from jsonb_populate_record(null::grievances,item.before->'case');

    perform set_config('nivaran.resolution',item.report,true);
    update grievances set department_id=g.department_id,sla_days=g.sla_days,due_at=g.due_at,
      missing_fields=g.missing_fields,sensitive=g.sensitive,identity_hiding=g.identity_hiding,
      workflow_stage=g.workflow_stage
    where grievance_id=item.report;
    perform set_config('nivaran.resolution','',true);

    -- Revisions only move forward, so a screen opened before the rewind is refused.
    if desk is not null and desk is distinct from item.after->'desk' then
      update resolution_cases set department=desk->>'department',stage=desk->>'stage',
        assigned_at=(desk->>'assigned_at')::timestamptz,accepted_at=(desk->>'accepted_at')::timestamptz,
        acknowledged_by=desk->>'acknowledged_by',revision=revision+1
      where report=item.report;
    end if;
    if work is not null and work is distinct from item.after->'job' then
      update resolution_orders set department=work->>'department',worker=(work->>'worker')::uuid,
        stage=work->>'stage',revision=revision+1
      where id=(work->>'id')::uuid;
    end if;

    insert into action_logs(grievance_id,actor,action,arguments,result,idempotency_key)
      values(item.report,'POLICY','POLICY_REEVALUATED',jsonb_build_object('version',step.from_version,'rewind',true),
        item.after->'case','policy:'||entry||':'||item.report);
    if desk is not null then
      insert into resolution_events(district,report,job,actor,action,stage,revision,department)
        select district,report,job,p_actor,'POLICY_UPDATE',stage,revision,department
        from resolution_cases where report=item.report;
    end if;
    restored:=restored+1;
  end loop;

  -- Drop categories the newer version added, unless a report now refers to them.
  for old in select category_id from category_master where category_id not in
    (select value->>'category_id' from jsonb_array_elements(step.categories)) order by 1 loop
    begin
      delete from category_master where category_id=old.category_id;
    exception when foreign_key_violation then null;
    end;
  end loop;

  update policy_rewinds set rewound_at=now() where log=step.log;
  update policy_log set cases_changed=restored where id=entry;
  return jsonb_build_object('version',step.from_version,'restored',restored,'kept',kept);
end $$;

-- What the rule book screen draws: open reports as they stand, finished ones by
-- number only, the record of the update in force and what a rewind would return to.
create or replace function policy_case_state() returns jsonb
language sql stable security invoker set search_path=public as $$
  with open as (
    select item, item->>'report' report from jsonb_array_elements(policy_open_cases()) item
  )
  select jsonb_build_object(
    'open',coalesce((select jsonb_agg((o.item-'answers')||jsonb_build_object('answers',o.item->'answers',
        'departmentId',g.department_id,'slaDays',g.sla_days,
        'dueOn',coalesce(to_char(g.due_at at time zone 'Asia/Kolkata','YYYY-MM-DD'),''),
        'missing',g.missing_fields,'protected',g.sensitive or g.identity_hiding) order by o.report)
      from open o join grievances g on g.grievance_id=o.report),'[]'::jsonb),
    'finished',coalesce((select jsonb_agg(grievance_id order by grievance_id) from grievances
      where status in ('Resolved','Closed')),'[]'::jsonb),
    'outside',(select count(*) from grievances g where g.status in ('Submitted','In Progress')
      and not exists(select from open o where o.report=g.grievance_id)),
    -- Empty after a rewind or reset: there is no update left to prove.
    'lastUpdate',coalesce((select jsonb_agg(jsonb_build_object('report',d.report,'held',d.held,
        'decision',d.decision,'previous',d.previous) order by d.report)
      from (select id,outcome from policy_log where outcome in ('ACTIVATED','RESET') order by id desc limit 1) l
      join policy_decisions d on d.log=l.id and l.outcome='ACTIVATED'),'[]'::jsonb),
    'rewindTo',(select from_version from policy_rewinds where rewound_at is null order by log desc limit 1))
$$;

revoke execute on function policy_open_cases(),policy_case_image(text),policy_activate(jsonb),
  policy_activate_core(jsonb),policy_rewind(text),policy_case_state() from public,anon,authenticated;
do $$ begin
  if exists(select from pg_roles where rolname='service_role') then
    grant select,insert,update on policy_rewinds,policy_rewind_cases to service_role;
    grant execute on function policy_open_cases(),policy_case_image(text),policy_activate(jsonb),
      policy_activate_core(jsonb),policy_rewind(text),policy_case_state() to service_role;
  end if;
end $$;
