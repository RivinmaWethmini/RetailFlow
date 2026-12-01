"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";

import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Plus, SlidersHorizontal } from "lucide-react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { useAppStore } from "@/store/retail";
import { COLORS } from "@/data/seed";
import { dailySeries, isActive, kpis, orderRevenue, retention } from "@/domain/analytics";
import { buildForecasts } from "@/domain/forecast";
import { businessHealth, healthBand } from "@/domain/health";
import type { ArtKind, Product } from "@/domain/types";
import { fmtDate, fmtDateTime, lkr, num } from "@/lib/utils";
import { Badge, Field, Input, Panel, Select } from "@/components/ui/kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogClose } from "@/components/ui/dialog";
import { DataTable } from "@/components/ui/data-table";
import { Counter } from "@/components/ui/motion";
import { ProductArt, PRODUCT_PHOTO_OPTIONS } from "@/components/ui/product-art";
import { EXTENDED_CATEGORY_PRESETS } from "@/lib/labels";
import { toast } from "@/components/ui/toast";
import { Tabs, TabList, Tab, TabPanel } from "@/components/ui/tabs";
import { BriefingPanel } from "@/features/intelligence/panels";
import { Kpi, StatusBadge, channelLabel } from "./common";
import { useSnapshot, useUi } from "./hooks";

