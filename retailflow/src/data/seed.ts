import type {
  ArtKind, Channel, Customer, Delivery, DeliveryStatus, Expense, Order, OrderLine, OrderStatus,
  PayMethod, Product, PurchaseOrder, Settlement, Settings, StockMovement, Supplier, Variant,
} from "@/domain/types";
import { round2 } from "@/lib/utils";

/** Fixed "today" so seeded analytics and tests are reproducible. */
export const DEMO_TODAY = new Date("2026-11-28T10:00:00Z");

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const COLORS: Record<string, string> = {
  Ivory: "#EDE6D6", Black: "#1F2421", Forest: "#1E4D3F", Sand: "#CDB894", Navy: "#23304A",
  Rust: "#A24E2E", Sky: "#9CB8C9", Olive: "#6B7048", Rose: "#D8A7A0", Slate: "#4A4F4C",
};

export const suppliers: Supplier[] = [
  { id: "sup1", name: "Kandy Weave Mills", leadTimeDays: 10, contact: "orders@kandyweave.example" },
  { id: "sup2", name: "Colombo Garment Works", leadTimeDays: 14, contact: "sales@cgw.example" },
  { id: "sup3", name: "Galle Leather Co.", leadTimeDays: 21, contact: "hello@galleleather.example" },
];

type PDef = [string, string, ArtKind, number, number, string[], string[], number, string, boolean?];
const DEFS: PDef[] = [
  ["Linen Camp Shirt", "Shirts", "shirt", 6900, 3400, ["S", "M", "L", "XL"], ["Sand", "Sky", "Olive"], 1.2, "sup1"],
  ["Everyday Cotton Tee", "Tees", "tee", 2900, 1250, ["S", "M", "L", "XL"], ["Ivory", "Black", "Forest"], 2.2, "sup1"],
  ["Heavyweight Hoodie", "Hoodies", "hoodie", 9800, 5200, ["S", "M", "L", "XL"], ["Slate", "Forest"], 0.9, "sup2"],
  ["Wrap Midi Dress", "Dresses", "dress", 11500, 5600, ["XS", "S", "M", "L"], ["Rust", "Rose", "Navy"], 1, "sup2"],
  ["Pleated Trousers", "Trousers", "trousers", 8400, 4300, ["28", "30", "32", "34"], ["Black", "Sand"], 0.9, "sup2"],
  ["Slim Chino", "Trousers", "trousers", 7600, 3900, ["28", "30", "32", "34"], ["Navy", "Olive"], 1, "sup2"],
  ["Canvas Tote", "Accessories", "bag", 3400, 1500, ["One size"], ["Ivory", "Black"], 1.1, "sup1"],
  ["Weekender Bag", "Accessories", "bag", 14800, 8900, ["One size"], ["Olive", "Black"], 0.5, "sup3"],
  ["Dad Cap", "Accessories", "cap", 1900, 800, ["One size"], ["Navy", "Sand", "Black"], 1.2, "sup1"],
  ["Leather Sneaker", "Footwear", "shoe", 12900, 11200, ["39", "40", "41", "42", "43"], ["Ivory", "Black"], 0.8, "sup3"],
  ["Oxford Shirt", "Shirts", "shirt", 7400, 3600, ["S", "M", "L", "XL"], ["Sky", "Ivory"], 1, "sup1"],
  ["Knit Polo", "Tees", "tee", 5200, 2500, ["S", "M", "L", "XL"], ["Navy", "Forest"], 0.9, "sup1"],
  ["Summer Slip Dress", "Dresses", "dress", 9200, 4300, ["XS", "S", "M", "L"], ["Rose", "Sky"], 1.1, "sup2"],
  ["Denim Jacket", "Outerwear & Jackets", "jacket", 15600, 8200, ["S", "M", "L", "XL"], ["Navy"], 0, "sup2", true],
  ["Linen Shorts", "Trousers", "trousers", 4900, 2300, ["28", "30", "32", "34"], ["Sand", "Sky"], 1, "sup1"],
];

const rng = mulberry32(20261128);
const ri = (a: number, b: number) => a + Math.floor(rng() * (b - a + 1));
const pick = <T,>(arr: T[]) => arr[Math.floor(rng() * arr.length)];

export const products: Product[] = DEFS.map((d, i) => ({
  id: `p${i + 1}`, sku: `VN-${String(100 + i)}`, name: d[0], category: d[1], art: d[2], price: d[3], cost: d[4],
  supplierId: d[8], slow: d[9],
}));

