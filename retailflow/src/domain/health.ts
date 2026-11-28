import type { Snapshot } from "./types";
import { isActive, kpis, ordersInWindow, orderRevenue, orderCogs, retention, score100, stockValue } from "./analytics";
import { reconcileCod } from "./cod";
import { clamp } from "@/lib/utils";

export type HealthKey = "cash" | "inventory" | "retention" | "sales" | "fulfillment" | "returns";
export interface HealthComponent {
  key: HealthKey; label: string; weight: number; score: number; value: string;
  factors: string[]; actions: string[];
}
export type HealthWeights = Record<HealthKey, number>;
export const DEFAULT_WEIGHTS: HealthWeights = { cash: 20, inventory: 15, retention: 15, sales: 20, fulfillment: 15, returns: 15 };

const DAY = 864e5;

/**
 * Transparent weighted score. Every component is a deterministic formula over the shared demo data;
 * there is no randomness and no machine-learning prediction involved.
 */
export function businessHealth(s: Snapshot, weights: HealthWeights = DEFAULT_WEIGHTS, days = 30) {
  const k = kpis(s, days);
  const cur = ordersInWindow(s.orders, s.now, days).filter(isActive);

  // Cash flow: 50% collection rate + 50% gross-profit coverage of expenses
  const collected = cur.filter((o) => o.paid).reduce((a, o) => a + o.total, 0);
  const billed = cur.reduce((a, o) => a + o.total, 0);
  const collectionRate = billed ? collected / billed : 1;
  const exp = s.expenses.filter((e) => new Date(e.date).getTime() > s.now.getTime() - days * DAY).reduce((a, e) => a + e.amount, 0);
  const coverage = exp ? Math.min(1, k.grossProfit / exp) : 1;
  const cash = score100(100 * (0.5 * collectionRate + 0.5 * coverage));

  // Inventory health
  const lowVariants = s.variants.filter((v) => v.stock <= v.reorderPoint).length;
  const lowShare = s.variants.length ? lowVariants / s.variants.length : 0;
  const recent = new Set(ordersInWindow(s.orders, s.now, 45).filter(isActive).flatMap((o) => o.lines.map((l) => l.productId)));
  const costOf = new Map(s.products.map((p) => [p.id, p.cost]));
  const totalVal = stockValue(s) || 1;
  const deadVal = s.variants.filter((v) => !recent.has(v.productId)).reduce((a, v) => a + v.stock * (costOf.get(v.productId) ?? 0), 0);
  const deadShare = deadVal / totalVal;
  const inventory = score100(100 * (1 - lowShare * 0.6 - deadShare * 0.4));

  // Retention (target: 50% repeat buyers)
  const ret = retention(s);
  const retention_ = score100((ret.rate / 50) * 100);

  // Sales: growth vs previous period, 0% growth = 50 pts, +20% = 100 pts
  const growth = k.revenueChange;
  const sales = score100(50 + growth * 2.5);

  // Fulfillment: shipped-channel orders older than 5 days that were completed
  const ship = ordersInWindow(s.orders, s.now, 60).filter((o) => o.channel !== "store" && o.status !== "cancelled" && new Date(o.date).getTime() < s.now.getTime() - 5 * DAY);
  const done = ship.filter((o) => o.status === "delivered" || o.status === "completed" || o.status === "returned").length;
  const fulfilRate = ship.length ? done / ship.length : 1;
  const fulfillment = score100(fulfilRate * 100);

  // Returns: 0% = 100 pts, 10%+ = 0 pts
  const all = ordersInWindow(s.orders, s.now, 60).filter((o) => o.status !== "cancelled");
  const returned = all.filter((o) => o.status === "returned").length;
  const returnRate = all.length ? (returned / all.length) * 100 : 0;
  const returns = score100(100 - returnRate * 10);

  const cod = reconcileCod(s.deliveries, s.settlements);

  const comps: HealthComponent[] = [
    { key: "cash", label: "Cash flow", weight: weights.cash, score: cash, value: `${(collectionRate * 100).toFixed(0)}% collected`,
      factors: [`Collection rate ${(collectionRate * 100).toFixed(1)}% of billed value (weight 50%)`, `Gross profit covers ${(coverage * 100).toFixed(0)}% of ${days}-day expenses (weight 50%)`],
      actions: cod.counts.missing + cod.counts.partial > 0 ? [`Chase ${cod.counts.missing} missing and ${cod.counts.partial} short COD settlements`] : ["Collections look healthy"] },
    { key: "inventory", label: "Inventory health", weight: weights.inventory, score: inventory, value: `${lowVariants} low-stock SKUs`,
      factors: [`${lowVariants} of ${s.variants.length} variants at or below reorder point (${(lowShare * 100).toFixed(1)}%, penalty ×0.6)`, `Dead stock is ${(deadShare * 100).toFixed(1)}% of stock value (penalty ×0.4)`],
      actions: ["Review the reorder suggestions in Predictive Stock", deadVal > 0 ? "Mark down or bundle products with no sales in 45 days" : "No dead stock detected"] },
    { key: "retention", label: "Customer retention", weight: weights.retention, score: retention_, value: `${ret.rate.toFixed(0)}% repeat buyers`,
      factors: [`${ret.repeat} of ${ret.buyers} identified buyers ordered 2+ times`, "Target repeat rate: 50% = 100 points"],
      actions: ["Use CRM follow-up reminders for customers without a repeat purchase"] },
    { key: "sales", label: "Sales performance", weight: weights.sales, score: sales, value: `${growth >= 0 ? "+" : ""}${growth.toFixed(1)}% vs prior`,
      factors: [`Net sales ${days}d vs previous ${days}d: ${growth.toFixed(1)}%`, "0% growth = 50 points, +20% = 100 points"],
      actions: [growth < 0 ? "Sales are down — review channel mix and discount strategy" : "Sustain momentum on best-selling products"] },
    { key: "fulfillment", label: "Order fulfillment", weight: weights.fulfillment, score: fulfillment, value: `${(fulfilRate * 100).toFixed(0)}% closed`,
      factors: [`${done} of ${ship.length} dispatched orders older than 5 days are closed`],
      actions: ["Follow up on parcels still in transit beyond 5 days"] },
    { key: "returns", label: "Return rate", weight: weights.returns, score: returns, value: `${returnRate.toFixed(1)}% returned`,
      factors: [`${returned} of ${all.length} orders returned (60d)`, "0% = 100 points, 10%+ = 0 points"],
      actions: ["Inspect products with the highest return rate (see Profit Leak Detector)"] },
  ];
  const wsum = comps.reduce((a, c) => a + c.weight, 0) || 1;
  const total = Math.round(comps.reduce((a, c) => a + c.score * c.weight, 0) / wsum);
  return { total: clamp(total, 0, 100), components: comps };
}

export const healthBand = (n: number) => (n >= 75 ? "Strong" : n >= 55 ? "Stable" : "Needs attention");

// re-export for leaks to avoid circulars
export { orderRevenue, orderCogs };
