# Velnora — Backend Architecture, Database Design & Security Specification

This specification reviews and expands the Phase 3–4 backend architecture for **Velnora** (*Intelligent Business Suite*). It follows a **modular monolith** pattern in NestJS backed by PostgreSQL with strict Row-Level Security (RLS) and composite tenant-scoped foreign keys.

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
    SEC["Helmet Security Headers, CORS & Rate Limiter"]
    VAL["Global ValidationPipe (whitelist, forbidNonWhitelisted)"]
    ERR["Global Exception Filter (Safe Error Envelope)"]
    AUTH["Auth Guard + Tenant Context Guard (Phase 3.2)"]
  end

  subgraph Modules["Domain-Driven Modules (Modular Monolith)"]
    M_FOUND["Foundation (Phase 3.1)\nHealth · Config · Prisma · Security"]
    M_IAM["Identity & Access (Phase 3.2)\nAuth · Tenants · Users · RBAC"]
    M_CORE["Core Retail (Phase 3.3)\nProducts · Inventory · POS · Orders · Customers"]
    M_OPS["Operations (Phase 3.4)\nSuppliers · Purchases · Invoices · Payments · Finance · Delivery · Notifications"]
    M_INT["Analytics & Velnora Intelligence (Phase 4)\nRead-Only Analytics · Forecasting · Assistant Tools"]
  end

  subgraph Data["Locally Hosted Data Layer"]
    PG[("PostgreSQL 16\nRLS Enforced (velnora_app role)\nComposite Tenant FKs")]
    REDIS[("Redis (Phase 3.3+)\nRate Limits · Queues · Revocation")]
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

## 2. Database Entity Relationship Diagram (Phase 3.1 Foundation)

All tenant-scoped tables use composite unique keys `(tenant_id, id)` and composite foreign keys `(tenant_id, <fk_id>)` so PostgreSQL itself prevents cross-tenant references even if application code has a bug.

```mermaid
erDiagram
  TENANT {
    uuid id PK
    string slug UK
    string name
    string status
    string currency
    string locale
    timestamptz created_at
    timestamptz updated_at
  }

  USER {
    uuid id PK
    string email UK
    string password_hash
    string full_name
    string status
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
    string user_agent
    string ip_address
    timestamptz expires_at
    timestamptz revoked_at
    timestamptz created_at
  }

  AUDIT_LOG {
    uuid id PK
    uuid tenant_id FK
    uuid actor_user_id FK
    string action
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
   - **Migration / Owner Role (`velnora_owner`)**: Used strictly by `prisma migrate` and seed scripts. Owns tables and defines RLS policies.
   - **Runtime Application Role (`velnora_app`)**: Used by the NestJS runtime (`DATABASE_URL`). Explicitly created with `NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`. Even if an ORM query omits `WHERE tenant_id = ...`, PostgreSQL **cannot** bypass RLS.
2. **`ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`**:
   - Enabled on `roles`, `role_permissions`, `tenant_memberships`, `refresh_token_sessions`, and `audit_logs` (and every future business table).
   - Default-deny policy: `NULLIF(current_setting('app.current_tenant_id', true), '')::uuid = tenant_id`. If no tenant context is set in the transaction, every RLS-protected table returns **0 rows** on `SELECT` and rejects writes on `INSERT/UPDATE/DELETE`.
3. **Transaction-Scoped Context (`SET LOCAL`) — Connection Pool Safety**:
   - Tenant context is **never** set with session-level `SET` (which leaks across pooled connections in PgBouncer or Prisma pools).
   - `TenantDbService.runInTenantTransaction(tenantId, fn)` opens an explicit `prisma.$transaction` and executes `SELECT set_config('app.current_tenant_id', $1, true)` (`is_local = true`). PostgreSQL guarantees the setting is automatically cleared when the transaction commits or rolls back.
4. **Composite Tenant-Scoped Foreign Keys**:
   - Every tenant-owned table has `@@unique([tenantId, id])`.
   - Child tables reference `(tenant_id, parent_id)` instead of `parent_id` alone (for example, `tenant_memberships(tenant_id, role_id)` references `roles(tenant_id, id)`). Attempting to assign Business B's role to a membership in Business A fails with a PostgreSQL foreign-key violation at the schema level.

---

## 4. Authentication Flow Diagram (Planned for Phase 3.2)

```mermaid
sequenceDiagram
  autonumber
  participant C as Client (Next.js)
  participant API as NestJS Auth Module
  participant DB as PostgreSQL (RLS)

  C->>API: POST /api/v1/auth/login (email, password, tenantSlug)
  API->>DB: Lookup User + TenantMembership (Argon2id verify)
  DB-->>API: Verified user_id, tenant_id, role & permissions
  API->>DB: Inside tx SET LOCAL app.current_tenant_id: insert RefreshTokenSession (SHA-256 hash) + AuditLog
  API-->>C: 200 OK { accessToken (15m JWT) } + Set-Cookie refresh_token (HttpOnly, SameSite=Lax, Secure)

  Note over C,API: Authenticated API Call
  C->>API: GET /api/v1/orders (Authorization: Bearer accessToken)
  API->>API: Verify JWT signature & exp -> derive tenantId strictly from token
  API->>DB: BEGIN -> SET LOCAL app.current_tenant_id = token.tenantId -> Query -> COMMIT
  DB-->>API: Strictly tenant-scoped rows
  API-->>C: 200 OK { data, meta }

  Note over C,API: Token Rotation & Reuse Detection
  C->>API: POST /api/v1/auth/refresh (Cookie: refresh_token)
  API->>DB: Verify hash not revoked; rotate token in same family_id
  alt Revoked token reused (theft detected)
    API->>DB: Revoke entire family_id + write AuditLog
    API-->>C: 401 Unauthorized
  else Valid active token
    API-->>C: 200 OK new accessToken + rotated HttpOnly cookie
  end
