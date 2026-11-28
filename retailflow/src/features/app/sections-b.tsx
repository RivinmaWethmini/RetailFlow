"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, ExternalLink, FileText, PackageCheck, Plus, Receipt as ReceiptIcon } from "lucide-react";
import { useAppStore } from "@/store/retail";
import { isActive, kpis, orderCogs, orderRevenue, paymentStatus } from "@/domain/analytics";
import type { Channel, DeliveryStatus, Order, OrderStatus, PayMethod } from "@/domain/types";
import { cn, fmtDate, fmtDateTime, lkr, num } from "@/lib/utils";
import { Badge, Field, Input, Panel, Select } from "@/components/ui/kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogClose } from "@/components/ui/dialog";
import { DataTable } from "@/components/ui/data-table";
import { Tabs, TabList, Tab, TabPanel } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { Receipt } from "@/components/receipt";
import { saveReceipt, toReceipt } from "@/lib/receipts";
import { CodPanel } from "@/features/intelligence/panels";
import { ConfirmDialog, Kpi, ORDER_STATUSES, StatusBadge, channelLabel } from "./common";
import { useSnapshot, useUi } from "./hooks";

/* --------------------------------------------------------------- Orders */
export function Orders() {
  const orders = useAppStore((s) => s.orders);
  const products = useAppStore((s) => s.products);
  const variants = useAppStore((s) => s.variants);
  const customers = useAppStore((s) => s.customers);
  const settings = useAppStore((s) => s.settings);
  const placeOrder = useAppStore((s) => s.placeOrder);
  const setOrderStatus = useAppStore((s) => s.setOrderStatus);

  const [channel, setChannel] = useState<"all" | Channel>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | OrderStatus>("all");
  const [creating, setCreating] = useState(false);
  const [viewing, setViewing] = useState<Order | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; number: string; next: "cancelled" | "returned" } | null>(null);
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);

  // Manual social order state
  const [newCh, setNewCh] = useState<Channel>("whatsapp");
  const [newCust, setNewCust] = useState("");
  const [newPay, setNewPay] = useState<PayMethod>("cod");
  const [newVar, setNewVar] = useState(() => variants.find((v) => v.stock > 0)?.id ?? variants[0]?.id ?? "");
  const [newQty, setNewQty] = useState("1");
  const [newNote, setNewNote] = useState("");

  const pById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const cById = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);

  const rows = useMemo(
    () =>
      orders
        .filter((o) => (channel === "all" || o.channel === channel) && (statusFilter === "all" || o.status === statusFilter))
        .slice()
        .sort((a, b) => b.date.localeCompare(a.date)),
    [orders, channel, statusFilter],
  );

  const counts = useMemo(() => {
    const m: Record<string, number> = { all: orders.length, whatsapp: 0, instagram: 0, online: 0, store: 0 };
    orders.forEach((o) => (m[o.channel] = (m[o.channel] ?? 0) + 1));
    return m;
  }, [orders]);

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const qty = parseInt(newQty, 10);
    if (!newVar || !Number.isInteger(qty) || qty < 1) {
      toast("Select an item and valid quantity", "error");
      return;
    }
    const res = placeOrder({
      lines: [{ variantId: newVar, qty }],
      discount: null,
      taxRatePct: settings.taxRate,
      payMethod: newPay,
      customerId: newCust || null,
      channel: newCh,
      note: newNote.trim() || undefined,
    });
    if (!res.ok) {
      toast(res.error, "error");
      return;
    }
    saveReceipt(toReceipt(res.order, settings.businessName));
    toast(`Order ${res.order.number} created (${channelLabel[newCh]})`);
    setCreating(false);
    setNewNote("");
    setNewQty("1");
  }

  function onStatusSelect(o: Order, next: OrderStatus) {
    if (next === "cancelled" || next === "returned") {
      setConfirm({ id: o.id, number: o.number, next });
      return;
    }
    setOrderStatus(o.id, next);
    toast(`${o.number} marked ${next}`, "info");
  }

  return (
    <div className="space-y-4">
      <div role="note" className="rounded-2xl border border-line bg-sage/45 px-4 py-3 text-xs text-forest">
        <strong>Social Commerce Order Inbox (Phase 1 mock).</strong> WhatsApp, Instagram, online and in-store orders share one queue. No live Meta or WhatsApp API is connected — use <em>New order</em> to log social orders manually.
      </div>

      <div role="group" aria-label="Filter by channel" className="hide-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1">
        {(["all", "whatsapp", "instagram", "online", "store"] as const).map((c) => (
          <button
            key={c}
            aria-pressed={channel === c}
            onClick={() => setChannel(c)}
            className={cn(
              "min-h-11 shrink-0 rounded-full border px-4 text-sm transition-colors",
              channel === c ? "border-forest bg-forest text-ivory" : "border-charcoal/20 bg-white hover:border-charcoal/50",
            )}
          >
            {c === "all" ? "All channels" : channelLabel[c]} <span className="num ml-1 opacity-70">{counts[c]}</span>
          </button>
        ))}
      </div>

      <Panel>
        <DataTable
          rows={rows}
          rowKey={(o) => o.id}
          pageSize={10}
          searchText={(o) => `${o.number} ${cById.get(o.customerId ?? "")?.name ?? "Walk-in"} ${o.lines.map((l) => l.name).join(" ")}`}
          toolbar={
            <>
              <Select aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as "all" | OrderStatus)} className="w-36">
                <option value="all">All statuses</option>
                {ORDER_STATUSES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </Select>
              <Button onClick={() => setCreating(true)}><Plus className="size-4" aria-hidden /> New order</Button>
            </>
          }
          columns={[
            {
              key: "n", header: "Order", primary: true, sort: (o) => o.number,
              cell: (o) => (
                <div>
                  <span className="num font-medium">{o.number}</span>
                  <span className="block text-xs text-muted">{fmtDate(o.date)} · {channelLabel[o.channel]}</span>
                </div>
              ),
            },
            { key: "c", header: "Customer", cell: (o) => cById.get(o.customerId ?? "")?.name ?? <span className="text-muted">Walk-in</span> },
            { key: "i", header: "Items", cell: (o) => <span className="text-xs">{o.lines.map((l) => `${l.name} ×${l.qty}`).join(", ")}</span>, hideOnMobile: true },
            { key: "p", header: "Payment", cell: (o) => <span className="capitalize">{o.payMethod} {o.paid ? <Badge tone="good" className="ml-1">Paid</Badge> : <Badge tone="warn" className="ml-1">Unpaid</Badge>}</span> },
            { key: "t", header: "Total", align: "right", sort: (o) => o.total, cell: (o) => lkr(o.total) },
            {
              key: "s", header: "Status", sort: (o) => o.status,
              cell: (o) => (
                <Select aria-label={`Status for ${o.number}`} value={o.status} onChange={(e) => onStatusSelect(o, e.target.value as OrderStatus)} className="w-32 !min-h-9 text-xs">
                  {ORDER_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                </Select>
              ),
            },
            {
              key: "a", header: "",
              cell: (o) => (
                <Button size="sm" variant="ghost" aria-label={`View receipt for ${o.number}`} onClick={() => { saveReceipt(toReceipt(o, settings.businessName)); setViewing(o); }}>
                  <ReceiptIcon className="size-4" aria-hidden />
                </Button>
              ),
            },
          ]}
        />
      </Panel>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent title="Create manual order" description="Log a WhatsApp, Instagram, online or counter order. Inventory updates immediately.">
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Channel">{(f) => <Select {...f} value={newCh} onChange={(e) => setNewCh(e.target.value as Channel)}><option value="whatsapp">WhatsApp</option><option value="instagram">Instagram</option><option value="online">Online shop</option><option value="store">Store</option></Select>}</Field>
              <Field label="Payment method">{(f) => <Select {...f} value={newPay} onChange={(e) => setNewPay(e.target.value as PayMethod)}><option value="cod">Cash on delivery</option><option value="bank">Bank transfer</option><option value="card">Card</option><option value="cash">Cash</option></Select>}</Field>
            </div>
            <Field label="Customer">{(f) => <Select {...f} value={newCust} onChange={(e) => setNewCust(e.target.value)}><option value="">Walk-in / Unassigned</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.city})</option>)}</Select>}</Field>
            <Field label="Product variant">{(f) => (
              <Select {...f} value={newVar} onChange={(e) => setNewVar(e.target.value)}>
                {variants.filter((v) => v.stock > 0).map((v) => {
                  const p = pById.get(v.productId)!;
                  return <option key={v.id} value={v.id}>{p.name} — {v.color}/{v.size} ({v.stock} left · {lkr(p.price)})</option>;
                })}
              </Select>
            )}</Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Quantity">{(f) => <Input {...f} type="number" min={1} max={50} value={newQty} onChange={(e) => setNewQty(e.target.value)} />}</Field>
              <Field label="Note (optional)">{(f) => <Input {...f} placeholder="e.g. IG DM @buyer" value={newNote} onChange={(e) => setNewNote(e.target.value)} />}</Field>
            </div>
            <div className="flex justify-end gap-2"><DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose><Button type="submit">Create order</Button></div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        {viewing && (
          <DialogContent title={`Order ${viewing.number}`} description={`${channelLabel[viewing.channel]} · ${fmtDateTime(viewing.date)}`}>
            <Receipt r={toReceipt(viewing, settings.businessName)} origin={origin} />
          </DialogContent>
        )}
      </Dialog>

      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={`${confirm?.next === "returned" ? "Return" : "Cancel"} order ${confirm?.number}?`}
        body={confirm?.next === "returned" ? "This marks the order returned, restocks its items and records a refund." : "This cancels the order and restores its items to stock."}
        confirmLabel={confirm?.next === "returned" ? "Confirm return" : "Cancel order"}
        danger
        onConfirm={() => {
          if (!confirm) return;
          setOrderStatus(confirm.id, confirm.next);
          toast(`${confirm.number} marked ${confirm.next} — stock restored`);
        }}
      />
    </div>
  );
}

