-- Velnora Phase 3.3 Additive Migration:
-- Product Catalog, Categories, Variants, Suppliers, Inventory Locations,
-- Inventory Balances, and Immutable Append-Only Stock Movement Ledger.
-- Enforces composite tenant-scoped foreign keys and FORCE ROW LEVEL SECURITY on all 7 tables.

CREATE TYPE "ProductStatus" AS ENUM ('ACTIVE', 'DRAFT', 'ARCHIVED');
CREATE TYPE "LocationType" AS ENUM ('STORE', 'WAREHOUSE', 'ONLINE');
CREATE TYPE "StockMovementType" AS ENUM (
  'OPENING_BALANCE',
  'STOCK_RECEIPT',
  'ADJUSTMENT_IN',
  'ADJUSTMENT_OUT',
  'DAMAGE',
  'RETURN_IN',
  'TRANSFER_IN',
  'TRANSFER_OUT',
  'SALE_DEDUCTION'
);

CREATE TABLE "product_categories" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "parent_id" UUID,
  "name" VARCHAR(120) NOT NULL,
  "slug" VARCHAR(120) NOT NULL,
  "description" VARCHAR(400),
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_categories_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_categories_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "product_categories_tenant_id_slug_key" UNIQUE ("tenant_id", "slug"),
  CONSTRAINT "product_categories_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "product_categories_tenant_id_parent_id_fkey" FOREIGN KEY ("tenant_id", "parent_id") REFERENCES "product_categories"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "product_categories_tenant_id_is_active_idx" ON "product_categories"("tenant_id", "is_active");

CREATE TABLE "suppliers" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "code" VARCHAR(40) NOT NULL,
  "name" VARCHAR(160) NOT NULL,
  "contact_name" VARCHAR(120),
  "email" VARCHAR(255),
  "phone" VARCHAR(40),
  "address" VARCHAR(400),
  "payment_terms_days" INTEGER NOT NULL DEFAULT 30,
  "lead_time_days" INTEGER NOT NULL DEFAULT 7,
  "notes" VARCHAR(1000),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "suppliers_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "suppliers_tenant_id_code_key" UNIQUE ("tenant_id", "code"),
  CONSTRAINT "suppliers_terms_check" CHECK ("payment_terms_days" >= 0 AND "lead_time_days" >= 0),
  CONSTRAINT "suppliers_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "suppliers_tenant_id_is_active_idx" ON "suppliers"("tenant_id", "is_active");

CREATE TABLE "products" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "category_id" UUID,
  "supplier_id" UUID,
  "name" VARCHAR(180) NOT NULL,
  "slug" VARCHAR(180) NOT NULL,
  "description" VARCHAR(2000),
  "brand" VARCHAR(100),
  "unit" VARCHAR(30) NOT NULL DEFAULT 'pcs',
  "status" "ProductStatus" NOT NULL DEFAULT 'ACTIVE',
  "tax_rate_override" DECIMAL(5, 2),
  "track_inventory" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "products_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "products_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "products_tenant_id_slug_key" UNIQUE ("tenant_id", "slug"),
  CONSTRAINT "products_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "products_tenant_id_category_id_fkey" FOREIGN KEY ("tenant_id", "category_id") REFERENCES "product_categories"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "products_tenant_id_supplier_id_fkey" FOREIGN KEY ("tenant_id", "supplier_id") REFERENCES "suppliers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "products_tenant_id_status_idx" ON "products"("tenant_id", "status");
CREATE INDEX "products_tenant_id_category_id_idx" ON "products"("tenant_id", "category_id");
CREATE INDEX "products_tenant_id_supplier_id_idx" ON "products"("tenant_id", "supplier_id");

CREATE TABLE "product_variants" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "product_id" UUID NOT NULL,
  "sku" VARCHAR(80) NOT NULL,
  "barcode" VARCHAR(80),
  "name" VARCHAR(160) NOT NULL,
  "option_values" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "cost_price" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "selling_price" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "compare_at_price" DECIMAL(12, 2),
  "reorder_point" INTEGER NOT NULL DEFAULT 5,
  "reorder_quantity" INTEGER NOT NULL DEFAULT 20,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "product_variants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_variants_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "product_variants_tenant_id_sku_key" UNIQUE ("tenant_id", "sku"),
  CONSTRAINT "product_variants_pricing_check" CHECK (
    "cost_price" >= 0 AND "selling_price" >= 0 AND "reorder_point" >= 0 AND "reorder_quantity" >= 0
  ),
  CONSTRAINT "product_variants_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "product_variants_tenant_id_product_id_fkey" FOREIGN KEY ("tenant_id", "product_id") REFERENCES "products"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "product_variants_tenant_id_product_id_idx" ON "product_variants"("tenant_id", "product_id");
CREATE INDEX "product_variants_tenant_id_barcode_idx" ON "product_variants"("tenant_id", "barcode");
CREATE UNIQUE INDEX "product_variants_tenant_id_barcode_unique_idx"
  ON "product_variants"("tenant_id", "barcode") WHERE "barcode" IS NOT NULL;