```

---

## 5. Offline Synchronization Strategy (Phase 3.3+)

- Client stores offline mutations in IndexedDB (`velnora-offline-demo` today; tenant-scoped DB in Phase 3.3) with a client-generated UUIDv7 `idempotency_key` and local timestamp.
- Server enforces `UNIQUE (tenant_id, idempotency_key)` on an `idempotency_records` table inside the same PostgreSQL transaction as the sale and stock ledger write.
- Retries with the same key return the original committed receipt without double-charging or double-deducting inventory.
- If stock went negative because a physical item was sold offline while another terminal sold the last unit, the sale is accepted (the physical handoff happened) and a stock reconciliation alert is emitted rather than dropping revenue.
- Service Worker caches **only** static build assets and `/offline` — never `/api/*` responses or customer PII.

---

## 6. Security Threat Model

| Threat (STRIDE) | Risk | Mitigation | Status |
|---|---|---|---|
| **Cross-Tenant Data Leak** (Info Disclosure / Elevation) | Missing `WHERE tenant_id` or pooled connection bleed | `velnora_app` `NOBYPASSRLS` role + PostgreSQL `FORCE RLS` + `SET LOCAL` per transaction + composite tenant FKs | **Implemented & Tested (Phase 3.1)** |
| **Mass Assignment / Malformed Payloads** (Tampering) | Injection of unpermitted fields (`tenantId`, `roleId`) | Global `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`) | **Implemented & Tested (Phase 3.1)** |
| **Secret / Stack Trace Exposure** (Info Disclosure) | Leaking DB passwords, env vars, or stack traces in errors | Global `AllExceptionsFilter` returning sanitized JSON error envelope + request ID; strict env validation | **Implemented & Tested (Phase 3.1)** |
| **Brute Force / API Abuse** (Denial of Service) | Credential stuffing or endpoint flooding | `@nestjs/throttler` global rate limiting + Helmet security headers + strict CORS allowlist | **Implemented (Phase 3.1)** |
| **Credential / Refresh Token Theft** (Spoofing) | Weak hashes or XSS-readable refresh tokens | Argon2id password hashing, 15m JWT access tokens, HttpOnly rotating refresh cookies with reuse family revocation | **Planned (Phase 3.2)** |
| **Privilege Escalation** (Elevation) | Cashier issuing refunds or viewing profit margins | Server-side RBAC permission guards + tenant membership status checks + immutable `AuditLog` | **Planned (Phase 3.2)** |
| **Unrestricted AI / SQL Injection** (Tampering / Info Disclosure) | LLM generating arbitrary SQL across tenants | Velnora Intelligence tools call only verified read-only tenant-scoped analytics services; never raw SQL | **Planned (Phase 4)** |

---

## 7. API Implementation Roadmap

- **Phase 3.1 (Completed in this milestone)**: NestJS modular monolith scaffold, strict TypeScript, env validation, Helmet/CORS/rate-limiting, global validation & error envelope, structured logging with request IDs, Swagger docs (`/api/docs`), graceful shutdown, PostgreSQL 16 + Prisma schema (`Tenant`, `User`, `Role`, `Permission`, `RolePermission`, `TenantMembership`, `RefreshTokenSession`, `AuditLog`), `FORCE RLS` + `velnora_app` non-bypass role, deterministic 2-tenant seed, automated unit + live PostgreSQL RLS isolation tests.
- **Phase 3.2 (Next)**: Authentication (Argon2id login, tenant registration, JWT access + rotating HttpOnly refresh cookies), RBAC permission guards, tenant switcher, audit logging middleware.
- **Phase 3.3**: Products, Variants, Inventory ledger, POS checkout & idempotent offline sync, Orders, Customers.
- **Phase 3.4**: Suppliers, Purchases, Invoices, Payments, Expenses/Finance, Delivery & COD reconciliation, Notifications.
- **Phase 4**: Velnora Intelligence read-only analytics tools, forecasting model evaluation against the moving-average baseline, CI/CD, backups & restore drills.
