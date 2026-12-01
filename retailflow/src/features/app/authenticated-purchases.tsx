"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ClipboardList, CreditCard, FileText, PackageCheck, Plus } from "lucide-react";
import { Badge, Field, Input, Panel, Select } from "@/components/ui/kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { useAuth } from "@/features/auth/auth-context";
import { formatDisplayLabel, friendlyErrorMessage } from "@/lib/labels";
import { fmtDateTime } from "@/lib/utils";
import { catalogApi, type ProductRecord, type SupplierRecord } from "./catalog-api";
import { Kpi } from "./common";
import { operationsApi } from "./operations-api";

type PoRecord = Awaited<ReturnType<typeof operationsApi.listPurchaseOrders>>[number];
type SupInvRecord = Awaited<ReturnType<typeof operationsApi.listSupplierInvoices>>[number];
type SupBalRecord = Awaited<ReturnType<typeof operationsApi.listSupplierBalances>>[number];

function poTone(status: string): "good" | "warn" | "bad" | "neutral" {
  if (status === "RECEIVED" || status === "PAID") return "good";
  if (status === "APPROVED" || status === "PARTIALLY_RECEIVED" || status === "PARTIALLY_PAID") return "warn";
  if (status === "CANCELLED" || status === "UNPAID") return "bad";
  return "neutral";
}

