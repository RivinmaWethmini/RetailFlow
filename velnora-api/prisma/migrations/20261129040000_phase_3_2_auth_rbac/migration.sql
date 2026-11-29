-- Velnora Phase 3.2 Additive Migration:
-- Auth fields, business configuration, refresh token rotation links,
-- audit log immutability for velnora_app, and narrowly scoped SECURITY DEFINER auth lookups.
-- Preserves all Phase 3.1 tables, data, composite FKs, and FORCE RLS policies.

-- 1. Tenant business configuration fields
ALTER TABLE "tenants"
  ADD COLUMN "category" VARCHAR(80) NOT NULL DEFAULT 'retail',
  ADD COLUMN "country" VARCHAR(80) NOT NULL DEFAULT 'LK',
  ADD COLUMN "timezone" VARCHAR(64) NOT NULL DEFAULT 'Asia/Colombo',
  ADD COLUMN "tax_rate" DECIMAL(5, 2) NOT NULL DEFAULT 0,
  ADD COLUMN "tax_label" VARCHAR(40) NOT NULL DEFAULT 'VAT',
  ADD COLUMN "low_stock_threshold" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN "terms_accepted_at" TIMESTAMPTZ(6);

-- 2. User authentication & token-version fields
ALTER TABLE "users"
  ADD COLUMN "token_version" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "email_verified_at" TIMESTAMPTZ(6),
  ADD COLUMN "last_login_at" TIMESTAMPTZ(6),
  ADD COLUMN "password_changed_at" TIMESTAMPTZ(6);

-- 3. Refresh token rotation & session activity fields
ALTER TABLE "refresh_token_sessions"
  ADD COLUMN "replaced_by_id" UUID,
  ADD COLUMN "last_used_at" TIMESTAMPTZ(6);

CREATE INDEX "refresh_token_sessions_tenant_id_user_id_revoked_at_idx"
  ON "refresh_token_sessions"("tenant_id", "user_id", "revoked_at");

-- 4. Audit log outcome column
ALTER TABLE "audit_logs"
  ADD COLUMN "outcome" VARCHAR(30) NOT NULL DEFAULT 'SUCCESS';

-- 5. Enforce audit_logs append-only immutability for the runtime app role
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'velnora_app') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON "audit_logs" FROM velnora_app;
    GRANT SELECT, INSERT ON "audit_logs" TO velnora_app;
  END IF;
END
$$;

-- 6. Narrowly scoped SECURITY DEFINER auth lookup functions.
-- These allow velnora_app to authenticate users and locate a single refresh session by hash
-- BEFORE app.current_tenant_id is known, WITHOUT granting velnora_app BYPASSRLS or table-wide reads.

CREATE OR REPLACE FUNCTION auth_get_user_memberships(p_user_id UUID)
RETURNS TABLE (
  membership_id UUID,
  tenant_id UUID,
  tenant_slug VARCHAR(80),
  tenant_name VARCHAR(160),
  tenant_status "TenantStatus",
  tenant_category VARCHAR(80),
  tenant_country VARCHAR(80),
  tenant_currency VARCHAR(10),
  tenant_timezone VARCHAR(64),
  role_id UUID,
  role_code VARCHAR(60),
  role_name VARCHAR(100),
  membership_status "MembershipStatus"
)
LANGUAGE SQL
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
  SELECT
    tm.id AS membership_id,
    t.id AS tenant_id,
    t.slug AS tenant_slug,
    t.name AS tenant_name,
    t.status AS tenant_status,
    t.category AS tenant_category,
    t.country AS tenant_country,
    t.currency AS tenant_currency,
    t.timezone AS tenant_timezone,
    r.id AS role_id,
    r.code AS role_code,
    r.name AS role_name,
    tm.status AS membership_status
  FROM tenant_memberships tm
  INNER JOIN tenants t ON t.id = tm.tenant_id
  INNER JOIN roles r ON r.tenant_id = tm.tenant_id AND r.id = tm.role_id
  WHERE tm.user_id = p_user_id
  ORDER BY tm.created_at ASC;
$$;

CREATE OR REPLACE FUNCTION auth_lookup_refresh_session(p_token_hash VARCHAR(128))
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  user_id UUID,
  family_id UUID,
  replaced_by_id UUID,
  expires_at TIMESTAMPTZ(6),
  revoked_at TIMESTAMPTZ(6)
)
LANGUAGE SQL
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
  SELECT
    s.id,
    s.tenant_id,
    s.user_id,
    s.family_id,
    s.replaced_by_id,
    s.expires_at,
    s.revoked_at
  FROM refresh_token_sessions s
  WHERE s.token_hash = p_token_hash
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION auth_resolve_session_context(
  p_session_id UUID,
  p_tenant_id UUID,
  p_user_id UUID
)
RETURNS TABLE (
  user_id UUID,
  user_email VARCHAR(255),
  user_full_name VARCHAR(160),
  user_status "UserStatus",
  token_version INTEGER,
  tenant_id UUID,
  tenant_slug VARCHAR(80),
  tenant_name VARCHAR(160),
  tenant_status "TenantStatus",
  membership_id UUID,
  membership_status "MembershipStatus",
  role_id UUID,
  role_code VARCHAR(60),
  role_name VARCHAR(100),
  session_revoked_at TIMESTAMPTZ(6),
  session_expires_at TIMESTAMPTZ(6),
  permissions TEXT[]
)
LANGUAGE SQL
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
  SELECT
    u.id AS user_id,
    u.email AS user_email,
    u.full_name AS user_full_name,
    u.status AS user_status,
    u.token_version AS token_version,
    t.id AS tenant_id,
    t.slug AS tenant_slug,
    t.name AS tenant_name,
    t.status AS tenant_status,
    tm.id AS membership_id,
    tm.status AS membership_status,
    r.id AS role_id,
    r.code AS role_code,
    r.name AS role_name,
    s.revoked_at AS session_revoked_at,
    s.expires_at AS session_expires_at,
    COALESCE(
      ARRAY(
        SELECT p.code
        FROM role_permissions rp
        INNER JOIN permissions p ON p.id = rp.permission_id
        WHERE rp.tenant_id = tm.tenant_id AND rp.role_id = tm.role_id
        ORDER BY p.code
      ),
      ARRAY[]::TEXT[]
    ) AS permissions
  FROM refresh_token_sessions s
  INNER JOIN users u ON u.id = s.user_id
  INNER JOIN tenants t ON t.id = s.tenant_id
  INNER JOIN tenant_memberships tm ON tm.tenant_id = s.tenant_id AND tm.user_id = s.user_id
  INNER JOIN roles r ON r.tenant_id = tm.tenant_id AND r.id = tm.role_id
  WHERE s.id = p_session_id
    AND s.tenant_id = p_tenant_id
    AND s.user_id = p_user_id
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION auth_get_user_memberships(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION auth_lookup_refresh_session(VARCHAR) FROM PUBLIC;
REVOKE ALL ON FUNCTION auth_resolve_session_context(UUID, UUID, UUID) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'velnora_app') THEN
    GRANT EXECUTE ON FUNCTION auth_get_user_memberships(UUID) TO velnora_app;
    GRANT EXECUTE ON FUNCTION auth_lookup_refresh_session(VARCHAR) TO velnora_app;
    GRANT EXECUTE ON FUNCTION auth_resolve_session_context(UUID, UUID, UUID) TO velnora_app;
  END IF;
END
$$;
