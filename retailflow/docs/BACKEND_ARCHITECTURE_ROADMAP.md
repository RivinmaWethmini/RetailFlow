# Velnora — Backend Architecture, Database Design & Security Specification

This specification documents the Phase 3–4 backend architecture for **Velnora** (*Intelligent Business Suite*). It follows a **modular monolith** pattern in NestJS backed by PostgreSQL 16 with strict Row-Level Security (RLS), composite tenant-scoped foreign keys, Argon2id authentication, rotating HttpOnly refresh cookies, and deny-by-default RBAC.

---

## 1. Backend Architecture Diagram (Modular Monolith)

```mermaid
flowchart TB
  subgraph Clients["Clients (Browser / PWA)"]
    WEB["Next.js Web & POS App\n(velnora-web)"]
    DISP["Customer Display / QR Receipt"]
  end

  subgraph Edge["HTTP Boundary (NestJS API v1)"]
    REQID["Request ID & Structured Logger"]
    SEC["Helmet Security Headers, CORS, Cookie Parser & Rate Limiter"]
    VAL["Global ValidationPipe (whitelist, forbidNonWhitelisted)"]
    ERR["Global Exception Filter (Safe Error Envelope)"]
    AUTH["Global JwtAuthGuard + PermissionsGuard + CsrfGuard (Phase 3.2)"]
  end

  subgraph Modules["Domain-Driven Modules (Modular Monolith)"]
    M_FOUND["Foundation (Phase 3.1)\nHealth · Config · Prisma · TenantDbService"]
    M_IAM["Identity & Access (Phase 3.2)\nAuth · Tenants · Users · RBAC · Audit · Finance Probe"]
    M_CORE["Core Retail (Phase 3.3)\nProducts · Inventory · POS · Orders · Customers"]
    M_OPS["Operations (Phase 3.4)\nSuppliers · Purchases · Invoices · Payments · Finance · Delivery · Notifications"]
    M_INT["Analytics & Velnora Intelligence (Phase 4)\nRead-Only Analytics · Forecasting · Assistant Tools"]
  end

  subgraph Data["Locally Hosted Data Layer"]
    PG[("PostgreSQL 16\nFORCE RLS (velnora_app NOBYPASSRLS)\nComposite Tenant FKs · Append-Only AuditLog")]
    REDIS[("Redis (Phase 3.3+)\nDistributed Rate Limits · Queues")]
  end

  WEB --> REQID
  DISP --> REQID
  REQID --> SEC --> VAL --> AUTH --> Modules
  ERR -.-> WEB
  M_FOUND --> PG
  M_IAM --> PG
  M_CORE --> PG
  M_OPS --> PG
  M_INT --> PG
  M_OPS -.-> REDIS
```

---

## 2. Database Entity Relationship Diagram (Phases 3.1 & 3.2)

All tenant-scoped tables use composite unique keys `(tenant_id, id)` and composite foreign keys `(tenant_id, <fk_id>)` so PostgreSQL itself prevents cross-tenant references even if application code has a bug.

