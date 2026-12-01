"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Download,
  FileSpreadsheet,
  Layers,
  PackageX,
  Printer,
  RefreshCw,
  Shirt,
  Truck,
} from "lucide-react";
import { Badge, EmptyState, ErrorState, Input, Panel, Select, Skeleton } from "@/components/ui/kit";
import { Button } from "@/components/ui/button";
import { TenantProductImage } from "@/components/ui/tenant-image";
import { toast } from "@/components/ui/toast";
import { useAuth } from "@/features/auth/auth-context";
import { formatDisplayLabel, friendlyErrorMessage } from "@/lib/labels";
import { fmtDate } from "@/lib/utils";
import {
  analyticsApi,
  type AnalyticsGranularity,
  type CustomerDeliveryData,
  type DeadStockData,
  type ExecutiveOverviewData,
  type FashionIntelligenceData,
  type FashionProductSummary,
  type FinancialReportData,
  type FinancialReportType,
} from "./analytics-api";
import { Kpi } from "./common";

const SalesTrendChart = dynamic(
  () => import("./analytics-charts").then((m) => m.SalesTrendChart),
  { ssr: false, loading: () => <Skeleton className="h-72 w-full" /> },
);
const AttributeDemandChart = dynamic(
  () => import("./analytics-charts").then((m) => m.AttributeDemandChart),
  { ssr: false, loading: () => <Skeleton className="h-64 w-full" /> },
);
const RetentionTrendChart = dynamic(
  () => import("./analytics-charts").then((m) => m.RetentionTrendChart),
  { ssr: false, loading: () => <Skeleton className="h-64 w-full" /> },
);

type ReportsTab = "overview" | "fashion" | "customers" | "dead-stock" | "financial-reports";
type PresetWindow = "7" | "30" | "90" | "365" | "custom";

function isoDateDaysAgo(days: number): string {
  const d = new Date(Date.now() - days * 86_400_000);
  return d.toISOString().slice(0, 10);
}

function fmtMoney(currency: string, n: number | undefined): string {
  if (n === undefined || Number.isNaN(n)) return "—";
  const sign = n < 0 ? "-" : "";
  return `${sign}${currency} ${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
}

function GrowthPill({ pct }: { pct: number | null | undefined }) {
  if (pct === null || pct === undefined) {
    return <span className="text-[11px] text-muted">No prior period</span>;
  }
  const positive = pct >= 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[11px] font-semibold ${
        positive ? "text-emerald" : "text-danger"
      }`}
    >
      {positive ? <ArrowUpRight className="size-3.5" aria-hidden /> : <ArrowDownRight className="size-3.5" aria-hidden />}
      {positive ? "+" : ""}
      {pct.toFixed(1)}% vs prior
    </span>
  );
}

const REPORT_CATALOG: Array<{
  type: FinancialReportType;
  label: string;
  permission?: "reports.profit" | "finance.read";
}> = [
  { type: "sales", label: "Sales report" },
  { type: "gross-profit", label: "Gross profit report", permission: "reports.profit" },
  { type: "expenses", label: "Operating expenses", permission: "finance.read" },
  { type: "operating-profit", label: "Estimated operating profit", permission: "reports.profit" },
  { type: "cash-collection", label: "Cash & payment collection" },
  { type: "inventory-valuation", label: "Inventory valuation" },
  { type: "customer-balances", label: "Customer outstanding balances" },
  { type: "supplier-balances", label: "Supplier outstanding balances", permission: "finance.read" },
  { type: "cod-settlements", label: "COD settlements", permission: "finance.read" },
];

const COLUMN_LABELS: Record<string, string> = {
  date: "Date",
  period: "Month",
  expenseDate: "Expense date",
  settledAt: "Settled at",
  issueDate: "Issued",
  dueDate: "Due date",
  invoiceNumber: "Invoice",
  orderNumber: "Order",
  settlementNumber: "Settlement",
  courierName: "Courier",
  supplierName: "Supplier",
  customerName: "Customer",
  channel: "Channel",
  category: "Category",
  description: "Description",
  vendorName: "Vendor",
  paymentMethod: "Payment",
  method: "Method",
  status: "Status",
  sku: "SKU",
  productName: "Product",
  variantName: "Variant",
  location: "Location",
  onHand: "On hand",
  reserved: "Reserved",
  available: "Available",
  parcelCount: "Parcels",
  grossTotal: "Gross total",
  refundedTotal: "Refunds",
  netSales: "Net sales",
  estimatedCogs: "Est. COGS",
  estimatedGrossProfit: "Est. gross profit",
  operatingExpenses: "Expenses",
  estimatedOperatingProfit: "Est. operating profit",
  marginPct: "Margin %",
  operatingMarginPct: "Op. margin %",
  amount: "Amount",
  externalReference: "Reference",
  reference: "Reference",
  unitCost: "Unit cost",
  costValue: "Cost value",
  retailValue: "Retail value",
  grandTotal: "Order total",
  amountPaid: "Paid",
  balanceDue: "Balance due",
  totalAmount: "Total",
  paidAmount: "Paid",
  expectedTotal: "Expected COD",
  settledTotal: "Settled COD",
  discrepancyTotal: "Discrepancy",
};