export const variants: Variant[] = [];
DEFS.forEach((d, i) => {
  d[5].forEach((size) => d[6].forEach((color) => {
    const n = variants.length + 1;
    const lowChance = rng() < 0.16;
    variants.push({
      id: `v${n}`, productId: `p${i + 1}`, sku: `VN-${100 + i}-${color.slice(0, 3).toUpperCase()}-${size.replace(" ", "")}`,
      size, color, colorHex: COLORS[color], reorderPoint: 5,
      stock: d[9] ? ri(20, 34) : lowChance ? ri(0, 3) : ri(7, 30),
      barcode: `47900${String(10000 + n).slice(-5)}${(n * 7) % 10}`,
    });
  }));
});

const FIRST = ["Nimali", "Kasun", "Dilani", "Ravindu", "Sanduni", "Tharindu", "Ishara", "Chamath", "Hiruni", "Lakmal", "Anushka", "Dinesh", "Maheshi", "Pasindu", "Sewwandi", "Janith", "Nethmi", "Buddhika"];
const LAST = ["Perera", "Fernando", "Silva", "Jayasuriya", "Wickrama", "Gunawardena", "Rajapaksa", "Dissanayake", "Herath", "Bandara"];
const CITIES = ["Colombo", "Kandy", "Galle", "Negombo", "Kurunegala", "Matara", "Jaffna"];
export const customers: Customer[] = FIRST.map((f, i) => ({
  id: `c${i + 1}`, name: `${f} ${LAST[(i * 3) % LAST.length]}`, phone: `+94 77 000 ${String(1000 + i * 37).slice(-4)}`,
  city: CITIES[i % CITIES.length], joined: new Date(DEMO_TODAY.getTime() - ri(40, 400) * 864e5).toISOString(),
  followUp: i % 6 === 2 ? "Check in about size exchange" : i % 7 === 4 ? "Send new-arrivals preview" : undefined,
}));

const COURIERS = ["Swift Courier", "IslandExpress", "CityRun"];
const DAY = 864e5;

export const orders: Order[] = [];
export const deliveries: Delivery[] = [];
export const settlements: Settlement[] = [];

