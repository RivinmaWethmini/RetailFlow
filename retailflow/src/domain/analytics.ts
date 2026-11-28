import type { Order, Snapshot } from "./types";
import { clamp } from "@/lib/utils";

const DAY = 864e5;
export const isActive = (o: Order) => o.status !== "cancelled" && o.status !== "returned";
/** Net sales: after discount, excluding tax and delivery fees. */
export const orderRevenue = (o: Order) => o.subtotal - o.discount;
export const orderCogs = (o: Order) => o.lines.reduce((s, l) => s + l.qty * l.unitCost, 0);
export const dayKey = (iso: string | Date) => (typeof iso === "string" ? iso : iso.toISOString()).slice(0, 10);

export function ordersInWindow(orders: Order[], now: Date, days: number, offsetDays = 0) {
  const end = now.getTime() - offsetDays * DAY;
  const start = end - days * DAY;
  return orders.filter((o) => {
    const t = new Date(o.date).getTime();
    return t > start && t <= end;
  });
}

export function dailySeries(orders: Order[], now: Date, days: number) {
  const out: { date: string; revenue: number; profit: number; orders: number }[] = [];
  const map = new Map<string, { revenue: number; profit: number; orders: number }>();
  for (const o of orders) {
    if (!isActive(o)) continue;
    const k = dayKey(o.date);
    const e = map.get(k) ?? { revenue: 0, profit: 0, orders: 0 };
    e.revenue += orderRevenue(o); e.profit += orderRevenue(o) - orderCogs(o); e.orders += 1;
    map.set(k, e);
  }
  for (let i = days - 1; i >= 0; i--) {
    const k = dayKey(new Date(now.getTime() - i * DAY));
    const e = map.get(k) ?? { revenue: 0, profit: 0, orders: 0 };
    out.push({ date: k, ...e });
  }
  return out;
}

export interface Kpis {
  revenue: number; grossProfit: number; margin: number; orders: number; aov: number;
  prevRevenue: number; revenueChange: number; refunds: number;
}

export function kpis(s: Snapshot, days: number): Kpis {
  const cur = ordersInWindow(s.orders, s.now, days).filter(isActive);
  const prev = ordersInWindow(s.orders, s.now, days, days).filter(isActive);
  const revenue = cur.reduce((a, o) => a + orderRevenue(o), 0);
  const cogs = cur.reduce((a, o) => a + orderCogs(o), 0);
  const prevRevenue = prev.reduce((a, o) => a + orderRevenue(o), 0);
  const refunds = ordersInWindow(s.orders, s.now, days).reduce((a, o) => a + o.refunded, 0);
  return {
    revenue, grossProfit: revenue - cogs, margin: revenue ? ((revenue - cogs) / revenue) * 100 : 0,
    orders: cur.length, aov: cur.length ? revenue / cur.length : 0, prevRevenue,
    revenueChange: prevRevenue ? ((revenue - prevRevenue) / prevRevenue) * 100 : 0, refunds,
  };
}

export function productPerformance(s: Snapshot, days: number) {
  const map = new Map<string, { id: string; name: string; units: number; revenue: number; profit: number; discount: number; gross: number }>();
  for (const o of ordersInWindow(s.orders, s.now, days).filter(isActive)) {
    const ratio = o.subtotal ? o.discount / o.subtotal : 0;
    for (const l of o.lines) {
      const e = map.get(l.productId) ?? { id: l.productId, name: l.name, units: 0, revenue: 0, profit: 0, discount: 0, gross: 0 };
      const gross = l.qty * l.unitPrice;
      const net = gross * (1 - ratio);
      e.units += l.qty; e.revenue += net; e.gross += gross; e.discount += gross - net; e.profit += net - l.qty * l.unitCost;
      map.set(l.productId, e);
    }
  }
  return [...map.values()].map((e) => ({ ...e, margin: e.revenue ? (e.profit / e.revenue) * 100 : 0 })).sort((a, b) => b.revenue - a.revenue);
}

export function retention(s: Snapshot) {
  const counts = new Map<string, number>();
  for (const o of s.orders.filter(isActive)) if (o.customerId) counts.set(o.customerId, (counts.get(o.customerId) ?? 0) + 1);
  const buyers = counts.size;
  const repeat = [...counts.values()].filter((c) => c >= 2).length;
  return { buyers, repeat, rate: buyers ? (repeat / buyers) * 100 : 0 };
}

export function stockValue(s: Snapshot) {
  const cost = new Map(s.products.map((p) => [p.id, p.cost]));
  return s.variants.reduce((a, v) => a + v.stock * (cost.get(v.productId) ?? 0), 0);
}

export function inventoryTurnover(s: Snapshot, days: number) {
  const cogs = ordersInWindow(s.orders, s.now, days).filter(isActive).reduce((a, o) => a + orderCogs(o), 0);
  const inv = stockValue(s);
  return inv ? cogs / inv : 0;
}

export function paymentStatus(s: Snapshot, days: number) {
  const os = ordersInWindow(s.orders, s.now, days).filter(isActive);
  const collected = os.filter((o) => o.paid).reduce((a, o) => a + o.total, 0);
  const pendingCod = os.filter((o) => !o.paid && o.payMethod === "cod").reduce((a, o) => a + o.total, 0);
  const refunded = ordersInWindow(s.orders, s.now, days).reduce((a, o) => a + o.refunded, 0);
  return { collected, pendingCod, refunded };
}

export function channelMix(s: Snapshot, days: number) {
  const m: Record<string, { orders: number; revenue: number }> = {};
  for (const o of ordersInWindow(s.orders, s.now, days).filter(isActive)) {
    const e = (m[o.channel] ??= { orders: 0, revenue: 0 });
    e.orders++; e.revenue += orderRevenue(o);
  }
  return m;
}

/** Units sold per variant per day for the last `days` days (oldest → newest). */
export function variantDailyUnits(s: Snapshot, days: number): Map<string, number[]> {
  const idx = new Map<string, number>();
  for (let i = 0; i < days; i++) idx.set(dayKey(new Date(s.now.getTime() - (days - 1 - i) * DAY)), i);
  const out = new Map<string, number[]>(s.variants.map((v) => [v.id, new Array(days).fill(0)]));
  for (const o of s.orders.filter(isActive)) {
    const i = idx.get(dayKey(o.date));
    if (i === undefined) continue;
    for (const l of o.lines) { const arr = out.get(l.variantId); if (arr) arr[i] += l.qty; }
  }
  return out;
}

export const score100 = (n: number) => Math.round(clamp(n, 0, 100));
