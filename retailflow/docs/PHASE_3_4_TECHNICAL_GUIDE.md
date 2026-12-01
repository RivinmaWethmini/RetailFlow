# Velnora — Phase 3.4 Technical Architecture & Engineering Guide

> **Scope:** Commercial Product Photography & Media Security, Flexible Variant Matrix, Production Point of Sale, Atomic Checkout Engine, Cashier Shifts, Suspended Carts, Numbered Invoices, Public PII-Free QR Digital Receipts, Partial & Full Returns, Live Business Dashboard, and Low-RAM Performance Engineering.

---

## 1. Product Photography & Media Security Pipeline

Velnora handles real store product photographs (`JPEG`, `PNG`, `WebP`, up to `8 MB`, up to `5` photos per product) without adding heavy native binaries (`sharp` / `libvips`) so memory and disk footprint stay minimal.

### Upload Validation & Sanitization (`velnora-api/src/modules/media/image-security.util.ts`)
1. **Magic-byte inspection (never trusts `Content-Type` or filename extension):**
   - JPEG: `FF D8 FF`
   - PNG: `89 50 4E 47 0D 0A 1A 0A`
   - WebP: `RIFF....WEBP`
   - Rejects SVG, HTML, scripts, disguised executables, or truncated buffers with `400 Bad Request`.
2. **Decompression-bomb protection:**
   - Parses binary image headers (`SOF0/SOF1/SOF2` for JPEG, `IHDR` for PNG, `VP8/VP8L/VP8X` for WebP) before accepting the upload.
   - Enforces maximum dimensions (`6000 × 6000`) and maximum pixel count (`25 megapixels`).
3. **Pure-Buffer metadata stripping:**
   - Strips EXIF, GPS coordinates, XMP, ICC/APP markers, and `COM` comments from JPEG buffers, and non-essential `tEXt`/`iTXt`/`zTXt`/`eXIf` ancillary chunks from PNG buffers, preserving visual quality cleanly in pure Node.js `Buffer` operations.
4. **Private tenant-scoped storage (`LocalStorageAdapter`):**
   - Keys are strictly `{tenantId}/{uuid}.{ext}` validated by a strict UUID regex + `path.resolve` containment check to block path traversal (`../`).
   - Binary files are written first and automatically rolled back if the database transaction fails; deleting a product photo checks reference count before removing disk bytes.
5. **Private authorization + fast streaming:**
   - `GET /api/v1/media/products/:imageId` requires a valid JWT + `catalog.read` permission.
   - Uses a bounded in-memory metadata cache (max `256` entries, `60s` TTL, strictly keyed by `${tenantId}:${imageId}`, evicted on deletion) to avoid opening redundant PostgreSQL transactions on repeated views while enforcing JWT/RBAC on every request.
   - Emits `ETag`, `If-None-Match` (`304 Not Modified`), `Vary: Authorization`, `Cache-Control: private, max-age=3600`, and `X-Content-Type-Options: nosniff`.
6. **Client-side tenant-scoped LRU cache (`retailflow/src/components/ui/tenant-image.tsx`):**
   - Keys every object URL by `${tenantId}:${src}`.
   - Bounded by **both** entry count (`48` images) and total bytes (`12 MB`), revoking evicted `URL.createObjectURL` handles automatically.
   - Tracks an incrementing `cacheEpoch` so any in-flight image fetch that completes after a tenant switch or sign-out is discarded and revoked immediately.
   - Explicitly invalidated on photo upload, primary selection, or deletion.

---

## 2. Database Schema & Multi-Tenant Financial Isolation

All 13 Phase 3.4 tables (`product_images`, `cash_registers`, `cashier_shifts`, `cash_movements`, `sales_orders`, `sales_order_items`, `payments`, `receipt_tokens`, `sales_returns`, `sales_return_items`, `refunds`, `checkout_idempotency_records`, `suspended_carts`) enforce:
- **Composite tenant foreign keys** (`(tenant_id, fk_id)`) so cross-tenant links are impossible at the database engine level.
- **`ENABLE` and `FORCE ROW LEVEL SECURITY`** with `tenant_id = current_setting('app.current_tenant_id', true)::uuid`.
- **Database-enforced ledger immutability** for `velnora_app`:
  - `REVOKE DELETE ON sales_orders, sales_order_items FROM velnora_app;`
  - `REVOKE UPDATE, DELETE, TRUNCATE ON cash_movements, payments, sales_returns, sales_return_items, refunds FROM velnora_app;`
- **Single-open-shift constraint:** partial unique index `cashier_shifts_one_open_per_register_idx` on `(tenant_id, register_id) WHERE status = 'OPEN'` guarantees two cashiers cannot concurrently open two shifts on the same register.

---

## 3. Atomic POS Checkout Engine (`velnora-api/src/modules/pos/pos.service.ts`)

