import type { Snapshot } from "./types";
import { dayKey, isActive, kpis, orderRevenue, productPerformance, retention } from "./analytics";
import { reconcileCod } from "./cod";
import { buildForecasts } from "./forecast";
import { lkr } from "@/lib/utils";

const DAY = 864e5;

export function dailyBriefing(s: Snapshot) {
  const today = dayKey(s.now);
  const todays = s.orders.filter((o) => isActive(o) && dayKey(o.date) === today);
  const sales = todays.reduce((a, o) => a + orderRevenue(o), 0);
  const perf7 = productPerformance(s, 7).slice(0, 3);
  const stuck = s.deliveries.filter((d) => d.status === "in_transit" && new Date(d.date).getTime() < s.now.getTime() - 3 * DAY);
  const critical = buildForecasts(s).filter((f) => f.status === "critical");
  const pending = s.orders.filter((o) => isActive(o) && !o.paid && o.payMethod === "cod" && s.deliveries.find((d) => d.orderId === o.id)?.status === "delivered");
  const outstanding = pending.reduce((a, o) => a + o.total, 0);
  const cod = reconcileCod(s.deliveries, s.settlements);
  const actions: { text: string; why: string }[] = [];
  if (critical.length) actions.push({ text: `Reorder ${critical.length} variants at risk of stockout`, why: `Days of cover are below supplier lead time (e.g. ${critical[0].product.name} ${critical[0].variant.size}/${critical[0].variant.color}: ${critical[0].daysCover?.toFixed(1)} days).` });
  if (cod.counts.missing + cod.counts.partial) actions.push({ text: `Query ${cod.counts.missing + cod.counts.partial} courier settlements`, why: `${lkr(cod.missingAmount + cod.shortfall)} of COD is missing or short.` });
  if (stuck.length) actions.push({ text: `Contact couriers about ${stuck.length} parcels in transit > 3 days`, why: "Delayed parcels raise return and refund risk." });
  if (!actions.length) actions.push({ text: "No urgent actions", why: "All monitored indicators are within thresholds." });
  return { today, sales, orderCount: todays.length, topProducts: perf7, stuckDeliveries: stuck.length, stockAlerts: critical.length, outstanding, outstandingCount: pending.length, actions, week: kpis(s, 7), retention: retention(s) };
}
