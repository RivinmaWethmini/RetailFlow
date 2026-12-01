"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Box,
  CheckCircle2,
  Copy,
  ExternalLink,
  MessageCircle,
  Package,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  ScanBarcode,
  Truck,
} from "lucide-react";
import { Badge, Field, Input, Panel, Select } from "@/components/ui/kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { useAuth } from "@/features/auth/auth-context";
import { formatDisplayLabel, friendlyErrorMessage } from "@/lib/labels";
import { Kpi } from "./common";
import { DeliveryCodAnalyticsTab } from "./delivery-cod-analytics-tab";
import {
  operationsApi,
  type CourierRecord,
  type PackingQueueOrder,
  type ShipmentRecord,
  type ShippingLabelRecord,
} from "./operations-api";

function shipmentTone(status: string): "good" | "warn" | "bad" | "neutral" {
  if (status === "DELIVERED") return "good";
  if (["PACKED", "SHIPPED", "IN_TRANSIT", "OUT_FOR_DELIVERY"].includes(status)) return "warn";
  if (["FAILED_DELIVERY", "RETURNED", "CANCELLED"].includes(status)) return "bad";
  return "neutral";
}

export function AuthenticatedDeliveryView() {
  const { session, hasPermission } = useAuth();
  const canRead = hasPermission("orders.read");
  const canManage = hasPermission("orders.manage");
  const canFinanceRead = hasPermission("finance.read");
  const canFinanceManage = hasPermission("finance.manage");
  const currency = session?.activeTenant.currency ?? "LKR";
  const tenantId = session?.activeTenant.id;

  const [tab, setTab] = useState<"queue" | "shipments" | "cod" | "couriers">("queue");
  const [queue, setQueue] = useState<PackingQueueOrder[]>([]);
  const [shipments, setShipments] = useState<ShipmentRecord[]>([]);
  const [couriers, setCouriers] = useState<CourierRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");

  // Packing / Barcode Verification modal
  const [packingParcel, setPackingParcel] = useState<ShipmentRecord | null>(null);
  const [scanCode, setScanCode] = useState("");
  const [packWeight, setPackWeight] = useState("450");
  const [packNotes, setPackNotes] = useState("");
  const [busy, setBusy] = useState(false);

  // Dispatch modal
  const [dispatchParcel, setDispatchParcel] = useState<ShipmentRecord | null>(null);
  const [dispatchCourierId, setDispatchCourierId] = useState("");
  const [dispatchTracking, setDispatchTracking] = useState("");
  const [dispatchEtaStart, setDispatchEtaStart] = useState("");
  const [dispatchEtaEnd, setDispatchEtaEnd] = useState("");
  const [dispatchLocation, setDispatchLocation] = useState("Colombo Dispatch Hub");

  // Update Status Event modal
  const [eventParcel, setEventParcel] = useState<ShipmentRecord | null>(null);
  const [eventStatus, setEventStatus] = useState("IN_TRANSIT");
  const [eventTitle, setEventTitle] = useState("Arrived at regional sorting hub");
  const [eventLocation, setEventLocation] = useState("");
  const [eventDesc, setEventDesc] = useState("");

  // Shipping Label modal
  const [labelData, setLabelData] = useState<ShippingLabelRecord | null>(null);

  // Share Tracking Link modal
  const [shareLinkData, setShareLinkData] = useState<{
    orderId: string;
    orderNumber: string;
    customerPhone: string | null;
    url: string;
  } | null>(null);

  // Add Courier modal
  const [showAddCourier, setShowAddCourier] = useState(false);
  const [cCode, setCCode] = useState("");
  const [cName, setCName] = useState("");
  const [cPhone, setCPhone] = useState("");
  const [cRate, setCRate] = useState("450");
  const [cTemplate, setCTemplate] = useState("");

  const loadAll = useCallback(async (st = "", q = "") => {
    setLoading(true);
    try {
      const [qRes, sRes, cRes] = await Promise.all([
        operationsApi.listPackingQueue(),
        operationsApi.listShipments({ status: st || undefined, search: q.trim() || undefined }),
        operationsApi.listCouriers(),
      ]);
      setQueue(qRes);
      setShipments(sRes);
      setCouriers(cRes);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not load delivery operations."), "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tenantId && canRead) void loadAll();
  }, [tenantId, canRead, loadAll]);

  const handleStartPacking = async (order: PackingQueueOrder) => {
    setBusy(true);
    try {
      const created = await operationsApi.createShipment(order.orderId);
      toast(`Parcel ${created.parcelNumber} ready for verification`, "success");
      await loadAll(statusFilter, search);
      setTab("shipments");
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not create parcel."), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyScan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!packingParcel || !scanCode.trim()) return;
    setBusy(true);
    try {
      const res = await operationsApi.verifyScan(packingParcel.id, { code: scanCode.trim() });
      toast(`Verified ${res.sku} (${res.verifiedQuantity}/${res.requiredQuantity})`, "success");
      setScanCode("");
      const updatedList = await operationsApi.listShipments({ status: statusFilter || undefined, search: search.trim() || undefined });
      setShipments(updatedList);
      const fresh = updatedList.find((s) => s.id === packingParcel.id) ?? null;
      setPackingParcel(fresh);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Item barcode or SKU did not match."), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmPacked = async (verifyAllItems: boolean) => {
    if (!packingParcel) return;
    setBusy(true);
    try {
      await operationsApi.confirmPacked(packingParcel.id, {
        weightGrams: Number(packWeight) > 0 ? Number(packWeight) : undefined,
        packingNotes: packNotes.trim() || undefined,
        verifyAllItems,
      });
      toast(`Parcel ${packingParcel.parcelNumber} confirmed packed`, "success");
      setPackingParcel(null);
      await loadAll(statusFilter, search);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not confirm packing."), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dispatchParcel || !dispatchTracking.trim()) return;
    setBusy(true);
    try {
      const res = await operationsApi.dispatchShipment(dispatchParcel.id, {
        courierId: dispatchCourierId || undefined,
        trackingNumber: dispatchTracking.trim(),
        estimatedDeliveryStart: dispatchEtaStart ? new Date(dispatchEtaStart).toISOString() : undefined,
        estimatedDeliveryEnd: dispatchEtaEnd ? new Date(dispatchEtaEnd).toISOString() : undefined,
        locationLabel: dispatchLocation.trim() || undefined,
      });
      toast(`Parcel ${dispatchParcel.parcelNumber} dispatched & stock deducted`, "success");
      const orderId = dispatchParcel.orderId;
      const orderNumber = dispatchParcel.orderNumber;
      const customerPhone = dispatchParcel.customerPhone;
      setDispatchParcel(null);
      setDispatchTracking("");
      await loadAll(statusFilter, search);
      if (res.publicTrackingPath) {
        setShareLinkData({
          orderId,
          orderNumber,
          customerPhone,
          url: `${window.location.origin}${res.publicTrackingPath}`,
        });
      }
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not dispatch parcel."), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleAppendEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventParcel) return;
    setBusy(true);
    try {
      await operationsApi.appendShipmentEvent(eventParcel.id, {
        status: eventStatus,
        title: eventTitle.trim(),
        locationLabel: eventLocation.trim() || undefined,
        description: eventDesc.trim() || undefined,
      });
      toast(`Tracking updated to ${formatDisplayLabel(eventStatus)}`, "success");
      setEventParcel(null);
      await loadAll(statusFilter, search);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not record shipment update."), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleOpenLabel = async (shipmentId: string) => {
    try {
      const lbl = await operationsApi.getShippingLabel(shipmentId);
      setLabelData(lbl);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not load shipping label."), "error");
    }
  };

  const handleShareTracking = async (shipment: ShipmentRecord, rotate = false) => {
    try {
      const res = await operationsApi.issueTrackingToken(shipment.orderId, rotate);
      setShareLinkData({
        orderId: shipment.orderId,
        orderNumber: shipment.orderNumber,
        customerPhone: shipment.customerPhone,
        url: `${window.location.origin}${res.publicTrackingPath}`,
      });
      await loadAll(statusFilter, search);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not generate tracking link."), "error");
    }
  };

  const handleRevokeTracking = async (orderId: string) => {
    try {
      await operationsApi.revokeTrackingTokens(orderId);
      toast("Tracking link revoked", "info");
      setShareLinkData(null);
      await loadAll(statusFilter, search);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not revoke tracking link."), "error");
    }
  };

  const handleCreateCourier = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await operationsApi.createCourier({
        code: cCode.trim(),
        name: cName.trim(),
        phone: cPhone.trim() || undefined,
        defaultRate: Number(cRate) || 0,
        trackingUrlTemplate: cTemplate.trim() || undefined,
      });
      toast("Courier partner added", "success");
      setShowAddCourier(false);
      setCCode("");
      setCName("");
      setCPhone("");
      setCTemplate("");
      await loadAll(statusFilter, search);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not add courier."), "error");
    } finally {
      setBusy(false);
    }
  };

  if (!canRead) {
    return (
      <Panel title="Delivery & fulfillment">
        <p className="p-8 text-center text-sm text-muted">You don&apos;t have permission to view delivery records.</p>
      </Panel>
    );
  }

  const awaitingPackingCount = queue.filter((q) => q.hasUnallocatedItems).length;
  const inTransitCount = shipments.filter((s) => ["SHIPPED", "IN_TRANSIT", "OUT_FOR_DELIVERY"].includes(s.status)).length;
  const deliveredCount = shipments.filter((s) => s.status === "DELIVERED").length;
  const failedCount = shipments.filter((s) => s.status === "FAILED_DELIVERY").length;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Ready to pack" value={awaitingPackingCount} sub="Confirmed orders awaiting parcel" />
        <Kpi label="Active in transit" value={inTransitCount} sub="Shipped & out for delivery" />
        <Kpi label="Delivered parcels" value={deliveredCount} sub="Completed deliveries" tone="good" />
        <Kpi
          label="Delivery issues"
          value={failedCount}
          sub="Failed attempts needing follow-up"
          tone={failedCount > 0 ? "bad" : "good"}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Delivery sections" className="flex flex-wrap gap-2">
          {(
            [
              ["queue", `Packing queue (${queue.length})`],
              ["shipments", `Shipments & parcels (${shipments.length})`],
              ["cod", "COD & Analytics"],
              ["couriers", `Couriers (${couriers.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded-full px-4 py-2 text-xs font-medium transition-colors ${
                tab === id ? "bg-forest text-ivory" : "border border-line bg-white text-charcoal hover:border-forest/40"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadAll(statusFilter, search)}>
            <RefreshCw className="size-3.5" aria-hidden /> Refresh
          </Button>
          {tab === "couriers" && canManage && (
            <Button variant="primary" size="sm" onClick={() => setShowAddCourier(true)}>
              <Plus className="size-4" aria-hidden /> Add courier
            </Button>
          )}
        </div>
      </div>

      {/* Packing Queue Tab */}
      {tab === "queue" && (
        <Panel title="Confirmed orders ready for packing">
          {loading ? (
            <div className="p-8 text-center text-sm text-muted">Loading packing queue…</div>
          ) : queue.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
              <Box className="size-8 text-forest/60" aria-hidden />
              <p className="font-display text-lg">Packing queue is clear</p>
              <p className="max-w-md text-sm text-muted">
                Confirmed online orders appear here automatically so your team can verify items, print shipping labels, and hand off to couriers.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-line">
              {queue.map((ord) => (
                <div key={ord.orderId} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-forest">{ord.orderNumber}</span>
                      <Badge tone="neutral">{formatDisplayLabel(ord.channel)}</Badge>
                      <Badge tone={shipmentTone(ord.fulfillmentStatus)}>{formatDisplayLabel(ord.fulfillmentStatus)}</Badge>
                      {ord.codAmount > 0 && (
                        <Badge tone="warn">COD {currency} {ord.codAmount.toLocaleString()}</Badge>
                      )}
                    </div>
                    <p className="text-sm font-medium text-charcoal">
                      {ord.customerName ?? "Online customer"}
                      {ord.shippingAddressSnapshot ? ` · ${ord.shippingAddressSnapshot.city}` : ""}
                    </p>
                    <p className="text-xs text-muted">
                      {ord.items.map((i) => `${i.quantity}× ${i.productName} (${i.variantName})`).join(", ")}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {canManage && ord.hasUnallocatedItems ? (
                      <Button variant="primary" size="sm" disabled={busy} onClick={() => void handleStartPacking(ord)}>
                        <Package className="size-4" aria-hidden /> Create parcel
                      </Button>
                    ) : (
                      <Button variant="outline" size="sm" onClick={() => setTab("shipments")}>
                        View parcel(s) ({ord.shipments.length})
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      )}

      {/* Shipments & Parcels Tab */}
      {tab === "shipments" && (
        <Panel
          title="Parcels & live shipment tracking"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void loadAll(statusFilter, search)}
                placeholder="Parcel, tracking #, order…"
                className="w-48 text-xs"
              />
              <Select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  void loadAll(e.target.value, search);
                }}
                className="w-40 text-xs"
              >
                <option value="">All statuses</option>
                <option value="PACKING">Packing</option>
                <option value="PACKED">Packed</option>
                <option value="SHIPPED">Shipped</option>
                <option value="IN_TRANSIT">In transit</option>
                <option value="OUT_FOR_DELIVERY">Out for delivery</option>
                <option value="DELIVERED">Delivered</option>
                <option value="FAILED_DELIVERY">Delivery unsuccessful</option>
              </Select>
            </div>
          }
        >
          {loading ? (
            <div className="p-8 text-center text-sm text-muted">Loading shipments…</div>
          ) : shipments.length === 0 ? (
            <div className="p-10 text-center text-sm text-muted">No parcels created yet.</div>
          ) : (
            <div className="divide-y divide-line">
              {shipments.map((s) => (
                <div key={s.id} className="space-y-3 px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-forest">{s.parcelNumber}</span>
                        <span className="text-xs text-muted">Order {s.orderNumber}</span>
                        <Badge tone={shipmentTone(s.status)}>{formatDisplayLabel(s.status)}</Badge>
                        {s.courier && <Badge tone="neutral">{s.courier.name}</Badge>}
                        {s.trackingNumber && <span className="font-mono text-xs text-emerald">{s.trackingNumber}</span>}
                      </div>
                      <p className="text-xs text-charcoal">
                        {s.customerName ?? "Customer"}
                        {s.shippingAddressSnapshot ? ` · ${s.shippingAddressSnapshot.line1}, ${s.shippingAddressSnapshot.city}` : ""}
                      </p>
                      <p className="text-xs text-muted">
                        {s.items.map((i) => `${i.quantity}× ${i.productName} (${i.verifiedQuantity}/${i.quantity} checked)`).join(" · ")}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {canManage && s.status === "PACKING" && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => {
                            setPackingParcel(s);
                            setScanCode("");
                            setPackWeight(String(s.weightGrams ?? 450));
                            setPackNotes(s.packingNotes ?? "");
                          }}
                        >
                          <ScanBarcode className="size-3.5" aria-hidden /> Verify &amp; pack
                        </Button>
                      )}
                      {canManage && s.status === "PACKED" && (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => {
                            setDispatchParcel(s);
                            setDispatchCourierId(s.courier?.id ?? couriers[0]?.id ?? "");
                            setDispatchTracking(`TRK-${Date.now().toString().slice(-7)}`);
                          }}
                        >
                          <Truck className="size-3.5" aria-hidden /> Dispatch
                        </Button>
                      )}
                      {canManage && ["SHIPPED", "IN_TRANSIT", "OUT_FOR_DELIVERY", "FAILED_DELIVERY"].includes(s.status) && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setEventParcel(s);
                            const nextDefault =
                              s.status === "SHIPPED"
                                ? "IN_TRANSIT"
                                : s.status === "IN_TRANSIT"
                                  ? "OUT_FOR_DELIVERY"
                                  : "DELIVERED";
                            setEventStatus(nextDefault);
                            setEventTitle(
                              nextDefault === "IN_TRANSIT"
                                ? "Arrived at regional sorting hub"
                                : nextDefault === "OUT_FOR_DELIVERY"
                                  ? "Out for delivery with courier rider"
                                  : "Delivered to recipient",
                            );
                            setEventLocation(s.shippingAddressSnapshot?.city ?? "Colombo");
                            setEventDesc("");
                          }}
                        >
                          Update status
                        </Button>
                      )}
                      <Button variant="outline" size="sm" onClick={() => void handleOpenLabel(s.id)}>
                        <Printer className="size-3.5" aria-hidden /> Label
                      </Button>
                      {canManage && (
                        <Button variant="outline" size="sm" onClick={() => void handleShareTracking(s, false)}>
                          <QrCode className="size-3.5" aria-hidden /> Track link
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

      {/* COD & Courier Analytics Tab */}
      {tab === "cod" && (
        <DeliveryCodAnalyticsTab
          currency={currency}
          canFinanceRead={canFinanceRead}
          canFinanceManage={canFinanceManage}
        />
      )}

      {/* Couriers Directory Tab */}
      {tab === "couriers" && (
        <Panel title="Courier partners">
          {couriers.length === 0 ? (
            <div className="p-10 text-center text-sm text-muted">
              No courier partners added yet. Add your delivery partners (e.g. Domex, Pronto, Aramex) to assign parcels.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line bg-ivory/70 text-xs uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-4 py-3">Code &amp; name</th>
                    <th className="px-4 py-3">Contact</th>
                    <th className="px-4 py-3 text-right">Default rate</th>
                    <th className="px-4 py-3 text-right">Parcels</th>
                    <th className="px-4 py-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {couriers.map((c) => (
                    <tr key={c.id} className="hover:bg-ivory/50">
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs font-semibold text-forest">{c.code}</p>
                        <p className="text-sm font-medium text-charcoal">{c.name}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted">{c.phone ?? "—"}</td>
                      <td className="num px-4 py-3 text-right text-xs">
                        {currency} {c.defaultRate.toLocaleString()}
                      </td>
                      <td className="num px-4 py-3 text-right text-xs">{c.shipmentCount}</td>
                      <td className="px-4 py-3 text-right">
                        <Badge tone={c.isActive ? "good" : "neutral"}>{c.isActive ? "Active" : "Inactive"}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}

      {/* Packing Verification Modal */}
      <Dialog open={Boolean(packingParcel)} onOpenChange={(o) => !o && setPackingParcel(null)}>
        <DialogContent title={`Packing checklist · ${packingParcel?.parcelNumber ?? ""}`}>
          {packingParcel && (
            <div className="space-y-4">
              <form onSubmit={handleVerifyScan} className="flex gap-2">
                <Input
                  value={scanCode}
                  onChange={(e) => setScanCode(e.target.value)}
                  placeholder="Scan barcode or enter SKU to verify item…"
                  className="flex-1 text-xs"
                />
                <Button type="submit" variant="outline" size="sm" disabled={busy || !scanCode.trim()}>
                  Verify scan
                </Button>
              </form>

              <ul className="divide-y divide-line rounded-xl border border-line bg-white">
                {packingParcel.items.map((item) => (
                  <li key={item.id} className="flex items-center justify-between px-3.5 py-2.5 text-xs">
                    <div>
                      <p className="font-medium text-charcoal">{item.productName}</p>
                      <p className="text-muted">
                        {item.variantName} · <span className="font-mono">{item.sku}</span>
                      </p>
                    </div>
                    <Badge tone={item.isVerified ? "good" : "warn"}>
                      {item.verifiedQuantity} / {item.quantity} checked
                    </Badge>
                  </li>
                ))}
              </ul>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Parcel weight (grams)">
                  {(p) => <Input {...p} type="number" min="1" value={packWeight} onChange={(e) => setPackWeight(e.target.value)} />}
                </Field>
                <Field label="Packing notes">
                  {(p) => <Input {...p} value={packNotes} onChange={(e) => setPackNotes(e.target.value)} placeholder="Fragile / gift wrap" />}
                </Field>
              </div>

              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setPackingParcel(null)}>
                  Close
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={busy}
                  onClick={() => void handleConfirmPacked(true)}
                >
                  <CheckCircle2 className="size-4" aria-hidden /> Confirm packed
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Dispatch Modal */}
      <Dialog open={Boolean(dispatchParcel)} onOpenChange={(o) => !o && setDispatchParcel(null)}>
        <DialogContent title={`Dispatch parcel · ${dispatchParcel?.parcelNumber ?? ""}`}>
          <form onSubmit={handleDispatch} className="space-y-4">
            <Field label="Courier partner">
              {(p) => (
                <Select {...p} value={dispatchCourierId} onChange={(e) => setDispatchCourierId(e.target.value)}>
                  <option value="">In-house / Local courier</option>
                  {couriers
                    .filter((c) => c.isActive)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                </Select>
              )}
            </Field>
            <Field label="Tracking number *">
              {(p) => (
                <Input
                  {...p}
                  required
                  value={dispatchTracking}
                  onChange={(e) => setDispatchTracking(e.target.value)}
                  placeholder="e.g. DMX-2026-88412"
                />
              )}
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Est. delivery start">
                {(p) => <Input {...p} type="date" value={dispatchEtaStart} onChange={(e) => setDispatchEtaStart(e.target.value)} />}
              </Field>
              <Field label="Est. delivery end">
                {(p) => <Input {...p} type="date" value={dispatchEtaEnd} onChange={(e) => setDispatchEtaEnd(e.target.value)} />}
              </Field>
            </div>
            <Field label="Dispatch location">
              {(p) => <Input {...p} value={dispatchLocation} onChange={(e) => setDispatchLocation(e.target.value)} />}
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setDispatchParcel(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? "Dispatching…" : "Confirm dispatch"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Update Tracking Event Modal */}
      <Dialog open={Boolean(eventParcel)} onOpenChange={(o) => !o && setEventParcel(null)}>
        <DialogContent title={`Record logistics update · ${eventParcel?.parcelNumber ?? ""}`}>
          <form onSubmit={handleAppendEvent} className="space-y-4">
            <Field label="New stage *">
              {(p) => (
                <Select {...p} value={eventStatus} onChange={(e) => setEventStatus(e.target.value)}>
                  <option value="IN_TRANSIT">In transit</option>
                  <option value="OUT_FOR_DELIVERY">Out for delivery</option>
                  <option value="DELIVERED">Delivered</option>
                  <option value="FAILED_DELIVERY">Delivery unsuccessful</option>
                  <option value="RETURNED">Returned</option>
                </Select>
              )}
            </Field>
            <Field label="Status headline *">
              {(p) => <Input {...p} required value={eventTitle} onChange={(e) => setEventTitle(e.target.value)} />}
            </Field>
            <Field label="Hub / city location">
              {(p) => <Input {...p} value={eventLocation} onChange={(e) => setEventLocation(e.target.value)} placeholder="e.g. Kandy Delivery Hub" />}
            </Field>
            <Field label="Details (optional)">
              {(p) => <Input {...p} value={eventDesc} onChange={(e) => setEventDesc(e.target.value)} placeholder="Visible to customer on tracking page" />}
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setEventParcel(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? "Saving…" : "Save update"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Printable Shipping Label Modal */}
      <Dialog open={Boolean(labelData)} onOpenChange={(o) => !o && setLabelData(null)}>
        <DialogContent title={`Shipping label · ${labelData?.parcelNumber ?? ""}`}>
          {labelData && (
            <div className="space-y-4">
              <div className="rounded-2xl border-2 border-charcoal bg-white p-5 text-xs">
                <div className="flex items-start justify-between border-b border-charcoal pb-3">
                  <div>
                    <p className="font-display text-base font-bold text-forest">{labelData.sender.name}</p>
                    {labelData.sender.businessAddress && <p className="text-muted">{labelData.sender.businessAddress}</p>}
                    {labelData.sender.businessPhone && <p>{labelData.sender.businessPhone}</p>}
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-sm font-bold">{labelData.parcelNumber}</p>
                    <p className="text-muted">Order {labelData.orderNumber}</p>
                    {labelData.courierName && <p className="font-semibold">{labelData.courierName}</p>}
                  </div>
                </div>

                <div className="my-3 rounded-xl bg-ivory p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Deliver to</p>
                  <p className="mt-0.5 text-sm font-bold text-charcoal">{labelData.recipient.name ?? "Customer"}</p>
                  {labelData.recipient.phone && <p className="font-medium">{labelData.recipient.phone}</p>}
                  {labelData.recipient.address && (
                    <p className="mt-1">
                      {labelData.recipient.address.line1}
                      {labelData.recipient.address.line2 ? `, ${labelData.recipient.address.line2}` : ""},{" "}
                      {labelData.recipient.address.city}
                      {labelData.recipient.address.district ? `, ${labelData.recipient.address.district}` : ""}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between border-y border-line py-2.5">
                  <div>
                    <p className="text-[10px] uppercase text-muted">Tracking ref</p>
                    <p className="font-mono text-sm font-bold">{labelData.trackingNumber ?? "UNASSIGNED"}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] uppercase text-muted">Cash on delivery</p>
                    <p className="num text-sm font-bold text-forest">
                      {labelData.codAmount > 0 ? `${labelData.currency} ${labelData.codAmount.toLocaleString()}` : "PREPAID"}
                    </p>
                  </div>
                </div>

                <div className="mt-3 space-y-1">
                  <p className="text-[10px] font-semibold uppercase text-muted">Contents</p>
                  {labelData.items.map((i, idx) => (
                    <p key={idx}>
                      {i.quantity}× {i.productName} ({i.variantName}) [{i.sku}]
                    </p>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => setLabelData(null)}>
                  Close
                </Button>
                <Button variant="primary" size="sm" onClick={() => window.print()}>
                  <Printer className="size-4" aria-hidden /> Print label
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Share Public Tracking Link Modal */}
      <Dialog open={Boolean(shareLinkData)} onOpenChange={(o) => !o && setShareLinkData(null)}>
        <DialogContent title={`Customer tracking link · ${shareLinkData?.orderNumber ?? ""}`}>
          {shareLinkData && (
            <div className="space-y-4 text-xs">
              <p className="text-muted">
                Share this private tracking link with your customer. It displays shipment progress and item thumbnails without exposing customer addresses, phone numbers, or business costs.
              </p>
              <div className="rounded-xl border border-line bg-ivory p-3 font-mono text-[11px] break-all text-forest">
                {shareLinkData.url}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(shareLinkData.url);
                      toast("Tracking link copied", "success");
                    } catch {
                      toast("Copy failed — select the link manually", "info");
                    }
                  }}
                >
                  <Copy className="size-3.5" aria-hidden /> Copy link
                </Button>
                <a
                  href={`https://wa.me/${(shareLinkData.customerPhone ?? "").replace(/\D/g, "")}?text=${encodeURIComponent(
                    `Hello! Track your ${session?.activeTenant.name ?? ""} order ${shareLinkData.orderNumber} here: ${shareLinkData.url}`,
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[#1E6B47] px-3.5 text-xs font-medium text-white hover:opacity-90"
                >
                  <MessageCircle className="size-3.5" aria-hidden /> Share via WhatsApp
                </a>
                <a
                  href={shareLinkData.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-line bg-white px-3.5 text-xs font-medium text-forest hover:bg-ivory"
                >
                  Preview page <ExternalLink className="size-3.5" aria-hidden />
                </a>
                <Button variant="outline" size="sm" onClick={() => void handleRevokeTracking(shareLinkData.orderId)}>
                  Revoke link
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Add Courier Modal */}
      <Dialog open={showAddCourier} onOpenChange={setShowAddCourier}>
        <DialogContent title="Add courier partner">
          <form onSubmit={handleCreateCourier} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Courier code *">
                {(p) => <Input {...p} required value={cCode} onChange={(e) => setCCode(e.target.value)} placeholder="DOMEX" />}
              </Field>
              <Field label="Courier name *">
                {(p) => <Input {...p} required value={cName} onChange={(e) => setCName(e.target.value)} placeholder="Domex Express" />}
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Contact phone">
                {(p) => <Input {...p} value={cPhone} onChange={(e) => setCPhone(e.target.value)} placeholder="+94 11 775 9759" />}
              </Field>
              <Field label={`Default rate (${currency})`}>
                {(p) => <Input {...p} type="number" min="0" value={cRate} onChange={(e) => setCRate(e.target.value)} />}
              </Field>
            </div>
            <Field label="External tracking URL template (optional)">
              {(p) => (
                <Input
                  {...p}
                  value={cTemplate}
                  onChange={(e) => setCTemplate(e.target.value)}
                  placeholder="https://courier.example/track?code={trackingNumber}"
                />
              )}
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowAddCourier(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? "Saving…" : "Save courier"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
