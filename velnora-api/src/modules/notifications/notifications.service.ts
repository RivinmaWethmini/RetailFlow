import { randomUUID } from "node:crypto";
import { Injectable, NotFoundException } from "@nestjs/common";
import { NotificationSeverity } from "@prisma/client";
import { TenantDbService } from "../../database/tenant-db.service";
import type { AuthContext } from "../auth/auth.types";

@Injectable()
export class NotificationsService {
  constructor(private readonly tenantDb: TenantDbService) {}

  /** Evaluates real live business conditions and upserts deduplicated alerts into business_notifications. */
  async listAndSyncNotifications(auth: AuthContext) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const now = new Date();
      const threeDaysAgo = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);

      const [tenant, lowBalances, delayedShipments, missingCod, overdueInvoices] = await Promise.all([
        tx.tenant.findUnique({ where: { id: auth.tenantId }, select: { lowStockThreshold: true, currency: true } }),
        tx.inventoryBalance.findMany({
          where: { tenantId: auth.tenantId, variant: { isActive: true, product: { status: "ACTIVE", trackInventory: true } } },
          include: {
            variant: { select: { sku: true, name: true, reorderPoint: true, product: { select: { name: true } } } },
          },
          take: 200,
        }),
        tx.shipment.findMany({
          where: {
            tenantId: auth.tenantId,
            status: { in: ["SHIPPED", "IN_TRANSIT", "OUT_FOR_DELIVERY"] },
            estimatedDeliveryEnd: { lt: now },
          },
          include: { order: { select: { orderNumber: true } } },
          take: 20,
        }),
        tx.shipment.findMany({
          where: {
            tenantId: auth.tenantId,
            status: "DELIVERED",
            codAmount: { gt: 0 },
            codSettlementStatus: "PENDING",
            deliveredAt: { lt: threeDaysAgo },
          },
          include: { order: { select: { orderNumber: true } } },
          take: 20,
        }),
        tx.supplierInvoice.findMany({
          where: {
            tenantId: auth.tenantId,
            status: { not: "PAID" },
            dueDate: { lt: now },
          },
          include: { supplier: { select: { name: true } } },
          take: 20,
        }),
      ]);

      const candidates: Array<{
        type: string;
        severity: NotificationSeverity;
        title: string;
        message: string;
        resourceType: string;
        resourceId: string;
        dedupeKey: string;
      }> = [];

      const fallbackThr = tenant?.lowStockThreshold ?? 5;
      const currency = tenant?.currency ?? "LKR";

      for (const b of lowBalances) {
        const avail = Math.max(0, b.onHand - b.reserved);
        const thr = b.variant.reorderPoint > 0 ? b.variant.reorderPoint : fallbackThr;
        if (avail <= thr) {
          candidates.push({
            type: "LOW_STOCK",
            severity: avail === 0 ? "URGENT" : "WARNING",
            title: avail === 0 ? `Out of stock: ${b.variant.product.name}` : `Low stock: ${b.variant.product.name}`,
            message: `${b.variant.name} (${b.variant.sku}) has ${avail} unit(s) available (reorder point: ${thr}).`,
            resourceType: "inventory",
            resourceId: b.id,
            dedupeKey: `low_stock:${b.id}:${avail === 0 ? "out" : "low"}`,
          });
        }
      }

      for (const s of delayedShipments) {
        candidates.push({
          type: "DELIVERY_DELAY",
          severity: "WARNING",
          title: `Delayed delivery: ${s.parcelNumber}`,
          message: `Order ${s.order.orderNumber} passed its estimated delivery window and is still in transit.`,
          resourceType: "shipment",
          resourceId: s.id,
          dedupeKey: `delay:${s.id}`,
        });
      }

      for (const s of missingCod) {
        candidates.push({
          type: "MISSING_COD_SETTLEMENT",
          severity: "URGENT",
          title: `Pending COD payout: ${s.parcelNumber}`,
          message: `Order ${s.order.orderNumber} was delivered over 3 days ago with ${currency} ${Number(s.codAmount).toLocaleString()} COD still unsettled.`,
          resourceType: "shipment",
          resourceId: s.id,
          dedupeKey: `cod_missing:${s.id}`,
        });
      }

      for (const inv of overdueInvoices) {
        const bal = Number(inv.totalAmount) - Number(inv.paidAmount);
        candidates.push({
          type: "OVERDUE_SUPPLIER_INVOICE",
          severity: "WARNING",
          title: `Overdue supplier invoice: ${inv.invoiceNumber}`,
          message: `${inv.supplier.name} has ${currency} ${bal.toLocaleString()} overdue.`,
          resourceType: "supplier_invoice",
          resourceId: inv.id,
          dedupeKey: `sup_inv_overdue:${inv.id}`,
        });
      }

      const dedupeKeys = candidates.map((c) => c.dedupeKey);
      if (dedupeKeys.length > 0) {
        const existing = await tx.businessNotification.findMany({
          where: { tenantId: auth.tenantId, dedupeKey: { in: dedupeKeys } },
          select: { dedupeKey: true },
        });
        const existingSet = new Set(existing.map((e) => e.dedupeKey));
        for (const c of candidates.slice(0, 25)) {
          if (!existingSet.has(c.dedupeKey)) {
            await tx.businessNotification.create({
              data: {
                id: randomUUID(),
                tenantId: auth.tenantId,
                ...c,
              },
            });
          }
        }
      }

      const [items, unreadCount] = await Promise.all([
        tx.businessNotification.findMany({
          where: { tenantId: auth.tenantId },
          orderBy: [{ isRead: "asc" }, { createdAt: "desc" }],
          take: 100,
        }),
        tx.businessNotification.count({
          where: { tenantId: auth.tenantId, isRead: false },
        }),
      ]);

      return {
        unreadCount,
        items: items.map((n) => ({
          id: n.id,
          type: n.type,
          severity: n.severity,
          title: n.title,
          message: n.message,
          resourceType: n.resourceType,
          resourceId: n.resourceId,
          isRead: n.isRead,
          readAt: n.readAt,
          createdAt: n.createdAt,
        })),
      };
    });
  }

  async markRead(auth: AuthContext, id: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const existing = await tx.businessNotification.findFirst({
        where: { id, tenantId: auth.tenantId },
      });
      if (!existing) throw new NotFoundException("Notification not found.");
      const updated = await tx.businessNotification.update({
        where: { id },
        data: { isRead: true, readAt: new Date() },
      });
      return { id: updated.id, isRead: updated.isRead };
    });
  }

  async markAllRead(auth: AuthContext) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const res = await tx.businessNotification.updateMany({
        where: { tenantId: auth.tenantId, isRead: false },
        data: { isRead: true, readAt: new Date() },
      });
      return { markedCount: res.count };
    });
  }
}
