"use client";

import { useMemo, useState } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { Check, Minus, Plus } from "lucide-react";
import { demoSnapshot } from "@/lib/demo-snapshot";
import { dailySeries, isActive, orderRevenue } from "@/domain/analytics";
import type { OrderStatus } from "@/domain/types";
import { cn, fmtDate, lkr } from "@/lib/utils";
import { Badge, Slider, Switch } from "@/components/ui/kit";
import { Button } from "@/components/ui/button";
import { AssistantPanel } from "@/features/intelligence/panels";
import { Tabs, TabList, Tab, TabPanel } from "@/components/ui/tabs";
import { Reveal, TextReveal } from "@/components/ui/motion";

/* Each mini-demo is a small, working interaction on seeded data. */

function PosMini() {
  const items = [["Everyday Cotton Tee", 2900], ["Dad Cap", 1900], ["Canvas Tote", 3400]] as const;
  const [cart, setCart] = useState<Record<string, number>>({});
  const [paid, setPaid] = useState(false);
  const total = items.reduce((a, [n, p]) => a + (cart[n] ?? 0) * p, 0);
  return (
    <div className="space-y-3">
      {items.map(([n, p]) => (
        <div key={n} className="flex items-center justify-between gap-3 text-sm"><span>{n}<span className="num block text-xs text-muted">{lkr(p)}</span></span>
          <span className="flex items-center"><button aria-label={`Remove one ${n}`} className="grid size-11 place-items-center rounded-full hover:bg-charcoal/7" onClick={() => { setPaid(false); setCart((c) => ({ ...c, [n]: Math.max(0, (c[n] ?? 0) - 1) })); }}><Minus className="size-4" /></button><span className="num w-6 text-center">{cart[n] ?? 0}</span><button aria-label={`Add one ${n}`} className="grid size-11 place-items-center rounded-full hover:bg-charcoal/7" onClick={() => { setPaid(false); setCart((c) => ({ ...c, [n]: (c[n] ?? 0) + 1 })); }}><Plus className="size-4" /></button></span></div>
      ))}
      <div className="flex items-center justify-between border-t border-line pt-3"><span className="num text-lg font-semibold">{lkr(total)}</span>
        <Button size="sm" disabled={!total} onClick={() => { setPaid(true); setCart({}); }}>{paid ? <><Check className="size-4" /> Paid</> : "Charge"}</Button></div>
      <p className="text-xs text-muted">{paid ? "Sale recorded. In the full demo above this also updates stock and orders." : "A two-tap sale. The full POS is in the demo above."}</p>
    </div>
  );
}

function InventoryMini() {
  const [stock, setStock] = useState<Record<string, number>>({ "Linen Camp Shirt · M": 14, "Wrap Midi Dress · S": 6, "Slim Chino · 32": 3, "Canvas Tote": 22 });
  return (
    <ul className="space-y-1">
      {Object.entries(stock).map(([n, s]) => (
        <li key={n} className="flex items-center justify-between gap-2 text-sm"><span className="min-w-0 flex-1 truncate">{n}</span>
          {s <= 5 && <Badge tone={s === 0 ? "bad" : "warn"}>{s === 0 ? "Out" : "Low"}</Badge>}
          <button aria-label={`Decrease stock of ${n}`} className="grid size-11 place-items-center rounded-full hover:bg-charcoal/7" onClick={() => setStock((x) => ({ ...x, [n]: Math.max(0, x[n] - 1) }))}><Minus className="size-4" /></button>
          <span className="num w-7 text-center font-semibold">{s}</span>
          <button aria-label={`Increase stock of ${n}`} className="grid size-11 place-items-center rounded-full hover:bg-charcoal/7" onClick={() => setStock((x) => ({ ...x, [n]: x[n] + 1 }))}><Plus className="size-4" /></button></li>
      ))}
    </ul>
  );
}

