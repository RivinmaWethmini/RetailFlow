"use client";

import { useCallback, useEffect, useState } from "react";
import { Paperclip, Plus, Receipt, Trash2, Upload } from "lucide-react";
import { Badge, Field, Input, Panel, Select } from "@/components/ui/kit";
import { TenantProductImage } from "@/components/ui/tenant-image";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { useAuth } from "@/features/auth/auth-context";
import { formatDisplayLabel, friendlyErrorMessage } from "@/lib/labels";
import { fmtDateTime } from "@/lib/utils";
import { Kpi } from "./common";
import { operationsApi } from "./operations-api";

const EXPENSE_CATEGORIES = [
  "Rent & Store Lease",
  "Packaging & Labels",
  "Courier & Shipping",
  "Utilities & Internet",
  "Marketing & Photography",
  "Staff & Operations",
  "Equipment & Maintenance",
  "General Expense",
];

type ExpensesResponse = Awaited<ReturnType<typeof operationsApi.listExpenses>>;
type FinanceSummary = Awaited<ReturnType<typeof operationsApi.getFinanceSummary>>;

export function AuthenticatedExpensesView() {
  const { session, hasPermission } = useAuth();
  const canRead = hasPermission("finance.read");
  const canManage = hasPermission("finance.manage");
  const currency = session?.activeTenant.currency ?? "LKR";
  const tenantId = session?.activeTenant.id;

  const [data, setData] = useState<ExpensesResponse | null>(null);
  const [summary, setSummary] = useState<FinanceSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [showAdd, setShowAdd] = useState(false);
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[1]!);
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [vendorName, setVendorName] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"BANK_TRANSFER" | "CASH" | "CARD_TERMINAL">("BANK_TRANSFER");
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [previewReceiptUrl, setPreviewReceiptUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async (cat = "") => {
    setLoading(true);
    try {
      const [expRes, sumRes] = await Promise.all([
        operationsApi.listExpenses({ category: cat || undefined }),
        operationsApi.getFinanceSummary(),
      ]);
      setData(expRes);
      setSummary(sumRes);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not load expenses."), "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tenantId && canRead) void loadAll();
  }, [tenantId, canRead, loadAll]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const created = await operationsApi.createExpense({
        category,
        description: description.trim(),
        amount: Number(amount) || 0,
        paymentMethod,
        vendorName: vendorName.trim() || undefined,
      });
      if (receiptFile) {
        await operationsApi.uploadExpenseReceipt(created.id, receiptFile);
      }
      toast("Expense recorded", "success");
      setShowAdd(false);
      setDescription("");
      setAmount("");
      setVendorName("");
      setReceiptFile(null);
      await loadAll(categoryFilter);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not save expense."), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleAttachReceipt = async (expenseId: string, file: File) => {
    try {
      await operationsApi.uploadExpenseReceipt(expenseId, file);
      toast("Receipt uploaded securely", "success");
      await loadAll(categoryFilter);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not upload receipt image."), "error");
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await operationsApi.deleteExpense(id);
      toast("Expense deleted", "info");
      await loadAll(categoryFilter);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not delete expense."), "error");
    }
  };

  if (!canRead) {
    return (
      <Panel title="Expenses & financial overview">
        <p className="p-8 text-center text-sm text-muted">You don&apos;t have permission to view business expenses.</p>
      </Panel>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi
          label="Operating expenses"
          value={`${currency} ${(summary?.operatingExpenses ?? 0).toLocaleString()}`}
          sub={`${data?.items.length ?? 0} recorded expense(s)`}
        />
        <Kpi
          label="Est. net operating result"
          value={`${currency} ${(summary?.estimatedNetOperatingResult ?? 0).toLocaleString()}`}
          sub="Net sales minus COGS & expenses"
          tone={(summary?.estimatedNetOperatingResult ?? 0) >= 0 ? "good" : "bad"}
        />
        <Kpi
          label="Supplier payables"
          value={`${currency} ${(summary?.outstandingSupplierPayables ?? 0).toLocaleString()}`}
          sub="Open supplier invoices"
        />
        <Kpi
          label="Pending COD receivables"
          value={`${currency} ${(summary?.pendingCodReceivables ?? 0).toLocaleString()}`}
          sub="Awaiting courier payout"
        />
      </div>

      {summary && (
        <p className="rounded-xl border border-line bg-white px-4 py-2.5 text-xs text-muted">
          {summary.disclosure}
        </p>
      )}

      <Panel
        title="Recorded expenses"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                void loadAll(e.target.value);
              }}
              className="w-48 text-xs"
            >
              <option value="">All categories</option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </Select>
            {canManage && (
              <Button variant="primary" size="sm" onClick={() => setShowAdd(true)}>
                <Plus className="size-4" aria-hidden /> Record expense
              </Button>
            )}
          </div>
        }
      >
        {loading ? (
          <div className="p-8 text-center text-sm text-muted">Loading expenses…</div>
        ) : !data || data.items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
            <Receipt className="size-8 text-forest/60" aria-hidden />
            <p className="font-display text-lg">No expenses recorded yet</p>
            <p className="max-w-md text-sm text-muted">
              Track store rent, packaging supplies, utilities, and courier fees with private receipt attachments.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-ivory/70 text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-3">Date &amp; description</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Payment</th>
                  <th className="px-4 py-3">Receipt</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  {canManage && <th className="px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.items.map((exp) => (
                  <tr key={exp.id} className="hover:bg-ivory/50">
                    <td className="px-4 py-3">
                      <p className="font-medium text-charcoal">{exp.description}</p>
                      <p className="text-xs text-muted">
                        {fmtDateTime(exp.expenseDate)}
                        {exp.vendorName ? ` · ${exp.vendorName}` : ""}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone="neutral">{exp.category}</Badge>
                    </td>
                    <td className="px-4 py-3 text-xs">{formatDisplayLabel(exp.paymentMethod)}</td>
                    <td className="px-4 py-3 text-xs">
                      {exp.hasReceipt && exp.receiptUrl ? (
                        <Button variant="outline" size="sm" onClick={() => setPreviewReceiptUrl(exp.receiptUrl)}>
                          <Paperclip className="size-3.5" aria-hidden /> View receipt
                        </Button>
                      ) : canManage ? (
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-xs text-forest hover:bg-ivory">
                          <Upload className="size-3.5" aria-hidden /> Attach
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) void handleAttachReceipt(exp.id, file);
                            }}
                          />
                        </label>
                      ) : (
                        <span className="text-muted">None</span>
                      )}
                    </td>
                    <td className="num px-4 py-3 text-right font-semibold text-forest">
                      {exp.currency} {exp.amount.toLocaleString()}
                    </td>
                    {canManage && (
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          aria-label="Delete expense"
                          onClick={() => void handleDelete(exp.id)}
                          className="rounded-lg p-1.5 text-muted hover:bg-red-50 hover:text-danger"
                        >
                          <Trash2 className="size-4" aria-hidden />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Dialog open={showAdd} onOpenChange={setShowAdd}>
        <DialogContent title="Record business expense">
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Category *">
                {(p) => (
                  <Select {...p} value={category} onChange={(e) => setCategory(e.target.value)}>
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label={`Amount (${currency}) *`}>
                {(p) => <Input {...p} required type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />}
              </Field>
            </div>
            <Field label="Description *">
              {(p) => <Input {...p} required value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Kraft linen garment boxes (200 pcs)" />}
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Vendor / payee">
                {(p) => <Input {...p} value={vendorName} onChange={(e) => setVendorName(e.target.value)} placeholder="Optional vendor name" />}
              </Field>
              <Field label="Payment method">
                {(p) => (
                  <Select {...p} value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as typeof paymentMethod)}>
                    <option value="BANK_TRANSFER">Bank transfer</option>
                    <option value="CASH">Cash</option>
                    <option value="CARD_TERMINAL">Card payment</option>
                  </Select>
                )}
              </Field>
            </div>
            <Field label="Receipt photo (optional — JPG, PNG, WebP)">
              {() => (
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
                  className="block w-full text-xs text-muted"
                />
              )}
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowAdd(false)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={busy}>{busy ? "Saving…" : "Save expense"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(previewReceiptUrl)} onOpenChange={(o) => !o && setPreviewReceiptUrl(null)}>
        <DialogContent title="Expense receipt">
          {previewReceiptUrl && (
            <div className="overflow-hidden rounded-xl border border-line bg-ivory">
              <TenantProductImage src={previewReceiptUrl} alt="Expense receipt" className="max-h-[70vh] w-full object-contain" />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
