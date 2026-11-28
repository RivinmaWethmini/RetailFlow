import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { PrismaService } from "../src/database/prisma.service";

describe("Velnora API Foundation (E2E)", () => {
  let app: INestApplication;
  const prismaMock = {
    $connect: jest.fn(),
    $disconnect: jest.fn(),
    ping: jest.fn().mockResolvedValue({ connected: true, latencyMs: 2 }),
  };

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    process.env.DATABASE_URL = "postgresql://velnora_app:local@localhost:5432/velnora?schema=public";
    process.env.CORS_ORIGINS = "http://localhost:3000";
    process.env.SWAGGER_ENABLED = "true";

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("GET /api/v1/health returns liveness envelope, security headers, and X-Request-Id", async () => {
    const res = await request(app.getHttpServer())
      .get("/api/v1/health")
      .set("X-Request-Id", "req-check-12345")
      .expect(200);

    expect(res.headers["x-request-id"]).toBe("req-check-12345");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe("ok");
    expect(res.body.data.service).toBe("velnora-api");
    expect(res.body.meta.apiVersion).toBe("v1");
  });

  it("GET /api/v1/health/ready reports 200 when database ping succeeds and 503 without leaking secrets when down", async () => {
    prismaMock.ping.mockResolvedValueOnce({ connected: true, latencyMs: 3 });
    const ok = await request(app.getHttpServer()).get("/api/v1/health/ready").expect(200);
    expect(ok.body.data.checks.database.status).toBe("up");

    prismaMock.ping.mockResolvedValueOnce({ connected: false, latencyMs: 5 });
    const down = await request(app.getHttpServer()).get("/api/v1/health/ready").expect(503);
    expect(down.body.success).toBe(false);
    expect(down.body.error.message).toBe("Database connectivity check failed");
    expect(JSON.stringify(down.body)).not.toContain("postgresql://");
  });

  it("POST /api/v1/health/validate accepts valid payloads and rejects unknown or invalid fields", async () => {
    const ok = await request(app.getHttpServer())
      .post("/api/v1/health/validate")
      .send({ businessName: "Lanka Linen Co.", contactEmail: "owner@lankalinen.example" })
      .expect(200);
    expect(ok.body.data.validated).toBe(true);

    // Reject mass-assignment extra field
    const extra = await request(app.getHttpServer())
      .post("/api/v1/health/validate")
      .send({
        businessName: "Lanka Linen Co.",
        contactEmail: "owner@lankalinen.example",
        tenantId: "injected-tenant",
      })
      .expect(400);
    expect(extra.body.success).toBe(false);
    expect(extra.body.error.code).toBe("VALIDATION_ERROR");

    // Reject invalid email
    const bad = await request(app.getHttpServer())
      .post("/api/v1/health/validate")
      .send({ businessName: "A", contactEmail: "not-an-email" })
      .expect(400);
    expect(bad.body.success).toBe(false);
    expect(Array.isArray(bad.body.error.details)).toBe(true);
  });

  it("returns safe 404 error envelope on unknown routes without stack traces", async () => {
    const res = await request(app.getHttpServer()).get("/api/v1/does-not-exist").expect(404);
    expect(res.body.success).toBe(false);
    expect(res.body.meta.requestId).toBeDefined();
    expect(res.body.stack).toBeUndefined();
    expect(res.body.error.stack).toBeUndefined();
  });

  it("exposes Swagger OpenAPI specification at /api/docs-json", async () => {
    const res = await request(app.getHttpServer()).get("/api/docs-json").expect(200);
    expect(res.body.info.title).toBe("Velnora API");
    expect(res.body.paths["/api/v1/health"]).toBeDefined();
  });
});