const MONEY_COLS = new Set([
  "grossTotal",
  "refundedTotal",
  "netSales",
  "estimatedCogs",
  "estimatedGrossProfit",
  "operatingExpenses",
  "estimatedOperatingProfit",
  "amount",
  "unitCost",
  "costValue",
  "retailValue",
  "grandTotal",
  "amountPaid",
  "balanceDue",
  "totalAmount",
  "paidAmount",
  "expectedTotal",
  "settledTotal",
  "discrepancyTotal",
]);

function ProductHighlightCard({
  item,
  currency,
  canSeeProfit,
}: {
  item: FashionProductSummary;
  currency: string;
  canSeeProfit: boolean;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-ivory/40 p-3">
      <TenantProductImage
        src={item.primaryImageUrl}
        alt={item.productName}
        className="size-12 shrink-0 rounded-xl object-cover"
      />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold text-charcoal">{item.productName}</p>
        <p className="truncate text-xs text-muted">
          {item.categoryName} · {item.unitsSold} sold · {item.onHand} in stock
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className="num text-sm font-semibold text-forest">{fmtMoney(currency, item.netRevenue)}</p>
        {canSeeProfit && item.estimatedProfit !== undefined && (
          <p className="num text-[11px] text-emerald">
            Profit {fmtMoney(currency, item.estimatedProfit)} ({item.marginPct?.toFixed(0)}%)
          </p>
        )}
      </div>
    </div>
  );
}

