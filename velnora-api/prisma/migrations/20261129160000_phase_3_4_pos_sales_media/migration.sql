-- Velnora Phase 3.4 Additive Migration:
-- Product Images, Cash Registers, Cashier Shifts, Cash Movements, Sales Orders,
-- Immutable Order Items, Payments, Public Receipt Tokens, Returns/Refunds,
-- Checkout Idempotency Records, and Suspended Carts.
-- Preserves all Phase 3.1, 3.2 and 3.3 data, composite FKs, and FORCE RLS policies.

CREATE TYPE "SalesChannel" AS ENUM ('POS', 'ONLINE', 'WHATSAPP', 'INSTAGRAM');
CREATE TYPE "SalesOrderStatus" AS ENUM ('COMPLETED', 'PARTIALLY_RETURNED', 'RETURNED', 'CANCELLED');
CREATE TYPE "PaymentStatus" AS ENUM ('PAID', 'PARTIALLY_PAID', 'REFUNDED', 'PARTIALLY_REFUNDED');
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'CARD_TERMINAL', 'BANK_TRANSFER');
CREATE TYPE "ReturnItemCondition" AS ENUM ('RESELLABLE', 'DAMAGED');
CREATE TYPE "ShiftStatus" AS ENUM ('OPEN', 'CLOSED');
CREATE TYPE "CashMovementType" AS ENUM ('CASH_IN', 'CASH_OUT', 'CASH_SALE', 'CASH_REFUND');

ALTER TABLE "tenants"
  ADD COLUMN "max_cashier_discount_pct" DECIMAL(5, 2) NOT NULL DEFAULT 10,
  ADD COLUMN "min_margin_pct" DECIMAL(5, 2) NOT NULL DEFAULT 5,
  ADD COLUMN "invoice_prefix" VARCHAR(20) NOT NULL DEFAULT 'INV',
  ADD COLUMN "next_invoice_seq" INTEGER NOT NULL DEFAULT 1001,
  ADD COLUMN "max_images_per_product" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN "business_phone" VARCHAR(40),
  ADD COLUMN "business_address" VARCHAR(400),
  ADD COLUMN "receipt_footer" VARCHAR(300);

ALTER TABLE "product_variants"
  ADD COLUMN "promotional_price" DECIMAL(12, 2),
  ADD COLUMN "wholesale_price" DECIMAL(12, 2);

CREATE TABLE "product_images" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID,
  "storage_key" VARCHAR(255) NOT NULL,
  "mime_type" VARCHAR(40) NOT NULL,
  "size_bytes" INTEGER NOT NULL,
  "width" INTEGER NOT NULL,
  "height" INTEGER NOT NULL,
  "alt_text" VARCHAR(200),
  "is_primary" BOOLEAN NOT NULL DEFAULT false,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_images_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_images_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "product_images_dims_check" CHECK ("size_bytes" > 0 AND "width" > 0 AND "height" > 0),
  CONSTRAINT "product_images_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "product_images_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "products"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "product_images_tenant_id_variant_id_fkey" FOREIGN KEY ("tenant_id", "variant_id") REFERENCES "product_variants"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "product_images_tenant_id_product_id_sort_order_idx" ON "product_images"("tenant_id", "product_id", "sort_order");
CREATE INDEX "product_images_tenant_id_variant_id_idx" ON "product_images"("tenant_id", "variant_id");

CREATE TABLE "cash_registers" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "location_id" UUID NOT NULL,
  "code" VARCHAR(40) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "cash_registers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "cash_registers_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "cash_registers_tenant_id_code_key" UNIQUE ("tenant_id", "code"),
  CONSTRAINT "cash_registers_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "cash_registers_tenant_id_location_id_fkey" FOREIGN KEY ("tenant_id", "location_id") REFERENCES "inventory_locations"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "cash_registers_tenant_id_location_id_idx" ON "cash_registers"("tenant_id", "location_id");

