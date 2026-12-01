import type { Prisma } from "@prisma/client";

/**
 * Centralized authoritative financial calculation definitions for Velnora BI & Intelligence.
 * Uses integer minor units (cents) throughout to prevent binary floating-point rounding drift.
 *
 * Disclosure: Operational management metrics derived from persisted business records —
 * not an audited statutory financial statement.
 */

export const OPERATIONAL_DISCLOSURE =
  "Operational management analytics derived from recorded transactions — not an audited statutory accounting statement.";

export function toCents(val: number | Prisma.Decimal | string | null | undefined): number {
  if (val === null || val === undefined) return 0;
  return Math.round(Number(val) * 100);
}

export function fromCents(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

export function safePct(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Number(((numerator / denominator) * 100).toFixed(2));
}

export function growthPct(current: number, previous: number): number | null {
  if (previous <= 0) return current > 0 ? 100 : null;
  return Number((((current - previous) / previous) * 100).toFixed(2));
}

export function dateKeyInTimezone(date: Date, timeZone: string): string {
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

export type TimeGranularity = "daily" | "weekly" | "monthly" | "yearly";

export function bucketKeyInTimezone(date: Date, timeZone: string, granularity: TimeGranularity): string {
  const isoDay = dateKeyInTimezone(date, timeZone); // YYYY-MM-DD
  if (granularity === "daily") return isoDay;
  if (granularity === "monthly") return isoDay.slice(0, 7); // YYYY-MM
  if (granularity === "yearly") return isoDay.slice(0, 4); // YYYY

  // ISO week start (Monday) from YYYY-MM-DD in UTC calendar math
  const [y, m, d] = isoDay.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1));
  const dayOfWeek = dt.getUTCDay(); // 0=Sun..6=Sat
  const diffToMon = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  dt.setUTCDate(dt.getUTCDate() + diffToMon);
  return dt.toISOString().slice(0, 10);
}

export interface DateWindow {
  from: Date;
  to: Date;
  prevFrom: Date;
  prevTo: Date;
  days: number;
}

/** Resolves bounded date window + equal-length preceding comparison period. */
export function resolveDateWindow(dateFrom?: string, dateTo?: string, defaultDays = 30): DateWindow {
  const now = new Date();
  let to = dateTo ? new Date(dateTo) : now;
  if (Number.isNaN(to.getTime())) to = now;
  if (dateTo && /^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
    to = new Date(`${dateTo}T23:59:59.999Z`);
  }

  let from = dateFrom ? new Date(dateFrom) : new Date(to.getTime() - (defaultDays - 1) * 86_400_000);
  if (Number.isNaN(from.getTime())) {
    from = new Date(to.getTime() - (defaultDays - 1) * 86_400_000);
  }
  if (dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
    from = new Date(`${dateFrom}T00:00:00.000Z`);
  }

  if (from.getTime() > to.getTime()) {
    const tmp = from;
    from = to;
    to = tmp;
  }

  // Bound max analytical window to 730 days to protect DB memory
  const maxSpanMs = 730 * 86_400_000;
  if (to.getTime() - from.getTime() > maxSpanMs) {
    from = new Date(to.getTime() - maxSpanMs);
  }

  const spanMs = Math.max(86_400_000, to.getTime() - from.getTime());
  const days = Math.max(1, Math.round(spanMs / 86_400_000));
  const prevTo = new Date(from.getTime() - 1);
  const prevFrom = new Date(prevTo.getTime() - spanMs);

  return { from, to, prevFrom, prevTo, days };
}