```mermaid
erDiagram
  TENANT {
    uuid id PK
    string slug UK
    string name
    string category
    string country
    string currency
    string locale
    string timezone
    decimal tax_rate
    string tax_label
    int low_stock_threshold
    timestamptz terms_accepted_at
    string status
    timestamptz created_at
    timestamptz updated_at
  }

  USER {
    uuid id PK
    string email UK
    string password_hash
    string full_name
    string status
    int token_version
    timestamptz email_verified_at
    timestamptz last_login_at
    timestamptz password_changed_at
    timestamptz created_at
    timestamptz updated_at
  }

  ROLE {
    uuid id PK
    uuid tenant_id FK
    string code
    string name
    string description
    boolean is_system
    timestamptz created_at
    timestamptz updated_at
  }

  PERMISSION {
    uuid id PK
    string code UK
    string module
    string description
    timestamptz created_at
  }

  ROLE_PERMISSION {
    uuid role_id FK
    uuid tenant_id FK
    uuid permission_id FK
    timestamptz created_at
  }

  TENANT_MEMBERSHIP {
    uuid id PK
    uuid tenant_id FK
    uuid user_id FK
    uuid role_id FK
    string status
    timestamptz created_at
    timestamptz updated_at
  }

  REFRESH_TOKEN_SESSION {
    uuid id PK
    uuid tenant_id FK
    uuid user_id FK
    string token_hash UK
    uuid family_id
    uuid replaced_by_id
    string user_agent
    string ip_address
    timestamptz last_used_at
    timestamptz expires_at
    timestamptz revoked_at
    timestamptz created_at
  }

  AUDIT_LOG {
    uuid id PK
    uuid tenant_id FK
    uuid actor_user_id FK
    string action
    string outcome
    string resource_type
    string resource_id
    string request_id
    jsonb metadata
    timestamptz created_at
  }

  TENANT ||--o{ ROLE : "defines"
  TENANT ||--o{ TENANT_MEMBERSHIP : "has"
  USER ||--o{ TENANT_MEMBERSHIP : "belongs to"
  ROLE ||--o{ TENANT_MEMBERSHIP : "assigned via (tenant_id, role_id)"
  ROLE ||--o{ ROLE_PERMISSION : "grants (tenant_id, role_id)"
  PERMISSION ||--o{ ROLE_PERMISSION : "granted by"
  TENANT ||--o{ REFRESH_TOKEN_SESSION : "scopes"
  USER ||--o{ REFRESH_TOKEN_SESSION : "owns"
  TENANT ||--o{ AUDIT_LOG : "records"
  USER ||--o{ AUDIT_LOG : "performed by"
```

---

## 3. Multi-Tenant Isolation Strategy (Defence in Depth)

1. **Two Separate PostgreSQL Roles**:
   - **Migration / Owner Role (`velnora_owner`)**: Used strictly by `prisma migrate`, seed scripts, and administrative retention maintenance.
   - **Runtime Application Role (`velnora_app`)**: Used by the NestJS runtime (`DATABASE_URL`). Explicitly created with `NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`, and explicitly denied `UPDATE, DELETE, TRUNCATE` on `audit_logs`.
2. **`ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`**:
   - Enabled on `roles`, `role_permissions`, `tenant_memberships`, `refresh_token_sessions`, and `audit_logs` (and every future business table).
   - Default-deny policy: `NULLIF(current_setting('app.current_tenant_id', true), '')::uuid = tenant_id`. Without a transaction-local tenant ID, every RLS-protected table returns 0 rows on `SELECT` and rejects writes.
3. **Transaction-Scoped Context (`SET LOCAL`) — Connection Pool Safety**:
   - `TenantDbService.runInTenantTransaction(tenantId, fn)` opens an explicit `prisma.$transaction` and executes `SELECT set_config('app.current_tenant_id', $1, true)` (`is_local = true`).
4. **Narrow `SECURITY DEFINER` Pre-Tenant Auth Lookups**:
   - Three single-purpose PostgreSQL functions (`auth_get_user_memberships`, `auth_lookup_refresh_session`, `auth_resolve_session_context`) with `SET search_path = public, pg_temp` allow pre-tenant login/refresh/JWT verification without weakening table-level RLS.
5. **Composite Tenant-Scoped Foreign Keys**:
   - `tenant_memberships(tenant_id, role_id)` references `roles(tenant_id, id)` and `role_permissions(tenant_id, role_id)` references `roles(tenant_id, id)`, preventing cross-tenant references at the schema level.

---

## 4. Authentication & Refresh Rotation Flow (Implemented in Phase 3.2)

See [AUTHENTICATION_AND_SECURITY.md](./AUTHENTICATION_AND_SECURITY.md) for the complete sequence diagram, CSRF verification rules, `FOR UPDATE NOWAIT` concurrent refresh semantics, token-family replay revocation, and 4-role × 22-permission RBAC matrix.

---

## 5. Offline Synchronization Strategy (Phase 3.3+)

- Client stores offline mutations in IndexedDB (`velnora-offline-demo` for Demo Sandbox; tenant-scoped DB in Phase 3.3) with a client-generated UUIDv7 `idempotency_key` and local timestamp.
- Server enforces `UNIQUE (tenant_id, idempotency_key)` on an `idempotency_records` table inside the same PostgreSQL transaction as the sale and stock ledger write.
- Retries with the same key return the original committed receipt without double-charging or double-deducting inventory.
- Service Worker caches **only** static build assets and `/offline` — never `/api/*` responses, auth cookies, or customer PII.

