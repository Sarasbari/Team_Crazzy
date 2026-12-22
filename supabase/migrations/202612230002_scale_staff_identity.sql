-- Task 1 & Task 4 (Staff Identity): extend resolution_members as the sole staff authority.
-- No parallel staff_roles table and no new dept_lead role. Preserves officer, department, worker, admin.

ALTER TABLE resolution_members ADD COLUMN IF NOT EXISTS auth_user_id UUID NULL;
ALTER TABLE resolution_members ADD COLUMN IF NOT EXISTS can_review_appeals BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE resolution_members ADD COLUMN IF NOT EXISTS linked_at TIMESTAMPTZ NULL;
ALTER TABLE resolution_members ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ NULL;
ALTER TABLE resolution_sessions ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ NULL;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'auth' AND table_name = 'users'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'resolution_members_auth_user_fk'
  ) THEN
    ALTER TABLE resolution_members
      ADD CONSTRAINT resolution_members_auth_user_fk
      FOREIGN KEY (auth_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uniq_resolution_member_auth_scope
  ON resolution_members (auth_user_id, role, COALESCE(department, ''), district)
  WHERE auth_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_resolution_members_auth_active
  ON resolution_members (auth_user_id)
  WHERE auth_user_id IS NOT NULL AND active = TRUE AND revoked_at IS NULL;

-- Always checks live membership row (never trusts stale JWT claims).
CREATE OR REPLACE FUNCTION resolve_staff_memberships(
  p_auth_user_id UUID,
  p_member_id UUID DEFAULT NULL
)
RETURNS TABLE (
  member_id UUID,
  person TEXT,
  role TEXT,
  department TEXT,
  district TEXT,
  clearance BOOLEAN,
  can_review_appeals BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
  SELECT
    m.id,
    m.person,
    m.role,
    m.department,
    m.district,
    m.clearance,
    m.can_review_appeals
  FROM resolution_members m
  WHERE p_auth_user_id IS NOT NULL
    AND m.auth_user_id = p_auth_user_id
    AND m.active = TRUE
    AND m.revoked_at IS NULL
    AND m.valid_from <= now()
    AND (m.valid_until IS NULL OR m.valid_until > now())
    AND (p_member_id IS NULL OR m.id = p_member_id)
  ORDER BY m.role, m.district, COALESCE(m.department, ''), m.id;
$$;

REVOKE EXECUTE ON FUNCTION resolve_staff_memberships(UUID, UUID) FROM public, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION resolve_staff_memberships(UUID, UUID) TO service_role;
  END IF;
END $$;