/* ------------------------------------------------------------ Suppliers */
export function Suppliers() {
  const suppliers = useAppStore((s) => s.suppliers);
  const products = useAppStore((s) => s.products);
  const purchases = useAppStore((s) => s.purchases);
  return (
    <Panel title="Suppliers & lead times">
      <DataTable
        rows={suppliers}
        rowKey={(s) => s.id}
        searchText={(s) => `${s.name} ${s.contact}`}
        columns={[
          { key: "n", header: "Supplier", primary: true, sort: (s) => s.name, cell: (s) => <span className="font-medium">{s.name}</span> },
          { key: "l", header: "Lead time", align: "right", sort: (s) => s.leadTimeDays, cell: (s) => `${s.leadTimeDays} days` },
          { key: "p", header: "Products supplied", align: "right", cell: (s) => products.filter((p) => p.supplierId === s.id).length },
          { key: "po", header: "Purchase orders", align: "right", cell: (s) => purchases.filter((x) => x.supplierId === s.id).length },
          { key: "c", header: "Contact (fictional)", cell: (s) => <span className="text-muted">{s.contact}</span> },
        ]}
      />
    </Panel>
  );
}

/* ------------------------------------------------------------ Purchases */
export function Purchases() {
  const purchases = useAppStore((s) => s.purchases);
  const suppliers = useAppStore((s) => s.suppliers);
  const products = useAppStore((s) => s.products);
  const variants = useAppStore((s) => s.variants);
  const receivePurchase = useAppStore((s) => s.receivePurchase);
  const createPurchase = useAppStore((s) => s.createPurchase);

  const [open, setOpen] = useState(false);
  const [supId, setSupId] = useState(suppliers[0]?.id ?? "");
  const [varId, setVarId] = useState(variants[0]?.id ?? "");
  const [qty, setQty] = useState("15");

  const sById = useMemo(() => new Map(suppliers.map((s) => [s.id, s])), [suppliers]);
  const pById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const vById = useMemo(() => new Map(variants.map((v) => [v.id, v])), [variants]);

  function onCreate(e: React.FormEvent) {
    e.preventDefault();
    const q = parseInt(qty, 10);
    const v = vById.get(varId);
    const p = v ? pById.get(v.productId) : null;
    if (!v || !p || !Number.isInteger(q) || q < 1) {
      toast("Enter a valid variant and quantity", "error");
      return;
    }
    createPurchase(supId, [{ variantId: v.id, qty: q, unitCost: p.cost }]);
    toast(`Purchase order created for ${q} × ${p.name}`);
    setOpen(false);
  }

  return (
    <>
      <Panel title="Purchase orders">
        <DataTable
          rows={purchases}
          rowKey={(po) => po.id}
          searchText={(po) => `${po.id} ${sById.get(po.supplierId)?.name ?? ""}`}
          toolbar={<Button onClick={() => setOpen(true)}><Plus className="size-4" aria-hidden /> New purchase order</Button>}
          columns={[
            { key: "id", header: "PO #", primary: true, cell: (po) => <span className="font-mono text-xs font-semibold uppercase">{po.id}</span> },
            { key: "s", header: "Supplier", cell: (po) => sById.get(po.supplierId)?.name ?? po.supplierId },
            { key: "d", header: "Date", sort: (po) => po.date, cell: (po) => fmtDate(po.date) },
            { key: "l", header: "Lines", cell: (po) => po.lines.map((l) => { const v = vById.get(l.variantId); return `${pById.get(v?.productId ?? "")?.name ?? l.variantId} ×${l.qty}`; }).join(", ") },
            { key: "c", header: "Total cost", align: "right", cell: (po) => lkr(po.lines.reduce((a, l) => a + l.qty * l.unitCost, 0)) },
            { key: "st", header: "Status", cell: (po) => <Badge tone={po.status === "received" ? "good" : "warn"}>{po.status}</Badge> },
            {
              key: "a", header: "",
              cell: (po) =>
                po.status === "ordered" ? (
                  <Button size="sm" variant="outline" onClick={() => { receivePurchase(po.id); toast(`${po.id.toUpperCase()} received — inventory updated`); }}>
                    <PackageCheck className="size-3.5" aria-hidden /> Receive stock
                  </Button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs text-muted"><Check className="size-3.5 text-emerald" aria-hidden /> Received</span>
                ),
            },
          ]}
        />
      </Panel>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Create purchase order" description="Stock increases when you mark the order as received.">
          <form onSubmit={onCreate} className="space-y-4">
            <Field label="Supplier">{(f) => <Select {...f} value={supId} onChange={(e) => setSupId(e.target.value)}>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.leadTimeDays}d lead)</option>)}</Select>}</Field>
            <Field label="Variant">{(f) => (
              <Select {...f} value={varId} onChange={(e) => setVarId(e.target.value)}>
                {variants.map((v) => {
                  const p = pById.get(v.productId)!;
                  return <option key={v.id} value={v.id}>{p.name} — {v.color}/{v.size} (stock {v.stock} · cost {lkr(p.cost)})</option>;
                })}
              </Select>
            )}</Field>
            <Field label="Quantity">{(f) => <Input {...f} type="number" min={1} max={1000} value={qty} onChange={(e) => setQty(e.target.value)} />}</Field>
            <div className="flex justify-end gap-2"><DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose><Button type="submit">Create PO</Button></div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* ------------------------------------------------------------- Invoices */
