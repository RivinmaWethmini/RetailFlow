import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type {
  Channel, Customer, Delivery, DeliveryStatus, Expense, Order, OrderLine, OrderStatus, PayMethod,
  PurchaseOrder, Settlement, Settings, Snapshot, StockMovement, Variant, Product, Supplier,
} from "@/domain/types";
import { computeTotals, type CartLine, type Discount } from "@/domain/cart";
import { orderRevenue } from "@/domain/analytics";
import * as seed from "@/data/seed";
import { round2 } from "@/lib/utils";

export interface DemoData {
  products: Product[];
  variants: Variant[];
  orders: Order[];
  customers: Customer[];
  suppliers: Supplier[];
  purchases: PurchaseOrder[];
  deliveries: Delivery[];
  settlements: Settlement[];
  expenses: Expense[];
  movements: StockMovement[];
  settings: Settings;
  readNotifications: string[];
  seq: number;
}

export interface SaleInput {
  lines: CartLine[];
  discount: Discount | null;
  taxRatePct: number;
  payMethod: PayMethod;
  customerId?: string | null;
  channel?: Channel;
  status?: OrderStatus;
  note?: string;
  now?: Date;
}

export type SaleResult = { ok: true; order: Order } | { ok: false; error: string };

interface Actions {
  placeOrder: (i: SaleInput) => SaleResult;
  setOrderStatus: (id: string, status: OrderStatus) => void;
  adjustStock: (variantId: string, delta: number, reason: string) => void;
  receivePurchase: (poId: string) => void;
  createPurchase: (supplierId: string, lines: PurchaseOrder["lines"]) => void;
  addExpense: (e: Omit<Expense, "id">) => void;
  setDeliveryStatus: (id: string, s: DeliveryStatus) => void;
  addCustomer: (c: Omit<Customer, "id" | "joined">) => void;
  setFollowUp: (id: string, text: string | undefined) => void;
  markRead: (id: string) => void;
  markAllRead: (ids: string[]) => void;
  updateSettings: (p: Partial<Settings>) => void;
  addProduct: (p: Omit<Product, "id" | "sku">, sizes: string[], colors: { name: string; hex: string }[], stock: number) => void;
  reset: () => void;
}

export type RetailState = DemoData & Actions;

const clone = <T,>(x: T): T => (typeof structuredClone === "function" ? structuredClone(x) : JSON.parse(JSON.stringify(x)));

export function initialData(): DemoData {
  return clone({
    products: seed.products, variants: seed.variants, orders: seed.orders, customers: seed.customers,
    suppliers: seed.suppliers, purchases: seed.purchases, deliveries: seed.deliveries, settlements: seed.settlements,
    expenses: seed.expenses, movements: seed.movements, settings: seed.defaultSettings, readNotifications: [], seq: 2000,
  });
}

const COURIER_DEFAULT = "Swift Courier";

/** Pure reducer-style helper so the sale logic can be unit-tested without React. */
export function applySale(d: DemoData, i: SaleInput): { data: DemoData; result: SaleResult } {
  if (!i.lines.length) return { data: d, result: { ok: false, error: "Cart is empty" } };
  const vById = new Map(d.variants.map((v) => [v.id, v]));
  const pById = new Map(d.products.map((p) => [p.id, p]));
  const lines: OrderLine[] = [];
  for (const l of i.lines) {
    const v = vById.get(l.variantId);
    if (!v) return { data: d, result: { ok: false, error: "Unknown product variant" } };
    if (!Number.isInteger(l.qty) || l.qty < 1) return { data: d, result: { ok: false, error: "Invalid quantity" } };
    if (l.qty > v.stock) return { data: d, result: { ok: false, error: `Insufficient stock for ${pById.get(v.productId)!.name} (${v.size}/${v.color}): ${v.stock} left` } };
    const p = pById.get(v.productId)!;
    lines.push({ variantId: v.id, productId: p.id, name: p.name, size: v.size, color: v.color, qty: l.qty, unitPrice: p.price, unitCost: p.cost });
  }
  const subtotal = lines.reduce((a, l) => a + l.qty * l.unitPrice, 0);
  const t = computeTotals(subtotal, i.discount, i.taxRatePct);
  const channel = i.channel ?? "store";
  const ship = channel !== "store";
  const seq = d.seq + 1;
  const now = (i.now ?? new Date()).toISOString();
  const order: Order = {
    id: `ord${seq}`, number: `VN-${seq}`, date: now, channel, customerId: i.customerId ?? null,
    status: i.status ?? (ship ? "new" : "completed"), payMethod: i.payMethod, paid: i.payMethod !== "cod",
    lines, subtotal: t.subtotal, discount: t.discount, tax: t.tax, taxRate: i.taxRatePct,
    deliveryFee: ship ? 450 : 0, deliveryCost: 0, total: round2(t.total + (ship ? 450 : 0)), refunded: 0, note: i.note,
  };
  const qtyBy = new Map(i.lines.map((l) => [l.variantId, l.qty]));
  const movements: StockMovement[] = lines.map((l, n) => ({ id: `mv${seq}_${n}`, date: now, variantId: l.variantId, delta: -l.qty, reason: `Sale ${order.number}` }));
  return {
    data: {
      ...d, seq, orders: [order, ...d.orders],
      variants: d.variants.map((v) => (qtyBy.has(v.id) ? { ...v, stock: v.stock - qtyBy.get(v.id)! } : v)),
      movements: [...movements, ...d.movements],
    },
    result: { ok: true, order },
  };
}