/** Computes net line revenue & net COGS excluding returned quantities proportionally. */
export function computeNetOrderLineMetrics(item: {
  quantity: number;
  returnedQuantity: number;
  unitCost: number | Prisma.Decimal;
  lineTotal: number | Prisma.Decimal;
}): { netQty: number; netRevenueCents: number; netCogsCents: number; grossProfitCents: number } {
  const netQty = Math.max(0, item.quantity - item.returnedQuantity);
  if (netQty <= 0 || item.quantity <= 0) {
    return { netQty: 0, netRevenueCents: 0, netCogsCents: 0, grossProfitCents: 0 };
  }
  const lineTotalCents = toCents(item.lineTotal);
  const netRevenueCents = Math.round((lineTotalCents * netQty) / item.quantity);
  const netCogsCents = toCents(item.unitCost) * netQty;
  return {
    netQty,
    netRevenueCents,
    netCogsCents,
    grossProfitCents: netRevenueCents - netCogsCents,
  };
}

/** Parse size & colour labels cleanly from optionValues JSON or "Colour / Size" variant names. */
export function extractFashionAttributes(
  variantName: string,
  optionValues: unknown,
): { colour: string | null; size: string | null } {
  let colour: string | null = null;
  let size: string | null = null;

  if (optionValues && typeof optionValues === "object" && !Array.isArray(optionValues)) {
    const rec = optionValues as Record<string, unknown>;
    for (const [k, v] of Object.entries(rec)) {
      if (typeof v !== "string" || !v.trim()) continue;
      const key = k.toLowerCase();
      if (key.includes("size")) size = v.trim();
      else if (key.includes("col")) colour = v.trim();
    }
  }

  if (!colour || !size) {
    const parts = variantName
      .split("/")
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length >= 2) {
      const sizeTokens = new Set(["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL", "OS", "ONE SIZE", "FREE", "STD", "STANDARD", "28", "30", "32", "34", "36", "38", "40", "42", "44"]);
      const secondUpper = parts[1]!.toUpperCase();
      const firstUpper = parts[0]!.toUpperCase();
      if (sizeTokens.has(secondUpper) || /^\d{2}$/.test(secondUpper)) {
        colour = colour ?? parts[0]!;
        size = size ?? parts[1]!;
      } else if (sizeTokens.has(firstUpper)) {
        size = size ?? parts[0]!;
        colour = colour ?? parts[1]!;
      } else {
        colour = colour ?? parts[0]!;
        size = size ?? parts[1]!;
      }
    }
  }

  return { colour, size };
}

/* ------------------------------------------- Business Health Score Formula */
export interface HealthFactorInput {
  key:
    | "salesPerformance"
    | "grossMargins"
    | "inventoryHealth"
    | "deliveryPerformance"
    | "cashCollection"
    | "customerRetention"
    | "expenseManagement";
  label: string;
  score: number | null; // 0..100 or null when insufficient data
  weight: number;
  summary: string;
  recommendation: string | null;
}

export function computeWeightedHealthScore(factors: HealthFactorInput[]): {
  overallScore: number | null;
  status: "INSUFFICIENT_DATA" | "STRONG" | "HEALTHY" | "NEEDS_ATTENTION" | "CRITICAL";
  activeWeightSum: number;
} {
  const scored = factors.filter((f) => f.score !== null && f.weight > 0);
  if (scored.length === 0) {
    return { overallScore: null, status: "INSUFFICIENT_DATA", activeWeightSum: 0 };
  }
  const activeWeightSum = scored.reduce((s, f) => s + f.weight, 0);
  const weighted = scored.reduce((s, f) => s + (f.score! * f.weight) / activeWeightSum, 0);
  const overallScore = Math.max(0, Math.min(100, Math.round(weighted)));
  const status =
    overallScore >= 80
      ? "STRONG"
      : overallScore >= 65
        ? "HEALTHY"
        : overallScore >= 45
          ? "NEEDS_ATTENTION"
          : "CRITICAL";
  return { overallScore, status, activeWeightSum };
}

/* --------------------------------------------- Smart What-If Simulation Math */
export interface WhatIfBaseline {
  unitsSold: number;
  avgUnitSellingPrice: number;
  avgUnitCost: number;
  avgDiscountPct: number;
  deliveryRevenue: number;
  deliveryCost: number;
  operatingExpenses: number;
}