export function Invoices() {
  const orders = useAppStore((s) => s.orders);
  const customers = useAppStore((s) => s.customers);
  const settings = useAppStore((s) => s.settings);
  const [sel, setSel] = useState<Order | null>(null);
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const cById = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);
  const rows = useMemo(() => orders.filter((o) => o.status !== "cancelled").slice().sort((a, b) => b.date.localeCompare(a.date)), [orders]);

  return (
    <>
      <Panel title="Invoices & receipts">
        <DataTable
          rows={rows}
          rowKey={(o) => o.id}
          pageSize={10}
          searchText={(o) => `${o.number} ${cById.get(o.customerId ?? "")?.name ?? "Walk-in"}`}
          columns={[
            { key: "id", header: "Invoice", primary: true, sort: (o) => o.number, cell: (o) => <span className="num font-medium">INV-{o.number.slice(3)}</span> },
            { key: "d", header: "Date", sort: (o) => o.date, cell: (o) => fmtDate(o.date) },
            { key: "c", header: "Customer", cell: (o) => cById.get(o.customerId ?? "")?.name ?? "Walk-in" },
            { key: "t", header: "Total", align: "right", sort: (o) => o.total, cell: (o) => lkr(o.total) },
            { key: "p", header: "Payment", cell: (o) => (o.refunded > 0 ? <Badge tone="warn">Refunded</Badge> : o.paid ? <Badge tone="good">Paid</Badge> : <Badge tone="gold">Due (COD)</Badge>) },
            {
              key: "a", header: "",
              cell: (o) => (
                <Button size="sm" variant="outline" onClick={() => { saveReceipt(toReceipt(o, settings.businessName)); setSel(o); }}>
                  <FileText className="size-3.5" aria-hidden /> Preview / QR
                </Button>
              ),
            },
          ]}
        />
      </Panel>
      <Dialog open={!!sel} onOpenChange={(o) => !o && setSel(null)}>
        {sel && (
          <DialogContent title={`Invoice INV-${sel.number.slice(3)}`} description="Printable demo receipt with QR link (no customer PII embedded).">
            <Receipt r={toReceipt(sel, settings.businessName)} origin={origin} />
            <div className="mt-3 text-center print:hidden">
              <a href={`/receipt/${sel.id}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-emerald underline">
                Open standalone receipt page <ExternalLink className="size-3" aria-hidden />
              </a>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

/* ------------------------------------------------------------- Payments */
export function Payments() {
  const snap = useSnapshot();
  const range = useUi((s) => s.range);
  const pay = useMemo(() => paymentStatus(snap, range), [snap, range]);
  const byMethod = useMemo(() => {
    const m: Record<string, number> = { cash: 0, card: 0, cod: 0, bank: 0 };
    snap.orders.filter(isActive).forEach((o) => (m[o.payMethod] = (m[o.payMethod] ?? 0) + o.total));
    return m;
  }, [snap.orders]);
  const rows = useMemo(() => snap.orders.filter((o) => o.status !== "cancelled").slice().sort((a, b) => b.date.localeCompare(a.date)), [snap.orders]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={`Collected (${range}d)`} value={lkr(pay.collected)} tone="good" />
        <Kpi label={`COD pending (${range}d)`} value={lkr(pay.pendingCod)} />
        <Kpi label={`Refunded (${range}d)`} value={lkr(pay.refunded)} tone={pay.refunded > 0 ? "bad" : undefined} />
        <Kpi label="Card + Bank total" value={lkr(byMethod.card + byMethod.bank)} sub={`Cash ${lkr(byMethod.cash)}`} />
      </div>
      <Panel title="Payment ledger">
        <DataTable
          rows={rows}
          rowKey={(o) => o.id}
          pageSize={10}
          searchText={(o) => `${o.number} ${o.payMethod} ${o.channel}`}
          columns={[
            { key: "n", header: "Order", primary: true, sort: (o) => o.number, cell: (o) => <span className="num font-medium">{o.number}</span> },
            { key: "d", header: "Date", sort: (o) => o.date, cell: (o) => fmtDate(o.date) },
            { key: "m", header: "Method", sort: (o) => o.payMethod, cell: (o) => <span className="capitalize">{o.payMethod}</span> },
            { key: "s", header: "Order status", cell: (o) => <StatusBadge s={o.status} /> },
            { key: "a", header: "Amount", align: "right", sort: (o) => o.total, cell: (o) => lkr(o.total) },
            { key: "r", header: "Refunded", align: "right", cell: (o) => (o.refunded > 0 ? <span className="text-danger">-{lkr(o.refunded)}</span> : "—") },
            { key: "st", header: "Settlement", cell: (o) => (o.paid ? <Badge tone="good">Collected</Badge> : <Badge tone="warn">Pending</Badge>) },
          ]}
        />
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------- Expenses */
export function Expenses() {
  const expenses = useAppStore((s) => s.expenses);
  const addExpense = useAppStore((s) => s.addExpense);
  const snap = useSnapshot();
  const range = useUi((s) => s.range);
  const [open, setOpen] = useState(false);
  const [cat, setCat] = useState("Marketing");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");

  const k = useMemo(() => kpis(snap, range), [snap, range]);
  const windowExp = useMemo(() => {
    const cutoff = snap.now.getTime() - range * 864e5;
    return expenses.filter((e) => new Date(e.date).getTime() > cutoff).reduce((a, e) => a + e.amount, 0);
  }, [expenses, snap.now, range]);
  const totalCogs = useMemo(() => snap.orders.filter(isActive).reduce((a, o) => a + orderCogs(o), 0), [snap.orders]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0) {
      toast("Enter a valid positive amount", "error");
      return;
    }
    addExpense({ date: new Date().toISOString(), category: cat, amount: n, note: note.trim() || `${cat} expense` });
    toast(`Expense of ${lkr(n)} recorded`);
    setAmount("");
    setNote("");
    setOpen(false);
  }

  return (
    <div className="space-y-4">
      <div role="note" className="rounded-2xl border border-line bg-champagne/25 px-4 py-3 text-xs text-forest">
        <strong>Finance estimate — not a full accounting report.</strong> Gross profit below is calculated from seeded product unit costs minus discounts, excluding tax accounting, depreciation and statutory filings.
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={`Net sales (${range}d)`} value={lkr(k.revenue)} />
        <Kpi label={`Gross profit est. (${range}d)`} value={lkr(k.grossProfit)} sub={`${k.margin.toFixed(1)}% margin`} />
        <Kpi label={`Operating expenses (${range}d)`} value={lkr(windowExp)} />
        <Kpi label="Est. after expenses" value={lkr(k.grossProfit - windowExp)} tone={k.grossProfit - windowExp >= 0 ? "good" : "bad"} sub={`60d COGS ${lkr(totalCogs)}`} />
      </div>
      <Panel title="Expense log">
        <DataTable
          rows={expenses}
          rowKey={(e) => e.id}
          searchText={(e) => `${e.category} ${e.note}`}
          toolbar={<Button onClick={() => setOpen(true)}><Plus className="size-4" aria-hidden /> Record expense</Button>}
          columns={[
            { key: "d", header: "Date", primary: true, sort: (e) => e.date, cell: (e) => fmtDate(e.date) },
            { key: "c", header: "Category", sort: (e) => e.category, cell: (e) => <Badge>{e.category}</Badge> },
            { key: "n", header: "Note", cell: (e) => e.note },
            { key: "a", header: "Amount", align: "right", sort: (e) => e.amount, cell: (e) => lkr(e.amount) },
          ]}
        />
      </Panel>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Record expense">
          <form onSubmit={submit} className="space-y-4">
            <Field label="Category">{(f) => <Select {...f} value={cat} onChange={(e) => setCat(e.target.value)}>{["Rent", "Salaries", "Marketing", "Utilities", "Packaging", "Courier", "Other"].map((c) => <option key={c}>{c}</option>)}</Select>}</Field>
            <Field label="Amount (LKR)">{(f) => <Input {...f} type="number" min={1} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required />}</Field>
            <Field label="Note">{(f) => <Input {...f} placeholder="What was this for?" value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
            <div className="flex justify-end gap-2"><DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose><Button type="submit">Save expense</Button></div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ------------------------------------------------------------- Delivery */
const D_STATUSES: DeliveryStatus[] = ["pending", "in_transit", "delivered", "returned"];
export function DeliveryView() {
  const deliveries = useAppStore((s) => s.deliveries);
  const orders = useAppStore((s) => s.orders);
  const setDeliveryStatus = useAppStore((s) => s.setDeliveryStatus);
  const snap = useSnapshot();
  const [courier, setCourier] = useState("All");

  const oById = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);
  const couriers = useMemo(() => ["All", ...Array.from(new Set(deliveries.map((d) => d.courier)))], [deliveries]);
  const rows = useMemo(() => deliveries.filter((d) => courier === "All" || d.courier === courier).slice().sort((a, b) => b.date.localeCompare(a.date)), [deliveries, courier]);

  const counts = {
    inTransit: deliveries.filter((d) => d.status === "in_transit").length,
    delivered: deliveries.filter((d) => d.status === "delivered").length,
    returned: deliveries.filter((d) => d.status === "returned").length,
    codTotal: deliveries.filter((d) => d.status === "delivered").reduce((a, d) => a + d.cod, 0),
  };

  return (
    <Tabs defaultValue="parcels" className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="In transit" value={num(counts.inTransit)} />
        <Kpi label="Delivered" value={num(counts.delivered)} tone="good" />
        <Kpi label="Returned" value={num(counts.returned)} tone={counts.returned ? "bad" : undefined} />
        <Kpi label="Delivered COD" value={lkr(counts.codTotal)} />
      </div>
      <TabList label="Delivery views"><Tab value="parcels">Parcels</Tab><Tab value="cod">Smart COD Reconciliation</Tab></TabList>
      <TabPanel value="parcels" className="outline-none">
        <Panel>
          <DataTable
            rows={rows}
            rowKey={(d) => d.id}
            pageSize={10}
            searchText={(d) => `${d.tracking} ${d.courier} ${oById.get(d.orderId)?.number ?? ""}`}
            toolbar={
              <Select aria-label="Filter by courier" value={courier} onChange={(e) => setCourier(e.target.value)} className="w-40">
                {couriers.map((c) => <option key={c}>{c}</option>)}
              </Select>
            }
            columns={[
              { key: "t", header: "Tracking", primary: true, sort: (d) => d.tracking, cell: (d) => <span className="font-mono text-xs font-medium">{d.tracking}</span> },
              { key: "o", header: "Order", cell: (d) => oById.get(d.orderId)?.number ?? d.orderId },
              { key: "c", header: "Courier", sort: (d) => d.courier, cell: (d) => d.courier },
              { key: "d", header: "Date", sort: (d) => d.date, cell: (d) => fmtDate(d.date) },
              { key: "cod", header: "COD", align: "right", sort: (d) => d.cod, cell: (d) => (d.cod ? lkr(d.cod) : "Prepaid") },
              {
                key: "s", header: "Status", sort: (d) => d.status,
                cell: (d) => (
                  <Select aria-label={`Delivery status for ${d.tracking}`} value={d.status} onChange={(e) => { setDeliveryStatus(d.id, e.target.value as DeliveryStatus); toast(`Parcel ${d.tracking} marked ${e.target.value}`, "info"); }} className="w-32 !min-h-9 text-xs">
                    {D_STATUSES.map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}
                  </Select>
                ),
              },
            ]}
          />
        </Panel>
      </TabPanel>
      <TabPanel value="cod" className="outline-none"><CodPanel snapshot={snap} /></TabPanel>
    </Tabs>
  );
}

// Keep helper exported so nothing is unused
export const _orderRevenue = orderRevenue;
