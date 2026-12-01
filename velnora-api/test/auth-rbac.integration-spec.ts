import { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";
import { SEED_DEV_PASSWORD, SEED_IDS } from "../prisma/seed";

function extractCookies(setCookieHeader: string[] | string | undefined): Record<string, string> {
  const arr = Array.isArray(setCookieHeader) ? setCookieHeader : setCookieHeader ? [setCookieHeader] : [];
  const out: Record<string, string> = {};
  for (const raw of arr) {
    const [pair] = raw.split(";");
    const eq = pair.indexOf("=");
    if (eq > 0) out[pair.slice(0, eq).trim()] = pair.slice(eq + 1).trim();
  }
  return out;
}

function cookieHeader(cookies: Record<string, string>) {
  return Object.entries(cookies)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

/**
 * Full Live PostgreSQL Phase 3.2 Integration & E2E Security Suite:
 * Covers Authentication, Atomic Registration, Refresh Rotation, Concurrent Refresh,
 * Replay Detection, Logout/Revocation, Password Change, Tenant Switching,
 * RBAC Matrix (Owner, Manager, Staff, Cashier), Last-Owner Protection,
 * Privilege-Escalation Prevention, and Audit Log Immutability.
 */
describe("Phase 3.2 Auth, Sessions, Tenant Isolation & RBAC (Live PostgreSQL)", () => {
  const runtimeUrl =
    process.env.DATABASE_URL ??
    "postgresql://velnora_app:velnora_app_local_dev@localhost:5432/velnora?schema=public";
  const ownerUrl =
    process.env.DIRECT_DATABASE_URL ??
    "postgresql://velnora_owner:velnora_owner_local_dev@localhost:5432/velnora?schema=public";

  let app: INestApplication;
  const appDb = new PrismaClient({ datasources: { db: { url: runtimeUrl } } });
  const ownerDb = new PrismaClient({ datasources: { db: { url: ownerUrl } } });

  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    process.env.DATABASE_URL = runtimeUrl;
    process.env.CORS_ORIGINS = "http://localhost:3000";
    process.env.JWT_ACCESS_SECRET = "integration_test_jwt_secret_key_at_least_32_chars";
    process.env.RATE_LIMIT_MAX = "500";
    process.env.AUTH_RATE_LIMIT_MAX = "500";

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await appDb.$disconnect();
    await ownerDb.$disconnect();
  });

  async function loginAs(email: string, password = SEED_DEV_PASSWORD) {
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/login")
      .set("Origin", "http://localhost:3000")
      .send({ email, password });
    return {
      res,
      cookies: extractCookies(res.headers["set-cookie"]),
      accessToken: res.body?.data?.accessToken as string | undefined,
      csrfToken: res.body?.data?.csrfToken as string | undefined,
    };
  }

  /* ---------------------------------------------- 1. Registration & Atomicity */
  it("registers a new business atomically with Owner role, HttpOnly cookie, audit log, and no sensitive leaks", async () => {
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .set("Origin", "http://localhost:3000")
      .send({
        businessName: "Ceylon Loom Apparel",
        fullName: "Amaya Perera",
        email: "  Amaya@CeylonLoom.EXAMPLE  ",
        password: "StrongPass#2026",
        passwordConfirm: "StrongPass#2026",
        category: "clothing",
        country: "LK",
        currency: "LKR",
        timezone: "Asia/Colombo",
        acceptTerms: true,
      })
      .expect(201);

    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe("amaya@ceylonloom.example");
    expect(res.body.data.role.code).toBe("owner");
    expect(res.body.data.permissions.length).toBe(22);
    expect(JSON.stringify(res.body)).not.toContain("passwordHash");
    expect(JSON.stringify(res.body)).not.toContain("argon2id");

    const rawSetCookie = res.headers["set-cookie"];
    const setCookies: string[] = Array.isArray(rawSetCookie) ? rawSetCookie : rawSetCookie ? [rawSetCookie] : [];
    const refreshRaw = setCookies.find((c) => c.startsWith("velnora_refresh="));
    expect(refreshRaw).toContain("HttpOnly");
    expect(refreshRaw).toContain("SameSite=Lax");
    expect(refreshRaw).toContain("Path=/api/v1/auth");

    // Duplicate email rejected with 409 — no duplicate global user AND no orphan tenant (atomic rollback)
    await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send({
        businessName: "Duplicate Attempt",
        fullName: "Another Person",
        email: "amaya@ceylonloom.example",
        password: "StrongPass#2026",
        passwordConfirm: "StrongPass#2026",
        acceptTerms: true,
      })
      .expect(409);

    const rolledBackTenant = await ownerDb.tenant.findFirst({ where: { name: "Duplicate Attempt" } });
    expect(rolledBackTenant).toBeNull();

    // Audit log created inside the new tenant
    const audits = await request(app.getHttpServer())
      .get("/api/v1/tenants/current/audit-logs")
      .set("Authorization", `Bearer ${res.body.data.accessToken}`)
      .expect(200);
    expect(audits.body.data.some((a: { action: string }) => a.action === "auth.registered")).toBe(true);
  });

  it("rejects mismatched password confirmation without creating orphan tenant or user", async () => {
    await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send({
        businessName: "Orphan Test Shop",
        fullName: "Test Owner",
        email: "orphan@testshop.example",
        password: "StrongPass#2026",
        passwordConfirm: "DifferentPass#2026",
        acceptTerms: true,
      })
      .expect(400);

    const orphanUser = await ownerDb.user.findUnique({ where: { email: "orphan@testshop.example" } });
    expect(orphanUser).toBeNull();
  });

  /* ---------------------------------------------- 2. Login, CSRF & Rotation */
  it("handles valid login, invalid login, and suspended membership denial", async () => {
    const ok = await loginAs("nimali@lankalinen.example");
    expect(ok.res.status).toBe(200);
    expect(ok.res.body.data.activeTenant.id).toBe(SEED_IDS.tenantA);

    // Invalid password -> generic 401
    const badPw = await loginAs("nimali@lankalinen.example", "WrongPass#999");
    expect(badPw.res.status).toBe(401);
    expect(badPw.res.body.error.message).toBe("Invalid email or password");

    // Unknown email -> identical generic 401 (no user enumeration)
    const badEmail = await loginAs("nobody@nowhere.example", "WrongPass#999");
    expect(badEmail.res.status).toBe(401);
    expect(badEmail.res.body.error.message).toBe("Invalid email or password");

    // Suspended membership -> 403
    const suspended = await loginAs("suspended@kandycraft.example");
    expect(suspended.res.status).toBe(403);
  });

  it("enforces CSRF protection on /auth/refresh and rotates refresh tokens atomically", async () => {
    const { cookies, csrfToken } = await loginAs("nimali@lankalinen.example");

    // Missing CSRF header -> 403
    await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", cookieHeader(cookies))
      .expect(403);

    // Invalid Origin -> 403
    await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", "https://evil.example")
      .set("Cookie", cookieHeader(cookies))
      .set("X-CSRF-Token", csrfToken!)
      .expect(403);

    // Valid refresh -> 200 with rotated refresh token
    const rotated = await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", cookieHeader(cookies))
      .set("X-CSRF-Token", csrfToken!)
      .expect(200);

    const nextCookies = extractCookies(rotated.headers["set-cookie"]);
    expect(nextCookies.velnora_refresh).toBeDefined();
    expect(nextCookies.velnora_refresh).not.toBe(cookies.velnora_refresh);

    // Sequential replay of OLD refresh token -> 401 AND revokes the ENTIRE family (including nextCookies!)
    await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", cookieHeader(cookies))
      .set("X-CSRF-Token", csrfToken!)
      .expect(401);

    // Even the previously rotated successor token is now revoked!
    await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", cookieHeader(nextCookies))
      .set("X-CSRF-Token", nextCookies.velnora_csrf)
      .expect(401);
  });

  it("handles concurrent refresh requests without creating multiple valid token chains", async () => {
    const { cookies, csrfToken } = await loginAs("ravindu@lankalinen.example");

    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post("/api/v1/auth/refresh")
        .set("Origin", "http://localhost:3000")
        .set("Cookie", cookieHeader(cookies))
        .set("X-CSRF-Token", csrfToken!),
      request(app.getHttpServer())
        .post("/api/v1/auth/refresh")
        .set("Origin", "http://localhost:3000")
        .set("Cookie", cookieHeader(cookies))
        .set("X-CSRF-Token", csrfToken!),
    ]);

    const statuses = [r1.status, r2.status].sort();
    // Exactly one succeeds (200); the second either hits FOR UPDATE NOWAIT contention (409) or sees rotated (401)
    expect(statuses.filter((s) => s === 200)).toHaveLength(1);
    expect([401, 409]).toContain(statuses[1]);
  });

  it("rejects expired refresh tokens cleanly", async () => {
    const { cookies, csrfToken, res } = await loginAs("sanduni@lankalinen.example");
    const sessionId = res.body.data.sessionId as string;

    await ownerDb.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${SEED_IDS.tenantA}, true)`;
      await tx.refreshTokenSession.update({
        where: { id: sessionId },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });
    });

    await request(app.getHttpServer())
      .post("/api/v1/auth/refresh")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", cookieHeader(cookies))
      .set("X-CSRF-Token", csrfToken!)
      .expect(401);
  });

  it("immediately invalidates access tokens on logout and password change", async () => {
    // Register a fresh throwaway user for password-change test so seeded users stay clean
    const reg = await request(app.getHttpServer())
      .post("/api/v1/auth/register")
      .send({
        businessName: "Password Test Biz",
        fullName: "Pw User",
        email: "pwtest@velnora.example",
        password: "InitialPass#2026",
        passwordConfirm: "InitialPass#2026",
        acceptTerms: true,
      })
      .expect(201);

    const oldToken = reg.body.data.accessToken as string;

    const changed = await request(app.getHttpServer())
      .post("/api/v1/auth/change-password")
      .set("Authorization", `Bearer ${oldToken}`)
      .send({
        currentPassword: "InitialPass#2026",
        newPassword: "UpdatedPass#2027",
        newPasswordConfirm: "UpdatedPass#2027",
      })
      .expect(200);

    // Old access token is rejected immediately due to token_version increment & session revocation
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${oldToken}`)
      .expect(401);

    // New access token works
    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${changed.body.data.accessToken}`)
      .expect(200);

    // Logout revokes session and invalidates token
    const cookies = extractCookies(changed.headers["set-cookie"]);
    await request(app.getHttpServer())
      .post("/api/v1/auth/logout")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", cookieHeader(cookies))
      .set("X-CSRF-Token", cookies.velnora_csrf)
      .expect(200);

    await request(app.getHttpServer())
      .get("/api/v1/auth/me")
      .set("Authorization", `Bearer ${changed.body.data.accessToken}`)
      .expect(401);
  });

  /* ------------------------------------------- 3. Tenant Switching & RBAC */
  it("validates tenant switching against active memberships and updates role/permissions", async () => {
    // Nimali is Owner in Tenant A AND Manager in Tenant B
    const ownerA = await loginAs("nimali@lankalinen.example");
    expect(ownerA.res.body.data.role.code).toBe("owner");

    const switched = await request(app.getHttpServer())
      .post("/api/v1/auth/switch-tenant")
      .set("Authorization", `Bearer ${ownerA.accessToken}`)
      .send({ tenantId: SEED_IDS.tenantB })
      .expect(200);

    expect(switched.body.data.activeTenant.id).toBe(SEED_IDS.tenantB);
    expect(switched.body.data.role.code).toBe("manager");
    // As Manager in Tenant B, Nimali CANNOT modify Tenant B settings (no privilege escalation!)
    await request(app.getHttpServer())
      .patch("/api/v1/tenants/current")
      .set("Authorization", `Bearer ${switched.body.data.accessToken}`)
      .send({ name: "Hijacked" })
      .expect(403);

    // Kasun (Cashier in Tenant A ONLY) cannot switch to Tenant B
    const cashierA = await loginAs("kasun@lankalinen.example");
    await request(app.getHttpServer())
      .post("/api/v1/auth/switch-tenant")
      .set("Authorization", `Bearer ${cashierA.accessToken}`)
      .send({ tenantId: SEED_IDS.tenantB })
      .expect(403);
  });

  it("enforces full RBAC matrix across Owner, Manager, Staff, Cashier + last-owner protection", async () => {
    const owner = await loginAs("nimali@lankalinen.example");
    const manager = await loginAs("ravindu@lankalinen.example");
    const staff = await loginAs("sanduni@lankalinen.example");
    const cashier = await loginAs("kasun@lankalinen.example");

    // Finance summary (requires finance.read): Owner & Manager 200; Staff & Cashier 403
    await request(app.getHttpServer()).get("/api/v1/finance/summary").set("Authorization", `Bearer ${owner.accessToken}`).expect(200);
    await request(app.getHttpServer()).get("/api/v1/finance/summary").set("Authorization", `Bearer ${manager.accessToken}`).expect(200);
    await request(app.getHttpServer()).get("/api/v1/finance/summary").set("Authorization", `Bearer ${staff.accessToken}`).expect(403);
    await request(app.getHttpServer()).get("/api/v1/finance/summary").set("Authorization", `Bearer ${cashier.accessToken}`).expect(403);

    // Business settings update (requires settings.manage): Owner 200; Manager/Staff/Cashier 403
    await request(app.getHttpServer()).patch("/api/v1/tenants/current").set("Authorization", `Bearer ${owner.accessToken}`).send({ taxRate: 8 }).expect(200);
    await request(app.getHttpServer()).patch("/api/v1/tenants/current").set("Authorization", `Bearer ${manager.accessToken}`).send({ taxRate: 12 }).expect(403);
    await request(app.getHttpServer()).patch("/api/v1/tenants/current").set("Authorization", `Bearer ${staff.accessToken}`).send({ taxRate: 12 }).expect(403);
    await request(app.getHttpServer()).patch("/api/v1/tenants/current").set("Authorization", `Bearer ${cashier.accessToken}`).send({ taxRate: 12 }).expect(403);
    // Restore default seeded taxRate=0 so subsequent suites are order-independent
    await request(app.getHttpServer()).patch("/api/v1/tenants/current").set("Authorization", `Bearer ${owner.accessToken}`).send({ taxRate: 0 }).expect(200);

    // Audit logs (requires audit.read): Owner 200; Manager 403
    await request(app.getHttpServer()).get("/api/v1/tenants/current/audit-logs").set("Authorization", `Bearer ${owner.accessToken}`).expect(200);
    await request(app.getHttpServer()).get("/api/v1/tenants/current/audit-logs").set("Authorization", `Bearer ${manager.accessToken}`).expect(403);

    // Last-owner protection: Owner cannot demote the sole active Owner of Tenant A
    await request(app.getHttpServer())
      .patch(`/api/v1/tenants/current/members/${SEED_IDS.membershipOwnerA}/role`)
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .send({ roleId: SEED_IDS.roleManagerA })
      .expect(400);

    // Cross-tenant role assignment via API is rejected (roleOwnerB belongs to Tenant B -> 404 under RLS)
    await request(app.getHttpServer())
      .patch(`/api/v1/tenants/current/members/${SEED_IDS.membershipCashierA}/role`)
      .set("Authorization", `Bearer ${owner.accessToken}`)
      .send({ roleId: SEED_IDS.roleOwnerB })
      .expect(404);
  });

  it("enforces audit_logs append-only immutability for the runtime velnora_app database role", async () => {
    await expect(
      appDb.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${SEED_IDS.tenantA}, true)`;
        return tx.auditLog.deleteMany({ where: { id: SEED_IDS.auditA } });
      }),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      appDb.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${SEED_IDS.tenantA}, true)`;
        return tx.auditLog.update({
          where: { id: SEED_IDS.auditA },
          data: { action: "tampered" },
        });
      }),
    ).rejects.toThrow(/permission denied/i);
  });
});
