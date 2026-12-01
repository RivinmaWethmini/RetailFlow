import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import { PaymentMethod } from "@prisma/client";
import { serializeCsv } from "../../common/utils/csv.util";
import { TenantDbService } from "../../database/tenant-db.service";
import type { AuthContext } from "../auth/auth.types";
import { computeCustomerSegment } from "../customers/customers.service";
import {
  AnalyticsDateQueryDto,
  DeadStockQueryDto,
  FashionAnalyticsQueryDto,
  REPORT_TYPES,
  type ReportType,
} from "./dto/analytics.dto";
import {
  OPERATIONAL_DISCLOSURE,
  bucketKeyInTimezone,
  computeNetOrderLineMetrics,
  extractFashionAttributes,
  fromCents,
  growthPct,
  resolveDateWindow,
  safePct,
  toCents,
  type TimeGranularity,
} from "./financial-metrics.util";

@Injectable()
export class AnalyticsService {
  constructor(private readonly tenantDb: TenantDbService) {}

  /* ============================================= 1. Executive BI Overview */
  async getExecutiveOverview(auth: AuthContext, query: AnalyticsDateQueryDto) {
    const canSeeProfit = auth.permissions.includes("reports.profit");
    const canSeeFinance = auth.permissions.includes("finance.read");
    const win = resolveDateWindow(query.dateFrom, query.dateTo, 30);
    const granularity: TimeGranularity =
      query.granularity ?? (win.days > 365 ? "yearly" : win.days > 90 ? "monthly" : win.days > 35 ? "weekly" : "daily");

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const tenant = await tx.tenant.findUnique({
        where: { id: auth.tenantId },
        select: { currency: true, timezone: true },
      });
      const currency = tenant?.currency ?? "LKR";
      const tz = tenant?.timezone ?? "Asia/Colombo";

      const [
        currentOrders,
        prevOrdersAgg,
        paymentsByMethod,
        expensesAgg,
        prevExpensesAgg,
        outstandingOrders,
        openSupplierInvoices,
        pendingCodAgg,
        balances,
        categories,
        productsCatMap,
      ] = await Promise.all([
        tx.salesOrder.findMany({
          where: {
            tenantId: auth.tenantId,
            status: { not: "CANCELLED" },
            createdAt: { gte: win.from, lte: win.to },
          },
          select: {
            id: true,
            channel: true,
            locationId: true,
            location: { select: { name: true } },
            grandTotal: true,
            refundedTotal: true,
            discountTotal: true,
            deliveryCharge: true,
            createdAt: true,
            items: {
              select: {
                productId: true,
                quantity: true,
                returnedQuantity: true,
                unitCost: true,
                lineTotal: true,
              },
            },
          },
          orderBy: { createdAt: "asc" },
          take: 5000,
        }),
        tx.salesOrder.aggregate({
          where: {
            tenantId: auth.tenantId,
            status: { not: "CANCELLED" },
            createdAt: { gte: win.prevFrom, lte: win.prevTo },
          },
          _count: { id: true },
          _sum: { grandTotal: true, refundedTotal: true },
        }),
        tx.payment.groupBy({
          by: ["method"],
          where: { tenantId: auth.tenantId, createdAt: { gte: win.from, lte: win.to } },
          _sum: { amount: true },
          _count: { id: true },
        }),
        tx.expense.aggregate({
          where: { tenantId: auth.tenantId, expenseDate: { gte: win.from, lte: win.to } },
          _sum: { amount: true },
        }),
        tx.expense.aggregate({
          where: { tenantId: auth.tenantId, expenseDate: { gte: win.prevFrom, lte: win.prevTo } },
          _sum: { amount: true },
        }),
        tx.salesOrder.findMany({
          where: {
            tenantId: auth.tenantId,
            status: { notIn: ["CANCELLED", "RETURNED"] },
            paymentStatus: { in: ["UNPAID", "PARTIALLY_PAID"] },
          },
          select: { grandTotal: true, amountPaid: true },
          take: 2000,
        }),
        tx.supplierInvoice.findMany({
          where: { tenantId: auth.tenantId, status: { not: "PAID" } },
          select: { totalAmount: true, paidAmount: true },
          take: 1000,
        }),
        tx.shipment.aggregate({
          where: {
            tenantId: auth.tenantId,
            codAmount: { gt: 0 },
            codSettlementStatus: { in: ["PENDING", "DISCREPANCY"] },
            status: { notIn: ["CANCELLED", "RETURNED"] },
          },
          _sum: { codAmount: true },
        }),
        tx.inventoryBalance.findMany({
          where: { tenantId: auth.tenantId, onHand: { gt: 0 } },
          select: {
            onHand: true,
            reserved: true,
            variant: { select: { costPrice: true, sellingPrice: true } },
          },
          take: 3000,
        }),
        tx.productCategory.findMany({
          where: { tenantId: auth.tenantId },
          select: { id: true, name: true },
        }),
        tx.product.findMany({
          where: { tenantId: auth.tenantId },
          select: { id: true, categoryId: true },
        }),
      ]);

      const catNameById = new Map(categories.map((c) => [c.id, c.name]));
      const catByProductId = new Map(
        productsCatMap.map((p) => [p.id, p.categoryId ? catNameById.get(p.categoryId) ?? "Uncategorised" : "Uncategorised"]),
      );

      let grossSalesCents = 0;
      let refundsCents = 0;
      let netSalesCents = 0;
      let netCogsCents = 0;
      let totalDiscountCents = 0;
      let totalUnitsSold = 0;
      let totalUnitsReturned = 0;

      const seriesMap = new Map<
        string,
        { bucket: string; netSalesCents: number; grossProfitCents: number; orders: number }
      >();
      const channelMap = new Map<string, { channel: string; orders: number; netSalesCents: number }>();
      const locationMap = new Map<string, { location: string; orders: number; netSalesCents: number }>();
      const categoryMap = new Map<
        string,
        { category: string; units: number; netSalesCents: number; grossProfitCents: number }
      >();

      for (const o of currentOrders) {
        const gross = toCents(o.grandTotal);
        const ref = toCents(o.refundedTotal);
        const net = Math.max(0, gross - ref);
        grossSalesCents += gross;
        refundsCents += ref;
        netSalesCents += net;
        totalDiscountCents += toCents(o.discountTotal);

        let orderCogsCents = 0;
        for (const item of o.items) {
          totalUnitsSold += item.quantity;
          totalUnitsReturned += item.returnedQuantity;
          const m = computeNetOrderLineMetrics(item);
          orderCogsCents += m.netCogsCents;
          const catName = catByProductId.get(item.productId) ?? "Uncategorised";
          const cEntry = categoryMap.get(catName) ?? {
            category: catName,
            units: 0,
            netSalesCents: 0,
            grossProfitCents: 0,
          };
          cEntry.units += m.netQty;
          cEntry.netSalesCents += m.netRevenueCents;
          cEntry.grossProfitCents += m.grossProfitCents;
          categoryMap.set(catName, cEntry);
        }
        netCogsCents += orderCogsCents;

        const bKey = bucketKeyInTimezone(o.createdAt, tz, granularity);
        const sEntry = seriesMap.get(bKey) ?? { bucket: bKey, netSalesCents: 0, grossProfitCents: 0, orders: 0 };
        sEntry.netSalesCents += net;
        sEntry.grossProfitCents += net - orderCogsCents;
        sEntry.orders += 1;
        seriesMap.set(bKey, sEntry);

        const chEntry = channelMap.get(o.channel) ?? { channel: o.channel, orders: 0, netSalesCents: 0 };
        chEntry.orders += 1;
        chEntry.netSalesCents += net;
        channelMap.set(o.channel, chEntry);

        const locName = o.location.name;
        const lEntry = locationMap.get(locName) ?? { location: locName, orders: 0, netSalesCents: 0 };
        lEntry.orders += 1;
        lEntry.netSalesCents += net;
        locationMap.set(locName, lEntry);
      }

      const orderCount = currentOrders.length;
      const aovCents = orderCount > 0 ? Math.round(netSalesCents / orderCount) : 0;

      const prevOrderCount = prevOrdersAgg._count.id;
      const prevNetSalesCents = Math.max(
        0,
        toCents(prevOrdersAgg._sum.grandTotal) - toCents(prevOrdersAgg._sum.refundedTotal),
      );
      const prevAovCents = prevOrderCount > 0 ? Math.round(prevNetSalesCents / prevOrderCount) : 0;

      const expensesCents = toCents(expensesAgg._sum.amount);
      const prevExpensesCents = toCents(prevExpensesAgg._sum.amount);
      const grossProfitCents = netSalesCents - netCogsCents;
      const operatingProfitCents = grossProfitCents - expensesCents;

      let totalCollectedCents = 0;
      let cashCollectedCents = 0;
      const paymentDistribution = paymentsByMethod.map((p) => {
        const amtCents = toCents(p._sum.amount);
        totalCollectedCents += amtCents;
        if (p.method === PaymentMethod.CASH) cashCollectedCents += amtCents;
        return {
          method: p.method,
          count: p._count.id,
          amount: fromCents(amtCents),
        };
      });

      const customerOutstandingCents = outstandingOrders.reduce(
        (sum, o) => sum + Math.max(0, toCents(o.grandTotal) - toCents(o.amountPaid)),
        0,
      );
      const supplierOutstandingCents = openSupplierInvoices.reduce(
        (sum, inv) => sum + Math.max(0, toCents(inv.totalAmount) - toCents(inv.paidAmount)),
        0,
      );
      const pendingCodCents = toCents(pendingCodAgg._sum.codAmount);

      let invUnitsOnHand = 0;
      let invRetailValueCents = 0;
      let invCostValueCents = 0;
      for (const b of balances) {
        invUnitsOnHand += b.onHand;
        invRetailValueCents += b.onHand * toCents(b.variant.sellingPrice);
        invCostValueCents += b.onHand * toCents(b.variant.costPrice);
      }

      const salesTrend = Array.from(seriesMap.values())
        .sort((a, b) => a.bucket.localeCompare(b.bucket))
        .map((s) => ({
          bucket: s.bucket,
          netSales: fromCents(s.netSalesCents),
          orders: s.orders,
          ...(canSeeProfit ? { estimatedGrossProfit: fromCents(s.grossProfitCents) } : {}),
        }));

      return {
        currency,
        timezone: tz,
        granularity,
        period: {
          from: win.from.toISOString(),
          to: win.to.toISOString(),
          days: win.days,
          previousFrom: win.prevFrom.toISOString(),
          previousTo: win.prevTo.toISOString(),
        },
        disclosure: OPERATIONAL_DISCLOSURE,
        kpis: {
          orderCount,
          previousOrderCount: prevOrderCount,
          orderGrowthPct: growthPct(orderCount, prevOrderCount),
          grossSales: fromCents(grossSalesCents),
          returnsAndRefunds: fromCents(refundsCents),
          netSales: fromCents(netSalesCents),
          previousNetSales: fromCents(prevNetSalesCents),
          salesGrowthPct: growthPct(netSalesCents, prevNetSalesCents),
          averageOrderValue: fromCents(aovCents),
          previousAverageOrderValue: fromCents(prevAovCents),
          aovGrowthPct: growthPct(aovCents, prevAovCents),
          totalDiscounts: fromCents(totalDiscountCents),
          collectedPayments: fromCents(totalCollectedCents),
          cashCollected: fromCents(cashCollectedCents),
          returnRatePct: safePct(totalUnitsReturned, totalUnitsSold),
          outstandingCustomerBalances: fromCents(customerOutstandingCents),
          pendingCodSettlements: fromCents(pendingCodCents),
          inventoryUnitsOnHand: invUnitsOnHand,
          inventoryRetailValue: fromCents(invRetailValueCents),
          ...(canSeeProfit
            ? {
                estimatedCogs: fromCents(netCogsCents),
                estimatedGrossProfit: fromCents(grossProfitCents),
                grossMarginPct: safePct(grossProfitCents, netSalesCents),
                inventoryCostValue: fromCents(invCostValueCents),
              }
            : {}),
          ...(canSeeFinance
            ? {
                operatingExpenses: fromCents(expensesCents),
                previousOperatingExpenses: fromCents(prevExpensesCents),
                outstandingSupplierPayments: fromCents(supplierOutstandingCents),
              }
            : {}),
          ...(canSeeProfit && canSeeFinance
            ? {
                estimatedOperatingProfit: fromCents(operatingProfitCents),
                operatingMarginPct: safePct(operatingProfitCents, netSalesCents),
              }
            : {}),
        },
        salesTrend,
        paymentDistribution,
        salesByChannel: Array.from(channelMap.values())
          .sort((a, b) => b.netSalesCents - a.netSalesCents)
          .map((c) => ({
            channel: c.channel,
            orders: c.orders,
            netSales: fromCents(c.netSalesCents),
            sharePct: safePct(c.netSalesCents, netSalesCents),
          })),
        salesByLocation: Array.from(locationMap.values())
          .sort((a, b) => b.netSalesCents - a.netSalesCents)
          .map((l) => ({
            location: l.location,
            orders: l.orders,
            netSales: fromCents(l.netSalesCents),
          })),
        salesByCategory: Array.from(categoryMap.values())
          .sort((a, b) => b.netSalesCents - a.netSalesCents)
          .map((c) => ({
            category: c.category,
            unitsSold: c.units,
            netSales: fromCents(c.netSalesCents),
            ...(canSeeProfit ? { estimatedGrossProfit: fromCents(c.grossProfitCents) } : {}),
          })),
      };
    });
  }

  /* ======================================= 2. Fashion & Product Analytics */
  async getFashionIntelligence(auth: AuthContext, query: FashionAnalyticsQueryDto) {
    const canSeeProfit = auth.permissions.includes("reports.profit");
    const win = resolveDateWindow(query.dateFrom, query.dateTo, 90);

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const [tenant, products, orderItems, lastReceipts] = await Promise.all([
        tx.tenant.findUnique({ where: { id: auth.tenantId }, select: { currency: true } }),
        tx.product.findMany({
          where: {
            tenantId: auth.tenantId,
            status: { not: "ARCHIVED" },
            ...(query.categoryId ? { categoryId: query.categoryId } : {}),
            ...(query.productId ? { id: query.productId } : {}),
          },
          include: {
            category: { select: { id: true, name: true } },
            images: {
              orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
              take: 1,
              select: { id: true },
            },
            variants: {
              where: { isActive: true },
              include: {
                inventoryBalances: { select: { onHand: true, reserved: true } },
              },
            },
          },
          take: 500,
        }),
        tx.salesOrderItem.findMany({
          where: {
            tenantId: auth.tenantId,
            order: { status: { not: "CANCELLED" }, createdAt: { gte: win.from, lte: win.to } },
            ...(query.productId ? { productId: query.productId } : {}),
          },
          select: {
            productId: true,
            variantId: true,
            quantity: true,
            returnedQuantity: true,
            unitCost: true,
            lineTotal: true,
            createdAt: true,
          },
          take: 10000,
        }),
        tx.stockMovement.groupBy({
          by: ["variantId"],
          where: {
            tenantId: auth.tenantId,
            movementType: { in: ["OPENING_BALANCE", "STOCK_RECEIPT"] },
          },
          _max: { createdAt: true },
          _min: { createdAt: true },
        }),
      ]);

      const currency = tenant?.currency ?? "LKR";
      const receiptDateByVariant = new Map(
        lastReceipts.map((r) => [r.variantId, r._max.createdAt ?? r._min.createdAt ?? null]),
      );

      const variantSales = new Map<
        string,
        { soldQty: number; returnedQty: number; netQty: number; netRevCents: number; profitCents: number; lastSaleAt: Date | null }
      >();
      for (const item of orderItems) {
        const m = computeNetOrderLineMetrics(item);
        const prev = variantSales.get(item.variantId) ?? {
          soldQty: 0,
          returnedQty: 0,
          netQty: 0,
          netRevCents: 0,
          profitCents: 0,
          lastSaleAt: null,
        };
        prev.soldQty += item.quantity;
        prev.returnedQty += item.returnedQuantity;
        prev.netQty += m.netQty;
        prev.netRevCents += m.netRevenueCents;
        prev.profitCents += m.grossProfitCents;
        if (!prev.lastSaleAt || item.createdAt > prev.lastSaleAt) prev.lastSaleAt = item.createdAt;
        variantSales.set(item.variantId, prev);
      }

      const nowMs = Date.now();
      const sizeMap = new Map<string, { size: string; unitsSold: number; netRevenueCents: number; stockOnHand: number }>();
      const colourMap = new Map<string, { colour: string; unitsSold: number; netRevenueCents: number; stockOnHand: number }>();
      const categoryMap = new Map<
        string,
        { categoryId: string | null; categoryName: string; unitsSold: number; returnedQty: number; netRevCents: number; profitCents: number; stockOnHand: number }
      >();

      const variantPerformance: Array<{
        variantId: string;
        productId: string;
        productName: string;
        variantName: string;
        sku: string;
        categoryName: string;
        primaryImageUrl: string | null;
        size: string | null;
        colour: string | null;
        unitsSold: number;
        returnedQty: number;
        returnRatePct: number;
        netRevenue: number;
        estimatedProfit?: number;
        onHand: number;
        available: number;
        salesVelocityPerDay: number;
        daysOfInventoryRemaining: number | null;
        stockAgeDays: number;
        inventoryTurnover: number;
      }> = [];

      const productSummaries: Array<{
        productId: string;
        productName: string;
        categoryName: string;
        primaryImageUrl: string | null;
        unitsSold: number;
        returnedQty: number;
        returnRatePct: number;
        netRevenue: number;
        estimatedProfit?: number;
        marginPct?: number;
        onHand: number;
        salesVelocityPerDay: number;
        daysOfInventoryRemaining: number | null;
      }> = [];

      for (const p of products) {
        const primaryImageUrl = p.images[0]?.id ? `/media/products/${p.images[0].id}` : null;
        const catName = p.category?.name ?? "Uncategorised";
        const catId = p.category?.id ?? null;

        let pSold = 0;
        let pReturned = 0;
        let pNetQty = 0;
        let pNetRevCents = 0;
        let pProfitCents = 0;
        let pOnHand = 0;
        let pAvail = 0;

        for (const v of p.variants) {
          const onHand = v.inventoryBalances.reduce((s, b) => s + b.onHand, 0);
          const reserved = v.inventoryBalances.reduce((s, b) => s + b.reserved, 0);
          const available = Math.max(0, onHand - reserved);
          const st = variantSales.get(v.id);
          const soldQty = st?.soldQty ?? 0;
          const returnedQty = st?.returnedQty ?? 0;
          const netQty = st?.netQty ?? 0;
          const netRevCents = st?.netRevCents ?? 0;
          const profitCents = st?.profitCents ?? 0;

          pSold += soldQty;
          pReturned += returnedQty;
          pNetQty += netQty;
          pNetRevCents += netRevCents;
          pProfitCents += profitCents;
          pOnHand += onHand;
          pAvail += available;

          const attrs = extractFashionAttributes(v.name, v.optionValues);
          if (attrs.size) {
            const sz = sizeMap.get(attrs.size) ?? { size: attrs.size, unitsSold: 0, netRevenueCents: 0, stockOnHand: 0 };
            sz.unitsSold += netQty;
            sz.netRevenueCents += netRevCents;
            sz.stockOnHand += onHand;
            sizeMap.set(attrs.size, sz);
          }
          if (attrs.colour) {
            const cl = colourMap.get(attrs.colour) ?? { colour: attrs.colour, unitsSold: 0, netRevenueCents: 0, stockOnHand: 0 };
            cl.unitsSold += netQty;
            cl.netRevenueCents += netRevCents;
            cl.stockOnHand += onHand;
            colourMap.set(attrs.colour, cl);
          }

          const velocity = Number((netQty / win.days).toFixed(3));
          const daysRemaining = velocity > 0 ? Number((available / velocity).toFixed(1)) : null;
          const receivedAt = receiptDateByVariant.get(v.id) ?? v.createdAt;
          const stockAgeDays = Math.max(0, Math.floor((nowMs - receivedAt.getTime()) / 86_400_000));
          const avgUnits = Math.max(1, onHand + netQty / 2);
          const turnover = Number((netQty / avgUnits).toFixed(2));

          variantPerformance.push({
            variantId: v.id,
            productId: p.id,
            productName: p.name,
            variantName: v.name,
            sku: v.sku,
            categoryName: catName,
            primaryImageUrl,
            size: attrs.size,
            colour: attrs.colour,
            unitsSold: netQty,
            returnedQty,
            returnRatePct: safePct(returnedQty, soldQty),
            netRevenue: fromCents(netRevCents),
            ...(canSeeProfit ? { estimatedProfit: fromCents(profitCents) } : {}),
            onHand,
            available,
            salesVelocityPerDay: velocity,
            daysOfInventoryRemaining: daysRemaining,
            stockAgeDays,
            inventoryTurnover: turnover,
          });
        }

        const cRec = categoryMap.get(catName) ?? {
          categoryId: catId,
          categoryName: catName,
          unitsSold: 0,
          returnedQty: 0,
          netRevCents: 0,
          profitCents: 0,
          stockOnHand: 0,
        };
        cRec.unitsSold += pNetQty;
        cRec.returnedQty += pReturned;
        cRec.netRevCents += pNetRevCents;
        cRec.profitCents += pProfitCents;
        cRec.stockOnHand += pOnHand;
        categoryMap.set(catName, cRec);

        const pVel = Number((pNetQty / win.days).toFixed(3));
        productSummaries.push({
          productId: p.id,
          productName: p.name,
          categoryName: catName,
          primaryImageUrl,
          unitsSold: pNetQty,
          returnedQty: pReturned,
          returnRatePct: safePct(pReturned, pSold),
          netRevenue: fromCents(pNetRevCents),
          ...(canSeeProfit
            ? {
                estimatedProfit: fromCents(pProfitCents),
                marginPct: safePct(pProfitCents, pNetRevCents),
              }
            : {}),
          onHand: pOnHand,
          salesVelocityPerDay: pVel,
          daysOfInventoryRemaining: pVel > 0 ? Number((pAvail / pVel).toFixed(1)) : null,
        });
      }

      const bestSelling = [...productSummaries]
        .filter((p) => p.unitsSold > 0)
        .sort((a, b) => b.unitsSold - a.unitsSold || b.netRevenue - a.netRevenue)
        .slice(0, 10);

      const leastSelling = [...productSummaries]
        .filter((p) => p.onHand > 0)
        .sort((a, b) => a.unitsSold - b.unitsSold || b.onHand - a.onHand)
        .slice(0, 10);

      const mostProfitable = canSeeProfit
        ? [...productSummaries]
            .filter((p) => (p.estimatedProfit ?? 0) > 0)
            .sort((a, b) => (b.estimatedProfit ?? 0) - (a.estimatedProfit ?? 0))
            .slice(0, 10)
        : [];

      const highestReturnProducts = [...productSummaries]
        .filter((p) => p.returnedQty > 0)
        .sort((a, b) => b.returnRatePct - a.returnRatePct)
        .slice(0, 10);

      return {
        currency,
        windowDays: win.days,
        bestSelling,
        leastSelling,
        mostProfitable,
        highestReturnProducts,
        sizeDemand: Array.from(sizeMap.values())
          .sort((a, b) => b.unitsSold - a.unitsSold)
          .map((s) => ({
            size: s.size,
            unitsSold: s.unitsSold,
            netRevenue: fromCents(s.netRevenueCents),
            stockOnHand: s.stockOnHand,
          })),
        colourDemand: Array.from(colourMap.values())
          .sort((a, b) => b.unitsSold - a.unitsSold)
          .map((c) => ({
            colour: c.colour,
            unitsSold: c.unitsSold,
            netRevenue: fromCents(c.netRevenueCents),
            stockOnHand: c.stockOnHand,
          })),
        categoryPerformance: Array.from(categoryMap.values())
          .sort((a, b) => b.netRevCents - a.netRevCents)
          .map((c) => ({
            categoryId: c.categoryId,
            categoryName: c.categoryName,
            unitsSold: c.unitsSold,
            returnedQty: c.returnedQty,
            netRevenue: fromCents(c.netRevCents),
            ...(canSeeProfit ? { estimatedProfit: fromCents(c.profitCents) } : {}),
            stockOnHand: c.stockOnHand,
          })),
        variantPerformance: variantPerformance
          .sort((a, b) => b.unitsSold - a.unitsSold)
          .slice(0, 100),
      };
    });
  }

  /* =============================================== 3. Dead Stock Detector */
  async getDeadStock(auth: AuthContext, query: DeadStockQueryDto) {
    const canSeeProfit = auth.permissions.includes("reports.profit");
    const daysThreshold = query.daysThreshold ?? 30;
    const minQty = query.minQty ?? 1;

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const [tenant, earliestOrder, variants, salesAgg, receiptAgg] = await Promise.all([
        tx.tenant.findUnique({ where: { id: auth.tenantId }, select: { currency: true, createdAt: true } }),
        tx.salesOrder.findFirst({
          where: { tenantId: auth.tenantId, status: { not: "CANCELLED" } },
          orderBy: { createdAt: "asc" },
          select: { createdAt: true },
        }),
        tx.productVariant.findMany({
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
                category: { select: { name: true } },
                images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1, select: { id: true } },
              },
            },
            inventoryBalances: { select: { onHand: true, reserved: true } },
          },
          take: 500,
        }),
        tx.salesOrderItem.groupBy({
          by: ["variantId"],
          where: { tenantId: auth.tenantId, order: { status: { not: "CANCELLED" } } },
          _sum: { quantity: true, returnedQuantity: true },
          _max: { createdAt: true },
          _count: { id: true },
        }),
        tx.stockMovement.groupBy({
          by: ["variantId"],
          where: {
            tenantId: auth.tenantId,
            movementType: { in: ["OPENING_BALANCE", "STOCK_RECEIPT"] },
          },
          _min: { createdAt: true },
          _max: { createdAt: true },
        }),
      ]);

      const currency = tenant?.currency ?? "LKR";
      const nowMs = Date.now();
      const salesByVariant = new Map(salesAgg.map((s) => [s.variantId, s]));
      const receiptByVariant = new Map(receiptAgg.map((r) => [r.variantId, r]));

      const businessHistoryDays = earliestOrder
        ? Math.floor((nowMs - earliestOrder.createdAt.getTime()) / 86_400_000)
        : 0;

      const deadStock: Array<{
        variantId: string;
        productId: string;
        productName: string;
        variantName: string;
        sku: string;
        categoryName: string;
        primaryImageUrl: string | null;
        onHand: number;
        available: number;
        lastSaleAt: string | null;
        stockReceivedAt: string;
        inventoryAgeDays: number;
        daysSinceLastSale: number | null;
        totalUnitsSold: number;
        capitalTiedUp?: number;
        retailValueAtRisk: number;
        reason: string;
        suggestedAction: string;
      }> = [];

      let newlyIntroducedCount = 0;
      let totalCapitalTiedUpCents = 0;
      let totalRetailAtRiskCents = 0;

      for (const v of variants) {
        const onHand = v.inventoryBalances.reduce((s, b) => s + b.onHand, 0);
        const reserved = v.inventoryBalances.reduce((s, b) => s + b.reserved, 0);
        const available = Math.max(0, onHand - reserved);
        if (onHand < minQty) continue;

        const rec = receiptByVariant.get(v.id);
        const stockReceivedAt = rec?._min.createdAt ?? v.createdAt;
        const inventoryAgeDays = Math.max(0, Math.floor((nowMs - stockReceivedAt.getTime()) / 86_400_000));

        // Do NOT misclassify newly introduced stock as dead stock
        if (inventoryAgeDays < daysThreshold) {
          newlyIntroducedCount++;
          continue;
        }

        const sale = salesByVariant.get(v.id);
        const lastSaleAt = sale?._max.createdAt ?? null;
        const totalUnitsSold = Math.max(0, (sale?._sum.quantity ?? 0) - (sale?._sum.returnedQuantity ?? 0));
        const daysSinceLastSale = lastSaleAt ? Math.floor((nowMs - lastSaleAt.getTime()) / 86_400_000) : null;

        const isNoSales = lastSaleAt === null;
        const isStale = daysSinceLastSale !== null && daysSinceLastSale >= daysThreshold;
        const isUltraSlow = inventoryAgeDays >= daysThreshold * 2 && totalUnitsSold <= 1 && onHand >= 5;

        if (!isNoSales && !isStale && !isUltraSlow) continue;

        const capCents = onHand * toCents(v.costPrice);
        const retailCents = onHand * toCents(v.sellingPrice);
        totalCapitalTiedUpCents += capCents;
        totalRetailAtRiskCents += retailCents;

        const reason = isNoSales
          ? `Zero recorded sales since stock arrival ${inventoryAgeDays} days ago.`
          : isStale
            ? `No units sold in the last ${daysSinceLastSale} days (${onHand} units remaining).`
            : `Only ${totalUnitsSold} unit sold across ${inventoryAgeDays} days with ${onHand} units on hand.`;

        const suggestedAction =
          inventoryAgeDays >= 60
            ? "Consider a targeted seasonal bundle or clearance discount (15–25%) to recover working capital."
            : "Feature in WhatsApp/Instagram lookbooks or bundle with best-selling items before discounting.";

        deadStock.push({
          variantId: v.id,
          productId: v.product.id,
          productName: v.product.name,
          variantName: v.name,
          sku: v.sku,
          categoryName: v.product.category?.name ?? "Uncategorised",
          primaryImageUrl: v.product.images[0]?.id ? `/media/products/${v.product.images[0].id}` : null,
          onHand,
          available,
          lastSaleAt: lastSaleAt ? lastSaleAt.toISOString() : null,
          stockReceivedAt: stockReceivedAt.toISOString(),
          inventoryAgeDays,
          daysSinceLastSale,
          totalUnitsSold,
          ...(canSeeProfit ? { capitalTiedUp: fromCents(capCents) } : {}),
          retailValueAtRisk: fromCents(retailCents),
          reason,
          suggestedAction,
        });
      }

      deadStock.sort((a, b) => (b.capitalTiedUp ?? b.retailValueAtRisk) - (a.capitalTiedUp ?? a.retailValueAtRisk));

      return {
        currency,
        rules: { daysThreshold, minQty },
        insufficientHistory: !earliestOrder || (businessHistoryDays < 14 && deadStock.length === 0),
        businessHistoryDays,
        newlyIntroducedCount,
        affectedVariantsCount: deadStock.length,
        totalUnitsAffected: deadStock.reduce((s, d) => s + d.onHand, 0),
        ...(canSeeProfit ? { totalCapitalTiedUp: fromCents(totalCapitalTiedUpCents) } : {}),
        totalRetailValueAtRisk: fromCents(totalRetailAtRiskCents),
        items: deadStock,
      };
    });
  }

  /* ====================================== 4. Customer & Delivery Analytics */
  async getCustomerDeliveryAnalytics(auth: AuthContext, query: AnalyticsDateQueryDto) {
    const win = resolveDateWindow(query.dateFrom, query.dateTo, 90);

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const [tenant, customers, ordersInWindow, couriers, shipmentsInWindow, codSettlementItems] = await Promise.all([
        tx.tenant.findUnique({ where: { id: auth.tenantId }, select: { currency: true, timezone: true } }),
        tx.customer.findMany({
          where: { tenantId: auth.tenantId, isActive: true },
          include: {
            orders: {
              where: { status: { not: "CANCELLED" } },
              select: { id: true, grandTotal: true, refundedTotal: true, createdAt: true },
              orderBy: { createdAt: "desc" },
            },
          },
          take: 1000,
        }),
        tx.salesOrder.findMany({
          where: {
            tenantId: auth.tenantId,
            status: { not: "CANCELLED" },
            createdAt: { gte: win.from, lte: win.to },
          },
          select: {
            id: true,
            customerId: true,
            channel: true,
            grandTotal: true,
            refundedTotal: true,
            createdAt: true,
          },
          take: 5000,
        }),
        tx.courier.findMany({ where: { tenantId: auth.tenantId }, orderBy: { name: "asc" } }),
        tx.shipment.findMany({
          where: {
            tenantId: auth.tenantId,
            status: { not: "CANCELLED" },
            createdAt: { gte: win.from, lte: win.to },
          },
          select: {
            id: true,
            courierId: true,
            status: true,
            codAmount: true,
            codSettlementStatus: true,
            shippedAt: true,
            deliveredAt: true,
            estimatedDeliveryEnd: true,
          },
          take: 2000,
        }),
        tx.codSettlementItem.findMany({
          where: { tenantId: auth.tenantId },
          select: {
            shipmentId: true,
            shipment: { select: { deliveredAt: true, courierId: true } },
            settlement: { select: { settledAt: true } },
          },
          take: 2000,
        }),
      ]);

      const currency = tenant?.currency ?? "LKR";
      const tz = tenant?.timezone ?? "Asia/Colombo";

      const segmentBreakdown = { VIP: 0, RETURNING: 0, NEW: 0, AT_RISK: 0 };
      let buyersCount = 0;
      let returningBuyersCount = 0;
      let totalCustomerOrders = 0;
      let totalCustomerSpendCents = 0;

      for (const c of customers) {
        const orderCount = c.orders.length;
        const netSpendCents = c.orders.reduce(
          (s, o) => s + Math.max(0, toCents(o.grandTotal) - toCents(o.refundedTotal)),
          0,
        );
        const seg = computeCustomerSegment({
          orderCount,
          netSpend: fromCents(netSpendCents),
          lastOrderAt: c.orders[0]?.createdAt ?? null,
        });
        segmentBreakdown[seg] += 1;
        if (orderCount > 0) {
          buyersCount++;
          totalCustomerOrders += orderCount;
          totalCustomerSpendCents += netSpendCents;
          if (orderCount >= 2) returningBuyersCount++;
        }
      }

      // Online vs physical store breakdown & monthly retention trend
      let posOrders = 0;
      let posSalesCents = 0;
      let onlineOrders = 0;
      let onlineSalesCents = 0;
      const retentionMap = new Map<string, { month: string; activeCustomers: Set<string>; orders: number }>();

      for (const o of ordersInWindow) {
        const net = Math.max(0, toCents(o.grandTotal) - toCents(o.refundedTotal));
        if (o.channel === "POS") {
          posOrders++;
          posSalesCents += net;
        } else {
          onlineOrders++;
          onlineSalesCents += net;
        }
        const mKey = bucketKeyInTimezone(o.createdAt, tz, "monthly");
        const rEntry = retentionMap.get(mKey) ?? { month: mKey, activeCustomers: new Set<string>(), orders: 0 };
        rEntry.orders += 1;
        if (o.customerId) rEntry.activeCustomers.add(o.customerId);
        retentionMap.set(mKey, rEntry);
      }

      const settlementHoursByCourier = new Map<string, number[]>();
      const allSettlementHours: number[] = [];
      for (const si of codSettlementItems) {
        if (si.shipment.deliveredAt && si.settlement.settledAt) {
          const hrs = Math.max(0, (si.settlement.settledAt.getTime() - si.shipment.deliveredAt.getTime()) / 3_600_000);
          allSettlementHours.push(hrs);
          if (si.shipment.courierId) {
            const arr = settlementHoursByCourier.get(si.shipment.courierId) ?? [];
            arr.push(hrs);
            settlementHoursByCourier.set(si.shipment.courierId, arr);
          }
        }
      }

      const nowMs = Date.now();
      const courierComparison = couriers.map((c) => {
        const list = shipmentsInWindow.filter((s) => s.courierId === c.id);
        const total = list.length;
        const delivered = list.filter((s) => s.status === "DELIVERED");
        const failed = list.filter((s) => s.status === "FAILED_DELIVERY" || s.status === "RETURNED");
        const delayed = list.filter(
          (s) =>
            s.estimatedDeliveryEnd &&
            ((s.deliveredAt && s.deliveredAt.getTime() > s.estimatedDeliveryEnd.getTime()) ||
              (["SHIPPED", "IN_TRANSIT", "OUT_FOR_DELIVERY"].includes(s.status) &&
                s.estimatedDeliveryEnd.getTime() < nowMs)),
        );
        const settleHrs = settlementHoursByCourier.get(c.id) ?? [];
        const avgCodSettlementHours =
          settleHrs.length > 0 ? Number((settleHrs.reduce((a, b) => a + b, 0) / settleHrs.length).toFixed(1)) : null;
        const pendingCodCents = list
          .filter((s) => s.codSettlementStatus === "PENDING" || s.codSettlementStatus === "DISCREPANCY")
          .reduce((sum, s) => sum + toCents(s.codAmount), 0);

        return {
          courierId: c.id,
          code: c.code,
          name: c.name,
          defaultRate: Number(c.defaultRate),
          totalParcels: total,
          deliveredCount: delivered.length,
          delayRatePct: safePct(delayed.length, total),
          failedDeliveryRatePct: safePct(failed.length, total),
          avgCodSettlementHours,
          pendingCodAmount: fromCents(pendingCodCents),
        };
      });

      const totalSalesAllCents = posSalesCents + onlineSalesCents;

      return {
        currency,
        customerMetrics: {
          totalCustomers: customers.length,
          activeBuyers: buyersCount,
          returningCustomerRatePct: safePct(returningBuyersCount, buyersCount),
          averageLifetimeValue: buyersCount > 0 ? fromCents(Math.round(totalCustomerSpendCents / buyersCount)) : 0,
          averagePurchaseFrequency: buyersCount > 0 ? Number((totalCustomerOrders / buyersCount).toFixed(2)) : 0,
          averageCustomerOrderValue:
            totalCustomerOrders > 0 ? fromCents(Math.round(totalCustomerSpendCents / totalCustomerOrders)) : 0,
          segmentBreakdown,
        },
        retentionTrend: Array.from(retentionMap.values())
          .sort((a, b) => a.month.localeCompare(b.month))
          .map((r) => ({ month: r.month, orders: r.orders, activeCustomers: r.activeCustomers.size })),
        channelSplit: {
          physicalStore: {
            orders: posOrders,
            netSales: fromCents(posSalesCents),
            sharePct: safePct(posSalesCents, totalSalesAllCents),
          },
          onlineChannels: {
            orders: onlineOrders,
            netSales: fromCents(onlineSalesCents),
            sharePct: safePct(onlineSalesCents, totalSalesAllCents),
          },
        },
        deliverySummary: {
          totalShipments: shipmentsInWindow.length,
          avgCodSettlementHours:
            allSettlementHours.length > 0
              ? Number((allSettlementHours.reduce((a, b) => a + b, 0) / allSettlementHours.length).toFixed(1))
              : null,
        },
        courierComparison,
      };
    });
  }

  /* ======================================= 5. Financial & Business Reports */
  async getFinancialReport(auth: AuthContext, reportType: string, query: AnalyticsDateQueryDto) {
    if (!REPORT_TYPES.includes(reportType as ReportType)) {
      throw new BadRequestException("Unsupported report type.");
    }
    const type = reportType as ReportType;
    const canSeeProfit = auth.permissions.includes("reports.profit");
    const canSeeFinance = auth.permissions.includes("finance.read");

    if ((type === "gross-profit" || type === "operating-profit") && !canSeeProfit) {
      throw new ForbiddenException("Profit reports require manager or owner permission.");
    }
    if ((type === "expenses" || type === "supplier-balances" || type === "cod-settlements") && !canSeeFinance) {
      throw new ForbiddenException("Financial reports require finance read permission.");
    }

    const win = resolveDateWindow(query.dateFrom, query.dateTo, 30);

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const tenant = await tx.tenant.findUnique({
        where: { id: auth.tenantId },
        select: { name: true, currency: true, timezone: true },
      });
      const currency = tenant?.currency ?? "LKR";
      const baseMeta = {
        reportType: type,
        businessName: tenant?.name ?? "Velnora",
        currency,
        from: win.from.toISOString(),
        to: win.to.toISOString(),
        disclosure: OPERATIONAL_DISCLOSURE,
      };

      if (type === "sales" || type === "gross-profit") {
        const orders = await tx.salesOrder.findMany({
          where: { tenantId: auth.tenantId, status: { not: "CANCELLED" }, createdAt: { gte: win.from, lte: win.to } },
          include: { items: true },
          orderBy: { createdAt: "desc" },
          take: 2000,
        });
        let totalNetCents = 0;
        let totalCogsCents = 0;
        const rows = orders.map((o) => {
          const netCents = Math.max(0, toCents(o.grandTotal) - toCents(o.refundedTotal));
          const cogsCents = o.items.reduce((s, i) => s + computeNetOrderLineMetrics(i).netCogsCents, 0);
          totalNetCents += netCents;
          totalCogsCents += cogsCents;
          return {
            date: o.createdAt.toISOString(),
            invoiceNumber: o.invoiceNumber,
            orderNumber: o.orderNumber,
            channel: o.channel,
            customerName: o.customerName ?? "Walk-in",
            status: o.status,
            grossTotal: Number(o.grandTotal),
            refundedTotal: Number(o.refundedTotal),
            netSales: fromCents(netCents),
            ...(type === "gross-profit"
              ? {
                  estimatedCogs: fromCents(cogsCents),
                  estimatedGrossProfit: fromCents(netCents - cogsCents),
                  marginPct: safePct(netCents - cogsCents, netCents),
                }
              : {}),
          };
        });
        return {
          ...baseMeta,
          title: type === "sales" ? "Sales report" : "Gross profit report",
          summary: {
            orderCount: rows.length,
            netSales: fromCents(totalNetCents),
            ...(type === "gross-profit"
              ? {
                  estimatedCogs: fromCents(totalCogsCents),
                  estimatedGrossProfit: fromCents(totalNetCents - totalCogsCents),
                  grossMarginPct: safePct(totalNetCents - totalCogsCents, totalNetCents),
                }
              : {}),
          },
          columns:
            type === "sales"
              ? ["date", "invoiceNumber", "channel", "customerName", "status", "grossTotal", "refundedTotal", "netSales"]
              : ["date", "invoiceNumber", "channel", "netSales", "estimatedCogs", "estimatedGrossProfit", "marginPct"],
          rows,
        };
      }

      if (type === "expenses") {
        const exps = await tx.expense.findMany({
          where: { tenantId: auth.tenantId, expenseDate: { gte: win.from, lte: win.to } },
          orderBy: { expenseDate: "desc" },
          take: 2000,
        });
        const totalCents = exps.reduce((s, e) => s + toCents(e.amount), 0);
        return {
          ...baseMeta,
          title: "Operating expenses report",
          summary: { expenseCount: exps.length, totalExpenses: fromCents(totalCents) },
          columns: ["expenseDate", "category", "description", "vendorName", "paymentMethod", "amount"],
          rows: exps.map((e) => ({
            expenseDate: e.expenseDate.toISOString(),
            category: e.category,
            description: e.description,
            vendorName: e.vendorName ?? "—",
            paymentMethod: e.paymentMethod,
            amount: Number(e.amount),
          })),
        };
      }

      if (type === "operating-profit") {
        const [orders, exps] = await Promise.all([
          tx.salesOrder.findMany({
            where: { tenantId: auth.tenantId, status: { not: "CANCELLED" }, createdAt: { gte: win.from, lte: win.to } },
            select: {
              grandTotal: true,
              refundedTotal: true,
              createdAt: true,
              items: { select: { quantity: true, returnedQuantity: true, unitCost: true, lineTotal: true } },
            },
          }),
          tx.expense.findMany({
            where: { tenantId: auth.tenantId, expenseDate: { gte: win.from, lte: win.to } },
            select: { amount: true, expenseDate: true },
          }),
        ]);
        const tz = tenant?.timezone ?? "Asia/Colombo";
        const monthMap = new Map<string, { period: string; netSales: number; cogs: number; expenses: number }>();
        for (const o of orders) {
          const m = bucketKeyInTimezone(o.createdAt, tz, "monthly");
          const rec = monthMap.get(m) ?? { period: m, netSales: 0, cogs: 0, expenses: 0 };
          rec.netSales += Math.max(0, toCents(o.grandTotal) - toCents(o.refundedTotal));
          rec.cogs += o.items.reduce((s, i) => s + computeNetOrderLineMetrics(i).netCogsCents, 0);
          monthMap.set(m, rec);
        }
        for (const e of exps) {
          const m = bucketKeyInTimezone(e.expenseDate, tz, "monthly");
          const rec = monthMap.get(m) ?? { period: m, netSales: 0, cogs: 0, expenses: 0 };
          rec.expenses += toCents(e.amount);
          monthMap.set(m, rec);
        }
        const rows = Array.from(monthMap.values())
          .sort((a, b) => a.period.localeCompare(b.period))
          .map((r) => {
            const gp = r.netSales - r.cogs;
            const op = gp - r.expenses;
            return {
              period: r.period,
              netSales: fromCents(r.netSales),
              estimatedCogs: fromCents(r.cogs),
              estimatedGrossProfit: fromCents(gp),
              operatingExpenses: fromCents(r.expenses),
              estimatedOperatingProfit: fromCents(op),
              operatingMarginPct: safePct(op, r.netSales),
            };
          });
        const totSales = rows.reduce((s, r) => s + toCents(r.netSales), 0);
        const totOp = rows.reduce((s, r) => s + toCents(r.estimatedOperatingProfit), 0);
        return {
          ...baseMeta,
          title: "Estimated operating profit report",
          summary: {
            netSales: fromCents(totSales),
            estimatedOperatingProfit: fromCents(totOp),
            operatingMarginPct: safePct(totOp, totSales),
          },
          columns: [
            "period",
            "netSales",
            "estimatedCogs",
            "estimatedGrossProfit",
            "operatingExpenses",
            "estimatedOperatingProfit",
            "operatingMarginPct",
          ],
          rows,
        };
      }

      if (type === "cash-collection") {
        const payments = await tx.payment.findMany({
          where: { tenantId: auth.tenantId, createdAt: { gte: win.from, lte: win.to } },
          include: { order: { select: { invoiceNumber: true, orderNumber: true } } },
          orderBy: { createdAt: "desc" },
          take: 2000,
        });
        const totalCents = payments.reduce((s, p) => s + toCents(p.amount), 0);
        return {
          ...baseMeta,
          title: "Cash & payment collection report",
          summary: { paymentCount: payments.length, totalCollected: fromCents(totalCents) },
          columns: ["date", "invoiceNumber", "method", "amount", "externalReference"],
          rows: payments.map((p) => ({
            date: p.createdAt.toISOString(),
            invoiceNumber: p.order.invoiceNumber,
            method: p.method,
            amount: Number(p.amount),
            externalReference: p.externalReference ?? "—",
          })),
        };
      }

      if (type === "inventory-valuation") {
        const bals = await tx.inventoryBalance.findMany({
          where: { tenantId: auth.tenantId, onHand: { gt: 0 } },
          include: {
            location: { select: { name: true } },
            variant: { include: { product: { select: { name: true } } } },
          },
          take: 2000,
        });
        let costCents = 0;
        let retailCents = 0;
        const rows = bals.map((b) => {
          const lineCost = b.onHand * toCents(b.variant.costPrice);
          const lineRetail = b.onHand * toCents(b.variant.sellingPrice);
          costCents += lineCost;
          retailCents += lineRetail;
          return {
            sku: b.variant.sku,
            productName: b.variant.product.name,
            variantName: b.variant.name,
            location: b.location.name,
            onHand: b.onHand,
            reserved: b.reserved,
            available: Math.max(0, b.onHand - b.reserved),
            retailValue: fromCents(lineRetail),
            ...(canSeeProfit ? { unitCost: Number(b.variant.costPrice), costValue: fromCents(lineCost) } : {}),
          };
        });
        return {
          ...baseMeta,
          title: "Inventory valuation report",
          summary: {
            skuCount: rows.length,
            totalUnits: rows.reduce((s, r) => s + r.onHand, 0),
            retailValue: fromCents(retailCents),
            ...(canSeeProfit ? { costValue: fromCents(costCents) } : {}),
          },
          columns: canSeeProfit
            ? ["sku", "productName", "variantName", "location", "onHand", "reserved", "unitCost", "costValue", "retailValue"]
            : ["sku", "productName", "variantName", "location", "onHand", "reserved", "available", "retailValue"],
          rows,
        };
      }

      if (type === "customer-balances") {
        const unpaid = await tx.salesOrder.findMany({
          where: {
            tenantId: auth.tenantId,
            status: { notIn: ["CANCELLED", "RETURNED"] },
            paymentStatus: { in: ["UNPAID", "PARTIALLY_PAID"] },
          },
          orderBy: { createdAt: "desc" },
          take: 1000,
        });
        const totalDueCents = unpaid.reduce((s, o) => s + Math.max(0, toCents(o.grandTotal) - toCents(o.amountPaid)), 0);
        return {
          ...baseMeta,
          title: "Customer outstanding balances report",
          summary: { openOrders: unpaid.length, totalOutstanding: fromCents(totalDueCents) },
          columns: ["date", "orderNumber", "customerName", "channel", "grandTotal", "amountPaid", "balanceDue"],
          rows: unpaid.map((o) => ({
            date: o.createdAt.toISOString(),
            orderNumber: o.orderNumber,
            customerName: o.customerName ?? "Online customer",
            channel: o.channel,
            grandTotal: Number(o.grandTotal),
            amountPaid: Number(o.amountPaid),
            balanceDue: fromCents(Math.max(0, toCents(o.grandTotal) - toCents(o.amountPaid))),
          })),
        };
      }

      if (type === "supplier-balances") {
        const invoices = await tx.supplierInvoice.findMany({
          where: { tenantId: auth.tenantId, status: { not: "PAID" } },
          include: { supplier: { select: { name: true, code: true } } },
          orderBy: { dueDate: "asc" },
          take: 1000,
        });
        const totalDueCents = invoices.reduce((s, i) => s + Math.max(0, toCents(i.totalAmount) - toCents(i.paidAmount)), 0);
        return {
          ...baseMeta,
          title: "Supplier outstanding balances report",
          summary: { openInvoices: invoices.length, totalPayable: fromCents(totalDueCents) },
          columns: ["invoiceNumber", "supplierName", "issueDate", "dueDate", "totalAmount", "paidAmount", "balanceDue", "status"],
          rows: invoices.map((i) => ({
            invoiceNumber: i.invoiceNumber,
            supplierName: i.supplier.name,
            issueDate: i.issueDate.toISOString(),
            dueDate: i.dueDate ? i.dueDate.toISOString() : "—",
            totalAmount: Number(i.totalAmount),
            paidAmount: Number(i.paidAmount),
            balanceDue: fromCents(Math.max(0, toCents(i.totalAmount) - toCents(i.paidAmount))),
            status: i.status,
          })),
        };
      }

      // cod-settlements
      const settlements = await tx.codSettlement.findMany({
        where: { tenantId: auth.tenantId, settledAt: { gte: win.from, lte: win.to } },
        include: { courier: { select: { name: true } }, _count: { select: { items: true } } },
        orderBy: { settledAt: "desc" },
        take: 1000,
      });
      const settledCents = settlements.reduce((s, r) => s + toCents(r.settledTotal), 0);
      const discCents = settlements.reduce((s, r) => s + toCents(r.discrepancyTotal), 0);
      return {
        ...baseMeta,
        title: "COD settlements report",
        summary: {
          settlementCount: settlements.length,
          totalSettled: fromCents(settledCents),
          totalDiscrepancy: fromCents(discCents),
        },
        columns: ["settledAt", "settlementNumber", "courierName", "parcelCount", "expectedTotal", "settledTotal", "discrepancyTotal", "reference"],
        rows: settlements.map((r) => ({
          settledAt: r.settledAt.toISOString(),
          settlementNumber: r.settlementNumber,
          courierName: r.courier?.name ?? "Courier",
          parcelCount: r._count.items,
          expectedTotal: Number(r.expectedTotal),
          settledTotal: Number(r.settledTotal),
          discrepancyTotal: Number(r.discrepancyTotal),
          reference: r.reference ?? "—",
        })),
      };
    });
  }

  async exportFinancialReportCsv(auth: AuthContext, reportType: string, query: AnalyticsDateQueryDto) {
    const report = await this.getFinancialReport(auth, reportType, query);
    const headers = report.columns;
    const rows = report.rows.map((r) =>
      headers.map((col) => (r as Record<string, unknown>)[col] ?? ""),
    );
    return {
      filename: `velnora-${report.reportType}-${new Date().toISOString().slice(0, 10)}.csv`,
      csv: serializeCsv(headers, rows),
    };
  }
}