export interface WhatIfParams {
  sellingPriceChangePct: number;
  purchaseCostChangePct: number;
  discountPct: number;
  salesQuantityChangePct: number;
  deliveryChargeChangePct: number;
  deliveryCostChangePct: number;
  operatingExpensesChangePct: number;
}

export interface WhatIfResult {
  current: {
    unitsSold: number;
    revenue: number;
    grossProfit: number;
    grossMarginPct: number;
    operatingProfit: number;
    breakEvenUnits: number | null;
  };
  simulated: {
    unitsSold: number;
    revenue: number;
    grossProfit: number;
    grossMarginPct: number;
    operatingProfit: number;
    breakEvenUnits: number | null;
  };
  deltas: {
    revenue: number;
    grossProfit: number;
    grossMarginPctPts: number;
    operatingProfit: number;
  };
}

export function runWhatIfSimulation(base: WhatIfBaseline, params: WhatIfParams): WhatIfResult {
  const calc = (
    units: number,
    unitPrice: number,
    unitCost: number,
    discPct: number,
    delivRev: number,
    delivCost: number,
    opex: number,
  ) => {
    const netUnitPrice = Math.max(0, unitPrice * (1 - Math.max(0, Math.min(95, discPct)) / 100));
    const productRev = netUnitPrice * units;
    const revenue = Number((productRev + delivRev).toFixed(2));
    const cogs = Number((unitCost * units).toFixed(2));
    const grossProfit = Number((revenue - cogs - delivCost).toFixed(2));
    const grossMarginPct = safePct(grossProfit, revenue);
    const operatingProfit = Number((grossProfit - opex).toFixed(2));
    const unitContribution = netUnitPrice - unitCost;
    const fixedCosts = opex + delivCost;
    const breakEvenUnits =
      unitContribution > 0 ? Math.ceil(Math.max(0, fixedCosts - delivRev) / unitContribution) : null;
    return { unitsSold: Math.round(units), revenue, grossProfit, grossMarginPct, operatingProfit, breakEvenUnits };
  };

  const current = calc(
    base.unitsSold,
    base.avgUnitSellingPrice,
    base.avgUnitCost,
    base.avgDiscountPct,
    base.deliveryRevenue,
    base.deliveryCost,
    base.operatingExpenses,
  );

  const simUnits = Math.max(0, Math.round(base.unitsSold * (1 + params.salesQuantityChangePct / 100)));
  const simUnitPrice = Math.max(0, base.avgUnitSellingPrice * (1 + params.sellingPriceChangePct / 100));
  const simUnitCost = Math.max(0, base.avgUnitCost * (1 + params.purchaseCostChangePct / 100));
  const simDelivRev = Math.max(0, base.deliveryRevenue * (1 + params.deliveryChargeChangePct / 100));
  const simDelivCost = Math.max(0, base.deliveryCost * (1 + params.deliveryCostChangePct / 100));
  const simOpex = Math.max(0, base.operatingExpenses * (1 + params.operatingExpensesChangePct / 100));

  const simulated = calc(simUnits, simUnitPrice, simUnitCost, params.discountPct, simDelivRev, simDelivCost, simOpex);

  return {
    current,
    simulated,
    deltas: {
      revenue: Number((simulated.revenue - current.revenue).toFixed(2)),
      grossProfit: Number((simulated.grossProfit - current.grossProfit).toFixed(2)),
      grossMarginPctPts: Number((simulated.grossMarginPct - current.grossMarginPct).toFixed(2)),
      operatingProfit: Number((simulated.operatingProfit - current.operatingProfit).toFixed(2)),
    },
  };
}

/* ------------------------------------------- Statistical Reorder Assistant */
export interface ReorderCalculationInput {
  unitsSoldInWindow: number;
  windowDays: number;
  availableStock: number;
  incomingOrderedQty: number;
  leadTimeDays: number;
  safetyStockDays: number;
  targetCoverDays: number;
  minOrderQty: number;
  reorderPointFallback: number;
}

