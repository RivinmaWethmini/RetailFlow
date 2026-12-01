# Velnora — Intelligent Business Suite

> **Clarity in every business decision.**

Velnora is a premium intelligent business management platform combining an editorial, mobile-first Next.js web/PWA storefront & connected retail operations suite (**Phases 1–2 + 3.0 Rebrand**) with a secure multi-tenant NestJS 11 + PostgreSQL Row-Level Security (RLS) backend (**Phases 3.1–3.5**: Foundation, Auth & RBAC, Product Catalog/Inventory/Suppliers, Product Photography, Production POS, Orders, Invoices, Payments, Returns, Customer CRM, Multi-Channel Online Orders & Stock Reservation, Packing/Shipping & Public Customer Tracking `/track/[token]`, Purchases/GRNs/Supplier Ledger, Expenses & Private Receipts, Customer Credit/Loyalty, COD Settlement & CSV Reconciliation, Courier Analytics & Business Notifications).

---

## Workspace Structure

> The frontend folder retains its original physical directory name (`retailflow/`) to avoid breaking existing development tooling; its package, branding, metadata, icons, and storage keys are fully migrated to **Velnora** (`velnora-web`) with automatic backward-compatible demo-data migration.

```
Retail Project/
├── docker-compose.yml               Local PostgreSQL 16 service with restricted velnora_app role
├── .env.example                     Safe environment template (no real secrets)
├── retailflow/                      Next.js 15 frontend & PWA (package: velnora-web)
│   ├── src/
│   │   ├── app/                     Marketing site, /login, /register, Authenticated /app/*, Public /demo/app/*
│   │   ├── features/auth/           AuthProvider & live session restoration (in-memory JWT only)
│   │   ├── features/app/            Authenticated Business Mode shell, settings & Public Demo Sandbox
│   │   └── lib/api-client.ts        Secure API client (HttpOnly refresh cookies + CSRF + single-flight retry)
│   ├── e2e/                         Playwright 7-viewport responsive, Demo Sandbox & live Auth E2E suites
│   └── docs/                        Design plan, backend architecture, auth security spec & screenshots
└── velnora-api/                     NestJS 11 modular monolith backend (Phases 3.1–3.2)
    ├── prisma/                      PostgreSQL schema, additive RLS + Auth migrations, deterministic 2-tenant seed
    ├── docker/postgres/             Init SQL creating NOBYPASSRLS runtime role (velnora_app)
    ├── scripts/                     Self-contained local PostgreSQL verification & full-stack Playwright E2E runners
    ├── src/                         Auth, RBAC, Users, Tenants, Finance probe, Health, DB/RLS, Security & Config
    └── test/                        Unit, HTTP E2E, live PostgreSQL RLS & Auth/RBAC integration suites
```

---

## Technology Stack

- **Frontend (`retailflow/`)**: Next.js 15 (App Router), React 19, TypeScript strict mode, Tailwind CSS v4, Motion, Recharts, Zustand (Demo Sandbox only), React Hook Form + Zod, Radix UI primitives, Lucide React, QRCode, Vitest + React Testing Library, Playwright.
- **Backend (`velnora-api/`)**: NestJS 11 (modular monolith), Node.js 20+, TypeScript strict mode, Prisma ORM 6.12, PostgreSQL 16 (`FORCE ROW LEVEL SECURITY`, composite tenant-scoped FKs, append-only `audit_logs`), `@node-rs/argon2` (Argon2id), HS256 JWT + SHA-256 opaque rotating refresh cookies, double-submit CSRF, Helmet, `@nestjs/throttler`, Swagger/OpenAPI, Jest + Supertest.
- **Typography & Palette**: Locally hosted SIL OFL variable fonts (`Fraunces`, `Inter`, `Noto Sans Sinhala` via `next/font/local` for 100% offline-resilient builds); Deep Forest `#143D32`, Emerald `#287D61`, Warm Ivory `#F8F7F2`, Soft Sage `#DCE9DF`, Charcoal `#172620`, Champagne `#D4BB91`, White `#FFFFFF`.

---

## Local Development Setup

### Prerequisites

- Node.js 20+ and npm 10+
- Docker Desktop (for PostgreSQL via Docker Compose) **or** use the self-contained local PostgreSQL test/E2E runners included in `velnora-api` (no Docker required).

### 1. Configure Environment Variables

**Windows PowerShell:**
```powershell
Copy-Item velnora-api\.env.example velnora-api\.env
Copy-Item retailflow\.env.example retailflow\.env.local
```

Edit `velnora-api\.env` to set a strong `JWT_ACCESS_SECRET` (at least 32 characters) and local PostgreSQL credentials matching `docker-compose.yml`.

### 2. Start PostgreSQL (Docker Compose)

```powershell
docker compose up -d
```

This starts PostgreSQL 16 on port `5432`, creates database `velnora`, and runs `velnora-api/docker/postgres/init-roles.sql` to provision the restricted runtime role `velnora_app` (`NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`).

### 3. Run Database Migrations, Seed & Start the Backend API

```powershell
cd velnora-api
npm install
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed
npm run start:dev
```

- API base URL: `http://localhost:4000/api/v1`
- Liveness: `GET http://localhost:4000/api/v1/health`
- Readiness (PostgreSQL check): `GET http://localhost:4000/api/v1/health/ready`
- OpenAPI / Swagger docs: `http://localhost:4000/api/docs`

