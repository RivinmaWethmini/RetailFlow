-- Velnora Phase 3.5B Additive Migration (PostgreSQL 16+ Compatible):
-- Couriers, Packing Checklists, Parcels/Partial Shipments, Append-Only Shipment Timeline,
-- Revocable Tracking Tokens, and Narrow PII-Free Public Tracking & Media Authorization Functions.

CREATE TYPE "ShipmentStatus" AS ENUM (
  'PACKING',
  'PACKED',
  'SHIPPED',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'FAILED_DELIVERY',
  'RETURNED',
  'CANCELLED'
);

CREATE TYPE "CodSettlementStatus" AS ENUM (
  'NOT_APPLICABLE',
  'PENDING',
  'SETTLED',
  'DISCREPANCY'
);

CREATE TABLE "couriers" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "code" VARCHAR(40) NOT NULL,
  "name" VARCHAR(140) NOT NULL,
  "contact_name" VARCHAR(120),
  "phone" VARCHAR(40),
  "tracking_url_template" VARCHAR(300),
  "default_rate" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "couriers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "couriers_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "couriers_tenant_id_code_key" UNIQUE ("tenant_id", "code"),
  CONSTRAINT "couriers_rate_check" CHECK ("default_rate" >= 0),
  CONSTRAINT "couriers_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "couriers_tenant_id_is_active_idx" ON "couriers"("tenant_id", "is_active");

CREATE TABLE "shipments" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "courier_id" UUID,
  "parcel_number" VARCHAR(40) NOT NULL,
  "tracking_number" VARCHAR(100),
  "status" "ShipmentStatus" NOT NULL DEFAULT 'PACKING',
  "estimated_delivery_start" TIMESTAMPTZ(6),
  "estimated_delivery_end" TIMESTAMPTZ(6),
  "weight_grams" INTEGER,
  "packing_notes" VARCHAR(400),
  "packed_by_user_id" UUID,
  "packed_at" TIMESTAMPTZ(6),
  "shipped_at" TIMESTAMPTZ(6),
  "delivered_at" TIMESTAMPTZ(6),
  "cod_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "cod_settlement_status" "CodSettlementStatus" NOT NULL DEFAULT 'NOT_APPLICABLE',
  "shipping_label_data" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "shipments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "shipments_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "shipments_tenant_id_parcel_number_key" UNIQUE ("tenant_id", "parcel_number"),
  CONSTRAINT "shipments_cod_weight_check" CHECK ("cod_amount" >= 0 AND ("weight_grams" IS NULL OR "weight_grams" > 0)),
  CONSTRAINT "shipments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "shipments_tenant_id_order_id_fkey" FOREIGN KEY ("tenant_id", "order_id") REFERENCES "sales_orders"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "shipments_tenant_id_courier_id_fkey" FOREIGN KEY ("tenant_id", "courier_id") REFERENCES "couriers"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "shipments_packed_by_user_id_fkey" FOREIGN KEY ("packed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "shipments_tenant_id_order_id_idx" ON "shipments"("tenant_id", "order_id");
CREATE INDEX "shipments_tenant_id_status_idx" ON "shipments"("tenant_id", "status");
CREATE INDEX "shipments_tenant_id_tracking_number_idx" ON "shipments"("tenant_id", "tracking_number");

CREATE TABLE "shipment_items" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "shipment_id" UUID NOT NULL,
  "order_item_id" UUID NOT NULL,
  "quantity" INTEGER NOT NULL,
  "verified_quantity" INTEGER NOT NULL DEFAULT 0,
  "verified_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "shipment_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "shipment_items_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "shipment_items_tenant_id_shipment_id_order_item_id_key" UNIQUE ("tenant_id", "shipment_id", "order_item_id"),
  CONSTRAINT "shipment_items_qty_check" CHECK ("quantity" > 0 AND "verified_quantity" >= 0 AND "verified_quantity" <= "quantity"),
  CONSTRAINT "shipment_items_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "shipment_items_tenant_id_shipment_id_fkey" FOREIGN KEY ("tenant_id", "shipment_id") REFERENCES "shipments"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "shipment_items_tenant_id_order_item_id_fkey" FOREIGN KEY ("tenant_id", "order_item_id") REFERENCES "sales_order_items"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "shipment_items_tenant_id_shipment_id_idx" ON "shipment_items"("tenant_id", "shipment_id");

CREATE TABLE "shipment_events" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "shipment_id" UUID NOT NULL,
  "status" "ShipmentStatus" NOT NULL,
  "title" VARCHAR(140) NOT NULL,
  "description" VARCHAR(500),
  "location_label" VARCHAR(140),
  "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "actor_user_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "shipment_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "shipment_events_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "shipment_events_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "shipment_events_tenant_id_shipment_id_fkey" FOREIGN KEY ("tenant_id", "shipment_id") REFERENCES "shipments"("tenant_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "shipment_events_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "shipment_events_tenant_id_shipment_id_occurred_at_idx" ON "shipment_events"("tenant_id", "shipment_id", "occurred_at" DESC);

CREATE TABLE "tracking_tokens" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "token_hash" VARCHAR(128) NOT NULL,
  "revoked_at" TIMESTAMPTZ(6),
  "expires_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "tracking_tokens_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "tracking_tokens_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "tracking_tokens_token_hash_key" UNIQUE ("token_hash"),
  CONSTRAINT "tracking_tokens_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "tracking_tokens_tenant_id_order_id_fkey" FOREIGN KEY ("tenant_id", "order_id") REFERENCES "sales_orders"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "tracking_tokens_tenant_id_order_id_idx" ON "tracking_tokens"("tenant_id", "order_id");

-- Enable & FORCE PostgreSQL Row-Level Security on all 5 Phase 3.5B tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'couriers',
    'shipments',
    'shipment_items',
    'shipment_events',
    'tracking_tokens'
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

