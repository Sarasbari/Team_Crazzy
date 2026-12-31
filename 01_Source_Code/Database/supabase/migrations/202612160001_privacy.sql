-- Keep existing receipts trackable. Legacy records have no citizen write capability.
alter table grievances add column if not exists receipt_hash text;
alter table grievances add column if not exists analysis_claim uuid;
alter table grievances add column if not exists decision_evidence jsonb default '{}';
update grievances set identity_hiding=true
where data_origin='LIVE' and not identity_hiding and
 (sensitive or workflow_stage in ('ANALYSIS_PENDING','ANALYZING','FAILED_ANALYSIS'));

create or replace function create_intake(p_key text,p_hash text,p_row jsonb)
returns jsonb language plpgsql security invoker set search_path=public,extensions as $$
declare g grievances; a action_logs; replay boolean := false;
begin
  if p_key is not null then
    perform pg_advisory_xact_lock(hashtext(p_key));
    select * into a from action_logs where idempotency_key=p_key;
    if found then
      if a.action <> 'GRIEVANCE_SUBMITTED' or a.arguments->>'hash' is distinct from p_hash then
        raise unique_violation;
      end if;
      select * into strict g from grievances where grievance_id=a.grievance_id;
      replay := true;
    end if;
  end if;
  if not replay then
    insert into grievances(complaint_text,language,broad_location_taluka,broad_location_locality,
      normalized_taluka,normalized_locality,receipt_hash,sensitive,identity_hiding)
    values (p_row->>'complaint_text',p_row->>'language',p_row->>'broad_location_taluka',
      p_row->>'broad_location_locality',p_row->>'normalized_taluka',p_row->>'normalized_locality',
      p_row->>'receipt_hash',(p_row->>'sensitive')::boolean,true) returning * into g;
    insert into action_logs(grievance_id,actor,action,arguments,idempotency_key)
      values(g.grievance_id,'CITIZEN','GRIEVANCE_SUBMITTED',jsonb_build_object('hash',p_hash),p_key);
  end if;
  return jsonb_build_object('grievance_id',g.grievance_id,'status',g.status,'workflow_stage',g.workflow_stage,
    'receipt_hash',g.receipt_hash,'normalized_taluka',g.normalized_taluka,
    'normalized_locality',g.normalized_locality,'deduplicated',replay);
end $$;

create or replace function reveal_identity(p_id text,p_reason text,p_key text)
returns jsonb language plpgsql security invoker set search_path=public as $$
declare g grievances; a action_logs;
begin
  if coalesce(length(trim(p_reason)),0) not between 5 and 500 then raise check_violation; end if;
  select * into strict g from grievances where grievance_id=p_id for update;
  if p_key is not null then
    perform pg_advisory_xact_lock(hashtext(p_key));
    select * into a from action_logs where idempotency_key=p_key;
    if found and (a.grievance_id<>p_id or a.actor<>'HUMAN_OFFICER' or a.action<>'IDENTITY_UNMASKED'
      or a.arguments->>'reason' is distinct from p_reason or a.arguments->>'revision' is distinct from g.updated_at::text)
    then raise unique_violation; end if;
  end if;
  if a.id is null then
    insert into action_logs(grievance_id,actor,action,arguments,result,idempotency_key)
    values(p_id,'HUMAN_OFFICER','IDENTITY_UNMASKED',jsonb_build_object('reason',p_reason,'revision',g.updated_at::text),
      jsonb_build_object('revealed',true,'identity_hiding',g.identity_hiding),p_key) returning * into a;
  end if;
  return jsonb_build_object('grievance_id',p_id,'complaint_text',g.complaint_text,'audit_id',a.id);
end $$;

-- A late model response cannot overwrite a different claim or an officer decision.
create or replace function finish_analysis(p_id text,p_claim uuid,p_fields jsonb,p_department text)
returns jsonb language plpgsql security invoker set search_path=public,extensions as $$
declare g grievances; r record;
begin
  select * into strict g from grievances where grievance_id=p_id and workflow_stage='ANALYZING'
    and analysis_claim=p_claim and status='Submitted' for update;
  g := jsonb_populate_record(g,p_fields);
  if g.category_id in ('C010','C017','C018','C026','C030') or g.sensitive then
    g.sensitive := true; g.identity_hiding := true; g.workflow_stage := 'REVIEW_PENDING';
  end if;
  update grievances set category_id=g.category_id, category=g.category, subcategory=g.subcategory,
    department_id=null, broad_location_taluka=g.broad_location_taluka, broad_location_locality=g.broad_location_locality,
    normalized_taluka=g.normalized_taluka,normalized_locality=g.normalized_locality,
    workflow_stage=g.workflow_stage,priority=g.priority,sla_days=g.sla_days,due_at=g.due_at,
    sensitive=g.sensitive,identity_hiding=g.identity_hiding,language=g.language,summary_en=g.summary_en,
    missing_fields=g.missing_fields,embedding=g.embedding,embedding_model=g.embedding_model,
    trace_id=g.trace_id,analysis_claim=null,decision_evidence=g.decision_evidence,
    citizen_ack=g.citizen_ack,officer_rationale=g.officer_rationale
    where grievance_id=p_id;
  if g.workflow_stage='AUTO_ASSIGNED' then
    select * into strict r from assign_grievance_tx(p_id,p_department,'AI_ORCHESTRATOR','AUTO_ASSIGNED',
      'Submitted','auto-assign:'||p_claim,'Category policy '||g.category_id,'GRIEVANCE_AUTO_ASSIGNED',
      jsonb_build_object('category_id',g.category_id),jsonb_build_object('trace_id',g.trace_id));
    return to_jsonb(r);
  end if;
  insert into action_logs(grievance_id,actor,action,result) values
    (p_id,'POLICY_GATE','AI_TRIAGE_'||g.workflow_stage,g.decision_evidence);
  return '{}'::jsonb;
end $$;
