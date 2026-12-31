-- Task 1, 3, 6, 7 (Media, Async Analysis, Cache & halfvec Embeddings).
-- Metadata-only media registry (no inline bytes). Keeps existing tables/RPCs intact.

CREATE TABLE IF NOT EXISTS media_objects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  grievance_id TEXT NULL REFERENCES grievances(grievance_id) ON DELETE SET NULL,
  owner_auth_id UUID NULL,
  purpose TEXT NOT NULL CHECK (purpose IN (
    'citizen_site', 'citizen_voice', 'worker_before', 'worker_after',
    'dispute', 'avatar', 'collective', 'clip'
  )),
  bucket TEXT NOT NULL DEFAULT 'nivaran-private',
  object_key TEXT NOT NULL UNIQUE,
  derivative_key TEXT NULL,
  content_type TEXT NOT NULL,
  byte_size BIGINT NOT NULL CHECK (byte_size > 0),
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  phash BIGINT NULL,
  exif_status TEXT NOT NULL DEFAULT 'UNKNOWN'
    CHECK (exif_status IN ('PRESENT', 'MISSING', 'INVALID', 'UNVERIFIABLE', 'UNKNOWN')),
  c2pa_status TEXT NOT NULL DEFAULT 'UNKNOWN'
    CHECK (c2pa_status IN ('VALID', 'INVALID', 'MISSING', 'UNVERIFIABLE', 'UNKNOWN')),
  authenticity_state TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (authenticity_state IN ('PENDING', 'PASS', 'REVIEW_HUMAN', 'RETAKE_LIVE')),
  authenticity_score NUMERIC(4, 3) NULL CHECK (authenticity_score IS NULL OR authenticity_score BETWEEN 0 AND 1),
  authenticity_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  processing_state TEXT NOT NULL DEFAULT 'QUARANTINED'
    CHECK (processing_state IN ('QUARANTINED', 'SANITIZED', 'REJECTED', 'FAILED', 'ERASED')),
  review_status TEXT NOT NULL DEFAULT 'PRIVATE'
    CHECK (review_status IN ('PRIVATE', 'RELEASED', 'HELD', 'ERASED')),
  expires_at TIMESTAMPTZ NOT NULL,
  erased_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_media_sha256 ON media_objects (sha256);
CREATE INDEX IF NOT EXISTS idx_media_phash ON media_objects (phash) WHERE phash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_media_grievance_purpose ON media_objects (grievance_id, purpose);
CREATE INDEX IF NOT EXISTS idx_media_quarantine ON media_objects (processing_state, created_at)
  WHERE processing_state IN ('QUARANTINED', 'FAILED');
CREATE INDEX IF NOT EXISTS idx_media_expiry ON media_objects (expires_at)
  WHERE erased_at IS NULL AND review_status <> 'HELD';