### 4. Run the Velnora Frontend

```powershell
cd retailflow
npm install
npm run dev
```

- Marketing website & interactive POS preview: `http://localhost:3000`
- Sign in / Create Business Account: `http://localhost:3000/login` · `http://localhost:3000/register`
- **Authenticated Business Mode** (real PostgreSQL tenant & user): `http://localhost:3000/app`
- **Public Demo Sandbox** (interactive fictional retail data): `http://localhost:3000/demo/app`
- Customer-facing POS display: `http://localhost:3000/display`

---

## Local Development Seed Accounts (Dev Only — Never Use in Production)

Running `npm run prisma:seed` inside `velnora-api/` seeds two isolated development businesses (`Lanka Linen Co.` and `Kandy Craft Studio`) with Argon2id-hashed passwords (`VelnoraDev#2026`):

| Email | Role & Business Membership | Purpose |
|---|---|---|
| `nimali@lankalinen.example` | **Owner** (`Lanka Linen Co.`) + **Manager** (`Kandy Craft Studio`) | Full Owner testing + Multi-Tenant Switching |
| `ravindu@lankalinen.example` | **Manager** (`Lanka Linen Co.`) | Manager RBAC (finance/reports allowed, settings/audit denied) |
| `sanduni@lankalinen.example` | **Staff** (`Lanka Linen Co.`) | Staff RBAC (catalog/inventory/orders allowed, finance/refunds denied) |
| `kasun@lankalinen.example` | **Cashier** (`Lanka Linen Co.`) | Cashier RBAC (POS sell allowed, finance/settings/inventory edits denied) |
| `dilani@kandycraft.example` | **Owner** (`Kandy Craft Studio`) | Second isolated tenant verification |
| `suspended@kandycraft.example` | **Suspended** (`Kandy Craft Studio`) | Login denial (`403`) testing |

---

## Testing & Verification Commands

### Frontend (`retailflow/`)

```powershell
cd retailflow
npm run typecheck    # TypeScript strict check
npm run lint         # ESLint
npm test             # Vitest unit & React Testing Library tests
npm run build        # Production Next.js build
npm run e2e          # Playwright suite (requires running velnora-api for auth.spec.ts)
```

### Backend (`velnora-api/`)

```powershell
cd velnora-api
npm run typecheck                # TypeScript strict check
npm run lint                     # ESLint
npm test                         # Unit + HTTP E2E foundation & crypto tests
npm run test:integration         # Live PostgreSQL RLS + Auth + RBAC tests (against Docker Postgres)
npm run test:integration:local   # Self-contained PostgreSQL + 3.1->3.2 upgrade + migrations + seed + RLS/Auth/RBAC
npm run build                    # NestJS production build
npx tsx scripts/run-fullstack-e2e.ts  # Boots embedded PostgreSQL + velnora-api + runs full Playwright suite
```

---

## Architecture, Guides & Security Documentation

- [Phase 3.4 Technical Architecture & Engineering Guide](./retailflow/docs/PHASE_3_4_TECHNICAL_GUIDE.md)
- [LinkedIn Showcase & Demo Recording Guide](./retailflow/docs/LINKEDIN_DEMO_RECORDING_GUIDE.md)
- [Performance & Load Benchmark Report](./retailflow/docs/PERFORMANCE_BENCHMARK.md)
- [Product Photography & Font Licensing Attribution](./retailflow/docs/IMAGE_LICENSING_AND_ATTRIBUTION.md)
- [Authentication, Multi-Tenant Isolation & Security Spec](./retailflow/docs/AUTHENTICATION_AND_SECURITY.md)
- [Backend Architecture, ER Diagram & Roadmap](./retailflow/docs/BACKEND_ARCHITECTURE_ROADMAP.md)
- [Design Reference & Implementation Plan](./retailflow/docs/DESIGN_REFERENCE_AND_PLAN.md)

---

## Current Status & Roadmap

- **Completed (Phases 1–2, 3.0–3.4)**: Complete Velnora rebranding & responsive PWA storefront, isolated Public Demo Sandbox (`/demo/app/*`), NestJS + PostgreSQL RLS foundation, Argon2id auth, rotating HttpOnly refresh cookies, CSRF protection, deny-by-default RBAC (4 roles / 22 permissions), Product Catalog & Flexible Variant Matrix, Multi-photo Product Media Pipeline (magic-byte check, decompression-bomb protection, EXIF stripping, private tenant-scoped storage + byte-bounded client LRU cache), Suppliers & Multi-Location Inventory Ledger, Production POS with Atomic Checkout (`FOR UPDATE` row locking, SHA-256 idempotency, Smart Discount Guard, split payments, cashier shifts, held carts, live Customer Display), Numbered Invoices, Thermal & A4 Printing, PII-Free Public QR Digital Receipts (`/receipt/live/[token]`), Partial & Full Returns/Refunds, and Live Business Dashboard (`/app`).
- **Planned (Phase 3.5)**: Customer CRM profiles, Purchase Orders, Expenses & operating P&L, Delivery & Smart COD Reconciliation, and Notification center.
- **Planned (Phase 4)**: Velnora Intelligence read-only analytics tools, demand forecasting, email/MFA/invitation providers, CI/CD, and cloud deployment.
