import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { SEED_IDS } from "../prisma/seed";

/**
 * Repeatable showcase reset utility for the FICTIONAL Lanka Linen Co. boutique dataset.
 * SAFETY GUARANTEE:
 * - Strictly scoped to `SEED_IDS.tenantA` (Lanka Linen Co. fictional showcase tenant).
 * - NEVER touches other tenants, real customer businesses, or global permissions.
 * - Re-seeds the baseline tenant and re-populates showcase products, photos, sales, returns,
 *   and realistic multi-day sales timestamps through the live Velnora API.
 */
async function main() {
  const directUrl =
    process.env.DIRECT_DATABASE_URL ??
    "postgresql://velnora_owner:velnora_owner_local_dev@127.0.0.1:5439/velnora?schema=public";

  const prisma = new PrismaClient({ datasources: { db: { url: directUrl } } });
  const tenantId = SEED_IDS.tenantA;

  console.log(`Resetting ONLY fictional showcase tenant Lanka Linen Co. (${tenantId})...`);
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`;
      await tx.receiptToken.deleteMany({ where: { tenantId } });
      await tx.refund.deleteMany({ where: { tenantId } });
      await tx.salesReturnItem.deleteMany({ where: { tenantId } });
      await tx.salesReturn.deleteMany({ where: { tenantId } });
      await tx.payment.deleteMany({ where: { tenantId } });
      await tx.salesOrderItem.deleteMany({ where: { tenantId } });
      await tx.salesOrder.deleteMany({ where: { tenantId } });
      await tx.checkoutIdempotencyRecord.deleteMany({ where: { tenantId } });
      await tx.suspendedCart.deleteMany({ where: { tenantId } });
      await tx.cashMovement.deleteMany({ where: { tenantId } });
      await tx.cashierShift.deleteMany({ where: { tenantId } });
      await tx.stockMovement.deleteMany({ where: { tenantId } });
      await tx.inventoryBalance.deleteMany({ where: { tenantId } });
      await tx.productImage.deleteMany({ where: { tenantId } });
      await tx.productVariant.deleteMany({ where: { tenantId } });
      await tx.product.deleteMany({ where: { tenantId } });
      await tx.productCategory.deleteMany({ where: { tenantId } });
      await tx.supplier.deleteMany({ where: { tenantId } });
      await tx.tenant.update({
        where: { id: tenantId },
        data: {
          nextInvoiceSeq: 1,
          businessAddress: "42 Galle Road, Colombo 03, Sri Lanka",
          businessPhone: "+94 11 234 5678",
          receiptFooter: "Thank you for shopping at Lanka Linen Co. · Exchanges within 14 days with receipt.",
        },
      });
    });

    // Clean only the showcase tenant's private upload directory
    const tenantUploadDir = path.resolve(process.cwd(), "storage", "uploads", tenantId);
    if (fs.existsSync(tenantUploadDir)) {
      fs.rmSync(tenantUploadDir, { recursive: true, force: true });
    }
    console.log("✔ Cleared fictional showcase tenant records (all other tenants untouched).");

    // Re-seed baseline tenant A fixtures
    execSync("npx tsx prisma/seed.ts", { stdio: "inherit", env: { ...process.env, DIRECT_DATABASE_URL: directUrl } });

    // Re-populate showcase products, studio photos, sales, return & held cart via live API
    execSync("npx tsx scripts/populate-showcase-data.ts", { stdio: "inherit", env: process.env });

    // Spread earlier showcase orders across the last 5 days so the 7-day trend chart shows realistic history
    const orders = await prisma.salesOrder.findMany({
      where: { tenantId },
      orderBy: { createdAt: "asc" },
      select: { id: true, invoiceNumber: true },
    });
    const dayOffsets = [4, 4, 3, 2, 1, 0, 0, 0];
    const now = Date.now();
    for (let i = 0; i < orders.length && i < dayOffsets.length; i++) {
      const daysAgo = dayOffsets[i];
      if (daysAgo > 0) {
        const backdated = new Date(now - daysAgo * 86_400_000 - (i + 1) * 3_600_000);
        await prisma.salesOrder.update({
          where: { id: orders[i].id },
          data: { createdAt: backdated },
        });
      }
    }
    console.log("✔ Showcase reset complete with multi-day historical sales trend.");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Showcase reset failed:", err);
  process.exit(1);
});
