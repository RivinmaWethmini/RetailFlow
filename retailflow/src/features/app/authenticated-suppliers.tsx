"use client";

import { useCallback, useEffect, useState } from "react";
import { Building2, Plus, Search, Trash2 } from "lucide-react";
import { Badge, Field, Input, Panel } from "@/components/ui/kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api-client";
import { useAuth } from "@/features/auth/auth-context";
import { Kpi } from "./common";
import { catalogApi, type SupplierRecord } from "./catalog-api";

export function AuthenticatedSuppliersView() {
  const { session, hasPermission } = useAuth();
  const canManage = hasPermission("catalog.manage");

  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [openCreate, setOpenCreate] = useState(false);
  const [saving, setSaving] = useState(false);

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [contactName, setContactName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [paymentTermsDays, setPaymentTermsDays] = useState("30");
  const [leadTimeDays, setLeadTimeDays] = useState("7");

  const tenantId = session?.activeTenant.id;
  const load = useCallback(async (q: string) => {
    setLoading(true);
    try {
      const data = await catalogApi.listSuppliers(q.trim() || undefined);
      setSuppliers(data);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Failed to load suppliers", "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tenantId) void load("");
  }, [tenantId, load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      await catalogApi.createSupplier({
        ...(code.trim() ? { code: code.trim() } : {}),
        name: name.trim(),
        ...(contactName.trim() ? { contactName: contactName.trim() } : {}),
        ...(email.trim() ? { email: email.trim() } : {}),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
        paymentTermsDays: Number(paymentTermsDays) || 30,
        leadTimeDays: Number(leadTimeDays) || 7,
      });
      toast(`Supplier "${name.trim()}" added`, "success");
      setCode("");
      setName("");
      setContactName("");
      setEmail("");
      setPhone("");
      setOpenCreate(false);
      await load(search);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not create supplier", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (sup: SupplierRecord) => {
    try {
      await catalogApi.deleteSupplier(sup.id);
      toast(`Supplier "${sup.name}" removed`, "success");
      await load(search);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not remove supplier", "error");
    }
  };

  if (!session) return null;

  const avgLeadTime =
    suppliers.length > 0
      ? Math.round(suppliers.reduce((s, x) => s + x.leadTimeDays, 0) / suppliers.length)
      : 0;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Active suppliers" value={suppliers.length} sub="Live PostgreSQL directory" />
        <Kpi
          label="Linked products"
          value={suppliers.reduce((s, x) => s + x.productCount, 0)}
          sub="Assigned to active vendors"
        />
        <Kpi label="Avg lead time" value={`${avgLeadTime} days`} sub="Used in reorder planning" />
        <Kpi
          label="Access level"
          value={canManage ? "Manage" : "View only"}
          sub={`Role: ${session.role.name}`}
          tone={canManage ? "good" : undefined}
        />
      </div>

      <Panel
        title="Supplier directory"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void load(search);
              }}
              className="relative"
            >
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, code, contact..."
                className="w-56 pl-9 text-xs"
                aria-label="Search suppliers"
              />
            </form>
            {canManage && (
              <Button variant="primary" size="sm" onClick={() => setOpenCreate(true)}>
                <Plus className="size-4" aria-hidden /> Add supplier
              </Button>
            )}
          </div>
        }
      >
        {loading ? (
          <div className="p-8 text-center text-sm text-muted">Loading suppliers from PostgreSQL...</div>
        ) : suppliers.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-sage text-forest">
              <Building2 className="size-5" aria-hidden />
            </span>
            <h3 className="font-display text-xl">No suppliers yet</h3>
            <p className="max-w-md text-sm text-muted">
              Add your real vendors, mills, or wholesalers to track lead times, stock receipts, and reorder costs for{" "}
              <strong className="text-charcoal">{session.activeTenant.name}</strong>.
            </p>
            {canManage && (
              <Button variant="primary" size="sm" onClick={() => setOpenCreate(true)}>
                <Plus className="size-4" aria-hidden /> Add your first supplier
              </Button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-ivory/70 text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Terms</th>
                  <th className="px-4 py-3">Lead time</th>
                  <th className="px-4 py-3 text-right">Products</th>
                  {canManage && <th className="px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {suppliers.map((sup) => (
                  <tr key={sup.id} className="hover:bg-ivory/50">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-forest">{sup.code}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-charcoal">{sup.name}</p>
                      {sup.email && <p className="text-xs text-muted">{sup.email}</p>}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">
                      <p className="text-charcoal">{sup.contactName ?? "—"}</p>
                      {sup.phone && <p>{sup.phone}</p>}
                    </td>
                    <td className="px-4 py-3 text-xs">Net {sup.paymentTermsDays}d</td>
                    <td className="px-4 py-3">
                      <Badge tone="neutral">{sup.leadTimeDays} days</Badge>
                    </td>
                    <td className="num px-4 py-3 text-right font-medium">{sup.productCount}</td>
                    {canManage && (
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => void handleDelete(sup)}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-danger hover:bg-[#f0d6d1]/50"
                          aria-label={`Remove ${sup.name}`}
                        >
                          <Trash2 className="size-3.5" aria-hidden /> Remove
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

      <Dialog open={openCreate} onOpenChange={setOpenCreate}>
        <DialogContent title="Add supplier">
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Supplier name *">
                {(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Kandy Weave Mills" required />}
              </Field>
              <Field label="Supplier code (optional)">
                {(p) => <Input {...p} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Auto-generated if blank" />}
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Contact person">
                {(p) => <Input {...p} value={contactName} onChange={(e) => setContactName(e.target.value)} placeholder="e.g. Saman Rathnayake" />}
              </Field>
              <Field label="Phone">
                {(p) => <Input {...p} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+94 77 123 4567" />}
              </Field>
            </div>
            <Field label="Email">
              {(p) => <Input {...p} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="orders@supplier.example" />}
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Payment terms (days)">
                {(p) => <Input {...p} type="number" min={0} max={365} value={paymentTermsDays} onChange={(e) => setPaymentTermsDays(e.target.value)} />}
              </Field>
              <Field label="Lead time (days)">
                {(p) => <Input {...p} type="number" min={0} max={365} value={leadTimeDays} onChange={(e) => setLeadTimeDays(e.target.value)} />}
              </Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setOpenCreate(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={saving}>
                {saving ? "Saving..." : "Save supplier"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
