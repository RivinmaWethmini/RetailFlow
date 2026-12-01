import {
  bucketKeyInTimezone,
  calculateStatisticalReorder,
  computeNetOrderLineMetrics,
  computeWeightedHealthScore,
  extractFashionAttributes,
  growthPct,
  resolveDateWindow,
  runWhatIfSimulation,
} from "../src/modules/analytics/financial-metrics.util";

describe("Phase 3.6 Centralized Financial & Statistical Calculations", () => {
  it("computes exact proportional net revenue & COGS for partial and full returns", () => {
    const partial = computeNetOrderLineMetrics({
      quantity: 4,
      returnedQuantity: 1,
      unitCost: 1500,
      lineTotal: 10000,
    });
    expect(partial).toEqual({
      netQty: 3,
      netRevenueCents: 750000,
      netCogsCents: 450000,
      grossProfitCents: 300000,
    });

    const full = computeNetOrderLineMetrics({
      quantity: 2,
      returnedQuantity: 2,
      unitCost: 2200,
      lineTotal: 9000,
    });
    expect(full).toEqual({ netQty: 0, netRevenueCents: 0, netCogsCents: 0, grossProfitCents: 0 });
  });

  it("extracts fashion size & colour cleanly from optionValues or Slash-separated variant names", () => {
    expect(extractFashionAttributes("Sand / M", {})).toEqual({ colour: "Sand", size: "M" });
    expect(extractFashionAttributes("XL / Forest", {})).toEqual({ colour: "Forest", size: "XL" });
    expect(extractFashionAttributes("Custom", { Colour: "Ivory", Size: "32" })).toEqual({
      colour: "Ivory",
      size: "32",
    });
  });

  it("resolves timezone buckets and equal-length preceding comparison windows accurately", () => {
    const d = new Date("2026-11-15T20:30:00.000Z"); // 2026-11-16 02:00 in Asia/Colombo (+05:30)
    expect(bucketKeyInTimezone(d, "Asia/Colombo", "daily")).toBe("2026-11-16");
    expect(bucketKeyInTimezone(d, "Asia/Colombo", "monthly")).toBe("2026-11");
    expect(bucketKeyInTimezone(d, "Asia/Colombo", "yearly")).toBe("2026");

    const win = resolveDateWindow("2026-11-01", "2026-11-30");
    expect(win.days).toBe(30);
    expect(win.prevTo.getTime()).toBeLessThan(win.from.getTime());
    expect(growthPct(15000, 10000)).toBe(50);
    expect(growthPct(0, 0)).toBeNull();
  });

  it("computes transparent weighted business health score and handles insufficient data", () => {
    const empty = computeWeightedHealthScore([
      { key: "salesPerformance", label: "Sales", score: null, weight: 20, summary: "No data", recommendation: null },
    ]);
    expect(empty.status).toBe("INSUFFICIENT_DATA");
    expect(empty.overallScore).toBeNull();

    const strong = computeWeightedHealthScore([
      { key: "salesPerformance", label: "Sales", score: 90, weight: 50, summary: "Growing", recommendation: null },
      { key: "grossMargins", label: "Margins", score: 80, weight: 50, summary: "Healthy", recommendation: null },
    ]);
    expect(strong.overallScore).toBe(85);
    expect(strong.status).toBe("STRONG");
  });

  it("simulates What-If pricing, cost, discount, volume & OPEX changes and break-even quantity", () => {
    const sim = runWhatIfSimulation(
      {
        unitsSold: 100,
        avgUnitSellingPrice: 5000,
        avgUnitCost: 2500,
        avgDiscountPct: 0,
        deliveryRevenue: 10000,
        deliveryCost: 10000,
        operatingExpenses: 100000,
      },
      {
        sellingPriceChangePct: 10, // 5500
        purchaseCostChangePct: 0, // 2500
        discountPct: 0,
        salesQuantityChangePct: 0, // 100
        deliveryChargeChangePct: 0,
        deliveryCostChangePct: 0,
        operatingExpensesChangePct: 0,
      },
    );
    expect(sim.current.revenue).toBe(510000);
    expect(sim.current.grossProfit).toBe(250000);
    expect(sim.current.operatingProfit).toBe(150000);
    expect(sim.current.breakEvenUnits).toBe(40); // 100,000 / 2,500
    expect(sim.simulated.revenue).toBe(560000);
    expect(sim.deltas.operatingProfit).toBe(50000);
    expect(sim.simulated.breakEvenUnits).toBe(34); // ceil(100,000 / 3,000)
  });

  it("calculates statistical reorder quantities with lead time, safety stock & MOQ", () => {
    const rec = calculateStatisticalReorder({
      unitsSoldInWindow: 60,
      windowDays: 30, // 2/day
      availableStock: 10,
      incomingOrderedQty: 0,
      leadTimeDays: 7,
      safetyStockDays: 3, // 6 units
      targetCoverDays: 21, // target = 2*(7+21)+6 = 62
      minOrderQty: 20,
      reorderPointFallback: 5,
    });
    expect(rec.sufficientData).toBe(true);
    expect(rec.avgDailyDemand).toBe(2);
    expect(rec.daysOfInventoryRemaining).toBe(5);
    expect(rec.urgency).toBe("CRITICAL");
    expect(rec.recommendedOrderQty).toBe(52); // 62 - 10
  });
});

