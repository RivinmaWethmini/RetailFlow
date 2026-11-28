"use client";

import { useMemo, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Channel, Snapshot } from "@/domain/types";
import { channelMix, dailySeries, inventoryTurnover, kpis, paymentStatus, productPerformance, retention } from "@/domain/analytics";
import { businessHealth, healthBand } from "@/domain/health";
import { Counter } from "@/components/ui/motion";
import { cn, lkr, num } from "@/lib/utils";

const RANGES = [7, 14, 30, 60] as const;
const CHANNELS: ("all" | Channel)[] = ["all", "store", "whatsapp", "instagram", "online"];
type Metric = "revenue" | "profit" | "orders";

export function AnalyticsBoard({ snapshot, dark = false }: { snapshot: Snapshot; dark?: boolean }) {
  const [days, setDays] = useState<number>(30);
  const [channel, setChannel] = useState<"all" | Channel>("all");
  const [metric, setMetric] = useState<Metric>("revenue");

  const snap = useMemo<Snapshot>(() => (channel === "all" ? snapshot : { ...snapshot, orders: snapshot.orders.filter((o) => o.channel === channel) }), [snapshot, channel]);
  const k = useMemo(() => kpis(snap, days), [snap, days]);
  const series = useMemo(() => dailySeries(snap.orders, snap.now, days).map((d) => ({ ...d, label: d.date.slice(5) })), [snap, days]);
  const perf = useMemo(() => productPerformance(snap, days).slice(0, 6), [snap, days]);
  const pay = useMemo(() => paymentStatus(snap, days), [snap, days]);
  const ret = useMemo(() => retention(snapshot), [snapshot]);
  const turn = useMemo(() => inventoryTurnover(snap, days), [snap, days]);
  const health = useMemo(() => businessHealth(snapshot), [snapshot]);
  const mix = useMemo(() => channelMix(snapshot, days), [snapshot, days]);

  const ink = dark ? "#F8F7F2" : "#172620";
  const tile = dark ? "border-ivory/15 bg-ivory/[0.04]" : "border-line bg-white";
  const muted = dark ? "text-ivory/60" : "text-muted";
  const chip = (on: boolean) => cn("min-h-11 rounded-full border px-4 text-sm transition-colors", on ? (dark ? "border-champagne bg-champagne text-forest" : "border-forest bg-forest text-ivory") : dark ? "border-ivory/25 text-ivory/80 hover:border-ivory/60" : "border-charcoal/20 hover:border-charcoal/50");

  const payData = [
    { name: "Collected", value: pay.collected, c: "#287D61" },
    { name: "COD pending", value: pay.pendingCod, c: "#D4BB91" },
    { name: "Refunded", value: pay.refunded, c: "#A63D2F" },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div role="group" aria-label="Date range" className="flex flex-wrap gap-1.5">
          {RANGES.map((r) => <button key={r} aria-pressed={days === r} className={chip(days === r)} onClick={() => setDays(r)}>{r} days</button>)}
        </div>
        <div role="group" aria-label="Sales channel" className="hide-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1">
          {CHANNELS.map((c) => <button key={c} aria-pressed={channel === c} className={cn(chip(channel === c), "capitalize")} onClick={() => setChannel(c)}>{c}</button>)}
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-12">
        {/* Trend: wide */}
        <section aria-label="Trend" className={cn("rounded-2xl border p-4 md:p-6 lg:col-span-8", tile)}>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className={cn("text-xs uppercase tracking-widest", muted)}>Net sales · {days} days</p>
              <p className="display-md mt-1"><Counter value={k.revenue} format={(n) => lkr(n)} /></p>
              <p className={cn("num mt-1 text-xs", k.revenueChange >= 0 ? (dark ? "text-sage" : "text-emerald") : "text-danger")}>{k.revenueChange >= 0 ? "▲" : "▼"} {Math.abs(k.revenueChange).toFixed(1)}% vs previous {days} days</p>
            </div>
            <div role="group" aria-label="Chart metric" className="flex gap-1.5">
              {([["revenue", "Revenue"], ["profit", "Gross profit"], ["orders", "Orders"]] as const).map(([m, l]) => <button key={m} aria-pressed={metric === m} className={chip(metric === m)} onClick={() => setMetric(m)}>{l}</button>)}
            </div>
          </div>
          <div className="mt-4 h-56 md:h-72" role="img" aria-label={`${metric} trend over ${days} days`}>
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <AreaChart data={series} margin={{ left: -12, right: 4, top: 8 }}>
                <defs><linearGradient id={`g-${dark}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#287D61" stopOpacity={0.45} /><stop offset="100%" stopColor="#287D61" stopOpacity={0} /></linearGradient></defs>
                <CartesianGrid vertical={false} stroke={ink} strokeOpacity={0.1} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: ink, opacity: 0.6 }} tickLine={false} axisLine={false} minTickGap={24} />
                <YAxis tick={{ fontSize: 11, fill: ink, opacity: 0.6 }} tickLine={false} axisLine={false} tickFormatter={(v) => (metric === "orders" ? String(v) : `${Math.round(v / 1000)}k`)} />
                <Tooltip formatter={(v) => (metric === "orders" ? [num(Number(v)), "Orders"] : [lkr(Number(v)), metric === "revenue" ? "Revenue" : "Gross profit"])} contentStyle={{ borderRadius: 12, border: "1px solid rgba(23,38,32,.12)", fontSize: 12 }} />
                <Area type="monotone" dataKey={metric} stroke={dark ? "#D4BB91" : "#287D61"} strokeWidth={2} fill={`url(#g-${dark})`} animationDuration={700} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Health score */}
        <section aria-label="Business Health Score" className={cn("flex flex-col justify-between rounded-2xl p-5 md:p-6 lg:col-span-4", dark ? "bg-champagne text-forest" : "bg-forest text-ivory")}>
          <p className="text-xs uppercase tracking-widest opacity-70">Business Health Score</p>
          <div className="my-4"><p className="display-xl !text-[clamp(4rem,9vw,6.5rem)]"><Counter value={health.total} /></p><p className="mt-1 text-sm font-medium">{healthBand(health.total)} · out of 100</p></div>
          <ul className="space-y-1.5 text-xs">
            {health.components.map((c) => (
              <li key={c.key} className="flex items-center gap-2"><span className="w-28 shrink-0 opacity-80">{c.label}</span><span className="h-1.5 flex-1 overflow-hidden rounded-full bg-current/20"><span className="block h-full rounded-full bg-current transition-[width] duration-700" style={{ width: `${c.score}%` }} /></span><span className="num w-7 text-right">{c.score}</span></li>
            ))}
          </ul>
        </section>

        {/* KPI strip */}
        {[
          ["Gross profit", <Counter key="a" value={k.grossProfit} format={(n) => lkr(n)} />, `${k.margin.toFixed(1)}% margin`],
          ["Order volume", <Counter key="b" value={k.orders} />, `AOV ${lkr(k.aov)}`],
          ["Customer retention", <Counter key="c" value={ret.rate} format={(n) => `${Math.round(n)}%`} />, `${ret.repeat} of ${ret.buyers} repeat buyers`],
          ["Inventory turnover", <Counter key="d" value={turn} format={(n) => `${n.toFixed(2)}×`} />, `COGS ÷ stock value, ${days}d`],
        ].map(([l, v, s], i) => (
          <div key={i} className={cn("rounded-2xl border p-4 md:p-5 lg:col-span-3", tile)}>
            <p className={cn("text-xs uppercase tracking-widest", muted)}>{l as string}</p>
            <p className="display-md mt-2">{v}</p>
            <p className={cn("num mt-1 text-xs", muted)}>{s as string}</p>
          </div>
        ))}

        {/* Product performance */}
        <section aria-label="Product performance" className={cn("rounded-2xl border p-4 md:p-6 lg:col-span-7", tile)}>
          <h3 className="text-sm font-semibold">Product performance — net revenue</h3>
          <div className="mt-3 h-64" role="img" aria-label="Top products by revenue">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={perf} layout="vertical" margin={{ left: 4, right: 12 }}>
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 11, fill: ink }} tickLine={false} axisLine={false} />
                <Tooltip formatter={(v, _n, p) => [`${lkr(Number(v))} · margin ${(p.payload as { margin: number }).margin.toFixed(0)}%`, "Net revenue"]} contentStyle={{ borderRadius: 12, fontSize: 12 }} cursor={{ fill: "rgba(40,125,97,.08)" }} />
                <Bar dataKey="revenue" radius={[0, 6, 6, 0]} animationDuration={700}>
                  {perf.map((p) => <Cell key={p.id} fill={p.margin < 20 ? "#D4BB91" : "#287D61"} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className={cn("mt-1 text-xs", muted)}>Champagne bars have under 20% gross margin.</p>
        </section>

        {/* Payment status + channel mix */}
        <section aria-label="Payment status" className={cn("rounded-2xl border p-4 md:p-6 lg:col-span-5", tile)}>
          <h3 className="text-sm font-semibold">Payment status</h3>
          <ul className="mt-4 space-y-3">
            {payData.map((p) => {
              const max = Math.max(...payData.map((x) => x.value), 1);
              return (
                <li key={p.name}><div className="flex justify-between text-[13px]"><span>{p.name}</span><span className="num font-medium">{lkr(p.value)}</span></div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-current/10"><div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${(p.value / max) * 100}%`, background: p.c }} /></div></li>
              );
            })}
          </ul>
          <h3 className="mt-6 text-sm font-semibold">Channel mix ({days}d)</h3>
          <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
            {Object.entries(mix).map(([c, m]) => <li key={c} className="flex justify-between"><span className="capitalize">{c}</span><span className="num">{m.orders} orders</span></li>)}
          </ul>
        </section>
      </div>
    </div>
  );
}
