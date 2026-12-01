-- Velnora Phase 3.5C Additive Migration (PostgreSQL 16+ Compatible):
-- Purchase Orders, Partial GRNs, Supplier-Specific Variant Costs, Supplier Invoices & Payments,
-- Business Expenses + Private Receipts, Customer Credit & Loyalty Ledgers, COD Settlements,
-- and Persistent Business Notification Centre.

CREATE TYPE "PurchaseOrderStatus" AS ENUM ('DRAFT', 'APPROVED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED');
CREATE TYPE "SupplierInvoiceStatus" AS ENUM ('UNPAID', 'PARTIALLY_PAID', 'PAID');
CREATE TYPE "CreditEntryType" AS ENUM ('CREDIT_ISSUED', 'CREDIT_USED', 'ADJUSTMENT');
CREATE TYPE "LoyaltyEntryType" AS ENUM ('EARNED', 'REDEEMED', 'ADJUSTMENT');
CREATE TYPE "NotificationSeverity" AS ENUM ('INFO', 'WARNING', 'URGENT');

CREATE TABLE "supplier_variant_costs" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "supplier_id" UUID NOT NULL,
  "variant_id" UUID NOT NULL,
  "supplier_sku" VARCHAR(80),
  "unit_cost" DECIMAL(12, 2) NOT NULL,
  "lead_time_days" INTEGER,
  "is_preferred" BOOLEAN NOT NULL DEFAULT false,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "supplier_variant_costs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "supplier_variant_costs_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "supplier_variant_costs_tenant_sup_var_key" UNIQUE ("tenant_id", "supplier_id", "variant_id"),
  CONSTRAINT "supplier_variant_costs_cost_check" CHECK ("unit_cost" >= 0),
  CONSTRAINT "supplier_variant_costs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "supplier_variant_costs_tenant_supplier_fkey" FOREIGN KEY ("tenant_id", "supplier_id") REFERENCES "suppliers"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "supplier_variant_costs_tenant_variant_fkey" FOREIGN KEY ("tenant_id", "variant_id") REFERENCES "product_variants"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "supplier_variant_costs_tenant_variant_idx" ON "supplier_variant_costs"("tenant_id", "variant_id");

CREATE TABLE "purchase_orders" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "supplier_id" UUID NOT NULL,
  "location_id" UUID NOT NULL,
  "po_number" VARCHAR(40) NOT NULL,
  "status" "PurchaseOrderStatus" NOT NULL DEFAULT 'DRAFT',
  "currency" VARCHAR(10) NOT NULL DEFAULT 'LKR',
  "subtotal" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "tax_total" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "grand_total" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "expected_date" TIMESTAMPTZ(6),
  "notes" VARCHAR(500),
  "created_by_user_id" UUID,
  "approved_by_user_id" UUID,
  "approved_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "purchase_orders_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "purchase_orders_tenant_po_number_key" UNIQUE ("tenant_id", "po_number"),
  CONSTRAINT "purchase_orders_totals_check" CHECK ("subtotal" >= 0 AND "tax_total" >= 0 AND "grand_total" >= 0),
  CONSTRAINT "purchase_orders_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "purchase_orders_tenant_supplier_fkey" FOREIGN KEY ("tenant_id", "supplier_id") REFERENCES "suppliers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "purchase_orders_tenant_location_fkey" FOREIGN KEY ("tenant_id", "location_id") REFERENCES "inventory_locations"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "purchase_orders_created_by_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "purchase_orders_approved_by_fkey" FOREIGN KEY ("approved_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "purchase_orders_tenant_status_idx" ON "purchase_orders"("tenant_id", "status");
CREATE INDEX "purchase_orders_tenant_supplier_idx" ON "purchase_orders"("tenant_id", "supplier_id");

