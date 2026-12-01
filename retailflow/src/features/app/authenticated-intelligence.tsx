"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  Calculator,
  CheckCircle2,
  ClipboardPlus,
  Coins,
  Info,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
} from "lucide-react";
import { Badge, EmptyState, ErrorState, Input, Panel, Select, Skeleton, Slider } from "@/components/ui/kit";
import { Button } from "@/components/ui/button";
import { TenantProductImage } from "@/components/ui/tenant-image";
import { toast } from "@/components/ui/toast";
import { useAuth } from "@/features/auth/auth-context";
import { formatDisplayLabel, friendlyErrorMessage } from "@/lib/labels";
import { catalogApi, type LocationRecord } from "./catalog-api";
import {
  analyticsApi,
  type HealthScoreData,
  type ProfitLeakBucket,
  type ProfitLeaksData,
  type ReorderAssistantData,
  type WhatIfData,
} from "./analytics-api";
import { Kpi } from "./common";

const WhatIfComparisonChart = dynamic(
  () => import("./analytics-charts").then((m) => m.WhatIfComparisonChart),
  { ssr: false, loading: () => <Skeleton className="h-64 w-full" /> },
);

type IntelligenceTab = "health" | "leaks" | "what-if" | "reorder";

function fmtMoney(currency: string, n: number | undefined): string {
  if (n === undefined || Number.isNaN(n)) return "—";
  const sign = n < 0 ? "-" : "";
  return `${sign}${currency} ${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
}

function isoDateDaysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
}

function statusTone(status: string): "good" | "warn" | "bad" | "neutral" | "gold" {
  switch (status) {
    case "STRONG":
    case "HEALTHY":
      return "good";
    case "NEEDS_ATTENTION":
    case "REORDER_SOON":
    case "MEDIUM":
      return "warn";
    case "CRITICAL":
    case "OUT_OF_STOCK":
    case "HIGH":
      return "bad";
    default:
      return "neutral";
  }
}

function BucketCard({
  bucket,
  currency,
  accent,
  icon: Icon,
}: {
  bucket: ProfitLeakBucket;
  currency: string;
  accent: string;
  icon: typeof AlertOctagon;
}) {
  return (
    <Panel className="overflow-hidden">
      <div className={`flex items-center justify-between gap-3 border-b border-line px-4 py-3 ${accent}`}>
        <div className="flex items-center gap-2">
          <Icon className="size-4 shrink-0" aria-hidden />
          <h3 className="text-sm font-semibold">{bucket.label}</h3>
        </div>
        <div className="text-right">
          <p className="num text-base font-bold">{fmtMoney(currency, bucket.total)}</p>
          <p className="text-[11px] opacity-80">{bucket.count} finding(s)</p>
        </div>
      </div>

      {bucket.findings.length === 0 ? (
        <div className="flex items-center gap-2 px-4 py-6 text-xs text-muted">
          <CheckCircle2 className="size-4 text-emerald" aria-hidden />
          <span>No items flagged in this category for the selected window.</span>
        </div>
      ) : (
        <div className="divide-y divide-line px-4">
          {bucket.findings.map((f) => (
            <div key={f.id} className="space-y-1.5 py-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={statusTone(f.severity)}>{formatDisplayLabel(f.severity)}</Badge>
                  <span className="text-xs font-semibold text-charcoal">{f.category}</span>
                </div>
                <span className="num text-sm font-bold text-charcoal">{fmtMoney(currency, f.amount)}</span>
              </div>
              <p className="text-sm font-medium text-forest">{f.title}</p>
              <p className="text-xs text-muted">{f.detail}</p>
              {f.references.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {f.references.map((ref) => (
                    <span
                      key={ref}
                      className="rounded-md bg-ivory px-2 py-0.5 font-mono text-[11px] text-charcoal"
                    >
                      {ref}
                    </span>
                  ))}
                </div>
              )}
              <p className="pt-0.5 text-xs text-emerald">Suggested review: {f.recommendation}</p>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

export function AuthenticatedIntelligence() {
  const { session, hasPermission } = useAuth();
  const tenantId = session?.activeTenant.id;
  const currency = session?.activeTenant.currency ?? "LKR";

  const canReadReports = hasPermission("reports.read");
  const canSeeProfit = hasPermission("reports.profit");
  const canReadInventory = hasPermission("inventory.read");
  const canManageInventory = hasPermission("inventory.manage");

  const [tab, setTab] = useState<IntelligenceTab>("health");
  const [windowDays, setWindowDays] = useState<number>(90);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Health Score state + custom weights
  const [health, setHealth] = useState<HealthScoreData | null>(null);
  const [showWeights, setShowWeights] = useState(false);
  const [weights, setWeights] = useState({
    wSales: 20,
    wMargins: 20,
    wInventory: 15,
    wDelivery: 15,
    wCash: 10,
    wRetention: 10,
    wExpenses: 10,
  });

  // Profit Leaks state
  const [leaks, setLeaks] = useState<ProfitLeaksData | null>(null);

  // What-If Simulator state
  const [whatIfParams, setWhatIfParams] = useState({
    sellingPriceChangePct: 5,
    purchaseCostChangePct: 0,
    discountPct: 5,
    salesQuantityChangePct: 10,
    deliveryChargeChangePct: 0,
    deliveryCostChangePct: 0,
    operatingExpensesChangePct: 0,
  });
  const [whatIf, setWhatIf] = useState<WhatIfData | null>(null);
  const [simRunning, setSimRunning] = useState(false);

  // Reorder Assistant state
  const [reorder, setReorder] = useState<ReorderAssistantData | null>(null);
  const [lookbackDays, setLookbackDays] = useState(60);
  const [safetyDays, setSafetyDays] = useState(4);
  const [coverDays, setCoverDays] = useState(21);
  const [selectedSkus, setSelectedSkus] = useState<Record<string, number>>({});
  const [locations, setLocations] = useState<LocationRecord[]>([]);
  const [targetLocationId, setTargetLocationId] = useState<string>("");
  const [creatingPo, setCreatingPo] = useState(false);
  const [createdPo, setCreatedPo] = useState<{ poNumber: string; supplierName: string } | null>(null);

  const dateFrom = useMemo(() => isoDateDaysAgo(windowDays), [windowDays]);
  const dateTo = useMemo(() => isoDateDaysAgo(0), []);

  const loadHealth = useCallback(async () => {
    if (!tenantId || !canReadReports) return;
    setLoading(true);
    setError(null);
    try {
      const data = await analyticsApi.getHealthScore({ dateFrom, dateTo, ...weights });
      setHealth(data);
    } catch (err) {
      setError(friendlyErrorMessage(err, "Unable to calculate business health score."));
    } finally {
      setLoading(false);
    }
  }, [tenantId, canReadReports, dateFrom, dateTo, weights]);

  const loadLeaks = useCallback(async () => {
    if (!tenantId || !canSeeProfit) return;
    setLoading(true);
    setError(null);
    try {
      const data = await analyticsApi.getProfitLeaks({ dateFrom, dateTo });
      setLeaks(data);
    } catch (err) {
      setError(friendlyErrorMessage(err, "Unable to run profit leak review."));
    } finally {
      setLoading(false);
    }
  }, [tenantId, canSeeProfit, dateFrom, dateTo]);

  const runSimulation = useCallback(async () => {
    if (!tenantId || !canSeeProfit) return;
    setSimRunning(true);
    setError(null);
    try {
      const data = await analyticsApi.simulateWhatIf({
        dateFrom,
        dateTo,
        ...whatIfParams,
      });
      setWhatIf(data);
    } catch (err) {
      setError(friendlyErrorMessage(err, "Unable to run scenario simulation."));
    } finally {
      setSimRunning(false);
    }
  }, [tenantId, canSeeProfit, dateFrom, dateTo, whatIfParams]);

  const loadReorder = useCallback(async () => {
    if (!tenantId || !canReadInventory) return;
    setLoading(true);
    setError(null);
    try {
      const [data, locs] = await Promise.all([
        analyticsApi.getReorderRecommendations({
          lookbackDays,
          safetyStockDays: safetyDays,
          targetCoverDays: coverDays,
        }),
        locations.length > 0 ? Promise.resolve(locations) : catalogApi.listLocations(),
      ]);
      setReorder(data);
      if (locations.length === 0) {
        setLocations(locs);
        const def = locs.find((l) => l.isDefault) ?? locs[0];
        if (def) setTargetLocationId(def.id);
      }
    } catch (err) {
      setError(friendlyErrorMessage(err, "Unable to load reorder recommendations."));
    } finally {
      setLoading(false);
    }
  }, [tenantId, canReadInventory, lookbackDays, safetyDays, coverDays, locations]);

  useEffect(() => {
    if (tab === "health") void loadHealth();
    else if (tab === "leaks") void loadLeaks();
    else if (tab === "what-if") void runSimulation();
    else if (tab === "reorder") void loadReorder();
  }, [tab, loadHealth, loadLeaks, runSimulation, loadReorder]);

  function toggleSelectSku(variantId: string, recommendedQty: number) {
    setSelectedSkus((prev) => {
      const copy = { ...prev };
      if (copy[variantId]) delete copy[variantId];
      else copy[variantId] = Math.max(1, recommendedQty);
      return copy;
    });
  }

  async function onCreateDraftPo() {
    if (!reorder || !targetLocationId) {
      toast("Select a receiving location first.", "error");
      return;
    }
    const chosen = reorder.items.filter((i) => selectedSkus[i.variantId] && i.supplier);
    if (chosen.length === 0) {
      toast("Select at least one SKU that has a linked supplier.", "error");
      return;
    }
    const supplierIds = new Set(chosen.map((c) => c.supplier!.id));
    if (supplierIds.size > 1) {
      toast("Please select SKUs from a single supplier per draft purchase order.", "error");
      return;
    }
    const supplier = chosen[0]!.supplier!;
    setCreatingPo(true);
    try {
      const res = await analyticsApi.createDraftPoFromReorder({
        supplierId: supplier.id,
        locationId: targetLocationId,
        notes: `Draft reorder for ${chosen.length} SKU(s) via Smart Reorder Assistant`,
        items: chosen.map((c) => ({
          variantId: c.variantId,
          orderedQuantity: selectedSkus[c.variantId]!,
          unitCost: c.unitCost ?? 0,
        })),
      });
      setCreatedPo({ poNumber: res.poNumber, supplierName: supplier.name });
      setSelectedSkus({});
      toast(`Draft purchase order ${res.poNumber} created for review.`);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not create draft purchase order."), "error");
    } finally {
      setCreatingPo(false);
    }
  }

  const tabs: Array<{ id: IntelligenceTab; label: string; icon: typeof Activity; visible: boolean }> = [
    { id: "health", label: "Business health score", icon: Activity, visible: canReadReports },
    { id: "leaks", label: "Profit leak detector", icon: ShieldAlert, visible: canSeeProfit },
    { id: "what-if", label: "What-if simulator", icon: Calculator, visible: canSeeProfit },
    { id: "reorder", label: "Smart reorder assistant", icon: PackageCheck, visible: canReadInventory },
  ];

  const visibleTabs = tabs.filter((t) => t.visible);

  if (visibleTabs.length === 0) {
    return (
      <Panel className="p-8">
        <EmptyState
          title="Decision intelligence restricted"
          body="Your current role does not have access to business intelligence modules."
        />
      </Panel>
    );
  }

  const selectedCount = Object.keys(selectedSkus).length;

  return (
    <div className="space-y-5">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Decision intelligence tools">
          {visibleTabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-3.5 text-xs font-semibold transition-colors ${
                tab === id ? "bg-forest text-ivory" : "bg-white text-charcoal hover:bg-sage/70"
              }`}
            >
              <Icon className="size-4" aria-hidden />
              {label}
            </button>
          ))}
        </div>

        {tab !== "reorder" && (
          <div className="flex items-center gap-2">
            <label htmlFor="intel-window" className="text-xs font-medium text-muted">
              Analysis window
            </label>
            <Select
              id="intel-window"
              value={String(windowDays)}
              onChange={(e) => setWindowDays(Number(e.target.value))}
              className="!min-h-9 w-36 text-xs"
            >
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
              <option value="180">Last 180 days</option>
              <option value="365">Last 12 months</option>
            </Select>
          </div>
        )}
      </div>

      {error && <ErrorState message={error} />}

      {/* =============================================== TAB 1: BUSINESS HEALTH SCORE */}
      {tab === "health" && !error && (
        <div className="space-y-5">
          {loading && !health ? (
            <Skeleton className="h-64 w-full rounded-2xl" />
          ) : health ? (
            <>
              <div className="rounded-2xl border border-line bg-forest p-6 text-ivory">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-5">
                    <div className="grid size-24 shrink-0 place-items-center rounded-full border-4 border-champagne bg-ivory/10">
                      <span className="num font-display text-3xl font-bold text-ivory">
                        {health.overallScore !== null ? health.overallScore : "—"}
                      </span>
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-xs uppercase tracking-widest text-champagne">Business health index</p>
                        <Badge tone={statusTone(health.status)}>{formatDisplayLabel(health.status)}</Badge>
                      </div>
                      <h2 className="display-sm mt-1">
                        {health.overallScore !== null
                          ? `Overall operational score: ${health.overallScore} / 100`
                          : "Insufficient operational history yet"}
                      </h2>
                      <p className="mt-1 max-w-2xl text-xs text-ivory/80">{health.disclosure}</p>
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowWeights((s) => !s)}
                    className="border-ivory/35 text-ivory hover:border-ivory hover:bg-ivory/10"
                  >
                    <SlidersHorizontal className="size-4" aria-hidden />
                    {showWeights ? "Hide weights" : "Customize weights"}
                  </Button>
                </div>

                {showWeights && (
                  <div className="mt-5 grid gap-3 rounded-xl bg-ivory/10 p-4 sm:grid-cols-2 lg:grid-cols-4">
                    {(
                      [
                        ["wSales", "Sales performance"],
                        ["wMargins", "Gross margins"],
                        ["wInventory", "Inventory health"],
                        ["wDelivery", "Delivery performance"],
                        ["wCash", "Cash collection"],
                        ["wRetention", "Customer retention"],
                        ["wExpenses", "Expense management"],
                      ] as const
                    ).map(([key, label]) => (
                      <div key={key} className="space-y-1">
                        <label htmlFor={`wt-${key}`} className="flex justify-between text-xs text-ivory/90">
                          <span>{label}</span>
                          <span className="num font-semibold">{weights[key]}%</span>
                        </label>
                        <input
                          id={`wt-${key}`}
                          type="range"
                          min={0}
                          max={50}
                          step={5}
                          value={weights[key]}
                          onChange={(e) => setWeights((prev) => ({ ...prev, [key]: Number(e.target.value) }))}
                          className="w-full accent-champagne"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                {health.factors.map((f) => (
                  <Panel key={f.key} className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-charcoal">{f.label}</h3>
                        <p className="text-[11px] text-muted">Weight: {f.weight}%</p>
                      </div>
                      <Badge
                        tone={
                          f.score === null
                            ? "neutral"
                            : f.score >= 80
                              ? "good"
                              : f.score >= 60
                                ? "warn"
                                : "bad"
                        }
                      >
                        {f.score !== null ? `${f.score} / 100` : "No data"}
                      </Badge>
                    </div>
                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-ivory">
                      <div
                        className="h-full rounded-full bg-emerald transition-all"
                        style={{ width: `${f.score ?? 0}%` }}
                      />
                    </div>
                    <p className="mt-2.5 text-xs text-charcoal">{f.summary}</p>
                    {f.recommendation && (
                      <p className="mt-1.5 text-xs font-medium text-emerald">Action: {f.recommendation}</p>
                    )}
                  </Panel>
                ))}
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* ============================================== TAB 2: SMART PROFIT LEAK DETECTOR */}
      {tab === "leaks" && !error && (
        <div className="space-y-5">
          {loading && !leaks ? (
            <Skeleton className="h-64 w-full rounded-2xl" />
          ) : leaks ? (
            <>
              <div className="flex items-start gap-2.5 rounded-2xl border border-line bg-sage/35 p-4 text-xs text-forest">
                <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
                <p>{leaks.note}</p>
              </div>

              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Kpi
                  label="Confirmed losses"
                  value={fmtMoney(leaks.currency, leaks.buckets.confirmedLosses.total)}
                  sub={`${leaks.buckets.confirmedLosses.count} finding(s)`}
                  tone={leaks.buckets.confirmedLosses.total > 0 ? "bad" : "good"}
                />
                <Kpi
                  label="Potential risks"
                  value={fmtMoney(leaks.currency, leaks.buckets.potentialRisks.total)}
                  sub={`${leaks.buckets.potentialRisks.count} finding(s)`}
                  tone={leaks.buckets.potentialRisks.count > 0 ? "bad" : "good"}
                />
                <Kpi
                  label="Recoverable balances"
                  value={fmtMoney(leaks.currency, leaks.buckets.recoverableOutstanding.total)}
                  sub={`${leaks.buckets.recoverableOutstanding.count} finding(s)`}
                />
                <Kpi
                  label="Capital tied up"
                  value={fmtMoney(leaks.currency, leaks.buckets.capitalTiedUp.total)}
                  sub={`${leaks.buckets.capitalTiedUp.count} finding(s)`}
                />
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <BucketCard
                  bucket={leaks.buckets.confirmedLosses}
                  currency={leaks.currency}
                  accent="bg-[#f8e7e4] text-danger"
                  icon={AlertOctagon}
                />
                <BucketCard
                  bucket={leaks.buckets.potentialRisks}
                  currency={leaks.currency}
                  accent="bg-[#f6ebd5] text-[#7a4f0f]"
                  icon={AlertTriangle}
                />
                <BucketCard
                  bucket={leaks.buckets.recoverableOutstanding}
                  currency={leaks.currency}
                  accent="bg-sage/60 text-forest"
                  icon={Coins}
                />
                <BucketCard
                  bucket={leaks.buckets.capitalTiedUp}
                  currency={leaks.currency}
                  accent="bg-ivory text-charcoal"
                  icon={ShieldAlert}
                />
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* ================================================== TAB 3: WHAT-IF SIMULATOR */}
      {tab === "what-if" && !error && (
        <div className="grid gap-5 lg:grid-cols-12">
          <Panel
            title="Scenario assumptions"
            action={
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setWhatIfParams({
                    sellingPriceChangePct: 0,
                    purchaseCostChangePct: 0,
                    discountPct: whatIf?.baseline.avgDiscountPct ?? 0,
                    salesQuantityChangePct: 0,
                    deliveryChargeChangePct: 0,
                    deliveryCostChangePct: 0,
                    operatingExpensesChangePct: 0,
                  })
                }
              >
                <RotateCcw className="size-3.5" aria-hidden /> Reset
              </Button>
            }
            className="lg:col-span-5"
          >
            <div className="space-y-4 p-4">
              <Slider
                label="Selling price change"
                min={-30}
                max={40}
                step={1}
                value={whatIfParams.sellingPriceChangePct}
                onChange={(v) => setWhatIfParams((p) => ({ ...p, sellingPriceChangePct: v }))}
                format={(v) => `${v >= 0 ? "+" : ""}${v}%`}
              />
              <Slider
                label="Purchase / supplier cost change"
                min={-30}
                max={40}
                step={1}
                value={whatIfParams.purchaseCostChangePct}
                onChange={(v) => setWhatIfParams((p) => ({ ...p, purchaseCostChangePct: v }))}
                format={(v) => `${v >= 0 ? "+" : ""}${v}%`}
              />
              <Slider
                label="Average discount applied"
                min={0}
                max={40}
                step={1}
                value={whatIfParams.discountPct}
                onChange={(v) => setWhatIfParams((p) => ({ ...p, discountPct: v }))}
                format={(v) => `${v}%`}
              />
              <Slider
                label="Sales volume change"
                min={-50}
                max={100}
                step={5}
                value={whatIfParams.salesQuantityChangePct}
                onChange={(v) => setWhatIfParams((p) => ({ ...p, salesQuantityChangePct: v }))}
                format={(v) => `${v >= 0 ? "+" : ""}${v}%`}
              />
              <Slider
                label="Delivery charge to customer"
                min={-50}
                max={50}
                step={5}
                value={whatIfParams.deliveryChargeChangePct}
                onChange={(v) => setWhatIfParams((p) => ({ ...p, deliveryChargeChangePct: v }))}
                format={(v) => `${v >= 0 ? "+" : ""}${v}%`}
              />
              <Slider
                label="Courier delivery cost"
                min={-30}
                max={50}
                step={5}
                value={whatIfParams.deliveryCostChangePct}
                onChange={(v) => setWhatIfParams((p) => ({ ...p, deliveryCostChangePct: v }))}
                format={(v) => `${v >= 0 ? "+" : ""}${v}%`}
              />
              <Slider
                label="Operating expenses change"
                min={-30}
                max={40}
                step={5}
                value={whatIfParams.operatingExpensesChangePct}
                onChange={(v) => setWhatIfParams((p) => ({ ...p, operatingExpensesChangePct: v }))}
                format={(v) => `${v >= 0 ? "+" : ""}${v}%`}
              />
              <Button onClick={() => void runSimulation()} disabled={simRunning} className="w-full">
                <RefreshCw className={`size-4 ${simRunning ? "animate-spin" : ""}`} aria-hidden />
                {simRunning ? "Simulating…" : "Run simulation"}
              </Button>
            </div>
          </Panel>

          <div className="space-y-4 lg:col-span-7">
            {whatIf ? (
              <>
                {!whatIf.hasBaselineData && (
                  <div className="rounded-2xl border border-line bg-sage/40 p-4 text-xs text-forest">
                    Record at least one completed order to populate a real historical baseline for scenario modelling.
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Kpi
                    label="Simulated revenue"
                    value={fmtMoney(whatIf.currency, whatIf.simulated.revenue)}
                    sub={`Delta: ${whatIf.deltas.revenue >= 0 ? "+" : ""}${fmtMoney(whatIf.currency, whatIf.deltas.revenue)}`}
                    tone={whatIf.deltas.revenue >= 0 ? "good" : "bad"}
                  />
                  <Kpi
                    label="Simulated gross profit"
                    value={fmtMoney(whatIf.currency, whatIf.simulated.grossProfit)}
                    sub={`Margin: ${whatIf.simulated.grossMarginPct.toFixed(1)}% (${whatIf.deltas.grossMarginPctPts >= 0 ? "+" : ""}${whatIf.deltas.grossMarginPctPts.toFixed(1)} pts)`}
                    tone={whatIf.deltas.grossProfit >= 0 ? "good" : "bad"}
                  />
                  <Kpi
                    label="Simulated op. profit"
                    value={fmtMoney(whatIf.currency, whatIf.simulated.operatingProfit)}
                    sub={`Delta: ${whatIf.deltas.operatingProfit >= 0 ? "+" : ""}${fmtMoney(whatIf.currency, whatIf.deltas.operatingProfit)}`}
                    tone={whatIf.deltas.operatingProfit >= 0 ? "good" : "bad"}
                  />
                  <Kpi
                    label="Break-even units"
                    value={whatIf.simulated.breakEvenUnits !== null ? String(whatIf.simulated.breakEvenUnits) : "N/A"}
                    sub={`Baseline: ${whatIf.current.breakEvenUnits ?? "N/A"} units`}
                  />
                </div>

                <Panel title="Current baseline vs simulated scenario" className="p-4">
                  <div className="pt-2">
                    <WhatIfComparisonChart
                      currency={whatIf.currency}
                      data={[
                        { metric: "Revenue", current: whatIf.current.revenue, simulated: whatIf.simulated.revenue },
                        {
                          metric: "Gross profit",
                          current: whatIf.current.grossProfit,
                          simulated: whatIf.simulated.grossProfit,
                        },
                        {
                          metric: "Operating profit",
                          current: whatIf.current.operatingProfit,
                          simulated: whatIf.simulated.operatingProfit,
                        },
                      ]}
                    />
                  </div>
                </Panel>

                <Panel title="Simulation assumptions" className="p-4">
                  <ul className="list-disc space-y-1 pl-5 text-xs text-muted">
                    {whatIf.assumptions.map((a) => (
                      <li key={a}>{a}</li>
                    ))}
                  </ul>
                </Panel>
              </>
            ) : (
              <Skeleton className="h-80 w-full rounded-2xl" />
            )}
          </div>
        </div>
      )}

      {/* ================================================= TAB 4: SMART REORDER ASSISTANT */}
      {tab === "reorder" && !error && (
        <div className="space-y-5">
          <Panel className="p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-wrap items-end gap-2">
                <div>
                  <label htmlFor="reo-lookback" className="block text-[11px] font-medium text-muted">
                    Sales lookback (days)
                  </label>
                  <Input
                    id="reo-lookback"
                    type="number"
                    min={7}
                    max={365}
                    value={lookbackDays}
                    onChange={(e) => setLookbackDays(Math.max(7, Number(e.target.value) || 60))}
                    className="!min-h-9 w-28 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="reo-safety" className="block text-[11px] font-medium text-muted">
                    Safety buffer (days)
                  </label>
                  <Input
                    id="reo-safety"
                    type="number"
                    min={0}
                    max={30}
                    value={safetyDays}
                    onChange={(e) => setSafetyDays(Math.max(0, Number(e.target.value) || 4))}
                    className="!min-h-9 w-28 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="reo-cover" className="block text-[11px] font-medium text-muted">
                    Target cover (days)
                  </label>
                  <Input
                    id="reo-cover"
                    type="number"
                    min={7}
                    max={120}
                    value={coverDays}
                    onChange={(e) => setCoverDays(Math.max(7, Number(e.target.value) || 21))}
                    className="!min-h-9 w-28 text-xs"
                  />
                </div>
              </div>

              {canManageInventory && (
                <div className="flex flex-wrap items-end gap-2">
                  <div>
                    <label htmlFor="reo-loc" className="block text-[11px] font-medium text-muted">
                      Receiving location
                    </label>
                    <Select
                      id="reo-loc"
                      value={targetLocationId}
                      onChange={(e) => setTargetLocationId(e.target.value)}
                      className="!min-h-9 w-44 text-xs"
                    >
                      {locations.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => void onCreateDraftPo()}
                    disabled={creatingPo || selectedCount === 0}
                  >
                    <ClipboardPlus className="size-4" aria-hidden />
                    {creatingPo ? "Creating draft…" : `Create draft PO (${selectedCount})`}
                  </Button>
                </div>
              )}
            </div>
          </Panel>

          {createdPo && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald/30 bg-sage/50 px-4 py-3 text-xs text-forest">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="size-4 text-emerald" aria-hidden />
                <span>
                  Draft purchase order <strong>{createdPo.poNumber}</strong> created for{" "}
                  <strong>{createdPo.supplierName}</strong> (awaiting your approval — never auto-submitted).
                </span>
              </div>
              <Link href="/app/purchases" className="inline-flex items-center gap-1 font-semibold underline">
                Review in Purchases <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            </div>
          )}

          {loading && !reorder ? (
            <Skeleton className="h-72 w-full rounded-2xl" />
          ) : reorder ? (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
                <Kpi
                  label="SKUs needing reorder"
                  value={String(reorder.actionableCount)}
                  sub={`Out of ${reorder.items.length} tracked variants`}
                  tone={reorder.actionableCount > 0 ? "bad" : "good"}
                />
                <Kpi
                  label="Recommended units"
                  value={reorder.totalRecommendedUnits.toLocaleString("en-US")}
                  sub={`Target ${reorder.parameters.targetCoverDays}d cover + ${reorder.parameters.safetyStockDays}d safety`}
                />
                {canSeeProfit && reorder.totalEstimatedBudget !== undefined && (
                  <Kpi
                    label="Est. restock budget"
                    value={fmtMoney(reorder.currency, reorder.totalEstimatedBudget)}
                    sub="Based on latest supplier / unit cost"
                  />
                )}
              </div>

              <p className="rounded-xl border border-line bg-ivory/70 px-4 py-2.5 text-xs text-muted">
                {reorder.methodology}
              </p>

              <Panel title="Statistical reorder recommendations">
                {reorder.items.length === 0 ? (
                  <EmptyState title="No tracked inventory variants" body="Add active inventory items to receive replenishment guidance." />
                ) : (
                  <div className="divide-y divide-line p-4">
                    {reorder.items.slice(0, 40).map((item) => {
                      const isSelected = Boolean(selectedSkus[item.variantId]);
                      const canSelect = canManageInventory && item.recommendedOrderQty > 0 && Boolean(item.supplier);
                      return (
                        <div key={item.variantId} className="flex flex-col gap-3 py-3.5 lg:flex-row lg:items-center lg:justify-between">
                          <div className="flex min-w-0 flex-1 items-start gap-3">
                            {canManageInventory && (
                              <input
                                type="checkbox"
                                aria-label={`Select ${item.productName} ${item.variantName}`}
                                checked={isSelected}
                                disabled={!canSelect}
                                onChange={() => toggleSelectSku(item.variantId, item.recommendedOrderQty)}
                                className="mt-1 size-4 shrink-0 rounded border-charcoal/30 accent-forest"
                              />
                            )}
                            <TenantProductImage
                              src={item.primaryImageUrl}
                              alt={item.productName}
                              className="size-12 shrink-0 rounded-xl object-cover"
                            />
                            <div className="min-w-0 flex-1 break-words">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="font-semibold text-charcoal">{item.productName}</p>
                                <Badge tone={statusTone(item.urgency)}>{formatDisplayLabel(item.urgency)}</Badge>
                              </div>
                              <p className="text-xs text-muted">
                                {item.variantName} · {item.sku} · Supplier: {item.supplier?.name ?? "Unassigned"} (
                                {item.leadTimeDays}d lead)
                              </p>
                              <p className="mt-1 text-xs text-charcoal">{item.explanation}</p>
                            </div>
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-4 text-xs lg:text-right">
                            <div>
                              <p className="text-muted">Available / Incoming</p>
                              <p className="num font-semibold text-charcoal">
                                {item.available} avail · {item.reserved} res · {item.incomingQty} in
                              </p>
                            </div>
                            <div>
                              <p className="text-muted">Recommended order</p>
                              <p className="num text-base font-bold text-forest">
                                {item.recommendedOrderQty > 0 ? `${item.recommendedOrderQty} units` : "No order needed"}
                              </p>
                              {canSeeProfit && item.recommendedOrderQty > 0 && item.estimatedOrderCost !== undefined && (
                                <p className="num text-[11px] text-muted">
                                  Est. {fmtMoney(currency, item.estimatedOrderCost)}
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Panel>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