export function applyStatus(d: DemoData, id: string, status: OrderStatus): DemoData {
  const o = d.orders.find((x) => x.id === id);
  if (!o || o.status === status) return d;
  const wasLive = o.status !== "cancelled" && o.status !== "returned";
  const goesDead = status === "cancelled" || status === "returned";
  let variants = d.variants, movements = d.movements;
  if (wasLive && goesDead) {
    const back = new Map(o.lines.map((l) => [l.variantId, l.qty]));
    variants = d.variants.map((v) => (back.has(v.id) ? { ...v, stock: v.stock + back.get(v.id)! } : v));
    movements = [...o.lines.map((l, n) => ({ id: `mr${id}_${status}_${n}`, date: new Date().toISOString(), variantId: l.variantId, delta: l.qty, reason: `${status === "returned" ? "Return" : "Cancellation"} ${o.number}` })), ...movements];
  }
  const updated: Order = { ...o, status, refunded: status === "returned" ? round2(orderRevenue(o)) : status === "cancelled" ? 0 : o.refunded };
  let deliveries = d.deliveries;
  if (o.channel !== "store") {
    const existing = deliveries.find((x) => x.orderId === id);
    const dStatus: DeliveryStatus | null = status === "shipped" ? "in_transit" : status === "delivered" ? "delivered" : status === "returned" ? "returned" : null;
    if (dStatus) {
      if (existing) deliveries = deliveries.map((x) => (x.orderId === id ? { ...x, status: dStatus } : x));
      else deliveries = [{ id: `dl${o.number.slice(3)}`, orderId: id, courier: COURIER_DEFAULT, tracking: `SW${800000 + Number(o.number.slice(3))}`, cod: o.payMethod === "cod" ? o.total : 0, status: dStatus, date: new Date().toISOString(), cost: 0 }, ...deliveries];
    }
  }
  return { ...d, orders: d.orders.map((x) => (x.id === id ? updated : x)), variants, movements, deliveries };
}

