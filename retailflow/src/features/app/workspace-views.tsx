"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CheckCircle2, Lock, Settings, ShieldAlert, Sparkles } from "lucide-react";
import { Badge, Panel } from "@/components/ui/kit";
import { Button, ButtonLink } from "@/components/ui/button";
import { useAuth } from "@/features/auth/auth-context";
import { Kpi } from "./common";
import { catalogApi, type WorkspaceInventorySummary } from "./catalog-api";

/**
 * Authenticated Overview for real tenants (Phase 3.2 + 3.3).
 * Fetches live PostgreSQL catalog/inventory metrics; NEVER displays fictional demo records.
 */
export function WorkspaceOverview() {
  const { session, hasPermission } = useAuth();
  const [summary, setSummary] = useState<WorkspaceInventorySummary | null>(null);

  useEffect(() => {
    let active = true;
    if (!session || !hasPermission("inventory.read")) return;
    catalogApi
      .getSummary()
      .then((data) => {
        if (active) setSummary(data);
      })
      .catch(() => {
        if (active) setSummary(null);
      });
    return () => {
      active = false;
    };
  }, [session?.activeTenant.id, session, hasPermission]);

  if (!session) return null;

  const t = session.activeTenant;

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-line bg-forest p-6 text-ivory">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-widest text-champagne">Authenticated business workspace</p>
            <h2 className="display-md mt-2">Welcome, {session.user.fullName}.</h2>
            <p className="mt-2 max-w-2xl text-sm text-ivory/75">
              You are signed into <strong className="text-ivory">{t.name}</strong> ({t.category} · {t.country} · {t.currency} · {t.timezone}) as{" "}
              <strong className="text-champagne">{session.role.name}</strong>. All records here are live PostgreSQL data isolated by Row-Level Security — zero fictional demo data is mixed into your account.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <ButtonLink href="/app/products" variant="champagne" size="sm">
              Manage catalog
            </ButtonLink>
            <ButtonLink href="/app/settings" variant="outline" size="sm" className="border-ivory/35 text-ivory hover:border-ivory hover:bg-ivory/10">
              <Settings className="size-4" aria-hidden /> Settings
            </ButtonLink>
            <ButtonLink href="/demo/app" variant="outline" size="sm" className="border-ivory/35 text-ivory hover:border-ivory hover:bg-ivory/10">
              Sample demo <ArrowUpRight className="size-4" aria-hidden />
            </ButtonLink>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={`Net sales (${t.currency})`} value={`${t.currency} 0`} sub="POS checkout arrives in Phase 3.4" />
        <Kpi
          label="Products & SKUs"
          value={`${summary?.totalProducts ?? 0} / ${summary?.activeVariants ?? 0}`}
          sub={`${summary?.totalUnitsOnHand ?? 0} units across ${summary?.totalLocations ?? 1} location(s)`}
        />
        <Kpi
          label="Suppliers & Alerts"
          value={summary?.totalSuppliers ?? 0}
          sub={
            (summary?.lowStockCount ?? 0) > 0
              ? `${summary?.lowStockCount} low-stock SKU alert(s)`
              : "All tracked SKUs healthy"
          }
          tone={(summary?.lowStockCount ?? 0) > 0 ? "bad" : "good"}
        />
        <Kpi label="Granted permissions" value={session.permissions.length} sub={`Role: ${session.role.name}`} tone="good" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Workspace setup checklist">
          <ul className="divide-y divide-line p-4 text-sm">
            <li className="flex items-start gap-3 py-3 first:pt-0">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald" aria-hidden />
              <div>
                <p className="font-medium">Isolated tenant workspace created</p>
                <p className="text-xs text-muted">Slug: <code className="font-mono">{t.slug}</code> · Currency: {t.currency} · Time zone: {t.timezone}</p>
              </div>
            </li>
            <li className="flex items-start gap-3 py-3">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald" aria-hidden />
              <div>
                <p className="font-medium">Product Catalog, Suppliers &amp; Inventory Ledger active</p>
                <p className="text-xs text-muted">Create products, variants, suppliers, stock receipts, and track low-stock reorder recommendations.</p>
                <div className="mt-1.5 flex flex-wrap gap-3 text-xs font-semibold text-emerald">
                  <Link href="/app/products" className="underline">Products →</Link>
                  <Link href="/app/inventory" className="underline">Inventory →</Link>
                  <Link href="/app/suppliers" className="underline">Suppliers →</Link>
                </div>
              </div>
            </li>
            <li className="flex items-start gap-3 py-3 last:pb-0">
              <Sparkles className="mt-0.5 size-4 shrink-0 text-emerald" aria-hidden />
              <div className="flex-1">
                <p className="font-medium">Review business &amp; security settings</p>
                <p className="text-xs text-muted">
                  {hasPermission("settings.manage")
                    ? "Configure tax rate, low-stock threshold, active sessions, and audit logs."
                    : "Update your profile, change password, or review your active sessions."}
                </p>
                <Link href="/app/settings" className="mt-1.5 inline-block text-xs font-semibold text-emerald underline">
                  Go to Settings →
                </Link>
              </div>
            </li>
          </ul>
        </Panel>

        <Panel title="Module rollout status">
          <ul className="divide-y divide-line p-4 text-sm">
            <li className="flex items-center justify-between gap-2 py-2.5 first:pt-0">
              <span>Authentication, Tenant Isolation &amp; RBAC</span>
              <Badge tone="good">Live (Phase 3.2)</Badge>
            </li>
            <li className="flex items-center justify-between gap-2 py-2.5">
              <span>Product Catalog, Variants, Inventory &amp; Suppliers</span>
              <Badge tone="good">Live (Phase 3.3)</Badge>
            </li>
            <li className="flex items-center justify-between gap-2 py-2.5">
              <span>POS Checkout, Orders, Delivery &amp; Finance</span>
              <Badge tone="gold">Phase 3.4</Badge>
            </li>
            <li className="flex items-center justify-between gap-2 py-2.5 last:pb-0">
              <span>Interactive Sample Sandbox (Fictional Data)</span>
              <Link href="/demo/app" className="text-xs font-semibold text-emerald underline">
                Open /demo/app
              </Link>
            </li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}