export function calculateStatisticalReorder(input: ReorderCalculationInput): {
  sufficientData: boolean;
  avgDailyDemand: number;
  daysOfInventoryRemaining: number | null;
  safetyStockUnits: number;
  reorderTriggerLevel: number;
  targetStockLevel: number;
  recommendedOrderQty: number;
  urgency: "OUT_OF_STOCK" | "CRITICAL" | "REORDER_SOON" | "HEALTHY" | "INSUFFICIENT_DATA";
  explanation: string;
} {
  const effectiveStock = input.availableStock + input.incomingOrderedQty;
  if (input.unitsSoldInWindow <= 0 || input.windowDays <= 0) {
    const fallbackNeeded = input.availableStock <= input.reorderPointFallback;
    return {
      sufficientData: false,
      avgDailyDemand: 0,
      daysOfInventoryRemaining: null,
      safetyStockUnits: 0,
      reorderTriggerLevel: input.reorderPointFallback,
      targetStockLevel: Math.max(input.reorderPointFallback, input.minOrderQty),
      recommendedOrderQty: fallbackNeeded ? Math.max(input.minOrderQty, input.reorderPointFallback * 2 - effectiveStock, 0) : 0,
      urgency: input.availableStock <= 0 ? "OUT_OF_STOCK" : fallbackNeeded ? "REORDER_SOON" : "INSUFFICIENT_DATA",
      explanation: fallbackNeeded
        ? `No recent sales in the last ${input.windowDays} days, but available stock (${input.availableStock}) is at or below reorder point (${input.reorderPointFallback}).`
        : `Insufficient sales history in the last ${input.windowDays} days to calculate statistical demand.`,
    };
  }

  const avgDailyDemand = Number((input.unitsSoldInWindow / input.windowDays).toFixed(3));
  const daysOfInventoryRemaining =
    avgDailyDemand > 0 ? Number((input.availableStock / avgDailyDemand).toFixed(1)) : null;
  const safetyStockUnits = Math.ceil(avgDailyDemand * input.safetyStockDays);
  const reorderTriggerLevel = Math.max(
    input.reorderPointFallback,
    Math.ceil(avgDailyDemand * input.leadTimeDays) + safetyStockUnits,
  );
  const targetStockLevel = Math.ceil(avgDailyDemand * (input.leadTimeDays + input.targetCoverDays)) + safetyStockUnits;
  const rawShortfall = Math.max(0, targetStockLevel - effectiveStock);
  const recommendedOrderQty =
    effectiveStock <= reorderTriggerLevel && rawShortfall > 0
      ? Math.max(input.minOrderQty, rawShortfall)
      : 0;

  let urgency: "OUT_OF_STOCK" | "CRITICAL" | "REORDER_SOON" | "HEALTHY" = "HEALTHY";
  if (input.availableStock <= 0) urgency = "OUT_OF_STOCK";
  else if (daysOfInventoryRemaining !== null && daysOfInventoryRemaining <= input.leadTimeDays) urgency = "CRITICAL";
  else if (recommendedOrderQty > 0) urgency = "REORDER_SOON";

  const explanation =
    recommendedOrderQty > 0
      ? `Avg demand ${avgDailyDemand.toFixed(2)} units/day × (${input.leadTimeDays}d lead + ${input.targetCoverDays}d cover) + ${safetyStockUnits} safety stock = target ${targetStockLevel}; minus ${effectiveStock} available/incoming (MOQ ${input.minOrderQty}) → order ${recommendedOrderQty}.`
      : `Available + incoming stock (${effectiveStock}) covers ${daysOfInventoryRemaining ?? 0} days at ${avgDailyDemand.toFixed(2)} units/day (above trigger ${reorderTriggerLevel}).`;

  return {
    sufficientData: true,
    avgDailyDemand,
    daysOfInventoryRemaining,
    safetyStockUnits,
    reorderTriggerLevel,
    targetStockLevel,
    recommendedOrderQty,
    urgency,
    explanation,
  };
}

