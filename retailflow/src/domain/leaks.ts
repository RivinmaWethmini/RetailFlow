import type { Snapshot } from "./types";
import { isActive, ordersInWindow, productPerformance } from "./analytics";
import { reconcileCod } from "./cod";
import { lkr, num } from "@/lib/utils";

export interface Leak {
  id: string;
  title: string;
  severity: "high" | "medium" | "low";
  amount: number; // estimated LKR leak
  summary: string;
  calculation: string[];
}

const sev = (a: number): Leak["severity"] => (a > 100000 ? "high" : a > 30000 ? "medium" : "low");

export function detectLeaks(s: Snapshot, days = 60): Leak[] {
  const out: Leak[] = [];
  const perf = productPerformance(s, days);

  // 1 low margin
  const low = perf.filter((p) => p.margin < 20 && p.units >= 3);
  if (low.length) {
    const amt = low.reduce((a, p) => a + p.revenue * (0.3 - p.margin / 100), 0);
    out.push({ id: "margin", title: "Low-margin products", severity: sev(amt), amount: amt,
      summary: `${low.map((p) => p.name).join(", ")} earn under 20% gross margin.`,
      calculation: [...low.map((p) => `${p.name}: net revenue ${lkr(p.revenue)}, profit ${lkr(p.profit)} → margin ${p.margin.toFixed(1)}%`), `Gap to a 30% target = Σ revenue × (30% − margin) = ${lkr(amt)}`] });
  }

  // 2 excessive discounts per channel
  const ch: Record<string, { gross: number; disc: number }> = {};
  for (const o of ordersInWindow(s.orders, s.now, days).filter(isActive)) { const e = (ch[o.channel] ??= { gross: 0, disc: 0 }); e.gross += o.subtotal; e.disc += o.discount; }
  const heavy = Object.entries(ch).filter(([, e]) => e.gross && e.disc / e.gross > 0.1);
  if (heavy.length) {
    const amt = heavy.reduce((a, [, e]) => a + (e.disc - 0.1 * e.gross), 0);
    out.push({ id: "discount", title: "Excessive discounting", severity: sev(amt), amount: amt,
      summary: `Discounts exceed 10% of gross sales on ${heavy.map(([c]) => c).join(", ")}.`,
      calculation: [...heavy.map(([c, e]) => `${c}: discounts ${lkr(e.disc)} ÷ gross ${lkr(e.gross)} = ${((e.disc / e.gross) * 100).toFixed(1)}%`), `Excess over a 10% policy cap = ${lkr(amt)}`] });
  }

  // 3 delivery cost > fee charged
  const dl: Record<string, { cost: number; fee: number; n: number }> = {};
  for (const o of ordersInWindow(s.orders, s.now, days).filter((o) => o.deliveryCost > 0 && o.status !== "cancelled")) {
    const d = s.deliveries.find((x) => x.orderId === o.id);
    const c = d?.courier ?? "Unassigned";
    const e = (dl[c] ??= { cost: 0, fee: 0, n: 0 }); e.cost += o.deliveryCost; e.fee += o.deliveryFee; e.n++;
  }
  const shortfalls = Object.entries(dl).filter(([, e]) => e.cost > e.fee);
  if (shortfalls.length) {
    const amt = shortfalls.reduce((a, [, e]) => a + (e.cost - e.fee), 0);
    out.push({ id: "delivery", title: "Delivery costs above fees charged", severity: sev(amt), amount: amt,
      summary: "Courier cost exceeds the delivery fee collected from customers.",
      calculation: [...shortfalls.map(([c, e]) => `${c}: cost ${lkr(e.cost)} − fees ${lkr(e.fee)} over ${e.n} parcels = ${lkr(e.cost - e.fee)}`), `Total absorbed = ${lkr(amt)}`] });
  }

  // 4 COD
  const cod = reconcileCod(s.deliveries, s.settlements);
  const codAmt = cod.missingAmount + cod.shortfall;
  if (codAmt > 0) out.push({ id: "cod", title: "Unreconciled COD payments", severity: sev(codAmt), amount: codAmt,
    summary: `${cod.counts.missing} delivered parcels have no settlement and ${cod.counts.partial} were settled short.`,
    calculation: [`Missing settlements: ${lkr(cod.missingAmount)} across ${cod.counts.missing} parcels`, `Partial shortfall: ${lkr(cod.shortfall)} across ${cod.counts.partial} parcels`, `Total at risk = ${lkr(codAmt)}`] });

  // 5 refunds
  const byProd: Record<string, { n: number; ret: number; refunded: number; name: string }> = {};
  for (const o of ordersInWindow(s.orders, s.now, days).filter((o) => o.status !== "cancelled"))
    for (const l of o.lines) { const e = (byProd[l.productId] ??= { n: 0, ret: 0, refunded: 0, name: l.name }); e.n++; if (o.status === "returned") { e.ret++; e.refunded += l.qty * l.unitPrice; } }
  const frequent = Object.values(byProd).filter((p) => p.n >= 5 && p.ret / p.n > 0.1);
  if (frequent.length) {
    const amt = frequent.reduce((a, p) => a + p.refunded, 0);
    out.push({ id: "refund", title: "Frequent refunds", severity: sev(amt), amount: amt,
      summary: `${frequent.map((p) => p.name).join(", ")} exceed a 10% return rate.`,
      calculation: [...frequent.map((p) => `${p.name}: ${p.ret} returned ÷ ${p.n} orders = ${((p.ret / p.n) * 100).toFixed(0)}%, refunded ${lkr(p.refunded)}`)] });
  }

  // 6 dead stock
  const recent = new Set(ordersInWindow(s.orders, s.now, 45).filter(isActive).flatMap((o) => o.lines.map((l) => l.productId)));
  const dead = s.products.filter((p) => !recent.has(p.id)).map((p) => ({ p, units: s.variants.filter((v) => v.productId === p.id).reduce((a, v) => a + v.stock, 0) })).filter((x) => x.units > 0);
  if (dead.length) {
    const amt = dead.reduce((a, x) => a + x.units * x.p.cost, 0);
    out.push({ id: "dead", title: "Dead stock", severity: sev(amt), amount: amt,
      summary: `${dead.map((x) => x.p.name).join(", ")} have not sold in 45 days.`,
      calculation: [...dead.map((x) => `${x.p.name}: ${num(x.units)} units × cost ${lkr(x.p.cost)} = ${lkr(x.units * x.p.cost)}`), `Capital tied up = ${lkr(amt)}`] });
  }
  return out.sort((a, b) => b.amount - a.amount);
}
