# Velnora API (`velnora-api`) — Phases 3.1 & 3.2

NestJS 11 modular monolith backend with strict TypeScript, PostgreSQL 16 Row-Level Security (RLS), composite tenant-scoped foreign keys, Argon2id authentication, rotating HttpOnly refresh cookies, CSRF protection, global deny-by-default RBAC (4 roles / 22 permissions), append-only audit logs, Prisma ORM 6.12, Swagger/OpenAPI, structured JSON logging, rate limiting, and Helmet security headers.

## Quick Start

1. Copy `.env.example` to `.env` and configure local credentials (`DATABASE_URL`, `DIRECT_DATABASE_URL`, `JWT_ACCESS_SECRET`).
2. Start PostgreSQL from the repository root: `docker compose up -d`
3. Install, generate Prisma client, migrate, seed, and start:

```powershell
npm install
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed
npm run start:dev
```

## Available Endpoints (Phases 3.1–3.2)

All endpoints except `@Public()` routes require a valid Bearer JWT access token verified against live PostgreSQL user, tenant, membership, and session state.

| Method | Path | Auth / Permission | Description |
|---|---|---|---|
| `GET` | `/api/v1/health` | Public | Service liveness check |
| `GET` | `/api/v1/health/ready` | Public | Live PostgreSQL readiness check |
| `POST` | `/api/v1/health/validate` | Public | Strict DTO validation probe |
| `POST` | `/api/v1/auth/register` | Public (throttled) | Atomic business + Owner registration + HttpOnly refresh cookie |
| `POST` | `/api/v1/auth/login` | Public (throttled) | Constant-time Argon2id login + HttpOnly refresh & CSRF cookies |
| `POST` | `/api/v1/auth/refresh` | Cookie + CSRF | Atomic refresh rotation (`FOR UPDATE NOWAIT` + replay family revocation) |
| `POST` | `/api/v1/auth/logout` | Cookie + CSRF | Revoke current session & clear cookies |
| `POST` | `/api/v1/auth/logout-all` | Authenticated | Revoke all user sessions & bump `token_version` |
| `GET` | `/api/v1/auth/me` | Authenticated | Current user, active tenant, role, permissions & memberships |
| `GET` | `/api/v1/auth/tenants` | Authenticated | List active business memberships for current user |
| `POST` | `/api/v1/auth/switch-tenant` | Authenticated | Switch active tenant context + rotate session |
| `POST` | `/api/v1/auth/change-password` | Authenticated | Verify current password, re-hash, bump `token_version`, revoke old sessions |
| `GET` | `/api/v1/auth/sessions` | Authenticated | List active refresh sessions in current tenant |
| `DELETE` | `/api/v1/auth/sessions/:sessionId` | Authenticated | Revoke an individual active session |
| `GET` / `PATCH` | `/api/v1/users/me` | Authenticated | Read / update authenticated user profile |
| `GET` | `/api/v1/tenants/current` | `tenant.read` | Read active business profile & settings |
| `PATCH` | `/api/v1/tenants/current` | `settings.manage` | Update active business settings (Owner) |
| `GET` | `/api/v1/tenants/current/members` | `users.read` | List tenant members & available roles |
| `PATCH` | `/api/v1/tenants/current/members/:membershipId/role` | `users.manage` | Reassign member role (last-owner & escalation protected) |
| `GET` | `/api/v1/tenants/current/audit-logs` | `audit.read` | Read tenant-scoped append-only security audit log |
| `GET` | `/api/v1/finance/summary` | `finance.read` | Phase 3.2 RBAC probe endpoint (Owner & Manager only) |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/v1/categories` | `catalog.read` / `catalog.manage` | Tenant-scoped product categories |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/v1/products`, `/products/:id/variants`, `/products/lookup` | `catalog.read` / `catalog.manage` | Product catalog, variants, SKU/barcode lookup |
| `GET` / `POST` | `/api/v1/products/export/csv`, `/products/import/csv` | `catalog.read` / `catalog.manage` | Formula-safe CSV export & validated CSV import |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/v1/suppliers` | `catalog.read` / `catalog.manage` | Supplier directory, terms & lead times |
| `GET` / `POST` / `PATCH` | `/api/v1/inventory/locations` | `inventory.read` / `inventory.manage` | Store, warehouse & online fulfillment locations |
| `GET` | `/api/v1/inventory/summary`, `/balances`, `/movements`, `/alerts`, `/reorder-recommendations`, `/export/csv` | `inventory.read` | Live balances, append-only stock ledger, low-stock alerts & reorder plan |
| `POST` | `/api/v1/inventory/adjustments`, `/inventory/receipts` | `inventory.manage` | Row-locked (`FOR UPDATE`) stock adjustments & atomic multi-line supplier receipts |
| `GET` | `/api/docs` | Public | Swagger OpenAPI UI (and `/api/docs-json`) |

## Testing

```powershell
npm run typecheck                     # TypeScript strict check
npm run lint                          # ESLint
npm test                              # Unit + Auth crypto + HTTP E2E tests
npm run test:integration              # Live PostgreSQL RLS + Auth + RBAC tests (Docker Postgres)
npm run test:integration:local        # Self-contained PostgreSQL + 3.1->3.2 upgrade + migrations + seed + RLS/Auth/RBAC
npx tsx scripts/run-fullstack-e2e.ts  # Full-stack PostgreSQL + NestJS API + Next.js Playwright E2E
npm run build                         # Production NestJS build
```

See [../retailflow/docs/AUTHENTICATION_AND_SECURITY.md](../retailflow/docs/AUTHENTICATION_AND_SECURITY.md) for the complete security architecture, RBAC matrix, and RLS/`SECURITY DEFINER` design.
