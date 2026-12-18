-- Additive, explicitly enrolled, isolated demonstration runs. No implicit access by locality.
create table if not exists cleanup_runs (
  scope uuid primary key, locality text not null, taluka text not null,
  revision integer not null default 0, created_at timestamptz not null default now()
);
create table if not exists cleanup_sites (
  scope uuid references cleanup_runs, code text, landmark text not null, held boolean not null default false,
  primary key(scope,code)
);
create table if not exists cleanup_assessments (
  report text primary key references grievances(grievance_id), scope uuid not null references cleanup_runs,
  scene text not null, observed timestamptz not null, fingerprint text not null,
  confirmed_site text, unique(scope,scene), unique(scope,report),
  foreign key(scope,confirmed_site) references cleanup_sites
);
create table if not exists cleanup_jobs (
  scope uuid not null, id uuid primary key default gen_random_uuid(), site text not null,
  state text not null default 'OPEN' check(state in ('OPEN','IN_PROGRESS','AWAITING_CHECK','VERIFIED_CLEAR','DISPUTED','HOLD')),
  opened timestamptz not null, predecessor uuid, proof uuid, unique(scope,id), unique(scope,id,site),
  foreign key(scope,site) references cleanup_sites,
  foreign key(scope,predecessor,site) references cleanup_jobs(scope,id,site),
  check((predecessor is null)=(proof is null) and predecessor is distinct from id)
);
create unique index if not exists cleanup_one_open on cleanup_jobs(scope,site) where state <> 'VERIFIED_CLEAR';
create table if not exists cleanup_job_reports (
  scope uuid not null, job uuid not null, report text not null, linked timestamptz default clock_timestamp(),
  ended timestamptz, primary key(job,report,linked),
  foreign key(scope,job) references cleanup_jobs(scope,id),
  foreign key(scope,report) references cleanup_assessments(scope,report)
);
create unique index if not exists cleanup_one_link on cleanup_job_reports(report) where ended is null;
create table if not exists cleanup_checks (
  id uuid primary key default gen_random_uuid(), scope uuid not null, job uuid not null,
  stage text not null check(stage in ('CLEARANCE','48H','7D')), observed timestamptz not null,
  result text not null check(result in ('CLEAN','DIRTY','UNKNOWN')),
  evidence text not null, verifier text not null, recorded timestamptz not null default now(),
  foreign key(scope,job) references cleanup_jobs(scope,id), unique(scope,job,id)
);
do $$ begin
  if not exists(select from pg_constraint where conname='cleanup_predecessor_check' and conrelid='cleanup_jobs'::regclass) then
    alter table cleanup_jobs add constraint cleanup_predecessor_check foreign key(scope,predecessor,proof)
      references cleanup_checks(scope,job,id);
  end if;
end $$;
create table if not exists cleanup_events (
  scope uuid references cleanup_runs, request_key text, digest text not null,
  actor text not null, reason text not null, report text not null, action text not null,
  previous_state text, result jsonb not null, recorded timestamptz not null default now(),
  primary key(scope,request_key)
);
create table if not exists cleanup_dispatches (
  job uuid primary key, scope uuid not null, foreign key(scope,job) references cleanup_jobs(scope,id),
  status text not null default 'PENDING' check(status in ('PENDING','LEASED','RETRYING','FAILED','ACCEPTED','HOLD')),
  attempts int not null default 0, lease uuid, due timestamptz not null default clock_timestamp(),
  receiver_id text unique, accepted timestamptz, destination text not null default 'LOCAL_TEST'
);
-- Durable test receiver, deliberately independent of the department outbox.
create table if not exists cleanup_receipts (
  job uuid primary key references cleanup_dispatches, receiver_id uuid unique not null default gen_random_uuid(),
  received timestamptz not null default clock_timestamp()
);
do $$ declare t text;
begin
  foreach t in array array['cleanup_runs','cleanup_sites','cleanup_assessments','cleanup_jobs',
    'cleanup_job_reports','cleanup_checks','cleanup_events','cleanup_dispatches','cleanup_receipts'] loop
    execute format('alter table %I enable row level security',t);
    execute format('revoke all on %I from public, anon, authenticated',t);
  end loop;
