"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ArrowDownUp, Download, MapPin, PackageCheck, Plus, Warehouse } from "lucide-react";
import { Badge, Field, Input, Panel, Select } from "@/components/ui/kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { useAuth } from "@/features/auth/auth-context";
import { formatDisplayLabel, friendlyErrorMessage } from "@/lib/labels";
import { Kpi } from "./common";
import {
  catalogApi,
  triggerCsvDownload,
  type InventoryBalanceRecord,
  type LocationRecord,
  type LowStockAlertRecord,
  type ReorderRecommendationsResponse,
  type StockMovementRecord,
  type SupplierRecord,
} from "./catalog-api";

type InvTab = "balances" | "ledger" | "alerts" | "locations";

export function AuthenticatedInventoryView() {
  const { session, hasPermission } = useAuth();
  const canManage = hasPermission("inventory.manage");
  const canSeeCost = hasPermission("reports.profit");

  const [tab, setTab] = useState<InvTab>("balances");
  const [locations, setLocations] = useState<LocationRecord[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [balances, setBalances] = useState<InventoryBalanceRecord[]>([]);
  const [movements, setMovements] = useState<StockMovementRecord[]>([]);
  const [alerts, setAlerts] = useState<LowStockAlertRecord[]>([]);
  const [reorders, setReorders] = useState<ReorderRecommendationsResponse | null>(null);
  const [locationFilter, setLocationFilter] = useState("");
  const [lowOnly, setLowOnly] = useState(false);
  const [loading, setLoading] = useState(true);

  const [openAdjust, setOpenAdjust] = useState(false);
  const [openReceipt, setOpenReceipt] = useState(false);
  const [openLocation, setOpenLocation] = useState(false);
  const [saving, setSaving] = useState(false);

  const [adjVariantId, setAdjVariantId] = useState("");
  const [adjLocationId, setAdjLocationId] = useState("");
  const [adjType, setAdjType] = useState<"ADJUSTMENT_IN" | "ADJUSTMENT_OUT" | "DAMAGE" | "RETURN_IN">("ADJUSTMENT_IN");
  const [adjQty, setAdjQty] = useState("1");
  const [adjReason, setAdjReason] = useState("");

  const [rcptLocationId, setRcptLocationId] = useState("");
  const [rcptSupplierId, setRcptSupplierId] = useState("");
  const [rcptVariantId, setRcptVariantId] = useState("");
  const [rcptQty, setRcptQty] = useState("10");
  const [rcptUnitCost, setRcptUnitCost] = useState("");
  const [rcptRef, setRcptRef] = useState("");
  const [rcptNotes, setRcptNotes] = useState("");

  const [locCode, setLocCode] = useState("");
  const [locName, setLocName] = useState("");
  const [locType, setLocType] = useState<"STORE" | "WAREHOUSE" | "ONLINE">("WAREHOUSE");
  const [locAddress, setLocAddress] = useState("");

  const tenantId = session?.activeTenant.id;
  const loadAll = useCallback(async (locId: string, low: boolean) => {
    setLoading(true);
    try {
      const [locs, sups, bals, movs, alrts, recs] = await Promise.all([
        catalogApi.listLocations(),
        catalogApi.listSuppliers(),
        catalogApi.listBalances({ locationId: locId || undefined, lowStockOnly: low }),
        catalogApi.listMovements({ locationId: locId || undefined }),
        catalogApi.listAlerts(),
        catalogApi.getReorderRecommendations(),
      ]);
      setLocations(locs);
      setSuppliers(sups);
      setBalances(bals);
      setMovements(movs);
      setAlerts(alrts);
      setReorders(recs);
      const defaultLoc = locs.find((l) => l.isDefault) ?? locs[0];
      if (defaultLoc) {
        setAdjLocationId((prev) => prev || defaultLoc.id);
        setRcptLocationId((prev) => prev || defaultLoc.id);
      }
      if (bals[0]) {
        setAdjVariantId((prev) => prev || bals[0].variantId);
        setRcptVariantId((prev) => prev || bals[0].variantId);
      }
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not load inventory."), "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tenantId) void loadAll("", false);
  }, [tenantId, loadAll]);

  const handleAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjVariantId || !adjLocationId || !adjReason.trim()) return;
    setSaving(true);
    try {
      const res = await catalogApi.recordAdjustment({
        variantId: adjVariantId,
        locationId: adjLocationId,
        movementType: adjType,
        quantity: Number(adjQty) || 1,
        reason: adjReason.trim(),
        idempotencyKey: `ui-adj-${Date.now()}`,
      });
      toast(`Stock adjusted — new balance: ${res.balanceAfter}`, "success");
      setAdjReason("");
      setAdjQty("1");
      setOpenAdjust(false);
      await loadAll(locationFilter, lowOnly);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Stock adjustment could not be recorded."), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rcptLocationId || !rcptVariantId) return;
    setSaving(true);
    try {
      const res = await catalogApi.recordReceipt({
        locationId: rcptLocationId,
        ...(rcptSupplierId ? { supplierId: rcptSupplierId } : {}),
        ...(rcptRef.trim() ? { referenceNumber: rcptRef.trim() } : {}),
        ...(rcptNotes.trim() ? { notes: rcptNotes.trim() } : {}),
        lines: [
          {
            variantId: rcptVariantId,
            quantity: Number(rcptQty) || 1,
            ...(canSeeCost && rcptUnitCost.trim() ? { unitCost: Number(rcptUnitCost) } : {}),
          },
        ],
      });
      toast(`Stock receipt ${res.referenceNumber} recorded`, "success");
      setRcptRef("");
      setRcptNotes("");
      setRcptUnitCost("");
      setOpenReceipt(false);
      await loadAll(locationFilter, lowOnly);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Stock receipt could not be recorded."), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleCreateLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!locCode.trim() || !locName.trim()) return;
    setSaving(true);
    try {
      await catalogApi.createLocation({
        code: locCode.trim(),
        name: locName.trim(),
        type: locType,
        ...(locAddress.trim() ? { address: locAddress.trim() } : {}),
      });
      toast(`Location "${locName.trim()}" added`, "success");
      setLocCode("");
      setLocName("");
      setLocAddress("");
      setOpenLocation(false);
      await loadAll(locationFilter, lowOnly);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not add location."), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = async () => {
    try {
      const csv = await catalogApi.exportInventoryCsv(locationFilter || undefined);
      triggerCsvDownload(csv, `velnora-inventory-${session?.activeTenant.slug ?? "stock"}.csv`);
      toast("Inventory exported", "success");
    } catch (err) {
      toast(friendlyErrorMessage(err, "Export failed."), "error");
    }
  };

  if (!session) return null;

  const currency = session.activeTenant.currency;
  const totalUnits = balances.reduce((s, b) => s + b.onHand, 0);
  const totalStockValue = balances.reduce((s, b) => s + (b.stockValueCost ?? 0), 0);
  const uniqueVariants = Array.from(new Map(balances.map((b) => [b.variantId, b])).values());

  return (
    <div className="space-y-5">
      <div className={`grid grid-cols-2 gap-3 ${canSeeCost ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
        <Kpi label="Units on hand" value={totalUnits.toLocaleString()} sub={`${locations.length} active location(s)`} />
        {canSeeCost && (
          <Kpi
            label={`Stock value (${currency})`}
            value={`${currency} ${Math.round(totalStockValue).toLocaleString()}`}
            sub="At current buying cost"
          />
        )}
        <Kpi
          label="Low-stock alerts"
          value={alerts.length}
          sub={alerts.some((a) => a.severity === "OUT_OF_STOCK") ? "Includes out-of-stock items" : "Below reorder point"}
          tone={alerts.length > 0 ? "bad" : "good"}
        />
        <Kpi
          label={canSeeCost ? "Est. reorder budget" : "Suggested restock"}
          value={
            canSeeCost
              ? `${currency} ${Math.round(reorders?.totalEstimatedCost ?? 0).toLocaleString()}`
              : `${reorders?.totalSuggestedUnits ?? 0} units`
          }
          sub={`${reorders?.totalSuggestedUnits ?? 0} units across ${reorders?.count ?? 0} item(s)`}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Inventory sections" className="flex flex-wrap gap-2">
          {(
            [
              ["balances", `Stock Balances (${balances.length})`],
              ["ledger", `Stock Ledger (${movements.length})`],
              ["alerts", `Alerts & Reorder (${alerts.length})`],
              ["locations", `Locations (${locations.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded-full px-4 py-2 text-xs font-medium transition-colors ${
                tab === id
                  ? "bg-forest text-ivory"
                  : "border border-line bg-white text-charcoal hover:border-forest/40"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void handleExportCsv()}>
            <Download className="size-3.5" aria-hidden /> Export CSV
          </Button>
          {canManage && uniqueVariants.length > 0 && (
            <>
              <Button variant="outline" size="sm" onClick={() => setOpenAdjust(true)}>
                <ArrowDownUp className="size-3.5" aria-hidden /> Adjust stock
              </Button>
              <Button variant="primary" size="sm" onClick={() => setOpenReceipt(true)}>
                <PackageCheck className="size-4" aria-hidden /> Receive stock
              </Button>
            </>
          )}
        </div>
      </div>

      {tab === "balances" && (
        <Panel
          title="Inventory balances by location"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={locationFilter}
                onChange={(e) => {
                  setLocationFilter(e.target.value);
                  void loadAll(e.target.value, lowOnly);
                }}
                className="w-44 text-xs"
                aria-label="Filter by location"
              >
                <option value="">All locations</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.code})
                  </option>
                ))}
              </Select>
              <label className="flex items-center gap-1.5 text-xs text-muted">
                <input
                  type="checkbox"
                  checked={lowOnly}
                  onChange={(e) => {
                    setLowOnly(e.target.checked);
                    void loadAll(locationFilter, e.target.checked);
                  }}
                />
                Low stock only
              </label>
            </div>
          }
        >
          {loading ? (
            <div className="p-8 text-center text-sm text-muted">Loading stock balances...</div>
          ) : balances.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
              <Warehouse className="size-8 text-forest/60" aria-hidden />
              <p className="font-display text-lg">No stock balances yet</p>
              <p className="max-w-md text-sm text-muted">
                Add products in your catalog to track stock levels and movement history across locations.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line bg-ivory/70 text-xs uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-4 py-3">SKU &amp; Product</th>
                    <th className="px-4 py-3">Location</th>
                    <th className="px-4 py-3 text-right">Physical</th>
                    <th className="px-4 py-3 text-right">Reserved</th>
                    <th className="px-4 py-3 text-right">Available</th>
                    <th className="px-4 py-3 text-right">Reorder pt</th>
                    <th className="px-4 py-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {balances.map((b) => (
                    <tr key={b.id} className="hover:bg-ivory/50">
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs font-semibold text-forest">{b.sku}</p>
                        <p className="text-xs text-charcoal">
                          {b.productName} · <span className="text-muted">{b.variantName}</span>
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <span className="font-medium text-charcoal">{b.location.name}</span>{" "}
                        <span className="font-mono text-muted">({b.location.code})</span>
                      </td>
                      <td className="num px-4 py-3 text-right font-semibold">{b.onHand}</td>
                      <td className="num px-4 py-3 text-right text-amber-800">{b.reserved}</td>
                      <td className="num px-4 py-3 text-right font-medium text-forest">{b.available}</td>
                      <td className="num px-4 py-3 text-right text-muted">{b.reorderPoint}</td>
                      <td className="px-4 py-3 text-right">
                        <Badge tone={b.isOutOfStock ? "bad" : b.isLowStock ? "warn" : "good"}>
                          {b.isOutOfStock ? "Out of stock" : b.isLowStock ? "Low stock" : "Healthy"}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}

      {tab === "ledger" && (
        <Panel title="Stock movement history">
          {movements.length === 0 ? (
            <div className="p-10 text-center text-sm text-muted">No stock movements recorded yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line bg-ivory/70 text-xs uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-4 py-3">Date &amp; time</th>
                    <th className="px-4 py-3">Item &amp; location</th>
                    <th className="px-4 py-3">Activity</th>
                    <th className="px-4 py-3 text-right">Change</th>
                    <th className="px-4 py-3 text-right">Balance after</th>
                    <th className="px-4 py-3">Notes &amp; staff</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {movements.map((m) => (
                    <tr key={m.id} className="hover:bg-ivory/50">
                      <td className="px-4 py-3 text-xs text-muted">
                        {new Date(m.createdAt).toLocaleString()}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs font-semibold text-forest">{m.sku}</p>
                        <p className="text-xs text-muted">
                          {m.productName} · {m.location.code}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={m.quantityDelta > 0 ? "good" : "warn"}>{formatDisplayLabel(m.movementType)}</Badge>
                      </td>
                      <td
                        className={`num px-4 py-3 text-right font-semibold ${
                          m.quantityDelta > 0 ? "text-emerald" : "text-danger"
                        }`}
                      >
                        {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                      </td>
                      <td className="num px-4 py-3 text-right font-medium">{m.balanceAfter}</td>
                      <td className="px-4 py-3 text-xs">
                        <p className="text-charcoal">{m.reason ?? "—"}</p>
                        <p className="text-muted">{m.actor?.fullName ?? "System"}</p>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}

      {tab === "alerts" && (
        <Panel title="Low-stock alerts & reorder suggestions">
          {!reorders || reorders.items.length === 0 ? (
            <div className="p-10 text-center text-sm text-muted">
              All tracked items are above their reorder points.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line bg-ivory/70 text-xs uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-4 py-3">SKU &amp; Product</th>
                    <th className="px-4 py-3">Supplier / Lead</th>
                    <th className="px-4 py-3 text-right">On hand / Min</th>
                    <th className="px-4 py-3 text-right">Suggested order</th>
                    {canSeeCost && <th className="px-4 py-3 text-right">Est. cost</th>}
                    {canManage && <th className="px-4 py-3 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {reorders.items.map((item) => (
                    <tr key={item.variantId} className="hover:bg-ivory/50">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <AlertTriangle
                            className={`size-4 ${item.severity === "OUT_OF_STOCK" ? "text-danger" : "text-warn"}`}
                            aria-hidden
                          />
                          <div>
                            <p className="font-mono text-xs font-semibold text-forest">{item.sku}</p>
                            <p className="text-xs text-muted">
                              {item.productName} ({item.variantName})
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <p className="text-charcoal">{item.supplier?.name ?? "Unassigned"}</p>
                        {item.leadTimeDays !== null && <p className="text-muted">{item.leadTimeDays}d lead time</p>}
                      </td>
                      <td className="num px-4 py-3 text-right">
                        <Badge tone={item.severity === "OUT_OF_STOCK" ? "bad" : "warn"}>
                          {item.currentOnHand} / {item.reorderPoint}
                        </Badge>
                      </td>
                      <td className="num px-4 py-3 text-right font-semibold text-forest">
                        +{item.suggestedOrderQty}
                      </td>
                      {canSeeCost && (
                        <td className="num px-4 py-3 text-right font-medium">
                          {item.estimatedCost !== undefined ? `${currency} ${item.estimatedCost.toLocaleString()}` : "—"}
                        </td>
                      )}
                      {canManage && (
                        <td className="px-4 py-3 text-right">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setRcptVariantId(item.variantId);
                              setRcptQty(String(item.suggestedOrderQty));
                              setRcptSupplierId(item.supplier?.id ?? "");
                              setRcptUnitCost(item.unitCost !== undefined ? String(item.unitCost) : "");
                              setOpenReceipt(true);
                            }}
                          >
                            Receive
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}

      {tab === "locations" && (
        <Panel
          title="Inventory locations"
          action={
            canManage ? (
              <Button variant="primary" size="sm" onClick={() => setOpenLocation(true)}>
                <Plus className="size-4" aria-hidden /> Add location
              </Button>
            ) : undefined
          }
        >
          <div className="divide-y divide-line">
            {locations.map((loc) => (
              <div key={loc.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-sm">
                <div className="flex items-start gap-3">
                  <MapPin className="mt-0.5 size-4 text-emerald" aria-hidden />
                  <div>
                    <p className="font-medium text-charcoal">
                      {loc.name} <span className="font-mono text-xs text-muted">({loc.code})</span>
                    </p>
                    <p className="text-xs text-muted">{loc.address ?? "No address specified"}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone="neutral">{formatDisplayLabel(loc.type)}</Badge>
                  {loc.isDefault && <Badge tone="good">Default</Badge>}
                </div>
              </div>
            ))}
          </div>
        </Panel>
      )}

      <Dialog open={openAdjust} onOpenChange={setOpenAdjust}>
        <DialogContent title="Record stock adjustment">
          <form onSubmit={handleAdjustment} className="space-y-4">
            <Field label="SKU / Variant *">
              {(p) => (
                <Select {...p} value={adjVariantId} onChange={(e) => setAdjVariantId(e.target.value)} required>
                  {uniqueVariants.map((b) => (
                    <option key={b.variantId} value={b.variantId}>
                      {b.sku} — {b.productName} ({b.variantName})
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Location *">
                {(p) => (
                  <Select {...p} value={adjLocationId} onChange={(e) => setAdjLocationId(e.target.value)} required>
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name} ({l.code})
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Movement type *">
                {(p) => (
                  <Select
                    {...p}
                    value={adjType}
                    onChange={(e) =>
                      setAdjType(e.target.value as "ADJUSTMENT_IN" | "ADJUSTMENT_OUT" | "DAMAGE" | "RETURN_IN")
                    }
                  >
                    <option value="ADJUSTMENT_IN">Adjustment In (+)</option>
                    <option value="ADJUSTMENT_OUT">Adjustment Out (-)</option>
                    <option value="DAMAGE">Damage / Shrinkage (-)</option>
                    <option value="RETURN_IN">Customer Return In (+)</option>
                  </Select>
                )}
              </Field>
            </div>
            <Field label="Quantity *">
              {(p) => <Input {...p} type="number" min={1} value={adjQty} onChange={(e) => setAdjQty(e.target.value)} required />}
            </Field>
            <Field label="Reason *">
              {(p) => (
                <Input
                  {...p}
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  placeholder="e.g. Monthly stock count update"
                  minLength={3}
                  required
                />
              )}
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setOpenAdjust(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={saving}>
                {saving ? "Recording..." : "Record adjustment"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={openReceipt} onOpenChange={setOpenReceipt}>
        <DialogContent title="Receive supplier stock">
          <form onSubmit={handleReceipt} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Destination location *">
                {(p) => (
                  <Select {...p} value={rcptLocationId} onChange={(e) => setRcptLocationId(e.target.value)} required>
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name} ({l.code})
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Supplier">
                {(p) => (
                  <Select {...p} value={rcptSupplierId} onChange={(e) => setRcptSupplierId(e.target.value)}>
                    <option value="">No supplier</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.code})
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
            <Field label="SKU / Variant *">
              {(p) => (
                <Select {...p} value={rcptVariantId} onChange={(e) => setRcptVariantId(e.target.value)} required>
                  {uniqueVariants.map((b) => (
                    <option key={b.variantId} value={b.variantId}>
                      {b.sku} — {b.productName} ({b.variantName})
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <div className={`grid gap-3 ${canSeeCost ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
              <Field label="Quantity received *">
                {(p) => <Input {...p} type="number" min={1} value={rcptQty} onChange={(e) => setRcptQty(e.target.value)} required />}
              </Field>
              {canSeeCost && (
                <Field label={`Unit buying price (${currency})`}>
                  {(p) => <Input {...p} type="number" min={0} step="0.01" value={rcptUnitCost} onChange={(e) => setRcptUnitCost(e.target.value)} placeholder="Optional" />}
                </Field>
              )}
              <Field label="Reference number">
                {(p) => <Input {...p} value={rcptRef} onChange={(e) => setRcptRef(e.target.value)} placeholder="e.g. GRN-001" />}
              </Field>
            </div>
            <Field label="Notes">
              {(p) => <Input {...p} value={rcptNotes} onChange={(e) => setRcptNotes(e.target.value)} placeholder="Delivery note or batch ref" />}
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setOpenReceipt(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={saving}>
                {saving ? "Receiving..." : "Confirm stock receipt"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={openLocation} onOpenChange={setOpenLocation}>
        <DialogContent title="Add inventory location">
          <form onSubmit={handleCreateLocation} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Location code *">
                {(p) => <Input {...p} value={locCode} onChange={(e) => setLocCode(e.target.value)} placeholder="e.g. WH-02" required />}
              </Field>
              <Field label="Type *">
                {(p) => (
                  <Select {...p} value={locType} onChange={(e) => setLocType(e.target.value as "STORE" | "WAREHOUSE" | "ONLINE")}>
                    <option value="STORE">Store</option>
                    <option value="WAREHOUSE">Warehouse</option>
                    <option value="ONLINE">Online fulfillment</option>
                  </Select>
                )}
              </Field>
            </div>
            <Field label="Location name *">
              {(p) => <Input {...p} value={locName} onChange={(e) => setLocName(e.target.value)} placeholder="e.g. Colombo Warehouse" required />}
            </Field>
            <Field label="Address">
              {(p) => <Input {...p} value={locAddress} onChange={(e) => setLocAddress(e.target.value)} placeholder="Optional street address" />}
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setOpenLocation(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={saving}>
                {saving ? "Adding..." : "Add location"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
