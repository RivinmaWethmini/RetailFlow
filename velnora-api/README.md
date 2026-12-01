# Velnora API (`velnora-api`) — Phases 3.1–3.5

NestJS 11 modular monolith backend with strict TypeScript, PostgreSQL Row-Level Security (RLS), composite tenant-scoped foreign keys, Argon2id authentication, rotating HttpOnly refresh cookies, CSRF protection, global deny-by-default RBAC (4 roles / 22 permissions), append-only financial & audit ledgers, secure product photography pipeline, atomic POS checkout engine, cashier shifts, returns/refunds, Customer CRM, multi-channel online orders with transaction-safe stock reservation, packing checklists & partial shipments, revocable PII-free public customer tracking (`/track/[token]`) with narrow media authorization, purchase orders/GRNs/supplier ledger, expenses with private receipt uploads, customer credit/loyalty ledgers, COD settlement & CSV courier reconciliation, courier analytics, and persistent business notifications.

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
| `POST` / `PATCH` / `DELETE` | `/api/v1/products/:productId/images`, `/images/:imageId` | `catalog.manage` | Multi-photo upload (magic-byte, EXIF strip, 5/product), primary toggle & delete |
| `GET` | `/api/v1/media/products/:imageId` | `catalog.read` | Private tenant-authorized image stream with `ETag` / `304` & bounded metadata cache |
| `POST` | `/api/v1/pos/checkout` | `pos.checkout` | Atomic POS checkout (exact minor-unit math, `FOR UPDATE` locking, idempotency, split pay, Smart Discount Guard) |
| `GET` / `POST` | `/api/v1/pos/registers`, `/pos/shifts/active`, `/pos/shifts`, `/pos/shifts/open`, `/pos/shifts/:id/cash-movements`, `/pos/shifts/:id/close` | `pos.checkout` | Cash register listing, shift open/close reconciliation & drawer cash movements |
| `GET` / `POST` / `DELETE` | `/api/v1/pos/suspended-carts`, `/pos/suspended-carts/:id/resume` | `pos.checkout` | Hold & resume suspended carts with live price/stock revalidation |
| `GET` | `/api/v1/orders`, `/orders/:id`, `/orders/:id/invoice`, `/orders/payments/ledger`, `/orders/dashboard/summary` | `orders.read` / `finance.read` | Paginated orders, invoices, payment ledger & timezone-aware live dashboard KPIs |
| `POST` | `/api/v1/orders/:id/returns` | `refunds.approve` | Partial/full returns with original-snapshot refund math & `RESELLABLE` compensating restock |
| `GET` | `/api/v1/receipts/public/:token` | Public (`SECURITY DEFINER`) | Opaque SHA-256 PII-free digital receipt lookup (`Cache-Control: no-store`) |
| `GET` / `POST` / `PATCH` | `/api/v1/customers`, `/customers/check-duplicate`, `/customers/:id/addresses`, `/credit`, `/loyalty` | `customers.read` / `customers.manage` | Customer CRM profiles, normalized duplicate detection, addresses, purchase/return history, store credit & loyalty ledgers |
| `POST` | `/api/v1/orders/online`, `/orders/:id/confirm`, `/orders/:id/cancel`, `/orders/:id/payments` | `orders.manage` | Multi-channel online orders, `FOR UPDATE` stock reservation/release & payment recording |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/v1/delivery/couriers`, `/packing-queue`, `/shipments`, `/verify-scan`, `/pack`, `/dispatch`, `/events`, `/label`, `/tracking-token` | `orders.read` / `orders.manage` | Courier partners, barcode packing verification, partial shipments, stock-safe dispatch, append-only timeline & revocable tracking tokens |
| `GET` | `/api/v1/track/:token`, `/api/v1/track/:token/media/:imageId` | Public (`SECURITY DEFINER`, throttled) | PII-free public customer tracking & narrow shipment-only product thumbnail streaming |
| `GET` / `POST` | `/api/v1/delivery/cod/pending`, `/cod/settlements`, `/cod/reconcile-csv`, `/delivery/analytics` | `finance.read` / `finance.manage` / `orders.read` | COD settlement management, CSV courier reconciliation, delay alerts & courier performance analytics |
| `GET` / `POST` | `/api/v1/purchases/orders`, `/orders/:id/approve`, `/orders/:id/receive`, `/invoices`, `/payments`, `/suppliers/balances` | `reports.profit` / `inventory.manage` / `finance.read` / `finance.manage` | Purchase orders, idempotent partial GRNs, supplier-specific variant costs & supplier payables ledger |
| `GET` / `POST` / `DELETE` | `/api/v1/finance/summary`, `/finance/expenses`, `/finance/expenses/:id/receipt` | `finance.read` / `finance.manage` | Operational summary, business expenses & private tenant-authorized receipt photo uploads |
| `GET` / `POST` | `/api/v1/notifications`, `/notifications/:id/read`, `/notifications/read-all` | `business.read` | Persistent business alerts (low stock, delayed deliveries, missing COD, overdue supplier invoices) |
| `GET` | `/api/docs` | Public | Swagger OpenAPI UI (and `/api/docs-json`) |

## Testing, Showcase & Benchmarks

```powershell
npm run typecheck                     # TypeScript strict check
npm run lint                          # ESLint
npm test                              # Unit + Image Security + Auth crypto + HTTP E2E tests
npm run test:integration              # Live PostgreSQL RLS + Auth + Catalog + POS + CRM + Delivery + Operations tests (Docker Postgres)
npm run test:integration:local        # Self-contained PostgreSQL + 3.1->3.5C upgrade + migrations + seed + all 7 integration suites
npm run benchmark:local               # Bounded local load test comparing connection_limit=5 vs 10 (1/5/10/15/25 users)
npm run showcase:populate             # Populates fictional Lanka Linen Co. showcase store (Phase 3.4 + 3.5) via live API
npm run showcase:reset                # Resets ONLY fictional Lanka Linen Co. showcase tenant and re-populates
npx tsx scripts/run-fullstack-e2e.ts  # Full-stack PostgreSQL + NestJS API + Next.js Playwright E2E
npm run build                         # Production NestJS build
```

See [../retailflow/docs/PHASE_3_5_TECHNICAL_GUIDE.md](../retailflow/docs/PHASE_3_5_TECHNICAL_GUIDE.md) and [../retailflow/docs/AUTHENTICATION_AND_SECURITY.md](../retailflow/docs/AUTHENTICATION_AND_SECURITY.md) for the complete technical & security architecture.
