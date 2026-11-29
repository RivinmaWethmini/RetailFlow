import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { SEED_DEV_PASSWORD, SEED_IDS } from "../prisma/seed";

describe("Phase 3.3 Catalog, Suppliers, Inventory Ledger, CSV & RLS (Live PostgreSQL)", () => {
  const runtimeUrl =
    process.env.DATABASE_URL ??
    "postgresql://velnora_app:velnora_app_local_dev@localhost:5432/velnora?schema=public";

  let app: INestApplication;
  const appDb = new PrismaClient({ datasources: { db: { url: runtimeUrl } } });

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    process.env.DATABASE_URL = runtimeUrl;
    process.env.CORS_ORIGINS = "http://localhost:3000";
    process.env.JWT_ACCESS_SECRET = "integration_test_jwt_secret_key_at_least_32_chars";
    process.env.RATE_LIMIT_MAX = "1000";
    process.env.AUTH_RATE_LIMIT_MAX = "1000";

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await appDb.$disconnect();
  });

  async function tokenFor(email: string) {
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", "http://localhost:3000")
      .send({ email, password: SEED_DEV_PASSWORD })
      .expect(200);
    return res.body.data.accessToken as string;
  }

  it("enforces strict tenant isolation across categories, suppliers, products, balances, and stock movements", async () => {
    const ownerA = await tokenFor("nimali@lankalinen.example");
    const ownerB = await tokenFor("dilani@kandycraft.example");

    const prodA = await request(app.getHttpServer())
      .get("/api/v1/products")
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    const prodB = await request(app.getHttpServer())
      .get("/api/v1/products")
      .set("Authorization", `Bearer ${ownerB}`)
      .expect(200);

    expect(prodA.body.data.some((p: { name: string }) => p.name === "Ceylon Linen Camp Shirt")).toBe(true);
    expect(prodA.body.data.some((p: { name: string }) => p.name === "Handcrafted Brass Lamp")).toBe(false);
    expect(prodB.body.data.some((p: { name: string }) => p.name === "Handcrafted Brass Lamp")).toBe(true);
    expect(prodB.body.data.some((p: { name: string }) => p.name === "Ceylon Linen Camp Shirt")).toBe(false);

    // Cross-tenant direct ID fetch & linking must fail cleanly (404 under RLS)
    await request(app.getHttpServer())
      .get(`/api/v1/products/${SEED_IDS.prodCraftB}`)
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(404);

    await request(app.getHttpServer())
      .post("/api/v1/products")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        name: "Cross Tenant Link Attempt",
        supplierId: SEED_IDS.supArtisanB,
        variants: [{ sku: "CROSS-001", name: "Std", costPrice: 100, sellingPrice: 200 }],
      })
      .expect(404);
  });

  it("enforces append-only immutability on stock_movements for velnora_app", async () => {
    await expect(
      appDb.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${SEED_IDS.tenantA}, true)`;
        return tx.stockMovement.deleteMany({ where: { id: SEED_IDS.movShirtAM } });
      }),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      appDb.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${SEED_IDS.tenantA}, true)`;
        return tx.stockMovement.update({
          where: { id: SEED_IDS.movShirtAM },
          data: { quantityDelta: 999 },
        });
      }),
    ).rejects.toThrow(/permission denied/i);
  });

  it("creates category, supplier, product with variants, supports SKU/barcode lookup, and enforces RBAC", async () => {
    const ownerA = await tokenFor("nimali@lankalinen.example");
    const managerA = await tokenFor("ravindu@lankalinen.example");
    const staffA = await tokenFor("sanduni@lankalinen.example");
    const cashierA = await tokenFor("kasun@lankalinen.example");

    // Cashier can read but CANNOT mutate catalog, inventory, or suppliers
    await request(app.getHttpServer()).get("/api/v1/products").set("Authorization", `Bearer ${cashierA}`).expect(200);
    await request(app.getHttpServer()).get("/api/v1/inventory/balances").set("Authorization", `Bearer ${cashierA}`).expect(200);
    await request(app.getHttpServer())
      .post("/api/v1/categories")
      .set("Authorization", `Bearer ${cashierA}`)
      .send({ name: "Forbidden Cat" })
      .expect(403);
    await request(app.getHttpServer())
      .post("/api/v1/suppliers")
      .set("Authorization", `Bearer ${cashierA}`)
      .send({ name: "Forbidden Supplier" })
      .expect(403);

    // Staff has inventory.manage + catalog.read, NOT catalog.manage -> 403 on creating suppliers/products
    await request(app.getHttpServer())
      .post("/api/v1/suppliers")
      .set("Authorization", `Bearer ${staffA}`)
      .send({ name: "Staff Forbidden Supplier" })
      .expect(403);

    const supRes = await request(app.getHttpServer())
      .post("/api/v1/suppliers")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        code: "SUP-GALLE",
        name: "Galle Indigo Textiles",
        contactName: "Chamara De Silva",
        email: "sales@galleindigo.example",
        leadTimeDays: 4,
      })
      .expect(201);

    const catRes = await request(app.getHttpServer())
      .post("/api/v1/categories")
      .set("Authorization", `Bearer ${managerA}`)
      .send({ name: "Resort Dresses", description: "Lightweight resort wear" })
      .expect(201);

    const prodRes = await request(app.getHttpServer())
      .post("/api/v1/products")
      .set("Authorization", `Bearer ${managerA}`)
      .send({
        name: "Galle Wrap Dress",
        categoryId: catRes.body.data.id,
        supplierId: supRes.body.data.id,
        brand: "Lanka Linen",
        variants: [
          {
            sku: "LL-DRESS-IND-S",
            barcode: "8901234509999",
            name: "Indigo / Small",
            costPrice: 4100,
            sellingPrice: 8900,
            reorderPoint: 6,
            reorderQuantity: 15,
            initialStock: 12,
          },
        ],
      })
      .expect(201);

    expect(prodRes.body.data.variants).toHaveLength(1);

    // Lookup by exact barcode AND by SKU
    const byBarcode = await request(app.getHttpServer())
      .get("/api/v1/products/lookup?code=8901234509999")
      .set("Authorization", `Bearer ${cashierA}`)
      .expect(200);
    expect(byBarcode.body.data.sku).toBe("LL-DRESS-IND-S");
    expect(byBarcode.body.data.balances[0].onHand).toBe(12);
  });

  it("serializes concurrent stock adjustments safely via FOR UPDATE, blocks underflow, and handles idempotency", async () => {
    const ownerA = await tokenFor("nimali@lankalinen.example");

    const locs = await request(app.getHttpServer())
      .get("/api/v1/inventory/locations")
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    const mainLocId = locs.body.data.find((l: { code: string }) => l.code === "MAIN").id as string;

    // Seeded LL-SHIRT-IVR-M starts at onHand = 18; fire 5 concurrent -1 adjustments -> MUST equal 13!
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        request(app.getHttpServer())
          .post("/api/v1/inventory/adjustments")
          .set("Authorization", `Bearer ${ownerA}`)
          .send({
            variantId: SEED_IDS.varShirtAM,
            locationId: mainLocId,
            movementType: "ADJUSTMENT_OUT",
            quantity: 1,
            reason: `Concurrent cycle count #${n}`,
            idempotencyKey: `concurrent-adj-${n}`,
          }),
      ),
    );
    expect(results.every((r) => r.status === 201)).toBe(true);

    // Replay same idempotencyKey -> must NOT deduct again
    const replay = await request(app.getHttpServer())
      .post("/api/v1/inventory/adjustments")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        variantId: SEED_IDS.varShirtAM,
        locationId: mainLocId,
        movementType: "ADJUSTMENT_OUT",
        quantity: 1,
        reason: "Duplicate retry",
        idempotencyKey: "concurrent-adj-1",
      })
      .expect(201);
    expect(replay.body.data.idempotentReplay).toBe(true);

    // Verify exact final balance = 13 (zero lost updates!)
    const balances = await request(app.getHttpServer())
      .get(`/api/v1/inventory/balances?locationId=${mainLocId}`)
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    const shirtM = balances.body.data.find((b: { sku: string }) => b.sku === "LL-SHIRT-IVR-M");
    expect(shirtM.onHand).toBe(13);

    // Attempting to deduct 50 (> 13) fails cleanly with 400 — never negative!
    await request(app.getHttpServer())
      .post("/api/v1/inventory/adjustments")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        variantId: SEED_IDS.varShirtAM,
        locationId: mainLocId,
        movementType: "DAMAGE",
        quantity: 50,
        reason: "Over-deduction test",
      })
      .expect(400);
  });

  it("computes low-stock alerts & reorder recommendations and clears alerts on atomic stock receipt", async () => {
    const ownerA = await tokenFor("nimali@lankalinen.example");

    const alertsBefore = await request(app.getHttpServer())
      .get("/api/v1/inventory/alerts")
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    expect(alertsBefore.body.data.some((a: { sku: string }) => a.sku === "LL-SHIRT-FOR-L")).toBe(true);

    const recs = await request(app.getHttpServer())
      .get("/api/v1/inventory/reorder-recommendations")
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    const shirtLRec = recs.body.data.items.find((r: { sku: string }) => r.sku === "LL-SHIRT-FOR-L");
    expect(shirtLRec).toBeDefined();
    expect(shirtLRec.suggestedOrderQty).toBe(24);
    expect(shirtLRec.estimatedCost).toBe(24 * 3400);

    const locs = await request(app.getHttpServer())
      .get("/api/v1/inventory/locations")
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    const mainLocId = locs.body.data.find((l: { code: string }) => l.code === "MAIN").id as string;

    // Receive 20 units into MAIN -> balance jumps from 3 to 23 (above reorderPoint=8)
    const rcpt = await request(app.getHttpServer())
      .post("/api/v1/inventory/receipts")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        locationId: mainLocId,
        supplierId: SEED_IDS.supMillsA,
        referenceNumber: "GRN-2026-001",
        notes: "Restock shipment from Kandy Weave Mills",
        lines: [{ variantId: SEED_IDS.varShirtAL, quantity: 20, unitCost: 3450 }],
      })
      .expect(201);
    expect(rcpt.body.data.lines[0].balanceAfter).toBe(23);

    const alertsAfter = await request(app.getHttpServer())
      .get("/api/v1/inventory/alerts")
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    expect(alertsAfter.body.data.some((a: { sku: string }) => a.sku === "LL-SHIRT-FOR-L")).toBe(false);
  });

  it("imports and exports CSV with formula-injection neutralization and row-level validation", async () => {
    const ownerA = await tokenFor("nimali@lankalinen.example");

    const csvPayload = [
      "product_name,category,supplier_code,sku,barcode,variant_name,cost_price,selling_price,reorder_point,opening_stock",
      "=Dangerous Formula Scarf,Accessories,SUP-KWM,LL-SCARF-01,8901234511111,Natural / OS,1200,2950,5,15",
      "Broken Row Missing Price,Accessories,,LL-BAD-01,,Bad,-50,notanumber,5,0",
    ].join("\n");

    const importRes = await request(app.getHttpServer())
      .post("/api/v1/products/import/csv")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({ csv: csvPayload })
      .expect(201);

    expect(importRes.body.data.createdProducts).toBe(1);
    expect(importRes.body.data.createdVariants).toBe(1);
    expect(importRes.body.data.errors).toHaveLength(1);
    expect(importRes.body.data.errors[0].row).toBe(3);

    const exportRes = await request(app.getHttpServer())
      .get("/api/v1/products/export/csv")
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);

    // Formula-injection leading '=' MUST be escaped with leading apostrophe
    expect(exportRes.text).toContain("'=Dangerous Formula Scarf");
    expect(exportRes.text).toContain("LL-SCARF-01");
  });
});
