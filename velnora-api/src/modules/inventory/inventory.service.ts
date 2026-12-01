import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, StockMovementType } from "@prisma/client";
import { serializeCsv } from "../../common/utils/csv.util";
import { TenantDbService } from "../../database/tenant-db.service";
import { AuditService } from "../auth/services/audit.service";
import type { AuthContext } from "../auth/auth.types";
import {
  CreateLocationDto,
  CreateStockAdjustmentDto,
  CreateStockReceiptDto,
  ListBalancesQueryDto,
  ListMovementsQueryDto,
  UpdateLocationDto,
} from "./dto/inventory.dto";

interface LockedBalanceRow {
  id: string;
  on_hand: number;
  reserved: number;
}

@Injectable()
export class InventoryService {
  constructor(
    private readonly tenantDb: TenantDbService,
    private readonly audit: AuditService,
  ) {}

  /* --------------------------------------------------------------- Locations */
  async listLocations(auth: AuthContext) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      return tx.inventoryLocation.findMany({
        where: { tenantId: auth.tenantId },
        orderBy: [{ isDefault: "desc" }, { isActive: "desc" }, { name: "asc" }],
      });
    });
  }

  async createLocation(auth: AuthContext, dto: CreateLocationDto, requestId?: string) {
    try {
      return await this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
        if (dto.isDefault) {
          await tx.inventoryLocation.updateMany({
            where: { tenantId: auth.tenantId, isDefault: true },
            data: { isDefault: false },
          });
        }
        const created = await tx.inventoryLocation.create({
          data: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            code: dto.code,
            name: dto.name,
            type: dto.type ?? "STORE",
            address: dto.address?.trim() || null,
            isDefault: dto.isDefault ?? false,
          },
        });
        await this.audit.recordInTx(tx, {
          tenantId: auth.tenantId,
          actorUserId: auth.userId,
          action: "inventory.location_created",
          resourceType: "inventory_location",
          resourceId: created.id,
          requestId,
          metadata: { code: created.code, name: created.name },
        });
        return created;
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        throw new ConflictException(`Location code "${dto.code}" already exists in this business`);
      }
      throw err;
    }
  }

  async updateLocation(auth: AuthContext, id: string, dto: UpdateLocationDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const existing = await tx.inventoryLocation.findFirst({ where: { id, tenantId: auth.tenantId } });
      if (!existing) throw new NotFoundException("Inventory location not found");

      if (dto.isDefault) {
        await tx.inventoryLocation.updateMany({
          where: { tenantId: auth.tenantId, isDefault: true, id: { not: id } },
          data: { isDefault: false },
        });
      }

      const updated = await tx.inventoryLocation.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.type !== undefined ? { type: dto.type } : {}),
          ...(dto.address !== undefined ? { address: dto.address.trim() || null } : {}),
          ...(dto.isDefault !== undefined ? { isDefault: dto.isDefault } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "inventory.location_updated",
        resourceType: "inventory_location",
        resourceId: id,
        requestId,
        metadata: { fields: Object.keys(dto) },
      });

      return updated;
    });
  }

  /* ---------------------------------------------------------------- Balances */
  async listBalances(auth: AuthContext, query: ListBalancesQueryDto) {
    const canSeeCost = auth.permissions.includes("reports.profit");
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const search = query.search?.trim();
      const balances = await tx.inventoryBalance.findMany({
        where: {
          tenantId: auth.tenantId,
          ...(query.locationId ? { locationId: query.locationId } : {}),
          variant: {
            isActive: true,
            product: { status: { not: "ARCHIVED" } },
            ...(search
              ? {
                  OR: [
                    { sku: { contains: search, mode: "insensitive" } },
                    { barcode: { contains: search, mode: "insensitive" } },
                    { name: { contains: search, mode: "insensitive" } },
                    { product: { name: { contains: search, mode: "insensitive" } } },
                  ],
                }
              : {}),
          },
        },
        include: {
          location: { select: { id: true, code: true, name: true, type: true } },
          variant: {
            select: {
              id: true,
              sku: true,
              barcode: true,
              name: true,
              costPrice: true,
              sellingPrice: true,
              reorderPoint: true,
              reorderQuantity: true,
              product: {
                select: {
                  id: true,
                  name: true,
                  unit: true,
                  trackInventory: true,
                  category: { select: { id: true, name: true } },
                  supplier: { select: { id: true, code: true, name: true, leadTimeDays: true } },
                },
              },
            },
          },
        },
        orderBy: [{ onHand: "asc" }, { variant: { sku: "asc" } }],
      });

      const mapped = balances.map((b) => {
        const available = Math.max(b.onHand - b.reserved, 0);
        const isOutOfStock = b.variant.product.trackInventory && b.onHand === 0;
        const isLowStock = b.variant.product.trackInventory && b.onHand <= b.variant.reorderPoint;
        return {
          id: b.id,
          variantId: b.variantId,
          locationId: b.locationId,
          location: b.location,
          sku: b.variant.sku,
          barcode: b.variant.barcode,
          variantName: b.variant.name,
          productId: b.variant.product.id,
          productName: b.variant.product.name,
          categoryName: b.variant.product.category?.name ?? null,
          supplier: b.variant.product.supplier,
          unit: b.variant.product.unit,
          ...(canSeeCost ? { costPrice: Number(b.variant.costPrice) } : {}),
          sellingPrice: Number(b.variant.sellingPrice),
          reorderPoint: b.variant.reorderPoint,
          reorderQuantity: b.variant.reorderQuantity,
          onHand: b.onHand,
          reserved: b.reserved,
          available,
          ...(canSeeCost ? { stockValueCost: Number(b.variant.costPrice) * b.onHand } : {}),
          isLowStock,
          isOutOfStock,
          updatedAt: b.updatedAt,
        };
      });

      return query.lowStockOnly ? mapped.filter((m) => m.isLowStock) : mapped;
    });
  }

  /* --------------------------------------------------- Immutable Stock Ledger */
  async listMovements(auth: AuthContext, query: ListMovementsQueryDto) {
    const canSeeCost = auth.permissions.includes("reports.profit");
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const movements = await tx.stockMovement.findMany({
        where: {
          tenantId: auth.tenantId,
          ...(query.variantId ? { variantId: query.variantId } : {}),
          ...(query.locationId ? { locationId: query.locationId } : {}),
          ...(query.movementType ? { movementType: query.movementType } : {}),
        },
        include: {
          variant: { select: { id: true, sku: true, name: true, product: { select: { name: true } } } },
          location: { select: { id: true, code: true, name: true } },
          supplier: { select: { id: true, code: true, name: true } },
          actor: { select: { id: true, fullName: true, email: true } },
        },
        orderBy: { createdAt: "desc" },
        take: query.limit ?? 100,
      });

      return movements.map((m) => ({
        id: m.id,
        movementType: m.movementType,
        quantityDelta: m.quantityDelta,
        balanceAfter: m.balanceAfter,
        ...(canSeeCost ? { unitCost: m.unitCost !== null ? Number(m.unitCost) : null } : {}),
        referenceType: m.referenceType,
        referenceId: m.referenceId,
        reason: m.reason,
        variantId: m.variantId,
        sku: m.variant.sku,
        variantName: m.variant.name,
        productName: m.variant.product.name,
        location: m.location,
        supplier: m.supplier,
        actor: m.actor,
        createdAt: m.createdAt,
      }));
    });
  }

  /* ----------------------------------- Transaction-Safe Row-Locked Adjustment */
  private async lockOrCreateBalance(
    tx: Prisma.TransactionClient,
    tenantId: string,
    variantId: string,
    locationId: string,
  ): Promise<LockedBalanceRow> {
    // Ensure a row exists atomically without failing on concurrent inserts
    await tx.$executeRaw`
      INSERT INTO "inventory_balances" ("id", "tenant_id", "variant_id", "location_id", "on_hand", "reserved", "updated_at")
      VALUES (${randomUUID()}::uuid, ${tenantId}::uuid, ${variantId}::uuid, ${locationId}::uuid, 0, 0, NOW())
      ON CONFLICT ("tenant_id", "variant_id", "location_id") DO NOTHING
    `;

    const rows = await tx.$queryRaw<LockedBalanceRow[]>`
      SELECT "id", "on_hand", "reserved"
      FROM "inventory_balances"
      WHERE "tenant_id" = ${tenantId}::uuid
        AND "variant_id" = ${variantId}::uuid
        AND "location_id" = ${locationId}::uuid
      FOR UPDATE
    `;

    if (!rows[0]) {
      throw new NotFoundException("Unable to lock inventory balance row");
    }
    return rows[0];
  }

  async recordAdjustment(auth: AuthContext, dto: CreateStockAdjustmentDto, requestId?: string) {
    const isOutbound =
      dto.movementType === StockMovementType.ADJUSTMENT_OUT || dto.movementType === StockMovementType.DAMAGE;
    const delta = isOutbound ? -dto.quantity : dto.quantity;

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      // Idempotency replay protection
      if (dto.idempotencyKey?.trim()) {
        const existingMov = await tx.stockMovement.findFirst({
          where: { tenantId: auth.tenantId, idempotencyKey: dto.idempotencyKey.trim() },
        });
        if (existingMov) {
          return {
            movementId: existingMov.id,
            idempotentReplay: true,
            quantityDelta: existingMov.quantityDelta,
            balanceAfter: existingMov.balanceAfter,
          };
        }
      }

      const [variant, location] = await Promise.all([
        tx.productVariant.findFirst({ where: { id: dto.variantId, tenantId: auth.tenantId } }),
        tx.inventoryLocation.findFirst({ where: { id: dto.locationId, tenantId: auth.tenantId, isActive: true } }),
      ]);
      if (!variant) throw new NotFoundException("Product variant not found");
      if (!location) throw new NotFoundException("Active inventory location not found");

      const locked = await this.lockOrCreateBalance(tx, auth.tenantId, variant.id, location.id);
      const nextOnHand = locked.on_hand + delta;
      if (nextOnHand < 0) {
        throw new BadRequestException(
          `Insufficient stock for ${variant.sku} at ${location.name} (on hand: ${locked.on_hand}, requested deduction: ${dto.quantity})`,
        );
      }

      await tx.inventoryBalance.update({
        where: { id: locked.id },
        data: { onHand: nextOnHand },
      });

      const movement = await tx.stockMovement.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          variantId: variant.id,
          locationId: location.id,
          movementType: dto.movementType,
          quantityDelta: delta,
          balanceAfter: nextOnHand,
          unitCost: variant.costPrice,
          referenceType: "manual_adjustment",
          reason: dto.reason,
          idempotencyKey: dto.idempotencyKey?.trim() || null,
          actorUserId: auth.userId,
        },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "inventory.adjusted",
        resourceType: "stock_movement",
        resourceId: movement.id,
        requestId,
        metadata: {
          sku: variant.sku,
          locationCode: location.code,
          movementType: dto.movementType,
          quantityDelta: delta,
          balanceAfter: nextOnHand,
        },
      });

      return {
        movementId: movement.id,
        idempotentReplay: false,
        variantId: variant.id,
        sku: variant.sku,
        locationId: location.id,
        quantityDelta: delta,
        balanceAfter: nextOnHand,
      };
    });
  }

  /* -------------------------------------------------- Atomic Stock Receipts */
  async recordReceipt(auth: AuthContext, dto: CreateStockReceiptDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const location = await tx.inventoryLocation.findFirst({
        where: { id: dto.locationId, tenantId: auth.tenantId, isActive: true },
      });
      if (!location) throw new NotFoundException("Active inventory location not found");

      if (dto.supplierId) {
        const sup = await tx.supplier.findFirst({ where: { id: dto.supplierId, tenantId: auth.tenantId } });
        if (!sup) throw new NotFoundException("Supplier not found");
      }

      const receiptRef = dto.referenceNumber?.trim() || `RCPT-${Date.now().toString().slice(-6)}`;
      // Sort by variantId before acquiring FOR UPDATE locks to guarantee deadlock-free lock ordering
      const sortedLines = [...dto.lines].sort((a, b) => a.variantId.localeCompare(b.variantId));

      const results = [];
      for (let idx = 0; idx < sortedLines.length; idx++) {
        const line = sortedLines[idx];
        const lineKey = dto.idempotencyKey?.trim() ? `${dto.idempotencyKey.trim()}:${idx}` : null;
        if (lineKey) {
          const existing = await tx.stockMovement.findFirst({
            where: { tenantId: auth.tenantId, idempotencyKey: lineKey },
          });
          if (existing) {
            results.push({
              movementId: existing.id,
              variantId: existing.variantId,
              quantityDelta: existing.quantityDelta,
              balanceAfter: existing.balanceAfter,
              idempotentReplay: true,
            });
            continue;
          }
        }

        const variant = await tx.productVariant.findFirst({
          where: { id: line.variantId, tenantId: auth.tenantId },
        });
        if (!variant) throw new NotFoundException(`Product variant ${line.variantId} not found`);

        const locked = await this.lockOrCreateBalance(tx, auth.tenantId, variant.id, location.id);
        const nextOnHand = locked.on_hand + line.quantity;

        await tx.inventoryBalance.update({
          where: { id: locked.id },
          data: { onHand: nextOnHand },
        });

        const unitCost = line.unitCost !== undefined ? line.unitCost : Number(variant.costPrice);
        if (dto.updateVariantCost && line.unitCost !== undefined) {
          await tx.productVariant.update({
            where: { id: variant.id },
            data: { costPrice: line.unitCost },
          });
        }

        const movement = await tx.stockMovement.create({
          data: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            variantId: variant.id,
            locationId: location.id,
            supplierId: dto.supplierId ?? null,
            movementType: StockMovementType.STOCK_RECEIPT,
            quantityDelta: line.quantity,
            balanceAfter: nextOnHand,
            unitCost,
            referenceType: "stock_receipt",
            referenceId: receiptRef,
            reason: dto.notes?.trim() || `Stock receipt ${receiptRef}`,
            idempotencyKey: lineKey,
            actorUserId: auth.userId,
          },
        });

        results.push({
          movementId: movement.id,
          variantId: variant.id,
          sku: variant.sku,
          quantityDelta: line.quantity,
          balanceAfter: nextOnHand,
          unitCost,
          idempotentReplay: false,
        });
      }

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "inventory.receipt_recorded",
        resourceType: "stock_receipt",
        resourceId: receiptRef,
        requestId,
        metadata: {
          locationCode: location.code,
          supplierId: dto.supplierId ?? null,
          lineCount: results.length,
          totalUnits: results.reduce((s, r) => s + r.quantityDelta, 0),
        },
      });

      return {
        referenceNumber: receiptRef,
        locationId: location.id,
        supplierId: dto.supplierId ?? null,
        lines: results,
      };
    });
  }

  /* ------------------------------------- Low-Stock Alerts & Reorder Engine */
  async getLowStockAlerts(auth: AuthContext) {
    const canSeeCost = auth.permissions.includes("reports.profit");
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const tenant = await tx.tenant.findUnique({
        where: { id: auth.tenantId },
        select: { lowStockThreshold: true, currency: true },
      });
      const fallbackThreshold = tenant?.lowStockThreshold ?? 5;

      const variants = await tx.productVariant.findMany({
        where: {
          tenantId: auth.tenantId,
          isActive: true,
          product: { status: "ACTIVE", trackInventory: true },
        },
        include: {
          product: {
            select: {
              id: true,
              name: true,
              unit: true,
              category: { select: { name: true } },
              supplier: { select: { id: true, code: true, name: true, leadTimeDays: true } },
            },
          },
          inventoryBalances: {
            where: { location: { isActive: true } },
            include: { location: { select: { id: true, code: true, name: true } } },
          },
        },
      });

      const alerts = [];
      for (const v of variants) {
        const totalOnHand = v.inventoryBalances.reduce((s, b) => s + b.onHand, 0);
        const threshold = v.reorderPoint > 0 ? v.reorderPoint : fallbackThreshold;
        if (totalOnHand <= threshold) {
          alerts.push({
            variantId: v.id,
            productId: v.product.id,
            productName: v.product.name,
            variantName: v.name,
            sku: v.sku,
            categoryName: v.product.category?.name ?? null,
            supplier: v.product.supplier,
            totalOnHand,
            reorderPoint: threshold,
            reorderQuantity: v.reorderQuantity,
            shortfall: Math.max(threshold - totalOnHand, 0),
            ...(canSeeCost ? { costPrice: Number(v.costPrice) } : {}),
            sellingPrice: Number(v.sellingPrice),
            severity: totalOnHand === 0 ? ("OUT_OF_STOCK" as const) : ("LOW_STOCK" as const),
            locations: v.inventoryBalances.map((b) => ({
              locationId: b.location.id,
              code: b.location.code,
              name: b.location.name,
              onHand: b.onHand,
            })),
          });
        }
      }

      alerts.sort((a, b) => a.totalOnHand - b.totalOnHand || b.shortfall - a.shortfall);
      return alerts;
    });
  }

  async getReorderRecommendations(auth: AuthContext) {
    const canSeeCost = auth.permissions.includes("reports.profit");
    const alerts = await this.getLowStockAlerts(auth);
    const recommendations = alerts.map((a) => {
      const targetMin = Math.max(a.reorderPoint * 2 - a.totalOnHand, a.shortfall);
      const suggestedOrderQty = Math.max(a.reorderQuantity, targetMin, 1);
      const unitCost = canSeeCost && a.costPrice !== undefined ? a.costPrice : undefined;
      const estimatedCost = unitCost !== undefined ? Number((suggestedOrderQty * unitCost).toFixed(2)) : undefined;
      return {
        variantId: a.variantId,
        sku: a.sku,
        productName: a.productName,
        variantName: a.variantName,
        severity: a.severity,
        currentOnHand: a.totalOnHand,
        reorderPoint: a.reorderPoint,
        suggestedOrderQty,
        ...(unitCost !== undefined ? { unitCost, estimatedCost } : {}),
        supplier: a.supplier,
        leadTimeDays: a.supplier?.leadTimeDays ?? null,
      };
    });

    return {
      count: recommendations.length,
      totalSuggestedUnits: recommendations.reduce((s, r) => s + r.suggestedOrderQty, 0),
      ...(canSeeCost
        ? {
            totalEstimatedCost: Number(
              recommendations.reduce((s, r) => s + (r.estimatedCost ?? 0), 0).toFixed(2),
            ),
          }
        : {}),
      items: recommendations,
    };
  }

  /* -------------------------------------------- Live Workspace Summary KPIs */
  async getWorkspaceSummary(auth: AuthContext) {
    const [counts, alerts] = await Promise.all([
      this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
        const [totalProducts, activeVariants, totalSuppliers, totalLocations, balanceAgg] = await Promise.all([
          tx.product.count({ where: { tenantId: auth.tenantId, status: { not: "ARCHIVED" } } }),
          tx.productVariant.count({
            where: { tenantId: auth.tenantId, isActive: true, product: { status: { not: "ARCHIVED" } } },
          }),
          tx.supplier.count({ where: { tenantId: auth.tenantId, isActive: true } }),
          tx.inventoryLocation.count({ where: { tenantId: auth.tenantId, isActive: true } }),
          tx.inventoryBalance.aggregate({
            where: { tenantId: auth.tenantId },
            _sum: { onHand: true },
          }),
        ]);
        return {
          totalProducts,
          activeVariants,
          totalSuppliers,
          totalLocations,
          totalUnitsOnHand: balanceAgg._sum.onHand ?? 0,
        };
      }),
      this.getLowStockAlerts(auth),
    ]);

    return {
      ...counts,
      lowStockCount: alerts.length,
      outOfStockCount: alerts.filter((a) => a.severity === "OUT_OF_STOCK").length,
    };
  }

  /* --------------------------------------------------------- CSV Export */
  async exportBalancesCsv(auth: AuthContext, query: ListBalancesQueryDto): Promise<string> {
    const balances = await this.listBalances(auth, query);
    const headers = [
      "location_code",
      "location_name",
      "sku",
      "barcode",
      "product_name",
      "variant_name",
      "category",
      "supplier_code",
      "on_hand",
      "reserved",
      "available",
      "reorder_point",
      "cost_price",
      "stock_value_cost",
      "status",
    ];
    const rows = balances.map((b) => [
      b.location.code,
      b.location.name,
      b.sku,
      b.barcode ?? "",
      b.productName,
      b.variantName,
      b.categoryName ?? "",
      b.supplier?.code ?? "",
      b.onHand,
      b.reserved,
      b.available,
      b.reorderPoint,
      b.costPrice !== undefined ? b.costPrice.toFixed(2) : "",
      b.stockValueCost !== undefined ? b.stockValueCost.toFixed(2) : "",
      b.isOutOfStock ? "OUT_OF_STOCK" : b.isLowStock ? "LOW_STOCK" : "HEALTHY",
    ]);
    return serializeCsv(headers, rows);
  }
}
