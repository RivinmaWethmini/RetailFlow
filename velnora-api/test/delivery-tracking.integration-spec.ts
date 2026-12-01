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
  const raw = Buffer.alloc((4 * 4 + 1) * 4, 150);
  for (let y = 0; y < 4; y++) raw[y * 17] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

describe("Phase 3.5B: Packing, Partial Shipments, Stock-Safe Dispatch, Public Tracking & Media Security (Live PostgreSQL)", () => {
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

  it("packs with barcode verification, dispatches partial parcels without double-deduction, enforces state transitions, and protects public tracking PII & scoped product images", async () => {
    const ownerA = await tokenFor("nimali@lankalinen.example");
    const ownerB = await tokenFor("dilani@kandycraft.example");

    // Create courier in Tenant A
    const courierRes = await request(app.getHttpServer())
      .post("/api/v1/delivery/couriers")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        code: "DOMEX-35B",
        name: "Domex Express",
        phone: "+94 11 775 9759",
        defaultRate: 450,
      })
      .expect(201);
    const courierId = courierRes.body.data.id as string;

    // Tenant B cannot see Tenant A's courier
    const couriersB = await request(app.getHttpServer())
      .get("/api/v1/delivery/couriers")
      .set("Authorization", `Bearer ${ownerB}`)
      .expect(200);
    expect(couriersB.body.data.find((c: { id: string }) => c.id === courierId)).toBeUndefined();

    // Create 2 products in Tenant A: one ordered (with photo), one NOT ordered (with private photo)
    const orderedProd = await request(app.getHttpServer())
      .post("/api/v1/products")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        name: "Tracked Linen Tunic",
        variants: [
          {
            sku: "LL-35B-TUNIC-M",
            barcode: "8901234567890",
            name: "Sand / M",
            costPrice: 2800,
            sellingPrice: 7800,
            initialStock: 6,
          },
        ],
      })
      .expect(201);
    const orderedProductId = orderedProd.body.data.id as string;
    const orderedVariantId = orderedProd.body.data.variants[0].id as string;

    const privateProd = await request(app.getHttpServer())
      .post("/api/v1/products")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        name: "Unordered Private Catalogue Item",
        variants: [
          {
            sku: "LL-35B-PRIVATE-1",
            name: "Hidden / S",
            costPrice: 1200,
            sellingPrice: 4000,
            initialStock: 4,
          },
        ],
      })
      .expect(201);
    const privateProductId = privateProd.body.data.id as string;

    // Upload photos to both products
    const png = buildValidPng();
    const imgOrdered = await request(app.getHttpServer())
      .post(`/api/v1/products/${orderedProductId}/images`)
      .set("Authorization", `Bearer ${ownerA}`)
      .attach("file", png, { filename: "tunic.png", contentType: "image/png" })
      .field("isPrimary", "true")
      .expect(201);
    const orderedImageId = imgOrdered.body.data.id as string;

    const imgPrivate = await request(app.getHttpServer())
      .post(`/api/v1/products/${privateProductId}/images`)
      .set("Authorization", `Bearer ${ownerA}`)
      .attach("file", png, { filename: "private.png", contentType: "image/png" })
      .field("isPrimary", "true")
      .expect(201);
    const privateImageId = imgPrivate.body.data.id as string;

    // Create customer with private PII (address, phone, name) and confirm online order for 3 units
    const cust = await request(app.getHttpServer())
      .post("/api/v1/customers")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        fullName: "SECRET_CUSTOMER_NAME_XYZ",
        phone: "0779991122",
        email: "secret-pii@example.lk",
        address: { line1: "99 SECRET_STREET_ADDR", city: "Colombo 07" },
      })
      .expect(201);

    const locs = await request(app.getHttpServer())
      .get("/api/v1/inventory/locations")
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    const mainLocId = locs.body.data.find((l: { code: string }) => l.code === "MAIN").id as string;

    const ord = await request(app.getHttpServer())
      .post("/api/v1/orders/online")
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        idempotencyKey: "online-35b-tracking-order-1",
        channel: "WHATSAPP",
        locationId: mainLocId,
        customerId: cust.body.data.id,
        shippingAddressId: cust.body.data.addresses[0].id,
        lines: [{ variantId: orderedVariantId, quantity: 3 }],
        deliveryCharge: 450,
        paymentMethod: "CASH_ON_DELIVERY",
        confirmImmediately: true,
      })
      .expect(201);
    const orderId = ord.body.data.orderId as string;

    const orderDetail = await request(app.getHttpServer())
      .get(`/api/v1/orders/${orderId}`)
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    const orderItemId = orderDetail.body.data.items[0].id as string;

    // Stock after confirm: onHand=6, reserved=3, available=3
    const balConfirmed = await request(app.getHttpServer())
      .get(`/api/v1/inventory/balances?locationId=${mainLocId}&search=LL-35B-TUNIC-M`)
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    expect(balConfirmed.body.data[0]).toMatchObject({ onHand: 6, reserved: 3, available: 3 });

    // 1. Create Partial Shipment Parcel 1 for 2 of 3 units
    const parcel1 = await request(app.getHttpServer())
      .post(`/api/v1/delivery/orders/${orderId}/shipments`)
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        courierId,
        items: [{ orderItemId, quantity: 2 }],
        packingNotes: "First partial parcel",
      })
      .expect(201);
    const parcel1Id = parcel1.body.data.id as string;

    // Attempting to pack before barcode verification fails when verifyAllItems is not set
    await request(app.getHttpServer())
      .post(`/api/v1/delivery/shipments/${parcel1Id}/pack`)
      .set("Authorization", `Bearer ${ownerA}`)
      .send({ weightGrams: 520 })
      .expect(400);

    // Scan barcode twice to verify both units
    await request(app.getHttpServer())
      .post(`/api/v1/delivery/shipments/${parcel1Id}/verify-scan`)
      .set("Authorization", `Bearer ${ownerA}`)
      .send({ code: "8901234567890" })
      .expect(201);
    const scan2 = await request(app.getHttpServer())
      .post(`/api/v1/delivery/shipments/${parcel1Id}/verify-scan`)
      .set("Authorization", `Bearer ${ownerA}`)
      .send({ code: "LL-35B-TUNIC-M" })
      .expect(201);
    expect(scan2.body.data.allVerified).toBe(true);

    // Confirm packed
    await request(app.getHttpServer())
      .post(`/api/v1/delivery/shipments/${parcel1Id}/pack`)
      .set("Authorization", `Bearer ${ownerA}`)
      .send({ weightGrams: 520 })
      .expect(201);

    // Dispatch Parcel 1 -> converts 2 reserved units to SALE_DEDUCTION!
    const dispatched = await request(app.getHttpServer())
      .post(`/api/v1/delivery/shipments/${parcel1Id}/dispatch`)
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        courierId,
        trackingNumber: "DMX-2026-99001",
        estimatedDeliveryStart: new Date(Date.now() + 86400000).toISOString(),
        estimatedDeliveryEnd: new Date(Date.now() + 3 * 86400000).toISOString(),
        locationLabel: "Colombo Main Hub",
      })
      .expect(201);
    const trackingToken = dispatched.body.data.trackingToken as string;
    expect(trackingToken).toBeTruthy();
    expect(dispatched.body.data.orderFulfillmentStatus).toBe("PARTIALLY_SHIPPED");

    // Stock after dispatching 2 of 3 units: onHand=4 (6-2), reserved=1 (3-2), available=3 (ZERO double deduction!)
    const balDispatched = await request(app.getHttpServer())
      .get(`/api/v1/inventory/balances?locationId=${mainLocId}&search=LL-35B-TUNIC-M`)
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);
    expect(balDispatched.body.data[0]).toMatchObject({ onHand: 4, reserved: 1, available: 3 });

    // Re-dispatching the same parcel MUST fail (zero double deduction)
    await request(app.getHttpServer())
      .post(`/api/v1/delivery/shipments/${parcel1Id}/dispatch`)
      .set("Authorization", `Bearer ${ownerA}`)
      .send({ courierId, trackingNumber: "DMX-DUPLICATE" })
      .expect(400);

    // 2. Append validated logistics transitions & reject invalid regression
    await request(app.getHttpServer())
      .post(`/api/v1/delivery/shipments/${parcel1Id}/events`)
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        status: "IN_TRANSIT",
        title: "Departed Colombo sorting facility",
        locationLabel: "Colombo Sorting Hub",
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/v1/delivery/shipments/${parcel1Id}/events`)
      .set("Authorization", `Bearer ${ownerA}`)
      .send({
        status: "PACKING",
        title: "Invalid backward jump",
      })
      .expect(400);

    // 3. Public Tracking Endpoint — verifies rich data + STRICT ZERO PII LEAK!
    const pubTrack = await request(app.getHttpServer())
      .get(`/api/v1/track/${trackingToken}`)
      .expect(200);
    const bodyStr = JSON.stringify(pubTrack.body.data);
    expect(pubTrack.body.data.store.name).toBe("Lanka Linen Co.");
    expect(pubTrack.body.data.parcels).toHaveLength(1);
    expect(pubTrack.body.data.parcels[0].trackingNumber).toBe("DMX-2026-99001");
    expect(pubTrack.body.data.parcels[0].items[0].primaryImageId).toBe(orderedImageId);
    expect(pubTrack.body.data.parcels[0].events.length).toBeGreaterThanOrEqual(4);
    // Strict PII & cost confidentiality assertions
    expect(bodyStr).not.toContain("SECRET_CUSTOMER_NAME_XYZ");
    expect(bodyStr).not.toContain("SECRET_STREET_ADDR");
    expect(bodyStr).not.toContain("0779991122");
    expect(bodyStr).not.toContain("secret-pii@example.lk");
    expect(bodyStr).not.toContain("costPrice");
    expect(bodyStr).not.toContain("2800");
    expect(bodyStr).not.toContain("Nimali");

    // 4. Public Tracking Scoped Media Endpoint Security
    // Allowed: photo of product in this tracked order
    const okImg = await request(app.getHttpServer())
      .get(`/api/v1/track/${trackingToken}/media/${orderedImageId}`)
      .expect(200);
    expect(okImg.headers["content-type"]).toMatch(/^image\//);

    // BLOCKED: photo of DIFFERENT product in the SAME tenant NOT in this order!
    await request(app.getHttpServer())
      .get(`/api/v1/track/${trackingToken}/media/${privateImageId}`)
      .expect(404);

    // 5. Revoke Tracking Token -> both tracking lookup AND media immediately return 404!
    await request(app.getHttpServer())
      .delete(`/api/v1/delivery/orders/${orderId}/tracking-token`)
      .set("Authorization", `Bearer ${ownerA}`)
      .expect(200);

    await request(app.getHttpServer()).get(`/api/v1/track/${trackingToken}`).expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/track/${trackingToken}/media/${orderedImageId}`)
      .expect(404);

    // 6. Verify append-only immutability on shipment_events under velnora_app role
    await expect(
      appDb.$executeRawUnsafe(`DELETE FROM shipment_events WHERE shipment_id = '${parcel1Id}'`),
    ).rejects.toThrow();
  });
});
