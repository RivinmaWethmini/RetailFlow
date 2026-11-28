"use client";

import { useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { CheckCheck, ExternalLink, RotateCcw } from "lucide-react";
import { useAppStore } from "@/store/retail";
import { cn } from "@/lib/utils";
import { Badge, Field, Input, Panel, Select, Skeleton } from "@/components/ui/kit";
import { Button } from "@/components/ui/button";
import { Tabs, TabList, Tab, TabPanel } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { ConfirmDialog } from "./common";
import { useNotifications, useSnapshot } from "./hooks";

const loadingBox = () => <Skeleton className="h-72 w-full rounded-2xl" />;
const AnalyticsBoard = dynamic(() => import("@/features/intelligence/analytics-board").then((m) => m.AnalyticsBoard), { ssr: false, loading: loadingBox });
const HealthPanel = dynamic(() => import("@/features/intelligence/panels").then((m) => m.HealthPanel), { ssr: false, loading: loadingBox });
const LeakPanel = dynamic(() => import("@/features/intelligence/panels").then((m) => m.LeakPanel), { ssr: false, loading: loadingBox });
const ForecastPanel = dynamic(() => import("@/features/intelligence/panels").then((m) => m.ForecastPanel), { ssr: false, loading: loadingBox });
const WhatIfPanel = dynamic(() => import("@/features/intelligence/panels").then((m) => m.WhatIfPanel), { ssr: false, loading: loadingBox });
const CodPanel = dynamic(() => import("@/features/intelligence/panels").then((m) => m.CodPanel), { ssr: false, loading: loadingBox });
const AssistantPanel = dynamic(() => import("@/features/intelligence/panels").then((m) => m.AssistantPanel), { ssr: false, loading: loadingBox });
const BriefingPanel = dynamic(() => import("@/features/intelligence/panels").then((m) => m.BriefingPanel), { ssr: false, loading: loadingBox });
const OfflineDemo = dynamic(() => import("@/features/offline/offline-demo").then((m) => m.OfflineDemo), { ssr: false, loading: loadingBox });

/* -------------------------------------------------------------- Reports */
export function Reports() {
  const snap = useSnapshot();
  return (
    <div className="space-y-4">
      <div role="note" className="rounded-2xl border border-line bg-champagne/25 px-4 py-3 text-xs text-forest">
        <strong>Interactive business reports.</strong> Figures update live whenever you complete a POS sale, create an order or adjust inventory. Gross profit figures are estimates based on product unit costs, not audited accounting statements.
      </div>
      <AnalyticsBoard snapshot={snap} />
    </div>
  );
}

/* ------------------------------------------------------ AI Intelligence */
export function AiIntelligence() {
  const snap = useSnapshot();
  return (
    <Tabs defaultValue="health" className="space-y-4">
      <TabList label="Intelligence modules" className="-mx-1 px-1">
        <Tab value="health">Health Score</Tab>
        <Tab value="leaks">Profit Leaks</Tab>
        <Tab value="forecast">Predictive Stock</Tab>
        <Tab value="whatif">What-If Simulator</Tab>
        <Tab value="cod">COD Reconciliation</Tab>
        <Tab value="assistant">Velnora Intelligence</Tab>
        <Tab value="briefing">Daily Briefing</Tab>
        <Tab value="offline">Offline Sync</Tab>
      </TabList>
      <TabPanel value="health" className="outline-none"><HealthPanel snapshot={snap} /></TabPanel>
      <TabPanel value="leaks" className="outline-none"><LeakPanel snapshot={snap} /></TabPanel>
      <TabPanel value="forecast" className="outline-none"><ForecastPanel snapshot={snap} /></TabPanel>
      <TabPanel value="whatif" className="outline-none"><WhatIfPanel /></TabPanel>
      <TabPanel value="cod" className="outline-none"><CodPanel snapshot={snap} /></TabPanel>
      <TabPanel value="assistant" className="outline-none"><div className="max-w-2xl"><AssistantPanel snapshot={snap} /></div></TabPanel>
      <TabPanel value="briefing" className="outline-none"><BriefingPanel snapshot={snap} /></TabPanel>
      <TabPanel value="offline" className="outline-none"><OfflineDemo /></TabPanel>
    </Tabs>
  );
}

/* -------------------------------------------------------- Notifications */
export function Notifications() {
  const snap = useSnapshot();
  const notes = useNotifications(snap);
  const read = useAppStore((s) => s.readNotifications);
  const markRead = useAppStore((s) => s.markRead);
  const markAllRead = useAppStore((s) => s.markAllRead);
  const [filter, setFilter] = useState<"all" | "unread">("all");

  const list = notes.filter((n) => filter === "all" || !read.includes(n.id));
  const unreadCount = notes.filter((n) => !read.includes(n.id)).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Notification filter" className="flex gap-1.5">
          {([["all", `All (${notes.length})`], ["unread", `Unread (${unreadCount})`]] as const).map(([k, l]) => (
            <button key={k} aria-pressed={filter === k} onClick={() => setFilter(k)} className={cn("min-h-11 rounded-full border px-4 text-sm", filter === k ? "border-forest bg-forest text-ivory" : "border-charcoal/20 bg-white")}>
              {l}
            </button>
          ))}
        </div>
        <Button variant="outline" size="sm" disabled={unreadCount === 0} onClick={() => { markAllRead(notes.map((n) => n.id)); toast("All notifications marked as read", "info"); }}>
          <CheckCheck className="size-4" aria-hidden /> Mark all read
        </Button>
      </div>
      <Panel>
        <ul className="divide-y divide-line">
          {list.length === 0 && <li className="p-10 text-center text-sm text-muted">No notifications to show.</li>}
          {list.map((n) => {
            const isRead = read.includes(n.id);
            return (
              <li key={n.id} className={cn("flex flex-wrap items-center justify-between gap-3 p-4", isRead && "opacity-60")}>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <Badge tone={n.tone === "bad" ? "bad" : n.tone === "warn" ? "warn" : "gold"}>{n.tone === "bad" ? "Urgent" : n.tone === "warn" ? "Check" : "New"}</Badge>
                    <p className="text-sm font-semibold">{n.title}</p>
                  </div>
                  <p className="text-xs text-muted">{n.body}</p>
                </div>
                <div className="flex items-center gap-2">
                  {!isRead && <Button size="sm" variant="ghost" onClick={() => markRead(n.id)}>Mark read</Button>}
                  <Link href={n.href} onClick={() => markRead(n.id)} className="inline-flex min-h-9 items-center rounded-full border border-charcoal/20 px-3 text-xs font-medium hover:border-emerald">Open</Link>
                </div>
              </li>
            );
          })}
        </ul>
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------- Settings */
export function SettingsView() {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const reset = useAppStore((s) => s.reset);
  const [name, setName] = useState(settings.businessName);
  const [taxRate, setTaxRate] = useState(String(settings.taxRate));
  const [taxLabel, setTaxLabel] = useState(settings.taxLabel);
  const [low, setLow] = useState(String(settings.lowStockThreshold));
  const [lang, setLang] = useState(settings.lang);
  const [confirmReset, setConfirmReset] = useState(false);

  function save(e: React.FormEvent) {
    e.preventDefault();
    const rate = Number(taxRate);
    const thr = parseInt(low, 10);
    if (!name.trim()) return toast("Business name is required", "error");
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) return toast("Tax rate must be between 0 and 100", "error");
    if (!Number.isInteger(thr) || thr < 0) return toast("Low stock threshold must be ≥ 0", "error");
    updateSettings({ businessName: name.trim(), taxRate: rate, taxLabel: taxLabel.trim() || "Tax", lowStockThreshold: thr, lang });
    toast("Settings saved to this browser");
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Store preferences">
        <form onSubmit={save} className="space-y-4 p-5">
          <Field label="Business display name">{(f) => <Input {...f} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Default tax rate (%)">{(f) => <Input {...f} type="number" min={0} max={100} step="0.1" value={taxRate} onChange={(e) => setTaxRate(e.target.value)} />}</Field>
            <Field label="Tax label">{(f) => <Input {...f} value={taxLabel} onChange={(e) => setTaxLabel(e.target.value)} />}</Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Low stock warning threshold">{(f) => <Input {...f} type="number" min={0} value={low} onChange={(e) => setLow(e.target.value)} />}</Field>
            <Field label="Preferred assistant language">{(f) => <Select {...f} value={lang} onChange={(e) => setLang(e.target.value as "en" | "si")}><option value="en">English</option><option value="si">සිංහල (Sinhala)</option></Select>}</Field>
          </div>
          <Button type="submit">Save preferences</Button>
        </form>
      </Panel>

      <div className="space-y-4">
        <Panel title="Hardware & secondary screens">
          <div className="space-y-3 p-5 text-sm">
            <p className="text-muted">Launch the customer-facing POS display in a second window or tab. Cart totals and payment confirmation sync locally via <code className="rounded bg-sage/60 px-1.5 py-0.5 text-xs">BroadcastChannel</code>.</p>
            <a href="/display" target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-full border border-charcoal/25 px-5 text-sm font-medium hover:border-emerald">
              Open customer display <ExternalLink className="size-4" aria-hidden />
            </a>
          </div>
        </Panel>

        <Panel title="Demo data & PWA prototype">
          <div className="space-y-3 p-5 text-sm">
            <p className="text-muted">All dashboard state is stored locally in <code className="rounded bg-sage/60 px-1.5 py-0.5 text-xs">localStorage</code> and IndexedDB. Resetting restores the deterministic 60-day seeded dataset.</p>
            <Button variant="danger" onClick={() => setConfirmReset(true)}><RotateCcw className="size-4" aria-hidden /> Reset all demo data</Button>
          </div>
        </Panel>
      </div>

      <ConfirmDialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title="Reset all demo data?"
        body="This clears any sales, orders, products and settings you added in this browser and restores the initial seeded dataset."
        confirmLabel="Reset data"
        danger
        onConfirm={() => { reset(); toast("Demo dataset restored"); }}
      />
    </div>
  );
}
