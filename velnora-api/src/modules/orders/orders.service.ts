import { createHash, randomBytes, randomUUID } from "node:crypto";
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { PaymentMethod, Prisma, ReturnItemCondition, StockMovementType } from "@prisma/client";
import { PrismaService } from "../../database/prisma.service";
import { TenantDbService } from "../../database/tenant-db.service";
import { AuditService } from "../auth/services/audit.service";
import type { AuthContext } from "../auth/auth.types";
import { CreateReturnDto, ListOrdersQueryDto } from "./dto/orders.dto";

function toCents(val: number | Prisma.Decimal): number {
  return Math.round(Number(val) * 100);
}

function fromCents(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

function dateKeyInTimezone(date: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const y = parts.find((p) => p.type === "year")?.value ?? "2026";
    const m = parts.find((p) => p.type === "month")?.value ?? "01";
    const d = parts.find((p) => p.type === "day")?.value ?? "01";
    return `${y}-${m}-${d}`;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenantDb: TenantDbService,
    private readonly audit: AuditService,
  ) {}

  async listOrders(auth: AuthContext, query: ListOrdersQueryDto) {
    const canSeeProfit = auth.permissions.includes("reports.profit");
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const skip = (page - 1) * pageSize;

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const search = query.search?.trim();
      const createdAtFilter: Prisma.DateTimeFilter = {};
      if (query.dateFrom) createdAtFilter.gte = new Date(query.dateFrom);
      if (query.dateTo) {
        const end = new Date(query.dateTo);
        end.setHours(23, 59, 59, 999);
        createdAtFilter.lte = end;
      }

      const where: Prisma.SalesOrderWhereInput = {
        tenantId: auth.tenantId,
        ...(query.status ? { status: query.status } : {}),
        ...(query.paymentMethod ? { payments: { some: { method: query.paymentMethod } } } : {}),
        ...(query.dateFrom || query.dateTo ? { createdAt: createdAtFilter } : {}),
        ...(search
          ? {
              OR: [
                { orderNumber: { contains: search, mode: "insensitive" } },
                { invoiceNumber: { contains: search, mode: "insensitive" } },
                { customerName: { contains: search, mode: "insensitive" } },
              ],
            }
          : {}),
      };

      const [total, orders] = await Promise.all([
        tx.salesOrder.count({ where }),
        tx.salesOrder.findMany({
          where,
          include: {
            cashier: { select: { id: true, fullName: true } },
            location: { select: { id: true, code: true, name: true } },
            payments: { select: { id: true, method: true, amount: true } },
            _count: { select: { items: true, returns: true } },
          },
          orderBy: { createdAt: "desc" },
          skip,
          take: pageSize,
        }),
      ]);

      return {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
        items: orders.map((o) => {
          const grand = Number(o.grandTotal);
          const refunded = Number(o.refundedTotal);
          const cost = Number(o.costTotal);
          const methods = Array.from(new Set(o.payments.map((p) => p.method)));
          return {
            id: o.id,
            orderNumber: o.orderNumber,
            invoiceNumber: o.invoiceNumber,
            channel: o.channel,
            status: o.status,
            paymentStatus: o.paymentStatus,
            paymentMethod: methods.length > 1 ? "MIXED" : methods[0] ?? "CASH",
            currency: o.currency,
            customerName: o.customerName,
            cashierName: o.cashier?.fullName ?? null,
            locationName: o.location.name,
            itemCount: o._count.items,
            returnCount: o._count.returns,
            subtotal: Number(o.subtotal),
            discountTotal: Number(o.discountTotal),
            taxTotal: Number(o.taxTotal),
            grandTotal: grand,
            refundedTotal: refunded,
            ...(canSeeProfit ? { costTotal: cost, estimatedProfit: Number((grand - refunded - cost).toFixed(2)) } : {}),
            createdAt: o.createdAt,
          };
        }),
      };
    });
  }

  async getOrderDetail(auth: AuthContext, id: string) {
    const canSeeProfit = auth.permissions.includes("reports.profit");
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const order = await tx.salesOrder.findFirst({
        where: { id, tenantId: auth.tenantId },
        include: {
          tenant: { select: { name: true, businessPhone: true, businessAddress: true, receiptFooter: true } },
          location: { select: { id: true, code: true, name: true } },
          cashier: { select: { id: true, fullName: true } },
          items: { orderBy: { createdAt: "asc" } },
          payments: { orderBy: { createdAt: "asc" } },
          returns: {
            include: {
              items: true,
              refunds: true,
              processedBy: { select: { fullName: true } },
            },
            orderBy: { createdAt: "desc" },
          },
        },
      });
      if (!order) throw new NotFoundException("Order not found.");

      return {
        id: order.id,
        orderNumber: order.orderNumber,
        invoiceNumber: order.invoiceNumber,
        channel: order.channel,
        status: order.status,
        paymentStatus: order.paymentStatus,
        currency: order.currency,
        business: order.tenant,
        location: order.location,
        cashierName: order.cashier?.fullName ?? null,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        subtotal: Number(order.subtotal),
        discountTotal: Number(order.discountTotal),
        taxRate: Number(order.taxRate),
        taxTotal: Number(order.taxTotal),
        grandTotal: Number(order.grandTotal),
        amountPaid: Number(order.amountPaid),
        changeGiven: Number(order.changeGiven),
        refundedTotal: Number(order.refundedTotal),
        ...(canSeeProfit ? { costTotal: Number(order.costTotal) } : {}),
        notes: order.notes,
        createdAt: order.createdAt,
        items: order.items.map((i) => ({
          id: i.id,
          variantId: i.variantId,
          sku: i.sku,
          productName: i.productName,
          variantName: i.variantName,
          quantity: i.quantity,
          returnedQuantity: i.returnedQuantity,
          returnableQuantity: i.quantity - i.returnedQuantity,
          unitPrice: Number(i.unitPrice),
          ...(canSeeProfit ? { unitCost: Number(i.unitCost) } : {}),
          lineDiscount: Number(i.lineDiscount),
          taxRate: Number(i.taxRate),
          taxAmount: Number(i.taxAmount),
          lineTotal: Number(i.lineTotal),
        })),
        payments: order.payments.map((p) => ({
          id: p.id,
          method: p.method,
          amount: Number(p.amount),
          tenderedAmount: Number(p.tenderedAmount),
          changeAmount: Number(p.changeAmount),
          externalReference: p.externalReference,
          createdAt: p.createdAt,
        })),
        returns: order.returns.map((r) => ({
          id: r.id,
          returnNumber: r.returnNumber,
          reason: r.reason,
          refundTotal: Number(r.refundTotal),
          processedBy: r.processedBy?.fullName ?? null,
          createdAt: r.createdAt,
          items: r.items.map((ri) => ({
            id: ri.id,
            orderItemId: ri.orderItemId,
            quantity: ri.quantity,
            condition: ri.condition,
            restocked: ri.restocked,
            refundAmount: Number(ri.refundAmount),
          })),
          refunds: r.refunds.map((rf) => ({
            id: rf.id,
            method: rf.method,
            amount: Number(rf.amount),
            externalReference: rf.externalReference,
          })),
        })),
      };
    });
  }

  async issueInvoiceReceiptLink(auth: AuthContext, orderId: string) {
    const detail = await this.getOrderDetail(auth, orderId);
    const rawToken = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(rawToken).digest("hex");

    await this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      await tx.receiptToken.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          orderId,
          tokenHash,
        },
      });
    });

    return {
      ...detail,
      receiptToken: rawToken,
      publicReceiptPath: `/receipt/live/${rawToken}`,
    };
  }

  async listPayments(auth: AuthContext) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const payments = await tx.payment.findMany({
        where: { tenantId: auth.tenantId },
        include: {
          order: { select: { id: true, orderNumber: true, invoiceNumber: true, status: true, currency: true } },
          recordedBy: { select: { fullName: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      });

      return payments.map((p) => ({
        id: p.id,
        orderId: p.orderId,
        orderNumber: p.order.orderNumber,
        invoiceNumber: p.order.invoiceNumber,
        orderStatus: p.order.status,
        currency: p.order.currency,
        method: p.method,
        amount: Number(p.amount),
        tenderedAmount: Number(p.tenderedAmount),
        changeAmount: Number(p.changeAmount),
        externalReference: p.externalReference,
        recordedBy: p.recordedBy?.fullName ?? null,
        createdAt: p.createdAt,
      }));
    });
  }

  /* ---------------------------------------------- Partial & Full Returns */
  async createReturn(auth: AuthContext, orderId: string, dto: CreateReturnDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const order = await tx.salesOrder.findFirst({
        where: { id: orderId, tenantId: auth.tenantId },
        include: { items: true },
      });
      if (!order) throw new NotFoundException("Order not found.");
      if (order.status === "RETURNED" || order.status === "CANCELLED") {
        throw new BadRequestException("This order has already been fully returned.");
      }

      const itemById = new Map(order.items.map((i) => [i.id, i]));
      let totalRefundCents = 0;

      const returnPlan: Array<{
        orderItem: (typeof order.items)[number];
        quantity: number;
        condition: ReturnItemCondition;
        refundCents: number;
      }> = [];

      for (const reqItem of dto.items) {
        const orderItem = itemById.get(reqItem.orderItemId);
        if (!orderItem) {
          throw new NotFoundException("Order line item not found.");
        }
        const remaining = orderItem.quantity - orderItem.returnedQuantity;
        if (reqItem.quantity > remaining) {
          throw new BadRequestException(
            `Cannot return ${reqItem.quantity} units of ${orderItem.productName} (${orderItem.variantName}); only ${remaining} returnable.`,
          );
        }
        // Refund strictly calculated from original sale snapshot (lineTotal includes original discounts & taxes)
        const originalLineTotalCents = toCents(orderItem.lineTotal);
        const refundCents = Math.round((originalLineTotalCents * reqItem.quantity) / orderItem.quantity);
        totalRefundCents += refundCents;
        returnPlan.push({
          orderItem,
          quantity: reqItem.quantity,
          condition: reqItem.condition,
          refundCents,
        });
      }

      const returnNumber = `RET-${Date.now().toString().slice(-6)}`;
      const salesReturn = await tx.salesReturn.create({
        data: {
          id: randomUUID(),
          tenantId: auth.tenantId,
          orderId: order.id,
          returnNumber,
          reason: dto.reason,
          refundTotal: fromCents(totalRefundCents),
          processedByUserId: auth.userId,
        },
      });

      for (const plan of returnPlan) {
        const restocked = plan.condition === ReturnItemCondition.RESELLABLE;
        await tx.salesReturnItem.create({
          data: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            returnId: salesReturn.id,
            orderItemId: plan.orderItem.id,
            quantity: plan.quantity,
            condition: plan.condition,
            restocked,
            refundAmount: fromCents(plan.refundCents),
          },
        });

        await tx.salesOrderItem.update({
          where: { id: plan.orderItem.id },
          data: { returnedQuantity: plan.orderItem.returnedQuantity + plan.quantity },
        });

        // Compensating stock movement: ONLY resellable items return to available stock
        if (restocked) {
          await tx.$executeRaw`
            INSERT INTO "inventory_balances" ("id", "tenant_id", "variant_id", "location_id", "on_hand", "reserved", "updated_at")
            VALUES (${randomUUID()}::uuid, ${auth.tenantId}::uuid, ${plan.orderItem.variantId}::uuid, ${order.locationId}::uuid, 0, 0, NOW())
            ON CONFLICT ("tenant_id", "variant_id", "location_id") DO NOTHING
          `;
          const locked = await tx.$queryRaw<Array<{ id: string; on_hand: number }>>`
            SELECT "id", "on_hand"
            FROM "inventory_balances"
            WHERE "tenant_id" = ${auth.tenantId}::uuid
              AND "variant_id" = ${plan.orderItem.variantId}::uuid
              AND "location_id" = ${order.locationId}::uuid
            FOR UPDATE
          `;
          if (locked[0]) {
            const nextOnHand = locked[0].on_hand + plan.quantity;
            await tx.inventoryBalance.update({
              where: { id: locked[0].id },
              data: { onHand: nextOnHand },
            });
            await tx.stockMovement.create({
              data: {
                id: randomUUID(),
                tenantId: auth.tenantId,
                variantId: plan.orderItem.variantId,
                locationId: order.locationId,
                movementType: StockMovementType.RETURN_IN,
                quantityDelta: plan.quantity,
                balanceAfter: nextOnHand,
                unitCost: plan.orderItem.unitCost,
                referenceType: "sales_return",
                referenceId: returnNumber,
                reason: `Customer return (${order.invoiceNumber}): ${dto.reason}`,
                actorUserId: auth.userId,
              },
            });
          }
        }
      }

      if (totalRefundCents > 0) {
        await tx.refund.create({
          data: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            orderId: order.id,
            returnId: salesReturn.id,
            method: dto.refundMethod,
            amount: fromCents(totalRefundCents),
            externalReference: dto.externalReference?.trim() || null,
            processedByUserId: auth.userId,
          },
        });

        // Update active open shift cash drawer if refund is paid in cash
        if (dto.refundMethod === PaymentMethod.CASH) {
          const openShift = await tx.cashierShift.findFirst({
            where: { tenantId: auth.tenantId, locationId: order.locationId, status: "OPEN" },
            orderBy: { openedAt: "desc" },
          });
          if (openShift) {
            await tx.cashMovement.create({
              data: {
                id: randomUUID(),
                tenantId: auth.tenantId,
                shiftId: openShift.id,
                movementType: "CASH_REFUND",
                amount: fromCents(totalRefundCents),
                reason: `Refund ${returnNumber} (${order.invoiceNumber})`,
                actorUserId: auth.userId,
              },
            });
            const nextExpected = Math.max(0, toCents(openShift.expectedCash) - totalRefundCents);
            await tx.cashierShift.update({
              where: { id: openShift.id },
              data: { expectedCash: fromCents(nextExpected) },
            });
          }
        }
      }

      const updatedItems = await tx.salesOrderItem.findMany({ where: { tenantId: auth.tenantId, orderId: order.id } });
      const allReturned = updatedItems.every((i) => i.returnedQuantity >= i.quantity);
      const nextRefundedCents = toCents(order.refundedTotal) + totalRefundCents;

      await tx.salesOrder.update({
        where: { id: order.id },
        data: {
          refundedTotal: fromCents(nextRefundedCents),
          status: allReturned ? "RETURNED" : "PARTIALLY_RETURNED",
          paymentStatus: allReturned ? "REFUNDED" : "PARTIALLY_REFUNDED",
        },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "orders.return_processed",
        resourceType: "sales_return",
        resourceId: salesReturn.id,
        requestId,
        metadata: {
          orderId: order.id,
          invoiceNumber: order.invoiceNumber,
          returnNumber,
          refundTotal: fromCents(totalRefundCents),
          refundMethod: dto.refundMethod,
        },
      });

      return {
        returnId: salesReturn.id,
        returnNumber,
        orderId: order.id,
        refundTotal: fromCents(totalRefundCents),
        orderStatus: allReturned ? "RETURNED" : "PARTIALLY_RETURNED",
      };
    });
  }

  /* ------------------------------------- Public PII-Free QR Receipt Lookup */
  async lookupPublicReceipt(rawToken: string) {
    const trimmed = rawToken.trim();
    if (trimmed.length < 16 || trimmed.length > 128) {
      throw new NotFoundException("Receipt not found.");
    }
    const tokenHash = createHash("sha256").update(trimmed).digest("hex");
    const rows = await this.prisma.$queryRaw<Array<{ receipt: Record<string, unknown> | null }>>`
      SELECT public_lookup_receipt_by_token_hash(${tokenHash}) AS receipt
    `;
    const receipt = rows[0]?.receipt;
    if (!receipt) {
      throw new NotFoundException("Receipt not found or expired.");
    }
    return receipt;
  }

  /* ----------------------------------------- Live Business Dashboard KPIs */
  async getDashboardSummary(auth: AuthContext) {
    const canSeeProfit = auth.permissions.includes("reports.profit");

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const tenant = await tx.tenant.findUnique({
        where: { id: auth.tenantId },
        select: { currency: true, timezone: true, lowStockThreshold: true },
      });
      const tz = tenant?.timezone ?? "Asia/Colombo";
      const todayKey = dateKeyInTimezone(new Date(), tz);

      const [orders, paymentSums, totalProducts, activeVariants, totalSuppliers, variantsWithStock] = await Promise.all([
        tx.salesOrder.findMany({
          where: { tenantId: auth.tenantId, status: { not: "CANCELLED" } },
          select: {
            id: true,
            invoiceNumber: true,
            orderNumber: true,
            status: true,
            paymentStatus: true,
            customerName: true,
            grandTotal: true,
            refundedTotal: true,
            costTotal: true,
            createdAt: true,
            cashier: { select: { fullName: true } },
            items: { select: { productName: true, quantity: true, returnedQuantity: true, unitCost: true, lineTotal: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 500,
        }),
        tx.payment.groupBy({
          by: ["method"],
          where: { tenantId: auth.tenantId },
          _sum: { amount: true },
        }),
        tx.product.count({ where: { tenantId: auth.tenantId, status: { not: "ARCHIVED" } } }),
        tx.productVariant.count({
          where: { tenantId: auth.tenantId, isActive: true, product: { status: { not: "ARCHIVED" } } },
        }),
        tx.supplier.count({ where: { tenantId: auth.tenantId, isActive: true } }),
        tx.productVariant.findMany({
          where: { tenantId: auth.tenantId, isActive: true, product: { status: "ACTIVE", trackInventory: true } },
          select: {
            reorderPoint: true,
            inventoryBalances: { select: { onHand: true } },
          },
        }),
      ]);

      let todaySalesCents = 0;
      let todayOrders = 0;
      let netSalesCents = 0;
      let returnedSalesCents = 0;
      let totalCostCents = 0;
      const productAgg = new Map<string, { productName: string; unitsSold: number; revenueCents: number }>();
      const dailyMap = new Map<string, { date: string; salesCents: number; orders: number }>();

      for (const o of orders) {
        const grandCents = toCents(o.grandTotal);
        const refundedCents = toCents(o.refundedTotal);
        const netCents = Math.max(0, grandCents - refundedCents);
        netSalesCents += netCents;
        returnedSalesCents += refundedCents;

        const dayKey = dateKeyInTimezone(o.createdAt, tz);
        const dayEntry = dailyMap.get(dayKey) ?? { date: dayKey, salesCents: 0, orders: 0 };
        dayEntry.salesCents += netCents;
        dayEntry.orders += 1;
        dailyMap.set(dayKey, dayEntry);

        if (dayKey === todayKey) {
          todaySalesCents += netCents;
          todayOrders++;
        }

        for (const item of o.items) {
          const netQty = item.quantity - item.returnedQuantity;
          if (netQty <= 0) continue;
          totalCostCents += toCents(item.unitCost) * netQty;
          const prev = productAgg.get(item.productName) ?? {
            productName: item.productName,
            unitsSold: 0,
            revenueCents: 0,
          };
          prev.unitsSold += netQty;
          prev.revenueCents += Math.round((toCents(item.lineTotal) * netQty) / item.quantity);
          productAgg.set(item.productName, prev);
        }
      }

      let cashCollectedCents = 0;
      let cardAndBankCents = 0;
      for (const p of paymentSums) {
        const c = toCents(p._sum.amount ?? 0);
        if (p.method === PaymentMethod.CASH) cashCollectedCents += c;
        else cardAndBankCents += c;
      }

      const dailyTrend = Array.from(dailyMap.values())
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(-7)
        .map((d) => ({
          date: d.date,
          sales: fromCents(d.salesCents),
          orders: d.orders,
        }));

      let lowStockCount = 0;
      let totalUnitsOnHand = 0;
      const fallbackThr = tenant?.lowStockThreshold ?? 5;
      for (const v of variantsWithStock) {
        const onHand = v.inventoryBalances.reduce((s, b) => s + b.onHand, 0);
        totalUnitsOnHand += onHand;
        const thr = v.reorderPoint > 0 ? v.reorderPoint : fallbackThr;
        if (onHand <= thr) lowStockCount++;
      }

      const topSellingProducts = Array.from(productAgg.values())
        .sort((a, b) => b.unitsSold - a.unitsSold)
        .slice(0, 5)
        .map((p) => ({
          productName: p.productName,
          unitsSold: p.unitsSold,
          revenue: fromCents(p.revenueCents),
        }));

      return {
        currency: tenant?.currency ?? "LKR",
        timezone: tz,
        todaySales: fromCents(todaySalesCents),
        todayOrders,
        totalOrders: orders.length,
        netSales: fromCents(netSalesCents),
        cashCollected: fromCents(cashCollectedCents),
        cardAndBankCollected: fromCents(cardAndBankCents),
        returnedSales: fromCents(returnedSalesCents),
        ...(canSeeProfit ? { estimatedGrossProfit: fromCents(netSalesCents - totalCostCents) } : {}),
        totalProducts,
        activeVariants,
        totalSuppliers,
        totalUnitsOnHand,
        lowStockCount,
        recentTransactions: orders.slice(0, 8).map((o) => ({
          id: o.id,
          invoiceNumber: o.invoiceNumber,
          orderNumber: o.orderNumber,
          status: o.status,
          paymentStatus: o.paymentStatus,
          customerName: o.customerName,
          cashierName: o.cashier?.fullName ?? null,
          grandTotal: Number(o.grandTotal),
          refundedTotal: Number(o.refundedTotal),
          createdAt: o.createdAt,
        })),
        topSellingProducts,
        dailyTrend,
      };
    });
  }
}
