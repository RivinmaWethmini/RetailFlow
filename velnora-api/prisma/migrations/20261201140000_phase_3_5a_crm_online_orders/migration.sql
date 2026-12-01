-- Velnora Phase 3.5A Additive Migration (PostgreSQL 16+ Compatible):
-- Customer CRM, Multiple Delivery Addresses, Multi-Channel Online Orders & Stock Reservation.
-- Preserves all Phase 3.1-3.4 records, composite tenant FKs, immutability, and FORCE RLS policies.

ALTER TYPE "SalesChannel" ADD VALUE IF NOT EXISTS 'FACEBOOK';
ALTER TYPE "SalesChannel" ADD VALUE IF NOT EXISTS 'WEBSITE';
ALTER TYPE "SalesChannel" ADD VALUE IF NOT EXISTS 'PHONE';

ALTER TYPE "SalesOrderStatus" ADD VALUE IF NOT EXISTS 'PENDING';
ALTER TYPE "SalesOrderStatus" ADD VALUE IF NOT EXISTS 'CONFIRMED';

ALTER TYPE "PaymentStatus" ADD VALUE IF NOT EXISTS 'UNPAID';

ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'CASH_ON_DELIVERY';
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'STORE_CREDIT';

CREATE TYPE "FulfillmentStatus" AS ENUM (
  'UNFULFILLED',
  'CONFIRMED',
  'PACKED',
  'PARTIALLY_SHIPPED',
  'SHIPPED',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'FAILED_DELIVERY',
  'RETURNED',
  'CANCELLED'
);

CREATE TABLE "customers" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "full_name" VARCHAR(160) NOT NULL,
  "phone" VARCHAR(40),
  "normalized_phone" VARCHAR(32),
  "email" VARCHAR(255),
  "notes" VARCHAR(1000),
  "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "credit_balance" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "loyalty_points" INTEGER NOT NULL DEFAULT 0,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "customers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "customers_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "customers_credit_loyalty_check" CHECK ("credit_balance" >= 0 AND "loyalty_points" >= 0),
  CONSTRAINT "customers_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "customers_tenant_id_normalized_phone_idx" ON "customers"("tenant_id", "normalized_phone");
CREATE INDEX "customers_tenant_id_email_idx" ON "customers"("tenant_id", "email");
CREATE INDEX "customers_tenant_id_is_active_created_at_idx" ON "customers"("tenant_id", "is_active", "created_at" DESC);

CREATE TABLE "customer_addresses" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "customer_id" UUID NOT NULL,
  "label" VARCHAR(60) NOT NULL DEFAULT 'Home',
  "recipient_name" VARCHAR(160),
  "phone" VARCHAR(40),
  "line1" VARCHAR(240) NOT NULL,
  "line2" VARCHAR(240),
  "city" VARCHAR(100) NOT NULL,
  "district" VARCHAR(100),
  "postal_code" VARCHAR(24),
  "country" VARCHAR(80) NOT NULL DEFAULT 'Sri Lanka',
  "is_default" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "customer_addresses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "customer_addresses_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "customer_addresses_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "customer_addresses_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "customer_addresses_tenant_id_customer_id_idx" ON "customer_addresses"("tenant_id", "customer_id");

ALTER TABLE "sales_orders"
  ADD COLUMN "customer_id" UUID,
  ADD COLUMN "shipping_address_id" UUID,
  ADD COLUMN "shipping_address_snapshot" JSONB,
  ADD COLUMN "delivery_charge" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN "expected_delivery_date" TIMESTAMPTZ(6),
  ADD COLUMN "fulfillment_status" "FulfillmentStatus" NOT NULL DEFAULT 'UNFULFILLED',
  ADD COLUMN "cod_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN "cod_collected" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "confirmed_at" TIMESTAMPTZ(6),
  ADD COLUMN "cancelled_at" TIMESTAMPTZ(6),
  ADD COLUMN "cancel_reason" VARCHAR(400);

ALTER TABLE "sales_orders"
  ADD CONSTRAINT "sales_orders_delivery_cod_check" CHECK ("delivery_charge" >= 0 AND "cod_amount" >= 0),
  ADD CONSTRAINT "sales_orders_tenant_id_customer_id_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "sales_orders_tenant_id_shipping_address_id_fkey" FOREIGN KEY ("tenant_id", "shipping_address_id") REFERENCES "customer_addresses"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "sales_orders_tenant_id_customer_id_idx" ON "sales_orders"("tenant_id", "customer_id");
CREATE INDEX "sales_orders_tenant_id_fulfillment_status_idx" ON "sales_orders"("tenant_id", "fulfillment_status");

-- Backfill existing Phase 3.4 completed POS orders to DELIVERED fulfillment status
UPDATE "sales_orders"
SET "fulfillment_status" = CASE
  WHEN "status" = 'RETURNED' THEN 'RETURNED'::"FulfillmentStatus"
  WHEN "status" = 'CANCELLED' THEN 'CANCELLED'::"FulfillmentStatus"
  ELSE 'DELIVERED'::"FulfillmentStatus"
END
WHERE "channel" = 'POS';

ALTER TABLE "sales_order_items"
  ADD COLUMN "reserved_quantity" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "shipped_quantity" INTEGER NOT NULL DEFAULT 0;

UPDATE "sales_order_items" i
SET "shipped_quantity" = i."quantity"
FROM "sales_orders" o
WHERE o."tenant_id" = i."tenant_id"
  AND o."id" = i."order_id"
  AND o."channel" = 'POS';

ALTER TABLE "sales_order_items"
  ADD CONSTRAINT "sales_order_items_reservation_check"
  CHECK ("reserved_quantity" >= 0 AND "reserved_quantity" <= "quantity" AND "shipped_quantity" >= 0 AND "shipped_quantity" <= "quantity");

-- Enable & FORCE PostgreSQL Row-Level Security on Phase 3.5A tenant tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'customers',
    'customer_addresses'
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

-- Grants for restricted runtime role velnora_app
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'velnora_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "customers", "customer_addresses" TO velnora_app;
  END IF;
END
$$;
