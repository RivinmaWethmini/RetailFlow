import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { SEED_DEV_PASSWORD } from "../prisma/seed";

describe("Phase 3.5A: Customer CRM, Multi-Channel Online Orders & Stock Reservation (Live PostgreSQL + RLS)", () => {
  const runtimeUrl =
    process.env.DATABASE_URL ??
    "postgresql://velnora_app:velnora_app_local_dev@localhost:5432/velnora?schema=public";

  let app: INestApplication;

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    process.env.DATABASE_URL = runtimeUrl;
    process.env.CORS_ORIGINS = "http://localhost:3000";
    process.env.JWT_ACCESS_SECRET = "integration_test_jwt_secret_key_at_least_32_chars";
    process.env.RATE_LIMIT_MAX = "1000";
    process.env.AUTH_RATE_LIMIT_MAX = "1000";

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  async function tokenFor(email: string): Promise<string> {
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", "http://localhost:3000")
      .send({ email, password: SEED_DEV_PASSWORD })
      .expect(200);
    return res.body.data.accessToken as string;
  }

  it("creates customers, detects normalized phone/email duplicates, manages multiple addresses, and enforces tenant RLS & RBAC", async () => {
    const ownerA = await tokenFor("nimali@lankalinen.example");
    const cashierA = await tokenFor("kasun@lankalinen.example");
    const ownerB = await tokenFor("dilani@kandycraft.example");

    // 1. Cashier cannot create customers (customers.manage denied), but can read
    await request(app.getHttpServer())
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${cashierA}`)
      .send({ fullName: "Blocked Cashier Create" })
      .expect(403);
    await request(app.getHttpServer())
      .get("/api/v1/customers")
      .set("Authorization", `Bearer ${cashierA}`)
      .expect(200);

    // 2. Owner A creates customer with initial address
    const created = await request(app.getHttpServer())
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        fullName: "Ishara Wickramasinghe",
        phone: "077 555 1234",
        email: "ishara@example.lk",
        notes: "Prefers natural linen tones",
        address: {
          label: "Home",
          line1: "14 Horton Place",
          city: "Colombo 07",
          district: "Colombo",
        },
      })
      .expect(201);
    const customerId = created.body.data.id as string;

    // 3. Normalized duplicate detection catches +94 format matching 077 format
    const dupCheck = await request(app.getHttpServer())
      .get("/api/v1/customers/check-duplicate?phone=%2B94775551234")
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    expect(dupCheck.body.data.hasDuplicates).toBe(true);
    expect(dupCheck.body.data.matches[0].id).toBe(customerId);

    // Duplicate create rejected cleanly without allowDuplicate
    await request(app.getHttpServer())
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({ fullName: "Ishara Dup", phone: "+94 77-555-1234" })
      .expect(409);

    // 4. Add a second address and set it default
    const addr2 = await request(app.getHttpServer())
      .post(`/api/v1/customers/${customerId}/addresses`)
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        label: "Office",
        line1: "220 Galle Road",
        city: "Colombo 03",
        isDefault: true,
      })
      .expect(201);
    expect(addr2.body.data.isDefault).toBe(true);

    const detail = await request(app.getHttpServer())
      .get(`/api/v1/customers/${customerId}`)
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    expect(detail.body.data.addresses).toHaveLength(2);
    expect(detail.body.data.segment).toBe("NEW");

    // 5. Cross-tenant isolation: Owner B cannot view or edit Owner A's customer
    await request(app.getHttpServer())
      .get(`/api/v1/customers/${customerId}`)
      .set("Authorization", `Bearer ${ownerB}`)
      .expect(404);
    await request(app.getHttpServer())
      .patch(`/api/v1/customers/${customerId}`)
      .set("Authorization", `Bearer ${ownerB}`)
      .send({ fullName: "Cross-Tenant Hack" })
      .expect(404);
  });

  it("creates multi-channel online orders, reserves stock safely against POS overselling, releases stock on cancel, and updates customer segmentation", async () => {
    const ownerA = await tokenFor("nimali@lankalinen.example");
    const cashierA = await tokenFor("kasun@lankalinen.example");

    // Dedicated product with exactly 3 units in stock
    const prod = await request(app.getHttpServer())
      .post("/api/v1/products")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        name: "Phase 3.5A Online Dress",
        variants: [
          {
            sku: "LL-35A-DRESS-M",
            name: "Ivory / M",
            costPrice: 3000,
            sellingPrice: 9500,
            initialStock: 3,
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

    // Create customer
    const cust = await request(app.getHttpServer())
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        fullName: "Tharushi Senanayake",
        phone: "071 888 4411",
        address: { line1: "88 Ward Place", city: "Colombo 07" },
      })
      .expect(201);
    const customerId = cust.body.data.id as string;
    const addressId = cust.body.data.addresses[0].id as string;

    // Cashier cannot create online orders (orders.manage required)
    await request(app.getHttpServer())
      .post("/api/v1/orders/online")
      .set("Authorization", `Bearer ${cashierA}`)
      .send({
        idempotencyKey: "cashier-blocked-online-1",
        channel: "WHATSAPP",
        lines: [{ variantId, quantity: 1 }],
        paymentMethod: "CASH_ON_DELIVERY",
      })
      .expect(403);

    // 1. Create PENDING WhatsApp COD order for 2 units (does NOT reserve yet)
    const ord1 = await request(app.getHttpServer())
      .post("/api/v1/orders/online")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        idempotencyKey: "wa-order-35a-001",
        channel: "WHATSAPP",
        locationId: mainLocId,
        customerId,
        shippingAddressId: addressId,
        lines: [{ variantId, quantity: 2 }],
        deliveryCharge: 450,
        paymentMethod: "CASH_ON_DELIVERY",
        confirmImmediately: false,
      })
      .expect(201);
    const order1Id = ord1.body.data.orderId as string;
    expect(ord1.body.data.status).toBe("PENDING");
    expect(ord1.body.data.fulfillmentStatus).toBe("UNFULFILLED");
    expect(ord1.body.data.paymentStatus).toBe("UNPAID");
    expect(ord1.body.data.subtotal).toBe(19000);
    expect(ord1.body.data.deliveryCharge).toBe(450);
    expect(ord1.body.data.codAmount).toBe(ord1.body.data.grandTotal);

    // Idempotent replay returns exact same order
    const replay = await request(app.getHttpServer())
      .post("/api/v1/orders/online")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        idempotencyKey: "wa-order-35a-001",
        channel: "WHATSAPP",
        locationId: mainLocId,
        customerId,
        shippingAddressId: addressId,
        lines: [{ variantId, quantity: 2 }],
        deliveryCharge: 450,
        paymentMethod: "CASH_ON_DELIVERY",
        confirmImmediately: false,
      })
      .expect(201);
    expect(replay.body.data.idempotentReplay).toBe(true);
    expect(replay.body.data.orderId).toBe(order1Id);

    // 2. Confirm order -> reserves 2 of 3 units (onHand=3, reserved=2, available=1)
    const confirmed = await request(app.getHttpServer())
      .post(`/api/v1/orders/${order1Id}/confirm`)
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(201);
    expect(confirmed.body.data.status).toBe("CONFIRMED");
    expect(confirmed.body.data.fulfillmentStatus).toBe("CONFIRMED");

    const balAfterConfirm = await request(app.getHttpServer())
      .get(`/api/v1/inventory/balances?locationId=${mainLocId}&search=LL-35A-DRESS-M`)
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    expect(balAfterConfirm.body.data[0].onHand).toBe(3);
    expect(balAfterConfirm.body.data[0].reserved).toBe(2);
    expect(balAfterConfirm.body.data[0].available).toBe(1);

    // 3. POS checkout attempting to buy 2 units MUST fail with 409 because 2 are reserved (only 1 available)
    await request(app.getHttpServer())
      .post("/api/v1/pos/checkout")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        idempotencyKey: "pos-blocked-by-reservation",
        locationId: mainLocId,
        lines: [{ variantId, quantity: 2 }],
        payments: [{ method: "CASH", amount: 19000 }],
      })
      .expect(409);

    // 4. Create Instagram order confirmed immediately for the remaining 1 unit -> available becomes 0
    const ord2 = await request(app.getHttpServer())
      .post("/api/v1/orders/online")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        idempotencyKey: "ig-order-35a-002",
        channel: "INSTAGRAM",
        locationId: mainLocId,
        customerId,
        shippingAddressId: addressId,
        lines: [{ variantId, quantity: 1 }],
        deliveryCharge: 350,
        paymentMethod: "BANK_TRANSFER",
        initialPaymentAmount: 5000,
        paymentReference: "SLIP-9021",
        confirmImmediately: true,
      })
      .expect(201);
    const order2Id = ord2.body.data.orderId as string;
    expect(ord2.body.data.status).toBe("CONFIRMED");
    expect(ord2.body.data.paymentStatus).toBe("PARTIALLY_PAID");

    // Record remaining payment on order 2 -> becomes PAID
    const remainingForOrd2 = Number((ord2.body.data.grandTotal - 5000).toFixed(2));
    const pay2 = await request(app.getHttpServer())
      .post(`/api/v1/orders/${order2Id}/payments`)
      .set("Authorization", `Bearer ${ownerA}`)
      .send({ method: "BANK_TRANSFER", amount: remainingForOrd2, externalReference: "SLIP-9022" })
      .expect(201);
    expect(pay2.body.data.paymentStatus).toBe("PAID");
    expect(pay2.body.data.balanceDue).toBe(0);

    // Customer now has 2 non-cancelled orders -> real segment transitions from NEW to RETURNING!
    const custAfter2 = await request(app.getHttpServer())
      .get(`/api/v1/customers/${customerId}`)
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    expect(custAfter2.body.data.orderCount).toBe(2);
    expect(custAfter2.body.data.segment).toBe("RETURNING");

    // 5. Cancel order 1 -> releases 2 reserved units back to available!
    const cancelled = await request(app.getHttpServer())
      .post(`/api/v1/orders/${order1Id}/cancel`)
      .set("Authorization", `Bearer ${ownerA}`)
      .send({ reason: "Customer changed size preference" })
      .expect(201);
    expect(cancelled.body.data.status).toBe("CANCELLED");
    expect(cancelled.body.data.releasedReservedUnits).toBe(2);

    const balAfterCancel = await request(app.getHttpServer())
      .get(`/api/v1/inventory/balances?locationId=${mainLocId}&search=LL-35A-DRESS-M`)
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    expect(balAfterCancel.body.data[0].onHand).toBe(3);
    expect(balAfterCancel.body.data[0].reserved).toBe(1);
    expect(balAfterCancel.body.data[0].available).toBe(2);
  });
});
