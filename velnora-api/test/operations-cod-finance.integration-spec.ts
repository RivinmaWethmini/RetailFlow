import zlib from "node:zlib";
import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { SEED_DEV_PASSWORD } from "../prisma/seed";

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
  const raw = Buffer.alloc((4 * 4 + 1) * 4, 130);
  for (let y = 0; y < 4; y++) raw[y * 17] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

describe("Phase 3.5C: Purchases, GRNs, Supplier Ledger, Expenses, Credit/Loyalty, COD Reconciliation & Notifications (Live PostgreSQL)", () => {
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

  async function tokenFor(email: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", "http://localhost:3000")
      .send({ email, password: SEED_DEV_PASSWORD })
      .expect(200);
    return res.body.data.accessToken as string;
  }

  it("manages POs, idempotent partial GRNs, supplier invoices/payments, expenses with private receipts, credit/loyalty, COD CSV reconciliation & notifications", async () => {
    const ownerA = await tokenFor("nimali@lankalinen.example");
    const cashierA = await tokenFor("kasun@lankalinen.example");
    const ownerB = await tokenFor("dilani@kandycraft.example");

    // 1. RBAC: Cashier blocked from sensitive purchasing & finance endpoints
    await request(app.getHttpServer())
      .get("/api/v1/purchases/orders")
      .set("Authorization", `Bearer ${cashierA}`)
      .expect(403);
    await request(app.getHttpServer())
      .get("/api/v1/finance/expenses")
      .set("Authorization", `Bearer ${cashierA}`)
      .expect(403);

    // Create dedicated supplier & product for PO test
    const sup = await request(app.getHttpServer())
      .post("/api/v1/suppliers")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({ code: "SUP-35C", name: "Ceylon Mill Looms", paymentTermsDays: 14, leadTimeDays: 5 })
      .expect(201);
    const supplierId = sup.body.data.id as string;

    const prod = await request(app.getHttpServer())
      .post("/api/v1/products")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        name: "Phase 3.5C Linen Sarong",
        variants: [
          {
            sku: "LL-35C-SARONG-1",
            name: "Forest / Free",
            costPrice: 1800,
            sellingPrice: 5200,
            initialStock: 2,
          },
        ],
      })
      .expect(201);
    const variantId = prod.body.data.variants[0].id as string;

    // 2. Create Draft PO -> Approve -> Partial GRN (6 of 10) -> Idempotent Replay -> Final GRN (4 of 10)
    const poRes = await request(app.getHttpServer())
      .post("/api/v1/purchases/orders")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        supplierId,
        approveImmediately: false,
        items: [{ variantId, orderedQuantity: 10, unitCost: 1750 }],
      })
      .expect(201);
    const poId = poRes.body.data.id as string;
    const poItemId = poRes.body.data.items[0].id as string;
    expect(poRes.body.data.status).toBe("DRAFT");

    await request(app.getHttpServer())
      .post(`/api/v1/purchases/orders/${poId}/approve`)
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(201);

    const grn1 = await request(app.getHttpServer())
      .post(`/api/v1/purchases/orders/${poId}/receive`)
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        idempotencyKey: "grn-35c-part-1",
        notes: "First carton received",
        items: [{ purchaseOrderItemId: poItemId, quantity: 6, unitCost: 1750 }],
      })
      .expect(201);
    expect(grn1.body.data.purchaseOrderStatus).toBe("PARTIALLY_RECEIVED");

    // Idempotent replay of GRN 1 does not double-receive stock!
    const grn1Replay = await request(app.getHttpServer())
      .post(`/api/v1/purchases/orders/${poId}/receive`)
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        idempotencyKey: "grn-35c-part-1",
        items: [{ purchaseOrderItemId: poItemId, quantity: 6, unitCost: 1750 }],
      })
      .expect(201);
    expect(grn1Replay.body.data.idempotentReplay).toBe(true);

    const grn2 = await request(app.getHttpServer())
      .post(`/api/v1/purchases/orders/${poId}/receive`)
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        idempotencyKey: "grn-35c-part-2",
        items: [{ purchaseOrderItemId: poItemId, quantity: 4, unitCost: 1750 }],
      })
      .expect(201);
    expect(grn2.body.data.purchaseOrderStatus).toBe("RECEIVED");

    // 3. Supplier Invoice + Idempotent Payment + Outstanding Balance check
    const inv = await request(app.getHttpServer())
      .post("/api/v1/purchases/invoices")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        supplierId,
        purchaseOrderId: poId,
        invoiceNumber: "MILL-INV-35C-01",
        totalAmount: 17500,
        dueDate: new Date(Date.now() - 86400000).toISOString(), // overdue to also trigger notification!
      })
      .expect(201);
    const invId = inv.body.data.id as string;

    await request(app.getHttpServer())
      .post("/api/v1/purchases/payments")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        supplierId,
        supplierInvoiceId: invId,
        method: "BANK_TRANSFER",
        amount: 10000,
        idempotencyKey: "sup-pay-35c-01",
        reference: "CEFTS-5501",
      })
      .expect(201);

    const balances = await request(app.getHttpServer())
      .get("/api/v1/purchases/suppliers/balances")
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    const supBal = balances.body.data.find((b: { supplierId: string }) => b.supplierId === supplierId);
    expect(supBal.totalInvoiced).toBe(17500);
    expect(supBal.totalPaid).toBe(10000);
    expect(supBal.outstandingBalance).toBe(7500);

    // 4. Expense + Private Receipt Upload & Cross-Tenant Receipt Protection
    const exp = await request(app.getHttpServer())
      .post("/api/v1/finance/expenses")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        category: "Packaging & Labels",
        description: "Kraft gift boxes",
        amount: 6400,
        paymentMethod: "BANK_TRANSFER",
      })
      .expect(201);
    const expenseId = exp.body.data.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/finance/expenses/${expenseId}/receipt`)
      .set("Authorization", `Bearer ${ownerA}`)
      .attach("file", buildValidPng(), { filename: "receipt.png", contentType: "image/png" })
      .expect(201);

    // Tenant A can download its private receipt
    await request(app.getHttpServer())
      .get(`/api/v1/finance/expenses/${expenseId}/receipt`)
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);

    // Tenant B is blocked with 404
    await request(app.getHttpServer())
      .get(`/api/v1/finance/expenses/${expenseId}/receipt`)
      .set("Authorization", `Bearer ${ownerB}`)
      .expect(404);

    // 5. Customer Credit & Loyalty Ledgers (+ negative balance protection + DB immutability)
    const cust = await request(app.getHttpServer())
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({ fullName: "Amaya Credit Test", phone: "076 321 9876" })
      .expect(201);
    const customerId = cust.body.data.id as string;

    const cred1 = await request(app.getHttpServer())
      .post(`/api/v1/customers/${customerId}/credit`)
      .set("Authorization", `Bearer ${ownerA}`)
      .send({ entryType: "CREDIT_ISSUED", amount: 3000, reason: "Return store credit" })
      .expect(201);
    expect(cred1.body.data.creditBalance).toBe(3000);

    // Over-redemption rejected
    await request(app.getHttpServer())
      .post(`/api/v1/customers/${customerId}/credit`)
      .set("Authorization", `Bearer ${ownerA}`)
      .send({ entryType: "CREDIT_USED", amount: 4000, reason: "Overdraw test" })
      .expect(400);

    const loy1 = await request(app.getHttpServer())
      .post(`/api/v1/customers/${customerId}/loyalty`)
      .set("Authorization", `Bearer ${ownerA}`)
      .send({ entryType: "EARNED", points: 250, reason: "VIP purchase bonus" })
      .expect(201);
    expect(loy1.body.data.loyaltyPoints).toBe(250);

    // Append-only immutability on financial ledgers
    await expect(
      appDb.$executeRawUnsafe(`DELETE FROM supplier_payments WHERE supplier_id = '${supplierId}'`),
    ).rejects.toThrow();
    await expect(
      appDb.$executeRawUnsafe(`DELETE FROM customer_credit_entries WHERE customer_id = '${customerId}'`),
    ).rejects.toThrow();

    // 6. COD Settlement + CSV Courier Reconciliation + Analytics + Notifications
    const courier = await request(app.getHttpServer())
      .post("/api/v1/delivery/couriers")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({ code: "PRONTO-35C", name: "Pronto Lanka", defaultRate: 400 })
      .expect(201);
    const courierId = courier.body.data.id as string;

    const codOrder = await request(app.getHttpServer())
      .post("/api/v1/orders/online")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        idempotencyKey: "cod-order-35c-1",
        channel: "INSTAGRAM",
        customerId,
        lines: [{ variantId, quantity: 1 }],
        deliveryCharge: 400,
        paymentMethod: "CASH_ON_DELIVERY",
        confirmImmediately: true,
      })
      .expect(201);
    const codOrderId = codOrder.body.data.orderId as string;
    const expectedCod = codOrder.body.data.codAmount as number;

    const parcel = await request(app.getHttpServer())
      .post(`/api/v1/delivery/orders/${codOrderId}/shipments`)
      .set("Authorization", `Bearer ${ownerA}`)
      .send({ courierId })
      .expect(201);
    const shipmentId = parcel.body.data.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/delivery/shipments/${shipmentId}/pack`)
      .set("Authorization", `Bearer ${ownerA}`)
      .send({ verifyAllItems: true })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/delivery/shipments/${shipmentId}/dispatch`)
      .set("Authorization", `Bearer ${ownerA}`)
      .send({ courierId, trackingNumber: "PRN-2026-7711" })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/delivery/shipments/${shipmentId}/events`)
      .set("Authorization", `Bearer ${ownerA}`)
      .send({ status: "DELIVERED", title: "Delivered and COD collected" })
      .expect(201);

    // CSV Reconciliation Preview matches PRN-2026-7711 cleanly!
    const csvRes = await request(app.getHttpServer())
      .post("/api/v1/delivery/cod/reconcile-csv")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({ csvText: `trackingNumber,settledAmount\nPRN-2026-7711,${expectedCod}\n` })
      .expect(201);
    expect(csvRes.body.data.matched).toHaveLength(1);
    expect(csvRes.body.data.discrepancies).toHaveLength(0);

    // Post idempotent COD settlement
    const settleRes = await request(app.getHttpServer())
      .post("/api/v1/delivery/cod/settlements")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        idempotencyKey: "cod-settle-35c-01",
        courierId,
        reference: "PRONTO-PAYOUT-01",
        items: [{ shipmentId, settledAmount: expectedCod }],
      })
      .expect(201);
    expect(settleRes.body.data.discrepancyTotal).toBe(0);

    // Idempotent replay
    const settleReplay = await request(app.getHttpServer())
      .post("/api/v1/delivery/cod/settlements")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        idempotencyKey: "cod-settle-35c-01",
        courierId,
        items: [{ shipmentId, settledAmount: expectedCod }],
      })
      .expect(201);
    expect(settleReplay.body.data.idempotentReplay).toBe(true);

    // Courier analytics & Business Notifications
    const analytics = await request(app.getHttpServer())
      .get("/api/v1/delivery/analytics")
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    const prontoStats = analytics.body.data.courierPerformance.find(
      (c: { courierId: string }) => c.courierId === courierId,
    );
    expect(prontoStats.deliveredCount).toBe(1);
    expect(prontoStats.pendingCodAmount).toBe(0);

    const notifs = await request(app.getHttpServer())
      .get("/api/v1/notifications")
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    expect(notifs.body.data.items.length).toBeGreaterThan(0);
    expect(
      notifs.body.data.items.some((n: { type: string }) => n.type === "OVERDUE_SUPPLIER_INVOICE"),
    ).toBe(true);
  });
});
