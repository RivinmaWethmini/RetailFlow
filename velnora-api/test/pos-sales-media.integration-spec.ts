import zlib from "node:zlib";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { SEED_DEV_PASSWORD, SEED_IDS } from "../prisma/seed";

function buildValidPng(): Buffer {
  function crc32(buf: Buffer) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i];
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return (c ^ 0xffffffff) >>> 0;
  }
  function chunk(type: string, data: Buffer) {
    const t = Buffer.from(type, "ascii");
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(4, 0);
  ihdr.writeUInt32BE(4, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((4 * 4 + 1) * 4, 180);
  for (let y = 0; y < 4; y++) raw[y * 17] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("tEXt", Buffer.from("GPS\0PRIVATE_LOCATION")),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

describe("Phase 3.4 Media Upload, Production POS, Idempotency, Concurrency, Returns, Shifts & Security (Live PostgreSQL)", () => {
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

  it("uploads validated product image, strips metadata, blocks invalid uploads & prevents cross-tenant photo access", async () => {
    const ownerA = await tokenFor("nimali@lankalinen.example");
    const ownerB = await tokenFor("dilani@kandycraft.example");

    // Reject invalid non-image upload
    await request(app.getHttpServer())
      .post(`/api/v1/products/${SEED_IDS.prodShirtA}/images`)
      .set("Authorization", `Bearer ${ownerA}`)
      .attach("file", Buffer.from("<svg><script>alert(1)</script></svg>"), {
        filename: "evil.png",
        contentType: "image/png",
      })
      .expect(400);

    // Valid PNG upload succeeds
    const upload = await request(app.getHttpServer())
      .post(`/api/v1/products/${SEED_IDS.prodShirtA}/images`)
      .set("Authorization", `Bearer ${ownerA}`)
      .attach("file", buildValidPng(), { filename: "shirt.png", contentType: "image/png" })
      .expect(201);

    const imageId = upload.body.data.id as string;
    expect(upload.body.data.isPrimary).toBe(true);

    // Owner A streams private image cleanly with stripped metadata
    const imgRes = await request(app.getHttpServer())
      .get(`/api/v1/media/products/${imageId}`)
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    expect(imgRes.headers["cache-control"]).toContain("private");
    expect(imgRes.headers["x-content-type-options"]).toBe("nosniff");
    expect(Buffer.from(imgRes.body).toString("latin1")).not.toContain("PRIVATE_LOCATION");

    // Cross-tenant image fetch & delete blocked with 404 under RLS
    await request(app.getHttpServer())
      .get(`/api/v1/media/products/${imageId}`)
      .set("Authorization", `Bearer ${ownerB}`)
      .expect(404);

    await request(app.getHttpServer())
      .delete(`/api/v1/products/${SEED_IDS.prodShirtA}/images/${imageId}`)
      .set("Authorization", `Bearer ${ownerB}`)
      .expect(404);
  });

  it("hides sensitive buying costs & gross profit fields from Cashiers without reports.profit", async () => {
    const cashierA = await tokenFor("kasun@lankalinen.example");
    const ownerA = await tokenFor("nimali@lankalinen.example");

    const cashierProds = await request(app.getHttpServer())
      .get("/api/v1/products")
      .set("Authorization", `Bearer ${cashierA}`)
      .expect(200);
    expect(cashierProds.body.data[0].variants[0].costPrice).toBeUndefined();

    const ownerProds = await request(app.getHttpServer())
      .get("/api/v1/products")
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    expect(typeof ownerProds.body.data[0].variants[0].costPrice).toBe("number");

    const cashierDash = await request(app.getHttpServer())
      .get("/api/v1/orders/dashboard/summary")
      .set("Authorization", `Bearer ${cashierA}`)
      .expect(200);
    expect(cashierDash.body.data.estimatedGrossProfit).toBeUndefined();
  });

  it("manages cashier shift lifecycle, enforces Smart Discount Guard, completes split checkout, verifies idempotency, public PII-free receipt & partial return", async () => {
    const ownerA = await tokenFor("nimali@lankalinen.example");
    const managerA = await tokenFor("ravindu@lankalinen.example");
    const cashierA = await tokenFor("kasun@lankalinen.example");

    // Create a dedicated test product so seeded catalog-inventory balances remain isolated across suites
    const testProdRes = await request(app.getHttpServer())
      .post("/api/v1/products")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        name: "POS Checkout Linen Shirt",
        variants: [
          {
            sku: "LL-POS-SHIRT-M",
            name: "Ivory / M",
            costPrice: 3200,
            sellingPrice: 6850,
            initialStock: 10,
          },
        ],
      })
      .expect(201);
    const posVariantId = testProdRes.body.data.variants[0].id as string;

    const regs = await request(app.getHttpServer())
      .get("/api/v1/pos/registers")
      .set("Authorization", `Bearer ${cashierA}`)
      .expect(200);
    const reg = regs.body.data[0];

    // Open shift with LKR 5,000 float; second concurrent open on same register fails 409
    const shiftRes = await request(app.getHttpServer())
      .post("/api/v1/pos/shifts/open")
      .set("Authorization", `Bearer ${cashierA}`)
      .send({ registerId: reg.id, openingCash: 5000 })
      .expect(201);
    const shiftId = shiftRes.body.data.id as string;

    await request(app.getHttpServer())
      .post("/api/v1/pos/shifts/open")
      .set("Authorization", `Bearer ${cashierA}`)
      .send({ registerId: reg.id, openingCash: 5000 })
      .expect(409);

    // Smart Discount Guard: Cashier requesting 25% discount (> 10% max) rejected with 403
    await request(app.getHttpServer())
      .post("/api/v1/pos/checkout")
      .set("Authorization", `Bearer ${cashierA}`)
      .send({
        idempotencyKey: "chk-guard-reject-001",
        locationId: reg.location.id,
        shiftId,
        orderDiscount: 3500, // ~25% of 13,700
        lines: [{ variantId: posVariantId, quantity: 2 }],
        payments: [{ method: "CASH", amount: 11000 }],
      })
      .expect(403);

    // Valid split payment checkout (2 × 6850 = 13,700; 500 discount = 13,200; 8000 Card + 6000 Cash -> 800 change)
    const checkoutBody = {
      idempotencyKey: "chk-split-sale-001",
      locationId: reg.location.id,
      shiftId,
      customerName: "Private Customer Name",
      customerPhone: "+94 77 999 8888",
      orderDiscount: 500,
      lines: [{ variantId: posVariantId, quantity: 2 }],
      payments: [
        { method: "CARD_TERMINAL", amount: 8000, externalReference: "POS-TERM-881" },
        { method: "CASH", amount: 6000 },
      ],
    };

    const saleRes = await request(app.getHttpServer())
      .post("/api/v1/pos/checkout")
      .set("Authorization", `Bearer ${cashierA}`)
      .send(checkoutBody)
      .expect(201);

    const sale = saleRes.body.data;
    expect(sale.subtotal).toBe(13700);
    expect(sale.discountTotal).toBe(500);
    expect(sale.grandTotal).toBe(13200);
    expect(sale.changeGiven).toBe(800);
    expect(sale.idempotentReplay).toBe(false);

    // Idempotent retry replays exact original receipt without creating duplicate sale or deducting stock twice
    const replayRes = await request(app.getHttpServer())
      .post("/api/v1/pos/checkout")
      .set("Authorization", `Bearer ${cashierA}`)
      .send(checkoutBody)
      .expect(201);
    expect(replayRes.body.data.idempotentReplay).toBe(true);
    expect(replayRes.body.data.invoiceNumber).toBe(sale.invoiceNumber);

    // Same idempotencyKey with different payload -> 409 Conflict
    await request(app.getHttpServer())
      .post("/api/v1/pos/checkout")
      .set("Authorization", `Bearer ${cashierA}`)
      .send({ ...checkoutBody, orderDiscount: 100 })
      .expect(409);

    // Public QR Receipt endpoint returns PII-free receipt (NO customerName, NO phone, NO cost, NO profit)
    const pubReceipt = await request(app.getHttpServer())
      .get(`/api/v1/receipts/public/${sale.receiptToken}`)
      .expect(200);
    expect(pubReceipt.headers["cache-control"]).toContain("no-store");
    expect(pubReceipt.body.data.invoiceNumber).toBe(sale.invoiceNumber);
    expect(JSON.stringify(pubReceipt.body)).not.toContain("Private Customer Name");
    expect(JSON.stringify(pubReceipt.body)).not.toContain("999 8888");
    expect(JSON.stringify(pubReceipt.body)).not.toContain("unitCost");

    // Partial return: Cashier gets 403; Manager succeeds & restocks resellable unit
    const orderItemId = sale.items[0].id as string;
    await request(app.getHttpServer())
      .post(`/api/v1/orders/${sale.orderId}/returns`)
      .set("Authorization", `Bearer ${cashierA}`)
      .send({
        reason: "Size exchange",
        refundMethod: "CASH",
        items: [{ orderItemId, quantity: 1, condition: "RESELLABLE" }],
      })
      .expect(403);

    const retRes = await request(app.getHttpServer())
      .post(`/api/v1/orders/${sale.orderId}/returns`)
      .set("Authorization", `Bearer ${managerA}`)
      .send({
        reason: "Size exchange",
        refundMethod: "CASH",
        items: [{ orderItemId, quantity: 1, condition: "RESELLABLE" }],
      })
      .expect(201);
    expect(retRes.body.data.refundTotal).toBe(6600); // Half of 13,200 original discounted total
    expect(retRes.body.data.orderStatus).toBe("PARTIALLY_RETURNED");

    // Excessive return (> remaining 1 unit) rejected with 400
    await request(app.getHttpServer())
      .post(`/api/v1/orders/${sale.orderId}/returns`)
      .set("Authorization", `Bearer ${managerA}`)
      .send({
        reason: "Over-return attempt",
        refundMethod: "CASH",
        items: [{ orderItemId, quantity: 2, condition: "RESELLABLE" }],
      })
      .expect(400);

    // Financial immutability: velnora_app cannot delete sales_orders or tamper with payments
    await expect(
      appDb.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${SEED_IDS.tenantA}, true)`;
        return tx.salesOrder.deleteMany({ where: { id: sale.orderId } });
      }),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      appDb.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${SEED_IDS.tenantA}, true)`;
        return tx.payment.deleteMany({ where: { orderId: sale.orderId } });
      }),
    ).rejects.toThrow(/permission denied/i);

    // Close cashier shift: expected = 5000 (open) + 5200 (net cash sale) - 6600 (cash refund) = 3600
    const closeRes = await request(app.getHttpServer())
      .post(`/api/v1/pos/shifts/${shiftId}/close`)
      .set("Authorization", `Bearer ${ownerA}`)
      .send({ actualCash: 3600, notes: "Balanced drawer" })
      .expect(201);
    expect(closeRes.body.data.expectedCash).toBe(3600);
    expect(closeRes.body.data.variance).toBe(0);
  });

  it("prevents overselling when two checkouts compete simultaneously for the final available unit", async () => {
    const ownerA = await tokenFor("nimali@lankalinen.example");

    // Create a single-unit limited edition product
    const prod = await request(app.getHttpServer())
      .post("/api/v1/products")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        name: "Limited Last-Unit Jacket",
        variants: [
          {
            sku: "LL-LAST-UNIT-1",
            name: "Indigo / L",
            costPrice: 5000,
            sellingPrice: 12000,
            initialStock: 1,
          },
        ],
      })
      .expect(201);
    const variantId = prod.body.data.variants[0].id as string;

    const locs = await request(app.getHttpServer())
      .get("/api/v1/inventory/locations")
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    const mainLocId = locs.body.data.find((l: { code: string }) => l.code === "MAIN").id as string;

    // Fire 2 competing checkouts concurrently for the single remaining unit
    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/pos/checkout")
        .set("Authorization", `Bearer ${ownerA}`)
        .send({
          idempotencyKey: "compete-last-unit-A",
          locationId: mainLocId,
          lines: [{ variantId, quantity: 1 }],
          payments: [{ method: "CASH", amount: 12000 }],
        }),
      request(app.getHttpServer())
        .post("/api/v1/pos/checkout")
        .set("Authorization", `Bearer ${ownerA}`)
        .send({
          idempotencyKey: "compete-last-unit-B",
          locationId: mainLocId,
          lines: [{ variantId, quantity: 1 }],
          payments: [{ method: "CASH", amount: 12000 }],
        }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const bals = await request(app.getHttpServer())
      .get(`/api/v1/inventory/balances?locationId=${mainLocId}&search=LL-LAST-UNIT-1`)
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    expect(bals.body.data[0].onHand).toBe(0);
  });

  it("excludes returned-item COGS proportionally from dashboard gross profit (Phase 3.4 regression)", async () => {
    const ownerB = await tokenFor("dilani@kandycraft.example");

    const beforeDash = await request(app.getHttpServer())
      .get("/api/v1/orders/dashboard/summary")
      .set("Authorization", `Bearer ${ownerB}`)
      .expect(200);
    const baselineProfit = Number(beforeDash.body.data.estimatedGrossProfit);

    const prod = await request(app.getHttpServer())
      .post("/api/v1/products")
      .set("Authorization", `Bearer ${ownerB}`)
      .send({
        name: "COGS Regression Pack",
        variants: [
          {
            sku: "SG-COGS-REG-01",
            name: "Standard",
            costPrice: 1000,
            sellingPrice: 2500,
            initialStock: 5,
          },
        ],
      })
      .expect(201);
    const variantId = prod.body.data.variants[0].id as string;

    const locs = await request(app.getHttpServer())
      .get("/api/v1/inventory/locations")
      .set("Authorization", `Bearer ${ownerB}`)
      .expect(200);
    const locId = locs.body.data[0].id as string;

    // Sell 2 units -> Revenue = 5000, COGS = 2000, Gross Profit delta = +3000
    const sale = await request(app.getHttpServer())
      .post("/api/v1/pos/checkout")
      .set("Authorization", `Bearer ${ownerB}`)
      .send({
        idempotencyKey: "cogs-regression-sale-1",
        locationId: locId,
        lines: [{ variantId, quantity: 2 }],
        payments: [{ method: "CASH", amount: 5000 }],
      })
      .expect(201);
    const orderId = sale.body.data.orderId as string;
    const orderItemId = sale.body.data.items[0].id as string;

    const afterSaleDash = await request(app.getHttpServer())
      .get("/api/v1/orders/dashboard/summary")
      .set("Authorization", `Bearer ${ownerB}`)
      .expect(200);
    expect(Number(afterSaleDash.body.data.estimatedGrossProfit)).toBeCloseTo(baselineProfit + 3000, 2);

    // Return 1 of 2 units -> Net Revenue = 2500, Net COGS = 1000, Gross Profit delta = +1500
    await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderId}/returns`)
      .set("Authorization", `Bearer ${ownerB}`)
      .send({
        reason: "Partial COGS test",
        refundMethod: "CASH",
        items: [{ orderItemId, quantity: 1, condition: "RESELLABLE" }],
      })
      .expect(201);

    const afterPartialDash = await request(app.getHttpServer())
      .get("/api/v1/orders/dashboard/summary")
      .set("Authorization", `Bearer ${ownerB}`)
      .expect(200);
    expect(Number(afterPartialDash.body.data.estimatedGrossProfit)).toBeCloseTo(baselineProfit + 1500, 2);

    // Return remaining 1 unit -> Net Revenue = 0, Net COGS = 0, Gross Profit delta = 0 (back to baseline!)
    await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderId}/returns`)
      .set("Authorization", `Bearer ${ownerB}`)
      .send({
        reason: "Full return COGS test",
        refundMethod: "CASH",
        items: [{ orderItemId, quantity: 1, condition: "RESELLABLE" }],
      })
      .expect(201);

    const afterFullDash = await request(app.getHttpServer())
      .get("/api/v1/orders/dashboard/summary")
      .set("Authorization", `Bearer ${ownerB}`)
      .expect(200);
    expect(Number(afterFullDash.body.data.estimatedGrossProfit)).toBeCloseTo(baselineProfit, 2);
  });
});