const creator = (set: (fn: (s: RetailState) => Partial<RetailState>) => void, get: () => RetailState): RetailState => ({
  ...initialData(),
  placeOrder: (i) => {
    const { data, result } = applySale(get(), i);
    if (result.ok) set(() => data);
    return result;
  },
  setOrderStatus: (id, status) => set((s) => applyStatus(s, id, status)),
  adjustStock: (variantId, delta, reason) => set((s) => ({
    variants: s.variants.map((v) => (v.id === variantId ? { ...v, stock: Math.max(0, v.stock + delta) } : v)),
    movements: [{ id: `mv${s.seq + 1}`, date: new Date().toISOString(), variantId, delta, reason }, ...s.movements], seq: s.seq + 1,
  })),
  receivePurchase: (poId) => set((s) => {
    const po = s.purchases.find((p) => p.id === poId);
    if (!po || po.status === "received") return {};
    const add = new Map(po.lines.map((l) => [l.variantId, l.qty]));
    return {
      purchases: s.purchases.map((p) => (p.id === poId ? { ...p, status: "received" as const } : p)),
      variants: s.variants.map((v) => (add.has(v.id) ? { ...v, stock: v.stock + add.get(v.id)! } : v)),
      movements: [...po.lines.map((l, n) => ({ id: `mp${poId}_${n}`, date: new Date().toISOString(), variantId: l.variantId, delta: l.qty, reason: `Purchase received (${poId})` })), ...s.movements],
    };
  }),
  createPurchase: (supplierId, lines) => set((s) => ({ purchases: [{ id: `po${s.seq + 1}`, supplierId, date: new Date().toISOString(), status: "ordered", lines }, ...s.purchases], seq: s.seq + 1 })),
  addExpense: (e) => set((s) => ({ expenses: [{ ...e, id: `ex${s.seq + 1}` }, ...s.expenses], seq: s.seq + 1 })),
  setDeliveryStatus: (id, st) => set((s) => {
    const dl = s.deliveries.find((x) => x.id === id);
    if (!dl) return {};
    const map: Record<DeliveryStatus, OrderStatus | null> = { pending: null, in_transit: "shipped", delivered: "delivered", returned: "returned" };
    const next = map[st];
    const withDl = { ...s, deliveries: s.deliveries.map((x) => (x.id === id ? { ...x, status: st } : x)) };
    return next ? applyStatus(withDl, dl.orderId, next) : { deliveries: withDl.deliveries };
  }),
  addCustomer: (c) => set((s) => ({ customers: [{ ...c, id: `c${s.seq + 1}`, joined: new Date().toISOString() }, ...s.customers], seq: s.seq + 1 })),
  setFollowUp: (id, text) => set((s) => ({ customers: s.customers.map((c) => (c.id === id ? { ...c, followUp: text } : c)) })),
  markRead: (id) => set((s) => ({ readNotifications: s.readNotifications.includes(id) ? s.readNotifications : [...s.readNotifications, id] })),
  markAllRead: (ids) => set((s) => ({ readNotifications: [...new Set([...s.readNotifications, ...ids])] })),
  updateSettings: (p) => set((s) => ({ settings: { ...s.settings, ...p } })),
  addProduct: (p, sizes, colors, stock) => set((s) => {
    const n = s.products.length + 1;
    const id = `p${s.seq + 1}`;
    const vs: Variant[] = [];
    sizes.forEach((size) => colors.forEach((c) => vs.push({ id: `v${id}_${vs.length}`, productId: id, sku: `VN-N${n}-${c.name.slice(0, 3).toUpperCase()}-${size}`, size, color: c.name, colorHex: c.hex, stock, reorderPoint: 5, barcode: `47900${String(90000 + vs.length + n)}0` })));
    return { products: [{ ...p, id, sku: `VN-N${n}` }, ...s.products], variants: [...vs, ...s.variants], seq: s.seq + 1 };
  }),
  reset: () => set(() => initialData()),
});

const DATA_KEYS = ["products", "variants", "orders", "customers", "suppliers", "purchases", "deliveries", "settlements", "expenses", "movements", "settings", "readNotifications", "seq"] as const;

const LEGACY_STORE_KEY = "retailflow-demo-v1";

/** Preserves existing RetailFlow demo data transparently under the Velnora key. */
const migratingStorage = createJSONStorage(() => ({
  getItem: (name: string) => {
    const current = localStorage.getItem(name);
    if (current !== null) return current;
    const legacy = localStorage.getItem(LEGACY_STORE_KEY);
    if (legacy !== null) {
      localStorage.setItem(name, legacy);
      return legacy;
    }
    return null;
  },
  setItem: (name: string, value: string) => localStorage.setItem(name, value),
  removeItem: (name: string) => localStorage.removeItem(name),
}));

/** Persisted store behind /app (localStorage). Hydrated manually after mount to avoid SSR mismatch. */
export const useAppStore = create<RetailState>()(
  persist((set, get) => creator(set, get), {
    name: "velnora-demo-v1",
    version: 1,
    storage: migratingStorage,
    skipHydration: true,
    partialize: (s) => Object.fromEntries(DATA_KEYS.map((k) => [k, s[k]])) as unknown as RetailState,
  }),
);

/** Ephemeral store for the landing-page demo; resets on reload and never touches /app data. */
export const useDemoStore = create<RetailState>()((set, get) => creator(set, get));

export const snapshotOf = (s: DemoData): Snapshot => ({
  products: s.products, variants: s.variants, orders: s.orders, customers: s.customers, suppliers: s.suppliers,
  deliveries: s.deliveries, settlements: s.settlements, expenses: s.expenses,
  now: new Date(s.orders.reduce((m, o) => Math.max(m, new Date(o.date).getTime()), seed.DEMO_TODAY.getTime())),
});
