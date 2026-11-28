import type { Snapshot } from "./types";
import { kpis, productPerformance, retention, stockValue } from "./analytics";
import { reconcileCod } from "./cod";
import { buildForecasts } from "./forecast";
import { businessHealth } from "./health";
import { lkr, num } from "@/lib/utils";

export type Lang = "en" | "si";
export type Intent = "sales" | "profit" | "inventory" | "retention" | "delivery" | "products" | "health" | "unknown";

const KEYWORDS: Record<Exclude<Intent, "unknown">, string[]> = {
  sales: ["sales", "revenue", "sold", "විකුණුම්", "ආදායම", "විකිණී"],
  profit: ["profit", "margin", "ලාභ", "ආන්තික"],
  inventory: ["stock", "inventory", "reorder", "තොග", "ඉතිරි"],
  retention: ["retention", "repeat", "customer", "පාරිභෝගික", "නැවත"],
  delivery: ["delivery", "courier", "cod", "parcel", "බෙදාහැරීම", "පාර්සල්", "කූරියර්"],
  products: ["product", "best", "top", "selling", "භාණ්ඩ", "නිෂ්පාදන", "හොඳම"],
  health: ["health", "score", "සෞඛ්‍ය", "ලකුණු"],
};

export function detectIntent(q: string): Intent {
  const t = q.toLowerCase();
  let best: Intent = "unknown", hits = 0;
  for (const [intent, words] of Object.entries(KEYWORDS) as [Exclude<Intent, "unknown">, string[]][]) {
    const h = words.filter((w) => t.includes(w)).length;
    if (h > hits) { hits = h; best = intent; }
  }
  return best;
}

export interface Answer { text: string; basis: string[]; intent: Intent }

/**
 * Phase 1: DETERMINISTIC demo-data answers. There is no LLM. A production assistant must only call
 * authorised, read-only, tenant-scoped analytics tools — never raw database/SQL access.
 */
export function answerQuestion(q: string, s: Snapshot, lang: Lang): Answer {
  const intent = detectIntent(q);
  const si = lang === "si";
  const k7 = kpis(s, 7), k30 = kpis(s, 30);
  switch (intent) {
    case "sales":
      return { intent, text: si
        ? `පසුගිය දින 7 ක ශුද්ධ විකුණුම් ${lkr(k7.revenue)} (ඇණවුම් ${k7.orders}). පෙර සතියට සාපේක්ෂව ${k7.revenueChange.toFixed(1)}%.`
        : `Net sales over the last 7 days were ${lkr(k7.revenue)} across ${k7.orders} orders, ${k7.revenueChange >= 0 ? "up" : "down"} ${Math.abs(k7.revenueChange).toFixed(1)}% on the previous week.`,
        basis: ["Σ(subtotal − discount) of non-cancelled, non-returned orders in a 7-day window", "Compared with the preceding 7-day window"] };
    case "profit":
      return { intent, text: si
        ? `දින 30 ක දළ ලාභය ${lkr(k30.grossProfit)} (ආන්තිකය ${k30.margin.toFixed(1)}%). මෙය සම්පූර්ණ ගිණුම්කරණ වාර්තාවක් නොවේ.`
        : `30-day gross profit is ${lkr(k30.grossProfit)} at a ${k30.margin.toFixed(1)}% margin. This is an estimate from product costs, not a full accounting report.`,
        basis: ["Gross profit = net sales − Σ(qty × unit cost)", "Excludes rent, salaries and other overheads"] };
    case "inventory": {
      const f = buildForecasts(s).filter((x) => x.status !== "ok");
      const top = f[0];
      return { intent, text: si
        ? `තොග අගය ${lkr(stockValue(s))}. නැවත ඇණවුම් අවශ්‍ය අයිතම ${f.length} ක්.${top ? ` වඩාත්ම හදිසි: ${top.product.name} (${top.variant.size}/${top.variant.color}) — දින ${top.daysCover?.toFixed(1)} ක තොගයක්.` : ""}`
        : `Stock on hand is valued at ${lkr(stockValue(s))}. ${f.length} variants need attention.${top ? ` Most urgent: ${top.product.name} (${top.variant.size}/${top.variant.color}) with ${top.daysCover?.toFixed(1)} days of cover against a ${top.leadTimeDays}-day lead time.` : ""}`,
        basis: ["Average daily demand over 30 days", "Days of cover = stock ÷ average daily demand", "Compared with supplier lead time"] };
    }
    case "retention": {
      const r = retention(s);
      return { intent, text: si
        ? `හඳුනාගත් ගැනුම්කරුවන් ${r.buyers} න් ${r.repeat} දෙනෙකු නැවත මිලදී ගෙන ඇත (${r.rate.toFixed(0)}%).`
        : `${r.repeat} of ${r.buyers} identified customers have bought more than once (${r.rate.toFixed(0)}% repeat rate).`,
        basis: ["Repeat rate = customers with ≥2 valid orders ÷ customers with ≥1 order", "Walk-in sales without a customer record are excluded"] };
    }
    case "delivery": {
      const c = reconcileCod(s.deliveries, s.settlements);
      return { intent, text: si
        ? `COD ගැළපුම්: ගැළපුණු ${c.counts.matched}, අඩු ${c.counts.partial}, නැති ${c.counts.missing}, අනුපිටපත් ${c.counts.duplicate}. අවදානමේ ඇති මුදල ${lkr(c.missingAmount + c.shortfall)}.`
        : `COD reconciliation: ${c.counts.matched} matched, ${c.counts.partial} short, ${c.counts.missing} missing, ${c.counts.duplicate} duplicated. ${lkr(c.missingAmount + c.shortfall)} is at risk.`,
        basis: ["Delivered COD parcels matched to illustrative courier settlements by tracking number"] };
    }
    case "products": {
      const p = productPerformance(s, 30).slice(0, 3);
      const list = p.map((x) => `${x.name} (${lkr(x.revenue)}, ${x.margin.toFixed(0)}%)`).join("; ");
      return { intent, text: si ? `දින 30 ක හොඳම භාණ්ඩ: ${list}.` : `Top products over 30 days: ${list}.`, basis: ["Ranked by net revenue; margin = profit ÷ net revenue"] };
    }
    case "health": {
      const h = businessHealth(s);
      return { intent, text: si ? `ව්‍යාපාර සෞඛ්‍ය ලකුණු ${h.total}/100.` : `Business Health Score is ${h.total}/100. Open the Health Score tab to see every component and its formula.`, basis: ["Weighted average of six transparent component scores"] };
    }
    default:
      return { intent, text: si
        ? "මට එය තේරුණේ නැත. විකුණුම්, ලාභ, තොග, පාරිභෝගික, බෙදාහැරීම් හෝ භාණ්ඩ ගැන අසන්න."
        : "I can answer questions about sales, profit, inventory, customer retention, delivery and product performance in this demo.",
        basis: [`${num(s.orders.length)} demo orders available`] };
  }
}
