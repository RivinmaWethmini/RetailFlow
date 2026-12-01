import { Injectable } from "@nestjs/common";
import { TenantDbService } from "../../database/tenant-db.service";
import type { AuthContext } from "../auth/auth.types";
import {
  OPERATIONAL_DISCLOSURE,
  calculateStatisticalReorder,
  computeNetOrderLineMetrics,
  computeWeightedHealthScore,
  fromCents,
  growthPct,
  resolveDateWindow,
  runWhatIfSimulation,
  safePct,
  toCents,
  type HealthFactorInput,
} from "../analytics/financial-metrics.util";
import { AnalyticsService } from "../analytics/analytics.service";
import { PurchasesService } from "../purchases/purchases.service";
import {
  BusinessAssistantChatDto,
  CreateDraftPoFromReorderDto,
  HealthScoreQueryDto,
  ReorderAssistantQueryDto,
  WhatIfSimulationDto,
} from "./dto/intelligence.dto";

export interface ProfitLeakFinding {
  id: string;
  bucket: "CONFIRMED_LOSS" | "POTENTIAL_RISK" | "RECOVERABLE_OUTSTANDING" | "CAPITAL_TIED_UP";
  category: string;
  severity: "HIGH" | "MEDIUM" | "LOW";
  title: string;
  amount: number;
  detail: string;
  references: string[];
  recommendation: string;
}

@Injectable()
export class IntelligenceService {
  constructor(
    private readonly tenantDb: TenantDbService,
    private readonly analytics: AnalyticsService,
    private readonly purchases: PurchasesService,
  ) {}