function buildOrders() {
  const weights = DEFS.map((d) => d[7]);
  let seq = 1000;
  for (let day = 59; day >= 0; day--) {
    const date = new Date(DEMO_TODAY.getTime() - day * DAY);
    const dow = date.getUTCDay();
    const n = 3 + ri(0, 3) + (dow === 0 || dow === 6 ? 2 : 0) + (day < 30 ? 1 : 0);
    for (let k = 0; k < n; k++) {
      const r = rng();
      const channel: Channel = r < 0.38 ? "store" : r < 0.6 ? "whatsapp" : r < 0.84 ? "instagram" : "online";
      const lines: OrderLine[] = [];
      const lineCount = ri(1, 3);
      for (let l = 0; l < lineCount; l++) {
        let total = 0;
        const w = weights.map((x, i) => (DEFS[i][9] && day < 45 ? 0 : x));
        w.forEach((x) => (total += x));
        let t = rng() * total, pi = 0;
        for (; pi < w.length; pi++) { t -= w[pi]; if (t <= 0) break; }
        const prod = products[Math.min(pi, products.length - 1)];
        const vs = variants.filter((v) => v.productId === prod.id);
        const v = pick(vs);
        if (lines.some((x) => x.variantId === v.id)) continue;
        lines.push({ variantId: v.id, productId: prod.id, name: prod.name, size: v.size, color: v.color, qty: rng() < 0.2 ? 2 : 1, unitPrice: prod.price, unitCost: prod.cost });
      }
      if (!lines.length) continue;
      const subtotal = lines.reduce((s, x) => s + x.qty * x.unitPrice, 0);
      const discChance = channel === "instagram" ? 0.7 : 0.12;
      const discPct = channel === "instagram" ? ri(15, 28) : ri(5, 10);
      const discount = rng() < discChance ? round2((subtotal * discPct) / 100) : 0;
      const payMethod: PayMethod = channel === "store" ? (rng() < 0.55 ? "cash" : "card")
        : channel === "online" ? (rng() < 0.5 ? "cod" : "card") : rng() < 0.62 ? "cod" : "bank";
      const ship = channel !== "store";
      const courier = pick(COURIERS);
      const deliveryCost = ship ? (courier === "CityRun" ? ri(640, 760) : ri(360, 460)) : 0;
      const deliveryFee = ship ? 450 : 0;
      const hasReturn = lines.some((x) => x.productId === "p13") ? rng() < 0.34 : rng() < 0.03;
      let status: OrderStatus;
      if (day > 6) status = rng() < 0.04 ? "cancelled" : hasReturn ? "returned" : ship ? "delivered" : "completed";
      else if (!ship) status = "completed";
      else status = pick<OrderStatus>(["new", "confirmed", "packed", "shipped", "delivered"]);
      const customerId = channel === "store" && rng() < 0.5 ? null : pick(customers).id;
      const num = ++seq;
      const id = `ord${num}`;
      const refunded = status === "returned" ? round2(subtotal - discount) : 0;
      orders.push({
        id, number: `VN-${num}`, date: new Date(date.getTime() + ri(0, 8) * 36e5).toISOString(), channel, customerId, status,
        payMethod, paid: payMethod !== "cod", lines, subtotal, discount, tax: 0, taxRate: 0, deliveryFee, deliveryCost,
        total: round2(subtotal - discount + deliveryFee), refunded,
      });
      if (ship && ["shipped", "delivered", "returned"].includes(status)) {
        const ds: DeliveryStatus = status === "shipped" ? "in_transit" : status === "returned" ? "returned" : "delivered";
        const cod = payMethod === "cod" ? round2(subtotal - discount + deliveryFee) : 0;
        const tracking = `${courier.slice(0, 2).toUpperCase()}${700000 + num * 13}`;
        deliveries.push({ id: `dl${num}`, orderId: id, courier, tracking, cod, status: ds, date: orders[orders.length - 1].date, cost: deliveryCost });
        if (cod && ds === "delivered" && day > 4) {
          const q = rng();
          const base = { courier, tracking, date: new Date(date.getTime() + 3 * DAY).toISOString() };
          if (q < 0.74) { settlements.push({ id: `st${num}`, ...base, amount: cod }); orders[orders.length - 1].paid = true; }
          else if (q < 0.84) settlements.push({ id: `st${num}`, ...base, amount: round2(cod * 0.85) });
          else if (q < 0.92) { /* missing settlement */ }
          else { settlements.push({ id: `st${num}`, ...base, amount: cod }, { id: `st${num}b`, ...base, amount: cod }); orders[orders.length - 1].paid = true; }
        }
      }
    }
  }
}
buildOrders();

export const purchases: PurchaseOrder[] = [
  { id: "po1", supplierId: "sup1", date: new Date(DEMO_TODAY.getTime() - 5 * DAY).toISOString(), status: "ordered", lines: [{ variantId: "v1", qty: 20, unitCost: 3400 }, { variantId: "v2", qty: 20, unitCost: 3400 }] },
  { id: "po2", supplierId: "sup2", date: new Date(DEMO_TODAY.getTime() - 25 * DAY).toISOString(), status: "received", lines: [{ variantId: "v20", qty: 15, unitCost: 5200 }] },
];

const EXP_CATS: [string, number, number][] = [["Rent", 85000, 85000], ["Salaries", 140000, 140000], ["Marketing", 18000, 52000], ["Utilities", 14000, 21000], ["Packaging", 6000, 12000]];
export const expenses: Expense[] = [];
for (let m = 0; m < 2; m++) {
  EXP_CATS.forEach(([cat, lo, hi], i) => {
    expenses.push({ id: `ex${m}${i}`, date: new Date(DEMO_TODAY.getTime() - (m * 30 + i * 4 + 2) * DAY).toISOString(), category: cat, amount: ri(lo, hi), note: `${cat} — month ${m === 0 ? "current" : "previous"}` });
  });
}

export const movements: StockMovement[] = [
  { id: "m1", date: new Date(DEMO_TODAY.getTime() - 25 * DAY).toISOString(), variantId: "v20", delta: 15, reason: "Purchase received (po2)" },
  { id: "m2", date: new Date(DEMO_TODAY.getTime() - 9 * DAY).toISOString(), variantId: "v3", delta: -1, reason: "Damaged in storage" },
];

export const defaultSettings: Settings = { businessName: "Lanka Linen & Co. (demo)", taxRate: 0, taxLabel: "VAT", lang: "en", lowStockThreshold: 5 };

export const dailyLabels = (days: number) => Array.from({ length: days }, (_, i) => new Date(DEMO_TODAY.getTime() - (days - 1 - i) * DAY).toISOString().slice(0, 10));