export function AuthenticatedReports() {
  const { session, hasPermission } = useAuth();
  const tenantId = session?.activeTenant.id;
  const canRead = hasPermission("reports.read");
  const canSeeProfit = hasPermission("reports.profit");
  const canSeeFinance = hasPermission("finance.read");

  const [tab, setTab] = useState<ReportsTab>("overview");
  const [preset, setPreset] = useState<PresetWindow>("90");
  const [dateFrom, setDateFrom] = useState<string>(() => isoDateDaysAgo(90));
  const [dateTo, setDateTo] = useState<string>(() => isoDateDaysAgo(0));
  const [granularity, setGranularity] = useState<AnalyticsGranularity>("monthly");

  const [overview, setOverview] = useState<ExecutiveOverviewData | null>(null);
  const [fashion, setFashion] = useState<FashionIntelligenceData | null>(null);
  const [fashionCategoryId, setFashionCategoryId] = useState<string>("");
  const [deadStock, setDeadStock] = useState<DeadStockData | null>(null);
  const [deadDays, setDeadDays] = useState<number>(30);
  const [deadMinQty, setDeadMinQty] = useState<number>(1);
  const [custDelivery, setCustDelivery] = useState<CustomerDeliveryData | null>(null);
  const [reportType, setReportType] = useState<FinancialReportType>("sales");
  const [report, setReport] = useState<FinancialReportData | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const visibleReports = useMemo(
    () =>
      REPORT_CATALOG.filter((r) => {
        if (r.permission === "reports.profit") return canSeeProfit;
        if (r.permission === "finance.read") return canSeeFinance;
        return true;
      }),
    [canSeeProfit, canSeeFinance],
  );

  function applyPreset(next: PresetWindow) {
    setPreset(next);
    if (next === "custom") return;
    const days = Number(next);
    setDateFrom(isoDateDaysAgo(days));
    setDateTo(isoDateDaysAgo(0));
    setGranularity(days <= 30 ? "daily" : days <= 90 ? "monthly" : "monthly");
  }

  const loadActiveTab = useCallback(async () => {
    if (!tenantId || !canRead) return;
    setLoading(true);
    setError(null);
    try {
      if (tab === "overview") {
        const res = await analyticsApi.getOverview({ dateFrom, dateTo, granularity });
        setOverview(res);
      } else if (tab === "fashion") {
        const res = await analyticsApi.getFashion({
          dateFrom,
          dateTo,
          categoryId: fashionCategoryId || undefined,
        });
        setFashion(res);
      } else if (tab === "customers") {
        const res = await analyticsApi.getCustomerDelivery({ dateFrom, dateTo });
        setCustDelivery(res);
      } else if (tab === "dead-stock") {
        const res = await analyticsApi.getDeadStock({ daysThreshold: deadDays, minQty: deadMinQty });
        setDeadStock(res);
      } else if (tab === "financial-reports") {
        const res = await analyticsApi.getReport(reportType, { dateFrom, dateTo });
        setReport(res);
      }
    } catch (err) {
      setError(friendlyErrorMessage(err, "Unable to load analytics right now."));
    } finally {
      setLoading(false);
    }
  }, [tenantId, canRead, tab, dateFrom, dateTo, granularity, fashionCategoryId, deadDays, deadMinQty, reportType]);

  useEffect(() => {
    void loadActiveTab();
  }, [loadActiveTab]);

  async function onExportCsv() {
    setExporting(true);
    try {
      const csv = await analyticsApi.exportReportCsv(reportType, { dateFrom, dateTo });
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `velnora-${reportType}-${dateTo}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast("Report exported to CSV");
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not export CSV"), "error");
    } finally {
      setExporting(false);
    }
  }

  if (!canRead) {
    return (
      <Panel className="p-8">
        <EmptyState
          title="Analytics access restricted"
          body="Your current role does not include permission to view store reports and financial analytics."
        />
      </Panel>
    );
  }

  const tabs: Array<{ id: ReportsTab; label: string; icon: typeof BarChart3 }> = [
    { id: "overview", label: "Executive overview", icon: BarChart3 },
    { id: "fashion", label: "Fashion & products", icon: Shirt },
    { id: "customers", label: "Customer & delivery", icon: Truck },
    { id: "dead-stock", label: "Dead stock detector", icon: PackageX },
    { id: "financial-reports", label: "Financial reports", icon: FileSpreadsheet },
  ];

  return (
    <div className="space-y-5">
      {/* Executive Period Bar */}
      <Panel className="p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Date range presets">
            {(
              [
                ["7", "7 days"],
                ["30", "30 days"],
                ["90", "90 days"],
                ["365", "12 months"],
                ["custom", "Custom"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => applyPreset(id)}
                className={`min-h-9 rounded-full px-3.5 text-xs font-semibold transition-colors ${
                  preset === id ? "bg-forest text-ivory" : "bg-ivory text-charcoal hover:bg-sage"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor="rep-from" className="block text-[11px] font-medium text-muted">
                From
              </label>
              <Input
                id="rep-from"
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setPreset("custom");
                  setDateFrom(e.target.value);
                }}
                className="!min-h-9 w-36 text-xs"
              />
            </div>
            <div>
              <label htmlFor="rep-to" className="block text-[11px] font-medium text-muted">
                To
              </label>
              <Input
                id="rep-to"
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setPreset("custom");
                  setDateTo(e.target.value);
                }}
                className="!min-h-9 w-36 text-xs"
              />
            </div>
            {tab === "overview" && (
              <div>
                <label htmlFor="rep-gran" className="block text-[11px] font-medium text-muted">
                  Group by
                </label>
                <Select
                  id="rep-gran"
                  value={granularity}
                  onChange={(e) => setGranularity(e.target.value as AnalyticsGranularity)}
                  className="!min-h-9 w-28 text-xs"
                >
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                </Select>
              </div>
            )}
            <Button variant="outline" size="sm" onClick={() => void loadActiveTab()} disabled={loading}>
              <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden /> Refresh
            </Button>
          </div>
        </div>
      </Panel>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-line pb-2" role="tablist" aria-label="Analytics sections">
        {tabs.map(({ id, label, icon: Icon }) => (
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

      {error && <ErrorState message={error} onRetry={() => void loadActiveTab()} />}

      {/* ================================================= TAB 1: EXECUTIVE OVERVIEW */}
      {tab === "overview" && !error && (
        <div className="space-y-5">
          {loading && !overview ? (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} className="h-24 rounded-2xl" />
              ))}
            </div>
          ) : overview ? (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="rounded-2xl border border-line bg-white p-4">
                  <p className="text-xs font-medium text-muted">Net sales</p>
                  <p className="num mt-1 text-xl font-bold text-forest">
                    {fmtMoney(overview.currency, overview.kpis.netSales)}
                  </p>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <GrowthPill pct={overview.kpis.salesGrowthPct} />
                    <span className="text-[11px] text-muted">{overview.kpis.orderCount} orders</span>
                  </div>
                </div>

                {canSeeProfit ? (
                  <div className="rounded-2xl border border-line bg-white p-4">
                    <p className="text-xs font-medium text-muted">Est. gross profit</p>
                    <p className="num mt-1 text-xl font-bold text-emerald">
                      {fmtMoney(overview.currency, overview.kpis.estimatedGrossProfit)}
                    </p>
                    <p className="mt-1 text-[11px] text-muted">
                      Gross margin {overview.kpis.grossMarginPct?.toFixed(1) ?? 0}% · Gross{" "}
                      {fmtMoney(overview.currency, overview.kpis.grossSales)}
                    </p>
                  </div>
                ) : (
                  <Kpi
                    label="Gross sales"
                    value={fmtMoney(overview.currency, overview.kpis.grossSales)}
                    sub={`Refunds: ${fmtMoney(overview.currency, overview.kpis.returnsAndRefunds)}`}
                  />
                )}

                {canSeeFinance ? (
                  <div className="rounded-2xl border border-line bg-white p-4">
                    <p className="text-xs font-medium text-muted">Operating expenses</p>
                    <p className="num mt-1 text-xl font-bold text-charcoal">
                      {fmtMoney(overview.currency, overview.kpis.operatingExpenses)}
                    </p>
                    <p className="mt-1 text-[11px] text-muted">
                      Prior period: {fmtMoney(overview.currency, overview.kpis.previousOperatingExpenses)}
                    </p>
                  </div>
                ) : (
                  <Kpi
                    label="Payments collected"
                    value={fmtMoney(overview.currency, overview.kpis.collectedPayments)}
                    sub={`Cash: ${fmtMoney(overview.currency, overview.kpis.cashCollected)}`}
                  />
                )}

                {canSeeProfit && canSeeFinance ? (
                  <div className="rounded-2xl border border-line bg-white p-4">
                    <p className="text-xs font-medium text-muted">Est. operating profit</p>
                    <p
                      className={`num mt-1 text-xl font-bold ${
                        (overview.kpis.estimatedOperatingProfit ?? 0) >= 0 ? "text-forest" : "text-danger"
                      }`}
                    >
                      {fmtMoney(overview.currency, overview.kpis.estimatedOperatingProfit)}
                    </p>
                    <p className="mt-1 text-[11px] text-muted">
                      Operating margin {overview.kpis.operatingMarginPct?.toFixed(1) ?? 0}%
                    </p>
                  </div>
                ) : (
                  <Kpi
                    label="Average order value"
                    value={fmtMoney(overview.currency, overview.kpis.averageOrderValue)}
                    sub={`Return rate ${overview.kpis.returnRatePct.toFixed(1)}%`}
                  />
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                <Kpi
                  label="Average order value"
                  value={fmtMoney(overview.currency, overview.kpis.averageOrderValue)}
                  sub={`Return rate ${overview.kpis.returnRatePct.toFixed(1)}%`}
                />
                <Kpi
                  label="Inventory retail value"
                  value={fmtMoney(overview.currency, overview.kpis.inventoryRetailValue)}
                  sub={
                    canSeeProfit && overview.kpis.inventoryCostValue !== undefined
                      ? `Cost ${fmtMoney(overview.currency, overview.kpis.inventoryCostValue)} · ${overview.kpis.inventoryUnitsOnHand} units`
                      : `${overview.kpis.inventoryUnitsOnHand} units on hand`
                  }
                />
                <Kpi
                  label="Customer receivables"
                  value={fmtMoney(overview.currency, overview.kpis.outstandingCustomerBalances)}
                  sub="Unpaid & partial orders"
                />
                <Kpi
                  label="Pending COD"
                  value={fmtMoney(overview.currency, overview.kpis.pendingCodSettlements)}
                  sub="Awaiting courier payout"
                />
                {canSeeFinance ? (
                  <Kpi
                    label="Supplier payables"
                    value={fmtMoney(overview.currency, overview.kpis.outstandingSupplierPayments)}
                    sub="Open supplier invoices"
                  />
                ) : (
                  <Kpi
                    label="Discounts given"
                    value={fmtMoney(overview.currency, overview.kpis.totalDiscounts)}
                    sub="Across selected window"
                  />
                )}
              </div>

              {/* Revenue & Profit Trend Chart */}
              <Panel
                title="Sales & estimated gross profit trend"
                action={<Badge tone="neutral">{formatDisplayLabel(overview.granularity)}</Badge>}
                className="p-4"
              >
                {overview.salesTrend.length === 0 ? (
                  <EmptyState title="No sales recorded in this period" body="Try selecting a wider date range." />
                ) : (
                  <div className="pt-3">
                    <SalesTrendChart
                      data={overview.salesTrend}
                      currency={overview.currency}
                      showProfit={canSeeProfit}
                    />
                  </div>
                )}
              </Panel>

              {/* Channel, Payment, Category & Location Breakdown */}
              <div className="grid gap-4 lg:grid-cols-2">
                <Panel title="Sales by channel">
                  <div className="divide-y divide-line p-4">
                    {overview.salesByChannel.length === 0 ? (
                      <p className="text-xs text-muted">No channel activity in this period.</p>
                    ) : (
                      overview.salesByChannel.map((ch) => (
                        <div key={ch.channel} className="flex items-center justify-between py-2.5 text-sm">
                          <div>
                            <p className="font-medium text-charcoal">{formatDisplayLabel(ch.channel)}</p>
                            <p className="text-xs text-muted">{ch.orders} order(s)</p>
                          </div>
                          <div className="text-right">
                            <p className="num font-semibold text-forest">{fmtMoney(overview.currency, ch.netSales)}</p>
                            <p className="num text-xs text-muted">{ch.sharePct.toFixed(1)}% share</p>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </Panel>

                <Panel title="Payment method distribution">
                  <div className="divide-y divide-line p-4">
                    {overview.paymentDistribution.length === 0 ? (
                      <p className="text-xs text-muted">No payments recorded in this period.</p>
                    ) : (
                      overview.paymentDistribution.map((pm) => (
                        <div key={pm.method} className="flex items-center justify-between py-2.5 text-sm">
                          <div>
                            <p className="font-medium text-charcoal">{formatDisplayLabel(pm.method)}</p>
                            <p className="text-xs text-muted">{pm.count} payment(s)</p>
                          </div>
                          <p className="num font-semibold text-forest">{fmtMoney(overview.currency, pm.amount)}</p>
                        </div>
                      ))
                    )}
                  </div>
                </Panel>

                <Panel title="Category performance">
                  <div className="overflow-x-auto p-4">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-line text-muted">
                        <tr>
                          <th className="py-2 pr-3 font-medium">Category</th>
                          <th className="py-2 pr-3 text-right font-medium">Units</th>
                          <th className="py-2 pr-3 text-right font-medium">Net sales</th>
                          {canSeeProfit && <th className="py-2 text-right font-medium">Est. profit</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {overview.salesByCategory.map((c) => (
                          <tr key={c.category}>
                            <td className="py-2 pr-3 font-medium text-charcoal">{c.category}</td>
                            <td className="num py-2 pr-3 text-right">{c.unitsSold}</td>
                            <td className="num py-2 pr-3 text-right font-semibold">
                              {fmtMoney(overview.currency, c.netSales)}
                            </td>
                            {canSeeProfit && (
                              <td className="num py-2 text-right text-emerald">
                                {fmtMoney(overview.currency, c.estimatedGrossProfit)}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Panel>

                <Panel title="Sales by location">
                  <div className="divide-y divide-line p-4">
                    {overview.salesByLocation.length === 0 ? (
                      <p className="text-xs text-muted">No location sales in this period.</p>
                    ) : (
                      overview.salesByLocation.map((loc) => (
                        <div key={loc.location} className="flex items-center justify-between py-2.5 text-sm">
                          <div>
                            <p className="font-medium text-charcoal">{loc.location}</p>
                            <p className="text-xs text-muted">{loc.orders} order(s)</p>
                          </div>
                          <p className="num font-semibold text-forest">{fmtMoney(overview.currency, loc.netSales)}</p>
                        </div>
                      ))
                    )}
                  </div>
                </Panel>
              </div>

              <p className="rounded-xl border border-line bg-ivory/70 px-4 py-2.5 text-xs text-muted">
                {overview.disclosure}
              </p>
            </>
          ) : null}
        </div>
      )}

      {/* ================================================= TAB 2: FASHION & PRODUCTS */}
      {tab === "fashion" && !error && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted">
              Size, colour, variant velocity, turnover, and return trends across your active catalogue.
            </p>
            {fashion && (
              <Select
                aria-label="Filter by category"
                value={fashionCategoryId}
                onChange={(e) => setFashionCategoryId(e.target.value)}
                className="!min-h-9 w-52 text-xs"
              >
                <option value="">All categories</option>
                {fashion.categoryPerformance
                  .filter((c) => c.categoryId)
                  .map((c) => (
                    <option key={c.categoryId!} value={c.categoryId!}>
                      {c.categoryName}
                    </option>
                  ))}
              </Select>
            )}
          </div>

          {loading && !fashion ? (
            <Skeleton className="h-72 w-full rounded-2xl" />
          ) : fashion ? (
            <>
              <div className="grid gap-4 lg:grid-cols-2">
                <Panel title="Size demand vs current stock" className="p-4">
                  {fashion.sizeDemand.length === 0 ? (
                    <EmptyState title="No size attributes found" body="Add size options to variants to track demand by size." />
                  ) : (
                    <div className="pt-2">
                      <AttributeDemandChart
                        data={fashion.sizeDemand}
                        labelKey="size"
                        currency={fashion.currency}
                      />
                    </div>
                  )}
                </Panel>

                <Panel title="Colour demand vs current stock" className="p-4">
                  {fashion.colourDemand.length === 0 ? (
                    <EmptyState title="No colour attributes found" body="Add colour options to variants to compare colour demand." />
                  ) : (
                    <div className="pt-2">
                      <AttributeDemandChart
                        data={fashion.colourDemand}
                        labelKey="colour"
                        currency={fashion.currency}
                      />
                    </div>
                  )}
                </Panel>
              </div>

              <div className="grid gap-4 lg:grid-cols-3">
                <Panel title="Best-selling products">
                  <div className="space-y-2.5 p-4">
                    {fashion.bestSelling.length === 0 ? (
                      <p className="text-xs text-muted">No recorded product sales in this window.</p>
                    ) : (
                      fashion.bestSelling.slice(0, 5).map((item) => (
                        <ProductHighlightCard
                          key={item.productId}
                          item={item}
                          currency={fashion.currency}
                          canSeeProfit={canSeeProfit}
                        />
                      ))
                    )}
                  </div>
                </Panel>

                {canSeeProfit && (
                  <Panel title="Most profitable products">
                    <div className="space-y-2.5 p-4">
                      {fashion.mostProfitable.length === 0 ? (
                        <p className="text-xs text-muted">No profit data recorded yet.</p>
                      ) : (
                        fashion.mostProfitable.slice(0, 5).map((item) => (
                          <ProductHighlightCard
                            key={item.productId}
                            item={item}
                            currency={fashion.currency}
                            canSeeProfit={canSeeProfit}
                          />
                        ))
                      )}
                    </div>
                  </Panel>
                )}

                <Panel title="Least-selling in-stock products">
                  <div className="space-y-2.5 p-4">
                    {fashion.leastSelling.length === 0 ? (
                      <p className="text-xs text-muted">All active stocked items have healthy movement.</p>
                    ) : (
                      fashion.leastSelling.slice(0, 5).map((item) => (
                        <ProductHighlightCard
                          key={item.productId}
                          item={item}
                          currency={fashion.currency}
                          canSeeProfit={canSeeProfit}
                        />
                      ))
                    )}
                  </div>
                </Panel>
              </div>

              <Panel title="Variant velocity, stock age & return analysis">
                <div className="overflow-x-auto p-4">
                  <table className="w-full min-w-[760px] text-left text-xs">
                    <thead className="border-b border-line text-muted">
                      <tr>
                        <th className="py-2 pr-3 font-medium">Product & variant</th>
                        <th className="py-2 pr-3 font-medium">Size / Colour</th>
                        <th className="py-2 pr-3 text-right font-medium">Sold</th>
                        <th className="py-2 pr-3 text-right font-medium">Return %</th>
                        <th className="py-2 pr-3 text-right font-medium">Velocity/day</th>
                        <th className="py-2 pr-3 text-right font-medium">Available</th>
                        <th className="py-2 pr-3 text-right font-medium">Days cover</th>
                        <th className="py-2 pr-3 text-right font-medium">Stock age</th>
                        <th className="py-2 text-right font-medium">Turnover</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {fashion.variantPerformance.slice(0, 25).map((v) => (
                        <tr key={v.variantId}>
                          <td className="py-2.5 pr-3">
                            <div className="flex items-center gap-2.5">
                              <TenantProductImage
                                src={v.primaryImageUrl}
                                alt={v.productName}
                                className="size-9 shrink-0 rounded-lg object-cover"
                              />
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-charcoal">{v.productName}</p>
                                <p className="truncate text-[11px] text-muted">
                                  {v.variantName} · {v.sku}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 pr-3 text-muted">
                            {[v.size, v.colour].filter(Boolean).join(" · ") || "—"}
                          </td>
                          <td className="num py-2.5 pr-3 text-right font-semibold">{v.unitsSold}</td>
                          <td className="num py-2.5 pr-3 text-right">
                            <Badge tone={v.returnRatePct >= 20 ? "bad" : v.returnRatePct > 0 ? "warn" : "neutral"}>
                              {v.returnRatePct.toFixed(1)}%
                            </Badge>
                          </td>
                          <td className="num py-2.5 pr-3 text-right">{v.salesVelocityPerDay.toFixed(2)}</td>
                          <td className="num py-2.5 pr-3 text-right">{v.available}</td>
                          <td className="num py-2.5 pr-3 text-right">
                            {v.daysOfInventoryRemaining !== null ? `${v.daysOfInventoryRemaining}d` : "—"}
                          </td>
                          <td className="num py-2.5 pr-3 text-right">{v.stockAgeDays}d</td>
                          <td className="num py-2.5 text-right">{v.inventoryTurnover.toFixed(2)}×</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            </>
          ) : null}
        </div>
      )}

      {/* ================================================= TAB 3: CUSTOMERS & DELIVERY */}
      {tab === "customers" && !error && (
        <div className="space-y-5">
          {loading && !custDelivery ? (
            <Skeleton className="h-72 w-full rounded-2xl" />
          ) : custDelivery ? (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Kpi
                  label="Returning customer rate"
                  value={`${custDelivery.customerMetrics.returningCustomerRatePct.toFixed(1)}%`}
                  sub={`${custDelivery.customerMetrics.activeBuyers} active buyers of ${custDelivery.customerMetrics.totalCustomers}`}
                  tone={custDelivery.customerMetrics.returningCustomerRatePct >= 30 ? "good" : undefined}
                />
                <Kpi
                  label="Average lifetime value"
                  value={fmtMoney(custDelivery.currency, custDelivery.customerMetrics.averageLifetimeValue)}
                  sub={`Avg order: ${fmtMoney(custDelivery.currency, custDelivery.customerMetrics.averageCustomerOrderValue)}`}
                />
                <Kpi
                  label="Purchase frequency"
                  value={`${custDelivery.customerMetrics.averagePurchaseFrequency.toFixed(2)}×`}
                  sub="Orders per active buyer"
                />
                <Kpi
                  label="Avg COD settlement"
                  value={
                    custDelivery.deliverySummary.avgCodSettlementHours !== null
                      ? `${custDelivery.deliverySummary.avgCodSettlementHours} hrs`
                      : "No settled COD"
                  }
                  sub={`${custDelivery.deliverySummary.totalShipments} shipment(s) in period`}
                />
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <Panel title="Online vs physical store split" className="p-4">
                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <div className="rounded-xl border border-line bg-ivory/60 p-4">
                      <p className="text-xs text-muted">Physical store (POS)</p>
                      <p className="num mt-1 text-lg font-bold text-forest">
                        {fmtMoney(custDelivery.currency, custDelivery.channelSplit.physicalStore.netSales)}
                      </p>
                      <p className="mt-1 text-xs text-muted">
                        {custDelivery.channelSplit.physicalStore.orders} orders ·{" "}
                        {custDelivery.channelSplit.physicalStore.sharePct.toFixed(1)}%
                      </p>
                    </div>
                    <div className="rounded-xl border border-line bg-sage/40 p-4">
                      <p className="text-xs text-muted">Online channels</p>
                      <p className="num mt-1 text-lg font-bold text-emerald">
                        {fmtMoney(custDelivery.currency, custDelivery.channelSplit.onlineChannels.netSales)}
                      </p>
                      <p className="mt-1 text-xs text-muted">
                        {custDelivery.channelSplit.onlineChannels.orders} orders ·{" "}
                        {custDelivery.channelSplit.onlineChannels.sharePct.toFixed(1)}%
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Badge tone="gold">VIP: {custDelivery.customerMetrics.segmentBreakdown.VIP}</Badge>
                    <Badge tone="good">Returning: {custDelivery.customerMetrics.segmentBreakdown.RETURNING}</Badge>
                    <Badge tone="neutral">New: {custDelivery.customerMetrics.segmentBreakdown.NEW}</Badge>
                    <Badge tone="warn">At risk: {custDelivery.customerMetrics.segmentBreakdown.AT_RISK}</Badge>
                  </div>
                </Panel>

                <Panel title="Monthly orders & active customers" className="p-4">
                  {custDelivery.retentionTrend.length === 0 ? (
                    <EmptyState title="No customer trend yet" body="Customer activity will appear as orders accumulate." />
                  ) : (
                    <div className="pt-2">
                      <RetentionTrendChart data={custDelivery.retentionTrend} />
                    </div>
                  )}
                </Panel>
              </div>

              <Panel title="Courier performance & COD settlement comparison">
                <div className="overflow-x-auto p-4">
                  {custDelivery.courierComparison.length === 0 ? (
                    <EmptyState title="No couriers configured" body="Add courier partners under Delivery to compare performance." />
                  ) : (
                    <table className="w-full min-w-[680px] text-left text-xs">
                      <thead className="border-b border-line text-muted">
                        <tr>
                          <th className="py-2 pr-3 font-medium">Courier</th>
                          <th className="py-2 pr-3 text-right font-medium">Default rate</th>
                          <th className="py-2 pr-3 text-right font-medium">Parcels</th>
                          <th className="py-2 pr-3 text-right font-medium">Delivered</th>
                          <th className="py-2 pr-3 text-right font-medium">Delay %</th>
                          <th className="py-2 pr-3 text-right font-medium">Failed / Returned %</th>
                          <th className="py-2 pr-3 text-right font-medium">Avg COD payout</th>
                          <th className="py-2 text-right font-medium">Pending COD</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {custDelivery.courierComparison.map((c) => (
                          <tr key={c.courierId}>
                            <td className="py-2.5 pr-3 font-semibold text-charcoal">
                              {c.name} <span className="font-normal text-muted">({c.code})</span>
                            </td>
                            <td className="num py-2.5 pr-3 text-right">{fmtMoney(custDelivery.currency, c.defaultRate)}</td>
                            <td className="num py-2.5 pr-3 text-right">{c.totalParcels}</td>
                            <td className="num py-2.5 pr-3 text-right">{c.deliveredCount}</td>
                            <td className="num py-2.5 pr-3 text-right">
                              <Badge tone={c.delayRatePct > 15 ? "warn" : "good"}>{c.delayRatePct.toFixed(1)}%</Badge>
                            </td>
                            <td className="num py-2.5 pr-3 text-right">
                              <Badge tone={c.failedDeliveryRatePct > 15 ? "bad" : "good"}>
                                {c.failedDeliveryRatePct.toFixed(1)}%
                              </Badge>
                            </td>
                            <td className="num py-2.5 pr-3 text-right">
                              {c.avgCodSettlementHours !== null ? `${c.avgCodSettlementHours} hrs` : "—"}
                            </td>
                            <td className="num py-2.5 text-right font-semibold">
                              {fmtMoney(custDelivery.currency, c.pendingCodAmount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </Panel>
            </>
          ) : null}
        </div>
      )}

      {/* ================================================= TAB 4: DEAD STOCK DETECTOR */}
      {tab === "dead-stock" && !error && (
        <div className="space-y-5">
          <Panel className="p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-charcoal">Configurable slow-moving inventory rules</h2>
                <p className="text-xs text-muted">
                  Newly introduced products younger than the threshold are excluded automatically.
                </p>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <div>
                  <label htmlFor="dead-days" className="block text-[11px] font-medium text-muted">
                    Days without sale
                  </label>
                  <Input
                    id="dead-days"
                    type="number"
                    min={7}
                    max={365}
                    value={deadDays}
                    onChange={(e) => setDeadDays(Math.max(7, Number(e.target.value) || 30))}
                    className="!min-h-9 w-28 text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="dead-qty" className="block text-[11px] font-medium text-muted">
                    Min units on hand
                  </label>
                  <Input
                    id="dead-qty"
                    type="number"
                    min={1}
                    max={1000}
                    value={deadMinQty}
                    onChange={(e) => setDeadMinQty(Math.max(1, Number(e.target.value) || 1))}
                    className="!min-h-9 w-28 text-xs"
                  />
                </div>
              </div>
            </div>
          </Panel>

          {loading && !deadStock ? (
            <Skeleton className="h-64 w-full rounded-2xl" />
          ) : deadStock ? (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Kpi
                  label="Slow-moving variants"
                  value={String(deadStock.affectedVariantsCount)}
                  sub={`${deadStock.totalUnitsAffected} units affected`}
                  tone={deadStock.affectedVariantsCount > 0 ? "bad" : "good"}
                />
                {canSeeProfit && (
                  <Kpi
                    label="Capital tied up (cost)"
                    value={fmtMoney(deadStock.currency, deadStock.totalCapitalTiedUp)}
                    sub="Based on unit purchase cost"
                  />
                )}
                <Kpi
                  label="Retail value at risk"
                  value={fmtMoney(deadStock.currency, deadStock.totalRetailValueAtRisk)}
                  sub="At current selling prices"
                />
                <Kpi
                  label="Newly introduced SKUs"
                  value={String(deadStock.newlyIntroducedCount)}
                  sub={`Protected (< ${deadStock.rules.daysThreshold} days old)`}
                />
              </div>

              {deadStock.insufficientHistory && (
                <div className="flex items-start gap-2.5 rounded-2xl border border-line bg-sage/40 p-4 text-xs text-forest">
                  <Layers className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <p>
                    Your store currently has {deadStock.businessHistoryDays} day(s) of recorded order history. Continue
                    selling to build enough history for accurate slow-moving stock classification.
                  </p>
                </div>
              )}

              <Panel title="Slow-moving & unsold stock review">
                {deadStock.items.length === 0 ? (
                  <EmptyState
                    title="No slow-moving stock detected"
                    body={`No active stocked variants have gone ${deadStock.rules.daysThreshold}+ days without a sale.`}
                  />
                ) : (
                  <div className="divide-y divide-line p-4">
                    {deadStock.items.map((item) => (
                      <div key={item.variantId} className="flex flex-col gap-3 py-3.5 md:flex-row md:items-center md:justify-between">
                        <div className="flex items-start gap-3">
                          <TenantProductImage
                            src={item.primaryImageUrl}
                            alt={item.productName}
                            className="size-14 shrink-0 rounded-xl object-cover"
                          />
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-semibold text-charcoal">{item.productName}</p>
                              <Badge tone="warn">{item.inventoryAgeDays}d old</Badge>
                            </div>
                            <p className="text-xs text-muted">
                              {item.variantName} · {item.sku} · {item.categoryName}
                            </p>
                            <p className="mt-1 text-xs text-charcoal">{item.reason}</p>
                            <p className="mt-0.5 text-xs text-emerald">{item.suggestedAction}</p>
                          </div>
                        </div>
                        <div className="shrink-0 text-left md:text-right">
                          <p className="num text-sm font-bold text-forest">{item.onHand} units on hand</p>
                          {canSeeProfit && item.capitalTiedUp !== undefined && (
                            <p className="num text-xs text-danger">
                              Tied up: {fmtMoney(deadStock.currency, item.capitalTiedUp)}
                            </p>
                          )}
                          <p className="num text-xs text-muted">
                            Retail: {fmtMoney(deadStock.currency, item.retailValueAtRisk)}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
            </>
          ) : null}
        </div>
      )}

      {/* ================================================= TAB 5: FINANCIAL REPORTS */}
      {tab === "financial-reports" && !error && (
        <div className="space-y-5">
          <Panel className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="fin-rep-select" className="text-xs font-semibold text-charcoal">
                  Report
                </label>
                <Select
                  id="fin-rep-select"
                  value={reportType}
                  onChange={(e) => setReportType(e.target.value as FinancialReportType)}
                  className="!min-h-10 w-64 text-xs"
                >
                  {visibleReports.map((r) => (
                    <option key={r.type} value={r.type}>
                      {r.label}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-wrap gap-2 print:hidden">
                <Button variant="outline" size="sm" onClick={() => void onExportCsv()} disabled={exporting || loading}>
                  <Download className="size-4" aria-hidden /> {exporting ? "Exporting…" : "Export CSV"}
                </Button>
                <Button variant="outline" size="sm" onClick={() => window.print()}>
                  <Printer className="size-4" aria-hidden /> Print
                </Button>
              </div>
            </div>
          </Panel>

          {loading && !report ? (
            <Skeleton className="h-72 w-full rounded-2xl" />
          ) : report ? (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {Object.entries(report.summary).map(([key, val]) => {
                  const isPct = key.toLowerCase().includes("pct");
                  const isCount = key.toLowerCase().includes("count") || key.toLowerCase().includes("units") || key.toLowerCase().includes("open");
                  return (
                    <Kpi
                      key={key}
                      label={formatDisplayLabel(key.replace(/([A-Z])/g, " $1"))}
                      value={
                        isPct
                          ? `${val.toFixed(1)}%`
                          : isCount
                            ? val.toLocaleString("en-US")
                            : fmtMoney(report.currency, val)
                      }
                    />
                  );
                })}
              </div>

              <Panel
                title={`${report.title} — ${report.businessName}`}
                action={
                  <span className="text-xs text-muted">
                    {fmtDate(report.from)} – {fmtDate(report.to)}
                  </span>
                }
              >
                {report.rows.length === 0 ? (
                  <EmptyState title="No records for this report" body="Adjust the date range or record transactions first." />
                ) : (
                  <div className="overflow-x-auto p-4">
                    <table className="w-full min-w-[640px] text-left text-xs">
                      <thead className="border-b border-line text-muted">
                        <tr>
                          {report.columns.map((col) => (
                            <th key={col} className="py-2 pr-3 font-medium">
                              {COLUMN_LABELS[col] ?? formatDisplayLabel(col)}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {report.rows.slice(0, 100).map((row, idx) => (
                          <tr key={idx}>
                            {report.columns.map((col) => {
                              const v = row[col];
                              if (v === null || v === undefined || v === "") {
                                return (
                                  <td key={col} className="py-2 pr-3 text-muted">
                                    —
                                  </td>
                                );
                              }
                              if (col === "date" || col === "expenseDate" || col === "settledAt" || col === "issueDate" || (col === "dueDate" && v !== "—")) {
                                return (
                                  <td key={col} className="py-2 pr-3 text-muted">
                                    {fmtDate(String(v))}
                                  </td>
                                );
                              }
                              if (col === "channel" || col === "status" || col === "method" || col === "paymentMethod") {
                                return (
                                  <td key={col} className="py-2 pr-3">
                                    <Badge tone="neutral">{formatDisplayLabel(String(v))}</Badge>
                                  </td>
                                );
                              }
                              if (MONEY_COLS.has(col) && typeof v === "number") {
                                return (
                                  <td key={col} className="num py-2 pr-3 font-medium">
                                    {fmtMoney(report.currency, v)}
                                  </td>
                                );
                              }
                              if ((col === "marginPct" || col === "operatingMarginPct") && typeof v === "number") {
                                return (
                                  <td key={col} className="num py-2 pr-3">
                                    {v.toFixed(1)}%
                                  </td>
                                );
                              }
                              return (
                                <td key={col} className="py-2 pr-3 text-charcoal">
                                  {String(v)}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {report.rows.length > 100 && (
                      <p className="mt-3 text-xs text-muted">
                        Showing first 100 of {report.rows.length} rows. Use Export CSV for the complete dataset.
                      </p>
                    )}
                  </div>
                )}
              </Panel>

              <div className="flex items-start gap-2 rounded-xl border border-line bg-ivory/80 px-4 py-2.5 text-xs text-muted">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700" aria-hidden />
                <p>{report.disclosure}</p>
              </div>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
