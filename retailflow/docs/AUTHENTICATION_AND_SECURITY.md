# Velnora — Authentication, Multi-Tenant Isolation & Security Architecture (Phase 3.2)

This document describes the production-grade authentication, tenant registration, RBAC authorization, session management, and security architecture implemented in **Phase 3.2** across `velnora-api` (NestJS 11 + Prisma + PostgreSQL 16 RLS) and `retailflow` (`velnora-web`, Next.js 15 App Router).

---

## 1. Public Demo Mode vs. Authenticated Business Mode

Velnora strictly separates marketing/sandbox evaluation from real tenant workspaces so fictional demo data can **never** leak into an authenticated business account:

| Surface | Routes | Data Source | Authentication |
|---|---|---|---|
| **Marketing Website** | `/`, `/features`, `/solutions/*`, `/pricing`, `/demo`, `/about`, `/contact`, `/login`, `/register` | Static / local interactive POS preview on `/` | Public |
| **Public Demo Sandbox** | `/demo/app`, `/demo/app/*`, `/display`, `/receipt/[id]`, `/offline` | Browser-local fictional demo dataset (`velnora-demo-v1` + IndexedDB) | Public (clearly badged *Demo Sandbox*) |
| **Authenticated Business Mode** | `/app`, `/app/*` | Live `velnora-api` + PostgreSQL 16 (RLS) | Required — unauthenticated visitors redirect to `/login?next=...` |

Newly registered businesses begin with **zero fictional records** (clean empty states for Phase 3.3–3.4 modules such as POS, Catalog, Inventory, Customers, Orders, Finance, and Velnora Intelligence), while real User Profile, Password Change, Business Settings, Role & Team Management, Active Sessions, and Audit Logs operate live against PostgreSQL.

---

## 2. Authentication & Session Lifecycle

### 2.1 Password Hashing (`PasswordService`)
- Uses **Argon2id** (`@node-rs/argon2`, `Algorithm.Argon2id`, `memoryCost: 19456` KiB, `timeCost: 2`, `parallelism: 1`).
- Password policy enforces at least 10 characters with uppercase, lowercase, number, and symbol (max 128 characters).
- Failed logins on unknown emails run a **dummy Argon2id verification** (`verifyOrDummy`) to minimize timing-based user enumeration, always returning an identical `401 Invalid email or password`.

### 2.2 Token Architecture (`TokenService`)
- **Access Token (JWT, HS256)**:
  - Lifetime: **15 minutes** (`JWT_ACCESS_TTL_SECONDS`, default `900`).
  - Claims: `sub` (userId), `tid` (active tenantId), `sid` (sessionId), `tv` (`user.token_version`), `rc` (role code), `iss` (`velnora-api`), `aud` (`velnora-web`), `iat`, `exp`.
  - **Storage on frontend**: Strictly in **JavaScript module memory** (`retailflow/src/lib/api-client.ts`). Never written to `localStorage`, `sessionStorage`, or `IndexedDB`.
- **Refresh Token (Opaque 48-byte CSPRNG, base64url)**:
  - Stored in PostgreSQL **only as a SHA-256 hex digest** (`refresh_token_sessions.token_hash`). Raw tokens are never persisted or logged.
  - Delivered exclusively via `HttpOnly` cookie:
    - Name: `velnora_refresh`
    - Attributes: `HttpOnly`, `SameSite=Lax`, `Path=/api/v1/auth`, `Secure` (mandatory when `NODE_ENV=production`; `env.validation.ts` rejects `COOKIE_SECURE=false` in production).
  - Lifetime: **14 days** (`REFRESH_TOKEN_TTL_DAYS`, default `14`).
- **CSRF Protection (`CsrfGuard`)**:
  - Cookie-authenticated endpoints (`POST /auth/refresh`, `POST /auth/logout`) validate:
    1. `Origin` (or `Referer` origin fallback) against the configured `CORS_ORIGINS` allowlist.
    2. Double-submit CSRF token: `X-CSRF-Token` request header must match the `velnora_csrf` cookie using `crypto.timingSafeEqual`.