ALTER TABLE resolution_proof ADD COLUMN IF NOT EXISTS media_object_id UUID NULL REFERENCES media_objects(id) ON DELETE SET NULL;
ALTER TABLE resolution_site_reports ADD COLUMN IF NOT EXISTS media_object_id UUID NULL REFERENCES media_objects(id) ON DELETE SET NULL;
-- Do not alter collective_entries columns because collective_current view uses `SELECT e.*`.
CREATE TABLE IF NOT EXISTS media_entity_links (
  entity_kind TEXT NOT NULL CHECK (entity_kind IN ('collective_entry', 'dispute_file', 'repair_clip', 'citizen_profile')),
  entity_id TEXT NOT NULL,
  media_object_id UUID NOT NULL REFERENCES media_objects(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (entity_kind, entity_id, media_object_id)
);
CREATE INDEX IF NOT EXISTS idx_media_entity_links_media ON media_entity_links (media_object_id);

-- Durable async analysis jobs (Task 6).
CREATE TABLE IF NOT EXISTS analysis_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  grievance_id TEXT NOT NULL REFERENCES grievances(grievance_id) ON DELETE CASCADE,
  input_revision INTEGER NOT NULL DEFAULT 1,
  analysis_version TEXT NOT NULL DEFAULT 'v2',
  status TEXT NOT NULL DEFAULT 'QUEUED'
    CHECK (status IN ('QUEUED', 'RUNNING', 'SUCCEEDED', 'RETRYABLE_FAILED', 'MANUAL_REVIEW', 'CANCELLED')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  lease_id UUID NULL,
  lease_until TIMESTAMPTZ NULL,
  next_run_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error TEXT NULL,
  result_summary JSONB NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_analysis_jobs_runnable
  ON analysis_jobs (next_run_at, created_at)
  WHERE status IN ('QUEUED', 'RETRYABLE_FAILED');
CREATE INDEX IF NOT EXISTS idx_analysis_jobs_grievance
  ON analysis_jobs (grievance_id, input_revision DESC);

CREATE OR REPLACE FUNCTION claim_analysis_job(
  p_lease_seconds INTEGER DEFAULT 90
)
RETURNS TABLE (
  id UUID,
  grievance_id TEXT,
  input_revision INTEGER,
  analysis_version TEXT,
  attempts INTEGER,
  max_attempts INTEGER,
  lease_id UUID
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_lease UUID := gen_random_uuid();
  v_until TIMESTAMPTZ := now() + make_interval(secs => GREATEST(15, LEAST(p_lease_seconds, 300)));
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT j.id
    FROM analysis_jobs j
    WHERE j.status IN ('QUEUED', 'RETRYABLE_FAILED', 'RUNNING')
      AND j.next_run_at <= now()
      AND (j.lease_until IS NULL OR j.lease_until < now())
      AND j.attempts < j.max_attempts
    ORDER BY j.next_run_at ASC, j.created_at ASC
    LIMIT 1
    FOR UPDATE SKIP LOCKED
  )
  UPDATE analysis_jobs j
  SET
    status = 'RUNNING',
    attempts = j.attempts + 1,
    lease_id = v_lease,
    lease_until = v_until,
    updated_at = now()
  FROM picked
  WHERE j.id = picked.id
  RETURNING j.id, j.grievance_id, j.input_revision, j.analysis_version, j.attempts, j.max_attempts, j.lease_id;
END;
$$;

-- Scoped exact-hash category cache (never stores summary, identity, evidence or routing).
CREATE TABLE IF NOT EXISTS ai_decision_cache (
  cache_key TEXT PRIMARY KEY CHECK (length(cache_key) = 64),
  jurisdiction TEXT NOT NULL,
  language TEXT NOT NULL,
  model TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  category_id TEXT NOT NULL REFERENCES category_master(category_id) ON DELETE CASCADE,
  confidence NUMERIC(4, 3) NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  hit_count INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_cache_expiry ON ai_decision_cache (expires_at);

-- Narrow half-precision vector store (pgvector 0.8+ halfvec: 2x smaller than vector(768)).
-- Keeps legacy grievances.embedding intact during dual-read transition.
CREATE TABLE IF NOT EXISTS grievance_embeddings (
  grievance_id TEXT PRIMARY KEY REFERENCES grievances(grievance_id) ON DELETE CASCADE,
  embedding halfvec(768) NOT NULL,
  is_public_rag BOOLEAN NOT NULL DEFAULT FALSE,
  model TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_grv_emb_public_hnsw
  ON grievance_embeddings USING hnsw (embedding halfvec_cosine_ops)
  WHERE is_public_rag = TRUE;

CREATE OR REPLACE FUNCTION match_similar_grievances_v2(
  query_embedding halfvec(768),
  match_count INTEGER DEFAULT 5,
  exclude_grievance_id TEXT DEFAULT NULL,
  filter_taluka TEXT DEFAULT NULL
)
RETURNS TABLE (
  grievance_id TEXT,
  category_id TEXT,
  department_id TEXT,
  normalized_taluka TEXT,
  normalized_locality TEXT,
  submission_date DATE,
  status TEXT,
  sla_days INTEGER,
  data_origin TEXT,
  similarity DOUBLE PRECISION
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, extensions, pg_temp
AS $$
  SELECT
    g.grievance_id,
    g.category_id,
    g.department_id,
    g.normalized_taluka,
    g.normalized_locality,
    g.submission_date,
    g.status,
    g.sla_days,
    g.data_origin,
    (1 - (e.embedding <=> query_embedding))::double precision AS similarity
  FROM grievance_embeddings e
  JOIN grievances g ON g.grievance_id = e.grievance_id
  WHERE e.is_public_rag = TRUE
    AND g.sensitive = FALSE
    AND g.identity_hiding = FALSE
    AND (exclude_grievance_id IS NULL OR g.grievance_id <> exclude_grievance_id)
    AND (filter_taluka IS NULL OR lower(g.normalized_taluka) = lower(filter_taluka))
  ORDER BY e.embedding <=> query_embedding ASC
  LIMIT GREATEST(1, LEAST(match_count, 25));
$$;

ALTER TABLE media_objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE media_entity_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE analysis_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_decision_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE grievance_embeddings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON media_objects, media_entity_links, analysis_jobs, ai_decision_cache, grievance_embeddings FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION claim_analysis_job(INTEGER), match_similar_grievances_v2(halfvec(768), INTEGER, TEXT, TEXT)
  FROM public, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON media_objects, media_entity_links, analysis_jobs, ai_decision_cache, grievance_embeddings TO service_role;
    GRANT EXECUTE ON FUNCTION claim_analysis_job(INTEGER), match_similar_grievances_v2(halfvec(768), INTEGER, TEXT, TEXT) TO service_role;
  END IF;
END $$;
