-- NivaranOS Core Schema (DATABASE.md)
-- Preserves exact CSV column names and IDs. Zero latitude/longitude columns.

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Live citizen complaints start at GRV-00801 after 800 synthetic seed rows (GRV-00001..GRV-00800)
CREATE SEQUENCE IF NOT EXISTS grievance_id_seq START 801;
CREATE SEQUENCE IF NOT EXISTS incident_id_seq START 1;

CREATE TABLE IF NOT EXISTS departments (
  department_id TEXT PRIMARY KEY,
  department_name TEXT NOT NULL,
  service_scope TEXT NOT NULL,
  jurisdiction_type TEXT NOT NULL,
  jurisdiction_mapping TEXT NOT NULL,
  contact_email_demo TEXT NOT NULL,
  contact_channel TEXT NOT NULL,
  mock_webhook_id TEXT NOT NULL UNIQUE,
  is_real_contact BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS category_master (
  category_id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  subcategory TEXT NOT NULL,
  responsible_department_id TEXT NOT NULL REFERENCES departments(department_id),
  responsible_department TEXT NOT NULL,
  default_assignee TEXT NOT NULL,
  sla_days INTEGER NOT NULL,
  sensitive BOOLEAN NOT NULL DEFAULT FALSE,
  identity_hiding BOOLEAN NOT NULL DEFAULT FALSE,
  default_priority TEXT NOT NULL CHECK (default_priority IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  auto_resolution_allowed BOOLEAN NOT NULL DEFAULT FALSE,
  policy_note TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS grievances (
  grievance_id TEXT PRIMARY KEY DEFAULT ('GRV-' || LPAD(nextval('grievance_id_seq')::text, 5, '0')),
  complaint_text TEXT NOT NULL,
  category_id TEXT NULL REFERENCES category_master(category_id),
  category TEXT NULL,
  subcategory TEXT NULL,
  department_id TEXT NULL REFERENCES departments(department_id),
  broad_location_taluka TEXT NULL,
  broad_location_locality TEXT NULL,
  normalized_taluka TEXT NULL,
  normalized_locality TEXT NULL,
  submission_date DATE NOT NULL DEFAULT CURRENT_DATE,
  resolution_date DATE NULL,
  status TEXT NOT NULL DEFAULT 'Submitted' CHECK (status IN ('Submitted', 'In Progress', 'Resolved', 'Closed')),
  workflow_stage TEXT NOT NULL DEFAULT 'ANALYSIS_PENDING' CHECK (workflow_stage IN (
    'ANALYSIS_PENDING',
    'ANALYZING',
    'REVIEW_PENDING',
    'UNCLASSIFIED',
    'AUTO_ASSIGNED',
    'HUMAN_ASSIGNED',
    'FAILED_ANALYSIS',
    'DUPLICATE_CHECK_PENDING',
    'ACTION_PENDING'
  )),
  resolution_text TEXT NULL,
  citizen_feedback TEXT NULL,
  priority TEXT NULL CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  sla_days INTEGER NULL,
  due_at TIMESTAMPTZ NULL,
  sensitive BOOLEAN NOT NULL DEFAULT FALSE,
  identity_hiding BOOLEAN NOT NULL DEFAULT FALSE,
  resolution_actor TEXT NOT NULL DEFAULT 'NOT_RESOLVED',
  ai_auto_closed BOOLEAN NOT NULL DEFAULT FALSE,
  data_origin TEXT NOT NULL DEFAULT 'LIVE' CHECK (data_origin IN ('SYNTHETIC_DEMO', 'LIVE')),
  language TEXT NULL,
  summary_en TEXT NULL,
  citizen_ack TEXT NULL,
  officer_rationale TEXT NULL,
  missing_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  embedding vector(768) NULL,
  embedding_model TEXT NULL,
  trace_id TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_category_not_unclassified_literal CHECK (category_id IS DISTINCT FROM 'UNCLASSIFIED')
);

CREATE TABLE IF NOT EXISTS incident_groups (
  incident_id TEXT PRIMARY KEY DEFAULT ('INC-' || LPAD(nextval('incident_id_seq')::text, 5, '0')),
  category_id TEXT REFERENCES category_master(category_id),
  normalized_locality TEXT,
  normalized_taluka TEXT,
  case_count INTEGER NOT NULL DEFAULT 1,
  risk_band TEXT NOT NULL DEFAULT 'MEDIUM',
  first_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS incident_members (
  incident_id TEXT NOT NULL REFERENCES incident_groups(incident_id) ON DELETE CASCADE,
  grievance_id TEXT NOT NULL REFERENCES grievances(grievance_id) ON DELETE CASCADE,
  score_total NUMERIC(4, 3) NOT NULL,
  score_s NUMERIC(4, 3),
  score_g NUMERIC(4, 3),
  score_t NUMERIC(4, 3),
  link_status TEXT NOT NULL DEFAULT 'CANDIDATE' CHECK (link_status IN ('CANDIDATE', 'CONFIRMED', 'REJECTED')),
  confirmed_by TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (incident_id, grievance_id)
);

CREATE TABLE IF NOT EXISTS action_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  grievance_id TEXT NOT NULL REFERENCES grievances(grievance_id) ON DELETE CASCADE,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  arguments JSONB NOT NULL DEFAULT '{}'::jsonb,
  result JSONB NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS notification_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  grievance_id TEXT NOT NULL REFERENCES grievances(grievance_id) ON DELETE CASCADE,
  mock_webhook_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'DELIVERED', 'RETRYING', 'FAILED')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_retry_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  outbox_id UUID REFERENCES notification_outbox(id) ON DELETE SET NULL,
  mock_webhook_id TEXT NOT NULL,
  grievance_id TEXT NOT NULL REFERENCES grievances(grievance_id) ON DELETE CASCADE,
  request_payload JSONB NOT NULL,
  response_status INTEGER NOT NULL,
  latency_ms INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS locality_aliases (
  raw_locality TEXT PRIMARY KEY,
  canonical_locality TEXT NOT NULL,
  taluka TEXT NOT NULL
);

INSERT INTO locality_aliases (raw_locality, canonical_locality, taluka)
VALUES
  ('Wazirabad', 'Vazirabad', 'Nanded'),
  ('Vazirabad', 'Vazirabad', 'Nanded')
ON CONFLICT (raw_locality) DO NOTHING;

-- Keep updated_at current on grievances mutations
CREATE OR REPLACE FUNCTION set_grievance_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_grievances_updated_at ON grievances;
CREATE TRIGGER trg_grievances_updated_at
  BEFORE UPDATE ON grievances
  FOR EACH ROW
  EXECUTE FUNCTION set_grievance_updated_at();

-- Required Indexes (DATABASE.md)
CREATE INDEX IF NOT EXISTS idx_grievances_status_created ON grievances (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_grievances_dept_status ON grievances (department_id, status);
CREATE INDEX IF NOT EXISTS idx_grievances_cat_date ON grievances (category_id, submission_date DESC);
CREATE INDEX IF NOT EXISTS idx_grievances_loc_date ON grievances (normalized_taluka, normalized_locality, submission_date DESC);
CREATE INDEX IF NOT EXISTS idx_grievances_embedding ON grievances USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS idx_outbox_retry ON notification_outbox (status, next_retry_at);
CREATE INDEX IF NOT EXISTS idx_action_logs_grv ON action_logs (grievance_id, created_at DESC);

-- Operational FK / queue indexes
CREATE INDEX IF NOT EXISTS idx_grievances_workflow_stage ON grievances (workflow_stage, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_incident_members_grv ON incident_members (grievance_id);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_created ON webhook_deliveries (created_at DESC);
