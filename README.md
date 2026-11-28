# Velnora — Intelligent Business Suite

> **Clarity in every business decision.**  
> *Every sale, every customer, every decision — connected.*

Velnora is a premium intelligent business management platform combining an editorial, mobile-first Next.js web/PWA storefront & connected operations dashboard (**Phases 1–2 + 3.0 Rebrand**) with a multi-tenant NestJS + PostgreSQL Row-Level Security (RLS) backend foundation (**Phase 3.1**).

---

## Workspace Structure

> The frontend folder retains its original physical directory name (`retailflow/`) to avoid breaking existing development tooling; its package, branding, metadata, icons, and storage keys are fully migrated to **Velnora** (`velnora-web`) with automatic backward-compatible demo-data migration.

```
Retail Project/
├── docker-compose.yml               Local PostgreSQL 16 service with restricted velnora_app role
├── .env.example                     Safe environment template (no real secrets)
├── retailflow/                      Next.js 15 frontend & PWA (package: velnora-web)
│   ├── src/                         Marketing site, POS, 16-module /app dashboard, Velnora Intelligence
│   ├── e2e/                         Playwright 7-viewport responsive & functional suite
│   └── docs/                        Design plan, backend architecture & verification screenshots
└── velnora-api/                     NestJS 11 modular monolith backend (Phase 3.1 foundation)
    ├── prisma/                      PostgreSQL schema, RLS migrations, deterministic 2-tenant seed
    ├── docker/postgres/             Init SQL creating NOBYPASSRLS runtime role (velnora_app)
    ├── scripts/                     Self-contained local PostgreSQL RLS verification runner
    ├── src/                         Config, security, structured logging, DB/RLS, Health + 17 domain modules
    └── test/                        Unit, HTTP E2E, and live PostgreSQL tenant-isolation tests
```

---

## Technology Stack

- **Frontend (`retailflow/`)**: Next.js 15 (App Router), React 19, TypeScript strict mode, Tailwind CSS v4, Motion, Recharts, Zustand, React Hook Form + Zod, Radix UI primitives, Lucide React, QRCode, Vitest + React Testing Library, Playwright.
- **Backend (`velnora-api/`)**: NestJS 11 (modular monolith), Node.js 20+, TypeScript strict mode, Prisma ORM 6.12, PostgreSQL 16 (with `FORCE ROW LEVEL SECURITY` and composite tenant-scoped foreign keys), Helmet, `@nestjs/throttler`, Swagger/OpenAPI, Jest + Supertest.
- **Typography & Palette**: `Fraunces` (editorial display serif), `Inter` (UI + tabular numbers), `Noto Sans Sinhala` (Sinhala support); Deep Forest `#143D32`, Emerald `#287D61`, Warm Ivory `#F8F7F2`, Soft Sage `#DCE9DF`, Charcoal `#172620`, Champagne `#D4BB91`, White `#FFFFFF`.

---

## Local Development Setup

### Prerequisites

- Node.js 20+ and npm 10+
- Docker Desktop (for PostgreSQL via Docker Compose) **or** use the self-contained local PostgreSQL test runner included in `velnora-api`

### 1. Configure Environment Variables

```bash
cp velnora-api/.env.example velnora-api/.env
# Edit velnora-api/.env and set local passwords matching docker-compose.yml
```

### 2. Start PostgreSQL (Docker Compose)

```bash
docker compose up -d
```

This starts PostgreSQL 16 on port `5432`, creates database `velnora`, and runs `velnora-api/docker/postgres/init-roles.sql` to provision the restricted runtime role `velnora_app` (`NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`).

### 3. Run Database Migrations, Seed & Start the Backend API

```bash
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

```bash
cd retailflow
npm install
npm run dev
```

- Marketing website & interactive POS demo: `http://localhost:3000`
- Connected operations dashboard: `http://localhost:3000/app`
- Customer-facing POS display: `http://localhost:3000/display`

---

## Testing & Verification Commands

### Frontend (`retailflow/`)

```bash
cd retailflow
npm run typecheck    # TypeScript strict check
npm run lint         # ESLint
npm test             # Vitest unit & React Testing Library tests
npm run build        # Production Next.js build
npm run e2e          # Playwright 7-viewport responsive & functional suite (uses local Chrome)
```

### Backend (`velnora-api/`)

```bash
cd velnora-api
npm run typecheck                # TypeScript strict check
npm run lint                     # ESLint
npm test                         # Unit + HTTP E2E foundation tests
npm run test:integration         # Live PostgreSQL RLS tests (against running Docker Postgres)
npm run test:integration:local   # Self-contained PostgreSQL + migrations + seed + RLS tests (no Docker needed)
npm run build                    # NestJS production build
```

---

## Architecture, ER Diagram & Security

See [retailflow/docs/BACKEND_ARCHITECTURE_ROADMAP.md](./retailflow/docs/BACKEND_ARCHITECTURE_ROADMAP.md) for:
- Modular monolith architecture diagram
- Database Entity Relationship (ER) diagram (`Tenant`, `User`, `Role`, `Permission`, `RolePermission`, `TenantMembership`, `RefreshTokenSession`, `AuditLog`)
- PostgreSQL `FORCE ROW LEVEL SECURITY` + `SET LOCAL` transaction isolation + composite tenant-scoped foreign keys
- Phase 3.2 authentication flow diagram
- Offline synchronization strategy & STRIDE security threat model

---

## Known Limitations & Roadmap

- **Not production-ready yet**: Frontend `/app` continues to run on the deterministic browser-persisted demo store (`velnora-demo-v1`) until Phase 3.2–3.4 APIs are wired behind authentication.
- **No unprotected business APIs**: Only foundation health/readiness/validation endpoints are exposed in Phase 3.1; all 17 domain modules are prepared as clean boundaries pending Phase 3.2 authentication and RBAC guards.
- **Velnora Intelligence**: Prototype uses deterministic demo-data formulas (English & සිංහල) rather than live LLM or external Meta/WhatsApp/courier APIs.
- **Next Milestone (Phase 3.2)**: Authentication (Argon2id + JWT access tokens + rotating HttpOnly refresh cookies with reuse detection), tenant registration, RBAC permission guards, and immutable audit logging.