CREATE TABLE "purchase_order_items" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "purchase_order_id" UUID NOT NULL,
  "variant_id" UUID NOT NULL,
  "product_name" VARCHAR(180) NOT NULL,
  "variant_name" VARCHAR(160) NOT NULL,
  "sku" VARCHAR(80) NOT NULL,
  "ordered_quantity" INTEGER NOT NULL,
  "received_quantity" INTEGER NOT NULL DEFAULT 0,
  "unit_cost" DECIMAL(12, 2) NOT NULL,
  "line_total" DECIMAL(12, 2) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "purchase_order_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "purchase_order_items_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "purchase_order_items_qty_check" CHECK ("ordered_quantity" > 0 AND "received_quantity" >= 0 AND "received_quantity" <= "ordered_quantity" AND "unit_cost" >= 0),
  CONSTRAINT "purchase_order_items_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "purchase_order_items_tenant_po_fkey" FOREIGN KEY ("tenant_id", "purchase_order_id") REFERENCES "purchase_orders"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "purchase_order_items_tenant_variant_fkey" FOREIGN KEY ("tenant_id", "variant_id") REFERENCES "product_variants"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "purchase_order_items_tenant_po_idx" ON "purchase_order_items"("tenant_id", "purchase_order_id");

CREATE TABLE "goods_received_notes" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "purchase_order_id" UUID NOT NULL,
  "location_id" UUID NOT NULL,
  "grn_number" VARCHAR(40) NOT NULL,
  "idempotency_key" VARCHAR(120) NOT NULL,
  "items_json" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "notes" VARCHAR(500),
  "received_by_user_id" UUID,
  "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "goods_received_notes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "goods_received_notes_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "goods_received_notes_tenant_grn_key" UNIQUE ("tenant_id", "grn_number"),
  CONSTRAINT "goods_received_notes_tenant_idem_key" UNIQUE ("tenant_id", "idempotency_key"),
  CONSTRAINT "goods_received_notes_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "goods_received_notes_tenant_po_fkey" FOREIGN KEY ("tenant_id", "purchase_order_id") REFERENCES "purchase_orders"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "goods_received_notes_tenant_loc_fkey" FOREIGN KEY ("tenant_id", "location_id") REFERENCES "inventory_locations"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "goods_received_notes_received_by_fkey" FOREIGN KEY ("received_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "goods_received_notes_tenant_po_idx" ON "goods_received_notes"("tenant_id", "purchase_order_id");

CREATE TABLE "supplier_invoices" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "supplier_id" UUID NOT NULL,
  "purchase_order_id" UUID,
  "invoice_number" VARCHAR(60) NOT NULL,
  "issue_date" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "due_date" TIMESTAMPTZ(6),
  "total_amount" DECIMAL(12, 2) NOT NULL,
  "paid_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "status" "SupplierInvoiceStatus" NOT NULL DEFAULT 'UNPAID',
  "notes" VARCHAR(400),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "supplier_invoices_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "supplier_invoices_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "supplier_invoices_tenant_inv_key" UNIQUE ("tenant_id", "invoice_number"),
  CONSTRAINT "supplier_invoices_amount_check" CHECK ("total_amount" > 0 AND "paid_amount" >= 0 AND "paid_amount" <= "total_amount"),
  CONSTRAINT "supplier_invoices_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "supplier_invoices_tenant_sup_fkey" FOREIGN KEY ("tenant_id", "supplier_id") REFERENCES "suppliers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "supplier_invoices_tenant_po_fkey" FOREIGN KEY ("tenant_id", "purchase_order_id") REFERENCES "purchase_orders"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "supplier_invoices_tenant_sup_status_idx" ON "supplier_invoices"("tenant_id", "supplier_id", "status");