---

## 6. Security Threat Model

| Threat (STRIDE) | Risk | Mitigation | Status |
|---|---|---|---|
| **Cross-Tenant Data Leak** (Info Disclosure / Elevation) | Missing `WHERE tenant_id` or pooled connection bleed | `velnora_app` `NOBYPASSRLS` + `FORCE RLS` + `SET LOCAL` per transaction + composite tenant FKs | **Implemented & Tested (Phase 3.1–3.2)** |
| **Mass Assignment / Malformed Payloads** (Tampering) | Injection of unpermitted fields (`tenantId`, `roleId`) | Global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`, `transform`) | **Implemented & Tested (Phase 3.1–3.2)** |
| **Secret / Stack Trace Exposure** (Info Disclosure) | Leaking DB passwords, env vars, or stack traces | Global `AllExceptionsFilter` + strict env validation (rejects `COOKIE_SECURE=false` in prod) | **Implemented & Tested (Phase 3.1–3.2)** |
| **Brute Force / API Abuse** (Denial of Service) | Credential stuffing or endpoint flooding | `@nestjs/throttler` global + auth-route rate limits + Helmet + strict CORS allowlist | **Implemented & Tested (Phase 3.1–3.2)** |
| **Credential / Refresh Token Theft & CSRF** (Spoofing) | Weak hashes, XSS-stolen tokens, CSRF refresh/logout | Argon2id + dummy timing equalize, in-memory 15m JWT, HttpOnly SHA-256 rotating refresh cookies + `FOR UPDATE NOWAIT` + replay family revocation + Origin & double-submit CSRF | **Implemented & Tested (Phase 3.2)** |
| **Privilege Escalation & Audit Tampering** (Elevation / Repudiation) | Cashier reading profit or attacker deleting audit logs | Global deny-by-default `JwtAuthGuard` + `PermissionsGuard` (22 permissions), last-owner & escalation guards, `REVOKE UPDATE/DELETE/TRUNCATE ON audit_logs` from `velnora_app` | **Implemented & Tested (Phase 3.2)** |
| **Unrestricted AI / SQL Injection** (Tampering / Info Disclosure) | LLM generating arbitrary SQL across tenants | Velnora Intelligence tools call only verified read-only tenant-scoped analytics services; never raw SQL | **Planned (Phase 4)** |

---

## 7. API Implementation Roadmap

- **Phase 3.1 (Completed)**: NestJS modular monolith scaffold, strict TypeScript, env validation, Helmet/CORS/rate-limiting, global validation & error envelope, structured logging with request IDs, Swagger docs (`/api/docs`), PostgreSQL 16 + Prisma schema, `FORCE RLS` + `velnora_app` non-bypass role, deterministic 2-tenant seed, automated unit + live PostgreSQL RLS isolation tests.
- **Phase 3.2 (Completed in this milestone)**: Argon2id authentication, atomic business + Owner registration, 15-minute in-memory JWT access tokens, rotating HttpOnly SHA-256 refresh cookies with `FOR UPDATE NOWAIT` concurrency handling & replay family revocation, double-submit CSRF + Origin checks, immediate revocation via `token_version` & `session.revoked_at`, 4-role/22-permission global RBAC with last-owner & privilege-escalation protection, append-only `audit_logs`, multi-tenant switcher, and Authenticated Business Mode (`/app/*`) separated from Public Demo Mode (`/demo/app/*`).
- **Phase 3.3 (Next)**: Products, Variants, Inventory ledger, POS checkout & idempotent offline sync, Orders, Customers.
- **Phase 3.4**: Suppliers, Purchases, Invoices, Payments, Expenses/Finance, Delivery & COD reconciliation, Notifications.
- **Phase 4**: Velnora Intelligence read-only analytics tools, forecasting model evaluation against the moving-average baseline, email verification / password reset / MFA / employee invitation providers, CI/CD, backups & restore drills.
