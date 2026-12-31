alter table notification_outbox add column if not exists audit_id uuid references action_logs(id);
alter table notification_outbox add column if not exists lease_id uuid;
-- Historical duplicates remain in the ledger. Enforce one new success per event.
alter table webhook_deliveries add column if not exists delivery_key uuid unique;
CREATE OR REPLACE FUNCTION assign_grievance_tx(
  p_grievance_id text,
  p_department_id text,
  p_actor text,
  p_workflow_stage text,
  p_new_status text,
  p_idempotency_key text,
  p_note text DEFAULT NULL,
  p_event_type text DEFAULT 'GRIEVANCE_ASSIGNED',
  p_extra_args jsonb DEFAULT '{}'::jsonb,
  p_extra_result jsonb DEFAULT '{}'::jsonb
)
RETURNS TABLE (
  grievance_id text,
  department_id text,
  workflow_stage text,
  status text,
  audit_id uuid,
  outbox_id uuid,
  mock_webhook_id text,
  outbox_status text,
  deduplicated boolean
)
LANGUAGE plpgsql
AS $$
DECLARE
  v_existing_log action_logs%ROWTYPE;
  v_existing_outbox notification_outbox%ROWTYPE;
  v_grv grievances%ROWTYPE;
  v_dept departments%ROWTYPE;
  v_audit_id uuid;
  v_outbox_id uuid;
  v_payload jsonb;
BEGIN
  IF p_idempotency_key IS NOT NULL AND length(trim(p_idempotency_key)) > 0 THEN
    PERFORM pg_advisory_xact_lock(hashtext(p_idempotency_key));

    SELECT * INTO v_existing_log
    FROM action_logs al
    WHERE al.idempotency_key = p_idempotency_key
    LIMIT 1;

    IF FOUND THEN
      IF v_existing_log.grievance_id <> p_grievance_id OR v_existing_log.actor <> p_actor
         OR v_existing_log.action <> p_event_type
         OR v_existing_log.arguments->>'department_id' IS DISTINCT FROM p_department_id
         OR (p_event_type='GRIEVANCE_REASSIGNED' AND v_existing_log.arguments->>'note' IS DISTINCT FROM p_note) THEN
        RAISE unique_violation;
      END IF;
      SELECT * INTO v_grv FROM grievances g WHERE g.grievance_id = v_existing_log.grievance_id;
      SELECT * INTO v_dept FROM departments d WHERE d.department_id = COALESCE(v_grv.department_id, p_department_id);
      SELECT * INTO v_existing_outbox
      FROM notification_outbox no
      WHERE no.grievance_id = v_existing_log.grievance_id
        AND no.audit_id = v_existing_log.id
      ORDER BY no.created_at ASC
      LIMIT 1;

      RETURN QUERY SELECT
        v_grv.grievance_id,
        p_department_id,
        v_existing_log.result->>'workflow_stage',
        v_existing_log.result->>'status',
        v_existing_log.id,
        v_existing_outbox.id,
        COALESCE(v_existing_outbox.mock_webhook_id, v_dept.mock_webhook_id),
        COALESCE(v_existing_outbox.status, 'PENDING'),
        TRUE;
      RETURN;
    END IF;
  END IF;

  SELECT * INTO v_grv FROM grievances g WHERE g.grievance_id = p_grievance_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Grievance % not found', p_grievance_id USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_dept FROM departments d WHERE d.department_id = p_department_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Department % not found', p_department_id USING ERRCODE = 'P0002';
  END IF;

  IF v_grv.status IN ('Resolved','Closed') OR v_grv.workflow_stage='ANALYZING' THEN
    RAISE check_violation;
  END IF;
  UPDATE grievances g
  SET
    department_id = p_department_id,
    workflow_stage = p_workflow_stage,
    status = COALESCE(p_new_status, g.status),
    updated_at = now()
  WHERE g.grievance_id = p_grievance_id
  RETURNING * INTO v_grv;

  v_payload := jsonb_build_object(
    'event_type', p_event_type,
    'grievance_id', v_grv.grievance_id,
    'department_id', v_dept.department_id,
    'department_name', v_dept.department_name,
    'mock_webhook_id', v_dept.mock_webhook_id,
    'category_id', v_grv.category_id,
    'priority', v_grv.priority,
    'sla_days', v_grv.sla_days,
    'workflow_stage', v_grv.workflow_stage,
    'status', v_grv.status,
    'sensitive', v_grv.sensitive,
    'identity_hiding', v_grv.identity_hiding,
    'normalized_taluka', v_grv.normalized_taluka,
    'normalized_locality', CASE WHEN NOT v_grv.identity_hiding THEN v_grv.normalized_locality END,
    'complaint_text', CASE WHEN v_grv.identity_hiding THEN '[IDENTITY PROTECTED — REDACTED]' ELSE v_grv.complaint_text END,
    'note', CASE WHEN v_grv.identity_hiding THEN NULL ELSE p_note END
  );

  INSERT INTO action_logs (grievance_id, actor, action, arguments, result, idempotency_key)
  VALUES (
    v_grv.grievance_id,
    p_actor,
    p_event_type,
    jsonb_build_object('department_id', p_department_id, 'note', p_note) || COALESCE(p_extra_args, '{}'::jsonb),
    jsonb_build_object('workflow_stage', v_grv.workflow_stage, 'status', v_grv.status, 'mock_webhook_id', v_dept.mock_webhook_id) || COALESCE(p_extra_result, '{}'::jsonb),
    p_idempotency_key
  )
  RETURNING id INTO v_audit_id;

  INSERT INTO notification_outbox (grievance_id, mock_webhook_id, event_type, payload, status, attempts,audit_id)
  VALUES (v_grv.grievance_id, v_dept.mock_webhook_id, p_event_type, v_payload, 'PENDING', 0,v_audit_id)
  RETURNING id INTO v_outbox_id;

  RETURN QUERY SELECT
    v_grv.grievance_id,
    v_grv.department_id,
    v_grv.workflow_stage,
    v_grv.status,
    v_audit_id,
    v_outbox_id,
    v_dept.mock_webhook_id,
    'PENDING'::text,
    FALSE;
