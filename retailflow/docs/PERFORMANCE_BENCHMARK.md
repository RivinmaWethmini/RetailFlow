# Velnora — Performance Optimization & Local Load Benchmark Report (Phase 3.4)

> **Test Environment (Actual Measured Hardware):**  
> - **CPU:** 13th Gen Intel(R) Core(TM) i5-1335U (12 logical cores)  
> - **Host RAM:** 15.6 GB physical (`16,009 MB`)  
> - **OS:** Windows 11 x64  
> - **Runtime:** Node.js (NestJS 11 compiled `dist/main.js`, `--max-old-space-size=256`; Next.js 15.5.29 production server, `--max-old-space-size=384`) + PostgreSQL 19.0 (`FORCE RLS`, `velnora_app` non-bypass role)  
> - **Benchmark Script:** [`velnora-api/scripts/load-benchmark.ts`](../../velnora-api/scripts/load-benchmark.ts) (`npm run benchmark:local`) — isolated temporary PostgreSQL instance (`.pg-bench-data`, cleaned up after exit), zero external calls.

---

## 1. Root-Cause Performance Bottlenecks Identified & Fixed

| Bottleneck Identified | Measurement / Symptom | Fix Implemented | Verified Result |
| --- | --- | --- | --- |
| **Critically low `C:` drive free space** | Dropped to `181 MB` free (`ENOSPC` on builds & Windows pagefile/I/O throttling) | Reclaimed `~1.8 GB` safely (`npm-cache` `800.2 MB`, unlocked Windows `%TEMP%`, stale `.pg-*-data` & `.next/cache/webpack`); disabled webpack disk packfiles (`config.cache = false` in `next.config.ts`) | **`1,983 MB` free on `C:`**; `.next` build size reduced from `408.8 MB` → **`11.2 MB`** |
| **Circular module import on `/app/products`** | `auth-context.tsx` ↔ `tenant-image.tsx` cycle stalled `/app/products` hydration in Playwright | Extracted pure cache module into standalone [`tenant-image-cache.ts`](../src/lib/tenant-image-cache.ts) | Full 29-step clothing shop Playwright flow completes in **`8.3s`** |
| **Repeated private image downloads & DB lookups** | Every product card / POS tile / cart item re-fetched `/api/v1/media/products/:id` over HTTP and opened a new Postgres RLS transaction | Added tenant-scoped, byte-bounded (`12 MB`) & count-bounded (`48` entries) LRU client cache with cross-tenant `cacheEpoch` guard + backend bounded metadata cache (`256` entries, `60s` TTL) + `ETag` / `304` + `Vary: Authorization` | Instant `0ms` cached rendering across Catalog/POS/Cart; `30ms` cold image stream; verified by 3 unit tests in `tenant-image.test.ts` |
| **Dashboard payment row scan** | `getDashboardSummary` fetched up to `1,000` raw payment rows into Node.js memory | Replaced with SQL `payment.groupBy({ by: ["method"], _sum: { amount: true } })` (max 3 rows) + tight `select` projection + accurate net-of-returns COGS | Dashboard summary responds in **`26–43 ms`** during live E2E |
| **External Google Fonts blocking offline builds** | `next/font/google` failed with `ENOTFOUND fonts.googleapis.com` when `.next/cache` was pruned | Self-hosted official SIL OFL variable `.woff2` fonts (`Inter` `47.1 KB`, `Fraunces` `65.7 KB`, `Noto Sans Sinhala` `126.9 KB`) via `next/font/local` | **100% offline-resilient Next.js production builds** (`50/50` routes) |
| **Over-provisioned DB connection pool (`10` vs `5`)** | Measured below: `connection_limit=10` increased PG memory by `+131 MB` and worsened tail latency under `FOR UPDATE` checkout contention | Benchmarked both pools across `1–25` concurrent users and standardized on **`connection_limit=5`** | Higher RPS (`112–132 RPS`), lower p95 (`159–388 ms`), **`-131.3 MB` PostgreSQL RAM** |

---

## 2. Connection Pool Comparison Benchmark (`connection_limit=5` vs `10`)

Workload mix across all workers: product search (`GET /products?search=Linen`), inventory balances (`GET /inventory/balances`), dashboard aggregation (`GET /orders/dashboard/summary`), paginated orders (`GET /orders?page=1&pageSize=20`), atomic POS checkout (`POST /pos/checkout` with `FOR UPDATE` inventory locking), and duplicate idempotent checkout replay.