end $$;

-- No raw complaint or identity in cleanup projections. Detect content and reassignment drift.
create or replace function cleanup_fingerprint(g grievances) returns text language sql stable
set search_path=public as $$
  select md5(jsonb_build_array(g.complaint_text,g.category_id,g.department_id,g.normalized_taluka,
    g.normalized_locality,g.broad_location_taluka,g.broad_location_locality,g.summary_en,
    g.sensitive,g.identity_hiding,g.workflow_stage,g.analysis_claim,g.trace_id,extract(epoch from g.updated_at))::text)
$$;
create or replace function cleanup_api(p_scope uuid,p_op text,p_data jsonb) returns jsonb
language plpgsql security invoker set search_path=public as $$
declare
  run cleanup_runs; a cleanup_assessments; j cleanup_jobs; last_clear cleanup_checks;
  d cleanup_dispatches; ev cleanup_events; answer jsonb; previous text;
  rid text:=p_data->>'report'; action text:=p_data->>'action'; site_code text:=p_data->>'site';
  at_time timestamptz:=(p_data->>'observed')::timestamptz;
  req_hash text:=md5(p_op||p_data::text); linked_id uuid; expected text; ack text;
begin
  -- One short transaction per isolated run. Never hold a lock across network work.
  select * into strict run from cleanup_runs where scope=p_scope for update;
  perform 1 from grievances g join cleanup_assessments x on x.report=g.grievance_id
    where x.scope=p_scope order by g.grievance_id for share of g;
  if exists(select from cleanup_assessments x join grievances g on g.grievance_id=x.report
    where x.scope=p_scope and (g.category_id is distinct from 'C007' or g.department_id is distinct from 'D003'
      or g.data_origin is distinct from 'SYNTHETIC_DEMO' or g.sensitive or g.identity_hiding or g.workflow_stage not in ('HUMAN_ASSIGNED','AUTO_ASSIGNED')
      or g.normalized_locality is distinct from run.locality or g.normalized_taluka is distinct from run.taluka
      or x.fingerprint<>cleanup_fingerprint(g))) then
    raise no_data_found;
  end if;
  if p_op='read' then
    select * into strict a from cleanup_assessments where scope=p_scope and report=rid;
  end if;
  if p_op in ('read','run') then
    return jsonb_build_object('scope',p_scope,'version',run.revision,'locality',run.locality,
      'sites',coalesce((select jsonb_agg(jsonb_build_object('code',code,'label',landmark,'held',held) order by code)
        from cleanup_sites where scope=p_scope),'[]'),
      'reports',coalesce((select jsonb_agg(jsonb_build_object('id',x.report,'scene',x.scene,'observed',x.observed,
        'job',m.job) order by x.scene) from cleanup_assessments x left join cleanup_job_reports m
        on x.report=m.report and m.ended is null where x.scope=p_scope),'[]'),
      'jobs',coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'site',b.site,'state',b.state,
        'opened',b.opened,'previous',b.predecessor,'delivery',q.status,'receiver',q.receiver_id,
        'checks',coalesce((select jsonb_agg(jsonb_build_object('stage',c.stage,'result',c.result,
          'observed',c.observed,'evidence',c.evidence) order by c.observed)
          from cleanup_checks c where c.job=b.id),'[]')) order by b.opened,b.id)
        from cleanup_jobs b join cleanup_dispatches q on q.job=b.id where b.scope=p_scope),'[]'));
  end if;

  if p_op='claim' then
    select * into d from cleanup_dispatches where scope=p_scope and due<=clock_timestamp()
      and status in ('PENDING','RETRYING','LEASED') order by due limit 1 for update;
    if not found then return '{}'::jsonb; end if;
    update cleanup_dispatches set attempts=attempts+1,lease=gen_random_uuid(),
      due=clock_timestamp()+interval '30 seconds',status='LEASED' where job=d.job returning * into d;
    return jsonb_build_object('job',d.job,'lease',d.lease);
  elsif p_op in ('receive','ack','fail') then
    select * into strict d from cleanup_dispatches where scope=p_scope and job=(p_data->>'job')::uuid
      and lease=(p_data->>'lease')::uuid and status='LEASED' and due>clock_timestamp() for update;
    if p_op='receive' then
      insert into cleanup_receipts(job) values(d.job) on conflict do nothing;
      select receiver_id::text into strict ack from cleanup_receipts where job=d.job;
      return jsonb_build_object('receiver',ack);
    elsif p_op='ack' then
      select receiver_id::text into strict ack from cleanup_receipts where job=d.job and receiver_id::text=p_data->>'receiver';
      update cleanup_dispatches set status='ACCEPTED',receiver_id=ack,accepted=clock_timestamp(),lease=null where job=d.job;
    else
      update cleanup_dispatches set status=case when attempts>=5 then 'FAILED' else 'RETRYING' end,
        due=clock_timestamp()+make_interval(secs=>power(2,attempts)::int),lease=null where job=d.job;
    end if;
    return '{}'::jsonb;
  end if;

  select * into strict a from cleanup_assessments where scope=p_scope and report=rid;
  select * into ev from cleanup_events where scope=p_scope and request_key=p_data->>'key';
  if found then
    if ev.digest<>req_hash then raise unique_violation; end if;
    return ev.result;
  end if;
  if run.revision is distinct from (p_data->>'version')::int then raise unique_violation; end if;
  select job into linked_id from cleanup_job_reports where report=rid and ended is null;
  if p_op='decision' then
    if linked_id is not null then raise unique_violation; end if;
    perform 1 from cleanup_sites where scope=p_scope and code=site_code and not held;
    if not found or a.observed>clock_timestamp() then raise check_violation; end if;
    select * into j from cleanup_jobs where scope=p_scope and site=site_code order by opened desc limit 1;
    previous:=j.state;
    if j.id is null then expected:='OPEN';
    elsif j.state='HOLD' or a.observed<j.opened then raise check_violation;
    elsif j.state='VERIFIED_CLEAR' then
      select * into strict last_clear from cleanup_checks where job=j.id and stage='CLEARANCE' and result='CLEAN';
      if a.observed<=last_clear.observed then raise check_violation; end if;
      expected:='RECUR';
    elsif j.state in ('AWAITING_CHECK','DISPUTED') then expected:='DISPUTE';
    else expected:='ATTACH'; end if;
    if action is distinct from expected or j.id is distinct from (p_data->>'target')::uuid then raise check_violation; end if;
    if action in ('OPEN','RECUR') then
      insert into cleanup_jobs(scope,site,opened,predecessor,proof)
        values(p_scope,site_code,a.observed,j.id,last_clear.id) returning * into j;
      insert into cleanup_dispatches(scope,job) values(p_scope,j.id);
    elsif action='DISPUTE' then
      update cleanup_jobs set state='DISPUTED' where id=j.id returning * into j;
    end if;
    update cleanup_assessments set confirmed_site=site_code where report=rid;
    insert into cleanup_job_reports(scope,job,report) values(p_scope,j.id,rid);
  else
    select * into strict j from cleanup_jobs where scope=p_scope and id=linked_id and id=(p_data->>'job')::uuid;
    previous:=j.state;
    if p_op='correction' and action='INVALIDATE' and j.state='VERIFIED_CLEAR' then
      -- Freeze the entire dependent site history for manual reconciliation.
      update cleanup_dispatches set status='HOLD',lease=null where job in
        (select id from cleanup_jobs where scope=p_scope and site=j.site) and status<>'ACCEPTED';
      update cleanup_jobs set state='HOLD' where scope=p_scope and site=j.site and state<>'VERIFIED_CLEAR';
      update cleanup_sites set held=true where scope=p_scope and code=j.site;
      j.state:='HOLD';
    elsif p_op='correction' and action='UNLINK' then
      update cleanup_job_reports set ended=clock_timestamp() where report=rid and ended is null;
      update cleanup_assessments set confirmed_site=null where report=rid;
      if not exists(select from cleanup_job_reports where job=j.id and ended is null) then
        update cleanup_sites set held=true where scope=p_scope and code=j.site;
        update cleanup_jobs set state='HOLD' where scope=p_scope and site=j.site and state<>'VERIFIED_CLEAR';
        if j.state<>'VERIFIED_CLEAR' then j.state:='HOLD'; end if;
        update cleanup_dispatches set status='HOLD',lease=null where job in
          (select id from cleanup_jobs where scope=p_scope and site=j.site) and status<>'ACCEPTED';
      end if;
    elsif p_op='check' then
      if exists(select from cleanup_sites where scope=p_scope and code=j.site and held) then raise check_violation; end if;
      if action='RETRY' then
        update cleanup_dispatches set status='PENDING',attempts=0,due=clock_timestamp()
          where job=j.id and status='FAILED';
        if not found then raise check_violation; end if;
      elsif action='START' and j.state in ('OPEN','DISPUTED') then j.state:='IN_PROGRESS';
      elsif action='FINISH' and j.state='IN_PROGRESS' then j.state:='AWAITING_CHECK';
      elsif action in ('CLEARANCE','48H','7D') then
        if at_time is null or at_time>clock_timestamp() or at_time<=j.opened or
          exists(select from cleanup_job_reports m join cleanup_assessments x on x.report=m.report
            where m.job=j.id and m.ended is null and x.observed>=at_time) then raise check_violation; end if;
        if action='CLEARANCE' and j.state='AWAITING_CHECK' then
          if exists(select from cleanup_checks where job=j.id and observed>=at_time) then raise check_violation; end if;
          j.state:=case when p_data->>'result'='CLEAN' then 'VERIFIED_CLEAR' else 'DISPUTED' end;
        elsif action in ('48H','7D') and j.state='VERIFIED_CLEAR' then
          select * into strict last_clear from cleanup_checks where job=j.id and stage='CLEARANCE' and result='CLEAN';
          if at_time<last_clear.observed+(case when action='48H' then interval '48 hours' else interval '7 days' end)
             or exists(select from cleanup_checks where job=j.id and stage=action) then raise check_violation; end if;
        else raise check_violation; end if;
        insert into cleanup_checks(scope,job,stage,observed,result,evidence,verifier)
          values(p_scope,j.id,action,at_time,p_data->>'result',p_data->>'evidence','SIMULATED_INSPECTOR');
      else raise check_violation; end if;
      update cleanup_jobs set state=j.state where id=j.id;
    else raise check_violation; end if;
  end if;
  update cleanup_runs set revision=revision+1 where scope=p_scope;
  answer:=jsonb_build_object('job',j.id,'state',j.state,'version',run.revision+1);
  insert into cleanup_events(scope,request_key,digest,actor,reason,report,action,previous_state,result)
    values(p_scope,p_data->>'key',req_hash,'DEMO_OFFICER',p_data->>'reason',rid,action,previous,answer);
  return answer;
end $$;
revoke execute on function cleanup_api(uuid,text,jsonb),cleanup_fingerprint(grievances) from public,anon,authenticated;
do $$ begin
  if exists(select from pg_roles where rolname='service_role') then
    grant execute on function cleanup_api(uuid,text,jsonb),cleanup_fingerprint(grievances) to service_role;
  end if;
end $$;
