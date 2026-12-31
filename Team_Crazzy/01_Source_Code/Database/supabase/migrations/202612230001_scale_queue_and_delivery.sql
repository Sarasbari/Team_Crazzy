-- Task 1 (Queue & Delivery): rollups, counters, partial outbox retries, SKIP LOCKED leases,
-- keyset indexes, and 64-bit advisory lock helper. Standalone SQL only (no pg_get_functiondef wraps).

CREATE TABLE IF NOT EXISTS queue_counters (
  bucket_key TEXT PRIMARY KEY,
  total INTEGER NOT NULL DEFAULT 0 CHECK (total >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS department_sla_rollups (
  department_id TEXT PRIMARY KEY REFERENCES departments(department_id) ON DELETE CASCADE,
  open_backlog INTEGER NOT NULL DEFAULT 0 CHECK (open_backlog >= 0),
  resolved_count INTEGER NOT NULL DEFAULT 0 CHECK (resolved_count >= 0),
  breach_count INTEGER NOT NULL DEFAULT 0 CHECK (breach_count >= 0),
  p50_days DOUBLE PRECISION NOT NULL DEFAULT 0,
  p75_days DOUBLE PRECISION NOT NULL DEFAULT 0,
  refreshed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE queue_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE department_sla_rollups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON queue_counters, department_sla_rollups FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION claim_idempotency_lock(p_key TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_key IS NOT NULL AND length(trim(p_key)) > 0 THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_key, 0));
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION bump_queue_counter(p_key TEXT, p_delta INTEGER)
RETURNS VOID
LANGUAGE sql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  INSERT INTO queue_counters (bucket_key, total, updated_at)
  VALUES (p_key, GREATEST(0, p_delta), now())
  ON CONFLICT (bucket_key) DO UPDATE
    SET total = GREATEST(0, queue_counters.total + p_delta),
        updated_at = now();
$$;

CREATE OR REPLACE FUNCTION apply_grievance_counter_delta(p_row grievances, p_sign INTEGER)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM bump_queue_counter('all', p_sign);
  PERFORM bump_queue_counter('status:' || p_row.status, p_sign);
  PERFORM bump_queue_counter('stage:' || p_row.workflow_stage, p_sign);
  PERFORM bump_queue_counter('origin:' || p_row.data_origin, p_sign);
  IF p_row.sensitive THEN
    PERFORM bump_queue_counter('sensitive:true', p_sign);
  END IF;
  IF p_row.normalized_taluka IS NOT NULL AND length(trim(p_row.normalized_taluka)) > 0 THEN
    PERFORM bump_queue_counter('taluka:' || lower(trim(p_row.normalized_taluka)), p_sign);
  END IF;
  IF p_row.department_id IS NOT NULL THEN
    PERFORM bump_queue_counter('dept:' || p_row.department_id, p_sign);
  END IF;
  IF p_row.status IN ('Submitted', 'In Progress') THEN
    PERFORM bump_queue_counter('open', p_sign);
    IF p_row.priority = 'CRITICAL' THEN
      PERFORM bump_queue_counter('open:priority:CRITICAL', p_sign);
    END IF;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION trg_fn_sync_queue_counters()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM apply_grievance_counter_delta(NEW, 1);
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM apply_grievance_counter_delta(OLD, -1);
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.status IS DISTINCT FROM NEW.status
      OR OLD.workflow_stage IS DISTINCT FROM NEW.workflow_stage
      OR OLD.data_origin IS DISTINCT FROM NEW.data_origin
      OR OLD.sensitive IS DISTINCT FROM NEW.sensitive
      OR lower(trim(COALESCE(OLD.normalized_taluka, ''))) IS DISTINCT FROM lower(trim(COALESCE(NEW.normalized_taluka, '')))
      OR OLD.department_id IS DISTINCT FROM NEW.department_id
      OR OLD.priority IS DISTINCT FROM NEW.priority
    THEN
      PERFORM apply_grievance_counter_delta(OLD, -1);
      PERFORM apply_grievance_counter_delta(NEW, 1);
    END IF;
    RETURN NEW;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_queue_counters ON grievances;
CREATE TRIGGER trg_sync_queue_counters
  AFTER INSERT OR UPDATE OR DELETE ON grievances
  FOR EACH ROW
  EXECUTE FUNCTION trg_fn_sync_queue_counters();

CREATE OR REPLACE FUNCTION reconcile_queue_counters()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_buckets INTEGER;
BEGIN
  DELETE FROM queue_counters;

  INSERT INTO queue_counters (bucket_key, total, updated_at)
  SELECT bucket_key, total, now()
  FROM (
    SELECT 'all'::text AS bucket_key, COUNT(*)::int AS total FROM grievances
    UNION ALL
    SELECT 'open', COUNT(*)::int FROM grievances WHERE status IN ('Submitted', 'In Progress')
    UNION ALL
    SELECT 'open:priority:CRITICAL', COUNT(*)::int FROM grievances
      WHERE status IN ('Submitted', 'In Progress') AND priority = 'CRITICAL'
    UNION ALL
    SELECT 'sensitive:true', COUNT(*)::int FROM grievances WHERE sensitive = TRUE
    UNION ALL
    SELECT 'status:' || status, COUNT(*)::int FROM grievances GROUP BY status
    UNION ALL
    SELECT 'stage:' || workflow_stage, COUNT(*)::int FROM grievances GROUP BY workflow_stage
    UNION ALL
    SELECT 'origin:' || data_origin, COUNT(*)::int FROM grievances GROUP BY data_origin
    UNION ALL
    SELECT 'taluka:' || lower(trim(normalized_taluka)), COUNT(*)::int
      FROM grievances
      WHERE normalized_taluka IS NOT NULL AND length(trim(normalized_taluka)) > 0
      GROUP BY lower(trim(normalized_taluka))
    UNION ALL
    SELECT 'dept:' || department_id, COUNT(*)::int
      FROM grievances
      WHERE department_id IS NOT NULL
      GROUP BY department_id
  ) src
  WHERE total > 0;

  GET DIAGNOSTICS v_buckets = ROW_COUNT;
  RETURN v_buckets;
END;
$$;

CREATE OR REPLACE FUNCTION refresh_department_sla_rollups()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  INSERT INTO department_sla_rollups (
    department_id, open_backlog, resolved_count, breach_count, p50_days, p75_days, refreshed_at
  )
  SELECT
    d.department_id,
    COUNT(g.grievance_id) FILTER (WHERE g.status IN ('Submitted', 'In Progress'))::int,
    COUNT(g.grievance_id) FILTER (
      WHERE g.resolution_date IS NOT NULL AND g.submission_date IS NOT NULL AND g.resolution_date >= g.submission_date
    )::int,
    COUNT(g.grievance_id) FILTER (
      WHERE g.resolution_date IS NOT NULL AND g.submission_date IS NOT NULL
        AND g.sla_days IS NOT NULL AND (g.resolution_date - g.submission_date) > g.sla_days
    )::int,
    COALESCE(percentile_cont(0.50) WITHIN GROUP (
      ORDER BY (g.resolution_date - g.submission_date)::double precision
    ) FILTER (
      WHERE g.resolution_date IS NOT NULL AND g.submission_date IS NOT NULL AND g.resolution_date >= g.submission_date
    ), 0.0)::double precision,
    COALESCE(percentile_cont(0.75) WITHIN GROUP (
      ORDER BY (g.resolution_date - g.submission_date)::double precision
    ) FILTER (
      WHERE g.resolution_date IS NOT NULL AND g.submission_date IS NOT NULL AND g.resolution_date >= g.submission_date
    ), 0.0)::double precision,
    now()
  FROM departments d
  LEFT JOIN grievances g ON g.department_id = d.department_id
  GROUP BY d.department_id
  ON CONFLICT (department_id) DO UPDATE SET
    open_backlog = EXCLUDED.open_backlog,
    resolved_count = EXCLUDED.resolved_count,
    breach_count = EXCLUDED.breach_count,
    p50_days = EXCLUDED.p50_days,
    p75_days = EXCLUDED.p75_days,
    refreshed_at = now();

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- Backfill rollups once idempotently for populated upgrades.
SELECT reconcile_queue_counters();
SELECT refresh_department_sla_rollups();

-- Outbox hardening: lease expiry, dead-letter state, partial retry index, SKIP LOCKED claim.
ALTER TABLE notification_outbox ADD COLUMN IF NOT EXISTS lease_until TIMESTAMPTZ NULL;
ALTER TABLE notification_outbox ADD COLUMN IF NOT EXISTS last_error TEXT NULL;
ALTER TABLE notification_outbox ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ NULL;
ALTER TABLE notification_outbox ADD COLUMN IF NOT EXISTS max_attempts INTEGER NOT NULL DEFAULT 5;

DO $$
DECLARE
  v_con TEXT;
  v_def TEXT;
BEGIN
  SELECT c.conname, pg_get_constraintdef(c.oid)
  INTO v_con, v_def
  FROM pg_constraint c
  WHERE c.conrelid = 'public.notification_outbox'::regclass
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) ILIKE '%status%';

  IF v_con IS NOT NULL AND v_def NOT ILIKE '%DEAD_LETTER%' THEN
    EXECUTE format('ALTER TABLE notification_outbox DROP CONSTRAINT %I', v_con);
    ALTER TABLE notification_outbox
      ADD CONSTRAINT notification_outbox_status_check
      CHECK (status IN ('PENDING', 'DELIVERED', 'RETRYING', 'FAILED', 'DEAD_LETTER'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_outbox_pending_retry
  ON notification_outbox (next_retry_at, created_at)
  WHERE status IN ('PENDING', 'RETRYING');

CREATE OR REPLACE FUNCTION claim_outbox_batch(
  p_batch_size INTEGER DEFAULT 10,
  p_lease_seconds INTEGER DEFAULT 60
)
RETURNS TABLE (
  id UUID,
  grievance_id TEXT,
  mock_webhook_id TEXT,
  event_type TEXT,
  payload JSONB,
  attempts INTEGER,
  max_attempts INTEGER,
  lease_id UUID,
  lease_until TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_lease UUID := gen_random_uuid();
  v_until TIMESTAMPTZ := now() + make_interval(secs => GREATEST(10, LEAST(p_lease_seconds, 600)));
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT no.id
    FROM notification_outbox no
    WHERE no.status IN ('PENDING', 'RETRYING')
      AND no.next_retry_at <= now()
      AND (no.lease_until IS NULL OR no.lease_until < now())
      AND no.attempts < no.max_attempts
    ORDER BY no.next_retry_at ASC, no.created_at ASC
    LIMIT GREATEST(1, LEAST(p_batch_size, 100))
    FOR UPDATE SKIP LOCKED
  )
  UPDATE notification_outbox no
  SET
    status = 'RETRYING',
    attempts = no.attempts + 1,
    lease_id = v_lease,
    lease_until = v_until
  FROM picked
  WHERE no.id = picked.id
  RETURNING
    no.id, no.grievance_id, no.mock_webhook_id, no.event_type, no.payload,
    no.attempts, no.max_attempts, no.lease_id, no.lease_until;
END;
$$;

CREATE OR REPLACE FUNCTION complete_outbox_item(
  p_id UUID,
  p_lease_id UUID,
  p_success BOOLEAN,
  p_error TEXT DEFAULT NULL
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row notification_outbox%ROWTYPE;
  v_next TEXT;
  v_backoff_sec INTEGER;
BEGIN
  SELECT * INTO v_row
  FROM notification_outbox
  WHERE id = p_id AND lease_id = p_lease_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN 'STALE_LEASE';
  END IF;

  IF p_success THEN
    UPDATE notification_outbox
    SET status = 'DELIVERED', delivered_at = now(), lease_id = NULL, lease_until = NULL, last_error = NULL
    WHERE id = p_id;
    RETURN 'DELIVERED';
  END IF;

  IF v_row.attempts >= v_row.max_attempts THEN
    v_next := 'DEAD_LETTER';
    UPDATE notification_outbox
    SET status = v_next, lease_id = NULL, lease_until = NULL, last_error = left(COALESCE(p_error, 'max attempts reached'), 500)
    WHERE id = p_id;
    RETURN v_next;
  END IF;

  v_backoff_sec := LEAST(900, (15 * power(2, GREATEST(0, v_row.attempts - 1)))::int);
  v_next := 'RETRYING';
  UPDATE notification_outbox
  SET status = v_next,
      lease_id = NULL,
      lease_until = NULL,
      last_error = left(COALESCE(p_error, 'delivery failed'), 500),
      next_retry_at = now() + make_interval(secs => v_backoff_sec)
  WHERE id = p_id;
  RETURN v_next;
END;
$$;

-- Functional location index (fixes lower() bypass) and exact Task 2 keyset ordering index.
CREATE INDEX IF NOT EXISTS idx_grievances_loc_lower
  ON grievances (lower(normalized_taluka), lower(normalized_locality), submission_date DESC);

CREATE INDEX IF NOT EXISTS idx_grievances_keyset_live
  ON grievances ((data_origin = 'LIVE') DESC, created_at DESC, submission_date DESC, grievance_id DESC);

CREATE INDEX IF NOT EXISTS idx_grievances_open_priority
  ON grievances (priority, created_at DESC, grievance_id)
  WHERE status IN ('Submitted', 'In Progress');

REVOKE EXECUTE ON FUNCTION
  claim_idempotency_lock(TEXT),
  bump_queue_counter(TEXT, INTEGER),
  apply_grievance_counter_delta(grievances, INTEGER),
  trg_fn_sync_queue_counters(),
  reconcile_queue_counters(),
  refresh_department_sla_rollups(),
  claim_outbox_batch(INTEGER, INTEGER),
  complete_outbox_item(UUID, UUID, BOOLEAN, TEXT)
FROM public, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON queue_counters, department_sla_rollups TO service_role;
    GRANT EXECUTE ON FUNCTION
      claim_idempotency_lock(TEXT),
      reconcile_queue_counters(),
      refresh_department_sla_rollups(),
      claim_outbox_batch(INTEGER, INTEGER),
      complete_outbox_item(UUID, UUID, BOOLEAN, TEXT)
    TO service_role;
  END IF;
END $$;
