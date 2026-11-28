"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Barcode, CreditCard, Minus, Plus, RotateCcw, Search, ShoppingBag, Trash2, Banknote, Check, Loader2 } from "lucide-react";
import { useAppStore, useDemoStore } from "@/store/retail";
import { addToCart, change, computeTotals, setQty, type CartLine, type Discount } from "@/domain/cart";
import type { Order, Product } from "@/domain/types";
import { cn, lkr } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge, Field, Input, Select } from "@/components/ui/kit";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { ProductArt } from "@/components/ui/product-art";
import { toast } from "@/components/ui/toast";
import { Receipt } from "@/components/receipt";
import { saveReceipt, toReceipt } from "@/lib/receipts";

type Mode = "demo" | "app";

export function Pos({ mode, stickyBottom = "bottom-3" }: { mode: Mode; stickyBottom?: string }) {
  const useS = mode === "app" ? useAppStore : useDemoStore;
  const products = useS((s) => s.products);
  const variants = useS((s) => s.variants);
  const customers = useS((s) => s.customers);
  const settings = useS((s) => s.settings);
  const placeOrder = useS((s) => s.placeOrder);
  const reset = useS((s) => s.reset);

  const [lines, setLines] = useState<CartLine[]>([]);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("All");
  const [picker, setPicker] = useState<Product | null>(null);
  const [discType, setDiscType] = useState<Discount["type"]>("percent");
  const [discVal, setDiscVal] = useState("");
  const [taxOverride, setTaxOverride] = useState<string | null>(null);
  const [pay, setPay] = useState<"cash" | "card">("cash");
  const [tendered, setTendered] = useState("");
  const [declineCard, setDeclineCard] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [customerId, setCustomerId] = useState("");
  const [receipt, setReceipt] = useState<Order | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [pulse, setPulse] = useState(0);
  const [barcode, setBarcode] = useState("");
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);

  const vById = useMemo(() => new Map(variants.map((v) => [v.id, v])), [variants]);
  const pById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const categories = useMemo(() => ["All", ...Array.from(new Set(products.map((p) => p.category)))], [products]);
  const stockOf = useMemo(() => {
    const m = new Map<string, number>();
    variants.forEach((v) => m.set(v.productId, (m.get(v.productId) ?? 0) + v.stock));
    return m;
  }, [variants]);

  const shown = products.filter((p) => (cat === "All" || p.category === cat) && (!q || `${p.name} ${p.sku} ${p.category}`.toLowerCase().includes(q.toLowerCase())));

  // Totals ----------------------------------------------------------------
  const taxRate = taxOverride !== null ? Number(taxOverride) : mode === "demo" ? 8 : settings.taxRate;
  const subtotal = lines.reduce((a, l) => a + l.qty * (pById.get(vById.get(l.variantId)!.productId)?.price ?? 0), 0);
  const dv = Number(discVal);
  const discount: Discount | null = dv > 0 ? { type: discType, value: dv } : null;
  const totals = computeTotals(subtotal, discount, taxRate);
  const tenderedN = Number(tendered);
  const itemCount = lines.reduce((a, l) => a + l.qty, 0);

  // Broadcast cart state to the customer-facing display (/display) ------------
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const ch = new BroadcastChannel("velnora-pos");
    ch.postMessage({
      stage: receipt ? "paid" : lines.length ? "shopping" : "idle",
      items: lines.map((l) => { const v = vById.get(l.variantId)!; const p = pById.get(v.productId)!; return { name: p.name, size: v.size, color: v.color, qty: l.qty, price: p.price }; }),
      totals, taxRate, business: settings.businessName, receipt: receipt?.number,
    });
    ch.close();
  }, [lines, totals.total, receipt, vById, pById, taxRate, settings.businessName]); // eslint-disable-line react-hooks/exhaustive-deps

  // Actions ----------------------------------------------------------------
  function add(variantId: string, qty = 1) {
    const v = vById.get(variantId)!;
    const r = addToCart(lines, variantId, v.stock, qty);
    if (!r.ok) { toast(r.error, "error"); return false; }
    setLines(r.lines); setPulse((n) => n + 1);
    return true;
  }
  function changeQty(variantId: string, qty: number) {
    const r = setQty(lines, variantId, qty, vById.get(variantId)!.stock);
    if (!r.ok) toast(r.error, "error"); else setLines(r.lines);
  }
  function scan(code: string) {
    const v = variants.find((x) => x.barcode === code.trim());
    if (!v) { toast(`No product with barcode “${code}”`, "error"); return; }
    if (add(v.id)) toast(`Scanned ${pById.get(v.productId)!.name} (${v.size}/${v.color})`, "info");
  }
  function simulateScan() {
    const avail = variants.filter((v) => v.stock > 0 && !lines.find((l) => l.variantId === v.id && l.qty >= v.stock));
    if (!avail.length) return;
    scan(avail[(lines.length * 7 + itemCount * 3) % avail.length].barcode);
  }

  async function checkout() {
    if (!lines.length) return;
    if (dv < 0 || taxRate < 0 || taxRate > 100) { toast("Check discount and tax values", "error"); return; }
    if (pay === "cash" && tenderedN < totals.total) { toast("Cash tendered is less than the total", "error"); return; }
    if (pay === "card") {
      setProcessing(true);
      await new Promise((r) => setTimeout(r, 1100));
      setProcessing(false);
      if (declineCard) { toast("Card declined (simulated). Try again or switch to cash.", "error"); return; }
    }
    const res = placeOrder({ lines, discount, taxRatePct: taxRate, payMethod: pay, customerId: customerId || null });
    if (!res.ok) { toast(res.error, "error"); return; }
    saveReceipt(toReceipt(res.order, settings.businessName));
    setReceipt(res.order); setCartOpen(false);
    setLines([]); setDiscVal(""); setTendered(""); setCustomerId("");
    toast(`Sale ${res.order.number} completed — stock updated`);
  }

  function resetAll() {
    setLines([]); setDiscVal(""); setTendered(""); setTaxOverride(null); setCat("All"); setQ("");
    if (mode === "demo") reset();
  }

  const cartPanel = (
    <CartPanel {...{ lines, vById, pById, changeQty, totals, taxRate, setTaxOverride, discType, setDiscType, discVal, setDiscVal, pay, setPay, tendered, setTendered, tenderedN, declineCard, setDeclineCard, processing, checkout, customers: mode === "app" ? customers : null, customerId, setCustomerId }} />
  );

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_23rem]">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 basis-52">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-charcoal/45" aria-hidden />
            <Input aria-label="Search products" placeholder="Search products or SKU" value={q} onChange={(e) => setQ(e.target.value)} className="pl-10" />
          </div>
          <form className="flex min-w-0 flex-1 basis-52 gap-2" onSubmit={(e) => { e.preventDefault(); scan(barcode); setBarcode(""); }}>
            <div className="relative min-w-0 flex-1">
              <Barcode className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-charcoal/45" aria-hidden />
              <Input aria-label="Barcode entry" inputMode="numeric" placeholder="Barcode" value={barcode} onChange={(e) => setBarcode(e.target.value)} className="pl-10" />
            </div>
            <Button variant="outline" onClick={simulateScan} aria-label="Simulate a barcode scan">Scan</Button>
          </form>
          <Button variant="ghost" onClick={() => (mode === "demo" ? resetAll() : (window.confirm("Reset all demo data (products, orders, stock) to the seeded state?") && (resetAll(), reset(), toast("Demo data reset"))))}>
            <RotateCcw className="size-4" aria-hidden /> Reset demo
          </Button>
        </div>

        <div role="group" aria-label="Filter by category" className="hide-scrollbar -mx-1 mt-3 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {categories.map((c) => (
            <button key={c} aria-pressed={cat === c} onClick={() => setCat(c)} className={cn("min-h-11 shrink-0 rounded-full border px-4 text-sm transition-colors", cat === c ? "border-forest bg-forest text-ivory" : "border-charcoal/20 hover:border-charcoal/50")}>{c}</button>
          ))}
        </div>

        {shown.length === 0 ? (
          <p className="mt-10 rounded-2xl border border-dashed border-line p-10 text-center text-sm text-muted">No products match “{q}”.</p>
        ) : (
          <ul className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
            {shown.map((p) => {
              const stock = stockOf.get(p.id) ?? 0;
              const vs = variants.filter((v) => v.productId === p.id);
              return (
                <li key={p.id}>
                  <button onClick={() => setPicker(p)} disabled={stock === 0} className="group flex h-full w-full flex-row overflow-hidden rounded-2xl border border-line bg-white text-left transition-colors hover:border-emerald disabled:opacity-50 sm:flex-col">
                    <div className="grid aspect-square w-24 shrink-0 place-items-center bg-sage/60 sm:aspect-[5/4] sm:w-full">
                      <ProductArt kind={p.art} color={vs[0]?.colorHex ?? "#143D32"} className="size-[72%] transition-transform duration-500 group-hover:scale-105" />
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5 p-3">
                      <span className="text-[11px] uppercase tracking-wider text-muted">{p.category}</span>
                      <span className="text-sm font-medium leading-snug">{p.name}</span>
                      <span className="num mt-auto pt-1 text-sm font-semibold">{lkr(p.price)}</span>
                      <span className={cn("text-[11px]", stock <= 8 ? "text-warn" : "text-muted")}>{stock === 0 ? "Out of stock" : stock <= 8 ? `Low · ${stock} left` : `${stock} in stock`}</span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <aside aria-label="Cart" className="hidden lg:block">
        <div className="sticky top-4 rounded-2xl border border-line bg-white">{cartPanel}</div>
      </aside>

      {/* Mobile / tablet sticky checkout bar + bottom sheet */}
      <div className={cn("sticky z-30 lg:hidden", stickyBottom)}>
        <button onClick={() => setCartOpen(true)} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl bg-forest px-5 text-ivory shadow-lg">
          <span className="flex items-center gap-3">
            <span key={pulse} className="rf-pop relative grid size-9 place-items-center rounded-full bg-ivory/15"><ShoppingBag className="size-4" aria-hidden /><span className="num absolute -right-1 -top-1 grid min-w-5 place-items-center rounded-full bg-champagne px-1 text-[11px] font-bold text-forest">{itemCount}</span></span>
            <span className="text-sm font-medium">{itemCount ? "View cart" : "Cart is empty"}</span>
          </span>
          <span className="num font-semibold">{lkr(totals.total)}</span>
        </button>
      </div>
      <Dialog open={cartOpen} onOpenChange={setCartOpen}>
        <DialogContent title="Your cart" className="md:w-[min(92vw,30rem)]"><div className="-mx-5 -my-5 md:-mx-6">{cartPanel}</div></DialogContent>
      </Dialog>

      <Dialog open={!!picker} onOpenChange={(o) => !o && setPicker(null)}>
        {picker && <DialogContent title={picker.name} description={`${picker.category} · ${lkr(picker.price)}`}><VariantPicker product={picker} variants={variants.filter((v) => v.productId === picker.id)} inCart={lines} onAdd={(id) => { if (add(id)) { toast(`Added to cart`, "info"); setPicker(null); } }} /></DialogContent>}
      </Dialog>

      <Dialog open={!!receipt} onOpenChange={(o) => !o && setReceipt(null)}>
        {receipt && <DialogContent title="Payment complete" description="Inventory, orders and analytics were updated together.">
          <Receipt r={toReceipt(receipt, settings.businessName)} origin={origin} />
        </DialogContent>}
      </Dialog>
    </div>
  );
}

function VariantPicker({ product, variants, inCart, onAdd }: { product: Product; variants: ReturnType<typeof useDemoStore.getState>["variants"]; inCart: CartLine[]; onAdd: (id: string) => void }) {
  const colors = Array.from(new Map(variants.map((v) => [v.color, v.colorHex])).entries());
  const sizes = Array.from(new Set(variants.map((v) => v.size)));
  const firstAvail = variants.find((v) => v.stock > 0) ?? variants[0];
  const [color, setColor] = useState(firstAvail?.color ?? colors[0][0]);
  const [size, setSize] = useState(firstAvail?.size ?? sizes[0]);
  const v = variants.find((x) => x.color === color && x.size === size);
  const inC = inCart.find((l) => l.variantId === v?.id)?.qty ?? 0;
  const left = (v?.stock ?? 0) - inC;
  return (
    <div className="space-y-5">
      <div className="grid place-items-center rounded-2xl bg-sage/60 py-4"><ProductArt kind={product.art} color={colors.find((c) => c[0] === color)![1]} className="size-36" /></div>
      <fieldset>
        <legend className="mb-2 text-[13px] font-medium">Colour — <span className="text-muted">{color}</span></legend>
        <div className="flex flex-wrap gap-2">
          {colors.map(([name, hex]) => (
            <button key={name} aria-label={name} aria-pressed={color === name} onClick={() => setColor(name)} className={cn("grid size-11 place-items-center rounded-full border-2", color === name ? "border-emerald" : "border-transparent")}>
              <span className="size-8 rounded-full border border-charcoal/20" style={{ background: hex }} />
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-[13px] font-medium">Size</legend>
        <div className="flex flex-wrap gap-2">
          {sizes.map((s) => {
            const sv = variants.find((x) => x.color === color && x.size === s);
            const out = !sv || sv.stock === 0;
            return <button key={s} aria-pressed={size === s} disabled={out} onClick={() => setSize(s)} className={cn("min-h-11 min-w-12 rounded-xl border px-3 text-sm disabled:cursor-not-allowed disabled:text-charcoal/30 disabled:line-through", size === s ? "border-forest bg-forest text-ivory" : "border-charcoal/20 hover:border-charcoal/50")}>{s}</button>;
          })}
        </div>
      </fieldset>
      <div className="flex items-center justify-between text-sm">
        <span className="num text-muted">SKU {v?.sku}</span>
        {v && v.stock === 0 ? <Badge tone="bad">Out of stock</Badge> : <Badge tone={left <= 3 ? "warn" : "good"}>{left} available</Badge>}
      </div>
      <Button size="lg" className="w-full" disabled={!v || left <= 0} onClick={() => v && onAdd(v.id)}>Add to cart · <span className="num">{lkr(product.price)}</span></Button>
    </div>
  );
}

interface CartPanelProps {
  lines: CartLine[]; vById: Map<string, ReturnType<typeof useDemoStore.getState>["variants"][number]>; pById: Map<string, Product>;
  changeQty: (id: string, q: number) => void; totals: ReturnType<typeof computeTotals>; taxRate: number; setTaxOverride: (v: string) => void;
  discType: Discount["type"]; setDiscType: (t: Discount["type"]) => void; discVal: string; setDiscVal: (v: string) => void;
  pay: "cash" | "card"; setPay: (p: "cash" | "card") => void; tendered: string; setTendered: (v: string) => void; tenderedN: number;
  declineCard: boolean; setDeclineCard: (b: boolean) => void; processing: boolean; checkout: () => void;
  customers: { id: string; name: string }[] | null; customerId: string; setCustomerId: (id: string) => void;
}

function CartPanel(p: CartPanelProps) {
  const cashShort = p.pay === "cash" && p.lines.length > 0 && p.tenderedN < p.totals.total;
  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between border-b border-line px-4 py-3 max-lg:hidden"><h3 className="text-sm font-semibold">Current sale</h3><span className="num text-xs text-muted">{p.lines.reduce((a, l) => a + l.qty, 0)} items</span></div>
      {p.lines.length === 0 ? (
        <div className="px-6 py-10 text-center"><ShoppingBag className="mx-auto mb-2 size-6 text-charcoal/30" aria-hidden /><p className="text-sm text-muted">Add a product to start a sale.</p></div>
      ) : (
        <ul className="max-h-72 divide-y divide-line overflow-y-auto">
          <AnimatePresence initial={false}>
            {p.lines.map((l) => {
              const v = p.vById.get(l.variantId)!; const pr = p.pById.get(v.productId)!;
              return (
                <motion.li key={l.variantId} layout initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, height: 0 }} className="flex items-center gap-3 px-4 py-3">
                  <div className="grid size-12 shrink-0 place-items-center rounded-lg bg-sage/60"><ProductArt kind={pr.art} color={v.colorHex} className="size-9" /></div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium">{pr.name}</p>
                    <p className="text-xs text-muted">{v.color} / {v.size} · <span className="num">{lkr(pr.price)}</span></p>
                  </div>
                  <div className="flex items-center">
                    <button aria-label={`Decrease quantity of ${pr.name}`} onClick={() => p.changeQty(l.variantId, l.qty - 1)} className="grid size-11 place-items-center rounded-full hover:bg-charcoal/7">{l.qty === 1 ? <Trash2 className="size-4" /> : <Minus className="size-4" />}</button>
                    <span aria-live="polite" className="num w-6 text-center text-sm font-semibold">{l.qty}</span>
                    <button aria-label={`Increase quantity of ${pr.name}`} onClick={() => p.changeQty(l.variantId, l.qty + 1)} className="grid size-11 place-items-center rounded-full hover:bg-charcoal/7"><Plus className="size-4" /></button>
                  </div>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
      )}

      <div className="space-y-3 border-t border-line p-4">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Discount">{(f) => (
            <div className="flex gap-1.5">
              <Input {...f} type="number" min={0} inputMode="decimal" placeholder="0" value={p.discVal} onChange={(e) => p.setDiscVal(e.target.value)} className="min-w-0" />
              <Select aria-label="Discount type" value={p.discType} onChange={(e) => p.setDiscType(e.target.value as Discount["type"])} className="w-16 px-2"><option value="percent">%</option><option value="fixed">LKR</option></Select>
            </div>
          )}</Field>
          <Field label="Tax rate (%)">{(f) => <Input {...f} type="number" min={0} max={100} inputMode="decimal" value={p.taxRate} onChange={(e) => p.setTaxOverride(e.target.value)} />}</Field>
        </div>
        {p.customers && (
          <Field label="Customer (optional)">{(f) => <Select {...f} value={p.customerId} onChange={(e) => p.setCustomerId(e.target.value)}><option value="">Walk-in customer</option>{p.customers!.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}</Field>
        )}
        <dl className="num space-y-1 text-[13px]">
          <div className="flex justify-between"><dt className="text-muted">Subtotal</dt><dd>{lkr(p.totals.subtotal, 2)}</dd></div>
          {p.totals.discount > 0 && <div className="flex justify-between"><dt className="text-muted">Discount</dt><dd>-{lkr(p.totals.discount, 2)}</dd></div>}
          <div className="flex justify-between"><dt className="text-muted">Tax ({p.taxRate}%)</dt><dd>{lkr(p.totals.tax, 2)}</dd></div>
          <div className="flex justify-between border-t border-line pt-2 text-lg font-semibold"><dt>Total</dt><dd data-testid="cart-total">{lkr(p.totals.total, 2)}</dd></div>
        </dl>

        <div role="radiogroup" aria-label="Payment method" className="grid grid-cols-2 gap-2">
          {([["cash", "Cash", Banknote], ["card", "Card", CreditCard]] as const).map(([k, label, Icon]) => (
            <button key={k} role="radio" aria-checked={p.pay === k} onClick={() => p.setPay(k)} className={cn("flex min-h-11 items-center justify-center gap-2 rounded-xl border text-sm font-medium", p.pay === k ? "border-forest bg-sage text-forest" : "border-charcoal/20")}><Icon className="size-4" aria-hidden />{label}</button>
          ))}
        </div>
        {p.pay === "cash" ? (
          <Field label="Cash tendered (LKR)" hint={p.tenderedN >= p.totals.total && p.lines.length ? `Change due: ${lkr(change(p.totals.total, p.tenderedN), 2)}` : undefined} error={cashShort && p.tendered !== "" ? "Less than the total" : undefined}>
            {(f) => (
              <div className="flex gap-1.5">
                <Input {...f} type="number" min={0} inputMode="decimal" value={p.tendered} onChange={(e) => p.setTendered(e.target.value)} />
                <Button variant="outline" onClick={() => p.setTendered(String(Math.ceil(p.totals.total)))} disabled={!p.lines.length}>Exact</Button>
              </div>
            )}
          </Field>
        ) : (
          <div className="rounded-xl bg-sage/50 p-3 text-xs text-muted">
            <p>Card payment is <strong className="text-charcoal">simulated</strong>. No card details are collected.</p>
            <label className="mt-2 flex min-h-11 items-center gap-2 text-charcoal"><input type="checkbox" className="size-4 accent-emerald" checked={p.declineCard} onChange={(e) => p.setDeclineCard(e.target.checked)} /> Simulate a declined card</label>
          </div>
        )}
        <Button size="lg" className="w-full" onClick={p.checkout} disabled={!p.lines.length || p.processing}>
          {p.processing ? <><Loader2 className="size-4 animate-spin" aria-hidden /> Authorising…</> : <><Check className="size-4" aria-hidden /> Charge {lkr(p.totals.total, 2)}</>}
        </Button>
      </div>
    </div>
  );
}
