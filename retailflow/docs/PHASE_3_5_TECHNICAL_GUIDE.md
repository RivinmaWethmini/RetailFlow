# Velnora Phase 3.5 Technical Guide — CRM, Multi-Channel Online Orders, Fulfillment Tracking & Business Operations

**Branch:** `feat/phase-3.5-operations-tracking`
**Scope:** Milestones **3.5A** (Customer CRM, Multi-Channel Online Orders & Stock Reservation), **3.5B** (Packing Checklists, Shipping Labels, Couriers, Partial Shipments & SHEIN-Inspired Public Customer Tracking `/track/[token]`), and **3.5C** (Purchase Orders, Partial GRNs, Supplier Ledger, Expenses + Private Receipts, Customer Credit & Loyalty, COD Settlements & CSV Reconciliation, Courier Analytics & Business Notifications).

---

## 1. Database Schema, RLS & PostgreSQL 16 Compatibility

Three additive, zero-downtime migrations extend the Phase 3.1–3.4 schema while preserving every existing record, tenant isolation boundary, and ledger immutability rule:

1. `20261201140000_phase_3_5a_crm_online_orders` — `customers`, `customer_addresses`, `FulfillmentStatus`, extended `SalesChannel` (`FACEBOOK`, `WEBSITE`, `PHONE`), `SalesOrderStatus` (`PENDING`, `CONFIRMED`), `PaymentStatus` (`UNPAID`), `PaymentMethod` (`CASH_ON_DELIVERY`, `STORE_CREDIT`), and order reservation/delivery columns (`reserved_quantity`, `shipped_quantity`, `delivery_charge`, `cod_amount`, `shipping_address_snapshot`).
2. `20261201150000_phase_3_5b_packing_shipping_tracking` — `couriers`, `shipments`, `shipment_items`, append-only `shipment_events`, revocable `tracking_tokens`, and two narrow `SECURITY DEFINER` PostgreSQL lookup functions (`public_lookup_tracking_by_token_hash`, `public_verify_tracking_image`).
3. `20261201160000_phase_3_5c_operations_cod_finance` — `supplier_variant_costs`, `purchase_orders`, `purchase_order_items`, append-only `goods_received_notes`, `supplier_invoices`, append-only `supplier_payments`, `expenses`, append-only `customer_credit_entries`, append-only `loyalty_ledger_entries`, append-only `cod_settlements` & `cod_settlement_items`, and `business_notifications`.

### PostgreSQL 16 vs Local PostgreSQL 19.0 Compatibility Verification
- Local automated tests execute against `embedded-postgres` (**PostgreSQL 19.0**), while `velnora-api/docker-compose.yml` targets **PostgreSQL 16** for production/staging parity.
- All three Phase 3.5 migrations avoid PostgreSQL 17–19-only syntax (using only standard PostgreSQL 16 DDL: `ALTER TYPE ... ADD VALUE IF NOT EXISTS`, `CHECK`, composite `(tenant_id, id)` FKs with `ON DELETE RESTRICT`, `ENABLE/FORCE ROW LEVEL SECURITY`, `SECURITY DEFINER` PL/pgSQL functions, and `GRANT`/`REVOKE`).
- `scripts/verify-postgres-rls.ts` validates an incremental upgrade directly from Phase 3.1 seeded rows through Phase 3.2 → 3.3 → 3.4 → 3.5A → 3.5B → 3.5C with zero data loss.

### Append-Only Immutability Enforced at Database Role Level (`velnora_app`)
In addition to `audit_logs`, `stock_movements`, `cash_movements`, `payments`, `sales_returns`, `sales_return_items`, and `refunds`, Phase 3.5 enforces `REVOKE UPDATE, DELETE, TRUNCATE FROM velnora_app` on:
- `shipment_events`
- `goods_received_notes`
- `supplier_payments`
- `customer_credit_entries`
- `loyalty_ledger_entries`
- `cod_settlements` & `cod_settlement_items`

---

## 2. Stock Reservation & Dispatch Lifecycle (Zero Double Deduction)