-- Narrow SECURITY DEFINER function for public customer shipment tracking.
-- STRICT PRIVACY CONTRACT:
--   NEVER returns customer name, customer phone, customer email, delivery address,
--   buying costs, profit margins, employee names, or internal tenant IDs.
CREATE OR REPLACE FUNCTION public_lookup_tracking_by_token_hash(p_token_hash text)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_result JSONB;
BEGIN
  SELECT jsonb_build_object(
    'store', jsonb_build_object(
      'name', t.name,
      'phone', t.business_phone,
      'address', t.business_address
    ),
    'orderNumber', o.order_number,
    'channel', o.channel,
    'orderStatus', o.status,
    'fulfillmentStatus', o.fulfillment_status,
    'currency', o.currency,
    'placedAt', o.created_at,
    'confirmedAt', o.confirmed_at,
    'expectedDeliveryDate', o.expected_delivery_date,
    'orderItems', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'productName', oi.product_name,
        'variantName', oi.variant_name,
        'sku', oi.sku,
        'quantity', oi.quantity,
        'primaryImageId', (
          SELECT pi.id
          FROM product_images pi
          WHERE pi.tenant_id = oi.tenant_id AND pi.product_id = oi.product_id
          ORDER BY pi.is_primary DESC, pi.sort_order ASC, pi.created_at ASC
          LIMIT 1
        )
      ) ORDER BY oi.created_at ASC)
      FROM sales_order_items oi
      WHERE oi.tenant_id = o.tenant_id AND oi.order_id = o.id
    ), '[]'::jsonb),
    'parcels', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'parcelNumber', s.parcel_number,
        'status', s.status,
        'courierName', c.name,
        'courierTrackingUrlTemplate', c.tracking_url_template,
        'trackingNumber', s.tracking_number,
        'estimatedDeliveryStart', s.estimated_delivery_start,
        'estimatedDeliveryEnd', s.estimated_delivery_end,
        'packedAt', s.packed_at,
        'shippedAt', s.shipped_at,
        'deliveredAt', s.delivered_at,
        'items', COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'productName', oi2.product_name,
            'variantName', oi2.variant_name,
            'sku', oi2.sku,
            'quantity', si.quantity,
            'primaryImageId', (
              SELECT pi2.id
              FROM product_images pi2
              WHERE pi2.tenant_id = oi2.tenant_id AND pi2.product_id = oi2.product_id
              ORDER BY pi2.is_primary DESC, pi2.sort_order ASC, pi2.created_at ASC
              LIMIT 1
            )
          ) ORDER BY oi2.created_at ASC)
          FROM shipment_items si
          JOIN sales_order_items oi2 ON oi2.tenant_id = si.tenant_id AND oi2.id = si.order_item_id
          WHERE si.tenant_id = s.tenant_id AND si.shipment_id = s.id
        ), '[]'::jsonb),
        'events', COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'status', se.status,
            'title', se.title,
            'description', se.description,
            'locationLabel', se.location_label,
            'occurredAt', se.occurred_at
          ) ORDER BY se.occurred_at DESC, se.created_at DESC)
          FROM shipment_events se
          WHERE se.tenant_id = s.tenant_id AND se.shipment_id = s.id
        ), '[]'::jsonb)
      ) ORDER BY s.created_at ASC)
      FROM shipments s
      LEFT JOIN couriers c ON c.tenant_id = s.tenant_id AND c.id = s.courier_id
      WHERE s.tenant_id = o.tenant_id AND s.order_id = o.id
    ), '[]'::jsonb)
  )
  INTO v_result
  FROM tracking_tokens tt
  JOIN sales_orders o ON o.tenant_id = tt.tenant_id AND o.id = tt.order_id
  JOIN tenants t ON t.id = o.tenant_id
  WHERE tt.token_hash = p_token_hash
    AND tt.revoked_at IS NULL
    AND (tt.expires_at IS NULL OR tt.expires_at > NOW())
  LIMIT 1;

  RETURN v_result;
END;
$$;

-- Narrow SECURITY DEFINER media authorization function for public tracking product thumbnails.
-- Returns storage_key + mime_type ONLY if the image belongs to a product included in the non-revoked tracked order.
CREATE OR REPLACE FUNCTION public_verify_tracking_image(p_token_hash text, p_image_id uuid)
RETURNS TABLE(storage_key text, mime_type text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RETURN QUERY
  SELECT pi.storage_key::text, pi.mime_type::text
  FROM tracking_tokens tt
  JOIN sales_order_items oi
    ON oi.tenant_id = tt.tenant_id AND oi.order_id = tt.order_id
  JOIN product_images pi
    ON pi.tenant_id = oi.tenant_id AND pi.product_id = oi.product_id
  WHERE tt.token_hash = p_token_hash
    AND tt.revoked_at IS NULL
    AND (tt.expires_at IS NULL OR tt.expires_at > NOW())
    AND pi.id = p_image_id
  LIMIT 1;
END;
$$;

-- Grants & append-only immutability on shipment_events for restricted runtime role velnora_app
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'velnora_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      "couriers",
      "shipments",
      "shipment_items",
      "tracking_tokens"
    TO velnora_app;
    -- Append-only logistics timeline: history events cannot be altered or deleted
    GRANT SELECT, INSERT ON "shipment_events" TO velnora_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON "shipment_events" FROM velnora_app;
    REVOKE ALL ON FUNCTION public_lookup_tracking_by_token_hash(text) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public_lookup_tracking_by_token_hash(text) TO velnora_app;
    REVOKE ALL ON FUNCTION public_verify_tracking_image(text, uuid) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public_verify_tracking_image(text, uuid) TO velnora_app;
  END IF;
END
$$;
