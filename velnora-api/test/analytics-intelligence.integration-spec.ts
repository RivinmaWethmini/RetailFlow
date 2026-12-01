import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { SEED_DEV_PASSWORD } from "../prisma/seed";

describe("Phase 3.6: Advanced Business Analytics, Reports & Decision Intelligence (Live PostgreSQL + RLS + RBAC)", () => {
  const runtimeUrl =
    process.env.DATABASE_URL ??
    "postgresql://velnora_app:velnora_app_local_dev@localhost:5432/velnora?schema=public";
  const directUrl =
    process.env.DIRECT_DATABASE_URL ??
    "postgresql://velnora_owner:velnora_owner_local_dev@localhost:5432/velnora?schema=public";

  let app: INestApplication;
  const ownerDb = new PrismaClient({ datasources: { db: { url: directUrl } } });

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
    await ownerDb.$disconnect();
  });

  async function tokenFor(email: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", "http://localhost:3000")
      .send({ email, password: SEED_DEV_PASSWORD })
      .expect(200);
    return res.body.data.accessToken as string;
  }

  it("computes DB-driven BI analytics, fashion intelligence, dead stock, profit leaks, health score, what-if, reorder draft PO, formula-safe CSV & enforces RBAC + RLS", async () => {
    const ownerA = await tokenFor("nimali@lankalinen.example");
    const cashierA = await tokenFor("kasun@lankalinen.example");
    const ownerB = await tokenFor("dilani@kandycraft.example");

    // 1. RBAC checks: Cashier cannot access profit-sensitive reports or intelligence tools
    await request(app.getHttpServer())
      .get("/api/v1/analytics/reports/gross-profit")
      .set("Authorization", `Bearer ${cashierA}`)
      .expect(403);
    await request(app.getHttpServer())
      .get("/api/v1/analytics/reports/operating-profit")
      .set("Authorization", `Bearer ${cashierA}`)
      .expect(403);
    await request(app.getHttpServer())
      .get("/api/v1/intelligence/profit-leaks")
      .set("Authorization", `Bearer ${cashierA}`)
      .expect(403);
    await request(app.getHttpServer())
      .post("/api/v1/intelligence/what-if")
      .set("Authorization", `Bearer ${cashierA}`)
      .send({ sellingPriceChangePct: 5, purchaseCostChangePct: 0, discountPct: 0, salesQuantityChangePct: 5 })
      .expect(403);

    // 2. Seed rich Phase 3.6 operational fixtures for Tenant A through real APIs
    const locRes = await request(app.getHttpServer())
      .get("/api/v1/inventory/locations")
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    const mainLocId = locRes.body.data[0].id as string;

    const supRes = await request(app.getHttpServer())
      .post("/api/v1/suppliers")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({ code: "BI-SUP-01", name: "Colombo Textile Mills", leadTimeDays: 5 })
      .expect(201);
    const supplierId = supRes.body.data.id as string;

    // Create a fast-selling fashion product (Size M / Colour Ivory) and a slow aged product (Size XL / Colour Slate)
    const fastProd = await request(app.getHttpServer())
      .post("/api/v1/products")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        name: "BI Linen Kurta",
        supplierId,
        status: "ACTIVE",
        variants: [
          {
            sku: "BI-KURTA-IVR-M",
            name: "Ivory / M",
            optionValues: { colour: "Ivory", size: "M" },
            costPrice: 2000,
            sellingPrice: 5000,
            reorderPoint: 8,
            reorderQuantity: 10,
            initialStock: 12,
          },
        ],
      })
      .expect(201);
    const fastVariantId = fastProd.body.data.variants[0].id as string;

    const agedProd = await request(app.getHttpServer())
      .post("/api/v1/products")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        name: "BI Vintage Velvet Coat",
        supplierId,
        status: "ACTIVE",
        variants: [
          {
            sku: "BI-VELVET-SLT-XL",
            name: "Slate / XL",
            optionValues: { colour: "Slate", size: "XL" },
            costPrice: 4000,
            sellingPrice: 9500,
            reorderPoint: 2,
            reorderQuantity: 5,
            initialStock: 6,
          },
        ],
      })
      .expect(201);
    const agedVariantId = agedProd.body.data.variants[0].id as string;

    // Backdate only the aged product's creation & opening movement by 60 days so Dead Stock Detector flags it while NOT flagging newly introduced fastProd
    const sixtyDaysAgo = new Date(Date.now() - 60 * 86_400_000);
    await ownerDb.productVariant.update({
      where: { id: agedVariantId },
      data: { createdAt: sixtyDaysAgo },
    });
    await ownerDb.stockMovement.updateMany({
      where: { variantId: agedVariantId },
      data: { createdAt: sixtyDaysAgo },
    });

    // Record a POS checkout with an excessive discount (15% > default 10% threshold) -> triggers excessive discount risk
    const checkoutRes = await request(app.getHttpServer())
      .post("/api/v1/pos/checkout")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        idempotencyKey: "bi-promo-sale-1",
        locationId: mainLocId,
        customerName: "=SUM(1+1) Promo Buyer", // tests CSV formula injection neutralization!
        orderDiscount: 7500, // 15% of 50,000 (10 units * 5000)
        lines: [{ variantId: fastVariantId, quantity: 10 }],
        payments: [{ method: "CASH", amount: 42500 }],
      })
      .expect(201);
    expect(checkoutRes.body.data.grandTotal).toBe(42500);

    // Record a damaged stock write-off -> triggers CONFIRMED_LOSS bucket in Profit Leak Detector
    await request(app.getHttpServer())
      .post("/api/v1/inventory/adjustments")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        variantId: fastVariantId,
        locationId: mainLocId,
        movementType: "DAMAGE",
        quantity: 1,
        reason: "Water stain in stockroom",
      })
      .expect(201);

    // Record two identical expenses within 24 hours -> triggers duplicate expense candidate risk
    const todayIso = new Date().toISOString().slice(0, 10);
    await request(app.getHttpServer())
      .post("/api/v1/finance/expenses")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        category: "Utilities",
        description: "Store Electricity Bill",
        amount: 6500,
        expenseDate: todayIso,
        paymentMethod: "BANK_TRANSFER",
      })
      .expect(201);
    await request(app.getHttpServer())
      .post("/api/v1/finance/expenses")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        category: "Utilities",
        description: "Store Electricity Bill (re-entered)",
        amount: 6500,
        expenseDate: todayIso,
        paymentMethod: "BANK_TRANSFER",
      })
      .expect(201);

    // 3. Verify Executive Overview Analytics
    const overviewRes = await request(app.getHttpServer())
      .get("/api/v1/analytics/overview?granularity=daily")
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    const ov = overviewRes.body.data;
    expect(ov.kpis.netSales).toBeGreaterThanOrEqual(42500);
    expect(ov.kpis.estimatedGrossProfit).toBeDefined();
    expect(ov.kpis.operatingExpenses).toBeGreaterThanOrEqual(13000);
    expect(ov.kpis.estimatedOperatingProfit).toBeDefined();
    expect(ov.salesTrend.length).toBeGreaterThan(0);

    // Cashier does not hold reports.read and must be denied executive overview access
    await request(app.getHttpServer())
      .get("/api/v1/analytics/overview")
      .set("Authorization", `Bearer ${cashierA}`)
      .expect(403);

    // 4. Verify Fashion & Product Intelligence
    const fashionRes = await request(app.getHttpServer())
      .get("/api/v1/analytics/fashion")
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    const fash = fashionRes.body.data;
    expect(fash.sizeDemand.some((s: { size: string }) => s.size === "M")).toBe(true);
    expect(fash.colourDemand.some((c: { colour: string }) => c.colour === "Ivory")).toBe(true);
    expect(fash.bestSelling.some((p: { productName: string }) => p.productName === "BI Linen Kurta")).toBe(true);

    // 5. Verify Dead Stock Detector (aged velvet coat flagged; newly created kurta NOT flagged)
    const deadRes = await request(app.getHttpServer())
      .get("/api/v1/analytics/dead-stock?daysThreshold=30&minQty=1")
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    const deadItems = deadRes.body.data.items as Array<{ sku: string; capitalTiedUp: number }>;
    expect(deadItems.some((d) => d.sku === "BI-VELVET-SLT-XL")).toBe(true);
    expect(deadItems.some((d) => d.sku === "BI-KURTA-IVR-M")).toBe(false);
    expect(deadRes.body.data.newlyIntroducedCount).toBeGreaterThanOrEqual(1);

    // 6. Verify Smart Profit Leak Detector (4 non-overlapping buckets)
    const leaksRes = await request(app.getHttpServer())
      .get("/api/v1/intelligence/profit-leaks")
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    const buckets = leaksRes.body.data.buckets;
    expect(buckets.confirmedLosses.findings.some((f: { id: string }) => f.id === "damaged-inventory")).toBe(true);
    expect(buckets.potentialRisks.findings.some((f: { id: string }) => f.id === "excessive-discounts")).toBe(true);
    expect(buckets.potentialRisks.findings.some((f: { id: string }) => f.id === "duplicate-expense-candidates")).toBe(
      true,
    );
    expect(buckets.capitalTiedUp.findings.some((f: { id: string }) => f.id === "slow-moving-capital")).toBe(true);

    // 7. Verify Business Health Score (populated tenant has score; freshly registered tenant has INSUFFICIENT_DATA)
    const healthRes = await request(app.getHttpServer())
      .get("/api/v1/intelligence/health-score")
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    expect(healthRes.body.data.overallScore).toBeGreaterThanOrEqual(0);
    expect(healthRes.body.data.overallScore).toBeLessThanOrEqual(100);
    expect(healthRes.body.data.factors).toHaveLength(7);

    const regRes = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", "http://localhost:3000")
      .send({
        businessName: "Fresh Empty Boutique",
        fullName: "Fresh Owner",
        email: `fresh-bi-${Date.now()}@example.lk`,
        password: "FreshPassword#2026",
        passwordConfirm: "FreshPassword#2026",
        category: "clothing",
        country: "LK",
        currency: "LKR",
        timezone: "Asia/Colombo",
        acceptTerms: true,
      })
      .expect(201);
    const freshToken = regRes.body.data.accessToken as string;
    const freshHealth = await request(app.getHttpServer())
      .get("/api/v1/intelligence/health-score")
      .set("Authorization", `Bearer ${freshToken}`)
      .expect(200);
    expect(freshHealth.body.data.overallScore).toBeNull();
    expect(freshHealth.body.data.status).toBe("INSUFFICIENT_DATA");

    // 8. Verify Smart What-If Simulator (accurate & zero DB mutations)
    const ordersBefore = await ownerDb.salesOrder.count();
    const simRes = await request(app.getHttpServer())
      .post("/api/v1/intelligence/what-if")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        sellingPriceChangePct: 10,
        purchaseCostChangePct: 0,
        discountPct: 5,
        salesQuantityChangePct: 10,
      })
      .expect(201);
    expect(simRes.body.data.hasBaselineData).toBe(true);
    expect(simRes.body.data.simulated.revenue).toBeGreaterThan(simRes.body.data.current.revenue);
    expect(await ownerDb.salesOrder.count()).toBe(ordersBefore);

    // 9. Verify Smart Reorder Assistant & DRAFT Purchase Order creation (never auto-approved!)
    const reorderRes = await request(app.getHttpServer())
      .get("/api/v1/intelligence/reorder-assistant?lookbackDays=30&safetyStockDays=4&targetCoverDays=21")
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    const fastRec = (
      reorderRes.body.data.items as Array<{ variantId: string; recommendedOrderQty: number; sku: string }>
    ).find((i) => i.variantId === fastVariantId);
    expect(fastRec).toBeDefined();
    expect(fastRec!.recommendedOrderQty).toBeGreaterThan(0);

    const draftPoRes = await request(app.getHttpServer())
      .post("/api/v1/intelligence/reorder-assistant/create-draft-po")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        supplierId,
        locationId: mainLocId,
        items: [{ variantId: fastVariantId, orderedQuantity: fastRec!.recommendedOrderQty, unitCost: 2000 }],
      })
      .expect(201);
    expect(draftPoRes.body.data.status).toBe("DRAFT");

    // 10. Verify Financial Reports & Formula-Safe CSV Export
    const csvRes = await request(app.getHttpServer())
      .get("/api/v1/analytics/reports/sales/export.csv")
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    expect(csvRes.text).toContain("'=SUM(1+1) Promo Buyer");

    // 11. Strict Multi-Tenant RLS Isolation: Tenant B must NEVER see Tenant A's BI products or leaks
    const tenantBFashion = await request(app.getHttpServer())
      .get("/api/v1/analytics/fashion")
      .set("Authorization", `Bearer ${ownerB}`)
      .expect(200);
    expect(
      (tenantBFashion.body.data.variantPerformance as Array<{ sku: string }>).some((v) =>
        v.sku.startsWith("BI-"),
      ),
    ).toBe(false);

    const tenantBDead = await request(app.getHttpServer())
      .get("/api/v1/analytics/dead-stock")
      .set("Authorization", `Bearer ${ownerB}`)
      .expect(200);
    expect(
      (tenantBDead.body.data.items as Array<{ sku: string }>).some((v) => v.sku === "BI-VELVET-SLT-XL"),
    ).toBe(false);

    // 12. Personal Business Assistant Chat: live DB-grounded metrics + RBAC enforcement
    const ownerChatRes = await request(app.getHttpServer())
      .post("/api/v1/intelligence/chat")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({ message: "Any profit leaks right now?" })
      .expect(201);
    expect(ownerChatRes.body.data.reply).toMatch(/Profit Leak/i);
    expect(ownerChatRes.body.data.metrics.length).toBeGreaterThanOrEqual(3);

    const cashierChatRes = await request(app.getHttpServer())
      .post("/api/v1/intelligence/chat")
      .set("Authorization", `Bearer ${cashierA}`)
      .send({ message: "Any profit leaks right now?" })
      .expect(201);
    expect(cashierChatRes.body.data.reply).toMatch(/restricted|permission/i);
    expect(cashierChatRes.body.data.metrics).toHaveLength(0);
  });
});
