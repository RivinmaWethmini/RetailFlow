import { PrismaClient } from "@prisma/client";
import { Algorithm, hash } from "@node-rs/argon2";
import { DEFAULT_ROLES, PERMISSION_DEFINITIONS } from "../src/modules/auth/permissions.registry";

/**
 * Deterministic development seed for Velnora Phase 3.2 (FICTIONAL DEV DATA ONLY).
 * Seeds TWO independent businesses (Lanka Linen Co. & Kandy Craft Studio) with:
 *  - All 22 canonical permissions
 *  - All 4 default roles (Owner, Manager, Staff, Cashier) per tenant
 *  - Owner, Manager, Staff, Cashier accounts in Tenant A
 *  - Owner in Tenant B, PLUS Tenant A's Owner as Manager in Tenant B (multi-tenant switching)
 *  - A suspended membership in Tenant B (inactive membership rejection test)
 */
const prisma = new PrismaClient({
  datasources: {
    db: {
      url: process.env.DIRECT_DATABASE_URL ?? process.env.DATABASE_URL,
    },
  },
});

export const SEED_DEV_PASSWORD = "VelnoraDev#2026";

export const SEED_IDS = {
  tenantA: "11111111-1111-4111-8111-111111111111",
  tenantB: "22222222-2222-4222-8222-222222222222",
  userOwnerA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
  userCashierA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
  userManagerA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3",
  userStaffA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4",
  userOwnerB: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
  userSuspendedB: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2",
  roleOwnerA: "a1000000-0000-4000-8000-000000000001",
  roleCashierA: "a1000000-0000-4000-8000-000000000002",
  roleManagerA: "a1000000-0000-4000-8000-000000000003",
  roleStaffA: "a1000000-0000-4000-8000-000000000004",
  roleOwnerB: "b2000000-0000-4000-8000-000000000001",
  roleCashierB: "b2000000-0000-4000-8000-000000000002",
  roleManagerB: "b2000000-0000-4000-8000-000000000003",
  roleStaffB: "b2000000-0000-4000-8000-000000000004",
  membershipOwnerA: "a2000000-0000-4000-8000-000000000001",
  membershipCashierA: "a2000000-0000-4000-8000-000000000002",
  membershipManagerA: "a2000000-0000-4000-8000-000000000003",
  membershipStaffA: "a2000000-0000-4000-8000-000000000004",
  membershipOwnerB: "b3000000-0000-4000-8000-000000000001",
  membershipOwnerAInB: "b3000000-0000-4000-8000-000000000002",
  membershipSuspendedB: "b3000000-0000-4000-8000-000000000003",
  auditA: "a3000000-0000-4000-8000-000000000001",
  auditB: "b4000000-0000-4000-8000-000000000001",
} as const;