export function AuthenticatedPurchasesView() {
  const { session, hasPermission } = useAuth();
  const canSeeProfit = hasPermission("reports.profit");
  const canManageInv = hasPermission("inventory.manage");
  const canFinanceRead = hasPermission("finance.read");
  const canFinanceManage = hasPermission("finance.manage");
  const currency = session?.activeTenant.currency ?? "LKR";
  const tenantId = session?.activeTenant.id;

  const [tab, setTab] = useState<"pos" | "invoices" | "balances">("pos");
  const [pos, setPos] = useState<PoRecord[]>([]);
  const [invoices, setInvoices] = useState<SupInvRecord[]>([]);
  const [balances, setBalances] = useState<SupBalRecord[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Create PO modal
  const [showCreatePo, setShowCreatePo] = useState(false);
  const [poSupplierId, setPoSupplierId] = useState("");
  const [poVariantId, setPoVariantId] = useState("");
  const [poQty, setPoQty] = useState("20");
  const [poUnitCost, setPoUnitCost] = useState("2500");
  const [poNotes, setPoNotes] = useState("");
  const [poApproveNow, setPoApproveNow] = useState(true);

  // Receive Goods (GRN) modal
  const [receivePo, setReceivePo] = useState<PoRecord | null>(null);
  const [receiveQtys, setReceiveQtys] = useState<Record<string, number>>({});
  const [receiveNotes, setReceiveNotes] = useState("");

  // Create Supplier Invoice modal
  const [showCreateInv, setShowCreateInv] = useState(false);
  const [invSupplierId, setInvSupplierId] = useState("");
  const [invPoId, setInvPoId] = useState("");
  const [invNumber, setInvNumber] = useState("");
  const [invAmount, setInvAmount] = useState("");
  const [invDueDate, setInvDueDate] = useState("");

  // Record Supplier Payment modal
  const [payInvoice, setPayInvoice] = useState<SupInvRecord | null>(null);
  const [payMethod, setPayMethod] = useState<"BANK_TRANSFER" | "CASH" | "CARD_TERMINAL">("BANK_TRANSFER");
  const [payAmount, setPayAmount] = useState("");
  const [payRef, setPayRef] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [poRes, invRes, balRes, supRes, prodRes] = await Promise.all([
        canSeeProfit ? operationsApi.listPurchaseOrders() : Promise.resolve([]),
        canFinanceRead ? operationsApi.listSupplierInvoices() : Promise.resolve([]),
        canFinanceRead ? operationsApi.listSupplierBalances() : Promise.resolve([]),
        catalogApi.listSuppliers(),
        catalogApi.listProducts(),
      ]);
      setPos(poRes);
      setInvoices(invRes);
      setBalances(balRes);
      setSuppliers(supRes);
      setProducts(prodRes);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not load purchasing data."), "error");
    } finally {
      setLoading(false);
    }
  }, [canSeeProfit, canFinanceRead]);

  useEffect(() => {
    if (tenantId) void loadAll();
  }, [tenantId, loadAll]);

  const allVariants = products.flatMap((p) =>
    p.variants.map((v) => ({
      id: v.id,
      label: `${p.name} — ${v.name} (${v.sku})`,
      costPrice: v.costPrice ?? 0,
    })),
  );

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!poSupplierId || !poVariantId) return;
    setBusy(true);
    try {
      const res = await operationsApi.createPurchaseOrder({
        supplierId: poSupplierId,
        notes: poNotes.trim() || undefined,
        approveImmediately: poApproveNow,
        items: [{ variantId: poVariantId, orderedQuantity: Number(poQty) || 1, unitCost: Number(poUnitCost) || 0 }],
      });
      toast(`Purchase order ${res.poNumber} created`, "success");
      setShowCreatePo(false);
      setPoNotes("");
      await loadAll();
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not create purchase order."), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleApprovePo = async (id: string) => {
    setBusy(true);
    try {
      await operationsApi.approvePurchaseOrder(id);
      toast("Purchase order approved", "success");
      await loadAll();
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not approve purchase order."), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleReceiveGoods = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receivePo) return;
    const items = receivePo.items
      .map((i) => ({ purchaseOrderItemId: i.id, quantity: receiveQtys[i.id] ?? 0 }))
      .filter((i) => i.quantity > 0);
    if (items.length === 0) {
      toast("Enter at least one quantity to receive.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await operationsApi.receiveGoods(receivePo.id, {
        idempotencyKey: `grn-${receivePo.id}-${Date.now()}`,
        notes: receiveNotes.trim() || undefined,
        items,
      });
      toast(`Received via ${res.grnNumber} (${formatDisplayLabel(res.purchaseOrderStatus)})`, "success");
      setReceivePo(null);
      setReceiveNotes("");
      await loadAll();
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not record goods receipt."), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await operationsApi.createSupplierInvoice({
        supplierId: invSupplierId,
        purchaseOrderId: invPoId || undefined,
        invoiceNumber: invNumber.trim(),
        dueDate: invDueDate ? new Date(invDueDate).toISOString() : undefined,
        totalAmount: Number(invAmount) || 0,
      });
      toast("Supplier invoice recorded", "success");
      setShowCreateInv(false);
      setInvNumber("");
      setInvAmount("");
      await loadAll();
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not record supplier invoice."), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payInvoice) return;
    setBusy(true);
    try {
      await operationsApi.recordSupplierPayment({
        supplierId: payInvoice.supplier.id,
        supplierInvoiceId: payInvoice.id,
        method: payMethod,
        amount: Number(payAmount) || 0,
        idempotencyKey: `sup-pay-${payInvoice.id}-${Date.now()}`,
        reference: payRef.trim() || undefined,
      });
      toast("Supplier payment recorded", "success");
      setPayInvoice(null);
      setPayRef("");
      await loadAll();
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not record supplier payment."), "error");
    } finally {
      setBusy(false);
    }
  };

  if (!canSeeProfit && !canFinanceRead) {
    return (
      <Panel title="Purchasing & supplier ledger">
        <p className="p-8 text-center text-sm text-muted">
          Purchasing and supplier cost records require manager or owner access.
        </p>
      </Panel>
    );
  }

  const openPosCount = pos.filter((p) => ["DRAFT", "APPROVED", "PARTIALLY_RECEIVED"].includes(p.status)).length;
  const totalOutstanding = balances.reduce((s, b) => s + b.outstandingBalance, 0);
  const overdueCount = balances.reduce((s, b) => s + b.overdueInvoices, 0);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Open purchase orders" value={openPosCount} sub="Draft, approved & partial" />
        <Kpi label="Total purchase orders" value={pos.length} sub="Recorded procurement history" />
        <Kpi
          label="Supplier payables"
          value={`${currency} ${totalOutstanding.toLocaleString()}`}
          sub="Outstanding invoice balance"
          tone={totalOutstanding > 0 ? "bad" : "good"}
        />
        <Kpi
          label="Overdue invoices"
          value={overdueCount}
          sub="Past payment due date"
          tone={overdueCount > 0 ? "bad" : "good"}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" className="flex flex-wrap gap-2">
          {(
            [
              ["pos", `Purchase orders (${pos.length})`],
              ["invoices", `Supplier invoices (${invoices.length})`],
              ["balances", `Supplier balances (${balances.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded-full px-4 py-2 text-xs font-medium ${
                tab === id ? "bg-forest text-ivory" : "border border-line bg-white text-charcoal"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex gap-2">
          {canManageInv && (
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setPoSupplierId(suppliers[0]?.id ?? "");
                setPoVariantId(allVariants[0]?.id ?? "");
                setPoUnitCost(String(allVariants[0]?.costPrice ?? 1500));
                setShowCreatePo(true);
              }}
            >
              <Plus className="size-4" aria-hidden /> New purchase order
            </Button>
          )}
          {canFinanceManage && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setInvSupplierId(suppliers[0]?.id ?? "");
                setInvPoId(pos[0]?.id ?? "");
                setShowCreateInv(true);
              }}
            >
              <FileText className="size-3.5" aria-hidden /> Record supplier invoice
            </Button>
          )}
        </div>
      </div>

      {tab === "pos" && (
        <Panel title="Purchase orders & goods receiving (GRN)">
          {loading ? (
            <div className="p-8 text-center text-sm text-muted">Loading purchase orders…</div>
          ) : pos.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
              <ClipboardList className="size-8 text-forest/60" aria-hidden />
              <p className="font-display text-lg">No purchase orders yet</p>
              <p className="max-w-md text-sm text-muted">
                Create purchase orders to restock inventory from suppliers with partial receiving and supplier-specific cost tracking.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-line">
              {pos.map((po) => (
                <div key={po.id} className="space-y-2.5 px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-forest">{po.poNumber}</span>
                        <Badge tone={poTone(po.status)}>{formatDisplayLabel(po.status)}</Badge>
                        <span className="text-xs font-medium text-charcoal">{po.supplier.name}</span>
                        <span className="text-xs text-muted">→ {po.location.name}</span>
                      </div>
                      <p className="mt-1 text-xs text-muted">
                        {po.items
                          .map((i) => `${i.productName} (${i.variantName}): ${i.receivedQuantity}/${i.orderedQuantity} received`)
                          .join(" · ")}
                      </p>
                      {po.grns.length > 0 && (
                        <p className="mt-0.5 text-[11px] text-emerald">
                          GRNs: {po.grns.map((g) => g.grnNumber).join(", ")}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="num text-sm font-semibold text-forest">
                        {po.currency} {po.grandTotal.toLocaleString()}
                      </span>
                      {canSeeProfit && po.status === "DRAFT" && (
                        <Button variant="outline" size="sm" disabled={busy} onClick={() => void handleApprovePo(po.id)}>
                          <CheckCircle2 className="size-3.5" aria-hidden /> Approve
                        </Button>
                      )}
                      {canManageInv && (po.status === "APPROVED" || po.status === "PARTIALLY_RECEIVED") && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => {
                            const init: Record<string, number> = {};
                            for (const i of po.items) init[i.id] = i.remainingQuantity;
                            setReceiveQtys(init);
                            setReceivePo(po);
                          }}
                        >
                          <PackageCheck className="size-3.5" aria-hidden /> Receive goods
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      )}

      {tab === "invoices" && (
        <Panel title="Supplier invoices & payments">
          {invoices.length === 0 ? (
            <div className="p-10 text-center text-sm text-muted">No supplier invoices recorded yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line bg-ivory/70 text-xs uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-4 py-3">Invoice</th>
                    <th className="px-4 py-3">Supplier</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3 text-right">Balance due</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {invoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-ivory/50">
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs font-semibold text-forest">{inv.invoiceNumber}</p>
                        <p className="text-[11px] text-muted">
                          {inv.purchaseOrder ? `PO ${inv.purchaseOrder.poNumber} · ` : ""}
                          {fmtDateTime(inv.issueDate)}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs font-medium">{inv.supplier.name}</td>
                      <td className="px-4 py-3">
                        <div className="flex gap-1">
                          <Badge tone={poTone(inv.status)}>{formatDisplayLabel(inv.status)}</Badge>
                          {inv.isOverdue && <Badge tone="bad">Overdue</Badge>}
                        </div>
                      </td>
                      <td className="num px-4 py-3 text-right text-xs">
                        {currency} {inv.totalAmount.toLocaleString()}
                      </td>
                      <td className="num px-4 py-3 text-right font-semibold text-forest">
                        {currency} {inv.outstandingBalance.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {canFinanceManage && inv.outstandingBalance > 0 && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setPayInvoice(inv);
                              setPayAmount(String(inv.outstandingBalance));
                            }}
                          >
                            <CreditCard className="size-3.5" aria-hidden /> Record payment
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}

      {tab === "balances" && (
        <Panel title="Outstanding balances by supplier">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-ivory/70 text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3 text-right">POs</th>
                  <th className="px-4 py-3 text-right">Invoiced</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Outstanding</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {balances.map((b) => (
                  <tr key={b.supplierId} className="hover:bg-ivory/50">
                    <td className="px-4 py-3">
                      <p className="font-medium text-charcoal">{b.name}</p>
                      <p className="font-mono text-[11px] text-muted">{b.code}</p>
                    </td>
                    <td className="num px-4 py-3 text-right text-xs">{b.poCount}</td>
                    <td className="num px-4 py-3 text-right text-xs">{currency} {b.totalInvoiced.toLocaleString()}</td>
                    <td className="num px-4 py-3 text-right text-xs text-emerald">{currency} {b.totalPaid.toLocaleString()}</td>
                    <td className="num px-4 py-3 text-right font-semibold text-forest">
                      {currency} {b.outstandingBalance.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {/* New PO Dialog */}
      <Dialog open={showCreatePo} onOpenChange={setShowCreatePo}>
        <DialogContent title="New purchase order">
          <form onSubmit={handleCreatePo} className="space-y-4">
            <Field label="Supplier *">
              {(p) => (
                <Select {...p} required value={poSupplierId} onChange={(e) => setPoSupplierId(e.target.value)}>
                  <option value="">Select supplier</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Product variant *">
              {(p) => (
                <Select
                  {...p}
                  required
                  value={poVariantId}
                  onChange={(e) => {
                    setPoVariantId(e.target.value);
                    const found = allVariants.find((v) => v.id === e.target.value);
                    if (found) setPoUnitCost(String(found.costPrice));
                  }}
                >
                  <option value="">Select product variant</option>
                  {allVariants.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Order quantity *">
                {(p) => <Input {...p} required type="number" min="1" value={poQty} onChange={(e) => setPoQty(e.target.value)} />}
              </Field>
              <Field label={`Unit cost (${currency}) *`}>
                {(p) => <Input {...p} required type="number" min="0" step="0.01" value={poUnitCost} onChange={(e) => setPoUnitCost(e.target.value)} />}
              </Field>
            </div>
            <Field label="Notes">
              {(p) => <Input {...p} value={poNotes} onChange={(e) => setPoNotes(e.target.value)} placeholder="Delivery terms or fabric batch notes" />}
            </Field>
            <label className="flex items-center gap-2 text-xs font-medium text-forest">
              <input type="checkbox" checked={poApproveNow} onChange={(e) => setPoApproveNow(e.target.checked)} />
              Approve immediately for goods receiving
            </label>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowCreatePo(false)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : "Create PO"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Partial Goods Receiving Dialog */}
      <Dialog open={Boolean(receivePo)} onOpenChange={(o) => !o && setReceivePo(null)}>
        <DialogContent title={`Receive goods · ${receivePo?.poNumber ?? ""}`}>
          {receivePo && (
            <form onSubmit={handleReceiveGoods} className="space-y-4">
              <div className="space-y-2 rounded-xl border border-line p-3 text-xs">
                {receivePo.items
                  .filter((i) => i.remainingQuantity > 0)
                  .map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-2">
                      <div>
                        <p className="font-medium text-charcoal">{item.productName}</p>
                        <p className="text-muted">{item.variantName} · {item.remainingQuantity} remaining</p>
                      </div>
                      <Input
                        type="number"
                        min={0}
                        max={item.remainingQuantity}
                        value={String(receiveQtys[item.id] ?? 0)}
                        onChange={(e) =>
                          setReceiveQtys((prev) => ({
                            ...prev,
                            [item.id]: Math.min(item.remainingQuantity, Math.max(0, Number(e.target.value) || 0)),
                          }))
                        }
                        className="h-9 w-20 text-xs"
                      />
                    </div>
                  ))}
              </div>
              <Field label="Receiving notes">
                {(p) => <Input {...p} value={receiveNotes} onChange={(e) => setReceiveNotes(e.target.value)} placeholder="Checked carton seal & count" />}
              </Field>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setReceivePo(null)}>Cancel</Button>
                <Button type="submit" variant="primary" disabled={busy}>{busy ? "Posting GRN…" : "Confirm stock receipt"}</Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Create Supplier Invoice Dialog */}
      <Dialog open={showCreateInv} onOpenChange={setShowCreateInv}>
        <DialogContent title="Record supplier invoice">
          <form onSubmit={handleCreateInvoice} className="space-y-4">
            <Field label="Supplier *">
              {(p) => (
                <Select {...p} required value={invSupplierId} onChange={(e) => setInvSupplierId(e.target.value)}>
                  <option value="">Select supplier</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Linked PO (optional)">
              {(p) => (
                <Select {...p} value={invPoId} onChange={(e) => setInvPoId(e.target.value)}>
                  <option value="">None</option>
                  {pos.map((po) => (
                    <option key={po.id} value={po.id}>{po.poNumber} ({po.supplier.name})</option>
                  ))}
                </Select>
              )}
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Supplier invoice # *">
                {(p) => <Input {...p} required value={invNumber} onChange={(e) => setInvNumber(e.target.value)} placeholder="SUP-INV-2026-041" />}
              </Field>
              <Field label={`Invoice total (${currency}) *`}>
                {(p) => <Input {...p} required type="number" min="0.01" step="0.01" value={invAmount} onChange={(e) => setInvAmount(e.target.value)} />}
              </Field>
            </div>
            <Field label="Due date">
              {(p) => <Input {...p} type="date" value={invDueDate} onChange={(e) => setInvDueDate(e.target.value)} />}
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowCreateInv(false)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : "Save invoice"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Record Supplier Payment Dialog */}
      <Dialog open={Boolean(payInvoice)} onOpenChange={(o) => !o && setPayInvoice(null)}>
        <DialogContent title={`Pay supplier · ${payInvoice?.invoiceNumber ?? ""}`}>
          {payInvoice && (
            <form onSubmit={handleRecordPayment} className="space-y-4">
              <Field label="Payment method">
                {(p) => (
                  <Select {...p} value={payMethod} onChange={(e) => setPayMethod(e.target.value as typeof payMethod)}>
                    <option value="BANK_TRANSFER">Bank transfer</option>
                    <option value="CASH">Cash</option>
                    <option value="CARD_TERMINAL">Card payment</option>
                  </Select>
                )}
              </Field>
              <Field label={`Amount (${currency}) *`}>
                {(p) => (
                  <Input
                    {...p}
                    required
                    type="number"
                    min="0.01"
                    max={payInvoice.outstandingBalance}
                    step="0.01"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                  />
                )}
              </Field>
              <Field label="Bank / payment reference">
                {(p) => <Input {...p} value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="CEFTS transfer ref" />}
              </Field>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setPayInvoice(null)}>Cancel</Button>
                <Button type="submit" variant="primary" disabled={busy}>{busy ? "Recording…" : "Confirm payment"}</Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
