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
  // Phase 3.3 deterministic dev seed IDs (strictly isolated per tenant)
  locMainA: "a5000000-0000-4000-8000-000000000001",
  locWarehouseA: "a5000000-0000-4000-8000-000000000002",
  locMainB: "b5000000-0000-4000-8000-000000000001",
  catTopsA: "a6000000-0000-4000-8000-000000000001",
  catCraftsB: "b6000000-0000-4000-8000-000000000001",
  supMillsA: "a7000000-0000-4000-8000-000000000001",
  supArtisanB: "b7000000-0000-4000-8000-000000000001",
  prodShirtA: "a8000000-0000-4000-8000-000000000001",
  prodCraftB: "b8000000-0000-4000-8000-000000000001",
  varShirtAM: "a9000000-0000-4000-8000-000000000001",
  varShirtAL: "a9000000-0000-4000-8000-000000000002",
  varCraftB1: "b9000000-0000-4000-8000-000000000001",
  balShirtAM: "aa000000-0000-4000-8000-000000000001",
  balShirtAL: "aa000000-0000-4000-8000-000000000002",
  balCraftB1: "ba000000-0000-4000-8000-000000000001",
  movShirtAM: "ab000000-0000-4000-8000-000000000001",
  movShirtAL: "ab000000-0000-4000-8000-000000000002",
  movCraftB1: "bb000000-0000-4000-8000-000000000001",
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

  // Phase 3.3 deterministic dev catalog, suppliers & inventory balances (strictly tenant-isolated)
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${SEED_IDS.tenantA}, true)`;

    await tx.inventoryLocation.upsert({
      where: { tenantId_code: { tenantId: SEED_IDS.tenantA, code: "MAIN" } },
      update: { name: "Colombo Flagship Store", isDefault: true, isActive: true },
      create: {
        id: SEED_IDS.locMainA,
        tenantId: SEED_IDS.tenantA,
        code: "MAIN",
        name: "Colombo Flagship Store",
        type: "STORE",
        address: "42 Galle Road, Colombo 03",
        isDefault: true,
        isActive: true,
      },
    });
    const locMainARow = await tx.inventoryLocation.findUniqueOrThrow({
      where: { tenantId_code: { tenantId: SEED_IDS.tenantA, code: "MAIN" } },
    });

    await tx.inventoryLocation.upsert({
      where: { tenantId_code: { tenantId: SEED_IDS.tenantA, code: "WH-01" } },
      update: { name: "Nugegoda Warehouse", isActive: true },
      create: {
        id: SEED_IDS.locWarehouseA,
        tenantId: SEED_IDS.tenantA,
        code: "WH-01",
        name: "Nugegoda Warehouse",
        type: "WAREHOUSE",
        address: "18 High Level Rd, Nugegoda",
        isDefault: false,
        isActive: true,
      },
    });

    await tx.productCategory.upsert({
      where: { tenantId_slug: { tenantId: SEED_IDS.tenantA, slug: "linen-shirts" } },
      update: { name: "Linen Shirts" },
      create: {
        id: SEED_IDS.catTopsA,
        tenantId: SEED_IDS.tenantA,
        name: "Linen Shirts",
        slug: "linen-shirts",
        description: "Breathable woven linen shirts and resort tops",
        sortOrder: 1,
      },
    });

    await tx.supplier.upsert({
      where: { tenantId_code: { tenantId: SEED_IDS.tenantA, code: "SUP-KWM" } },
      update: { name: "Kandy Weave Mills" },
      create: {
        id: SEED_IDS.supMillsA,
        tenantId: SEED_IDS.tenantA,
        code: "SUP-KWM",
        name: "Kandy Weave Mills",
        contactName: "Saman Rathnayake",
        email: "orders@kandyweavemills.example",
        phone: "+94 81 220 4100",
        paymentTermsDays: 30,
        leadTimeDays: 5,
      },
    });

    await tx.product.upsert({
      where: { tenantId_slug: { tenantId: SEED_IDS.tenantA, slug: "ceylon-linen-camp-shirt" } },
      update: { name: "Ceylon Linen Camp Shirt" },
      create: {
        id: SEED_IDS.prodShirtA,
        tenantId: SEED_IDS.tenantA,
        categoryId: SEED_IDS.catTopsA,
        supplierId: SEED_IDS.supMillsA,
        name: "Ceylon Linen Camp Shirt",
        slug: "ceylon-linen-camp-shirt",
        brand: "Lanka Linen",
        unit: "pcs",
        status: "ACTIVE",
        trackInventory: true,
      },
    });

    await tx.productVariant.upsert({
      where: { tenantId_sku: { tenantId: SEED_IDS.tenantA, sku: "LL-SHIRT-IVR-M" } },
      update: { sellingPrice: 6850, costPrice: 3400, reorderPoint: 8, reorderQuantity: 24 },
      create: {
        id: SEED_IDS.varShirtAM,
        tenantId: SEED_IDS.tenantA,
        productId: SEED_IDS.prodShirtA,
        sku: "LL-SHIRT-IVR-M",
        barcode: "8901234500011",
        name: "Ivory / Medium",
        optionValues: { color: "Ivory", size: "M" },
        costPrice: 3400,
        sellingPrice: 6850,
        reorderPoint: 8,
        reorderQuantity: 24,
      },
    });

    await tx.productVariant.upsert({
      where: { tenantId_sku: { tenantId: SEED_IDS.tenantA, sku: "LL-SHIRT-FOR-L" } },
      update: { sellingPrice: 6850, costPrice: 3400, reorderPoint: 8, reorderQuantity: 24 },
      create: {
        id: SEED_IDS.varShirtAL,
        tenantId: SEED_IDS.tenantA,
        productId: SEED_IDS.prodShirtA,
        sku: "LL-SHIRT-FOR-L",
        barcode: "8901234500028",
        name: "Forest / Large",
        optionValues: { color: "Forest", size: "L" },
        costPrice: 3400,
        sellingPrice: 6850,
        reorderPoint: 8,
        reorderQuantity: 24,
      },
    });

    await tx.inventoryBalance.upsert({
      where: { tenantId_variantId_locationId: { tenantId: SEED_IDS.tenantA, variantId: SEED_IDS.varShirtAM, locationId: locMainARow.id } },
      update: {},
      create: {
        id: SEED_IDS.balShirtAM,
        tenantId: SEED_IDS.tenantA,
        variantId: SEED_IDS.varShirtAM,
        locationId: locMainARow.id,
        onHand: 18,
        reserved: 0,
      },
    });

    await tx.inventoryBalance.upsert({
      where: { tenantId_variantId_locationId: { tenantId: SEED_IDS.tenantA, variantId: SEED_IDS.varShirtAL, locationId: locMainARow.id } },
      update: {},
      create: {
        id: SEED_IDS.balShirtAL,
        tenantId: SEED_IDS.tenantA,
        variantId: SEED_IDS.varShirtAL,
        locationId: locMainARow.id,
        onHand: 3, // Intentionally below reorderPoint=8 for low-stock alert testing
        reserved: 0,
      },
    });

    const existingMovA1 = await tx.stockMovement.findUnique({ where: { id: SEED_IDS.movShirtAM } });
    if (!existingMovA1) {
      await tx.stockMovement.create({
        data: {
          id: SEED_IDS.movShirtAM,
          tenantId: SEED_IDS.tenantA,
          variantId: SEED_IDS.varShirtAM,
          locationId: locMainARow.id,
          supplierId: SEED_IDS.supMillsA,
          movementType: "OPENING_BALANCE",
          quantityDelta: 18,
          balanceAfter: 18,
          unitCost: 3400,
          reason: "Initial dev seed opening stock",
          idempotencyKey: "seed-opening-ll-shirt-m",
          actorUserId: SEED_IDS.userOwnerA,
        },
      });
    }
    const existingMovA2 = await tx.stockMovement.findUnique({ where: { id: SEED_IDS.movShirtAL } });
    if (!existingMovA2) {
      await tx.stockMovement.create({
        data: {
          id: SEED_IDS.movShirtAL,
          tenantId: SEED_IDS.tenantA,
          variantId: SEED_IDS.varShirtAL,
          locationId: locMainARow.id,
          supplierId: SEED_IDS.supMillsA,
          movementType: "OPENING_BALANCE",
          quantityDelta: 3,
          balanceAfter: 3,
          unitCost: 3400,
          reason: "Initial dev seed opening stock",
          idempotencyKey: "seed-opening-ll-shirt-l",
          actorUserId: SEED_IDS.userOwnerA,
        },
      });
    }
  });

  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${SEED_IDS.tenantB}, true)`;

    await tx.inventoryLocation.upsert({
      where: { tenantId_code: { tenantId: SEED_IDS.tenantB, code: "MAIN" } },
      update: { name: "Kandy Studio Shop", isDefault: true, isActive: true },
      create: {
        id: SEED_IDS.locMainB,
        tenantId: SEED_IDS.tenantB,
        code: "MAIN",
        name: "Kandy Studio Shop",
        type: "STORE",
        isDefault: true,
        isActive: true,
      },
    });
    const locMainBRow = await tx.inventoryLocation.findUniqueOrThrow({
      where: { tenantId_code: { tenantId: SEED_IDS.tenantB, code: "MAIN" } },
    });

    await tx.productCategory.upsert({
      where: { tenantId_slug: { tenantId: SEED_IDS.tenantB, slug: "brass-ceramics" } },
      update: { name: "Brass & Ceramics" },
      create: {
        id: SEED_IDS.catCraftsB,
        tenantId: SEED_IDS.tenantB,
        name: "Brass & Ceramics",
        slug: "brass-ceramics",
        sortOrder: 1,
      },
    });

    await tx.supplier.upsert({
      where: { tenantId_code: { tenantId: SEED_IDS.tenantB, code: "SUP-KCA" } },
      update: { name: "Pilimatalawa Artisan Guild" },
      create: {
        id: SEED_IDS.supArtisanB,
        tenantId: SEED_IDS.tenantB,
        code: "SUP-KCA",
        name: "Pilimatalawa Artisan Guild",
        contactName: "Anura Bandara",
        email: "guild@pilimatalawa.example",
        paymentTermsDays: 14,
        leadTimeDays: 10,
      },
    });

    await tx.product.upsert({
      where: { tenantId_slug: { tenantId: SEED_IDS.tenantB, slug: "handcrafted-brass-lamp" } },
      update: { name: "Handcrafted Brass Lamp" },
      create: {
        id: SEED_IDS.prodCraftB,
        tenantId: SEED_IDS.tenantB,
        categoryId: SEED_IDS.catCraftsB,
        supplierId: SEED_IDS.supArtisanB,
        name: "Handcrafted Brass Lamp",
        slug: "handcrafted-brass-lamp",
        unit: "pcs",
        status: "ACTIVE",
        trackInventory: true,
      },
    });

    await tx.productVariant.upsert({
      where: { tenantId_sku: { tenantId: SEED_IDS.tenantB, sku: "KC-LAMP-STD" } },
      update: { sellingPrice: 9500, costPrice: 4800, reorderPoint: 4, reorderQuantity: 10 },
      create: {
        id: SEED_IDS.varCraftB1,
        tenantId: SEED_IDS.tenantB,
        productId: SEED_IDS.prodCraftB,
        sku: "KC-LAMP-STD",
        barcode: "8909876500019",
        name: "Antique Gold / 12in",
        costPrice: 4800,
        sellingPrice: 9500,
        reorderPoint: 4,
        reorderQuantity: 10,
      },
    });

    await tx.inventoryBalance.upsert({
      where: { tenantId_variantId_locationId: { tenantId: SEED_IDS.tenantB, variantId: SEED_IDS.varCraftB1, locationId: locMainBRow.id } },
      update: {},
      create: {
        id: SEED_IDS.balCraftB1,
        tenantId: SEED_IDS.tenantB,
        variantId: SEED_IDS.varCraftB1,
        locationId: locMainBRow.id,
        onHand: 10,
        reserved: 0,
      },
    });

    const existingMovB1 = await tx.stockMovement.findUnique({ where: { id: SEED_IDS.movCraftB1 } });
    if (!existingMovB1) {
      await tx.stockMovement.create({
        data: {
          id: SEED_IDS.movCraftB1,
          tenantId: SEED_IDS.tenantB,
          variantId: SEED_IDS.varCraftB1,
          locationId: locMainBRow.id,
          supplierId: SEED_IDS.supArtisanB,
          movementType: "OPENING_BALANCE",
          quantityDelta: 10,
          balanceAfter: 10,
          unitCost: 4800,
          reason: "Initial dev seed opening stock",
          idempotencyKey: "seed-opening-kc-lamp",
          actorUserId: SEED_IDS.userOwnerB,
        },
      });
    }
  });

  console.log("Seeded 2 isolated Velnora tenants with 4 roles, 22 permissions & Phase 3.3 catalog/inventory: Lanka Linen Co. & Kandy Craft Studio");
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