1. **Pending Online Order (`POST /api/v1/orders/online`, `confirmImmediately: false`)**: Records order (`status = PENDING`, `fulfillmentStatus = UNFULFILLED`) without reserving stock yet.
2. **Confirm Order (`POST /api/v1/orders/:id/confirm` or `confirmImmediately: true`)**: Locks sorted `inventory_balances` rows `FOR UPDATE`, verifies `on_hand - reserved >= quantity`, increments `inventory_balances.reserved`, and sets `sales_order_items.reserved_quantity = quantity`. In-store POS checkouts compute `available = on_hand - reserved`, blocking overselling of reserved stock.
3. **Cancel Before Dispatch (`POST /api/v1/orders/:id/cancel`)**: Locks balances `FOR UPDATE`, releases `reserved_quantity` back to available stock, and rejects cancellation once any item has been dispatched.
4. **Dispatch Parcel (`POST /api/v1/delivery/shipments/:id/dispatch`)**: Transitions `PACKED → SHIPPED` once only. Atomically deducts `on_hand -= qty`, releases `reserved -= min(qty, reserved_quantity)`, increments `shipped_quantity += qty`, and appends an immutable `SALE_DEDUCTION` movement to `stock_movements`. Re-dispatch attempts are rejected (`400`), preventing double deduction.

---

## 3. Public Customer Tracking (`/track/[token]`) Security Architecture

- **Revocable SHA-256 Tokens**: Raw 32-byte random `base64url` tokens are never persisted; only SHA-256 hashes are stored in `tracking_tokens`. Tokens can be rotated or revoked (`DELETE /api/v1/delivery/orders/:orderId/tracking-token`), immediately returning `404` on both data and media endpoints.
- **Strict Zero-PII Contract**: `public_lookup_tracking_by_token_hash(text)` returns store branding/contact, order number, parcel status, courier/tracking code, estimated delivery window, item names/variants/quantities/image IDs, and persisted chronological `shipment_events`. Customer names, phone numbers, email addresses, delivery addresses, buying costs, margins, staff names, and tenant IDs are never selected.
- **Narrow Public Media Endpoint (`GET /api/v1/track/:token/media/:imageId`)**: Calls `public_verify_tracking_image(token_hash, image_id)`, returning image bytes **only** when `image_id` belongs to a product included in the non-revoked tracked order. Private catalogue photos from other products in the same tenant or other tenants return `404`.
- **Rate Limiting & Headers**: `@Throttle({ default: { limit: 60, ttl: 60000 } })`, `Cache-Control: no-store` on JSON tracking responses, `X-Content-Type-Options: nosniff` on streamed images.

---

## 4. Verification & Runtime Telemetry Summary

- **Database & RLS Integration (`npm run test:integration:local`)**: **7/7 suites passed (32/32 tests)** including Phase 3.1 → 3.5C upgrade migration, returned-item COGS regression test, CRM duplicate/RLS/RBAC, stock reservation against POS overselling, barcode packing + partial dispatch + zero-PII tracking + scoped media security, and PO/GRN/supplier ledger/expense receipt/credit/loyalty/COD CSV reconciliation/notifications.
- **Backend Unit & Foundation**: **5/5 suites passed (21/21 tests)**; `typecheck`, `lint`, `build`, `npm audit --omit=dev` (0 vulnerabilities).
- **Frontend**: **5/5 Vitest suites passed (26/26 tests)**; `typecheck`, `lint`, offline local-font `next build` (**51 routes**, `/track/[token]` `7.96 kB` route / `129 kB` First Load JS), `public/sw.js` verified, `npm audit --omit=dev` (0 vulnerabilities).
- **Full-Stack Playwright E2E (`run-fullstack-e2e.ts`)**: **17/17 passed** in `1.1m` across 7 viewports (360px–1920px), zero overflow, desktop (`1440px`) and mobile (`390px`) `/track/[token]` screenshots visually verified.
- **Actual OS Runtime Telemetry (`connection_limit=5` preserved)**:
  - `velnora-api`: RSS `165.2 MB` / Peak `165.5 MB` / CPU `6.0s`
  - PostgreSQL: `273.0 MB` / Peak `274.8 MB` / CPU `1.89s` / `5` active `velnora_app` connections.