### Pool Size = `5` (Selected — Smallest Stable & Fastest Under Contention)

| Concurrent Users | Requests | Errors | Error Rate | Duration | Throughput (RPS) | p50 Latency | p95 Latency | API RSS (Actual OS) | PostgreSQL RSS (Combined) | Active `velnora_app` Conns |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **1** | 8 | 0 | 0.00% | 0.33s | 24.4 | 33.4 ms | 107.5 ms | 131.6 MB | 182.9 MB | 1 |
| **5** | 40 | 0 | 0.00% | 0.57s | 70.4 | 28.6 ms | 235.8 ms | 136.5 MB | 281.1 MB | 5 |
| **10** | 60 | 0 | 0.00% | 0.45s | **132.0** | **53.4 ms** | **159.4 ms** | 141.2 MB | **286.3 MB** | 5 |
| **15** | 90 | 0 | 0.00% | 0.86s | **104.7** | 118.2 ms | **286.9 ms** | 148.4 MB | **290.6 MB** | 5 |
| **25** | 100 | 0 | 0.00% | 0.89s | **112.2** | 198.7 ms | **387.7 ms** | **151.1 MB** | **295.8 MB** | 5 |

### Pool Size = `10` (Higher Memory & Lock Contention)

| Concurrent Users | Requests | Errors | Error Rate | Duration | Throughput (RPS) | p50 Latency | p95 Latency | API RSS (Actual OS) | PostgreSQL RSS (Combined) | Active `velnora_app` Conns |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **1** | 8 | 0 | 0.00% | 0.19s | 41.8 | 21.4 ms | 45.9 ms | 133.9 MB | 183.5 MB | 1 |
| **5** | 40 | 0 | 0.00% | 0.63s | 63.1 | 45.2 ms | 197.4 ms | 141.6 MB | 283.3 MB | 5 |
| **10** | 60 | 0 | 0.00% | 1.30s | 46.2 | 79.3 ms | 704.4 ms | 146.9 MB | 412.8 MB | 10 |
| **15** | 90 | 0 | 0.00% | 0.99s | 91.3 | 86.8 ms | 523.5 ms | 150.8 MB | 420.9 MB | 10 |
| **25** | 100 | 0 | 0.00% | 0.97s | 102.8 | 164.1 ms | 567.8 ms | 156.6 MB | 427.1 MB | 10 |

### Pool Selection Rationale
- At 10–25 concurrent users, **`connection_limit=5` outperforms `connection_limit=10` on both p95 latency (`159–388 ms` vs `524–704 ms`) and throughput (`105–132 RPS` vs `46–103 RPS`)** while cutting combined API + PostgreSQL peak RAM from **`583.7 MB` down to `446.9 MB` (`-23.4%`)**.
- Both pools sustained **0.00% errors** across all concurrency tiers up to 25 concurrent users.

---

## 3. Full-Stack Runtime Memory Telemetry (Actual OS Process Working Set)

Measured during the complete 16-test Playwright full-stack E2E run (`run-fullstack-e2e.ts`) vs. the Phase 3.3 baseline:

| Metric | Phase 3.3 Baseline | Phase 3.4 Final (Measured) | Notes |
| --- | ---: | ---: | --- |
| `velnora-api` Working Set (RSS) | 132.1 MB | **136.7 MB** | Includes Media, POS, Orders, Returns, Shifts & Public Receipt modules |
| `velnora-api` Peak RSS | 155.7 MB | **144.4 MB** | **-11.3 MB lower peak RSS** despite 13 new DB models & 3 new modules |
| `velnora-api` CPU Time (Full 16-test E2E) | 5.88s | **4.78s** | **-18.7% CPU time** |
| PostgreSQL Combined Working Set | 256.4 MB | **264.8 MB** | 5 active `velnora_app` connections (`6` total incl. telemetry probe) |
| PostgreSQL CPU Time (Full 16-test E2E) | 2.17s | **1.50s** | **-30.9% DB CPU time** |
| `retailflow` `.next` Build Footprint | 408.8 MB | **11.2 MB** | **-97.3% disk usage** (`config.cache = false`) |
| `retailflow` Next.js Production Server RSS | ~58 MB | **~53–58 MB** | Measured via `Get-Process node` during live stack run |