  /* ============================================ 1. Smart Profit Leak Detector */
  async detectProfitLeaks(auth: AuthContext, dateFrom?: string, dateTo?: string) {
    const win = resolveDateWindow(dateFrom, dateTo, 90);

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const [
        tenant,
        orders,
        stockMovements,
        closedShifts,
        codSettlements,
        pendingCodShipments,
        expenses,
        supplierCosts,
        deadCandidates,
        salesByVariant,
      ] = await Promise.all([
        tx.tenant.findUnique({
          where: { id: auth.tenantId },
          select: { currency: true, maxCashierDiscountPct: true, minMarginPct: true },
        }),
        tx.salesOrder.findMany({
          where: { tenantId: auth.tenantId, status: { not: "CANCELLED" }, createdAt: { gte: win.from, lte: win.to } },
          select: {
            id: true,
            orderNumber: true,
            invoiceNumber: true,
            subtotal: true,
            discountTotal: true,
            grandTotal: true,
            amountPaid: true,
            refundedTotal: true,
            paymentStatus: true,
            items: {
              select: {
                productId: true,
                productName: true,
                quantity: true,
                returnedQuantity: true,
                unitCost: true,
                lineTotal: true,
              },
            },
          },
          take: 3000,
        }),
        tx.stockMovement.findMany({
          where: {
            tenantId: auth.tenantId,
            movementType: { in: ["DAMAGE", "ADJUSTMENT_OUT"] },
            createdAt: { gte: win.from, lte: win.to },
          },
          include: { variant: { select: { sku: true, costPrice: true, product: { select: { name: true } } } } },
          orderBy: { createdAt: "desc" },
          take: 500,
        }),
        tx.cashierShift.findMany({
          where: {
            tenantId: auth.tenantId,
            status: "CLOSED",
            closedAt: { gte: win.from, lte: win.to },
          },
          include: { register: { select: { code: true } } },
          take: 200,
        }),
        tx.codSettlement.findMany({
          where: {
            tenantId: auth.tenantId,
            discrepancyTotal: { gt: 0 },
            settledAt: { gte: win.from, lte: win.to },
          },
          include: { courier: { select: { name: true } } },
          take: 200,
        }),
        tx.shipment.findMany({
          where: {
            tenantId: auth.tenantId,
            status: "DELIVERED",
            codAmount: { gt: 0 },
            codSettlementStatus: "PENDING",
          },
          include: { order: { select: { orderNumber: true } }, courier: { select: { name: true } } },
          take: 200,
        }),
        tx.expense.findMany({
          where: { tenantId: auth.tenantId, expenseDate: { gte: win.from, lte: win.to } },
          orderBy: { expenseDate: "asc" },
          take: 500,
        }),
        tx.supplierVariantCost.findMany({
          where: { tenantId: auth.tenantId },
          include: {
            supplier: { select: { name: true } },
            variant: { select: { sku: true, costPrice: true, product: { select: { name: true } } } },
          },
          take: 300,
        }),
        tx.productVariant.findMany({
          where: { tenantId: auth.tenantId, isActive: true, product: { status: "ACTIVE", trackInventory: true } },
          include: {
            product: { select: { name: true } },
            inventoryBalances: { select: { onHand: true } },
          },
          take: 300,
        }),
        tx.salesOrderItem.groupBy({
          by: ["variantId"],
          where: { tenantId: auth.tenantId, order: { status: { not: "CANCELLED" } } },
          _max: { createdAt: true },
        }),
      ]);

      const currency = tenant?.currency ?? "LKR";
      const maxDiscPct = Number(tenant?.maxCashierDiscountPct ?? 10);
      const minMarginPct = Number(tenant?.minMarginPct ?? 5);

      const confirmedLosses: ProfitLeakFinding[] = [];
      const potentialRisks: ProfitLeakFinding[] = [];
      const recoverableOutstanding: ProfitLeakFinding[] = [];
      const capitalTiedUp: ProfitLeakFinding[] = [];

      // A. Confirmed Losses: Damaged stock
      const damageMoves = stockMovements.filter((m) => m.movementType === "DAMAGE");
      if (damageMoves.length > 0) {
        const dmgCents = damageMoves.reduce(
          (s, m) => s + Math.abs(m.quantityDelta) * toCents(m.unitCost ?? m.variant.costPrice),
          0,
        );
        const dmgUnits = damageMoves.reduce((s, m) => s + Math.abs(m.quantityDelta), 0);
        confirmedLosses.push({
          id: "damaged-inventory",
          bucket: "CONFIRMED_LOSS",
          category: "Damaged inventory",
          severity: dmgCents >= 1000000 ? "HIGH" : "MEDIUM",
          title: `${dmgUnits} damaged unit(s) written off`,
          amount: fromCents(dmgCents),
          detail: `Recorded across ${damageMoves.length} damage movement(s) during the selected period.`,
          references: damageMoves.slice(0, 5).map((m) => `${m.variant.sku} (${m.referenceId ?? "Damage log"})`),
          recommendation: "Inspect storage handling, packaging quality, and supplier defect trends for affected SKUs.",
        });
      }

      // B. Confirmed Losses: Cashier shift short variances (negative variance = drawer short)
      const shortShifts = closedShifts.filter((s) => s.variance !== null && Number(s.variance) < -0.01);
      if (shortShifts.length > 0) {
        const shortCents = shortShifts.reduce((s, sh) => s + Math.abs(toCents(sh.variance)), 0);
        confirmedLosses.push({
          id: "shift-short-variances",
          bucket: "CONFIRMED_LOSS",
          category: "Cashier shift discrepancy",
          severity: shortCents >= 500000 ? "HIGH" : "MEDIUM",
          title: `${shortShifts.length} closed shift(s) reconciled below expected drawer cash`,
          amount: fromCents(shortCents),
          detail: "Differences between expected register cash and counted closing cash.",
          references: shortShifts.slice(0, 5).map((s) => `${s.register.code} (${s.closedAt?.toISOString().slice(0, 10)})`),
          recommendation: "Review cash-out vouchers, refund slips, and register handover counting procedures.",
        });
      }

      // C. Confirmed Losses: Courier COD settlement discrepancies
      if (codSettlements.length > 0) {
        const discCents = codSettlements.reduce((s, c) => s + toCents(c.discrepancyTotal), 0);
        confirmedLosses.push({
          id: "cod-settlement-discrepancies",
          bucket: "CONFIRMED_LOSS",
          category: "Courier COD discrepancy",
          severity: "HIGH",
          title: `${codSettlements.length} COD settlement(s) received below expected amount`,
          amount: fromCents(discCents),
          detail: "Expected COD parcel totals exceeded the settled payout amount.",
          references: codSettlements.slice(0, 5).map((c) => `${c.settlementNumber} (${c.courier?.name ?? "Courier"})`),
          recommendation: "Raise a reconciliation claim with the courier using the parcel tracking references.",
        });
      }

      // D. Potential Risks: Excessive discounts & below-margin sales & high-return products
      let excessiveDiscCents = 0;
      const excessiveDiscRefs: string[] = [];
      let belowMarginCents = 0;
      const belowMarginRefs: string[] = [];
      const prodReturns = new Map<string, { name: string; sold: number; returned: number; refundedCents: number }>();

      for (const o of orders) {
        const subCents = toCents(o.subtotal);
        const discCents = toCents(o.discountTotal);
        if (subCents > 0 && discCents > 0) {
          const pct = (discCents / subCents) * 100;
          if (pct > maxDiscPct) {
            excessiveDiscCents += discCents;
            excessiveDiscRefs.push(`${o.invoiceNumber} (${pct.toFixed(1)}%)`);
          }
        }
        const netRevCents = Math.max(0, toCents(o.grandTotal) - toCents(o.refundedTotal));
        const netCogsCents = o.items.reduce((s, i) => s + computeNetOrderLineMetrics(i).netCogsCents, 0);
        if (netRevCents > 0 && netCogsCents > 0) {
          const margin = ((netRevCents - netCogsCents) / netRevCents) * 100;
          if (margin < minMarginPct) {
            const targetRevCents = Math.round(netCogsCents / (1 - minMarginPct / 100));
            belowMarginCents += Math.max(0, targetRevCents - netRevCents);
            belowMarginRefs.push(`${o.invoiceNumber} (${margin.toFixed(1)}% margin)`);
          }
        }
        for (const item of o.items) {
          const pr = prodReturns.get(item.productId) ?? {
            name: item.productName,
            sold: 0,
            returned: 0,
            refundedCents: 0,
          };
          pr.sold += item.quantity;
          pr.returned += item.returnedQuantity;
          if (item.returnedQuantity > 0 && item.quantity > 0) {
            pr.refundedCents += Math.round((toCents(item.lineTotal) * item.returnedQuantity) / item.quantity);
          }
          prodReturns.set(item.productId, pr);
        }
      }

      if (excessiveDiscRefs.length > 0) {
        potentialRisks.push({
          id: "excessive-discounts",
          bucket: "POTENTIAL_RISK",
          category: "Excessive discounts",
          severity: excessiveDiscRefs.length >= 3 ? "HIGH" : "MEDIUM",
          title: `${excessiveDiscRefs.length} order(s) exceeded the ${maxDiscPct}% standard discount threshold`,
          amount: fromCents(excessiveDiscCents),
          detail: "Discounts above policy reduce realized selling prices and compress store margins.",
          references: excessiveDiscRefs.slice(0, 5),
          recommendation: "Review promotional approvals and tighten automated discount ceilings in Settings.",
        });
      }

      if (belowMarginRefs.length > 0) {
        potentialRisks.push({
          id: "below-margin-sales",
          bucket: "POTENTIAL_RISK",
          category: "Below-margin sales",
          severity: "HIGH",
          title: `${belowMarginRefs.length} order(s) closed below ${minMarginPct}% target gross margin`,
          amount: fromCents(belowMarginCents),
          detail: "Estimated margin gap relative to configured minimum margin policy.",
          references: belowMarginRefs.slice(0, 5),
          recommendation: "Audit selling prices against recent supplier unit cost changes.",
        });
      }

      // Unusual stock outbound adjustments (missing/unexplained stock reductions)
      const adjOutMoves = stockMovements.filter((m) => m.movementType === "ADJUSTMENT_OUT");
      if (adjOutMoves.length > 0) {
        const adjCents = adjOutMoves.reduce(
          (s, m) => s + Math.abs(m.quantityDelta) * toCents(m.unitCost ?? m.variant.costPrice),
          0,
        );
        const adjUnits = adjOutMoves.reduce((s, m) => s + Math.abs(m.quantityDelta), 0);
        potentialRisks.push({
          id: "unusual-stock-adjustments",
          bucket: "POTENTIAL_RISK",
          category: "Stock count variances",
          severity: adjUnits >= 5 ? "HIGH" : "MEDIUM",
          title: `${adjUnits} unit(s) removed via manual downward stock adjustments`,
          amount: fromCents(adjCents),
          detail: `Recorded across ${adjOutMoves.length} adjustment entry(ies) requiring routine stock-count review.`,
          references: adjOutMoves.slice(0, 5).map((m) => `${m.variant.sku} (${m.reason ?? "Stock adjustment"})`),
          recommendation: "Schedule a cycle count on affected locations and verify shelf vs system balances.",
        });
      }

      // High-return products (>= 20% return rate)
      const highReturnProds = Array.from(prodReturns.values()).filter(
        (p) => p.returned >= 1 && safePct(p.returned, p.sold) >= 20,
      );
      if (highReturnProds.length > 0) {
        const retValCents = highReturnProds.reduce((s, p) => s + p.refundedCents, 0);
        potentialRisks.push({
          id: "high-return-products",
          bucket: "POTENTIAL_RISK",
          category: "High-return products",
          severity: "MEDIUM",
          title: `${highReturnProds.length} product(s) show return rates of 20% or higher`,
          amount: fromCents(retValCents),
          detail: "Elevated return rates increase reverse-logistics effort and reduce realized sales.",
          references: highReturnProds
            .slice(0, 5)
            .map((p) => `${p.name} (${safePct(p.returned, p.sold)}% · ${p.returned}/${p.sold})`),
          recommendation: "Verify sizing charts, fabric descriptions, and pre-dispatch quality checks on these styles.",
        });
      }

      // Duplicate expense candidates (identical category + amount within 72 hours)
      const dupExpenseRefs: string[] = [];
      let dupExpenseCents = 0;
      for (let i = 1; i < expenses.length; i++) {
        const prev = expenses[i - 1]!;
        const curr = expenses[i]!;
        const within72h = Math.abs(curr.expenseDate.getTime() - prev.expenseDate.getTime()) <= 72 * 3_600_000;
        if (within72h && prev.category === curr.category && toCents(prev.amount) === toCents(curr.amount)) {
          dupExpenseCents += toCents(curr.amount);
          dupExpenseRefs.push(`${curr.category}: ${curr.description} (${curr.expenseDate.toISOString().slice(0, 10)})`);
        }
      }
      if (dupExpenseRefs.length > 0) {
        potentialRisks.push({
          id: "duplicate-expense-candidates",
          bucket: "POTENTIAL_RISK",
          category: "Duplicate expense candidates",
          severity: "MEDIUM",
          title: `${dupExpenseRefs.length} potentially duplicated expense entry(ies) detected`,
          amount: fromCents(dupExpenseCents),
          detail: "Same category and exact amount recorded within 72 hours.",
          references: dupExpenseRefs.slice(0, 5),
          recommendation: "Cross-check attached receipts to confirm whether both entries represent separate payments.",
        });
      }

      // Supplier purchase cost increases (>= 8% above variant baseline cost)
      const costHikes = supplierCosts.filter((sc) => {
        const base = Number(sc.variant.costPrice);
        const latest = Number(sc.unitCost);
        return base > 0 && latest >= base * 1.08;
      });
      if (costHikes.length > 0) {
        const deltaCents = costHikes.reduce(
          (s, sc) => s + Math.max(0, toCents(sc.unitCost) - toCents(sc.variant.costPrice)) * 10,
          0,
        );
        potentialRisks.push({
          id: "supplier-cost-increases",
          bucket: "POTENTIAL_RISK",
          category: "Supplier cost inflation",
          severity: "MEDIUM",
          title: `${costHikes.length} SKU(s) experienced ≥ 8% supplier purchase cost increases`,
          amount: fromCents(deltaCents),
          detail: "Estimated cost impact per 10-unit restock batch if retail prices remain unchanged.",
          references: costHikes
            .slice(0, 5)
            .map((sc) => `${sc.variant.sku} (${sc.supplier.name}: ${Number(sc.variant.costPrice)} → ${Number(sc.unitCost)})`),
          recommendation: "Compare alternate supplier quotes or review retail pricing using the What-If Simulator.",
        });
      }

      // E. Recoverable Outstanding: Overdue COD settlements (> 3 days delivered) & unpaid orders
      const threeDaysMs = 3 * 86_400_000;
      const nowMs = Date.now();
      const overdueCod = pendingCodShipments.filter(
        (s) => s.deliveredAt && nowMs - s.deliveredAt.getTime() > threeDaysMs,
      );
      if (overdueCod.length > 0) {
        const codCents = overdueCod.reduce((s, sh) => s + toCents(sh.codAmount), 0);
        recoverableOutstanding.push({
          id: "overdue-cod-settlements",
          bucket: "RECOVERABLE_OUTSTANDING",
          category: "Overdue COD payouts",
          severity: "HIGH",
          title: `${overdueCod.length} delivered COD parcel(s) awaiting settlement over 3 days`,
          amount: fromCents(codCents),
          detail: "Parcels marked delivered where courier cash remittance has not been settled yet.",
          references: overdueCod.slice(0, 5).map((s) => `${s.parcelNumber} (${s.order.orderNumber})`),
          recommendation: "Download the courier payout sheet and run CSV Reconciliation under Delivery.",
        });
      }

      const unpaidOrders = orders.filter(
        (o) => o.paymentStatus === "UNPAID" || o.paymentStatus === "PARTIALLY_PAID",
      );
      if (unpaidOrders.length > 0) {
        const dueCents = unpaidOrders.reduce(
          (s, o) => s + Math.max(0, toCents(o.grandTotal) - toCents(o.amountPaid)),
          0,
        );
        if (dueCents > 0) {
          recoverableOutstanding.push({
            id: "outstanding-customer-balances",
            bucket: "RECOVERABLE_OUTSTANDING",
            category: "Uncollected order balances",
            severity: "LOW",
            title: `${unpaidOrders.length} active order(s) with pending payment collection`,
            amount: fromCents(dueCents),
            detail: "Includes pending bank transfers and in-flight COD orders awaiting completion.",
            references: unpaidOrders.slice(0, 5).map((o) => o.orderNumber),
            recommendation: "Confirm pending bank slips and monitor COD delivery completion.",
          });
        }
      }

      // F. Capital Tied Up: Slow-moving / dead stock (>= 30 days since creation & >= 30d without sale)
      const lastSaleMap = new Map(salesByVariant.map((s) => [s.variantId, s._max.createdAt]));
      let deadCapCents = 0;
      const deadRefs: string[] = [];
      for (const v of deadCandidates) {
        const onHand = v.inventoryBalances.reduce((s, b) => s + b.onHand, 0);
        if (onHand <= 0) continue;
        const ageDays = Math.floor((nowMs - v.createdAt.getTime()) / 86_400_000);
        if (ageDays < 30) continue;
        const lastSale = lastSaleMap.get(v.id);
        const daysSinceSale = lastSale ? Math.floor((nowMs - lastSale.getTime()) / 86_400_000) : ageDays;
        if (daysSinceSale >= 30) {
          deadCapCents += onHand * toCents(v.costPrice);
          deadRefs.push(`${v.sku} (${onHand} units · ${daysSinceSale}d idle)`);
        }
      }
      if (deadRefs.length > 0) {
        capitalTiedUp.push({
          id: "slow-moving-capital",
          bucket: "CAPITAL_TIED_UP",
          category: "Slow-moving inventory",
          severity: deadCapCents >= 3000000 ? "HIGH" : "MEDIUM",
          title: `${deadRefs.length} SKU(s) have held unsold stock for 30+ days`,
          amount: fromCents(deadCapCents),
          detail: "Working capital invested at purchase cost in slow-moving inventory.",
          references: deadRefs.slice(0, 5),
          recommendation: "Open the Dead Stock report to plan curated bundles or seasonal promotions.",
        });
      }

      const sumBucket = (arr: ProfitLeakFinding[]) =>
        Number(arr.reduce((s, f) => s + f.amount, 0).toFixed(2));

      return {
        currency,
        period: { from: win.from.toISOString(), to: win.to.toISOString() },
        note: "Categories are reported separately and never combined into a single loss sum to prevent double-counting. Anomalies highlight operational review items and do not imply misconduct.",
        buckets: {
          confirmedLosses: {
            label: "Confirmed financial losses",
            total: sumBucket(confirmedLosses),
            count: confirmedLosses.length,
            findings: confirmedLosses,
          },
          potentialRisks: {
            label: "Potential financial risks",
            total: sumBucket(potentialRisks),
            count: potentialRisks.length,
            findings: potentialRisks,
          },
          recoverableOutstanding: {
            label: "Recoverable outstanding payments",
            total: sumBucket(recoverableOutstanding),
            count: recoverableOutstanding.length,
            findings: recoverableOutstanding,
          },
          capitalTiedUp: {
            label: "Capital tied up in slow-moving stock",
            total: sumBucket(capitalTiedUp),
            count: capitalTiedUp.length,
            findings: capitalTiedUp,
          },
        },
      };
    });
  }

  /* =============================================== 2. Business Health Score */
  async getBusinessHealthScore(auth: AuthContext, query: HealthScoreQueryDto) {
    const canSeeProfit = auth.permissions.includes("reports.profit");
    const win = resolveDateWindow(query.dateFrom, query.dateTo, 30);

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const [
        tenant,
        currOrders,
        prevOrdersAgg,
        variants,
        shipments,
        expensesAgg,
        customers,
      ] = await Promise.all([
        tx.tenant.findUnique({ where: { id: auth.tenantId }, select: { currency: true, lowStockThreshold: true } }),
        tx.salesOrder.findMany({
          where: { tenantId: auth.tenantId, status: { not: "CANCELLED" }, createdAt: { gte: win.from, lte: win.to } },
          select: {
            grandTotal: true,
            amountPaid: true,
            refundedTotal: true,
            items: { select: { quantity: true, returnedQuantity: true, unitCost: true, lineTotal: true } },
          },
          take: 3000,
        }),
        tx.salesOrder.aggregate({
          where: {
            tenantId: auth.tenantId,
            status: { not: "CANCELLED" },
            createdAt: { gte: win.prevFrom, lte: win.prevTo },
          },
          _sum: { grandTotal: true, refundedTotal: true },
        }),
        tx.productVariant.findMany({
          where: { tenantId: auth.tenantId, isActive: true, product: { status: "ACTIVE", trackInventory: true } },
          select: { reorderPoint: true, inventoryBalances: { select: { onHand: true, reserved: true } } },
          take: 500,
        }),
        tx.shipment.findMany({
          where: { tenantId: auth.tenantId, status: { not: "CANCELLED" }, createdAt: { gte: win.from, lte: win.to } },
          select: { status: true, estimatedDeliveryEnd: true, deliveredAt: true },
          take: 1000,
        }),
        tx.expense.aggregate({
          where: { tenantId: auth.tenantId, expenseDate: { gte: win.from, lte: win.to } },
          _sum: { amount: true },
        }),
        tx.customer.findMany({
          where: { tenantId: auth.tenantId, isActive: true },
          select: { _count: { select: { orders: true } } },
          take: 1000,
        }),
      ]);

      const currency = tenant?.currency ?? "LKR";
      const netSalesCents = currOrders.reduce((s, o) => s + Math.max(0, toCents(o.grandTotal) - toCents(o.refundedTotal)), 0);
      const prevNetSalesCents = Math.max(0, toCents(prevOrdersAgg._sum.grandTotal) - toCents(prevOrdersAgg._sum.refundedTotal));
      const paidCents = currOrders.reduce((s, o) => s + toCents(o.amountPaid), 0);
      const grossOrdersCents = currOrders.reduce((s, o) => s + toCents(o.grandTotal), 0);
      const netCogsCents = currOrders.reduce(
        (s, o) => s + o.items.reduce((is, i) => is + computeNetOrderLineMetrics(i).netCogsCents, 0),
        0,
      );
      const expensesCents = toCents(expensesAgg._sum.amount);

      const salesGrowth = growthPct(netSalesCents, prevNetSalesCents);
      const salesScore =
        currOrders.length === 0
          ? null
          : salesGrowth === null
            ? 70
            : Math.max(25, Math.min(100, Math.round(70 + salesGrowth * 0.6)));

      const marginPct = safePct(netSalesCents - netCogsCents, netSalesCents);
      const marginScore =
        currOrders.length === 0 || !canSeeProfit
          ? null
          : Math.max(15, Math.min(100, Math.round(marginPct * 1.9)));

      const thrDefault = tenant?.lowStockThreshold ?? 5;
      let healthySkus = 0;
      for (const v of variants) {
        const avail = Math.max(
          0,
          v.inventoryBalances.reduce((s, b) => s + b.onHand - b.reserved, 0),
        );
        if (avail > (v.reorderPoint > 0 ? v.reorderPoint : thrDefault)) healthySkus++;
      }
      const inventoryScore = variants.length === 0 ? null : Math.round((healthySkus / variants.length) * 100);

      const deliveredShips = shipments.filter((s) => s.status === "DELIVERED");
      const failedShips = shipments.filter((s) => s.status === "FAILED_DELIVERY" || s.status === "RETURNED");
      const deliveryScore =
        shipments.length === 0
          ? null
          : Math.max(
              20,
              Math.min(100, Math.round(92 - safePct(failedShips.length, shipments.length) * 2.5)),
            );

      const collectionRatio = safePct(paidCents, grossOrdersCents);
      const cashScore = currOrders.length === 0 ? null : Math.min(100, Math.round(collectionRatio));

      const buyers = customers.filter((c) => c._count.orders > 0);
      const repeatBuyers = buyers.filter((c) => c._count.orders >= 2);
      const retentionPct = safePct(repeatBuyers.length, buyers.length);
      const retentionScore = buyers.length === 0 ? null : Math.min(100, Math.round(45 + retentionPct * 0.85));

      const opexRatioPct = safePct(expensesCents, netSalesCents);
      const expenseScore =
        currOrders.length === 0 || !canSeeProfit
          ? null
          : expensesCents === 0
            ? 85
            : Math.max(20, Math.min(100, Math.round(105 - opexRatioPct * 1.1)));

      const factors: HealthFactorInput[] = [
        {
          key: "salesPerformance",
          label: "Sales performance",
          score: salesScore,
          weight: query.wSales ?? 20,
          summary:
            currOrders.length === 0
              ? "No recorded orders in this period yet."
              : `${currOrders.length} order(s), ${currency} ${fromCents(netSalesCents).toLocaleString()} net sales${salesGrowth !== null ? ` (${salesGrowth >= 0 ? "+" : ""}${salesGrowth}% vs prior period)` : ""}.`,
          recommendation: salesScore !== null && salesScore < 70 ? "Promote top-converting styles across WhatsApp & Instagram to grow order volume." : null,
        },
        {
          key: "grossMargins",
          label: "Gross margins",
          score: marginScore,
          weight: query.wMargins ?? 20,
          summary: !canSeeProfit
            ? "Margin metrics restricted to manager/owner roles."
            : currOrders.length === 0
              ? "Record sales to evaluate gross margins."
              : `Estimated gross margin is ${marginPct}%.`,
          recommendation: marginScore !== null && marginScore < 65 ? "Review discounting and supplier cost increases using the What-If Simulator." : null,
        },
        {
          key: "inventoryHealth",
          label: "Inventory health",
          score: inventoryScore,
          weight: query.wInventory ?? 15,
          summary:
            variants.length === 0
              ? "Add active products to evaluate stock health."
              : `${healthySkus} of ${variants.length} active variant(s) are above reorder points.`,
          recommendation: inventoryScore !== null && inventoryScore < 75 ? "Use the Smart Reorder Assistant to replenish low-stock variants before stockouts." : null,
        },
        {
          key: "deliveryPerformance",
          label: "Delivery performance",
          score: deliveryScore,
          weight: query.wDelivery ?? 15,
          summary:
            shipments.length === 0
              ? "No courier shipments recorded in this window."
              : `${deliveredShips.length}/${shipments.length} parcel(s) delivered, ${failedShips.length} failed/returned.`,
          recommendation: deliveryScore !== null && deliveryScore < 80 ? "Compare courier failure and delay rates under Customer & Delivery Analytics." : null,
        },
        {
          key: "cashCollection",
          label: "Cash collection",
          score: cashScore,
          weight: query.wCash ?? 10,
          summary:
            currOrders.length === 0
              ? "No receivables recorded yet."
              : `${collectionRatio}% of order value collected in cash, card, bank transfer, or settled COD.`,
          recommendation: cashScore !== null && cashScore < 85 ? "Reconcile pending COD payouts and confirm outstanding bank transfer slips." : null,
        },
        {
          key: "customerRetention",
          label: "Customer retention",
          score: retentionScore,
          weight: query.wRetention ?? 10,
          summary:
            buyers.length === 0
              ? "Link orders to customer profiles to measure retention."
              : `${repeatBuyers.length} of ${buyers.length} customer(s) (${retentionPct}%) placed repeat orders.`,
          recommendation: retentionScore !== null && retentionScore < 70 ? "Follow up with returning customers and reward loyalty points on repeat orders." : null,
        },
        {
          key: "expenseManagement",
          label: "Expense management",
          score: expenseScore,
          weight: query.wExpenses ?? 10,
          summary: !canSeeProfit
            ? "Expense ratios restricted to manager/owner roles."
            : currOrders.length === 0
              ? "Record sales and operating expenses to evaluate cost efficiency."
              : `Operating expenses represent ${opexRatioPct}% of net sales.`,
          recommendation: expenseScore !== null && expenseScore < 65 ? "Audit top expense categories and check for duplicate expense entries." : null,
        },
      ];

      const { overallScore, status } = computeWeightedHealthScore(factors);
      return {
        currency,
        period: { from: win.from.toISOString(), to: win.to.toISOString() },
        overallScore,
        status,
        disclosure:
          "Rule-based transparent operational index computed from persisted business records — not a predictive machine learning model.",
        factors,
      };
    });
  }

  /* ============================================ 3. Smart What-If Simulator */
  async simulateWhatIf(auth: AuthContext, dto: WhatIfSimulationDto) {
    const win = resolveDateWindow(dto.dateFrom, dto.dateTo, 90);

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const [tenant, orders, expensesAgg] = await Promise.all([
        tx.tenant.findUnique({ where: { id: auth.tenantId }, select: { currency: true } }),
        tx.salesOrder.findMany({
          where: { tenantId: auth.tenantId, status: { not: "CANCELLED" }, createdAt: { gte: win.from, lte: win.to } },
          select: {
            subtotal: true,
            discountTotal: true,
            deliveryCharge: true,
            items: { select: { quantity: true, returnedQuantity: true, unitPrice: true, unitCost: true } },
          },
          take: 3000,
        }),
        tx.expense.aggregate({
          where: { tenantId: auth.tenantId, expenseDate: { gte: win.from, lte: win.to } },
          _sum: { amount: true },
        }),
      ]);

      let unitsSold = 0;
      let grossProductRevCents = 0;
      let totalCostCents = 0;
      let totalSubCents = 0;
      let totalDiscCents = 0;
      let totalDelivRevCents = 0;

      for (const o of orders) {
        totalSubCents += toCents(o.subtotal);
        totalDiscCents += toCents(o.discountTotal);
        totalDelivRevCents += toCents(o.deliveryCharge);
        for (const i of o.items) {
          const netQty = Math.max(0, i.quantity - i.returnedQuantity);
          unitsSold += netQty;
          grossProductRevCents += toCents(i.unitPrice) * netQty;
          totalCostCents += toCents(i.unitCost) * netQty;
        }
      }

      const avgUnitSellingPrice = unitsSold > 0 ? fromCents(Math.round(grossProductRevCents / unitsSold)) : 0;
      const avgUnitCost = unitsSold > 0 ? fromCents(Math.round(totalCostCents / unitsSold)) : 0;
      const avgDiscountPct = safePct(totalDiscCents, totalSubCents);
      const deliveryRevenue = fromCents(totalDelivRevCents);
      const operatingExpenses = fromCents(toCents(expensesAgg._sum.amount));

      const baseline = {
        unitsSold,
        avgUnitSellingPrice,
        avgUnitCost,
        avgDiscountPct,
        deliveryRevenue,
        deliveryCost: deliveryRevenue, // baseline courier cost proxy when separate courier invoices aren't entered
        operatingExpenses,
      };

      const result = runWhatIfSimulation(baseline, {
        sellingPriceChangePct: dto.sellingPriceChangePct,
        purchaseCostChangePct: dto.purchaseCostChangePct,
        discountPct: dto.discountPct,
        salesQuantityChangePct: dto.salesQuantityChangePct,
        deliveryChargeChangePct: dto.deliveryChargeChangePct ?? 0,
        deliveryCostChangePct: dto.deliveryCostChangePct ?? 0,
        operatingExpensesChangePct: dto.operatingExpensesChangePct ?? 0,
      });

      return {
        currency: tenant?.currency ?? "LKR",
        hasBaselineData: unitsSold > 0,
        period: { from: win.from.toISOString(), to: win.to.toISOString(), days: win.days },
        baseline,
        assumptions: [
          "Hypothetical simulation — no actual prices, inventory, or financial records are modified.",
          "Baseline unit price, unit cost, and operating expenses are derived from persisted orders and expenses in the selected period.",
          "Assumes product mix stays constant across simulated volume changes.",
        ],
        ...result,
      };
    });
  }

  /* ============================================ 4. Smart Reorder Assistant */
  async getReorderRecommendations(auth: AuthContext, query: ReorderAssistantQueryDto) {
    const canSeeProfit = auth.permissions.includes("reports.profit");
    const lookbackDays = query.lookbackDays ?? 60;
    const safetyStockDays = query.safetyStockDays ?? 4;
    const targetCoverDays = query.targetCoverDays ?? 21;
    const since = new Date(Date.now() - lookbackDays * 86_400_000);

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const [tenant, variants, salesAgg, openPoItems] = await Promise.all([
        tx.tenant.findUnique({ where: { id: auth.tenantId }, select: { currency: true } }),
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
                supplier: { select: { id: true, code: true, name: true, leadTimeDays: true } },
                images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 1, select: { id: true } },
              },
            },
            inventoryBalances: { select: { onHand: true, reserved: true } },
            supplierCosts: {
              orderBy: [{ isPreferred: "desc" }, { updatedAt: "desc" }],
              take: 1,
              include: { supplier: { select: { id: true, code: true, name: true, leadTimeDays: true } } },
            },
          },
          take: 500,
        }),
        tx.salesOrderItem.groupBy({
          by: ["variantId"],
          where: {
            tenantId: auth.tenantId,
            order: { status: { not: "CANCELLED" }, createdAt: { gte: since } },
          },
          _sum: { quantity: true, returnedQuantity: true },
        }),
        tx.purchaseOrderItem.findMany({
          where: {
            tenantId: auth.tenantId,
            purchaseOrder: { status: { in: ["APPROVED", "PARTIALLY_RECEIVED"] } },
          },
          select: { variantId: true, orderedQuantity: true, receivedQuantity: true },
        }),
      ]);

      const currency = tenant?.currency ?? "LKR";
      const soldMap = new Map(
        salesAgg.map((s) => [s.variantId, Math.max(0, (s._sum.quantity ?? 0) - (s._sum.returnedQuantity ?? 0))]),
      );
      const incomingMap = new Map<string, number>();
      for (const poi of openPoItems) {
        const rem = Math.max(0, poi.orderedQuantity - poi.receivedQuantity);
        incomingMap.set(poi.variantId, (incomingMap.get(poi.variantId) ?? 0) + rem);
      }

      const recommendations = variants.map((v) => {
        const onHand = v.inventoryBalances.reduce((s, b) => s + b.onHand, 0);
        const reserved = v.inventoryBalances.reduce((s, b) => s + b.reserved, 0);
        const available = Math.max(0, onHand - reserved);
        const incomingQty = incomingMap.get(v.id) ?? 0;
        const preferredCost = v.supplierCosts[0];
        const supplier = preferredCost?.supplier ?? v.product.supplier ?? null;
        const leadTimeDays = preferredCost?.leadTimeDays ?? supplier?.leadTimeDays ?? 7;
        const unitCost = Number(preferredCost?.unitCost ?? v.costPrice);
        const soldInWindow = soldMap.get(v.id) ?? 0;

        const stat = calculateStatisticalReorder({
          unitsSoldInWindow: soldInWindow,
          windowDays: lookbackDays,
          availableStock: available,
          incomingOrderedQty: incomingQty,
          leadTimeDays,
          safetyStockDays,
          targetCoverDays,
          minOrderQty: Math.max(1, v.reorderQuantity),
          reorderPointFallback: Math.max(1, v.reorderPoint),
        });

        return {
          variantId: v.id,
          productId: v.product.id,
          productName: v.product.name,
          variantName: v.name,
          sku: v.sku,
          primaryImageUrl: v.product.images[0]?.id ? `/media/products/${v.product.images[0].id}` : null,
          supplier,
          leadTimeDays,
          onHand,
          reserved,
          available,
          incomingQty,
          unitsSoldInWindow: soldInWindow,
          ...(canSeeProfit
            ? {
                unitCost,
                estimatedOrderCost: Number((unitCost * stat.recommendedOrderQty).toFixed(2)),
              }
            : {}),
          ...stat,
        };
      });

      const priorityOrder: Record<string, number> = {
        OUT_OF_STOCK: 0,
        CRITICAL: 1,
        REORDER_SOON: 2,
        HEALTHY: 3,
        INSUFFICIENT_DATA: 4,
      };
      recommendations.sort(
        (a, b) => (priorityOrder[a.urgency] ?? 5) - (priorityOrder[b.urgency] ?? 5) || b.recommendedOrderQty - a.recommendedOrderQty,
      );

      const actionable = recommendations.filter((r) => r.recommendedOrderQty > 0);
      return {
        currency,
        methodology:
          "Transparent statistical demand calculation using historical daily velocity, supplier lead time, safety stock, and MOQ — not a trained ML model.",
        parameters: { lookbackDays, safetyStockDays, targetCoverDays },
        actionableCount: actionable.length,
        totalRecommendedUnits: actionable.reduce((s, r) => s + r.recommendedOrderQty, 0),
        ...(canSeeProfit
          ? {
              totalEstimatedBudget: Number(
                actionable.reduce((s, r) => s + (r.estimatedOrderCost ?? 0), 0).toFixed(2),
              ),
            }
          : {}),
        disclosure: OPERATIONAL_DISCLOSURE,
        items: recommendations,
      };
    });
  }

  /** Converts approved reorder suggestions into a DRAFT Purchase Order (never auto-submitted). */
  async createDraftPoFromRecommendations(
    auth: AuthContext,
    dto: CreateDraftPoFromReorderDto,
    requestId?: string,
  ) {
    return this.purchases.createPurchaseOrder(
      auth,
      {
        supplierId: dto.supplierId,
        locationId: dto.locationId,
        approveImmediately: false,
        notes: dto.notes?.trim() || "Draft purchase order generated from Smart Reorder Assistant",
        items: dto.items,
      },
      requestId,
    );
  }

  /* ============================================ 5. Personal Business Assistant */
  async askBusinessAssistant(auth: AuthContext, dto: BusinessAssistantChatDto) {
    const q = dto.message.trim().toLowerCase();
    const canSeeProfit = auth.permissions.includes("reports.profit");
    const canSeeFinance = auth.permissions.includes("finance.read");
    const canReadInventory = auth.permissions.includes("inventory.read");

    const fmt = (currency: string, n: number) =>
      `${n < 0 ? "-" : ""}${currency} ${Math.round(Math.abs(n)).toLocaleString("en-US")}`;

    const defaultSuggestions = [
      "How are my sales and profit this quarter?",
      "Which products are best-selling?",
      "Any profit leaks or risks right now?",
      "What items need reordering?",
    ];

    // 1. Profit Leaks / Risks / Discrepancies
    if (/(leak|loss|risk|variance|shortage|damage|discrepancy|padu|paadu|audit|anomal)/i.test(q)) {
      if (!canSeeProfit) {
        return {
          reply:
            "Profit leak and financial discrepancy details are restricted to manager or owner accounts. I can still help you with sales volume, product demand, or order tracking.",
          metrics: [],
          links: [{ label: "Open Reports", href: "/app/reports" }],
          suggestions: ["How are my sales?", "Which products are best-selling?", "How are deliveries performing?"],
          answeredAt: new Date().toISOString(),
          disclosure: "Data-grounded Velnora Business Assistant — answers calculated live from your store records.",
        };
      }
      const leaks = await this.detectProfitLeaks(auth);
      const b = leaks.buckets;
      const topFindings = [
        ...b.confirmedLosses.findings,
        ...b.potentialRisks.findings,
        ...b.recoverableOutstanding.findings,
        ...b.capitalTiedUp.findings,
      ].slice(0, 3);
      const summaryLines =
        topFindings.length > 0
          ? topFindings.map((f) => `• ${f.category}: ${f.title} (${fmt(leaks.currency, f.amount)})`).join("\n")
          : "No active profit leak items were flagged in the last 90 days.";
      return {
        reply: `Here is your live 90-day Profit Leak breakdown (kept in four separate categories without double-counting):\n\n${summaryLines}`,
        metrics: [
          { label: "Confirmed losses", value: fmt(leaks.currency, b.confirmedLosses.total) },
          { label: "Potential risks", value: fmt(leaks.currency, b.potentialRisks.total) },
          { label: "Recoverable balances", value: fmt(leaks.currency, b.recoverableOutstanding.total) },
          { label: "Capital tied up", value: fmt(leaks.currency, b.capitalTiedUp.total) },
        ],
        links: [{ label: "Open Profit Leak Detector", href: "/app/ai" }],
        suggestions: ["What is my business health score?", "Show slow-moving dead stock", "Pending COD settlements?"],
        answeredAt: new Date().toISOString(),
        disclosure: "Data-grounded Velnora Business Assistant — answers calculated live from your store records.",
      };
    }

    // 2. Dead Stock / Slow-Moving Inventory
    if (/(dead stock|slow|unsold|ageing|aging|idle|stuck stock)/i.test(q)) {
      const dead = await this.analytics.getDeadStock(auth, { daysThreshold: 30, minQty: 1 });
      const top = dead.items.slice(0, 3);
      const listText =
        top.length > 0
          ? top
              .map(
                (i) =>
                  `• ${i.productName} (${i.variantName}) — ${i.onHand} units, ${i.inventoryAgeDays}d old${i.capitalTiedUp !== undefined ? `, ${fmt(dead.currency, i.capitalTiedUp)} tied up` : ""}`,
              )
              .join("\n")
          : "Great news — no stocked items have gone 30+ days without a sale.";
      return {
        reply: `I scanned your active inventory for items aged 30+ days without recent sales (${dead.newlyIntroducedCount} newly introduced SKU(s) are safely excluded):\n\n${listText}`,
        metrics: [
          { label: "Slow-moving SKUs", value: String(dead.affectedVariantsCount) },
          { label: "Units affected", value: String(dead.totalUnitsAffected) },
          ...(dead.totalCapitalTiedUp !== undefined
            ? [{ label: "Capital tied up", value: fmt(dead.currency, dead.totalCapitalTiedUp) }]
            : [{ label: "Retail at risk", value: fmt(dead.currency, dead.totalRetailValueAtRisk) }]),
        ],
        links: [{ label: "View Dead Stock Detector", href: "/app/reports" }],
        suggestions: ["What items need reordering?", "Which products are best-selling?", "Any profit leaks?"],
        answeredAt: new Date().toISOString(),
        disclosure: "Data-grounded Velnora Business Assistant — answers calculated live from your store records.",
      };
    }

    // 3. Reorder / Low Stock / Inventory
    if (/(reorder|restock|low stock|out of stock|inventory|stock|badu|adu)/i.test(q)) {
      if (!canReadInventory) {
        return {
          reply: "Your role does not include inventory read access.",
          metrics: [],
          links: [],
          suggestions: defaultSuggestions,
          answeredAt: new Date().toISOString(),
          disclosure: "Data-grounded Velnora Business Assistant — answers calculated live from your store records.",
        };
      }
      const reo = await this.getReorderRecommendations(auth, {
        lookbackDays: 60,
        safetyStockDays: 4,
        targetCoverDays: 21,
      });
      const urgent = reo.items.filter((i) => i.recommendedOrderQty > 0).slice(0, 4);
      const detail =
        urgent.length > 0
          ? urgent
              .map(
                (i) =>
                  `• ${i.productName} (${i.variantName}) — ${i.available} avail, order ${i.recommendedOrderQty} units (${i.supplier?.name ?? "No supplier"})`,
              )
              .join("\n")
          : "All tracked SKUs are currently above their statistical reorder points.";
      return {
        reply: `Based on your 60-day sales velocity, supplier lead times, and safety buffer, ${reo.actionableCount} SKU(s) are ready for replenishment:\n\n${detail}`,
        metrics: [
          { label: "SKUs to reorder", value: String(reo.actionableCount) },
          { label: "Recommended units", value: reo.totalRecommendedUnits.toLocaleString("en-US") },
          ...(reo.totalEstimatedBudget !== undefined
            ? [{ label: "Est. restock budget", value: fmt(reo.currency, reo.totalEstimatedBudget) }]
            : []),
        ],
        links: [
          { label: "Open Reorder Assistant", href: "/app/ai" },
          { label: "View Inventory", href: "/app/inventory" },
        ],
        suggestions: ["Show slow-moving dead stock", "How are my sales?", "Any profit leaks?"],
        answeredAt: new Date().toISOString(),
        disclosure: "Data-grounded Velnora Business Assistant — answers calculated live from your store records.",
      };
    }

    // 4. Fashion / Best Selling / Sizes / Colours
    if (/(best|top selling|popular|size|colour|color|fashion|product|style|dress|shirt)/i.test(q)) {
      const fashion = await this.analytics.getFashionIntelligence(auth, {});
      const top3 = fashion.bestSelling.slice(0, 3);
      const topSize = fashion.sizeDemand[0];
      const topColour = fashion.colourDemand[0];
      const list =
        top3.length > 0
          ? top3
              .map((p, idx) => `${idx + 1}. ${p.productName} — ${p.unitsSold} sold (${fmt(fashion.currency, p.netRevenue)})`)
              .join("\n")
          : "No product sales recorded in the last 90 days yet.";
      return {
        reply: `Here are your top-performing products over the last ${fashion.windowDays} days:\n\n${list}${topSize ? `\n\nMost requested size: ${topSize.size} (${topSize.unitsSold} units)` : ""}${topColour ? ` · Leading colour: ${topColour.colour} (${topColour.unitsSold} units).` : ""}`,
        metrics: [
          ...(top3[0] ? [{ label: "Top seller", value: top3[0].productName }] : []),
          ...(topSize ? [{ label: "Top size", value: `${topSize.size} (${topSize.unitsSold})` }] : []),
          ...(topColour ? [{ label: "Top colour", value: `${topColour.colour} (${topColour.unitsSold})` }] : []),
        ],
        links: [
          { label: "Open Fashion Analytics", href: "/app/reports" },
          { label: "View Products", href: "/app/products" },
        ],
        suggestions: ["Show slow-moving dead stock", "What items need reordering?", "How are my sales and profit?"],
        answeredAt: new Date().toISOString(),
        disclosure: "Data-grounded Velnora Business Assistant — answers calculated live from your store records.",
      };
    }

    // 5. Delivery, Couriers & COD
    if (/(cod|courier|delivery|parcel|shipment|domex|pronto|track|dispatch)/i.test(q)) {
      const [overview, cd] = await Promise.all([
        this.analytics.getExecutiveOverview(auth, { dateFrom: new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10) }),
        this.analytics.getCustomerDeliveryAnalytics(auth, {}),
      ]);
      const courierLines =
        cd.courierComparison.length > 0
          ? cd.courierComparison
              .map(
                (c) =>
                  `• ${c.name}: ${c.deliveredCount}/${c.totalParcels} delivered · ${c.failedDeliveryRatePct}% fail/return · Pending COD ${fmt(cd.currency, c.pendingCodAmount)}`,
              )
              .join("\n")
          : "No courier shipments recorded in the last 90 days.";
      return {
        reply: `Here is your live Delivery & COD summary:\n\n${courierLines}`,
        metrics: [
          { label: "Total shipments (90d)", value: String(cd.deliverySummary.totalShipments) },
          { label: "Pending COD", value: fmt(overview.currency, overview.kpis.pendingCodSettlements) },
          {
            label: "Avg COD payout",
            value: cd.deliverySummary.avgCodSettlementHours !== null ? `${cd.deliverySummary.avgCodSettlementHours} hrs` : "—",
          },
        ],
        links: [
          { label: "Open Delivery & COD", href: "/app/delivery" },
          { label: "Customer & Delivery Report", href: "/app/reports" },
        ],
        suggestions: ["Any profit leaks?", "How are my customers?", "What is my business health score?"],
        answeredAt: new Date().toISOString(),
        disclosure: "Data-grounded Velnora Business Assistant — answers calculated live from your store records.",
      };
    }

    // 6. Customers / VIP / Retention
    if (/(customer|vip|returning|retention|ltv|buyer|client)/i.test(q)) {
      const cd = await this.analytics.getCustomerDeliveryAnalytics(auth, {});
      const cm = cd.customerMetrics;
      return {
        reply: `You currently have ${cm.totalCustomers} customer profile(s) (${cm.activeBuyers} active buyers). Your returning customer rate is ${cm.returningCustomerRatePct}% with an average lifetime value of ${fmt(cd.currency, cm.averageLifetimeValue)} and ${cm.averagePurchaseFrequency}× orders per buyer.\n\nSegments: ${cm.segmentBreakdown.VIP} VIP · ${cm.segmentBreakdown.RETURNING} Returning · ${cm.segmentBreakdown.NEW} New · ${cm.segmentBreakdown.AT_RISK} At risk.`,
        metrics: [
          { label: "Returning rate", value: `${cm.returningCustomerRatePct}%` },
          { label: "Avg lifetime value", value: fmt(cd.currency, cm.averageLifetimeValue) },
          { label: "Online share", value: `${cd.channelSplit.onlineChannels.sharePct}%` },
        ],
        links: [
          { label: "Open Customers CRM", href: "/app/customers" },
          { label: "View Retention Report", href: "/app/reports" },
        ],
        suggestions: ["How are deliveries performing?", "Which products are best-selling?", "How are my sales?"],
        answeredAt: new Date().toISOString(),
        disclosure: "Data-grounded Velnora Business Assistant — answers calculated live from your store records.",
      };
    }

    // 7. Business Health Score
    if (/(health|score|rating|overall|kohomada|status)/i.test(q)) {
      const health = await this.getBusinessHealthScore(auth, {
        dateFrom: new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10),
      });
      const weak = health.factors.filter((f) => f.score !== null && f.score < 70).slice(0, 2);
      const focusNote =
        weak.length > 0
          ? `\n\nKey area(s) to improve:\n${weak.map((w) => `• ${w.label} (${w.score}/100): ${w.recommendation ?? w.summary}`).join("\n")}`
          : "\n\nAll scored operational pillars are performing well.";
      return {
        reply:
          health.overallScore !== null
            ? `Your Velnora Business Health Score is ${health.overallScore}/100 (${health.status.replace(/_/g, " ").toLowerCase()}) across 7 live operational pillars.${focusNote}`
            : "Your store does not have enough transaction history yet to calculate a composite Business Health Score. Start recording sales and inventory movements to unlock your live score.",
        metrics: [
          { label: "Health score", value: health.overallScore !== null ? `${health.overallScore} / 100` : "No data" },
          ...health.factors
            .filter((f) => f.score !== null)
            .slice(0, 2)
            .map((f) => ({ label: f.label, value: `${f.score}/100` })),
        ],
        links: [{ label: "Open Business Health Score", href: "/app/ai" }],
        suggestions: ["Any profit leaks?", "How are my sales and profit?", "What items need reordering?"],
        answeredAt: new Date().toISOString(),
        disclosure: "Data-grounded Velnora Business Assistant — answers calculated live from your store records.",
      };
    }

    // 8. Sales, Profit, Expenses, Suppliers or General Business Snapshot (default)
    const isToday = /(today|ada|now)/i.test(q);
    const windowDays = isToday ? 1 : 90;
    const overview = await this.analytics.getExecutiveOverview(auth, {
      dateFrom: new Date(Date.now() - windowDays * 86_400_000).toISOString().slice(0, 10),
    });
    const k = overview.kpis;

    const profitRestricted = /(profit|margin|expense|cost|laba|viyadam)/i.test(q) && !canSeeProfit && !canSeeFinance;
    if (profitRestricted) {
      return {
        reply: `Profit and operating expense details require manager or owner permission. Over the last ${windowDays === 1 ? "24 hours" : "90 days"}, your store recorded ${k.orderCount} order(s) totaling ${fmt(overview.currency, k.netSales)} in net sales.`,
        metrics: [
          { label: "Net sales", value: fmt(overview.currency, k.netSales) },
          { label: "Orders", value: String(k.orderCount) },
          { label: "Avg order", value: fmt(overview.currency, k.averageOrderValue) },
        ],
        links: [{ label: "Open Reports", href: "/app/reports" }],
        suggestions: ["Which products are best-selling?", "What items need reordering?", "How are deliveries performing?"],
        answeredAt: new Date().toISOString(),
        disclosure: "Data-grounded Velnora Business Assistant — answers calculated live from your store records.",
      };
    }

    const periodLabel = isToday ? "in the last 24 hours" : "over the last 90 days";
    const profitClause =
      canSeeProfit && k.estimatedGrossProfit !== undefined
        ? ` Estimated gross profit is ${fmt(overview.currency, k.estimatedGrossProfit)} (${k.grossMarginPct ?? 0}% margin).`
        : "";
    const opexClause =
      canSeeFinance && k.operatingExpenses !== undefined
        ? ` Operating expenses are ${fmt(overview.currency, k.operatingExpenses)}${k.estimatedOperatingProfit !== undefined ? `, leaving an estimated operating profit of ${fmt(overview.currency, k.estimatedOperatingProfit)}` : ""}.`
        : "";
    const payableClause =
      canSeeFinance && k.outstandingSupplierPayments !== undefined && k.outstandingSupplierPayments > 0
        ? ` Supplier payables outstanding: ${fmt(overview.currency, k.outstandingSupplierPayments)}.`
        : "";

    return {
      reply: `Here is your live store snapshot ${periodLabel}: ${k.orderCount} order(s) generating ${fmt(overview.currency, k.netSales)} in net sales (AOV ${fmt(overview.currency, k.averageOrderValue)}).${profitClause}${opexClause}${payableClause}`,
      metrics: [
        { label: "Net sales", value: fmt(overview.currency, k.netSales) },
        ...(canSeeProfit && k.estimatedGrossProfit !== undefined
          ? [{ label: "Est. gross profit", value: fmt(overview.currency, k.estimatedGrossProfit) }]
          : []),
        ...(canSeeProfit && canSeeFinance && k.estimatedOperatingProfit !== undefined
          ? [{ label: "Est. op. profit", value: fmt(overview.currency, k.estimatedOperatingProfit) }]
          : [{ label: "Orders", value: String(k.orderCount) }]),
        { label: "Pending COD", value: fmt(overview.currency, k.pendingCodSettlements) },
      ],
      links: [
        { label: "Executive Dashboard", href: "/app/reports" },
        { label: "Decision Intelligence", href: "/app/ai" },
      ],
      suggestions: defaultSuggestions,
      answeredAt: new Date().toISOString(),
      disclosure: "Data-grounded Velnora Business Assistant — answers calculated live from your store records.",
    };
  }
}