END;
$$;
CREATE OR REPLACE FUNCTION find_recent_category_candidates(
  query_embedding vector(768),
  p_category_id text,
  p_exclude_grievance_id text,
  p_reference_date date DEFAULT CURRENT_DATE,
  p_window_days integer DEFAULT 90,
  p_limit integer DEFAULT 25
)
RETURNS TABLE (
  grievance_id text,
  category_id text,
  normalized_taluka text,
  normalized_locality text,
  submission_date date,
  status text,
  workflow_stage text,
  sensitive boolean,
  identity_hiding boolean,
  data_origin text,
  cosine_similarity double precision,
  existing_incident_id text
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    g.grievance_id,
    g.category_id,
    g.normalized_taluka,
    g.normalized_locality,
    g.submission_date,
    g.status,
    g.workflow_stage,
    g.sensitive,
    g.identity_hiding,
    g.data_origin,
    CASE
      WHEN g.embedding IS NULL OR query_embedding IS NULL THEN 0.0::double precision
      ELSE (1 - (g.embedding <=> query_embedding))::double precision
    END AS cosine_similarity,
    (
      SELECT im.incident_id
      FROM incident_members im
      WHERE im.grievance_id = g.grievance_id
        AND im.link_status <> 'REJECTED'
      ORDER BY im.created_at ASC
      LIMIT 1
    ) AS existing_incident_id
  FROM grievances g
  WHERE g.category_id = p_category_id
    AND g.grievance_id <> p_exclude_grievance_id
    AND g.submission_date BETWEEN (p_reference_date - p_window_days) AND p_reference_date
  ORDER BY
    CASE WHEN g.embedding IS NOT NULL AND query_embedding IS NOT NULL THEN g.embedding <=> query_embedding ELSE 1.0 END ASC,
    g.submission_date DESC
  LIMIT GREATEST(1, LEAST(p_limit, 100));
$$;


create or replace function count_recurrences(p_id text,p_category text,p_date date,p_taluka text,p_locality text,p_sensitive boolean)
returns integer language sql stable security invoker as $$
  select count(*)::int from grievances g where g.grievance_id<>p_id and g.category_id=p_category
    and g.submission_date between p_date-90 and p_date
    and g.sensitive=p_sensitive and g.identity_hiding=p_sensitive
    and (case when p_taluka is not null and g.normalized_taluka is not null
      then lower(g.normalized_taluka)=lower(p_taluka)
      when p_locality is not null and g.normalized_locality is not null
      then lower(g.normalized_locality)=lower(p_locality)
      else false end)
$$;

create or replace function review_case(p_id text,p_action text,p_key text,p_args jsonb,p_updates jsonb)
returns jsonb language plpgsql security invoker set search_path=public as $$
declare g grievances; a action_logs; outcome jsonb;
begin
  select * into strict g from grievances where grievance_id=p_id for update;
  if p_key is not null then
    perform pg_advisory_xact_lock(hashtext(p_key));
    select * into a from action_logs where idempotency_key=p_key;
    if found then
      if a.grievance_id<>p_id or a.action<>p_action or a.actor<>'HUMAN_OFFICER'
         or a.arguments<>p_args then raise unique_violation; end if;
      return a.result || jsonb_build_object('audit_id',a.id,'deduplicated',true);
    end if;
  end if;
  if g.status='Closed' or (g.status='Resolved' and p_action<>'GRIEVANCE_CLOSED')
    or g.workflow_stage='ANALYZING' or length(trim(coalesce(p_args->>'note','')))<3 then
    raise check_violation;
  end if;
  g:=jsonb_populate_record(g,p_updates);
  update grievances set status=g.status,workflow_stage=g.workflow_stage,priority=g.priority,
    resolution_date=g.resolution_date,resolution_text=g.resolution_text,resolution_actor=g.resolution_actor,
    ai_auto_closed=false,missing_fields=g.missing_fields where grievance_id=p_id;
  outcome:=jsonb_build_object('grievance_id',p_id,'status',g.status,'workflow_stage',g.workflow_stage,
    'priority',g.priority,'department_id',g.department_id,'action',p_action);
  insert into action_logs(grievance_id,actor,action,arguments,result,idempotency_key)
  values(p_id,'HUMAN_OFFICER',p_action,p_args,outcome,p_key) returning * into a;
  return outcome || jsonb_build_object('audit_id',a.id);
end $$;