CREATE TABLE "supplier_payments" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "supplier_id" UUID NOT NULL,
  "supplier_invoice_id" UUID,
  "method" "PaymentMethod" NOT NULL,
  "amount" DECIMAL(12, 2) NOT NULL,
  "reference" VARCHAR(120),
  "idempotency_key" VARCHAR(120) NOT NULL,
  "notes" VARCHAR(400),
  "paid_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "recorded_by_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "supplier_payments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "supplier_payments_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "supplier_payments_tenant_idem_key" UNIQUE ("tenant_id", "idempotency_key"),
  CONSTRAINT "supplier_payments_amount_check" CHECK ("amount" > 0),
  CONSTRAINT "supplier_payments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "supplier_payments_tenant_sup_fkey" FOREIGN KEY ("tenant_id", "supplier_id") REFERENCES "suppliers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "supplier_payments_tenant_inv_fkey" FOREIGN KEY ("tenant_id", "supplier_invoice_id") REFERENCES "supplier_invoices"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "supplier_payments_recorded_by_fkey" FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "supplier_payments_tenant_sup_paid_idx" ON "supplier_payments"("tenant_id", "supplier_id", "paid_at" DESC);

CREATE TABLE "expenses" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "category" VARCHAR(80) NOT NULL,
  "description" VARCHAR(300) NOT NULL,
  "amount" DECIMAL(12, 2) NOT NULL,
  "currency" VARCHAR(10) NOT NULL DEFAULT 'LKR',
  "expense_date" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "payment_method" "PaymentMethod" NOT NULL DEFAULT 'BANK_TRANSFER',
  "vendor_name" VARCHAR(160),
  "reference" VARCHAR(120),
  "receipt_storage_key" VARCHAR(255),
  "receipt_mime_type" VARCHAR(40),
  "receipt_size_bytes" INTEGER,
  "actor_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "expenses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "expenses_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "expenses_amount_check" CHECK ("amount" > 0),
  CONSTRAINT "expenses_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "expenses_actor_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "expenses_tenant_date_idx" ON "expenses"("tenant_id", "expense_date" DESC);
CREATE INDEX "expenses_tenant_category_idx" ON "expenses"("tenant_id", "category");

CREATE TABLE "customer_credit_entries" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "customer_id" UUID NOT NULL,
  "entry_type" "CreditEntryType" NOT NULL,
  "amount_delta" DECIMAL(12, 2) NOT NULL,
  "balance_after" DECIMAL(12, 2) NOT NULL,
  "reason" VARCHAR(300) NOT NULL,
  "reference_id" VARCHAR(120),
  "actor_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "customer_credit_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "customer_credit_entries_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "customer_credit_entries_bal_check" CHECK ("balance_after" >= 0),
  CONSTRAINT "customer_credit_entries_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "customer_credit_entries_tenant_cust_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "customer_credit_entries_actor_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "customer_credit_entries_tenant_cust_idx" ON "customer_credit_entries"("tenant_id", "customer_id", "created_at" DESC);

CREATE TABLE "loyalty_ledger_entries" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "customer_id" UUID NOT NULL,
  "entry_type" "LoyaltyEntryType" NOT NULL,
  "points_delta" INTEGER NOT NULL,
  "balance_after" INTEGER NOT NULL,
  "reason" VARCHAR(300) NOT NULL,
  "reference_id" VARCHAR(120),
  "actor_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "loyalty_ledger_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "loyalty_ledger_entries_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "loyalty_ledger_entries_bal_check" CHECK ("balance_after" >= 0),
  CONSTRAINT "loyalty_ledger_entries_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "loyalty_ledger_entries_tenant_cust_fkey" FOREIGN KEY ("tenant_id", "customer_id") REFERENCES "customers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "loyalty_ledger_entries_actor_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "loyalty_ledger_entries_tenant_cust_idx" ON "loyalty_ledger_entries"("tenant_id", "customer_id", "created_at" DESC);