### 2.3 Atomic Business + Owner Registration (`POST /api/v1/auth/register`)
Inside a single PostgreSQL transaction (using the restricted `velnora_app` role):
1. Creates the `Tenant` with unique slug (`slugify` + collision-safe suffix), category, country, currency, and timezone.
2. Executes `SELECT set_config('app.current_tenant_id', $tenantId, true)` (`SET LOCAL`) so all subsequent inserts satisfy PostgreSQL `FORCE ROW LEVEL SECURITY`.
3. Creates the global `User` (lowercased, trimmed unique email; duplicate email rolls back the entire transaction and returns `409 Conflict` with zero orphan tenants).
4. Provisions the 4 default system roles (`Owner`, `Manager`, `Staff`, `Cashier`) and maps all 22 seeded permissions to them via `role_permissions`.
5. Creates the Owner `TenantMembership` (`ACTIVE`).
6. Creates the initial `RefreshTokenSession` (hashed token, new `family_id`) and appends an `auth.registered` `AuditLog` entry.
7. Returns the 15-minute access token + sets `velnora_refresh` (`HttpOnly`) and `velnora_csrf` cookies.

### 2.4 Refresh Token Rotation, Concurrency & Replay Detection (`POST /api/v1/auth/refresh`)

```mermaid
sequenceDiagram
  autonumber
  participant Web as Next.js Client (in-memory JWT)
  participant API as NestJS AuthService
  participant PG as PostgreSQL (RLS + velnora_app)

  Web->>API: POST /api/v1/auth/refresh (HttpOnly velnora_refresh + X-CSRF-Token)
  API->>API: CsrfGuard checks Origin allowlist + timingSafeEqual(cookie, header)
  API->>PG: auth_lookup_refresh_session(sha256(token)) [SECURITY DEFINER]
  API->>PG: BEGIN; SET LOCAL app.current_tenant_id = session.tenant_id
  API->>PG: SELECT ... FROM refresh_token_sessions WHERE id=$1 FOR UPDATE NOWAIT
  alt Row locked by concurrent request (SQLSTATE 55P03)
    API-->>Web: 409 Conflict (token family NOT revoked)
  else Session already revoked (replay detected!)
    API->>PG: UPDATE refresh_token_sessions SET revoked_at=NOW() WHERE family_id=$family
    API->>PG: INSERT AuditLog (action='auth.refresh_reuse_detected', outcome='failure')
    API-->>Web: 401 Unauthorized + Clear cookies
  else Valid active session
    API->>PG: Create rotated RefreshTokenSession (same family_id) + mark old revoked/replaced_by_id
    API->>PG: INSERT AuditLog (action='auth.refreshed', outcome='success')
    API-->>Web: 200 OK { new accessToken } + Set-Cookie rotated velnora_refresh & velnora_csrf
  end
```

- **Frontend single-flight coalescing**: `refreshAuthSession()` in `retailflow/src/lib/api-client.ts` deduplicates parallel `401` retries into one in-flight promise and retries each failed request at most once.

### 2.5 Immediate Access Token Invalidation
Every protected request passes through the global `JwtAuthGuard`, which validates:
1. Cryptographic signature, `iss`, `aud`, and `exp` of the JWT.
2. Live PostgreSQL state via `auth_resolve_session_context(userId, tenantId, sessionId)`:
   - `user_status === 'ACTIVE'`
   - `user.token_version === payload.tv` (incremented on password change and `POST /auth/logout-all`)
   - `tenant_status === 'ACTIVE'`
   - `membership_status === 'ACTIVE'`
   - `session_revoked_at === null` and `session_expires_at > NOW()` (revoked immediately on `POST /auth/logout` or `DELETE /auth/sessions/:sessionId`)
   - Authoritative live `role_code` and `permissions[]` loaded from PostgreSQL (role changes take effect immediately without waiting for JWT expiry).

---

## 3. PostgreSQL RLS & `SECURITY DEFINER` Boundary

The runtime database user `velnora_app` is provisioned with `NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`. Every tenant-scoped table (`roles`, `role_permissions`, `tenant_memberships`, `refresh_token_sessions`, `audit_logs`) enforces `FORCE ROW LEVEL SECURITY` with default-deny policies requiring `SET LOCAL app.current_tenant_id`.

Because pre-tenant authentication flows (login by email, refresh by token hash, and live session/permission validation) must resolve which tenant a user or token belongs to **before** `app.current_tenant_id` is known, Phase 3.2 defines **three narrowly scoped `SECURITY DEFINER` PostgreSQL functions** with `SET search_path = public, pg_temp` (owned by `velnora_owner`, `EXECUTE` granted to `velnora_app`):

