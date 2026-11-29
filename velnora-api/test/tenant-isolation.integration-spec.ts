import { PrismaClient } from "@prisma/client";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { SEED_IDS } from "../prisma/seed";
import { AppModule } from "../src/app.module";
import { configureApp } from "../src/app.setup";

/**
 * Live PostgreSQL Multi-Tenant Isolation & RLS Integration Tests.
 *
 * Uses the restricted `velnora_app` runtime connection (DATABASE_URL) to prove:
 *  1. Runtime database role is NOT superuser and has `rolbypassrls = false`.
 *  2. Without transaction-local tenant context, RLS default-denies all rows (0 rows).
 *  3. Setting `SET LOCAL app.current_tenant_id = Tenant A` returns ONLY Tenant A rows.
 *  4. Setting `SET LOCAL app.current_tenant_id = Tenant B` returns ONLY Tenant B rows.
 *  5. Cross-tenant INSERT/UPDATE attempts inside Tenant A's transaction are rejected by PostgreSQL RLS.
 *  6. Composite tenant-scoped foreign keys prevent linking Tenant A's membership to Tenant B's role.
 *  7. Pooled consecutive transactions do NOT leak `app.current_tenant_id` after COMMIT/ROLLBACK.
 */
describe("PostgreSQL Multi-Tenant RLS Isolation (Live Integration)", () => {
  const runtimeUrl =
    process.env.DATABASE_URL ??
    "postgresql://velnora_app:velnora_app_local_dev@localhost:5432/velnora?schema=public";
  const ownerUrl =
    process.env.DIRECT_DATABASE_URL ??
    "postgresql://velnora_owner:velnora_owner_local_dev@localhost:5432/velnora?schema=public";

  const appClient = new PrismaClient({ datasources: { db: { url: runtimeUrl } } });
  const ownerClient = new PrismaClient({ datasources: { db: { url: ownerUrl } } });

  afterAll(async () => {
    await appClient.$disconnect();
    await ownerClient.$disconnect();
  });

  it("verifies database connectivity and confirms runtime role cannot bypass RLS", async () => {
    const [roleInfo] = await appClient.$queryRaw<
      { current_user: string; rolsuper: boolean; rolbypassrls: boolean }[]
    >`
      SELECT current_user, r.rolsuper, r.rolbypassrls
      FROM pg_roles r
      WHERE r.rolname = current_user
    `;

    expect(roleInfo.current_user).toBe("velnora_app");
    expect(roleInfo.rolsuper).toBe(false);
    expect(roleInfo.rolbypassrls).toBe(false);
  });

  it("default-denies access (0 rows) when no tenant context is set", async () => {
    const roles = await appClient.role.findMany();
    const memberships = await appClient.tenantMembership.findMany();
    const audits = await appClient.auditLog.findMany();

    expect(roles).toHaveLength(0);
    expect(memberships).toHaveLength(0);
    expect(audits).toHaveLength(0);
  });

  it("isolates reads strictly to the active transaction tenant (Tenant A vs Tenant B)", async () => {
    const tenantARoles = await appClient.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${SEED_IDS.tenantA}, true)`;
      return tx.role.findMany();
    });
    expect(tenantARoles.length).toBeGreaterThanOrEqual(2);
    expect(tenantARoles.every((r) => r.tenantId === SEED_IDS.tenantA)).toBe(true);

    const tenantBRoles = await appClient.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${SEED_IDS.tenantB}, true)`;
      return tx.role.findMany();
    });
    expect(tenantBRoles.length).toBeGreaterThanOrEqual(1);
    expect(tenantBRoles.every((r) => r.tenantId === SEED_IDS.tenantB)).toBe(true);

    // Explicitly querying Tenant B's audit log while scoped to Tenant A returns null
    const crossRead = await appClient.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${SEED_IDS.tenantA}, true)`;
      return tx.auditLog.findUnique({ where: { id: SEED_IDS.auditB } });
    });
    expect(crossRead).toBeNull();
  });

  it("does not leak tenant context across pooled connections after transaction completion", async () => {
    // Transaction 1 sets Tenant A locally
    await appClient.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${SEED_IDS.tenantA}, true)`;
      const count = await tx.auditLog.count();
      expect(count).toBeGreaterThanOrEqual(1);
    });

    // Subsequent query outside transaction sees 0 rows (context automatically cleared)
    const afterPoolReuse = await appClient.auditLog.findMany();
    expect(afterPoolReuse).toHaveLength(0);
  });

  it("blocks cross-tenant writes via PostgreSQL RLS WITH CHECK policy", async () => {
    await expect(
      appClient.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${SEED_IDS.tenantA}, true)`;
        // Attempt to insert an audit log claiming to belong to Tenant B
        return tx.auditLog.create({
          data: {
            id: randomUUID(),
            tenantId: SEED_IDS.tenantB,
            action: "malicious.cross_tenant_write",
            resourceType: "tenant",
          },
        });
      }),
    ).rejects.toThrow(/row-level security policy/i);
  });

  it("blocks cross-tenant foreign-key references via composite (tenant_id, role_id) constraint", async () => {
    await expect(
      ownerClient.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${SEED_IDS.tenantA}, true)`;
        // Try assigning Tenant B's role to a Tenant A membership
        return tx.tenantMembership.create({
          data: {
            id: randomUUID(),
            tenantId: SEED_IDS.tenantA,
            userId: SEED_IDS.userOwnerB,
            roleId: SEED_IDS.roleOwnerB, // belongs to Tenant B!
          },
        });
      }),
    ).rejects.toThrow(/foreign key constraint/i);
  });

  it("boots NestJS AppModule and passes live PostgreSQL /api/v1/health/ready probe", async () => {
    process.env.NODE_ENV = "test";
    process.env.DATABASE_URL = runtimeUrl;
    process.env.JWT_ACCESS_SECRET = "integration_test_jwt_secret_key_at_least_32_chars";
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    try {
      const res = await request(app.getHttpServer()).get("/api/v1/health/ready").expect(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe("ready");
      expect(res.body.data.checks.database.status).toBe("up");
    } finally {
      await app.close();
    }
  });
});