```mermaid
sequenceDiagram
  participant POS as POS Browser (Cart)
  participant API as PosService (NestJS)
  participant PG as PostgreSQL (RLS + ACID TX)

  POS->>API: POST /pos/checkout (idempotencyKey, lines, payments)
  API->>PG: BEGIN + set_config('app.current_tenant_id', tenantId)
  API->>PG: Check checkout_idempotency_records (SHA-256 payload hash)
  alt Duplicate key + same hash
    PG-->>API: Cached receipt snapshot
    API-->>POS: 201 (idempotentReplay: true, zero duplicate stock deduction)
  else Duplicate key + different hash
    API-->>POS: 409 Conflict
  else New transaction
    API->>PG: SELECT tenant FOR UPDATE (lock & increment next_invoice_sequence)
    API->>PG: SELECT inventory_balances ... ORDER BY variant_id FOR UPDATE
    API->>API: Exact integer minor-unit math + Smart Discount Guard
    API->>PG: UPDATE inventory_balances + INSERT stock_movements (SALE_DEDUCTION)
    API->>PG: INSERT sales_orders, sales_order_items, payments, cash_movements, receipt_tokens
    API->>PG: INSERT checkout_idempotency_records
    API->>PG: COMMIT
    API-->>POS: 201 Receipt + Invoice Number + Opaque QR Token
  end
```

### Key Engineering Properties
- **Exact minor-unit integer arithmetic:** All money math is converted via `toCents()` (`Math.round(amount * 100)`) and computed strictly in integers (`subtotalCents`, `discountCents`, `taxCents`, `grandTotalCents`, `changeCents`) to eliminate IEEE-754 floating-point drift.
- **Deadlock-free concurrency safety:** Before deducting stock, line items are sorted deterministically by `variantId` and locked with PostgreSQL `SELECT ... FOR UPDATE`. When two cashiers simultaneously attempt to sell the final remaining unit, PostgreSQL serializes the lock; the first succeeds and decrements stock to `0`, and the second rolls back cleanly with `400 Bad Request` (zero overselling, zero negative stock).
- **Idempotency + payload hash:** Every checkout requires an `idempotencyKey` and computes a canonical SHA-256 hash of the request payload. Network retries replay the original receipt cleanly; reusing a key with modified amounts or lines fails with `409 Conflict`.
- **Smart Discount Guard (without disclosing costs):** Enforces tenant max cashier discount policy and cost-floor protection server-side. If a cashier exceeds allowed discount limits, the server rejects with `403 Forbidden` and a generic business message (*"Manager approval is required for this discount"*) without ever revealing `costPrice` or margin numbers.
- **Sensitive Cost Authorization:** `costPrice`, `unitCost`, `stockValueCost`, `costTotal`, and `estimatedGrossProfit` are omitted from API payloads whenever the caller lacks `reports.profit`.

---

## 4. Returns, Refunds & Public PII-Free QR Receipts

- **Compensating return transactions (`POST /api/v1/orders/:id/returns`):**
  - Requires `refunds.approve` permission (blocked for cashiers with `403`).
  - Validates `returnedQuantity + requestedQty <= originalQuantity` under a row lock.
  - Computes refund proportions from the original `SalesOrderItem` snapshot (preserving exact original discounted price).
  - For `RESELLABLE` items, locks `inventory_balances`, increments `onHand`, and appends a `RETURN_IN` row to the immutable `stock_movements` ledger.
  - For `DAMAGED` items, records the return and refund without returning damaged stock to sellable inventory.
  - Cash refunds deduct from the open cashier shift's `expectedCash` via an append-only `CASH_REFUND` cash movement.
- **Opaque PII-Free Public QR Receipts (`GET /api/v1/receipts/public/:token`):**
  - Stores only the `SHA-256` hash of a 32-byte cryptographically random token in `receipt_tokens`.
  - Resolves via a narrow PostgreSQL `SECURITY DEFINER` function `public_lookup_receipt_by_token_hash(text)` that returns **strictly** store details, invoice number, timestamp, line items, totals, and payment methods — **zero customer name, zero phone, zero buying cost, zero internal tenant ID**.
  - Serves with `Cache-Control: no-store`.

---

## 5. Low-RAM & Offline-Resilient Build Architecture

- **Locally hosted variable fonts (`next/font/local`):** `Inter` (47.1 KB), `Fraunces` (65.7 KB), and `Noto Sans Sinhala` (126.9 KB) are stored locally in `retailflow/src/app/fonts/` under the SIL Open Font License 1.1. Production builds succeed 100% offline with zero Google Fonts latency or DNS blocks.
- **Dashboard SQL aggregation:** Payment totals on `GET /api/v1/orders/dashboard/summary` use SQL `groupBy` (returning at most 3 rows instead of scanning up to 1,000 payment records in Node.js) plus tight field projections.
- **Bounded memory limits:** Compiled NestJS runs with `--max-old-space-size=256`, Next.js production server with `--max-old-space-size=384`, and PostgreSQL connection pooling tuned via measured local benchmarks (`docs/PERFORMANCE_BENCHMARK.md`).
