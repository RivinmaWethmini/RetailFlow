"use client";

import { useMemo, useState } from "react";
import { ChevronDown, Send, Sparkles } from "lucide-react";
import type { Snapshot } from "@/domain/types";
import { businessHealth, DEFAULT_WEIGHTS, healthBand, type HealthKey } from "@/domain/health";
import { detectLeaks } from "@/domain/leaks";
import { buildForecasts } from "@/domain/forecast";
import { simulate, type SimInputs } from "@/domain/simulator";
import { reconcileCod } from "@/domain/cod";
import { answerQuestion, type Answer, type Lang } from "@/domain/assistant";
import { dailyBriefing } from "@/domain/briefing";
import { cn, fmtDate, lkr, num } from "@/lib/utils";
import { Badge, Panel, Slider } from "@/components/ui/kit";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { Counter } from "@/components/ui/motion";

/* ---------------------------------------------------------------- Health */
export function HealthPanel({ snapshot }: { snapshot: Snapshot }) {
  const [weights, setWeights] = useState({ ...DEFAULT_WEIGHTS });
  const h = useMemo(() => businessHealth(snapshot, weights), [snapshot, weights]);
  const [open, setOpen] = useState<HealthKey | null>("cash");
  return (
    <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
      <div className="rounded-2xl bg-forest p-6 text-ivory">
        <p className="text-xs uppercase tracking-widest text-ivory/60">Business Health Score</p>
        <p className="display-xl mt-2 !text-[6rem]"><Counter value={h.total} /></p>
        <p className="mt-1 font-medium text-champagne">{healthBand(h.total)}</p>
        <p className="mt-4 text-xs leading-relaxed text-ivory/70">Weighted average of six deterministic component scores. It is a transparent formula over demo data — not an AI prediction.</p>
        <div className="mt-5 space-y-3 border-t border-ivory/15 pt-4">
          <p className="text-xs uppercase tracking-widest text-ivory/60">Configure weights</p>
          {h.components.map((c) => (
            <div key={c.key} className="on-dark"><Slider label={c.label} min={0} max={40} value={weights[c.key]} onChange={(v) => setWeights((w) => ({ ...w, [c.key]: v }))} format={(n) => `${n}`} /></div>
          ))}
        </div>
      </div>
      <ul className="space-y-2">
        {h.components.map((c) => (
          <li key={c.key} className="rounded-2xl border border-line bg-white">
            <button aria-expanded={open === c.key} onClick={() => setOpen(open === c.key ? null : c.key)} className="flex min-h-16 w-full items-center gap-4 px-4 py-3 text-left md:px-5">
              <span className="num grid size-12 shrink-0 place-items-center rounded-full bg-sage font-display text-xl text-forest">{c.score}</span>
              <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{c.label}</span><span className="block text-xs text-muted">{c.value} · weight {c.weight}</span></span>
              <ChevronDown className={cn("size-4 transition-transform", open === c.key && "rotate-180")} aria-hidden />
            </button>
            {open === c.key && (
              <div className="grid gap-4 border-t border-line px-4 py-4 text-[13px] md:grid-cols-2 md:px-5">
                <div><p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">Contributing factors</p><ul className="list-disc space-y-1 pl-4">{c.factors.map((f) => <li key={f}>{f}</li>)}</ul></div>
                <div><p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">Suggested actions</p><ul className="list-disc space-y-1 pl-4">{c.actions.map((f) => <li key={f}>{f}</li>)}</ul></div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ----------------------------------------------------------------- Leaks */
export function LeakPanel({ snapshot }: { snapshot: Snapshot }) {
  const leaks = useMemo(() => detectLeaks(snapshot), [snapshot]);
  const total = leaks.reduce((a, l) => a + l.amount, 0);
  const [open, setOpen] = useState<string | null>(leaks[0]?.id ?? null);
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">Estimated leakage across six patterns (60-day window): <strong className="num text-charcoal">{lkr(total)}</strong>. Expand any insight to see the exact calculation.</p>
      <ul className="divide-y divide-line rounded-2xl border border-line bg-white">
        {leaks.map((l) => (
          <li key={l.id}>
            <button aria-expanded={open === l.id} onClick={() => setOpen(open === l.id ? null : l.id)} className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left md:px-5">
              <Badge tone={l.severity === "high" ? "bad" : l.severity === "medium" ? "warn" : "neutral"}>{l.severity}</Badge>
              <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{l.title}</span><span className="block truncate text-xs text-muted">{l.summary}</span></span>
              <span className="num text-sm font-semibold">{lkr(l.amount)}</span>
              <ChevronDown className={cn("size-4 shrink-0 transition-transform", open === l.id && "rotate-180")} aria-hidden />
            </button>
            {open === l.id && (
              <div className="border-t border-line bg-ivory px-4 py-4 md:px-5">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted">Calculation</p>
                <ol className="num space-y-1 text-[13px]">{l.calculation.map((c, i) => <li key={i} className="font-mono text-xs leading-relaxed">{c}</li>)}</ol>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* -------------------------------------------------------------- Forecast */
export function ForecastPanel({ snapshot }: { snapshot: Snapshot }) {
  const [cover, setCover] = useState(21);
  const rows = useMemo(() => buildForecasts(snapshot, 30, cover), [snapshot, cover]);
  const risky = rows.filter((r) => r.status !== "ok");
  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-line bg-white p-4 md:p-5">
        <p className="text-sm font-semibold">Phase 1 transparent baseline — not a machine-learning model</p>
        <p className="num mt-1 font-mono text-xs leading-relaxed text-muted">avg = mean(daily units, 30d) · safety = 1.65 × σ × √lead · reorder point = avg × lead + safety · qty = avg × (lead + cover) + safety − stock</p>
        <div className="mt-4 max-w-sm"><Slider label="Cover days to order for" min={7} max={60} value={cover} onChange={setCover} format={(n) => `${n} days`} /></div>
        <p className="mt-3 text-xs text-muted">Later forecasting models must beat this baseline on held-out historical data before replacing it.</p>
      </div>
      <Panel title={`${risky.length} variants need attention`}>
        <DataTable rows={rows} rowKey={(r) => r.variant.id} pageSize={8}
          searchText={(r) => `${r.product.name} ${r.variant.size} ${r.variant.color}`}
          columns={[
            { key: "p", header: "Product", primary: true, sort: (r) => r.product.name, cell: (r) => <span>{r.product.name} <span className="text-muted">· {r.variant.color}/{r.variant.size}</span></span> },
            { key: "s", header: "Stock", align: "right", sort: (r) => r.variant.stock, cell: (r) => r.variant.stock },
            { key: "a", header: "Avg/day", align: "right", sort: (r) => r.avgDaily, cell: (r) => r.avgDaily.toFixed(2) },
            { key: "c", header: "Days cover", align: "right", sort: (r) => r.daysCover ?? 999, cell: (r) => r.daysCover?.toFixed(1) ?? "∞" },
            { key: "o", header: "Stockout", sort: (r) => r.stockoutDate ?? "9", cell: (r) => (r.stockoutDate ? fmtDate(r.stockoutDate) : "—") },
            { key: "l", header: "Lead", align: "right", cell: (r) => `${r.leadTimeDays}d` },
            { key: "ss", header: "Safety", align: "right", cell: (r) => r.safetyStock },
            { key: "q", header: "Reorder qty", align: "right", sort: (r) => r.recommendedQty, cell: (r) => <strong>{r.recommendedQty}</strong> },
            { key: "st", header: "Status", sort: (r) => r.status, cell: (r) => <Badge tone={r.status === "critical" ? "bad" : r.status === "reorder" ? "warn" : "good"}>{r.status}</Badge> },
          ]} />
      </Panel>
    </div>
  );
}

/* --------------------------------------------------------------- What-if */
const BASE: SimInputs = { price: 6900, cost: 3400, discountPct: 0, units: 120, deliveryPerUnit: 380, campaignCost: 25000, returnPct: 4 };
export function WhatIfPanel({ initial }: { initial?: Partial<SimInputs> }) {
  const [i, setI] = useState<SimInputs>({ ...BASE, ...initial });
  const set = (k: keyof SimInputs) => (v: number) => setI((s) => ({ ...s, [k]: v }));
  const base = simulate(BASE);
  const r = simulate(i);
  const d = (a: number, b: number) => a - b;
  const rows: [string, string, string][] = [
    ["Projected revenue", lkr(r.revenue), lkr(d(r.revenue, base.revenue))],
    ["Gross profit", lkr(r.grossProfit), lkr(d(r.grossProfit, base.grossProfit))],
    ["Estimated contribution", lkr(r.contribution), lkr(d(r.contribution, base.contribution))],
    ["Gross margin", `${r.marginPct.toFixed(1)}%`, `${d(r.marginPct, base.marginPct).toFixed(1)} pts`],
    ["Break-even units", r.breakEvenUnits === null ? "Not reachable" : num(r.breakEvenUnits), r.breakEvenUnits !== null && base.breakEvenUnits !== null ? `${r.breakEvenUnits - base.breakEvenUnits}` : "—"],
  ];
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-5 rounded-2xl border border-line bg-white p-5">
        <Slider label="Selling price" min={1000} max={20000} step={100} value={i.price} onChange={set("price")} format={lkr} />
        <Slider label="Product cost" min={500} max={15000} step={100} value={i.cost} onChange={set("cost")} format={lkr} />
        <Slider label="Discount" min={0} max={60} value={i.discountPct} onChange={set("discountPct")} format={(n) => `${n}%`} />
        <Slider label="Expected sales quantity" min={10} max={1000} step={10} value={i.units} onChange={set("units")} />
        <Slider label="Delivery expense per unit" min={0} max={1000} step={10} value={i.deliveryPerUnit} onChange={set("deliveryPerUnit")} format={lkr} />
        <Slider label="Campaign cost" min={0} max={200000} step={1000} value={i.campaignCost} onChange={set("campaignCost")} format={lkr} />
        <Slider label="Return assumption" min={0} max={40} value={i.returnPct} onChange={set("returnPct")} format={(n) => `${n}%`} />
        <Button variant="ghost" size="sm" onClick={() => setI({ ...BASE, ...initial })}>Reset to baseline</Button>
      </div>
      <div className="space-y-3">
        <div className="rounded-2xl bg-forest p-5 text-ivory">
          <p className="text-xs uppercase tracking-widest text-ivory/60">Scenario — not a guaranteed prediction</p>
          <table className="num mt-3 w-full text-sm">
            <caption className="sr-only">Scenario results compared with baseline</caption>
            <thead><tr className="text-left text-[11px] uppercase tracking-wider text-ivory/55"><th className="py-1 font-medium">Metric</th><th className="py-1 text-right font-medium">Scenario</th><th className="py-1 text-right font-medium">vs baseline</th></tr></thead>
            <tbody>{rows.map(([a, b, c]) => <tr key={a} className="border-t border-ivory/15"><td className="py-2.5">{a}</td><td className="py-2.5 text-right font-semibold">{b}</td><td className="py-2.5 text-right text-champagne">{c}</td></tr>)}</tbody>
          </table>
        </div>
        <div className="rounded-2xl border border-line bg-white p-5 text-xs leading-relaxed text-muted">
          <p className="mb-1 font-semibold text-charcoal">Assumptions (all visible)</p>
          <ul className="list-disc space-y-0.5 pl-4">
            <li>Net price = price × (1 − discount); kept units = quantity × (1 − return rate).</li>
            <li>Returned units are refunded in full and restocked at cost; no revenue or COGS is booked.</li>
            <li>Delivery cost applies to every dispatched unit, including returns.</li>
            <li>Campaign cost is a fixed one-off spend; no demand elasticity is modelled — quantity is your input.</li>
            <li>Baseline: LKR 6,900 price, LKR 3,400 cost, no discount, 120 units, 4% returns.</li>
          </ul>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------- COD */
export function CodPanel({ snapshot }: { snapshot: Snapshot }) {
  const r = useMemo(() => reconcileCod(snapshot.deliveries, snapshot.settlements), [snapshot]);
  const [f, setF] = useState<"all" | "matched" | "missing" | "partial" | "duplicate">("all");
  const rows = r.rows.filter((x) => f === "all" || x.status === f);
  const tone = { matched: "good", missing: "bad", partial: "warn", duplicate: "gold" } as const;
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">Compares delivered COD parcels with <strong>illustrative</strong> courier settlement records, matched by tracking number. No courier integration is active.</p>
      <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-1.5">
        {(["all", "matched", "missing", "partial", "duplicate"] as const).map((s) => (
          <button key={s} aria-pressed={f === s} onClick={() => setF(s)} className={cn("min-h-11 rounded-full border px-4 text-sm capitalize", f === s ? "border-forest bg-forest text-ivory" : "border-charcoal/20")}>{s} {s !== "all" && <span className="num ml-1 opacity-70">{r.counts[s]}</span>}</button>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2 text-center text-xs">
        <div className="rounded-xl bg-white p-3 border border-line"><p className="text-muted">Missing</p><p className="num text-base font-semibold">{lkr(r.missingAmount)}</p></div>
        <div className="rounded-xl bg-white p-3 border border-line"><p className="text-muted">Short-paid</p><p className="num text-base font-semibold">{lkr(r.shortfall)}</p></div>
        <div className="rounded-xl bg-white p-3 border border-line"><p className="text-muted">Duplicate excess</p><p className="num text-base font-semibold">{lkr(r.duplicateExcess)}</p></div>
      </div>
      <Panel>
        <DataTable rows={rows} rowKey={(x) => x.deliveryId} searchText={(x) => `${x.tracking} ${x.courier}`}
          columns={[
            { key: "t", header: "Tracking", primary: true, sort: (x) => x.tracking, cell: (x) => <span className="font-mono text-xs">{x.tracking}</span> },
            { key: "c", header: "Courier", sort: (x) => x.courier, cell: (x) => x.courier },
            { key: "e", header: "Expected", align: "right", sort: (x) => x.expected, cell: (x) => lkr(x.expected) },
            { key: "r", header: "Received", align: "right", sort: (x) => x.received, cell: (x) => lkr(x.received) },
            { key: "d", header: "Difference", align: "right", sort: (x) => x.difference, cell: (x) => (x.difference === 0 ? "—" : lkr(x.difference)) },
            { key: "s", header: "Status", sort: (x) => x.status, cell: (x) => <Badge tone={tone[x.status]}>{x.status}</Badge> },
          ]} />
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------- Assistant */
const SUGGEST: Record<Lang, string[]> = {
  en: ["How were sales this week?", "What is my profit?", "Which products need restocking?", "How is customer retention?", "Any delivery problems?", "Top selling products?"],
  si: ["මෙම සතියේ විකුණුම් කෙසේද?", "මගේ ලාභය කීයද?", "තොග තත්ත්වය කෙසේද?", "පාරිභෝගික නැවත මිලදී ගැනීම්?", "බෙදාහැරීම් ගැටලු තිබේද?", "හොඳම භාණ්ඩ මොනවාද?"],
};
export function AssistantPanel({ snapshot, compact = false }: { snapshot: Snapshot; compact?: boolean }) {
  const [lang, setLang] = useState<Lang>("en");
  const [text, setText] = useState("");
  const [log, setLog] = useState<{ q: string; a: Answer }[]>([]);
  const ask = (q: string) => { if (!q.trim()) return; setLog((l) => [...l, { q, a: answerQuestion(q, snapshot, lang) }]); setText(""); };
  return (
    <div className="flex flex-col rounded-2xl border border-line bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <span className="flex items-center gap-2 text-sm font-semibold"><Sparkles className="size-4 text-emerald" aria-hidden /> Velnora Intelligence <Badge tone="gold">Simulated · demo data</Badge></span>
        <div role="group" aria-label="Language" className="flex gap-1">
          {(["en", "si"] as const).map((l) => <button key={l} aria-pressed={lang === l} onClick={() => setLang(l)} className={cn("min-h-11 rounded-full px-4 text-sm", lang === l ? "bg-forest text-ivory" : "hover:bg-charcoal/7")}>{l === "en" ? "English" : "සිංහල"}</button>)}
        </div>
      </div>
      <div className={cn("space-y-4 overflow-y-auto p-4", compact ? "h-64" : "h-80")} role="log" aria-live="polite" aria-label="Conversation">
        {log.length === 0 && <p className="text-sm text-muted">{lang === "en" ? "Ask about sales, profit, stock, customers, delivery or products. Answers are computed deterministically from the demo data — there is no language model in Phase 1." : "විකුණුම්, ලාභ, තොග, පාරිභෝගික, බෙදාහැරීම් හෝ භාණ්ඩ ගැන අසන්න. පිළිතුරු demo දත්ත වලින් ගණනය කෙරේ."}</p>}
        {log.map((m, i) => (
          <div key={i} className="space-y-2">
            <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-forest px-3.5 py-2 text-sm text-ivory">{m.q}</p>
            <div className="max-w-[92%] rounded-2xl rounded-bl-sm bg-sage/60 px-3.5 py-2.5 text-sm">
              <p>{m.a.text}</p>
              <details className="mt-1.5 text-xs text-muted"><summary className="min-h-8 cursor-pointer py-1">How this was calculated</summary><ul className="list-disc pl-4">{m.a.basis.map((b) => <li key={b}>{b}</li>)}</ul></details>
            </div>
          </div>
        ))}
      </div>
      <div className="hide-scrollbar flex gap-1.5 overflow-x-auto border-t border-line px-3 py-2">
        {SUGGEST[lang].map((s) => <button key={s} onClick={() => ask(s)} className="min-h-11 shrink-0 rounded-full border border-charcoal/20 px-3.5 text-[13px] hover:border-emerald">{s}</button>)}
      </div>
      <form className="flex gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
        <input aria-label="Ask a question" value={text} onChange={(e) => setText(e.target.value)} placeholder={lang === "en" ? "Ask about your business…" : "ප්‍රශ්නයක් අසන්න…"} className="min-h-11 min-w-0 flex-1 rounded-full border border-charcoal/20 px-4 text-base md:text-sm" />
        <Button type="submit" size="icon" aria-label="Send question"><Send className="size-4" /></Button>
      </form>
    </div>
  );
}

/* -------------------------------------------------------------- Briefing */
export function BriefingPanel({ snapshot }: { snapshot: Snapshot }) {
  const b = useMemo(() => dailyBriefing(snapshot), [snapshot]);
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="rounded-2xl bg-forest p-6 text-ivory lg:col-span-1">
        <p className="text-xs uppercase tracking-widest text-ivory/60">Daily briefing · {b.today}</p>
        <p className="display-md mt-3"><Counter value={b.sales} format={(n) => lkr(n)} /></p>
        <p className="text-sm text-ivory/70">from {b.orderCount} orders today</p>
        <dl className="num mt-5 space-y-2 border-t border-ivory/15 pt-4 text-sm">
          <div className="flex justify-between"><dt className="text-ivory/70">Unresolved deliveries</dt><dd>{b.stuckDeliveries}</dd></div>
          <div className="flex justify-between"><dt className="text-ivory/70">Stock alerts</dt><dd>{b.stockAlerts}</dd></div>
          <div className="flex justify-between"><dt className="text-ivory/70">Outstanding payments</dt><dd>{lkr(b.outstanding)}</dd></div>
        </dl>
      </div>
      <div className="rounded-2xl border border-line bg-white p-5">
        <h3 className="text-sm font-semibold">Best performers (7 days)</h3>
        <ol className="mt-3 space-y-2 text-[13px]">{b.topProducts.map((p, i) => <li key={p.id} className="flex justify-between gap-2"><span>{i + 1}. {p.name}</span><span className="num text-muted">{lkr(p.revenue)} · {p.margin.toFixed(0)}%</span></li>)}</ol>
      </div>
      <div className="rounded-2xl border border-line bg-white p-5">
        <h3 className="text-sm font-semibold">Recommended actions</h3>
        <ul className="mt-3 space-y-3 text-[13px]">{b.actions.map((a) => <li key={a.text}><p className="font-medium">{a.text}</p><p className="text-xs text-muted">Why: {a.why}</p></li>)}</ul>
      </div>
    </div>
  );
}
