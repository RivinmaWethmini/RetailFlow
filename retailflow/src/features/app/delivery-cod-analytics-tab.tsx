"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Wallet } from "lucide-react";
import { Badge, Field, Input, Panel } from "@/components/ui/kit";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { formatDisplayLabel, friendlyErrorMessage } from "@/lib/labels";
import { fmtDateTime } from "@/lib/utils";
import { operationsApi } from "./operations-api";

type PendingCodRes = Awaited<ReturnType<typeof operationsApi.listPendingCod>>;
type SettlementList = Awaited<ReturnType<typeof operationsApi.listCodSettlements>>;
type AnalyticsRes = Awaited<ReturnType<typeof operationsApi.getDeliveryAnalytics>>;
type CsvPreviewRes = Awaited<ReturnType<typeof operationsApi.reconcileCodCsv>>;

export function DeliveryCodAnalyticsTab({
  currency,
  canFinanceRead,
  canFinanceManage,
}: {
  currency: string;
  canFinanceRead: boolean;
  canFinanceManage: boolean;
}) {
  const [pending, setPending] = useState<PendingCodRes | null>(null);
  const [settlements, setSettlements] = useState<SettlementList>([]);
  const [analytics, setAnalytics] = useState<AnalyticsRes | null>(null);
  const [csvText, setCsvText] = useState("trackingNumber,settledAmount\n");
  const [csvPreview, setCsvPreview] = useState<CsvPreviewRes | null>(null);
  const [settleRef, setSettleRef] = useState("");
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [anaRes, pendRes, setRes] = await Promise.all([
        operationsApi.getDeliveryAnalytics(),
        canFinanceRead ? operationsApi.listPendingCod() : Promise.resolve(null),
        canFinanceRead ? operationsApi.listCodSettlements() : Promise.resolve([]),
      ]);
      setAnalytics(anaRes);
      setPending(pendRes);
      setSettlements(setRes);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not load COD & courier analytics."), "error");
    }
  }, [canFinanceRead]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSettleSingle = async (shipmentId: string, codAmount: number, courierId?: string) => {
    setBusy(true);
    try {
      const res = await operationsApi.recordCodSettlement({
        idempotencyKey: `cod-single-${shipmentId}-${Date.now()}`,
        courierId,
        reference: settleRef.trim() || undefined,
        items: [{ shipmentId, settledAmount: codAmount }],
      });
      toast(`Settled ${res.settlementNumber} (${currency} ${res.settledTotal.toLocaleString()})`, "success");
      await loadAll();
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not record COD settlement."), "error");
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewCsv = async () => {
    setBusy(true);
    try {
      const res = await operationsApi.reconcileCodCsv(csvText);
      setCsvPreview(res);
      toast(`Matched ${res.matched.length} parcel(s), ${res.discrepancies.length} discrepancy(ies)`, "info");
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not parse CSV reconciliation data."), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleApplyCsvSettlement = async () => {
    if (!csvPreview) return;
    const allItems = [...csvPreview.matched, ...csvPreview.discrepancies].map((i) => ({
      shipmentId: i.shipmentId,
      settledAmount: i.settledAmount,
    }));
    if (allItems.length === 0) return;
    setBusy(true);
    try {
      const res = await operationsApi.recordCodSettlement({
        idempotencyKey: `cod-csv-${Date.now()}`,
        reference: settleRef.trim() || "CSV Courier Reconciliation",
        items: allItems,
      });
      toast(`CSV settlement ${res.settlementNumber} posted`, "success");
      setCsvPreview(null);
      await loadAll();
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not post CSV settlement."), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Delivery Delay Alerts */}
      {analytics && analytics.delayedCount > 0 && (
        <Panel title={`Delivery delay alerts (${analytics.delayedCount})`}>
          <div className="divide-y divide-line">
            {analytics.delayedShipments.map((d) => (
              <div key={d.shipmentId} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="size-4 text-amber-700" aria-hidden />
                  <span className="font-mono font-semibold text-forest">{d.parcelNumber}</span>
                  <span>Order {d.orderNumber}</span>
                  <span className="text-muted">· {d.courierName}</span>
                </div>
                <Badge tone="bad">{d.hoursOverdue}h past ETA</Badge>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {/* Courier Performance Analytics */}
      <Panel title="Courier performance analytics">
        {!analytics || analytics.courierPerformance.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted">No courier shipments recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-ivory/70 text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-3">Courier</th>
                  <th className="px-4 py-3 text-right">Parcels</th>
                  <th className="px-4 py-3 text-right">Delivered</th>
                  <th className="px-4 py-3 text-right">On-time %</th>
                  <th className="px-4 py-3 text-right">Avg transit</th>
                  <th className="px-4 py-3 text-right">Failure %</th>
                  <th className="px-4 py-3 text-right">Pending COD</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {analytics.courierPerformance.map((c) => (
                  <tr key={c.courierId} className="hover:bg-ivory/50">
                    <td className="px-4 py-3 font-medium text-charcoal">{c.name}</td>
                    <td className="num px-4 py-3 text-right text-xs">{c.totalParcels}</td>
                    <td className="num px-4 py-3 text-right text-xs text-emerald">{c.deliveredCount}</td>
                    <td className="num px-4 py-3 text-right text-xs">
                      {c.onTimeRatePct !== null ? `${c.onTimeRatePct}%` : "—"}
                    </td>
                    <td className="num px-4 py-3 text-right text-xs">
                      {c.avgTransitHours !== null ? `${c.avgTransitHours}h` : "—"}
                    </td>
                    <td className="num px-4 py-3 text-right text-xs">{c.failureRatePct}%</td>
                    <td className="num px-4 py-3 text-right font-semibold text-forest">
                      {currency} {c.pendingCodAmount.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {/* COD Pending & CSV Reconciliation */}
      {canFinanceRead && pending && (
        <>
          <Panel
            title={`COD awaiting settlement (${currency} ${pending.deliveredAwaitingSettlementTotal.toLocaleString()} delivered · ${currency} ${pending.inTransitCodTotal.toLocaleString()} in transit)`}
          >
            {pending.items.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted">
                <CheckCircle2 className="size-7 text-emerald" aria-hidden />
                All cash-on-delivery parcels are settled.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-line bg-ivory/70 text-xs uppercase tracking-wider text-muted">
                    <tr>
                      <th className="px-4 py-3">Parcel &amp; tracking</th>
                      <th className="px-4 py-3">Courier</th>
                      <th className="px-4 py-3">Delivery vs Settlement</th>
                      <th className="px-4 py-3 text-right">Expected COD</th>
                      {canFinanceManage && <th className="px-4 py-3 text-right">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {pending.items.map((item) => (
                      <tr key={item.shipmentId} className="hover:bg-ivory/50">
                        <td className="px-4 py-3">
                          <p className="font-mono text-xs font-semibold text-forest">{item.parcelNumber}</p>
                          <p className="text-[11px] text-muted">
                            {item.orderNumber} · {item.trackingNumber ?? "No tracking #"}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-xs">{item.courier?.name ?? "Unassigned"}</td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            <Badge tone={item.isDeliveredAwaitingSettlement ? "good" : "neutral"}>
                              {formatDisplayLabel(item.shipmentStatus)}
                            </Badge>
                            <Badge tone={item.isMissingSettlementAlert ? "bad" : "warn"}>
                              {item.isMissingSettlementAlert ? "Settlement overdue" : formatDisplayLabel(item.codSettlementStatus)}
                            </Badge>
                          </div>
                        </td>
                        <td className="num px-4 py-3 text-right font-semibold text-forest">
                          {item.currency} {item.codAmount.toLocaleString()}
                        </td>
                        {canFinanceManage && (
                          <td className="px-4 py-3 text-right">
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={busy}
                              onClick={() => void handleSettleSingle(item.shipmentId, item.codAmount, item.courier?.id)}
                            >
                              <Wallet className="size-3.5" aria-hidden /> Mark settled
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

          <Panel title="CSV courier COD reconciliation">
            <div className="space-y-3 p-5 text-xs">
              <p className="text-muted">
                Paste courier payout rows (<span className="font-mono">trackingNumber,settledAmount</span>) to automatically match expected COD amounts, flag discrepancies, and detect delivered parcels missing from the courier payout sheet.
              </p>
              <textarea
                rows={4}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                className="w-full rounded-xl border border-line bg-ivory/40 p-3 font-mono text-xs focus:border-forest focus:outline-none"
              />
              <div className="flex flex-wrap items-end gap-3">
                <Field label="Payout reference (optional)" className="w-64">
                  {(p) => <Input {...p} value={settleRef} onChange={(e) => setSettleRef(e.target.value)} placeholder="e.g. DOMEX-BATCH-1201" />}
                </Field>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => void handlePreviewCsv()}>
                  <FileSpreadsheet className="size-3.5" aria-hidden /> Preview match
                </Button>
                {canFinanceManage && csvPreview && csvPreview.matched.length + csvPreview.discrepancies.length > 0 && (
                  <Button variant="primary" size="sm" disabled={busy} onClick={() => void handleApplyCsvSettlement()}>
                    Post reconciliation settlement ({csvPreview.matched.length + csvPreview.discrepancies.length})
                  </Button>
                )}
              </div>

              {csvPreview && (
                <div className="grid gap-3 pt-2 sm:grid-cols-3">
                  <div className="rounded-xl border border-line bg-white p-3">
                    <p className="font-semibold text-emerald">Exact matches ({csvPreview.matched.length})</p>
                    {csvPreview.matched.map((m) => (
                      <p key={m.shipmentId} className="mt-1 font-mono text-[11px]">
                        {m.trackingNumber}: {currency} {m.settledAmount.toLocaleString()}
                      </p>
                    ))}
                  </div>
                  <div className="rounded-xl border border-line bg-white p-3">
                    <p className="font-semibold text-amber-800">Discrepancies ({csvPreview.discrepancies.length})</p>
                    {csvPreview.discrepancies.map((d) => (
                      <p key={d.shipmentId} className="mt-1 font-mono text-[11px]">
                        {d.trackingNumber}: diff {currency} {d.discrepancy.toLocaleString()}
                      </p>
                    ))}
                  </div>
                  <div className="rounded-xl border border-line bg-white p-3">
                    <p className="font-semibold text-danger">Delivered missing from CSV ({csvPreview.missingFromCsv.length})</p>
                    {csvPreview.missingFromCsv.map((m) => (
                      <p key={m.shipmentId} className="mt-1 font-mono text-[11px]">
                        {m.parcelNumber}: {currency} {m.expectedAmount.toLocaleString()}
                      </p>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </Panel>

          {settlements.length > 0 && (
            <Panel title="Recorded COD settlements">
              <div className="divide-y divide-line">
                {settlements.map((s) => (
                  <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs">
                    <div>
                      <span className="font-mono font-semibold text-forest">{s.settlementNumber}</span>
                      <span className="ml-2 text-muted">
                        {s.courier?.name ?? "Courier"} · {s.parcelCount} parcel(s) · {fmtDateTime(s.settledAt)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="num font-semibold text-emerald">
                        {currency} {s.settledTotal.toLocaleString()}
                      </span>
                      {s.discrepancyTotal !== 0 && (
                        <Badge tone="bad">Diff {currency} {s.discrepancyTotal.toLocaleString()}</Badge>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </Panel>
          )}
        </>
      )}
    </div>
  );
}