1. `auth_get_user_memberships(p_user_id uuid)` — returns active/inactive tenant memberships and role metadata for a single authenticated user ID (used on login, `GET /auth/tenants`, `POST /auth/switch-tenant`).
2. `auth_lookup_refresh_session(p_token_hash text)` — resolves minimal session identifiers (`id`, `tenant_id`, `user_id`, `family_id`, `expires_at`, `revoked_at`) for a single SHA-256 refresh token hash.
3. `auth_resolve_session_context(p_user_id uuid, p_tenant_id uuid, p_session_id uuid)` — verifies live user status, `token_version`, tenant status, membership status, session revocation, and returns the member's authoritative permission codes.

**All normal CRUD operations** (creating sessions, updating tenant settings, listing/modifying members, writing/reading audit logs) execute strictly under `TenantDbService.runInTenantTransaction(tenantId, ...)` with `velnora_app` subject to full PostgreSQL RLS.

---

## 4. Role-Based Access Control (RBAC) Matrix

Global guards (`JwtAuthGuard` + `PermissionsGuard`) enforce **deny-by-default** access across the entire API. Only endpoints explicitly decorated with `@Public()` are reachable without a valid session.

| Permission | Owner | Manager | Staff | Cashier |
|---|:---:|:---:|:---:|:---:|
| `tenant.read` | Yes | Yes | Yes | Yes |
| `settings.manage` | Yes | — | — | — |
| `users.read` | Yes | Yes | — | — |
| `users.manage` | Yes | — | — | — |
| `roles.manage` | Yes | — | — | — |
| `audit.read` | Yes | — | — | — |
| `products.read` | Yes | Yes | Yes | Yes |
| `products.manage` | Yes | Yes | Yes | — |
| `inventory.read` | Yes | Yes | Yes | Yes |
| `inventory.manage` | Yes | Yes | Yes | — |
| `pos.sell` | Yes | Yes | Yes | Yes |
| `pos.refund` | Yes | Yes | — | — |
| `orders.read` | Yes | Yes | Yes | Yes |
| `orders.manage` | Yes | Yes | Yes | — |
| `customers.read` | Yes | Yes | Yes | Yes |
| `customers.manage` | Yes | Yes | Yes | — |
| `suppliers.manage` | Yes | Yes | — | — |
| `purchases.manage` | Yes | Yes | — | — |
| `finance.read` | Yes | Yes | — | — |
| `finance.manage` | Yes | — | — | — |
| `reports.read` | Yes | Yes | — | — |
| `ai.use` | Yes | Yes | — | — |

### Governance Protections
- **Last-Owner Protection**: `PATCH /api/v1/tenants/current/members/:membershipId/role` counts active Owners in the tenant before updating and rejects (`400 Bad Request`) any change that would remove the sole active Owner.
- **Privilege-Escalation Prevention**: A caller cannot assign a role containing permissions they do not themselves hold (`403 Forbidden`), and cross-tenant role IDs are rejected both by RLS (`404 Not Found`) and PostgreSQL composite foreign keys `(tenant_id, role_id)`.

---

## 5. Audit Logging & Immutability

- Migration `20261129040000_phase_3_2_auth_rbac` executes:
  ```sql
  REVOKE UPDATE, DELETE, TRUNCATE ON TABLE "audit_logs" FROM velnora_app;
  ```
- Verified by live PostgreSQL integration tests: `velnora_app` can `INSERT` and `SELECT` tenant-scoped audit records, while `UPDATE` and `DELETE` fail with PostgreSQL `permission denied for table audit_logs`.
- Logged actions include: `auth.registered`, `auth.login_succeeded`, `auth.login_failed`, `auth.refreshed`, `auth.refresh_reuse_detected`, `auth.logout`, `auth.logout_all`, `auth.session_revoked`, `auth.tenant_switched`, `auth.password_changed`, `user.profile_updated`, `tenant.settings_updated`, `tenant.member_role_updated`.
- Metadata is sanitized (`AuditService`) to strip any sensitive keys (`password`, `token`, `secret`, `cookie`, `authorization`).
- **Retention & Compliance**: Archival, retention pruning, and legal deletion jobs must execute out-of-band using an audited administrative maintenance role (`velnora_owner`), never the runtime `velnora_app` credential.

---

## 6. Deferred Future Interfaces (Not Exposed in Phase 3.2)

To avoid fake or unverified security endpoints while keeping clean extension points, the following interfaces are defined in `velnora-api/src/modules/auth/auth.types.ts` and intentionally left unimplemented until dedicated email/SMS/MFA infrastructure is added:
- `EmailVerificationProvider` (schema column `users.email_verified_at` already present)
- `PasswordResetProvider`
- `MfaProvider`
- `EmployeeInvitationProvider`