/* ------------------------------------------------------------- Overview */
export function Overview() {
  const snap = useSnapshot();
  const range = useUi((s) => s.range);
  const k = useMemo(() => kpis(snap, range), [snap, range]);
  const series = useMemo(() => dailySeries(snap.orders, snap.now, range).map((d) => ({ ...d, l: d.date.slice(5) })), [snap, range]);
  const health = useMemo(() => businessHealth(snap), [snap]);
  const low = useMemo(() => buildForecasts(snap).filter((f) => f.status !== "ok").slice(0, 5), [snap]);
  const recent = snap.orders.slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={`Net sales · ${range}d`} value={<Counter value={k.revenue} format={(n) => lkr(n)} />} sub={`${k.revenueChange >= 0 ? "▲" : "▼"} ${Math.abs(k.revenueChange).toFixed(1)}% vs previous`} tone={k.revenueChange >= 0 ? "good" : "bad"} />
        <Kpi label="Gross profit (est.)" value={<Counter value={k.grossProfit} format={(n) => lkr(n)} />} sub={`${k.margin.toFixed(1)}% margin`} />
        <Kpi label="Orders" value={<Counter value={k.orders} />} sub={`AOV ${lkr(k.aov)}`} />
        <Kpi label="Health score" value={<Counter value={health.total} />} sub={healthBand(health.total)} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Revenue trend" className="lg:col-span-2">
          <div className="h-60 p-3" role="img" aria-label="Revenue trend"><ResponsiveContainer width="100%" height="100%" minWidth={0}><AreaChart data={series} margin={{ left: -20, right: 4 }}><XAxis dataKey="l" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={24} /><Tooltip formatter={(v) => lkr(Number(v))} contentStyle={{ fontSize: 12, borderRadius: 10 }} /><Area type="monotone" dataKey="revenue" stroke="#287D61" strokeWidth={2} fill="#DCE9DF" animationDuration={600} /></AreaChart></ResponsiveContainer></div>
        </Panel>
        <Panel title="Stock alerts" action={<Link href="/demo/app/inventory" className="text-xs font-medium text-emerald underline">Inventory</Link>}>
          <ul className="divide-y divide-line">
            {low.length === 0 && <li className="p-4 text-sm text-muted">No stock alerts.</li>}
            {low.map((f) => <li key={f.variant.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-[13px]"><span className="min-w-0 truncate">{f.product.name} <span className="text-muted">{f.variant.color}/{f.variant.size}</span></span><Badge tone={f.status === "critical" ? "bad" : "warn"}>{f.daysCover?.toFixed(0)}d left</Badge></li>)}
          </ul>
        </Panel>
      </div>
      <Panel title="Recent orders" action={<Link href="/demo/app/orders" className="text-xs font-medium text-emerald underline">All orders</Link>}>
        <ul className="divide-y divide-line">
          {recent.map((o) => <li key={o.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]"><span><span className="num font-medium">{o.number}</span> <span className="text-muted">· {channelLabel[o.channel]} · {fmtDate(o.date)}</span></span><span className="flex items-center gap-3"><StatusBadge s={o.status} /><span className="num w-24 text-right font-medium">{lkr(o.total)}</span></span></li>)}
        </ul>
      </Panel>
      <BriefingPanel snapshot={snap} />
    </div>
  );
}

/* ------------------------------------------------------------- Products */
const productSchema = z.object({
  name: z.string().trim().min(2, "Name is required").max(60),
  category: z.string().trim().min(2, "Category is required").max(30),
  price: z.coerce.number().positive("Price must be greater than 0").max(1_000_000),
  cost: z.coerce.number().min(0, "Cost can't be negative").max(1_000_000),
  sizes: z.string().trim().min(1, "Enter at least one size (comma-separated)"),
  color: z.string(),
  stock: z.coerce.number().int("Whole number").min(0).max(10000),
  art: z.string(),
}).refine((v) => v.cost <= v.price * 3, { path: ["cost"], message: "Cost looks unusually high versus price" });
type ProductForm = z.input<typeof productSchema>;

export function Products() {
  const products = useAppStore((s) => s.products);
  const variants = useAppStore((s) => s.variants);
  const suppliers = useAppStore((s) => s.suppliers);
  const addProduct = useAppStore((s) => s.addProduct);
  const [open, setOpen] = useState(false);
  const { register, handleSubmit, reset, formState: { errors } } = useForm<ProductForm>({ resolver: zodResolver(productSchema), defaultValues: { color: "Black", art: "tee", stock: 10 } });
  const onSubmit = handleSubmit((raw) => {
    const v = productSchema.parse(raw);
    const sizes = v.sizes.split(",").map((s) => s.trim()).filter(Boolean);
    addProduct({ name: v.name, category: v.category, price: v.price, cost: v.cost, art: v.art as ArtKind, supplierId: suppliers[0].id }, sizes, [{ name: v.color, hex: COLORS[v.color] }], v.stock);
    toast(`${v.name} added with ${sizes.length} variants`); reset(); setOpen(false);
  });
  return (
    <>
      <Panel>
        <DataTable rows={products} rowKey={(p) => p.id} searchText={(p) => `${p.name} ${p.sku} ${p.category}`}
          toolbar={<Button onClick={() => setOpen(true)}><Plus className="size-4" aria-hidden /> Add product</Button>}
          columns={[
            { key: "n", header: "Product", primary: true, sort: (p: Product) => p.name, cell: (p: Product) => <span className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-lg bg-sage/60"><ProductArt kind={p.art} color={variants.find((v) => v.productId === p.id)?.colorHex ?? "#143D32"} className="size-8" /></span><span><span className="block font-medium">{p.name}</span><span className="text-xs text-muted">{p.sku} · {p.category}</span></span></span> },
            { key: "pr", header: "Price", align: "right", sort: (p) => p.price, cell: (p) => lkr(p.price) },
            { key: "c", header: "Cost", align: "right", sort: (p) => p.cost, cell: (p) => lkr(p.cost) },
            { key: "m", header: "Margin", align: "right", sort: (p) => (p.price - p.cost) / p.price, cell: (p) => { const m = ((p.price - p.cost) / p.price) * 100; return <Badge tone={m < 20 ? "warn" : "good"}>{m.toFixed(0)}%</Badge>; } },
            { key: "v", header: "Variants", align: "right", cell: (p) => variants.filter((v) => v.productId === p.id).length },
            { key: "s", header: "In stock", align: "right", sort: (p) => variants.filter((v) => v.productId === p.id).reduce((a, v) => a + v.stock, 0), cell: (p) => num(variants.filter((v) => v.productId === p.id).reduce((a, v) => a + v.stock, 0)) },
          ]} />
      </Panel>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Add product" description="Creates one variant per size in the chosen colour.">
          <form onSubmit={onSubmit} noValidate className="space-y-4">
            <Field label="Product name" error={errors.name?.message}>{(f) => <Input {...f} placeholder="e.g. Heavyweight Fleece Hoodie" {...register("name")} />}</Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Category" error={errors.category?.message}>{(f) => <Input {...f} list="cats" placeholder="Choose or type a category" {...register("category")} />}</Field>
              <Field label="Product photo style">{(f) => <Select {...f} {...register("art")}>{PRODUCT_PHOTO_OPTIONS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}</Select>}</Field>
              <Field label="Selling price (LKR)" error={errors.price?.message}>{(f) => <Input {...f} type="number" inputMode="decimal" {...register("price")} />}</Field>
              <Field label="Buying price (LKR)" error={errors.cost?.message}>{(f) => <Input {...f} type="number" inputMode="decimal" {...register("cost")} />}</Field>
              <Field label="Sizes" hint="e.g. XS, S, M, L, XL" error={errors.sizes?.message}>{(f) => <Input {...f} {...register("sizes")} />}</Field>
              <Field label="Colour">{(f) => <Select {...f} {...register("color")}>{Object.keys(COLORS).map((c) => <option key={c}>{c}</option>)}</Select>}</Field>
              <Field label="Opening stock per variant" error={errors.stock?.message}>{(f) => <Input {...f} type="number" inputMode="numeric" {...register("stock")} />}</Field>
            </div>
            <datalist id="cats">{Array.from(new Set([...EXTENDED_CATEGORY_PRESETS, ...products.map((p) => p.category)])).map((c) => <option key={c} value={c} />)}</datalist>
            <div className="flex justify-end gap-2"><DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose><Button type="submit">Save product</Button></div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* ------------------------------------------------------------ Inventory */
export function Inventory() {
  const variants = useAppStore((s) => s.variants);
  const products = useAppStore((s) => s.products);
  const movements = useAppStore((s) => s.movements);
  const adjust = useAppStore((s) => s.adjustStock);
  const snap = useSnapshot();
  const [lowOnly, setLowOnly] = useState(false);
  const [adj, setAdj] = useState<string | null>(null);
  const [delta, setDelta] = useState("1");
  const [reason, setReason] = useState("Stock count correction");
  const pById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const vById = useMemo(() => new Map(variants.map((v) => [v.id, v])), [variants]);
  const rows = variants.filter((v) => !lowOnly || v.stock <= v.reorderPoint);
  const fc = useMemo(() => buildForecasts(snap).filter((f) => f.recommendedQty > 0 && f.status !== "ok"), [snap]);
  const target = adj ? vById.get(adj) : null;
  return (
    <Tabs defaultValue="levels" className="space-y-4">
      <TabList label="Inventory views"><Tab value="levels">Stock levels</Tab><Tab value="movements">Movements</Tab><Tab value="reorder">Reorder suggestions <Badge tone="warn" className="ml-2">{fc.length}</Badge></Tab></TabList>
      <TabPanel value="levels" className="outline-none">
        <Panel>
          <DataTable rows={rows} rowKey={(v) => v.id} searchText={(v) => `${pById.get(v.productId)?.name} ${v.sku} ${v.color} ${v.size}`} pageSize={10}
            toolbar={<label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="size-5 accent-emerald" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} /> Low stock only</label>}
            columns={[
              { key: "p", header: "Product", primary: true, sort: (v) => pById.get(v.productId)?.name ?? "", cell: (v) => <span>{pById.get(v.productId)?.name} <span className="text-muted">· {v.color}/{v.size}</span></span> },
              { key: "sku", header: "SKU", cell: (v) => <span className="font-mono text-xs">{v.sku}</span>, hideOnMobile: true },
              { key: "s", header: "Stock", align: "right", sort: (v) => v.stock, cell: (v) => <strong>{v.stock}</strong> },
              { key: "r", header: "Reorder at", align: "right", cell: (v) => v.reorderPoint },
              { key: "st", header: "Status", sort: (v) => v.stock, cell: (v) => (v.stock === 0 ? <Badge tone="bad">Out</Badge> : v.stock <= v.reorderPoint ? <Badge tone="warn">Low</Badge> : <Badge tone="good">OK</Badge>) },
              { key: "a", header: "", cell: (v) => <Button size="sm" variant="outline" onClick={() => setAdj(v.id)}><SlidersHorizontal className="size-3.5" aria-hidden /> Adjust</Button> },
            ]} />
        </Panel>
      </TabPanel>
      <TabPanel value="movements" className="outline-none">
        <Panel><DataTable rows={movements} rowKey={(m) => m.id} pageSize={10} searchText={(m) => `${m.reason} ${pById.get(vById.get(m.variantId)?.productId ?? "")?.name}`}
          columns={[
            { key: "d", header: "Date", primary: true, sort: (m) => m.date, cell: (m) => fmtDateTime(m.date) },
            { key: "p", header: "Item", cell: (m) => { const v = vById.get(m.variantId); return v ? `${pById.get(v.productId)?.name} ${v.color}/${v.size}` : m.variantId; } },
            { key: "q", header: "Change", align: "right", sort: (m) => m.delta, cell: (m) => <span className={m.delta < 0 ? "text-danger" : "text-emerald"}>{m.delta > 0 ? "+" : ""}{m.delta}</span> },
            { key: "r", header: "Reason", cell: (m) => m.reason },
          ]} /></Panel>
      </TabPanel>
      <TabPanel value="reorder" className="outline-none">
        <Panel title="Suggested reorders (transparent baseline: avg demand × (lead time + 21 days) + safety − stock)">
          <DataTable rows={fc} rowKey={(f) => f.variant.id} pageSize={8} empty="No reorders suggested right now."
            columns={[
              { key: "p", header: "Item", primary: true, cell: (f) => <span>{f.product.name} <span className="text-muted">· {f.variant.color}/{f.variant.size}</span></span> },
              { key: "s", header: "Stock", align: "right", cell: (f) => f.variant.stock },
              { key: "d", header: "Days cover", align: "right", sort: (f) => f.daysCover ?? 999, cell: (f) => f.daysCover?.toFixed(1) },
              { key: "l", header: "Lead time", align: "right", cell: (f) => `${f.leadTimeDays}d` },
              { key: "q", header: "Order qty", align: "right", sort: (f) => f.recommendedQty, cell: (f) => <strong>{f.recommendedQty}</strong> },
            ]} />
        </Panel>
      </TabPanel>
      <Dialog open={!!adj} onOpenChange={(o) => !o && setAdj(null)}>
        {target && <DialogContent title="Adjust stock" description={`${pById.get(target.productId)?.name} · ${target.color}/${target.size} — currently ${target.stock}`}>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); const d = parseInt(delta, 10); if (!Number.isFinite(d) || d === 0) return toast("Enter a non-zero whole number", "error"); if (target.stock + d < 0) return toast("Stock can’t go below zero", "error"); adjust(target.id, d, reason.trim() || "Manual adjustment"); toast(`Stock adjusted by ${d > 0 ? "+" : ""}${d}`); setAdj(null); }}>
            <Field label="Change (use negative to remove)">{(f) => <Input {...f} type="number" inputMode="numeric" value={delta} onChange={(e) => setDelta(e.target.value)} />}</Field>
            <Field label="Reason">{(f) => <Input {...f} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
            <div className="flex justify-end gap-2"><DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose><Button type="submit">Apply adjustment</Button></div>
          </form>
        </DialogContent>}
      </Dialog>
    </Tabs>
  );
}

/* ------------------------------------------------------------ Customers */
export function Customers() {
  const customers = useAppStore((s) => s.customers);
  const setFollowUp = useAppStore((s) => s.setFollowUp);
  const addCustomer = useAppStore((s) => s.addCustomer);
  const snap = useSnapshot();
  const [sel, setSel] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState("");
  const stats = useMemo(() => customers.map((c) => {
    const os = snap.orders.filter((o) => o.customerId === c.id && isActive(o));
    const balance = os.filter((o) => !o.paid && o.payMethod === "cod").reduce((a, o) => a + o.total, 0);
    const n = os.length;
    return { c, n, spend: os.reduce((a, o) => a + orderRevenue(o), 0), balance, segment: n >= 4 ? "VIP" : n >= 2 ? "Repeat" : n === 1 ? "New" : "Lead", last: os.map((o) => o.date).sort().pop() };
  }), [customers, snap.orders]);
  const ret = retention(snap);
  const cur = stats.find((s) => s.c.id === sel);
  const hist = cur ? snap.orders.filter((o) => o.customerId === cur.c.id).sort((a, b) => b.date.localeCompare(a.date)) : [];
  const [seg, setSeg] = useState("All");
  const view = stats.filter((s) => seg === "All" || s.segment === seg);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Customers" value={customers.length} />
        <Kpi label="Repeat rate" value={`${ret.rate.toFixed(0)}%`} sub={`${ret.repeat} of ${ret.buyers} buyers`} />
        <Kpi label="Outstanding COD" value={lkr(stats.reduce((a, s) => a + s.balance, 0))} />
        <Kpi label="Follow-ups due" value={customers.filter((c) => c.followUp).length} />
      </div>
      <Panel>
        <DataTable rows={view} rowKey={(s) => s.c.id} searchText={(s) => `${s.c.name} ${s.c.phone} ${s.c.city}`}
          toolbar={<><Select aria-label="Segment" value={seg} onChange={(e) => setSeg(e.target.value)} className="w-36"><option>All</option><option>VIP</option><option>Repeat</option><option>New</option><option>Lead</option></Select><Button onClick={() => setAdding(true)}><Plus className="size-4" aria-hidden /> Add customer</Button></>}
          columns={[
            { key: "n", header: "Customer", primary: true, sort: (s) => s.c.name, cell: (s) => <button className="min-h-11 text-left font-medium underline-offset-2 hover:underline" onClick={() => { setSel(s.c.id); setNote(s.c.followUp ?? ""); }}>{s.c.name}</button> },
            { key: "seg", header: "Segment", sort: (s) => s.segment, cell: (s) => <Badge tone={s.segment === "VIP" ? "gold" : "neutral"}>{s.segment}</Badge> },
            { key: "o", header: "Orders", align: "right", sort: (s) => s.n, cell: (s) => s.n },
            { key: "sp", header: "Spend", align: "right", sort: (s) => s.spend, cell: (s) => lkr(s.spend) },
            { key: "b", header: "Balance", align: "right", sort: (s) => s.balance, cell: (s) => (s.balance ? <span className="text-warn">{lkr(s.balance)}</span> : "—") },
            { key: "f", header: "Follow-up", cell: (s) => s.c.followUp ?? "—" },
          ]} />
      </Panel>
      <Dialog open={!!cur} onOpenChange={(o) => !o && setSel(null)}>
        {cur && <DialogContent title={cur.c.name} description={`${cur.c.city} · ${cur.c.phone} · ${cur.segment}`}>
          <div className="space-y-4">
            <dl className="num grid grid-cols-3 gap-2 text-center"><div className="rounded-xl bg-sage/50 p-2"><dt className="text-[11px] text-muted">Orders</dt><dd className="text-lg font-semibold">{cur.n}</dd></div><div className="rounded-xl bg-sage/50 p-2"><dt className="text-[11px] text-muted">Spend</dt><dd className="text-sm font-semibold">{lkr(cur.spend)}</dd></div><div className="rounded-xl bg-sage/50 p-2"><dt className="text-[11px] text-muted">Balance</dt><dd className="text-sm font-semibold">{lkr(cur.balance)}</dd></div></dl>
            <Field label="Follow-up reminder">{(f) => <div className="flex gap-2"><Input {...f} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Call about size exchange" /><Button onClick={() => { setFollowUp(cur.c.id, note.trim() || undefined); toast(note.trim() ? "Reminder saved" : "Reminder cleared", "info"); }}>Save</Button></div>}</Field>
            <div><h3 className="mb-1 text-sm font-semibold">Purchase history</h3><ul className="divide-y divide-line text-[13px]">{hist.length === 0 && <li className="py-3 text-muted">No purchases yet.</li>}{hist.slice(0, 8).map((o) => <li key={o.id} className="flex justify-between gap-2 py-2"><span><span className="num font-medium">{o.number}</span> <span className="text-muted">{fmtDate(o.date)} · {o.lines.map((l) => l.name).join(", ")}</span></span><span className="num">{lkr(o.total)}</span></li>)}</ul></div>
          </div>
        </DialogContent>}
      </Dialog>
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent title="Add customer" description="Fictional data only — do not enter real personal information.">
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); const name = String(fd.get("name") ?? "").trim(); const phone = String(fd.get("phone") ?? "").trim(); const city = String(fd.get("city") ?? "").trim(); if (name.length < 2) return toast("Name is required", "error"); addCustomer({ name, phone: phone || "—", city: city || "—" }); toast(`${name} added`); setAdding(false); }}>
            <Field label="Name">{(f) => <Input {...f} name="name" required />}</Field>
            <Field label="Phone">{(f) => <Input {...f} name="phone" inputMode="tel" />}</Field>
            <Field label="City">{(f) => <Input {...f} name="city" />}</Field>
            <div className="flex justify-end gap-2"><DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose><Button type="submit">Add customer</Button></div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
