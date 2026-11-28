# Velnora API (`velnora-api`) — Phase 3.1 Backend Foundation

NestJS 11 modular monolith backend with strict TypeScript, PostgreSQL 16 Row-Level Security (RLS), composite tenant-scoped foreign keys, Prisma ORM 6.12, Swagger/OpenAPI, structured JSON logging, rate limiting, and Helmet security headers.

## Quick Start

1. Copy `.env.example` to `.env` and configure local credentials.
2. Start PostgreSQL from the repository root: `docker compose up -d`
3. Install, migrate, seed, and start:

```bash
npm install
npm run prisma:generate
npm run prisma:migrate
npm run prisma:seed
npm run start:dev
```

## Available Endpoints (Phase 3.1 Foundation)

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/v1/health` | Service liveness check (envelope + `X-Request-Id` + Helmet headers) |
| `GET` | `/api/v1/health/ready` | Live PostgreSQL connectivity check (`200` up / `503` degraded) |
| `POST` | `/api/v1/health/validate` | Strict DTO input-validation probe (`whitelist`, `forbidNonWhitelisted`) |
| `GET` | `/api/docs` | Swagger OpenAPI UI (and `/api/docs-json`) |

No business domain endpoints are exposed unprotected in Phase 3.1.

## Testing

```bash
npm run typecheck
npm run lint
npm test                         # Unit + HTTP E2E tests
npm run test:integration         # Live PostgreSQL RLS tests (requires running PostgreSQL)
npm run test:integration:local   # Self-contained PostgreSQL + migrations + seed + RLS suite
npm run build
```