CREATE TABLE "inventory_locations" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "code" VARCHAR(40) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "type" "LocationType" NOT NULL DEFAULT 'STORE',
  "address" VARCHAR(400),
  "is_default" BOOLEAN NOT NULL DEFAULT false,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_locations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventory_locations_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "inventory_locations_tenant_id_code_key" UNIQUE ("tenant_id", "code"),
  CONSTRAINT "inventory_locations_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "inventory_locations_tenant_id_is_active_idx" ON "inventory_locations"("tenant_id", "is_active");

CREATE TABLE "inventory_balances" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "variant_id" UUID NOT NULL,
  "location_id" UUID NOT NULL,
  "on_hand" INTEGER NOT NULL DEFAULT 0,
  "reserved" INTEGER NOT NULL DEFAULT 0,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "inventory_balances_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "inventory_balances_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "inventory_balances_tenant_id_variant_id_location_id_key" UNIQUE ("tenant_id", "variant_id", "location_id"),
  CONSTRAINT "inventory_balances_non_negative_check" CHECK ("on_hand" >= 0 AND "reserved" >= 0),
  CONSTRAINT "inventory_balances_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "inventory_balances_tenant_id_variant_id_fkey" FOREIGN KEY ("tenant_id", "variant_id") REFERENCES "product_variants"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "inventory_balances_tenant_id_location_id_fkey" FOREIGN KEY ("tenant_id", "location_id") REFERENCES "inventory_locations"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "inventory_balances_tenant_id_location_id_idx" ON "inventory_balances"("tenant_id", "location_id");
CREATE INDEX "inventory_balances_tenant_id_on_hand_idx" ON "inventory_balances"("tenant_id", "on_hand");

CREATE TABLE "stock_movements" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "variant_id" UUID NOT NULL,
  "location_id" UUID NOT NULL,
  "supplier_id" UUID,
  "movement_type" "StockMovementType" NOT NULL,
  "quantity_delta" INTEGER NOT NULL,
  "balance_after" INTEGER NOT NULL,
  "unit_cost" DECIMAL(12, 2),
  "reference_type" VARCHAR(60),
  "reference_id" VARCHAR(120),
  "reason" VARCHAR(400),
  "idempotency_key" VARCHAR(120),
  "actor_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "stock_movements_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "stock_movements_delta_check" CHECK ("quantity_delta" <> 0 AND "balance_after" >= 0),
  CONSTRAINT "stock_movements_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "stock_movements_tenant_id_variant_id_fkey" FOREIGN KEY ("tenant_id", "variant_id") REFERENCES "product_variants"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "stock_movements_tenant_id_location_id_fkey" FOREIGN KEY ("tenant_id", "location_id") REFERENCES "inventory_locations"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "stock_movements_tenant_id_supplier_id_fkey" FOREIGN KEY ("tenant_id", "supplier_id") REFERENCES "suppliers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "stock_movements_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "stock_movements_tenant_id_created_at_idx" ON "stock_movements"("tenant_id", "created_at" DESC);
CREATE INDEX "stock_movements_tenant_id_variant_id_location_id_idx" ON "stock_movements"("tenant_id", "variant_id", "location_id");
CREATE UNIQUE INDEX "stock_movements_tenant_id_idempotency_unique_idx"
  ON "stock_movements"("tenant_id", "idempotency_key") WHERE "idempotency_key" IS NOT NULL;

-- Backfill a default 'Main Store' location for any pre-existing Phase 3.1/3.2 tenants
INSERT INTO "inventory_locations" ("id", "tenant_id", "code", "name", "type", "is_default", "is_active")
SELECT
  (
    substr(md5(t."id"::text || ':main-store'), 1, 8) || '-' ||
    substr(md5(t."id"::text || ':main-store'), 9, 4) || '-4' ||
    substr(md5(t."id"::text || ':main-store'), 14, 3) || '-8' ||
    substr(md5(t."id"::text || ':main-store'), 18, 3) || '-' ||
    substr(md5(t."id"::text || ':main-store'), 21, 12)
  )::uuid,
  t."id",
  'MAIN',
  'Main Store',
  'STORE'::"LocationType",
  true,
  true
FROM "tenants" t
WHERE NOT EXISTS (
  SELECT 1 FROM "inventory_locations" l WHERE l."tenant_id" = t."id" AND l."code" = 'MAIN'
);

-- Enable & FORCE PostgreSQL Row-Level Security on ALL 7 Phase 3.3 tenant tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'product_categories',
    'suppliers',
    'products',
    'product_variants',
    'inventory_locations',
    'inventory_balances',
    'stock_movements'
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

-- Enforce append-only immutability on stock_movements for the runtime velnora_app role
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'velnora_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      "product_categories",
      "suppliers",
      "products",
      "product_variants",
      "inventory_locations",
      "inventory_balances"
    TO velnora_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON "stock_movements" FROM velnora_app;
    GRANT SELECT, INSERT ON "stock_movements" TO velnora_app;
  END IF;
END
$$;
