"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  MapPin,
  Pencil,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { Badge, Field, Input, Panel, Select } from "@/components/ui/kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { useAuth } from "@/features/auth/auth-context";
import { formatDisplayLabel, friendlyErrorMessage } from "@/lib/labels";
import { fmtDateTime } from "@/lib/utils";
import { Kpi } from "./common";
import {
  operationsApi,
  type CustomerDetailRecord,
  type CustomerListItem,
  type CustomerSegment,
} from "./operations-api";

function fmtMoney(currency: string, amount: number): string {
  return `${currency} ${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function segmentTone(segment: CustomerSegment): "good" | "gold" | "warn" | "neutral" {
  if (segment === "VIP") return "gold";
  if (segment === "RETURNING") return "good";
  if (segment === "AT_RISK") return "warn";
  return "neutral";
}

export function AuthenticatedCustomersView() {
  const { session, hasPermission } = useAuth();
  const canRead = hasPermission("customers.read");
  const canManage = hasPermission("customers.manage");
  const currency = session?.activeTenant.currency ?? "LKR";
  const tenantId = session?.activeTenant.id;

  const [customers, setCustomers] = useState<CustomerListItem[]>([]);
  const [segmentCounts, setSegmentCounts] = useState<Record<"ALL" | CustomerSegment, number>>({
    ALL: 0,
    VIP: 0,
    RETURNING: 0,
    NEW: 0,
    AT_RISK: 0,
  });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [segment, setSegment] = useState<"ALL" | CustomerSegment>("ALL");

  // Create / Edit dialog
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [addrLine1, setAddrLine1] = useState("");
  const [addrCity, setAddrCity] = useState("");
  const [addrDistrict, setAddrDistrict] = useState("");
  const [addrLabel, setAddrLabel] = useState("Home");
  const [duplicates, setDuplicates] = useState<Array<{ id: string; fullName: string; phone: string | null; email: string | null }>>([]);
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const [saving, setSaving] = useState(false);

  // Detail modal
  const [detail, setDetail] = useState<CustomerDetailRecord | null>(null);
  const [detailTab, setDetailTab] = useState<"orders" | "addresses" | "returns" | "loyalty">("orders");
  const [creditEntries, setCreditEntries] = useState<
    Array<{ id: string; entryType: string; amountDelta: number; balanceAfter: number; reason: string; createdAt: string }>
  >([]);
  const [loyaltyEntries, setLoyaltyEntries] = useState<
    Array<{ id: string; entryType: string; pointsDelta: number; balanceAfter: number; reason: string; createdAt: string }>
  >([]);
  const [creditType, setCreditType] = useState<"CREDIT_ISSUED" | "CREDIT_USED">("CREDIT_ISSUED");
  const [creditAmt, setCreditAmt] = useState("");
  const [creditReason, setCreditReason] = useState("");
  const [loyaltyType, setLoyaltyType] = useState<"EARNED" | "REDEEMED">("EARNED");
  const [loyaltyPts, setLoyaltyPts] = useState("");
  const [loyaltyReason, setLoyaltyReason] = useState("");
  const [showAddAddr, setShowAddAddr] = useState(false);
  const [newAddrLabel, setNewAddrLabel] = useState("Office");
  const [newAddrLine1, setNewAddrLine1] = useState("");
  const [newAddrLine2, setNewAddrLine2] = useState("");
  const [newAddrCity, setNewAddrCity] = useState("");
  const [newAddrDistrict, setNewAddrDistrict] = useState("");
  const [newAddrDefault, setNewAddrDefault] = useState(false);
  const [savingAddr, setSavingAddr] = useState(false);

  const loadCustomers = useCallback(async (p: number, q: string, seg: "ALL" | CustomerSegment) => {
    setLoading(true);
    try {
      const res = await operationsApi.listCustomers({
        page: p,
        pageSize: 20,
        search: q.trim() || undefined,
        segment: seg,
      });
      setCustomers(res.items);
      setTotal(res.total);
      setPage(res.page);
      setTotalPages(res.totalPages);
      setSegmentCounts(res.segmentCounts);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not load customers."), "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tenantId && canRead) void loadCustomers(1, "", "ALL");
  }, [tenantId, canRead, loadCustomers]);

  const checkDup = useCallback(
    async (p: string, e: string) => {
      if (!p.trim() && !e.trim()) {
        setDuplicates([]);
        return;
      }
      try {
        const res = await operationsApi.checkDuplicateCustomer({
          phone: p.trim() || undefined,
          email: e.trim() || undefined,
          excludeId: editingId ?? undefined,
        });
        setDuplicates(res.matches);
      } catch {
        setDuplicates([]);
      }
    },
    [editingId],
  );

  const openCreateModal = () => {
    setEditingId(null);
    setFullName("");
    setPhone("");
    setEmail("");
    setNotes("");
    setAddrLabel("Home");
    setAddrLine1("");
    setAddrCity("");
    setAddrDistrict("");
    setDuplicates([]);
    setAllowDuplicate(false);
    setShowForm(true);
  };

  const openEditModal = (c: CustomerDetailRecord) => {
    setEditingId(c.id);
    setFullName(c.fullName);
    setPhone(c.phone ?? "");
    setEmail(c.email ?? "");
    setNotes(c.notes ?? "");
    setDuplicates([]);
    setAllowDuplicate(false);
    setShowForm(true);
  };

  const openCustomerDetail = async (id: string) => {
    try {
      const [res, credRes, loyRes] = await Promise.all([
        operationsApi.getCustomer(id),
        operationsApi.listCustomerCredit(id),
        operationsApi.listCustomerLoyalty(id),
      ]);
      setDetail(res);
      setCreditEntries(credRes.entries);
      setLoyaltyEntries(loyRes.entries);
      setDetailTab("orders");
      setShowAddAddr(false);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not load customer profile."), "error");
    }
  };

  const handleRecordCredit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !creditAmt || !creditReason.trim()) return;
    setSavingAddr(true);
    try {
      await operationsApi.recordCustomerCredit(detail.id, {
        entryType: creditType,
        amount: Number(creditAmt),
        reason: creditReason.trim(),
      });
      toast("Store credit updated", "success");
      setCreditAmt("");
      setCreditReason("");
      await openCustomerDetail(detail.id);
      setDetailTab("loyalty");
      await loadCustomers(page, search, segment);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not record store credit."), "error");
    } finally {
      setSavingAddr(false);
    }
  };

  const handleRecordLoyalty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !loyaltyPts || !loyaltyReason.trim()) return;
    setSavingAddr(true);
    try {
      await operationsApi.recordCustomerLoyalty(detail.id, {
        entryType: loyaltyType,
        points: Number(loyaltyPts),
        reason: loyaltyReason.trim(),
      });
      toast("Loyalty points updated", "success");
      setLoyaltyPts("");
      setLoyaltyReason("");
      await openCustomerDetail(detail.id);
      setDetailTab("loyalty");
      await loadCustomers(page, search, segment);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not record loyalty points."), "error");
    } finally {
      setSavingAddr(false);
    }
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingId) {
        await operationsApi.updateCustomer(editingId, {
          fullName: fullName.trim(),
          phone: phone.trim() || undefined,
          email: email.trim() || undefined,
          notes: notes.trim() || undefined,
          allowDuplicate,
        });
        toast("Customer profile updated", "success");
        const refreshed = await operationsApi.getCustomer(editingId);
        setDetail(refreshed);
      } else {
        await operationsApi.createCustomer({
          fullName: fullName.trim(),
          phone: phone.trim() || undefined,
          email: email.trim() || undefined,
          notes: notes.trim() || undefined,
          allowDuplicate,
          address:
            addrLine1.trim() && addrCity.trim()
              ? {
                  label: addrLabel.trim() || "Home",
                  line1: addrLine1.trim(),
                  city: addrCity.trim(),
                  district: addrDistrict.trim() || undefined,
                }
              : undefined,
        });
        toast("Customer created", "success");
      }
      setShowForm(false);
      await loadCustomers(page, search, segment);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not save customer."), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setSavingAddr(true);
    try {
      await operationsApi.addCustomerAddress(detail.id, {
        label: newAddrLabel.trim() || "Delivery",
        line1: newAddrLine1.trim(),
        line2: newAddrLine2.trim() || undefined,
        city: newAddrCity.trim(),
        district: newAddrDistrict.trim() || undefined,
        isDefault: newAddrDefault,
      });
      toast("Delivery address saved", "success");
      setShowAddAddr(false);
      setNewAddrLine1("");
      setNewAddrLine2("");
      setNewAddrCity("");
      setNewAddrDistrict("");
      const refreshed = await operationsApi.getCustomer(detail.id);
      setDetail(refreshed);
      await loadCustomers(page, search, segment);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not add address."), "error");
    } finally {
      setSavingAddr(false);
    }
  };

  const handleSetDefaultAddr = async (addressId: string) => {
    if (!detail) return;
    try {
      await operationsApi.updateCustomerAddress(detail.id, addressId, { isDefault: true });
      toast("Default address updated", "success");
      const refreshed = await operationsApi.getCustomer(detail.id);
      setDetail(refreshed);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not update default address."), "error");
    }
  };

  const handleDeleteAddr = async (addressId: string) => {
    if (!detail) return;
    try {
      await operationsApi.deleteCustomerAddress(detail.id, addressId);
      toast("Address removed", "info");
      const refreshed = await operationsApi.getCustomer(detail.id);
      setDetail(refreshed);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not remove address."), "error");
    }
  };

  if (!canRead) {
    return (
      <Panel title="Customer directory">
        <p className="p-8 text-center text-sm text-muted">
          You don&apos;t have permission to view customer records.
        </p>
      </Panel>
    );
  }

  const totalSpendShown = customers.reduce((s, c) => s + c.totalSpent, 0);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Total customers" value={segmentCounts.ALL} sub="Active customer profiles" />
        <Kpi label="VIP customers" value={segmentCounts.VIP} sub="High spend or 5+ orders" tone="good" />
        <Kpi label="Returning" value={segmentCounts.RETURNING} sub="2 or more purchases" />
        <Kpi
          label="Customer spend (view)"
          value={fmtMoney(currency, totalSpendShown)}
          sub="Calculated from actual orders"
        />
      </div>

      <Panel
        title={`Customers (${total})`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void loadCustomers(1, search, segment)}
                placeholder="Search name, phone, email…"
                aria-label="Search customers"
                className="w-56 pl-9 text-xs"
              />
            </div>
            <Button variant="outline" size="sm" onClick={() => void loadCustomers(1, search, segment)}>
              Filter
            </Button>
            {canManage && (
              <Button variant="primary" size="sm" onClick={openCreateModal}>
                <UserPlus className="size-4" aria-hidden /> Add customer
              </Button>
            )}
          </div>
        }
      >
        <div className="flex flex-wrap gap-2 border-b border-line px-5 py-3">
          {(["ALL", "VIP", "RETURNING", "NEW", "AT_RISK"] as const).map((seg) => (
            <button
              key={seg}
              type="button"
              onClick={() => {
                setSegment(seg);
                void loadCustomers(1, search, seg);
              }}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                segment === seg
                  ? "bg-forest text-ivory"
                  : "border border-line bg-white text-charcoal hover:border-forest/40"
              }`}
            >
              {seg === "ALL" ? "All" : formatDisplayLabel(seg)} ({segmentCounts[seg]})
            </button>
          ))}
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-muted">Loading customers…</div>
        ) : customers.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <Users className="size-9 text-forest/60" aria-hidden />
            <p className="font-display text-lg">No customers found</p>
            <p className="max-w-md text-sm text-muted">
              Add customer profiles to track delivery addresses, purchase history, and repeat shoppers across channels.
            </p>
            {canManage && (
              <Button variant="primary" size="sm" onClick={openCreateModal}>
                <UserPlus className="size-4" aria-hidden /> Add first customer
              </Button>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line bg-ivory/70 text-xs uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Contact</th>
                    <th className="px-4 py-3">Primary city</th>
                    <th className="px-4 py-3">Segment</th>
                    <th className="px-4 py-3 text-right">Orders</th>
                    <th className="px-4 py-3 text-right">Total spent</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {customers.map((c) => (
                    <tr key={c.id} className="hover:bg-ivory/50">
                      <td className="px-4 py-3">
                        <p className="font-medium text-charcoal">{c.fullName}</p>
                        {c.notes && <p className="max-w-xs truncate text-xs text-muted">{c.notes}</p>}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <p className="text-charcoal">{c.phone ?? "No phone"}</p>
                        {c.email && <p className="text-muted">{c.email}</p>}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted">
                        {c.defaultAddress ? `${c.defaultAddress.city}${c.defaultAddress.district ? `, ${c.defaultAddress.district}` : ""}` : "—"}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={segmentTone(c.segment)}>{formatDisplayLabel(c.segment)}</Badge>
                      </td>
                      <td className="num px-4 py-3 text-right text-xs">
                        {c.orderCount}
                        {c.returnCount > 0 && <span className="ml-1 text-muted">({c.returnCount} ret)</span>}
                      </td>
                      <td className="num px-4 py-3 text-right font-semibold text-forest">
                        {fmtMoney(currency, c.totalSpent)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button variant="outline" size="sm" onClick={() => void openCustomerDetail(c.id)}>
                          View profile
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-line px-5 py-3 text-xs">
                <span className="text-muted">
                  Page {page} of {totalPages}
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => void loadCustomers(page - 1, search, segment)}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page >= totalPages}
                    onClick={() => void loadCustomers(page + 1, search, segment)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Panel>

      {/* Add / Edit Customer Dialog */}
      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent title={editingId ? "Edit customer profile" : "Add customer"}>
          <form onSubmit={handleSaveCustomer} className="space-y-4">
            <Field label="Full name *">
              {(p) => (
                <Input
                  {...p}
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Dilini Jayawardena"
                />
              )}
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Phone number">
                {(p) => (
                  <Input
                    {...p}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    onBlur={() => void checkDup(phone, email)}
                    placeholder="+94 77 234 5678"
                  />
                )}
              </Field>
              <Field label="Email address">
                {(p) => (
                  <Input
                    {...p}
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onBlur={() => void checkDup(phone, email)}
                    placeholder="customer@example.com"
                  />
                )}
              </Field>
            </div>

            {duplicates.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <div className="space-y-1">
                    <p className="font-semibold">Possible duplicate customer found</p>
                    {duplicates.map((d) => (
                      <p key={d.id}>
                        {d.fullName} · {d.phone ?? d.email}
                      </p>
                    ))}
                    <label className="mt-2 flex items-center gap-2 font-medium">
                      <input
                        type="checkbox"
                        checked={allowDuplicate}
                        onChange={(e) => setAllowDuplicate(e.target.checked)}
                      />
                      Save as a separate customer profile anyway
                    </label>
                  </div>
                </div>
              </div>
            )}

            <Field label="Customer notes">
              {(p) => (
                <Input
                  {...p}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Size preference, delivery instructions, VIP notes…"
                />
              )}
            </Field>

            {!editingId && (
              <div className="space-y-3 rounded-xl border border-line bg-ivory/50 p-3.5">
                <p className="text-xs font-semibold text-forest">Primary delivery address (optional)</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Address label">
                    {(p) => <Input {...p} value={addrLabel} onChange={(e) => setAddrLabel(e.target.value)} placeholder="Home" />}
                  </Field>
                  <Field label="City">
                    {(p) => <Input {...p} value={addrCity} onChange={(e) => setAddrCity(e.target.value)} placeholder="Colombo 05" />}
                  </Field>
                </div>
                <Field label="Street address">
                  {(p) => <Input {...p} value={addrLine1} onChange={(e) => setAddrLine1(e.target.value)} placeholder="42 Park Street" />}
                </Field>
                <Field label="District">
                  {(p) => <Input {...p} value={addrDistrict} onChange={(e) => setAddrDistrict(e.target.value)} placeholder="Colombo" />}
                </Field>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setShowForm(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={saving}>
                {saving ? "Saving…" : editingId ? "Save changes" : "Create customer"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Customer Detail Dialog */}
      <Dialog open={Boolean(detail)} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent title={detail ? detail.fullName : "Customer profile"}>
          {detail && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-line bg-ivory/50 p-4">
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-2">
                    <Badge tone={segmentTone(detail.segment)}>{formatDisplayLabel(detail.segment)}</Badge>
                    <span className="text-muted">Added {fmtDateTime(detail.createdAt)}</span>
                  </div>
                  <p className="text-sm font-medium text-charcoal">{detail.phone ?? "No phone recorded"}</p>
                  {detail.email && <p className="text-muted">{detail.email}</p>}
                  {detail.notes && <p className="pt-1 text-muted">{detail.notes}</p>}
                </div>
                {canManage && (
                  <Button variant="outline" size="sm" onClick={() => openEditModal(detail)}>
                    <Pencil className="size-3.5" aria-hidden /> Edit
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl border border-line bg-white p-3">
                  <p className="text-[11px] text-muted">Orders</p>
                  <p className="num text-lg font-semibold text-forest">{detail.orderCount}</p>
                </div>
                <div className="rounded-xl border border-line bg-white p-3">
                  <p className="text-[11px] text-muted">Net spend</p>
                  <p className="num text-sm font-semibold text-forest">{fmtMoney(currency, detail.totalSpent)}</p>
                </div>
                <div className="rounded-xl border border-line bg-white p-3">
                  <p className="text-[11px] text-muted">Store credit</p>
                  <p className="num text-sm font-semibold text-charcoal">{fmtMoney(currency, detail.creditBalance)}</p>
                </div>
                <div className="rounded-xl border border-line bg-white p-3">
                  <p className="text-[11px] text-muted">Loyalty points</p>
                  <p className="num text-lg font-semibold text-emerald">{detail.loyaltyPoints}</p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 border-b border-line pb-2">
                {(
                  [
                    ["orders", `Purchases (${detail.orders.length})`],
                    ["addresses", `Addresses (${detail.addresses.length})`],
                    ["returns", `Returns (${detail.returns.length})`],
                    ["loyalty", "Credit & Loyalty"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setDetailTab(id)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-medium ${
                      detailTab === id ? "bg-forest text-ivory" : "border border-line bg-white text-charcoal"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {detailTab === "orders" && (
                <div className="max-h-72 space-y-2 overflow-y-auto">
                  {detail.orders.length === 0 ? (
                    <div className="flex flex-col items-center gap-1 py-8 text-center text-xs text-muted">
                      <ShoppingBag className="size-6 opacity-50" aria-hidden />
                      No orders linked to this customer yet.
                    </div>
                  ) : (
                    detail.orders.map((o) => (
                      <div key={o.id} className="flex items-center justify-between rounded-xl border border-line bg-white p-3 text-xs">
                        <div>
                          <p className="font-mono font-semibold text-forest">{o.orderNumber}</p>
                          <p className="text-muted">
                            {formatDisplayLabel(o.channel)} · {o.itemCount} item(s) · {fmtDateTime(o.createdAt)}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="num font-semibold">{fmtMoney(o.currency, o.grandTotal)}</p>
                          <div className="mt-1 flex justify-end gap-1">
                            <Badge tone="neutral">{formatDisplayLabel(o.fulfillmentStatus)}</Badge>
                            <Badge tone={o.paymentStatus === "PAID" ? "good" : "warn"}>
                              {formatDisplayLabel(o.paymentStatus)}
                            </Badge>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {detailTab === "addresses" && (
                <div className="space-y-3">
                  {canManage && !showAddAddr && (
                    <Button variant="outline" size="sm" onClick={() => setShowAddAddr(true)}>
                      <Plus className="size-3.5" aria-hidden /> Add delivery address
                    </Button>
                  )}

                  {showAddAddr && (
                    <form onSubmit={handleAddAddress} className="space-y-3 rounded-xl border border-line bg-ivory/60 p-3.5">
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <Field label="Label">
                          {(p) => <Input {...p} value={newAddrLabel} onChange={(e) => setNewAddrLabel(e.target.value)} placeholder="Office" />}
                        </Field>
                        <Field label="City *">
                          {(p) => <Input {...p} required value={newAddrCity} onChange={(e) => setNewAddrCity(e.target.value)} placeholder="Kandy" />}
                        </Field>
                      </div>
                      <Field label="Street line 1 *">
                        {(p) => <Input {...p} required value={newAddrLine1} onChange={(e) => setNewAddrLine1(e.target.value)} placeholder="15 Peradeniya Road" />}
                      </Field>
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <Field label="Line 2 (optional)">
                          {(p) => <Input {...p} value={newAddrLine2} onChange={(e) => setNewAddrLine2(e.target.value)} placeholder="Apartment / Floor" />}
                        </Field>
                        <Field label="District">
                          {(p) => <Input {...p} value={newAddrDistrict} onChange={(e) => setNewAddrDistrict(e.target.value)} placeholder="Kandy" />}
                        </Field>
                      </div>
                      <label className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={newAddrDefault}
                          onChange={(e) => setNewAddrDefault(e.target.checked)}
                        />
                        Set as default delivery address
                      </label>
                      <div className="flex justify-end gap-2">
                        <Button type="button" variant="outline" size="sm" onClick={() => setShowAddAddr(false)}>
                          Cancel
                        </Button>
                        <Button type="submit" variant="primary" size="sm" disabled={savingAddr}>
                          {savingAddr ? "Saving…" : "Save address"}
                        </Button>
                      </div>
                    </form>
                  )}

                  <div className="max-h-64 space-y-2 overflow-y-auto">
                    {detail.addresses.length === 0 ? (
                      <p className="py-6 text-center text-xs text-muted">No delivery addresses saved yet.</p>
                    ) : (
                      detail.addresses.map((a) => (
                        <div key={a.id} className="flex items-start justify-between gap-2 rounded-xl border border-line bg-white p-3 text-xs">
                          <div className="flex gap-2">
                            <MapPin className="mt-0.5 size-4 shrink-0 text-emerald" aria-hidden />
                            <div>
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold text-charcoal">{a.label}</span>
                                {a.isDefault && <Badge tone="good">Default</Badge>}
                              </div>
                              <p className="text-muted">
                                {a.line1}
                                {a.line2 ? `, ${a.line2}` : ""}
                              </p>
                              <p className="text-muted">
                                {a.city}
                                {a.district ? `, ${a.district}` : ""} · {a.country}
                              </p>
                            </div>
                          </div>
                          {canManage && (
                            <div className="flex items-center gap-1.5">
                              {!a.isDefault && (
                                <Button variant="outline" size="sm" onClick={() => void handleSetDefaultAddr(a.id)}>
                                  Set default
                                </Button>
                              )}
                              <button
                                type="button"
                                aria-label="Remove address"
                                onClick={() => void handleDeleteAddr(a.id)}
                                className="rounded-lg p-1.5 text-muted hover:bg-red-50 hover:text-danger"
                              >
                                <Trash2 className="size-3.5" aria-hidden />
                              </button>
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {detailTab === "returns" && (
                <div className="max-h-64 space-y-2 overflow-y-auto">
                  {detail.returns.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted">No returns recorded for this customer.</p>
                  ) : (
                    detail.returns.map((r) => (
                      <div key={r.id} className="flex items-center justify-between rounded-xl border border-line bg-white p-3 text-xs">
                        <div>
                          <p className="font-mono font-semibold text-charcoal">{r.returnNumber}</p>
                          <p className="text-muted">
                            {r.orderNumber} · {r.reason}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="num font-semibold text-danger">-{fmtMoney(currency, r.refundTotal)}</p>
                          <p className="text-muted">{fmtDateTime(r.createdAt)}</p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {detailTab === "loyalty" && (
                <div className="space-y-4 text-xs">
                  {canManage && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <form onSubmit={handleRecordCredit} className="space-y-2 rounded-xl border border-line bg-ivory/40 p-3">
                        <p className="font-semibold text-forest">Store credit ledger</p>
                        <div className="grid grid-cols-2 gap-2">
                          <Select
                            value={creditType}
                            onChange={(e) => setCreditType(e.target.value as typeof creditType)}
                            className="text-xs"
                          >
                            <option value="CREDIT_ISSUED">Issue credit</option>
                            <option value="CREDIT_USED">Redeem credit</option>
                          </Select>
                          <Input
                            type="number"
                            min="0.01"
                            step="0.01"
                            required
                            placeholder={`Amount (${currency})`}
                            value={creditAmt}
                            onChange={(e) => setCreditAmt(e.target.value)}
                            className="text-xs"
                          />
                        </div>
                        <Input
                          required
                          placeholder="Reason (e.g. Exchange store credit)"
                          value={creditReason}
                          onChange={(e) => setCreditReason(e.target.value)}
                          className="text-xs"
                        />
                        <Button type="submit" variant="outline" size="sm" disabled={savingAddr}>
                          Save credit entry
                        </Button>
                      </form>

                      <form onSubmit={handleRecordLoyalty} className="space-y-2 rounded-xl border border-line bg-ivory/40 p-3">
                        <p className="font-semibold text-forest">Loyalty points ledger</p>
                        <div className="grid grid-cols-2 gap-2">
                          <Select
                            value={loyaltyType}
                            onChange={(e) => setLoyaltyType(e.target.value as typeof loyaltyType)}
                            className="text-xs"
                          >
                            <option value="EARNED">Award points</option>
                            <option value="REDEEMED">Redeem points</option>
                          </Select>
                          <Input
                            type="number"
                            min="1"
                            required
                            placeholder="Points"
                            value={loyaltyPts}
                            onChange={(e) => setLoyaltyPts(e.target.value)}
                            className="text-xs"
                          />
                        </div>
                        <Input
                          required
                          placeholder="Reason (e.g. Repeat shopper reward)"
                          value={loyaltyReason}
                          onChange={(e) => setLoyaltyReason(e.target.value)}
                          className="text-xs"
                        />
                        <Button type="submit" variant="outline" size="sm" disabled={savingAddr}>
                          Save loyalty entry
                        </Button>
                      </form>
                    </div>
                  )}

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <p className="font-semibold text-muted">Recent credit activity ({creditEntries.length})</p>
                      {creditEntries.length === 0 ? (
                        <p className="text-muted">No store credit entries yet.</p>
                      ) : (
                        creditEntries.slice(0, 6).map((c) => (
                          <div key={c.id} className="flex justify-between rounded-lg border border-line bg-white px-2.5 py-1.5">
                            <span className="truncate">{c.reason}</span>
                            <span className={`num font-semibold ${c.amountDelta >= 0 ? "text-emerald" : "text-danger"}`}>
                              {c.amountDelta >= 0 ? "+" : ""}{c.amountDelta.toLocaleString()}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <p className="font-semibold text-muted">Recent loyalty activity ({loyaltyEntries.length})</p>
                      {loyaltyEntries.length === 0 ? (
                        <p className="text-muted">No loyalty entries yet.</p>
                      ) : (
                        loyaltyEntries.slice(0, 6).map((l) => (
                          <div key={l.id} className="flex justify-between rounded-lg border border-line bg-white px-2.5 py-1.5">
                            <span className="truncate">{l.reason}</span>
                            <span className={`num font-semibold ${l.pointsDelta >= 0 ? "text-emerald" : "text-danger"}`}>
                              {l.pointsDelta >= 0 ? "+" : ""}{l.pointsDelta} pts
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
