import { round2 } from "@/lib/utils";

export interface CartLine {
  variantId: string;
  qty: number;
}

export type Discount = { type: "percent" | "fixed"; value: number };

export interface Totals {
  subtotal: number;
  discount: number;
  taxable: number;
  tax: number;
  total: number;
}

export type CartResult = { ok: true; lines: CartLine[] } | { ok: false; error: string; lines: CartLine[] };

/** Add `qty` of a variant, validating against available stock. Pure. */
export function addToCart(lines: CartLine[], variantId: string, stock: number, qty = 1): CartResult {
  if (!Number.isInteger(qty) || qty < 1) return { ok: false, error: "Quantity must be a whole number ≥ 1", lines };
  const existing = lines.find((l) => l.variantId === variantId);
  const next = (existing?.qty ?? 0) + qty;
  if (stock <= 0) return { ok: false, error: "Out of stock", lines };
  if (next > stock) return { ok: false, error: `Only ${stock} in stock`, lines };
  return {
    ok: true,
    lines: existing
      ? lines.map((l) => (l.variantId === variantId ? { ...l, qty: next } : l))
      : [...lines, { variantId, qty }],
  };
}

export function setQty(lines: CartLine[], variantId: string, qty: number, stock: number): CartResult {
  if (qty <= 0) return { ok: true, lines: lines.filter((l) => l.variantId !== variantId) };
  if (qty > stock) return { ok: false, error: `Only ${stock} in stock`, lines };
  return { ok: true, lines: lines.map((l) => (l.variantId === variantId ? { ...l, qty } : l)) };
}

/** Discount is applied before tax (tax-exclusive pricing). Discount can never exceed subtotal. */
export function computeTotals(subtotal: number, discount: Discount | null, taxRatePct: number): Totals {
  const safeRate = Math.min(100, Math.max(0, Number.isFinite(taxRatePct) ? taxRatePct : 0));
  let d = 0;
  if (discount && discount.value > 0) {
    d = discount.type === "percent" ? subtotal * (Math.min(100, discount.value) / 100) : discount.value;
  }
  d = round2(Math.min(subtotal, Math.max(0, d)));
  const taxable = round2(subtotal - d);
  const tax = round2(taxable * (safeRate / 100));
  return { subtotal: round2(subtotal), discount: d, taxable, tax, total: round2(taxable + tax) };
}

export function change(total: number, tendered: number) {
  return round2(Math.max(0, tendered - total));
}
