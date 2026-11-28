import { describe, expect, it } from "vitest";
import { addToCart, change, computeTotals, setQty } from "./cart";
import { forecastVariant } from "./forecast";
import { simulate } from "./simulator";
import { reconcileCod } from "./cod";
import { syncQueue } from "./offline";
import { businessHealth, DEFAULT_WEIGHTS } from "./health";
import { detectLeaks } from "./leaks";
import { answerQuestion, detectIntent } from "./assistant";
import { applySale, applyStatus, initialData, snapshotOf } from "@/store/retail";
import { DEMO_TODAY } from "@/data/seed";

describe("cart", () => {
  it("adds and validates stock", () => {
    let r = addToCart([], "v1", 3, 2);
    expect(r.ok && r.lines).toEqual([{ variantId: "v1", qty: 2 }]);
    r = addToCart(r.lines, "v1", 3, 2);
    expect(r.ok).toBe(false);
    expect(addToCart([], "v1", 0).ok).toBe(false);
    expect(addToCart([], "v1", 5, 0).ok).toBe(false);
  });
  it("sets quantity and removes at zero", () => {
    const l = [{ variantId: "v1", qty: 2 }];
    expect(setQty(l, "v1", 0, 5)).toEqual({ ok: true, lines: [] });
    expect(setQty(l, "v1", 9, 5).ok).toBe(false);
  });
  it("computes totals with discount before tax", () => {
    expect(computeTotals(10000, { type: "percent", value: 10 }, 8)).toEqual({ subtotal: 10000, discount: 1000, taxable: 9000, tax: 720, total: 9720 });
    expect(computeTotals(1000, { type: "fixed", value: 5000 }, 18).total).toBe(0);
    expect(computeTotals(1000, null, -5).tax).toBe(0);
    expect(change(9720, 10000)).toBe(280);
  });
});

describe("forecast", () => {
  it("applies the documented baseline formula", () => {
    const daily = [2, 2, 2, 2];
    const r = forecastVariant({ daily, stock: 10, leadTimeDays: 10, coverDays: 20, now: DEMO_TODAY });
    expect(r.avgDaily).toBe(2);
    expect(r.safetyStock).toBe(0);
    expect(r.reorderPoint).toBe(20);
    expect(r.recommendedQty).toBe(50);
    expect(r.daysCover).toBe(5);
    expect(r.status).toBe("critical");
  });
  it("handles no demand", () => {
    const r = forecastVariant({ daily: [0, 0], stock: 4, leadTimeDays: 5, now: DEMO_TODAY });
    expect(r.daysCover).toBeNull();
    expect(r.stockoutDate).toBeNull();
    expect(r.status).toBe("ok");
  });
});

describe("simulator", () => {
  it("calculates scenario outputs", () => {
    const r = simulate({ price: 1000, cost: 500, discountPct: 10, units: 100, deliveryPerUnit: 50, campaignCost: 5000, returnPct: 0 });
    expect(r.revenue).toBe(90000);
    expect(r.grossProfit).toBe(40000);
    expect(r.contribution).toBe(30000);
    expect(r.breakEvenUnits).toBe(15);
    expect(r.marginPct).toBeCloseTo(44.44, 1);
  });
  it("reports no break-even when unit contribution is negative", () => {
    expect(simulate({ price: 600, cost: 590, discountPct: 0, units: 10, deliveryPerUnit: 50, campaignCost: 100, returnPct: 0 }).breakEvenUnits).toBeNull();
  });
});

describe("cod reconciliation", () => {
  const d = (id: string, tracking: string, cod: number) => ({ id, orderId: id, courier: "X", tracking, cod, status: "delivered" as const, date: "", cost: 0 });
  it("classifies matched, partial, missing, duplicate", () => {
    const s = (t: string, amount: number, n = 1) => ({ id: t + n, courier: "X", tracking: t, amount, date: "" });
    const r = reconcileCod([d("1", "A", 1000), d("2", "B", 1000), d("3", "C", 1000), d("4", "D", 1000)], [s("A", 1000), s("B", 800), s("D", 1000), s("D", 1000, 2)]);
    expect(r.counts).toEqual({ matched: 1, partial: 1, missing: 1, duplicate: 1 });
    expect(r.missingAmount).toBe(1000);
    expect(r.shortfall).toBe(200);
    expect(r.duplicateExcess).toBe(1000);
  });
});

