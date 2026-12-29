-- Applies the active policy version wherever a case first gets its category.
-- Every change here is a no-op until a version has been activated.
create or replace function policy_local_rule(p_category text,p_taluka text) returns jsonb
language sql stable security invoker set search_path=public as $$
  select rule from policy_state s join policy_versions v on v.version=s.version,
    lateral jsonb_array_elements(v.snapshot->'localRules') rule
  where rule->>'categoryId'=p_category and rule->>'taluka'=p_taluka limit 1
$$;

create or replace function policy_category(p_category text) returns jsonb
language sql stable security invoker set search_path=public as $$
  select item from policy_state s join policy_versions v on v.version=s.version,
    lateral jsonb_array_elements(v.snapshot->'categories') item
  where item->>'id'=p_category limit 1
$$;

create or replace function policy_evidence_mode(p_category text) returns text
language sql stable security invoker set search_path=public as $$
  select policy_category(p_category)->>'evidenceMode'
$$;

create or replace function policy_save_answers(p_report text,p_answers jsonb,p_missing jsonb) returns void
language plpgsql security invoker set search_path=public as $$
begin
  perform 1 from grievances where grievance_id=p_report and status in ('Submitted','In Progress') for update;
  if not found then raise check_violation; end if;
  insert into policy_cases(report,answers) values(p_report,p_answers)
    on conflict(report) do update set answers=policy_cases.answers||excluded.answers;
  perform set_config('nivaran.resolution',p_report,true);
  update grievances set missing_fields=p_missing where grievance_id=p_report;
  perform set_config('nivaran.resolution','',true);
end $$;

-- Intake, finalize, demo intake and officer classification all write category_id.
create or replace function policy_apply_intake() returns trigger
language plpgsql set search_path=public as $$
declare item jsonb; rule jsonb;
begin
  if new.category_id is null or new.status not in ('Submitted','In Progress') then return new; end if;
  if tg_op='UPDATE' and new.category_id is not distinct from old.category_id
    and new.normalized_taluka is not distinct from old.normalized_taluka then return new; end if;
  item:=policy_category(new.category_id);
  if item is null then return new; end if;
  rule:=policy_local_rule(new.category_id,new.normalized_taluka);
  if rule is not null then
    new.sla_days:=(rule->>'slaDays')::int;
    new.due_at:=((new.submission_date+new.sla_days)+(new.created_at at time zone 'Asia/Kolkata')::time)
      at time zone 'Asia/Kolkata';
    -- An unassigned case stays unassigned; assignment reads the same rule.
    if new.department_id is not null then new.department_id:=rule->>'departmentId'; end if;
  end if;
  if new.workflow_stage='AUTO_ASSIGNED' and ((item->>'autoResolutionAllowed')='false'
    or (item->>'sensitive')='true' or (item->>'identityHiding')='true'
    or coalesce((rule->>'requireReview')='true',false)) then
    new.workflow_stage:='REVIEW_PENDING';
  end if;
  new.missing_fields:=(item->'requiredFields') - coalesce(
    (select array_agg(key) from policy_cases p, jsonb_object_keys(p.answers) key where p.report=new.grievance_id),
    array[]::text[]);
  return new;
end $$;
drop trigger if exists policy_intake on grievances;
create trigger policy_intake before insert or update on grievances
  for each row execute function policy_apply_intake();

-- Patch the two places that carry their own copy of policy. Fail on drift.
do $migration$
declare
  source text;
  route text:=$sql$select * into strict cat from category_master where category_id=g.category_id;$sql$;
  routed text:=route||$sql$
     cat.responsible_department_id:=coalesce(policy_local_rule(g.category_id,g.normalized_taluka)->>'departmentId',cat.responsible_department_id);$sql$;
  proof record;
begin
  source:=pg_get_functiondef('public.resolution_core(text,text,jsonb)'::regprocedure);
  if strpos(source,'policy_local_rule')=0 then
    if strpos(source,route)=0 then raise exception 'Unknown assignment contract'; end if;
    execute replace(source,route,routed);
  end if;
  -- The paired-photo list moves to evidence_mode once a version defines it.
  for proof in select oid from pg_proc where pronamespace='public'::regnamespace
    and strpos(prosrc,'repair:=g.category_id in (')>0 and strpos(prosrc,'policy_evidence_mode')=0 loop
    source:=pg_get_functiondef(proof.oid);
    source:=regexp_replace(source,'repair:=g\.category_id in \(([^)]*)\) and not \(g\.sensitive or g\.identity_hiding\);',
      'repair:=coalesce(policy_evidence_mode(g.category_id)=''before_after'',g.category_id in (\1)) and not (g.sensitive or g.identity_hiding);');
    source:=replace(source,'count(distinct kind) from resolution_proof where job=c.job)<2 then',
      'count(distinct kind) from resolution_proof where job=c.job)<2 and policy_evidence_mode(g.category_id) is distinct from ''officer_note'' then');
    if strpos(source,'policy_evidence_mode(g.category_id)=')=0 or strpos(source,'is distinct from ''officer_note''')=0 then
      raise exception 'Unknown evidence contract';
    end if;
    execute source;
  end loop;
end $migration$;

revoke execute on function policy_local_rule(text,text),policy_category(text),policy_evidence_mode(text),
  policy_save_answers(text,jsonb,jsonb),policy_apply_intake() from public,anon,authenticated;
do $$ begin
  if exists(select from pg_roles where rolname='service_role') then
    grant execute on function policy_local_rule(text,text),policy_category(text),policy_evidence_mode(text),
      policy_save_answers(text,jsonb,jsonb) to service_role;
  end if;
end $$;
