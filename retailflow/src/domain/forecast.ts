import type { Snapshot } from "./types";
import { variantDailyUnits } from "./analytics";

export interface ForecastInput {
  daily: number[];
  stock: number;
  leadTimeDays: number;
  coverDays?: number;
  /** z-score for service level; 1.65 ≈ 95%. */
  z?: number;
  now: Date;
}

export interface ForecastResult {
  avgDaily: number;
  stdDaily: number;
  daysCover: number | null;
  stockoutDate: string | null;
  safetyStock: number;
  reorderPoint: number;
  recommendedQty: number;
  status: "ok" | "reorder" | "critical";
}

/**
 * Phase 1 transparent baseline (NOT a machine-learning model):
 *   avg demand      = mean of daily units over the window
 *   safety stock    = z × σ(daily) × √leadTime
 *   reorder point   = avg × leadTime + safety stock
 *   recommended qty = avg × (leadTime + coverDays) + safety − current stock
 */
export function forecastVariant(i: ForecastInput): ForecastResult {
  const n = i.daily.length || 1;
  const avg = i.daily.reduce((a, b) => a + b, 0) / n;
  const variance = i.daily.reduce((a, b) => a + (b - avg) ** 2, 0) / n;
  const std = Math.sqrt(variance);
  const z = i.z ?? 1.65;
  const cover = i.coverDays ?? 21;
  const safety = Math.ceil(z * std * Math.sqrt(i.leadTimeDays));
  const rop = Math.ceil(avg * i.leadTimeDays + safety);
  const qty = Math.max(0, Math.ceil(avg * (i.leadTimeDays + cover) + safety - i.stock));
  const daysCover = avg > 0 ? i.stock / avg : null;
  const stockoutDate = daysCover === null ? null : new Date(i.now.getTime() + daysCover * 864e5).toISOString().slice(0, 10);
  let status: ForecastResult["status"] = "ok";
  if (avg > 0 && (i.stock <= 0 || (daysCover !== null && daysCover < i.leadTimeDays))) status = "critical";
  else if (avg > 0 && i.stock <= rop) status = "reorder";
  return { avgDaily: avg, stdDaily: std, daysCover, stockoutDate, safetyStock: safety, reorderPoint: rop, recommendedQty: qty, status };
}

export function buildForecasts(s: Snapshot, window = 30, coverDays = 21) {
  const daily = variantDailyUnits(s, window);
  const pById = new Map(s.products.map((p) => [p.id, p]));
  const supById = new Map(s.suppliers.map((x) => [x.id, x]));
  return s.variants
    .map((v) => {
      const p = pById.get(v.productId)!;
      const lead = supById.get(p.supplierId)?.leadTimeDays ?? 14;
      const series = daily.get(v.id) ?? [];
      return { variant: v, product: p, leadTimeDays: lead, series, ...forecastVariant({ daily: series, stock: v.stock, leadTimeDays: lead, coverDays, now: s.now }) };
    })
    .filter((r) => r.avgDaily > 0)
    .sort((a, b) => (a.daysCover ?? 1e9) - (b.daysCover ?? 1e9));
}