async function seedTenantRolesAndMembers(params: {
  tenantId: string;
  slug: string;
  name: string;
  category: string;
  roleIds: Record<"owner" | "manager" | "staff" | "cashier", string>;
  members: Array<{ id: string; userId: string; role: "owner" | "manager" | "staff" | "cashier"; status: "ACTIVE" | "SUSPENDED" }>;
  auditId: string;
  actorUserId: string;
}) {
  const permByCode = new Map(PERMISSION_DEFINITIONS.map((p) => [p.code, p.id]));

  await prisma.tenant.upsert({
    where: { id: params.tenantId },
    update: { name: params.name, category: params.category },
    create: {
      id: params.tenantId,
      slug: params.slug,
      name: params.name,
      category: params.category,
      country: "LK",
      currency: "LKR",
      timezone: "Asia/Colombo",
      locale: "en-LK",
      termsAcceptedAt: new Date("2026-11-28T00:00:00Z"),
    },
  });

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${params.tenantId}, true)`;

    for (const def of DEFAULT_ROLES) {
      const roleId = params.roleIds[def.code];
      await tx.role.upsert({
        where: { id: roleId },
        update: { name: def.name, description: def.description },
        create: {
          id: roleId,
          tenantId: params.tenantId,
          code: def.code,
          name: def.name,
          description: def.description,
          isSystem: true,
        },
      });

      for (const permCode of def.permissions) {
        const permissionId = permByCode.get(permCode)!;
        await tx.rolePermission.upsert({
          where: {
            tenantId_roleId_permissionId: {
              tenantId: params.tenantId,
              roleId,
              permissionId,
            },
          },
          update: {},
          create: {
            tenantId: params.tenantId,
            roleId,
            permissionId,
          },
        });
      }
    }

    for (const m of params.members) {
      await tx.tenantMembership.upsert({
        where: { id: m.id },
        update: { roleId: params.roleIds[m.role], status: m.status },
        create: {
          id: m.id,
          tenantId: params.tenantId,
          userId: m.userId,
          roleId: params.roleIds[m.role],
          status: m.status,
        },
      });
    }

    await tx.auditLog.upsert({
      where: { id: params.auditId },
      update: {},
      create: {
        id: params.auditId,
        tenantId: params.tenantId,
        actorUserId: params.actorUserId,
        action: "tenant.seeded",
        outcome: "SUCCESS",
        resourceType: "tenant",
        resourceId: params.tenantId,
        requestId: "seed-deterministic",
        metadata: { slug: params.slug, fictional: true },
      },
    });
  });
}

async function main() {
  for (const perm of PERMISSION_DEFINITIONS) {
    await prisma.permission.upsert({
      where: { code: perm.code },
      update: { module: perm.module, description: perm.description },
      create: { id: perm.id, code: perm.code, module: perm.module, description: perm.description },
    });
  }

  const devHash = await hash(SEED_DEV_PASSWORD, {
    algorithm: Algorithm.Argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });

  const users = [
    { id: SEED_IDS.userOwnerA, email: "nimali@lankalinen.example", fullName: "Nimali Perera" },
    { id: SEED_IDS.userManagerA, email: "ravindu@lankalinen.example", fullName: "Ravindu Jayawardena" },
    { id: SEED_IDS.userStaffA, email: "sanduni@lankalinen.example", fullName: "Sanduni Wickrama" },
    { id: SEED_IDS.userCashierA, email: "kasun@lankalinen.example", fullName: "Kasun Fernando" },
    { id: SEED_IDS.userOwnerB, email: "dilani@kandycraft.example", fullName: "Dilani Silva" },
    { id: SEED_IDS.userSuspendedB, email: "suspended@kandycraft.example", fullName: "Suspended Demo User" },
  ];

  for (const u of users) {
    await prisma.user.upsert({
      where: { id: u.id },
      update: { fullName: u.fullName, passwordHash: devHash },
      create: { ...u, passwordHash: devHash },
    });
  }

  await seedTenantRolesAndMembers({
    tenantId: SEED_IDS.tenantA,
    slug: "lanka-linen",
    name: "Lanka Linen Co.",
    category: "clothing",
    roleIds: {
      owner: SEED_IDS.roleOwnerA,
      manager: SEED_IDS.roleManagerA,
      staff: SEED_IDS.roleStaffA,
      cashier: SEED_IDS.roleCashierA,
    },
    members: [
      { id: SEED_IDS.membershipOwnerA, userId: SEED_IDS.userOwnerA, role: "owner", status: "ACTIVE" },
      { id: SEED_IDS.membershipManagerA, userId: SEED_IDS.userManagerA, role: "manager", status: "ACTIVE" },
      { id: SEED_IDS.membershipStaffA, userId: SEED_IDS.userStaffA, role: "staff", status: "ACTIVE" },
      { id: SEED_IDS.membershipCashierA, userId: SEED_IDS.userCashierA, role: "cashier", status: "ACTIVE" },
    ],
    auditId: SEED_IDS.auditA,
    actorUserId: SEED_IDS.userOwnerA,
  });

  await seedTenantRolesAndMembers({
    tenantId: SEED_IDS.tenantB,
    slug: "kandy-craft",
    name: "Kandy Craft Studio",
    category: "retail",
    roleIds: {
      owner: SEED_IDS.roleOwnerB,
      manager: SEED_IDS.roleManagerB,
      staff: SEED_IDS.roleStaffB,
      cashier: SEED_IDS.roleCashierB,
    },
    members: [
      { id: SEED_IDS.membershipOwnerB, userId: SEED_IDS.userOwnerB, role: "owner", status: "ACTIVE" },
      { id: SEED_IDS.membershipOwnerAInB, userId: SEED_IDS.userOwnerA, role: "manager", status: "ACTIVE" },
      { id: SEED_IDS.membershipSuspendedB, userId: SEED_IDS.userSuspendedB, role: "cashier", status: "SUSPENDED" },
    ],
    auditId: SEED_IDS.auditB,
    actorUserId: SEED_IDS.userOwnerB,
  });

  console.log("Seeded 2 isolated Velnora tenants with 4 roles & 22 permissions: Lanka Linen Co. & Kandy Craft Studio");
}

if (require.main === module) {
  main()
    .catch((err) => {
      console.error("Seed failed:", err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
