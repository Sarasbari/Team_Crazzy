---
type: reference
status: live
description: Seed CSV ground truth, PostgreSQL + pgvector DDL, and required indexes.
---

# Database Schema — Supabase PostgreSQL + pgvector

The [managed resolution extension](../../01_Source_Code/Database/supabase/migrations/202612180002_resolution.sql) adds opt-in case, membership, session, policy, work order, inspection, proof, audit, message and replay records. Existing categories and department IDs remain authoritative. The enrollment trigger blocks legacy writes only for participating reports. See the [rollout and rollback instructions](resolution_runbook.md).

Preserve exact CSV column names and IDs. Zero `latitude`/`longitude` columns.

[Operations](../../01_Source_Code/Database/supabase/migrations/202612180003_operations.sql) adds parallel task history, expiry and account authorization, scoped outcomes and a service-only dispatcher. [Evidence controls](../../01_Source_Code/Database/supabase/migrations/202612180004_evidence.sql) adds optional registered sites, holds, retention and erasure receipts. These migrations do not rewrite the department or category masters.

The [cleanup migration](../../01_Source_Code/Database/supabase/migrations/202612180001_cleanup.sql) adds scoped runs, sites, assessments, jobs, report memberships, checks, immutable-by-API events, dispatches and test receipts. The service-only `cleanup_api` serializes commands per run. No existing category, grievance or assignment schema is modified. See [demo boundaries](cleanup_rehearsal.md).

## 1. Seed Ground Truth
- `grievance_category_master.csv`: 30 rows (`C001`–`C030`), 5 sensitive (`C010`, `C017`, `C018`, `C026`, `C030`).
- `department_directory.csv`: 20 rows (`D001`–`D020`), `MOCK-WEBHOOK-D001`..`D020`, `is_real_contact=false`. `D009` has 0 mapped categories (keep valid, do not delete). `C028`/`C029` → `D020`.
- `mock_grievance_history.csv`: 800 rows (`GRV-00001`–`GRV-00800`), 100% English, 16 talukas, 51 localities (`Vazirabad` & `Wazirabad` both present), `data_origin='SYNTHETIC_DEMO'`.

## 2. Core DDL
```sql
CREATE EXTENSION IF NOT EXISTS vector;

CREATE SEQUENCE grievance_id_seq START 801;

CREATE TABLE departments (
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

CREATE TABLE category_master (
  category_id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  subcategory TEXT NOT NULL,
  responsible_department_id TEXT NOT NULL REFERENCES departments(department_id),
  responsible_department TEXT NOT NULL,
  default_assignee TEXT NOT NULL,
  sla_days INTEGER NOT NULL,
  sensitive BOOLEAN NOT NULL DEFAULT FALSE,
  identity_hiding BOOLEAN NOT NULL DEFAULT FALSE,
  default_priority TEXT NOT NULL CHECK (default_priority IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  auto_resolution_allowed BOOLEAN NOT NULL DEFAULT FALSE,
  policy_note TEXT NOT NULL
);

CREATE TABLE grievances (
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
  status TEXT NOT NULL DEFAULT 'Submitted' CHECK (status IN ('Submitted','In Progress','Resolved','Closed')),
  workflow_stage TEXT NOT NULL DEFAULT 'ANALYSIS_PENDING' CHECK (workflow_stage IN (
    'ANALYSIS_PENDING','ANALYZING','REVIEW_PENDING','UNCLASSIFIED',
    'AUTO_ASSIGNED','HUMAN_ASSIGNED','FAILED_ANALYSIS','DUPLICATE_CHECK_PENDING','ACTION_PENDING'
  )),
  resolution_text TEXT NULL,
  citizen_feedback TEXT NULL,
  priority TEXT NULL CHECK (priority IN ('LOW','MEDIUM','HIGH','CRITICAL')),
  sla_days INTEGER NULL,
  due_at TIMESTAMPTZ NULL,
  sensitive BOOLEAN NOT NULL DEFAULT FALSE,
  identity_hiding BOOLEAN NOT NULL DEFAULT FALSE,
  resolution_actor TEXT NOT NULL DEFAULT 'NOT_RESOLVED',
  ai_auto_closed BOOLEAN NOT NULL DEFAULT FALSE,
  data_origin TEXT NOT NULL DEFAULT 'LIVE' CHECK (data_origin IN ('SYNTHETIC_DEMO','LIVE')),
  language TEXT NULL,
  summary_en TEXT NULL,
  citizen_ack TEXT NULL,
  officer_rationale TEXT NULL,
  missing_fields JSONB DEFAULT '[]'::jsonb,
  embedding vector(768) NULL,
  embedding_model TEXT NULL,
  trace_id TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE incident_groups (
  incident_id TEXT PRIMARY KEY,
  category_id TEXT REFERENCES category_master(category_id),
  normalized_locality TEXT,
  normalized_taluka TEXT,
  case_count INTEGER NOT NULL DEFAULT 1,
  risk_band TEXT NOT NULL DEFAULT 'MEDIUM',
  first_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE incident_members (
  incident_id TEXT NOT NULL REFERENCES incident_groups(incident_id) ON DELETE CASCADE,
  grievance_id TEXT NOT NULL REFERENCES grievances(grievance_id) ON DELETE CASCADE,
  score_total NUMERIC(4,3) NOT NULL,
  score_s NUMERIC(4,3),
  score_g NUMERIC(4,3),
  score_t NUMERIC(4,3),
  link_status TEXT NOT NULL DEFAULT 'CANDIDATE' CHECK (link_status IN ('CANDIDATE','CONFIRMED','REJECTED')),
  confirmed_by TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (incident_id, grievance_id)
);

CREATE TABLE action_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  grievance_id TEXT NOT NULL REFERENCES grievances(grievance_id),
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  arguments JSONB DEFAULT '{}'::jsonb,
  result JSONB DEFAULT '{}'::jsonb,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE notification_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  grievance_id TEXT NOT NULL REFERENCES grievances(grievance_id),
  mock_webhook_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','DELIVERED','RETRYING','FAILED')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_retry_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE webhook_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  outbox_id UUID REFERENCES notification_outbox(id),
  mock_webhook_id TEXT NOT NULL,
  grievance_id TEXT NOT NULL,
  request_payload JSONB NOT NULL,
  response_status INTEGER NOT NULL,
  latency_ms INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE locality_aliases (
  raw_locality TEXT PRIMARY KEY,
  canonical_locality TEXT NOT NULL,
  taluka TEXT NOT NULL
);
INSERT INTO locality_aliases VALUES ('Wazirabad','Vazirabad','Nanded'),('Vazirabad','Vazirabad','Nanded');
```

## 3. Required Indexes
```sql
CREATE INDEX idx_grievances_status_created ON grievances(status, created_at DESC);
CREATE INDEX idx_grievances_dept_status ON grievances(department_id, status);
CREATE INDEX idx_grievances_cat_date ON grievances(category_id, submission_date DESC);
CREATE INDEX idx_grievances_loc_date ON grievances(normalized_taluka, normalized_locality, submission_date DESC);
CREATE INDEX idx_grievances_embedding ON grievances USING hnsw (embedding vector_cosine_ops);
CREATE INDEX idx_outbox_retry ON notification_outbox(status, next_retry_at);
CREATE INDEX idx_action_logs_grv ON action_logs(grievance_id, created_at DESC);
```