function CrmMini() {
  const rows = useMemo(() => demoSnapshot.customers.slice(0, 8).map((c) => {
    const os = demoSnapshot.orders.filter((o) => o.customerId === c.id && isActive(o));
    return { c, n: os.length, ltv: os.reduce((a, o) => a + orderRevenue(o), 0), last: os.map((o) => o.date).sort().pop() };
  }), []);
  const [sel, setSel] = useState(rows[0].c.id);
  const [follow, setFollow] = useState<Record<string, boolean>>({});
  const r = rows.find((x) => x.c.id === sel)!;
  const seg = r.n >= 4 ? "VIP" : r.n >= 2 ? "Repeat" : r.n === 1 ? "New" : "Lead";
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <ul role="listbox" aria-label="Customers" className="max-h-52 space-y-1 overflow-y-auto">
        {rows.map(({ c }) => <li key={c.id}><button role="option" aria-selected={sel === c.id} onClick={() => setSel(c.id)} className={cn("min-h-11 w-full rounded-xl px-3 text-left text-sm", sel === c.id ? "bg-forest text-ivory" : "hover:bg-charcoal/6")}>{c.name}</button></li>)}
      </ul>
      <div className="space-y-2 text-sm">
        <Badge tone="gold">{seg}</Badge>
        <p className="font-display text-xl">{r.c.name}</p>
        <p className="text-xs text-muted">{r.c.city}</p>
        <dl className="num grid grid-cols-2 gap-2 text-xs"><div><dt className="text-muted">Orders</dt><dd className="text-base font-semibold">{r.n}</dd></div><div><dt className="text-muted">Lifetime value</dt><dd className="text-base font-semibold">{lkr(r.ltv)}</dd></div></dl>
        <p className="text-xs text-muted">Last purchase: {r.last ? fmtDate(r.last) : "—"}</p>
        <label className="flex min-h-11 items-center justify-between gap-2 text-xs">Follow-up reminder <Switch label="Follow-up reminder" checked={!!follow[sel]} onChange={(v) => setFollow((f) => ({ ...f, [sel]: v }))} /></label>
      </div>
    </div>
  );
}

