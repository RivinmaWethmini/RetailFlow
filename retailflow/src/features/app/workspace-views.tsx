"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Lock,
  Package,
  Settings,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { Badge, Panel } from "@/components/ui/kit";
import { ButtonLink } from "@/components/ui/button";
import { useAuth } from "@/features/auth/auth-context";
import { formatDisplayLabel } from "@/lib/labels";
import { fmtDateTime } from "@/lib/utils";
import { Kpi } from "./common";
import { posApi, type DashboardSummary } from "./pos-api";

function fmtMoney(currency: string, amount: number): string {
  return `${currency} ${Math.round(amount).toLocaleString()}`;
}

/**
 * Live Business Dashboard for authenticated businesses.
 * Displays real store revenue, orders, stock health, and top sellers — never fictional demo data.
 */
export function WorkspaceOverview() {
  const { session, hasPermission } = useAuth();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const canSeeProfit = hasPermission("reports.profit");
  const tenantId = session?.activeTenant.id;

  useEffect(() => {
    let active = true;
    if (!tenantId) return;
    setLoading(true);
    posApi
      .getDashboardSummary()
      .then((data) => {
        if (active) setSummary(data);
      })
      .catch(() => {
        if (active) setSummary(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tenantId]);

  if (!session) return null;

  const t = session.activeTenant;
  const currency = summary?.currency ?? t.currency;
  const isNewStore = !loading && summary && summary.totalProducts === 0 && summary.totalOrders === 0;

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-line bg-forest p-6 text-ivory">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-widest text-champagne">{t.name}</p>
            <h2 className="display-md mt-2">Welcome back, {session.user.fullName}.</h2>
            <p className="mt-2 max-w-2xl text-sm text-ivory/80">
              {isNewStore
                ? "Your store is ready. Add your first products, set opening stock, and start ringing up sales from Point of Sale."
                : `${t.country} · ${currency} · Signed in as ${session.role.name}. Track daily sales, stock levels, and store performance at a glance.`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {hasPermission("pos.checkout") && (
              <ButtonLink href="/app/pos" variant="champagne" size="sm">
                <ShoppingBag className="size-4" aria-hidden /> Open Point of Sale
              </ButtonLink>
            )}
            {hasPermission("catalog.manage") && (
              <ButtonLink
                href="/app/products"
                variant="outline"
                size="sm"
                className="border-ivory/35 text-ivory hover:border-ivory hover:bg-ivory/10"
              >
                <Package className="size-4" aria-hidden /> Manage products
              </ButtonLink>
            )}
            {hasPermission("reports.read") && (
              <>
                <ButtonLink
                  href="/app/reports"
                  variant="outline"
                  size="sm"
                  className="border-ivory/35 text-ivory hover:border-ivory hover:bg-ivory/10"
                >
                  <TrendingUp className="size-4" aria-hidden /> Analytics & reports
                </ButtonLink>
                <ButtonLink
                  href="/app/ai"
                  variant="outline"
                  size="sm"
                  className="border-ivory/35 text-ivory hover:border-ivory hover:bg-ivory/10"
                >
                  <Sparkles className="size-4" aria-hidden /> Business intelligence
                </ButtonLink>
              </>
            )}
            <ButtonLink
              href="/app/settings"
              variant="outline"
              size="sm"
              className="border-ivory/35 text-ivory hover:border-ivory hover:bg-ivory/10"
            >
              <Settings className="size-4" aria-hidden /> Settings
            </ButtonLink>
          </div>
        </div>
      </div>

      {/* Live Store Metrics */}
      <div className={`grid grid-cols-2 gap-3 ${canSeeProfit ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
        <Kpi
          label="Today's sales"
          value={fmtMoney(currency, summary?.todaySales ?? 0)}
          sub={`${summary?.todayOrders ?? 0} order(s) today`}
          tone={(summary?.todaySales ?? 0) > 0 ? "good" : undefined}
        />
        <Kpi
          label="Net sales"
          value={fmtMoney(currency, summary?.netSales ?? 0)}
          sub={`${summary?.totalOrders ?? 0} total order(s)`}
        />
        <Kpi
          label="Cash collected"
          value={fmtMoney(currency, summary?.cashCollected ?? 0)}
          sub={`Card & bank: ${fmtMoney(currency, summary?.cardAndBankCollected ?? 0)}`}
        />
        {canSeeProfit && (
          <Kpi
            label="Estimated gross profit"
            value={fmtMoney(currency, summary?.estimatedGrossProfit ?? 0)}
            sub={
              (summary?.returnedSales ?? 0) > 0
                ? `Returns: ${fmtMoney(currency, summary?.returnedSales ?? 0)}`
                : "Based on recorded selling & buying prices"
            }
            tone={(summary?.estimatedGrossProfit ?? 0) > 0 ? "good" : undefined}
          />
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          label="Products & variants"
          value={`${summary?.totalProducts ?? 0} / ${summary?.activeVariants ?? 0}`}
          sub={`${summary?.totalUnitsOnHand ?? 0} units currently in stock`}
        />
        <Kpi
          label="Low-stock items"
          value={summary?.lowStockCount ?? 0}
          sub={(summary?.lowStockCount ?? 0) > 0 ? "Needs restock attention" : "All stock levels healthy"}
          tone={(summary?.lowStockCount ?? 0) > 0 ? "bad" : "good"}
        />
        <Kpi
          label="Returned sales"
          value={fmtMoney(currency, summary?.returnedSales ?? 0)}
          sub="Total customer refunds"
        />
        <Kpi
          label="Suppliers"
          value={summary?.totalSuppliers ?? 0}
          sub="Active store vendors"
        />
      </div>

      {summary?.dailyTrend && summary.dailyTrend.length > 0 && (
        <Panel title="Recent sales trend">
          <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4 lg:grid-cols-7">
            {(() => {
              const maxSales = Math.max(...summary.dailyTrend.map((d) => d.sales), 1);
              return summary.dailyTrend.map((day) => {
                const pct = Math.max(12, Math.round((day.sales / maxSales) * 100));
                return (
                  <div key={day.date} className="flex flex-col justify-end rounded-xl border border-line bg-ivory/50 p-3">
                    <div className="mb-2 flex h-16 items-end">
                      <div
                        className="w-full rounded-md bg-emerald/85 transition-all"
                        style={{ height: `${pct}%` }}
                        aria-hidden
                      />
                    </div>
                    <p className="num text-xs font-semibold text-forest">{fmtMoney(currency, day.sales)}</p>
                    <p className="text-[11px] text-muted">
                      {day.date.slice(5)} · {day.orders} sale{day.orders === 1 ? "" : "s"}
                    </p>
                  </div>
                );
              });
            })()}
          </div>
        </Panel>
      )}

      {/* Quick Start Checklist for brand new businesses OR Live Activity Panels */}
      {isNewStore ? (
        <Panel title="Get your store up and running">
          <ul className="divide-y divide-line p-4 text-sm">
            <li className="flex items-start gap-3 py-3 first:pt-0">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald" aria-hidden />
              <div>
                <p className="font-medium">1. Add your first products &amp; photos</p>
                <p className="text-xs text-muted">
                  Upload real photos, set selling prices, add sizes or colours, and enter opening stock.
                </p>
                <Link href="/app/products" className="mt-1 inline-block text-xs font-semibold text-emerald underline">
                  Add products →
                </Link>
              </div>
            </li>
            <li className="flex items-start gap-3 py-3">
              <Sparkles className="mt-0.5 size-4 shrink-0 text-emerald" aria-hidden />
              <div>
                <p className="font-medium">2. Add your suppliers (optional)</p>
                <p className="text-xs text-muted">Keep vendor contacts, lead times, and restock history organized.</p>
                <Link href="/app/suppliers" className="mt-1 inline-block text-xs font-semibold text-emerald underline">
                  Manage suppliers →
                </Link>
              </div>
            </li>
            <li className="flex items-start gap-3 py-3 last:pb-0">
              <ShoppingBag className="mt-0.5 size-4 shrink-0 text-emerald" aria-hidden />
              <div>
                <p className="font-medium">3. Open a cashier shift &amp; make your first sale</p>
                <p className="text-xs text-muted">
                  Ring up items with barcode scanning, split payments, and printable invoices or QR receipts.
                </p>
                <Link href="/app/pos" className="mt-1 inline-block text-xs font-semibold text-emerald underline">
                  Open Point of Sale →
                </Link>
              </div>
            </li>
          </ul>
        </Panel>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel
            title="Recent transactions"
            action={
              <Link href="/app/orders" className="text-xs font-semibold text-emerald hover:underline">
                View all orders →
              </Link>
            }
          >
            {!summary || summary.recentTransactions.length === 0 ? (
              <div className="p-8 text-center text-sm text-muted">No sales recorded yet.</div>
            ) : (
              <ul className="divide-y divide-line">
                {summary.recentTransactions.map((tx) => (
                  <li key={tx.id} className="flex items-center justify-between gap-3 px-4 py-3 text-xs">
                    <div>
                      <p className="font-mono font-semibold text-forest">{tx.invoiceNumber}</p>
                      <p className="text-muted">
                        {tx.customerName ?? "Walk-in customer"} · {fmtDateTime(tx.createdAt)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="num font-semibold text-charcoal">{fmtMoney(currency, tx.grandTotal)}</p>
                      <Badge tone={tx.status === "COMPLETED" ? "good" : "warn"}>{formatDisplayLabel(tx.status)}</Badge>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            title="Top-selling products"
            action={
              (summary?.lowStockCount ?? 0) > 0 ? (
                <Link
                  href="/app/inventory"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-danger hover:underline"
                >
                  <AlertTriangle className="size-3.5" aria-hidden /> {summary?.lowStockCount} low stock
                </Link>
              ) : (
                <Link href="/app/products" className="text-xs font-semibold text-emerald hover:underline">
                  View catalog →
                </Link>
              )
            }
          >
            {!summary || summary.topSellingProducts.length === 0 ? (
              <div className="p-8 text-center text-sm text-muted">
                Top-selling products will appear here once sales are completed.
              </div>
            ) : (
              <ul className="divide-y divide-line">
                {summary.topSellingProducts.map((item, idx) => (
                  <li key={idx} className="flex items-center justify-between gap-3 px-4 py-3 text-xs">
                    <div className="flex items-center gap-2.5">
                      <span className="grid size-6 place-items-center rounded-full bg-sage text-[11px] font-semibold text-forest">
                        {idx + 1}
                      </span>
                      <div>
                        <p className="font-medium text-charcoal">{item.productName}</p>
                        <p className="text-muted">{item.unitsSold} unit(s) sold</p>
                      </div>
                    </div>
                    <span className="num inline-flex items-center gap-1 font-semibold text-forest">
                      <TrendingUp className="size-3.5 text-emerald" aria-hidden />
                      {fmtMoney(currency, item.revenue)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}

/**
 * Access guard and clean commercial empty state for optional modules not yet activated.
 */
export function WorkspaceModulePlaceholder({
  title,
  description,
  requiredPermission,
  demoPath,
}: {
  title: string;
  description: string;
  phase?: "Phase 3.3" | "Phase 3.4" | "Phase 4";
  requiredPermission?: string;
  demoPath: string;
}) {
  const { session, hasPermission } = useAuth();
  if (!session) return null;

  const allowed = !requiredPermission || hasPermission(requiredPermission);

  if (!allowed) {
    return (
      <Panel>
        <div role="alert" className="flex flex-col items-center gap-3 px-6 py-16 text-center">
          <span className="grid size-12 place-items-center rounded-full bg-[#f0d6d1] text-danger">
            <ShieldAlert className="size-6" aria-hidden />
          </span>
          <Badge tone="bad">Access restricted</Badge>
          <h2 className="font-display text-2xl">Permission required</h2>
          <p className="max-w-md text-sm text-muted">
            Your current role (<strong className="text-charcoal">{session.role.name}</strong>) in{" "}
            <strong className="text-charcoal">{session.activeTenant.name}</strong> does not have access to{" "}
            {title.toLowerCase()}. Contact your store owner to update your role permissions.
          </p>
          <ButtonLink href="/app/settings" variant="outline" size="sm">
            View my account settings
          </ButtonLink>
        </div>
      </Panel>
    );
  }

  return (
    <Panel>
      <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
        <span className="grid size-12 place-items-center rounded-full bg-sage text-forest">
          <Lock className="size-5" aria-hidden />
        </span>
        <Badge tone="gold">Coming soon</Badge>
        <h2 className="font-display text-2xl">{title}</h2>
        <p className="max-w-lg text-sm leading-relaxed text-muted">{description}</p>
        <div className="mt-2 flex flex-wrap justify-center gap-3">
          <ButtonLink href="/app/pos" variant="primary" size="sm">
            Open Point of Sale
          </ButtonLink>
          <ButtonLink href={demoPath} variant="outline" size="sm">
            Explore interactive preview <ArrowUpRight className="size-4" aria-hidden />
          </ButtonLink>
        </div>
      </div>
    </Panel>
  );
}
