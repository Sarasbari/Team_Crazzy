-- NivaranOS Security & Row-Level Security (TRD.md §4)
-- Server-side Route Handlers use SUPABASE_SERVICE_ROLE_KEY (bypasses RLS) and enforce
-- explicit authorization (OFFICER_DEMO_TOKEN) and identity_hiding redaction.
-- Anon key is strictly restricted from reading sensitive/live grievance data directly.

ALTER TABLE departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE category_master ENABLE ROW LEVEL SECURITY;
ALTER TABLE locality_aliases ENABLE ROW LEVEL SECURITY;
ALTER TABLE grievances ENABLE ROW LEVEL SECURITY;
ALTER TABLE incident_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE incident_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE action_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_deliveries ENABLE ROW LEVEL SECURITY;

-- Public read-only access for non-sensitive reference master tables only
DROP POLICY IF EXISTS "Public read departments" ON departments;
CREATE POLICY "Public read departments"
  ON departments FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Public read category_master" ON category_master;
CREATE POLICY "Public read category_master"
  ON category_master FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Public read locality_aliases" ON locality_aliases;
CREATE POLICY "Public read locality_aliases"
  ON locality_aliases FOR SELECT
  TO anon, authenticated
  USING (true);