const FLOW: OrderStatus[] = ["new", "confirmed", "packed", "shipped", "delivered"];
function OrdersMini() {
  const [orders, setOrders] = useState([{ id: "VN-2041", ch: "WhatsApp", item: "Linen Camp Shirt × 2", s: 0 }, { id: "VN-2042", ch: "Instagram", item: "Wrap Midi Dress × 1", s: 1 }, { id: "VN-2043", ch: "Online shop", item: "Dad Cap × 3", s: 2 }, { id: "VN-2044", ch: "Store", item: "Canvas Tote × 1", s: 4 }]);
  return (
    <ul className="divide-y divide-line">
      {orders.map((o) => (
        <li key={o.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
          <span className="min-w-0"><span className="num block font-medium">{o.id} <span className="font-normal text-muted">· {o.ch}</span></span><span className="block truncate text-xs text-muted">{o.item}</span></span>
          <Button variant={o.s === 4 ? "ghost" : "outline"} size="sm" disabled={o.s === 4} aria-label={`Advance order ${o.id} from ${FLOW[o.s]}`} onClick={() => setOrders((l) => l.map((x) => (x.id === o.id ? { ...x, s: x.s + 1 } : x)))}>{o.s === 4 ? "Delivered" : `${FLOW[o.s]} →`}</Button>
        </li>
      ))}
    </ul>
  );
}

function DeliveryMini() {
  const [p, setP] = useState([{ t: "SW900112", cod: 8450, d: false, c: "Swift Courier" }, { t: "IS900113", cod: 12300, d: false, c: "IslandExpress" }, { t: "CR900114", cod: 0, d: true, c: "CityRun" }]);
  const collect = p.filter((x) => x.d).reduce((a, x) => a + x.cod, 0);
  return (
    <div>
      <ul className="divide-y divide-line">
        {p.map((x) => (
          <li key={x.t} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
            <span><span className="font-mono text-xs">{x.t}</span><span className="num block text-xs text-muted">COD {lkr(x.cod)}</span></span>
            <select aria-label={`Courier for ${x.t}`} value={x.c} onChange={(e) => setP((l) => l.map((y) => (y.t === x.t ? { ...y, c: e.target.value } : y)))} className="min-h-11 rounded-lg border border-charcoal/20 bg-white px-2 text-xs"><option>Swift Courier</option><option>IslandExpress</option><option>CityRun</option></select>
            <Button size="sm" variant={x.d ? "ghost" : "outline"} onClick={() => setP((l) => l.map((y) => (y.t === x.t ? { ...y, d: !y.d } : y)))}>{x.d ? "Delivered ✓" : "Mark delivered"}</Button>
          </li>
        ))}
      </ul>
      <p className="num mt-2 text-sm">COD to reconcile: <strong>{lkr(collect)}</strong></p>
    </div>
  );
}

function FinanceMini() {
  const [rev, setRev] = useState(480000), [cogs, setCogs] = useState(48), [exp, setExp] = useState(210000);
  const gp = rev * (1 - cogs / 100);
  return (
    <div className="space-y-4">
      <Slider label="Monthly net sales" min={100000} max={1000000} step={10000} value={rev} onChange={setRev} format={lkr} />
      <Slider label="Product cost share" min={20} max={80} value={cogs} onChange={setCogs} format={(n) => `${n}%`} />
      <Slider label="Operating expenses" min={50000} max={500000} step={5000} value={exp} onChange={setExp} format={lkr} />
      <dl className="num grid grid-cols-2 gap-2 border-t border-line pt-3 text-sm"><div><dt className="text-xs text-muted">Gross profit (estimate)</dt><dd className="text-lg font-semibold">{lkr(gp)}</dd></div><div><dt className="text-xs text-muted">After expenses</dt><dd className={cn("text-lg font-semibold", gp - exp < 0 && "text-danger")}>{lkr(gp - exp)}</dd></div></dl>
      <p className="text-xs text-muted">An estimate for illustration — not an accounting report.</p>
    </div>
  );
}

const PERMS = ["Take sales", "Apply discounts", "Issue refunds", "Edit prices", "View profit"] as const;
const ROLES: Record<string, boolean[]> = { Cashier: [true, false, false, false, false], Manager: [true, true, true, false, true], Owner: [true, true, true, true, true] };
function StaffMini() {
  const [role, setRole] = useState("Cashier");
  return (
    <div>
      <div role="group" aria-label="Role" className="flex gap-1.5">{Object.keys(ROLES).map((r) => <button key={r} aria-pressed={role === r} onClick={() => setRole(r)} className={cn("min-h-11 rounded-full border px-4 text-sm", role === r ? "border-forest bg-forest text-ivory" : "border-charcoal/20")}>{r}</button>)}</div>
      <ul className="mt-3 space-y-1.5 text-sm">{PERMS.map((p, i) => <li key={p} className="flex items-center justify-between rounded-lg bg-white px-3 py-2"><span>{p}</span>{ROLES[role][i] ? <Badge tone="good">Allowed</Badge> : <Badge tone="neutral">Restricted</Badge>}</li>)}</ul>
      <p className="mt-2 text-xs text-muted">Illustrative role matrix. Real authorization must be enforced server-side.</p>
    </div>
  );
}

function AnalyticsMini() {
  const [d, setD] = useState(14);
  const data = useMemo(() => dailySeries(demoSnapshot.orders, demoSnapshot.now, d).map((x) => ({ ...x, l: x.date.slice(5) })), [d]);
  const sum = data.reduce((a, x) => a + x.revenue, 0);
  return (
    <div>
      <div role="group" aria-label="Range" className="flex gap-1.5">{[7, 14, 30].map((n) => <button key={n} aria-pressed={d === n} onClick={() => setD(n)} className={cn("min-h-11 rounded-full border px-4 text-sm", d === n ? "border-forest bg-forest text-ivory" : "border-charcoal/20")}>{n}d</button>)}</div>
      <p className="num mt-3 font-display text-3xl">{lkr(sum)}</p>
      <div className="h-32" role="img" aria-label={`Revenue over ${d} days`}><ResponsiveContainer width="100%" height="100%" minWidth={0}><AreaChart data={data}><XAxis dataKey="l" hide /><Tooltip formatter={(v) => lkr(Number(v))} contentStyle={{ fontSize: 12, borderRadius: 10 }} /><Area dataKey="revenue" stroke="#287D61" fill="#DCE9DF" strokeWidth={2} animationDuration={600} /></AreaChart></ResponsiveContainer></div>
    </div>
  );
}

const MODULES = [
  { id: "pos", name: "Point of Sale", line: "A counter that never makes a customer wait.", body: "Variants, barcodes, discounts and split-second checkout — on a phone, tablet or till.", demo: <PosMini /> },
  { id: "inventory", name: "Inventory", line: "Know what you have before you sell it.", body: "Live stock by size and colour, with low-stock warnings and supplier-aware reorder suggestions.", demo: <InventoryMini /> },
  { id: "crm", name: "CRM", line: "Remember every regular.", body: "Purchase history, segments, balances and follow-up reminders on one customer card.", demo: <CrmMini /> },
  { id: "orders", name: "Orders", line: "WhatsApp, Instagram and the shop floor — one queue.", body: "Enter social orders in seconds and move them from new to delivered without losing a thread.", demo: <OrdersMini /> },
  { id: "delivery", name: "Delivery", line: "Parcels, couriers and cash on delivery.", body: "Tracking numbers, COD amounts and reconciliation against courier settlements.", demo: <DeliveryMini /> },
  { id: "finance", name: "Finance", line: "Profit you can actually see.", body: "Revenue, product costs and expenses with clear gross-profit estimates.", demo: <FinanceMini /> },
  { id: "staff", name: "Staff", line: "The right access for every role.", body: "Cashiers sell. Managers adjust. Owners see everything.", demo: <StaffMini /> },
  { id: "analytics", name: "Analytics", line: "Questions answered by your own data.", body: "Trends and product performance that update as you sell.", demo: <AnalyticsMini /> },
  { id: "ai", name: "Velnora Intelligence", line: "Ask in English or Sinhala.", body: "A prototype assistant that answers from verified demo metrics — with the working shown.", demo: <AssistantPanel snapshot={demoSnapshot} compact /> },
];

export function Modules() {
  return (
    <section id="modules" className="on-dark section-y bg-forest text-ivory">
      <div className="container-rf">
        <p className="eyebrow !text-champagne">Connected modules</p>
        <TextReveal text={"Nine modules.\nOne source of truth."} className="display-lg mt-4" />
        <p className="lede mt-6 !text-ivory/70">Every module below is a working mini-demo on seeded data. Try them — then see them connected in the dashboard.</p>
        <Reveal className="mt-12">
          <Tabs defaultValue="pos" className="grid gap-8 lg:grid-cols-[16rem_1fr] lg:gap-14">
            <TabList label="Modules" className="flex-row lg:flex-col lg:overflow-visible [&>button]:text-ivory/70 [&>button]:hover:bg-ivory/10 [&>button[data-state=active]]:bg-ivory [&>button[data-state=active]]:text-forest lg:[&>button]:justify-start lg:[&>button]:text-left lg:[&>button]:text-base">
              {MODULES.map((m) => <Tab key={m.id} value={m.id}>{m.name}</Tab>)}
            </TabList>
            <div>
              {MODULES.map((m) => (
                <TabPanel key={m.id} value={m.id} className="grid gap-8 outline-none md:grid-cols-[1fr_1.1fr] md:items-start">
                  <div><h3 className="display-md">{m.line}</h3><p className="mt-4 max-w-md text-ivory/70">{m.body}</p></div>
                  <div className="rounded-2xl bg-ivory p-4 text-charcoal md:p-6">{m.demo}</div>
                </TabPanel>
              ))}
            </div>
          </Tabs>
        </Reveal>
      </div>
    </section>
  );
}
