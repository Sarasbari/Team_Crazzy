-- Task 1, 8, 9 (Civic Workflows & Privacy): Open311 public ID, channel column,
-- grievance_appeals, consent_receipts, erasure tracking, erasure_ledger, archive_manifests.
-- action_logs ON DELETE CASCADE is intentionally preserved until Task 9 retention review completes.

ALTER TABLE grievances ADD COLUMN IF NOT EXISTS channel TEXT NOT NULL DEFAULT 'web';
ALTER TABLE grievances ADD COLUMN IF NOT EXISTS public_request_id UUID NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE grievances ADD COLUMN IF NOT EXISTS input_revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE grievances ADD COLUMN IF NOT EXISTS erased_at TIMESTAMPTZ NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'grievances_channel_check') THEN
    ALTER TABLE grievances
      ADD CONSTRAINT grievances_channel_check
      CHECK (channel IN ('web', 'voice', 'open311', 'whatsapp'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uniq_grievances_public_request_id
  ON grievances (public_request_id);

-- Formal 30-day appellate review (separate from repair disputes and linked recurrences).
CREATE TABLE IF NOT EXISTS grievance_appeals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  grievance_id TEXT NOT NULL REFERENCES grievances(grievance_id) ON DELETE RESTRICT,
  decision_revision INTEGER NOT NULL,
  appellant_auth_id UUID NULL,
  reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 10 AND 1000),
  state TEXT NOT NULL DEFAULT 'OPEN'
    CHECK (state IN ('OPEN', 'ASSIGNED', 'ESCALATED', 'UPHELD', 'OVERTURNED')),
  assigned_member_id UUID NULL REFERENCES resolution_members(id) ON DELETE SET NULL,
  decision_note TEXT NULL,
  decided_by UUID NULL REFERENCES resolution_members(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ NULL,
  filed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sla_due TIMESTAMPTZ NOT NULL DEFAULT now() + interval '30 days',
  idempotency_key TEXT NOT NULL UNIQUE
);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_open_appeal_per_decision
  ON grievance_appeals (grievance_id, decision_revision)
  WHERE state IN ('OPEN', 'ASSIGNED', 'ESCALATED');

CREATE INDEX IF NOT EXISTS idx_appeals_queue
  ON grievance_appeals (state, sla_due ASC);

-- Versioned privacy notice & consent capture.
CREATE TABLE IF NOT EXISTS consent_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_auth_id UUID NULL,
  grievance_id TEXT NULL REFERENCES grievances(grievance_id) ON DELETE SET NULL,
  notice_version TEXT NOT NULL,
  purpose TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en-IN',
  granted BOOLEAN NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  withdrawn_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_consent_grievance ON consent_receipts (grievance_id, purpose);
CREATE INDEX IF NOT EXISTS idx_consent_subject ON consent_receipts (subject_auth_id, recorded_at DESC)
  WHERE subject_auth_id IS NOT NULL;

-- Erasure workflow + append-only tombstone ledger (replayed before restoring archives).
CREATE TABLE IF NOT EXISTS erasure_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_key TEXT NOT NULL UNIQUE,
  subject_auth_id UUID NULL,
  grievance_id TEXT NULL REFERENCES grievances(grievance_id) ON DELETE SET NULL,
  state TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (state IN ('PENDING', 'IN_PROGRESS', 'PARTIAL_HOLD', 'COMPLETED', 'FAILED')),
  inventory JSONB NOT NULL DEFAULT '{}'::jsonb,
  holds JSONB NOT NULL DEFAULT '[]'::jsonb,
  remaining_copies JSONB NOT NULL DEFAULT '[]'::jsonb,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS erasure_ledger (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  grievance_id TEXT NOT NULL,
  erasure_request_id UUID NOT NULL REFERENCES erasure_requests(id) ON DELETE RESTRICT,
  marker_hash TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('ANONYMIZED', 'MEDIA_ERASED', 'CACHE_CLEARED', 'HELD')),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_erasure_ledger_grv ON erasure_ledger (grievance_id, recorded_at);

CREATE TABLE IF NOT EXISTS archive_manifests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_key TEXT NOT NULL UNIQUE,
  object_key TEXT NOT NULL,
  cutoff_at TIMESTAMPTZ NOT NULL,
  row_count INTEGER NOT NULL CHECK (row_count >= 0),
  sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
  encryption TEXT NOT NULL,
  verified_restore_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE grievance_appeals ENABLE ROW LEVEL SECURITY;
ALTER TABLE consent_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE erasure_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE erasure_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE archive_manifests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON grievance_appeals, consent_receipts, erasure_requests, erasure_ledger, archive_manifests
  FROM public, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE
      ON grievance_appeals, consent_receipts, erasure_requests, erasure_ledger, archive_manifests
      TO service_role;
  END IF;
END $$;
