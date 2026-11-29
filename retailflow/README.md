# Velnora Web & PWA (`velnora-web`)

> **Clarity in every business decision.**  
> *Every sale, every customer, every decision — connected.*

This package contains the Next.js 15 App Router frontend for **Velnora — Intelligent Business Suite** (Phases 1–2 interactive prototype, Phase 3.0 Velnora rebranding, and Phase 3.2 real Authentication, Tenant Registration, RBAC & Authenticated Business Mode).

---

## Quick Start

1. Copy `.env.example` to `.env.local` (defaults to `NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1`).
2. Start `velnora-api` (for real sign-in, registration, and `/app/*`), then start the frontend:

```powershell
cd retailflow
npm install
npm run dev
```

- Marketing website & interactive POS preview: `http://localhost:3000`
- Sign in / Register business account: `http://localhost:3000/login` · `http://localhost:3000/register`
- **Authenticated Business Mode** (live PostgreSQL tenant & user, zero demo data): `http://localhost:3000/app`
- **Public Demo Sandbox** (interactive fictional 16-module showcase): `http://localhost:3000/demo/app`
- Customer-facing display: `http://localhost:3000/display`

### Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Start local development server |
| `npm run build` | Production build (`next build`) |
| `npm run start` | Serve production build |
| `npm run lint` | ESLint checks (`eslint src`) |
| `npm run typecheck` | TypeScript strict check (`tsc --noEmit`) |
| `npm test` | Run Vitest unit & component tests |
| `npm run e2e` | Run Playwright 7-viewport responsive, Demo Sandbox & live Auth E2E suite |

---

## Two Cleanly Separated Workspace Modes

1. **Authenticated Business Mode (`/app`, `/app/*`)**:
   - Protected by `AuthAppShell` + `AuthProvider`; unauthenticated users redirect to `/login?next=...` with open-redirect validation.
   - Access tokens are stored **strictly in memory** (never `localStorage`, `sessionStorage`, or `IndexedDB`); page reloads restore sessions via the `HttpOnly` refresh cookie + `X-CSRF-Token` double-submit header.
   - Displays real user identity, active tenant, role badge, multi-tenant business switcher, live Settings (Profile, Change Password, Business Settings, Role & Team, Active Sessions, Audit Logs), RBAC permission gating, and clean empty states for Phase 3.3–3.4 operational modules — **zero fictional demo records**.
2. **Public Demo Sandbox (`/demo/app`, `/demo/app/*`)**:
   - Preserves all 16 interactive fictional-data modules (POS, Products, Inventory, Customers, Orders, Suppliers, Purchases, Invoices, Payments, Expenses, Delivery + Smart COD, Reports, Velnora Intelligence, Notifications, Settings), Customer Display (`/display`), PII-free QR Receipts (`/receipt/[id]`), and Offline IndexedDB sync simulator (`velnora-*` keys with automatic migration from legacy `retailflow-*` keys).

---

## Documentation

- [Authentication, Multi-Tenant Isolation & Security Spec (Phase 3.2)](./docs/AUTHENTICATION_AND_SECURITY.md)
- [Design Reference & Implementation Plan](./docs/DESIGN_REFERENCE_AND_PLAN.md)
- [Backend Architecture, ER Diagram & Roadmap](./docs/BACKEND_ARCHITECTURE_ROADMAP.md)
- [Root Workspace README](../README.md)
