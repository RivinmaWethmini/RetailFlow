# Velnora Web & PWA (`velnora-web`)

> **Clarity in every business decision.**  
> *Every sale, every customer, every decision — connected.*

This package contains the Next.js 15 App Router frontend for **Velnora — Intelligent Business Suite** (Phases 1–2 interactive prototype + Phase 3.0 Velnora rebranding).

---

## Quick Start

```bash
cd retailflow
npm install
npm run dev
```

- Marketing website & interactive POS demo: `http://localhost:3000`
- Connected operations dashboard: `http://localhost:3000/app`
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
| `npm run e2e` | Run Playwright 7-viewport responsive & functional verification |

---

## Brand Identity & Backward-Compatible Data Migration

- **Brand**: Velnora (`velnora` lowercase wordmark + minimalist geometric V monogram), Deep Forest `#143D32`, Emerald `#287D61`, Warm Ivory `#F8F7F2`, Soft Sage `#DCE9DF`, Charcoal `#172620`, Champagne `#D4BB91`, White `#FFFFFF`.
- **Typography**: `Fraunces` (editorial display), `Inter` (UI + tabular figures), `Noto Sans Sinhala` (Sinhala support).
- **Zero Data Loss Migration**: Existing browser demo data stored under legacy keys (`retailflow-demo-v1`, `retailflow-demo-receipts-v1`, `retailflow-inquiries-v1`, `retailflow-offline-demo` IndexedDB, and `retailflow-pos` BroadcastChannel) is automatically migrated or read transparently under the new `velnora-*` keys without deleting existing demo data.

---

## Features Implemented

- **Marketing Website (11 routes)**: `/`, `/features`, `/solutions/retail`, `/solutions/online-sellers`, `/solutions/clothing-stores`, `/pricing`, `/demo`, `/about`, `/contact`, `/login`, `/register`.
- **Connected Dashboard (`/app`, 16 modules)**: Overview, POS, Products, Inventory, Customers, Orders (Social Commerce Inbox), Suppliers, Purchases, Invoices, Payments, Expenses, Delivery (Parcels + Smart COD Reconciliation), Reports, Velnora Intelligence, Notifications, Settings.
- **Velnora Intelligence**: Explainable Business Health Score, Profit Leak Detector, Predictive Stock baseline, What-If Business Simulator, Smart COD Reconciliation, Bilingual Assistant (English & සිංහල), Daily Business Briefing, Customer-Facing Display (`/display`), and PII-free QR Receipts (`/receipt/[id]`).
- **Offline-First PWA Prototype**: Web app manifest (`/manifest.webmanifest`), SVG + PNG icons (`192×192`, `512×512`), static-shell Service Worker (`/sw.js`), `/offline` fallback, and IndexedDB offline transaction queue simulator.

---

## Documentation

- [Design Reference & Implementation Plan](./docs/DESIGN_REFERENCE_AND_PLAN.md)
- [Backend Architecture, ER Diagram & Security Spec](./docs/BACKEND_ARCHITECTURE_ROADMAP.md)
- [Root Workspace README](../README.md)
