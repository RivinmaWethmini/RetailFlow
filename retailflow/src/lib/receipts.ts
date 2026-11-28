import type { Order } from "@/domain/types";

const KEY = "velnora-demo-receipts-v1";
const LEGACY_KEY = "retailflow-demo-receipts-v1";

/** Receipts hold NO customer name/phone — the QR link must be safe to share. */
export interface ReceiptRecord {
  id: string; number: string; date: string; business: string; channel: string; payMethod: string;
  lines: { name: string; size: string; color: string; qty: number; unitPrice: number }[];
  subtotal: number; discount: number; tax: number; taxRate: number; deliveryFee: number; total: number;
}

export function toReceipt(o: Order, business: string): ReceiptRecord {
  return {
    id: o.id, number: o.number, date: o.date, business, channel: o.channel, payMethod: o.payMethod,
    lines: o.lines.map((l) => ({ name: l.name, size: l.size, color: l.color, qty: l.qty, unitPrice: l.unitPrice })),
    subtotal: o.subtotal, discount: o.discount, tax: o.tax, taxRate: o.taxRate, deliveryFee: o.deliveryFee, total: o.total,
  };
}

function readAll(): Record<string, ReceiptRecord> {
  try {
    const legacy: Record<string, ReceiptRecord> = JSON.parse(localStorage.getItem(LEGACY_KEY) ?? "{}");
    const current: Record<string, ReceiptRecord> = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return { ...legacy, ...current };
  } catch {
    return {};
  }
}

export function saveReceipt(r: ReceiptRecord) {
  try {
    const all = readAll();
    const ids = Object.keys(all).slice(-49);
    const next: Record<string, ReceiptRecord> = {};
    ids.forEach((i) => (next[i] = all[i]));
    next[r.id] = r;
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch { /* storage unavailable — receipt still prints */ }
}

export const loadReceipt = (id: string): ReceiptRecord | null => readAll()[id] ?? null;
