-- NivaranOS RPC Functions: pgvector RAG, Incident Candidates, SLA Stats, Atomic Assignment Tx

-- 1. Top-K Cosine RAG Search (sensitive excluded by default for public RAG)
CREATE OR REPLACE FUNCTION match_similar_grievances(
  query_embedding vector(768),
  match_count integer DEFAULT 5,
  exclude_grievance_id text DEFAULT NULL,
  filter_taluka text DEFAULT NULL,
  include_sensitive boolean DEFAULT FALSE
)
RETURNS TABLE (
  grievance_id text,
  complaint_text text,
  summary_en text,
  category_id text,
  category text,
  subcategory text,
  department_id text,
  normalized_taluka text,
  normalized_locality text,
  submission_date date,
  resolution_date date,
  status text,
  sla_days integer,
  data_origin text,
  sensitive boolean,
  identity_hiding boolean,
  similarity double precision
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    g.grievance_id,
    CASE WHEN g.identity_hiding THEN '[IDENTITY PROTECTED — REDACTED]' ELSE g.complaint_text END AS complaint_text,
    g.summary_en,
    g.category_id,
    g.category,
    g.subcategory,
    g.department_id,
    g.normalized_taluka,
    g.normalized_locality,
    g.submission_date,
    g.resolution_date,
    g.status,
    g.sla_days,
    g.data_origin,
    g.sensitive,
    g.identity_hiding,
    (1 - (g.embedding <=> query_embedding))::double precision AS similarity
  FROM grievances g
  WHERE g.embedding IS NOT NULL
    AND (exclude_grievance_id IS NULL OR g.grievance_id <> exclude_grievance_id)
    AND (include_sensitive = TRUE OR (g.sensitive = FALSE AND g.identity_hiding = FALSE))
    AND (filter_taluka IS NULL OR g.normalized_taluka = filter_taluka)
  ORDER BY g.embedding <=> query_embedding ASC
  LIMIT GREATEST(1, LEAST(match_count, 25));
$$;

-- 2. Candidate retrieval for Duplicate / Recurrence Engine (14d active / 90d recurrence)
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
    AND g.submission_date BETWEEN (p_reference_date - p_window_days) AND (p_reference_date + 1)
  ORDER BY
    CASE WHEN g.embedding IS NOT NULL AND query_embedding IS NOT NULL THEN g.embedding <=> query_embedding ELSE 1.0 END ASC,
    g.submission_date DESC
  LIMIT GREATEST(1, LEAST(p_limit, 100));
$$;

-- 3. Explainable SLA stats per department with exact denominators (n >= 10 guard in TS/SQL)
CREATE OR REPLACE FUNCTION compute_department_sla_stats(p_department_id text)
RETURNS TABLE (
  department_id text,
  open_backlog integer,
  resolved_count integer,
  breach_count integer,
  p50_resolution_days double precision,
  p75_resolution_days double precision
)
LANGUAGE sql
STABLE
AS $$
  SELECT
    p_department_id AS department_id,
    COUNT(*) FILTER (WHERE g.status IN ('Submitted', 'In Progress'))::integer AS open_backlog,
    COUNT(*) FILTER (
      WHERE g.resolution_date IS NOT NULL
        AND g.submission_date IS NOT NULL
        AND g.resolution_date >= g.submission_date
    )::integer AS resolved_count,
    COUNT(*) FILTER (
      WHERE g.resolution_date IS NOT NULL
        AND g.submission_date IS NOT NULL
        AND g.sla_days IS NOT NULL
        AND (g.resolution_date - g.submission_date) > g.sla_days
    )::integer AS breach_count,
    COALESCE(
      percentile_cont(0.50) WITHIN GROUP (
        ORDER BY (g.resolution_date - g.submission_date)::double precision
      ) FILTER (
        WHERE g.resolution_date IS NOT NULL
          AND g.submission_date IS NOT NULL
          AND g.resolution_date >= g.submission_date
      ),
      0.0
    )::double precision AS p50_resolution_days,
    COALESCE(
      percentile_cont(0.75) WITHIN GROUP (
        ORDER BY (g.resolution_date - g.submission_date)::double precision
      ) FILTER (
        WHERE g.resolution_date IS NOT NULL
          AND g.submission_date IS NOT NULL
          AND g.resolution_date >= g.submission_date
      ),
      0.0
    )::double precision AS p75_resolution_days
  FROM grievances g
  WHERE g.department_id = p_department_id;
$$;

-- 4. Atomic Idempotent Assignment Transaction (grievances + action_logs + notification_outbox)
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
      SELECT * INTO v_grv FROM grievances g WHERE g.grievance_id = v_existing_log.grievance_id;
      SELECT * INTO v_dept FROM departments d WHERE d.department_id = COALESCE(v_grv.department_id, p_department_id);
      SELECT * INTO v_existing_outbox
      FROM notification_outbox no
      WHERE no.grievance_id = v_existing_log.grievance_id
        AND no.created_at >= v_existing_log.created_at - interval '5 seconds'
      ORDER BY no.created_at ASC
      LIMIT 1;

      RETURN QUERY SELECT
        v_grv.grievance_id,
        v_grv.department_id,
        v_grv.workflow_stage,
        v_grv.status,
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
    'normalized_locality', v_grv.normalized_locality,
    'complaint_text', CASE WHEN v_grv.identity_hiding THEN '[IDENTITY PROTECTED — REDACTED]' ELSE v_grv.complaint_text END,
    'note', p_note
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

  INSERT INTO notification_outbox (grievance_id, mock_webhook_id, event_type, payload, status, attempts)
  VALUES (v_grv.grievance_id, v_dept.mock_webhook_id, p_event_type, v_payload, 'PENDING', 0)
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

-- 5. Safe Sequence Sync Helper (guarantees nextval >= 801 after CSV seed)
CREATE OR REPLACE FUNCTION sync_grievance_sequence()
RETURNS bigint
LANGUAGE plpgsql
AS $$
DECLARE
  v_max_num bigint;
  v_next bigint;
BEGIN
  SELECT COALESCE(MAX(substring(grievance_id FROM 5)::bigint), 800)
  INTO v_max_num
  FROM grievances
  WHERE grievance_id ~ '^GRV-[0-9]+$';

  v_next := GREATEST(801, v_max_num + 1);
  PERFORM setval('grievance_id_seq', v_next, FALSE);
  RETURN v_next;
END;
$$;