CREATE TABLE "cod_settlements" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "courier_id" UUID,
  "settlement_number" VARCHAR(40) NOT NULL,
  "idempotency_key" VARCHAR(120) NOT NULL,
  "expected_total" DECIMAL(12, 2) NOT NULL,
  "settled_total" DECIMAL(12, 2) NOT NULL,
  "discrepancy_total" DECIMAL(12, 2) NOT NULL,
  "reference" VARCHAR(120),
  "notes" VARCHAR(400),
  "settled_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "recorded_by_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "cod_settlements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "cod_settlements_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "cod_settlements_tenant_num_key" UNIQUE ("tenant_id", "settlement_number"),
  CONSTRAINT "cod_settlements_tenant_idem_key" UNIQUE ("tenant_id", "idempotency_key"),
  CONSTRAINT "cod_settlements_totals_check" CHECK ("expected_total" >= 0 AND "settled_total" >= 0),
  CONSTRAINT "cod_settlements_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "cod_settlements_tenant_courier_fkey" FOREIGN KEY ("tenant_id", "courier_id") REFERENCES "couriers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "cod_settlements_recorded_by_fkey" FOREIGN KEY ("recorded_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "cod_settlements_tenant_settled_idx" ON "cod_settlements"("tenant_id", "settled_at" DESC);

CREATE TABLE "cod_settlement_items" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "settlement_id" UUID NOT NULL,
  "shipment_id" UUID NOT NULL,
  "expected_amount" DECIMAL(12, 2) NOT NULL,
  "settled_amount" DECIMAL(12, 2) NOT NULL,
  "discrepancy_amount" DECIMAL(12, 2) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "cod_settlement_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "cod_settlement_items_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "cod_settlement_items_tenant_set_ship_key" UNIQUE ("tenant_id", "settlement_id", "shipment_id"),
  CONSTRAINT "cod_settlement_items_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "cod_settlement_items_tenant_set_fkey" FOREIGN KEY ("tenant_id", "settlement_id") REFERENCES "cod_settlements"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "cod_settlement_items_tenant_ship_fkey" FOREIGN KEY ("tenant_id", "shipment_id") REFERENCES "shipments"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "cod_settlement_items_tenant_ship_idx" ON "cod_settlement_items"("tenant_id", "shipment_id");

CREATE TABLE "business_notifications" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "type" VARCHAR(60) NOT NULL,
  "severity" "NotificationSeverity" NOT NULL DEFAULT 'INFO',
  "title" VARCHAR(160) NOT NULL,
  "message" VARCHAR(500) NOT NULL,
  "resource_type" VARCHAR(60),
  "resource_id" VARCHAR(120),
  "dedupe_key" VARCHAR(160),
  "is_read" BOOLEAN NOT NULL DEFAULT false,
  "read_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "business_notifications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "business_notifications_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "business_notifications_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "business_notifications_tenant_read_idx" ON "business_notifications"("tenant_id", "is_read", "created_at" DESC);
CREATE INDEX "business_notifications_tenant_dedupe_idx" ON "business_notifications"("tenant_id", "dedupe_key");

-- Enable & FORCE PostgreSQL Row-Level Security on ALL 12 Phase 3.5C tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'supplier_variant_costs',
    'purchase_orders',
    'purchase_order_items',
    'goods_received_notes',
    'supplier_invoices',
    'supplier_payments',
    'expenses',
    'customer_credit_entries',
    'loyalty_ledger_entries',
    'cod_settlements',
    'cod_settlement_items',
    'business_notifications'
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

-- Grants & append-only financial ledger immutability for velnora_app
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'velnora_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      "supplier_variant_costs",
      "purchase_orders",
      "purchase_order_items",
      "supplier_invoices",
      "expenses",
      "business_notifications"
    TO velnora_app;
    -- Append-only financial & receiving ledgers
    GRANT SELECT, INSERT ON
      "goods_received_notes",
      "supplier_payments",
      "customer_credit_entries",
      "loyalty_ledger_entries",
      "cod_settlements",
      "cod_settlement_items"
    TO velnora_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON
      "goods_received_notes",
      "supplier_payments",
      "customer_credit_entries",
      "loyalty_ledger_entries",
      "cod_settlements",
      "cod_settlement_items"
    FROM velnora_app;
  END IF;
END
$$;