describe("offline sync", () => {
  it("is idempotent for duplicate keys", () => {
    const q = (key: string) => ({ key, createdAt: "", items: [], total: 1 });
    const first = syncQueue([q("a"), q("b")], []);
    expect(first.accepted).toHaveLength(2);
    const second = syncQueue([q("a")], first.serverKeys);
    expect(second.accepted).toHaveLength(0);
    expect(second.duplicates).toHaveLength(1);
    expect(syncQueue([q("c"), q("c")], []).duplicates).toHaveLength(1);
  });
});

describe("shared store logic", () => {
  const data = initialData();
  const v = data.variants.find((x) => x.stock >= 3)!;
  it("a sale updates stock, orders and movements together", () => {
    const { data: next, result } = applySale(data, { lines: [{ variantId: v.id, qty: 2 }], discount: { type: "percent", value: 10 }, taxRatePct: 0, payMethod: "cash" });
    expect(result.ok).toBe(true);
    expect(next.variants.find((x) => x.id === v.id)!.stock).toBe(v.stock - 2);
    expect(next.orders.length).toBe(data.orders.length + 1);
    expect(next.orders[0].discount).toBeGreaterThan(0);
    expect(next.movements[0].delta).toBe(-2);
  });
  it("rejects overselling and empty carts", () => {
    expect(applySale(data, { lines: [{ variantId: v.id, qty: v.stock + 1 }], discount: null, taxRatePct: 0, payMethod: "cash" }).result.ok).toBe(false);
    expect(applySale(data, { lines: [], discount: null, taxRatePct: 0, payMethod: "cash" }).result.ok).toBe(false);
  });
  it("cancelling restores stock once", () => {
    const { data: a, result } = applySale(data, { lines: [{ variantId: v.id, qty: 1 }], discount: null, taxRatePct: 0, payMethod: "cod", channel: "whatsapp" });
    if (!result.ok) throw new Error();
    const b = applyStatus(a, result.order.id, "cancelled");
    expect(b.variants.find((x) => x.id === v.id)!.stock).toBe(v.stock);
    expect(applyStatus(b, result.order.id, "cancelled")).toBe(b);
  });
  it("shipping a social order creates a delivery", () => {
    const { data: a, result } = applySale(data, { lines: [{ variantId: v.id, qty: 1 }], discount: null, taxRatePct: 0, payMethod: "cod", channel: "instagram" });
    if (!result.ok) throw new Error();
    const b = applyStatus(a, result.order.id, "shipped");
    expect(b.deliveries[0].orderId).toBe(result.order.id);
    expect(b.deliveries[0].cod).toBe(result.order.total);
  });
});

describe("intelligence on seeded data", () => {
  const snap = snapshotOf(initialData());
  it("health score is deterministic, bounded and weighted", () => {
    const h = businessHealth(snap);
    expect(h).toEqual(businessHealth(snapshotOf(initialData())));
    expect(h.total).toBeGreaterThanOrEqual(0);
    expect(h.total).toBeLessThanOrEqual(100);
    const manual = Math.round(h.components.reduce((a, c) => a + c.score * c.weight, 0) / Object.values(DEFAULT_WEIGHTS).reduce((a, b) => a + b, 0));
    expect(h.total).toBe(manual);
  });
  it("detects the seeded leak patterns with calculations", () => {
    const ids = detectLeaks(snap).map((l) => l.id);
    for (const id of ["margin", "discount", "delivery", "dead", "refund"]) expect(ids).toContain(id);
    detectLeaks(snap).forEach((l) => expect(l.calculation.length).toBeGreaterThan(0));
  });
  it("assistant answers deterministically in both languages", () => {
    expect(detectIntent("How were sales this week?")).toBe("sales");
    expect(detectIntent("තොග තත්ත්වය")).toBe("inventory");
    expect(answerQuestion("profit?", snap, "en").text).toContain("gross profit");
    expect(answerQuestion("ලාභය කීයද", snap, "si").text).toContain("දළ ලාභය");
    expect(answerQuestion("zzz", snap, "en").intent).toBe("unknown");
  });
});