CREATE TABLE "cashier_shifts" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "register_id" UUID NOT NULL,
  "location_id" UUID NOT NULL,
  "cashier_user_id" UUID NOT NULL,
  "status" "ShiftStatus" NOT NULL DEFAULT 'OPEN',
  "opening_cash" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "expected_cash" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "actual_cash" DECIMAL(12, 2),
  "variance" DECIMAL(12, 2),
  "notes" VARCHAR(500),
  "opened_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "closed_at" TIMESTAMPTZ(6),
  "reviewed_by_user_id" UUID,
  CONSTRAINT "cashier_shifts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "cashier_shifts_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "cashier_shifts_opening_check" CHECK ("opening_cash" >= 0),
  CONSTRAINT "cashier_shifts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "cashier_shifts_tenant_id_register_id_fkey" FOREIGN KEY ("tenant_id", "register_id") REFERENCES "cash_registers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "cashier_shifts_tenant_id_location_id_fkey" FOREIGN KEY ("tenant_id", "location_id") REFERENCES "inventory_locations"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "cashier_shifts_cashier_user_id_fkey" FOREIGN KEY ("cashier_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "cashier_shifts_reviewed_by_user_id_fkey" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "cashier_shifts_tenant_id_status_idx" ON "cashier_shifts"("tenant_id", "status");
CREATE UNIQUE INDEX "cashier_shifts_one_open_per_register_idx"
  ON "cashier_shifts"("tenant_id", "register_id") WHERE "status" = 'OPEN';

CREATE TABLE "cash_movements" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "shift_id" UUID NOT NULL,
  "movement_type" "CashMovementType" NOT NULL,
  "amount" DECIMAL(12, 2) NOT NULL,
  "reason" VARCHAR(300) NOT NULL,
  "actor_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "cash_movements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "cash_movements_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "cash_movements_amount_check" CHECK ("amount" > 0),
  CONSTRAINT "cash_movements_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "cash_movements_tenant_id_shift_id_fkey" FOREIGN KEY ("tenant_id", "shift_id") REFERENCES "cashier_shifts"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "cash_movements_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "cash_movements_tenant_id_shift_id_created_at_idx" ON "cash_movements"("tenant_id", "shift_id", "created_at");

CREATE TABLE "sales_orders" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "order_number" VARCHAR(40) NOT NULL,
  "invoice_number" VARCHAR(40) NOT NULL,
  "location_id" UUID NOT NULL,
  "register_id" UUID,
  "shift_id" UUID,
  "cashier_user_id" UUID,
  "customer_name" VARCHAR(160),
  "customer_phone" VARCHAR(40),
  "channel" "SalesChannel" NOT NULL DEFAULT 'POS',
  "status" "SalesOrderStatus" NOT NULL DEFAULT 'COMPLETED',
  "payment_status" "PaymentStatus" NOT NULL DEFAULT 'PAID',
  "currency" VARCHAR(10) NOT NULL DEFAULT 'LKR',
  "subtotal" DECIMAL(12, 2) NOT NULL,
  "discount_total" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "tax_rate" DECIMAL(5, 2) NOT NULL DEFAULT 0,
  "tax_total" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "grand_total" DECIMAL(12, 2) NOT NULL,
  "amount_paid" DECIMAL(12, 2) NOT NULL,
  "change_given" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "refunded_total" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "cost_total" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "discount_reason" VARCHAR(300),
  "approved_by_user_id" UUID,
  "notes" VARCHAR(500),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sales_orders_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_orders_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "sales_orders_tenant_id_order_number_key" UNIQUE ("tenant_id", "order_number"),
  CONSTRAINT "sales_orders_tenant_id_invoice_number_key" UNIQUE ("tenant_id", "invoice_number"),
  CONSTRAINT "sales_orders_totals_check" CHECK (
    "subtotal" >= 0 AND "discount_total" >= 0 AND "tax_total" >= 0 AND "grand_total" >= 0 AND "amount_paid" >= 0 AND "change_given" >= 0 AND "refunded_total" >= 0
  ),
  CONSTRAINT "sales_orders_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "sales_orders_tenant_id_location_id_fkey" FOREIGN KEY ("tenant_id", "location_id") REFERENCES "inventory_locations"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "sales_orders_tenant_id_register_id_fkey" FOREIGN KEY ("tenant_id", "register_id") REFERENCES "cash_registers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "sales_orders_tenant_id_shift_id_fkey" FOREIGN KEY ("tenant_id", "shift_id") REFERENCES "cashier_shifts"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "sales_orders_cashier_user_id_fkey" FOREIGN KEY ("cashier_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "sales_orders_approved_by_user_id_fkey" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "sales_orders_tenant_id_created_at_idx" ON "sales_orders"("tenant_id", "created_at" DESC);
CREATE INDEX "sales_orders_tenant_id_status_idx" ON "sales_orders"("tenant_id", "status");

CREATE TABLE "sales_order_items" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "variant_id" UUID NOT NULL,
  "product_name" VARCHAR(180) NOT NULL,
  "variant_name" VARCHAR(160) NOT NULL,
  "sku" VARCHAR(80) NOT NULL,
  "quantity" INTEGER NOT NULL,
  "returned_quantity" INTEGER NOT NULL DEFAULT 0,
  "unit_price" DECIMAL(12, 2) NOT NULL,
  "unit_cost" DECIMAL(12, 2) NOT NULL,
  "line_discount" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "tax_rate" DECIMAL(5, 2) NOT NULL DEFAULT 0,
  "tax_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "line_total" DECIMAL(12, 2) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sales_order_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_order_items_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "sales_order_items_qty_check" CHECK ("quantity" > 0 AND "returned_quantity" >= 0 AND "returned_quantity" <= "quantity"),
  CONSTRAINT "sales_order_items_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "sales_order_items_tenant_id_order_id_fkey" FOREIGN KEY ("tenant_id", "order_id") REFERENCES "sales_orders"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "sales_order_items_tenant_id_variant_id_fkey" FOREIGN KEY ("tenant_id", "variant_id") REFERENCES "product_variants"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "sales_order_items_tenant_id_order_id_idx" ON "sales_order_items"("tenant_id", "order_id");

CREATE TABLE "payments" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "shift_id" UUID,
  "method" "PaymentMethod" NOT NULL,
  "amount" DECIMAL(12, 2) NOT NULL,
  "tendered_amount" DECIMAL(12, 2) NOT NULL,
  "change_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "external_reference" VARCHAR(120),
  "recorded_by_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payments_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "payments_amount_check" CHECK ("amount" > 0 AND "tendered_amount" >= "amount" AND "change_amount" >= 0),
  CONSTRAINT "payments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "payments_tenant_id_order_id_fkey" FOREIGN KEY ("tenant_id", "order_id") REFERENCES "sales_orders"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "payments_tenant_id_shift_id_fkey" FOREIGN KEY ("tenant_id", "shift_id") REFERENCES "cashier_shifts"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "payments_recorded_by_user_id_fkey" FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "payments_tenant_id_order_id_idx" ON "payments"("tenant_id", "order_id");
CREATE INDEX "payments_tenant_id_created_at_idx" ON "payments"("tenant_id", "created_at" DESC);

CREATE TABLE "receipt_tokens" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "token_hash" VARCHAR(128) NOT NULL,
  "expires_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "receipt_tokens_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "receipt_tokens_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "receipt_tokens_token_hash_key" UNIQUE ("token_hash"),
  CONSTRAINT "receipt_tokens_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "receipt_tokens_tenant_id_order_id_fkey" FOREIGN KEY ("tenant_id", "order_id") REFERENCES "sales_orders"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "receipt_tokens_tenant_id_order_id_idx" ON "receipt_tokens"("tenant_id", "order_id");

CREATE TABLE "sales_returns" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "return_number" VARCHAR(40) NOT NULL,
  "reason" VARCHAR(400) NOT NULL,
  "refund_total" DECIMAL(12, 2) NOT NULL,
  "processed_by_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sales_returns_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_returns_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "sales_returns_tenant_id_return_number_key" UNIQUE ("tenant_id", "return_number"),
  CONSTRAINT "sales_returns_refund_check" CHECK ("refund_total" >= 0),
  CONSTRAINT "sales_returns_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "sales_returns_tenant_id_order_id_fkey" FOREIGN KEY ("tenant_id", "order_id") REFERENCES "sales_orders"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "sales_returns_processed_by_user_id_fkey" FOREIGN KEY ("processed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "sales_returns_tenant_id_order_id_idx" ON "sales_returns"("tenant_id", "order_id");

CREATE TABLE "sales_return_items" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "return_id" UUID NOT NULL,
  "order_item_id" UUID NOT NULL,
  "quantity" INTEGER NOT NULL,
  "condition" "ReturnItemCondition" NOT NULL DEFAULT 'RESELLABLE',
  "restocked" BOOLEAN NOT NULL DEFAULT true,
  "refund_amount" DECIMAL(12, 2) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sales_return_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sales_return_items_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "sales_return_items_qty_check" CHECK ("quantity" > 0 AND "refund_amount" >= 0),
  CONSTRAINT "sales_return_items_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "sales_return_items_tenant_id_return_id_fkey" FOREIGN KEY ("tenant_id", "return_id") REFERENCES "sales_returns"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "sales_return_items_tenant_id_order_item_id_fkey" FOREIGN KEY ("tenant_id", "order_item_id") REFERENCES "sales_order_items"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "sales_return_items_tenant_id_return_id_idx" ON "sales_return_items"("tenant_id", "return_id");

CREATE TABLE "refunds" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "return_id" UUID NOT NULL,
  "method" "PaymentMethod" NOT NULL,
  "amount" DECIMAL(12, 2) NOT NULL,
  "external_reference" VARCHAR(120),
  "processed_by_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "refunds_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "refunds_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "refunds_amount_check" CHECK ("amount" > 0),
  CONSTRAINT "refunds_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "refunds_tenant_id_order_id_fkey" FOREIGN KEY ("tenant_id", "order_id") REFERENCES "sales_orders"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "refunds_tenant_id_return_id_fkey" FOREIGN KEY ("tenant_id", "return_id") REFERENCES "sales_returns"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "refunds_processed_by_user_id_fkey" FOREIGN KEY ("processed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "refunds_tenant_id_order_id_idx" ON "refunds"("tenant_id", "order_id");

CREATE TABLE "checkout_idempotency_records" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "idempotency_key" VARCHAR(120) NOT NULL,
  "request_hash" VARCHAR(128) NOT NULL,
  "order_id" UUID NOT NULL,
  "response_json" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "checkout_idempotency_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "checkout_idempotency_records_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "checkout_idempotency_records_tenant_id_key_key" UNIQUE ("tenant_id", "idempotency_key"),
  CONSTRAINT "checkout_idempotency_records_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "checkout_idempotency_records_tenant_id_created_at_idx" ON "checkout_idempotency_records"("tenant_id", "created_at");

CREATE TABLE "suspended_carts" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "location_id" UUID NOT NULL,
  "cashier_user_id" UUID NOT NULL,
  "label" VARCHAR(120) NOT NULL,
  "customer_name" VARCHAR(160),
  "items_json" JSONB NOT NULL,
  "discount_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "notes" VARCHAR(400),
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "suspended_carts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "suspended_carts_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "suspended_carts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "suspended_carts_tenant_id_location_id_fkey" FOREIGN KEY ("tenant_id", "location_id") REFERENCES "inventory_locations"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "suspended_carts_cashier_user_id_fkey" FOREIGN KEY ("cashier_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "suspended_carts_tenant_id_expires_at_idx" ON "suspended_carts"("tenant_id", "expires_at");

-- Backfill a default 'Main Counter' register (REG-01) for every existing tenant with a default location
INSERT INTO "cash_registers" ("id", "tenant_id", "location_id", "code", "name", "is_active")
SELECT
  (
    substr(md5(l."tenant_id"::text || ':reg-01'), 1, 8) || '-' ||
    substr(md5(l."tenant_id"::text || ':reg-01'), 9, 4) || '-4' ||
    substr(md5(l."tenant_id"::text || ':reg-01'), 14, 3) || '-8' ||
    substr(md5(l."tenant_id"::text || ':reg-01'), 18, 3) || '-' ||
    substr(md5(l."tenant_id"::text || ':reg-01'), 21, 12)
  )::uuid,
  l."tenant_id",
  l."id",
  'REG-01',
  'Main Counter',
  true
FROM "inventory_locations" l
WHERE l."is_default" = true
  AND NOT EXISTS (
    SELECT 1 FROM "cash_registers" r WHERE r."tenant_id" = l."tenant_id" AND r."code" = 'REG-01'
  );

-- Enable & FORCE PostgreSQL Row-Level Security on ALL 13 Phase 3.4 tenant tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'product_images',
    'cash_registers',
    'cashier_shifts',
    'cash_movements',
    'sales_orders',
    'sales_order_items',
    'payments',
    'receipt_tokens',
    'sales_returns',
    'sales_return_items',
    'refunds',
    'checkout_idempotency_records',
    'suspended_carts'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_policy ON %I USING (tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid) WITH CHECK (tenant_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid);',
      tbl
    );
  END LOOP;
END
$$;

-- Narrow SECURITY DEFINER function for public QR digital receipt lookup.
-- Strictly returns PII-free receipt summary (NO customer PII, NO unit costs, NO profit, NO internal tenant IDs).
CREATE OR REPLACE FUNCTION public_lookup_receipt_by_token_hash(p_token_hash text)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_result JSONB;
BEGIN
  SELECT jsonb_build_object(
    'businessName', t.name,
    'businessPhone', t.business_phone,
    'businessAddress', t.business_address,
    'receiptFooter', t.receipt_footer,
    'invoiceNumber', o.invoice_number,
    'orderNumber', o.order_number,
    'currency', o.currency,
    'status', o.status,
    'paymentStatus', o.payment_status,
    'subtotal', o.subtotal,
    'discountTotal', o.discount_total,
    'taxRate', o.tax_rate,
    'taxTotal', o.tax_total,
    'grandTotal', o.grand_total,
    'amountPaid', o.amount_paid,
    'changeGiven', o.change_given,
    'refundedTotal', o.refunded_total,
    'issuedAt', o.created_at,
    'items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'productName', i.product_name,
        'variantName', i.variant_name,
        'sku', i.sku,
        'quantity', i.quantity,
        'unitPrice', i.unit_price,
        'lineDiscount', i.line_discount,
        'lineTotal', i.line_total
      ) ORDER BY i.created_at)
      FROM sales_order_items i
      WHERE i.tenant_id = o.tenant_id AND i.order_id = o.id
    ), '[]'::jsonb),
    'payments', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'method', p.method,
        'amount', p.amount
      ) ORDER BY p.created_at)
      FROM payments p
      WHERE p.tenant_id = o.tenant_id AND p.order_id = o.id
    ), '[]'::jsonb)
  )
  INTO v_result
  FROM receipt_tokens rt
  JOIN sales_orders o ON o.tenant_id = rt.tenant_id AND o.id = rt.order_id
  JOIN tenants t ON t.id = o.tenant_id
  WHERE rt.token_hash = p_token_hash
    AND (rt.expires_at IS NULL OR rt.expires_at > NOW())
  LIMIT 1;

  RETURN v_result;
END;
$$;

-- Grants & financial ledger immutability for restricted runtime role velnora_app
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'velnora_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      "product_images",
      "cash_registers",
      "cashier_shifts",
      "receipt_tokens",
      "checkout_idempotency_records",
      "suspended_carts"
    TO velnora_app;
    -- Completed sales orders cannot be hard-deleted (status/refunded_total updated on returns only)
    GRANT SELECT, INSERT, UPDATE ON "sales_orders", "sales_order_items" TO velnora_app;
    REVOKE DELETE, TRUNCATE ON "sales_orders", "sales_order_items" FROM velnora_app;
    -- Append-only financial & cash ledgers
    GRANT SELECT, INSERT ON "cash_movements", "payments", "sales_returns", "sales_return_items", "refunds" TO velnora_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON "cash_movements", "payments", "sales_returns", "sales_return_items", "refunds" FROM velnora_app;
    REVOKE ALL ON FUNCTION public_lookup_receipt_by_token_hash(text) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public_lookup_receipt_by_token_hash(text) TO velnora_app;
  END IF;
END
$$;
