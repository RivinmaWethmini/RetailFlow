-- Velnora Phase 3.6 Additive Performance Indexes (PostgreSQL 16+ Compatible):
-- Accelerates date-range sales, product/variant demand, stock ageing, COD settlement,
-- expense aggregation, and profit-leak detection queries under connection_limit=5.

CREATE INDEX IF NOT EXISTS "sales_orders_tenant_status_created_idx"
  ON "sales_orders"("tenant_id", "status", "created_at" DESC);

CREATE INDEX IF NOT EXISTS "sales_orders_tenant_channel_created_idx"
  ON "sales_orders"("tenant_id", "channel", "created_at" DESC);

CREATE INDEX IF NOT EXISTS "sales_order_items_tenant_variant_created_idx"
  ON "sales_order_items"("tenant_id", "variant_id", "created_at" DESC);

CREATE INDEX IF NOT EXISTS "stock_movements_tenant_type_created_idx"
  ON "stock_movements"("tenant_id", "movement_type", "created_at" DESC);

CREATE INDEX IF NOT EXISTS "shipments_tenant_cod_status_delivered_idx"
  ON "shipments"("tenant_id", "cod_settlement_status", "delivered_at");

CREATE INDEX IF NOT EXISTS "cashier_shifts_tenant_closed_idx"
  ON "cashier_shifts"("tenant_id", "closed_at" DESC);