/**
 * Clean, honest authenticated empty state for modules whose backend CRUD APIs
 * are scheduled for Phase 3.3 / 3.4. Enforces RBAC UX messaging alongside backend guards.
 */
export function WorkspaceModulePlaceholder({
  title,
  description,
  phase,
  requiredPermission,
  demoPath,
}: {
  title: string;
  description: string;
  phase: "Phase 3.3" | "Phase 3.4" | "Phase 4";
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
            <strong className="text-charcoal">{session.activeTenant.name}</strong> does not include{" "}
            <code className="rounded bg-charcoal/6 px-1.5 py-0.5 text-xs">{requiredPermission}</code>. Access to {title.toLowerCase()} is enforced on the server.
          </p>
          <ButtonLink href="/app/settings" variant="outline" size="sm">
            View my permissions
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
        <Badge tone="gold">Awaiting {phase} API</Badge>
        <h2 className="font-display text-2xl">No {title.toLowerCase()} records yet</h2>
        <p className="max-w-lg text-sm leading-relaxed text-muted">
          {description} To prevent mixing fictional sample data into{" "}
          <strong className="text-charcoal">{session.activeTenant.name}</strong>, local mutations are disabled here until the {phase} backend endpoints are connected.
        </p>
        <div className="mt-2 flex flex-wrap justify-center gap-3">
          <Button disabled variant="primary" size="sm">
            Create record (available in {phase})
          </Button>
          <ButtonLink href={demoPath} variant="outline" size="sm">
            Preview in Public Demo Sandbox <ArrowUpRight className="size-4" aria-hidden />
          </ButtonLink>
        </div>
      </div>
    </Panel>
  );
}
