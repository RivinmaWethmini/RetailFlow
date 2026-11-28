import { PrismaClient } from "@prisma/client";

/**
 * Deterministic development seed for Velnora Phase 3.1.
 * Creates TWO completely independent businesses (Lanka Linen Co. & Kandy Craft Studio)
 * with separate roles, memberships, sessions, and audit logs so multi-tenant RLS
 * isolation can be tested reproducibly.
 *
 * Uses DIRECT_DATABASE_URL (owner role) and sets app.current_tenant_id per transaction
 * so FORCE ROW LEVEL SECURITY is respected even during seeding!
 */
const prisma = new PrismaClient({
  datasources: {
    db: {
      url: process.env.DIRECT_DATABASE_URL ?? process.env.DATABASE_URL,
    },
  },
});

export const SEED_IDS = {
  tenantA: "11111111-1111-4111-8111-111111111111",
  tenantB: "22222222-2222-4222-8222-222222222222",
  userOwnerA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
  userCashierA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
  userOwnerB: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
  roleOwnerA: "a1000000-0000-4000-8000-000000000001",
  roleCashierA: "a1000000-0000-4000-8000-000000000002",
  roleOwnerB: "b2000000-0000-4000-8000-000000000001",
  membershipOwnerA: "a2000000-0000-4000-8000-000000000001",
  membershipCashierA: "a2000000-0000-4000-8000-000000000002",
  membershipOwnerB: "b3000000-0000-4000-8000-000000000001",
  auditA: "a3000000-0000-4000-8000-000000000001",
  auditB: "b4000000-0000-4000-8000-000000000001",
} as const;

const PERMISSIONS = [
  { id: "d0000001-0000-4000-8000-000000000001", code: "pos.checkout", module: "pos", description: "Complete point-of-sale transactions" },
  { id: "d0000002-0000-4000-8000-000000000002", code: "inventory.manage", module: "inventory", description: "Adjust stock and receive purchase orders" },
  { id: "d0000003-0000-4000-8000-000000000003", code: "orders.manage", module: "orders", description: "Create and update orders across channels" },
  { id: "d0000004-0000-4000-8000-000000000004", code: "finance.read", module: "finance", description: "View profit margins, expenses and reports" },
  { id: "d0000005-0000-4000-8000-000000000005", code: "tenant.admin", module: "tenants", description: "Manage users, roles and business settings" },
  { id: "d0000006-0000-4000-8000-000000000006", code: "intelligence.read", module: "intelligence", description: "Query Velnora Intelligence analytics" },
] as const;

// Deterministic placeholder hashes (NOT real passwords; Phase 3.2 will use Argon2id)
const PLACEHOLDER_HASH = "$placeholder$not_for_login_phase_3_1_only";

async function seedTenant(params: {
  tenantId: string;
  slug: string;
  name: string;
  ownerUserId: string;
  ownerRoleId: string;
  ownerMembershipId: string;
  auditId: string;
  cashier?: { userId: string; roleId: string; membershipId: string };
}) {
  await prisma.tenant.upsert({
    where: { id: params.tenantId },
    update: { name: params.name },
    create: {
      id: params.tenantId,
      slug: params.slug,
      name: params.name,
      currency: "LKR",
      locale: "en-LK",
    },
  });

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${params.tenantId}, true)`;

    await tx.role.upsert({
      where: { id: params.ownerRoleId },
      update: {},
      create: {
        id: params.ownerRoleId,
        tenantId: params.tenantId,
        code: "owner",
        name: "Business Owner",
        description: "Full access to this business workspace",
        isSystem: true,
      },
    });

    for (const perm of PERMISSIONS) {
      await tx.rolePermission.upsert({
        where: {
          tenantId_roleId_permissionId: {
            tenantId: params.tenantId,
            roleId: params.ownerRoleId,
            permissionId: perm.id,
          },
        },
        update: {},
        create: {
          tenantId: params.tenantId,
          roleId: params.ownerRoleId,
          permissionId: perm.id,
        },
      });
    }

    await tx.tenantMembership.upsert({
      where: { id: params.ownerMembershipId },
      update: {},
      create: {
        id: params.ownerMembershipId,
        tenantId: params.tenantId,
        userId: params.ownerUserId,
        roleId: params.ownerRoleId,
        status: "ACTIVE",
      },
    });

    if (params.cashier) {
      await tx.role.upsert({
        where: { id: params.cashier.roleId },
        update: {},
        create: {
          id: params.cashier.roleId,
          tenantId: params.tenantId,
          code: "cashier",
          name: "Cashier",
          description: "Counter checkout and basic order lookup",
          isSystem: true,
        },
      });
      await tx.rolePermission.upsert({
        where: {
          tenantId_roleId_permissionId: {
            tenantId: params.tenantId,
            roleId: params.cashier.roleId,
            permissionId: PERMISSIONS[0].id,
          },
        },
        update: {},
        create: {
          tenantId: params.tenantId,
          roleId: params.cashier.roleId,
          permissionId: PERMISSIONS[0].id,
        },
      });
      await tx.tenantMembership.upsert({
        where: { id: params.cashier.membershipId },
        update: {},
        create: {
          id: params.cashier.membershipId,
          tenantId: params.tenantId,
          userId: params.cashier.userId,
          roleId: params.cashier.roleId,
          status: "ACTIVE",
        },
      });
    }

    await tx.auditLog.upsert({
      where: { id: params.auditId },
      update: {},
      create: {
        id: params.auditId,
        tenantId: params.tenantId,
        actorUserId: params.ownerUserId,
        action: "tenant.seeded",
        resourceType: "tenant",
        resourceId: params.tenantId,
        requestId: "seed-deterministic",
        metadata: { slug: params.slug },
      },
    });
  });
}

async function main() {
  for (const perm of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { code: perm.code },
      update: { description: perm.description },
      create: perm,
    });
  }

  const users = [
    { id: SEED_IDS.userOwnerA, email: "nimali@lankalinen.example", fullName: "Nimali Perera" },
    { id: SEED_IDS.userCashierA, email: "kasun@lankalinen.example", fullName: "Kasun Fernando" },
    { id: SEED_IDS.userOwnerB, email: "dilani@kandycraft.example", fullName: "Dilani Silva" },
  ];

  for (const u of users) {
    await prisma.user.upsert({
      where: { id: u.id },
      update: { fullName: u.fullName },
      create: { ...u, passwordHash: PLACEHOLDER_HASH },
    });
  }

  await seedTenant({
    tenantId: SEED_IDS.tenantA,
    slug: "lanka-linen",
    name: "Lanka Linen Co.",
    ownerUserId: SEED_IDS.userOwnerA,
    ownerRoleId: SEED_IDS.roleOwnerA,
    ownerMembershipId: SEED_IDS.membershipOwnerA,
    auditId: SEED_IDS.auditA,
    cashier: {
      userId: SEED_IDS.userCashierA,
      roleId: SEED_IDS.roleCashierA,
      membershipId: SEED_IDS.membershipCashierA,
    },
  });

  await seedTenant({
    tenantId: SEED_IDS.tenantB,
    slug: "kandy-craft",
    name: "Kandy Craft Studio",
    ownerUserId: SEED_IDS.userOwnerB,
    ownerRoleId: SEED_IDS.roleOwnerB,
    ownerMembershipId: SEED_IDS.membershipOwnerB,
    auditId: SEED_IDS.auditB,
  });

  console.log("Seeded 2 isolated Velnora tenants: Lanka Linen Co. & Kandy Craft Studio");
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
