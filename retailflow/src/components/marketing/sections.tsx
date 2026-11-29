"use client";

import { useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowDown, ArrowUpRight, Check } from "lucide-react";
import { Reveal, TextReveal } from "@/components/ui/motion";
import { ButtonLink, Button } from "@/components/ui/button";
import { Accordion, Tabs, TabList, Tab, TabPanel } from "@/components/ui/tabs";
import { Field, Input, Select, Skeleton, Textarea } from "@/components/ui/kit";
import { Pos } from "@/features/pos/pos";
import { demoSnapshot } from "@/lib/demo-snapshot";
import { cn, lkr } from "@/lib/utils";
import { toast } from "@/components/ui/toast";

const loadingBox = () => <Skeleton className="h-72 w-full rounded-2xl" />;
const AnalyticsBoard = dynamic(() => import("@/features/intelligence/analytics-board").then((m) => m.AnalyticsBoard), { ssr: false, loading: loadingBox });
const OfflineDemo = dynamic(() => import("@/features/offline/offline-demo").then((m) => m.OfflineDemo), { ssr: false, loading: loadingBox });
const HealthPanel = dynamic(() => import("@/features/intelligence/panels").then((m) => m.HealthPanel), { ssr: false, loading: loadingBox });
const LeakPanel = dynamic(() => import("@/features/intelligence/panels").then((m) => m.LeakPanel), { ssr: false, loading: loadingBox });
const ForecastPanel = dynamic(() => import("@/features/intelligence/panels").then((m) => m.ForecastPanel), { ssr: false, loading: loadingBox });
const WhatIfPanel = dynamic(() => import("@/features/intelligence/panels").then((m) => m.WhatIfPanel), { ssr: false, loading: loadingBox });
const CodPanel = dynamic(() => import("@/features/intelligence/panels").then((m) => m.CodPanel), { ssr: false, loading: loadingBox });
const BriefingPanel = dynamic(() => import("@/features/intelligence/panels").then((m) => m.BriefingPanel), { ssr: false, loading: loadingBox });
const AssistantPanel = dynamic(() => import("@/features/intelligence/panels").then((m) => m.AssistantPanel), { ssr: false, loading: loadingBox });

/* ---------------------------------------------------------------- Hero */
export function Hero() {
  return (
    <section className="relative overflow-hidden pb-10 pt-10 md:pt-20">
      <div className="container-rf">
        <p className="eyebrow">Intelligent Business Suite</p>
        <TextReveal as="h1" text={"Clarity in every\nbusiness decision."} className="display-xl mt-5 max-w-5xl" />
        <div className="mt-8 grid gap-8 md:mt-12 md:grid-cols-[1fr_auto] md:items-end">
          <p className="lede">Velnora is premium intelligent business management software connecting your counter, stock, customers, orders and deliveries in one calm workspace. Every sale, every customer, every decision — connected.</p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <ButtonLink href="#pos-demo" size="lg"><ArrowDown className="size-4" aria-hidden /> Try the interactive demo</ButtonLink>
            <ButtonLink href="/features" variant="outline" size="lg">Explore Velnora</ButtonLink>
          </div>
        </div>
      </div>
      <div id="pos-demo" className="container-rf mt-12 scroll-mt-24 md:mt-20">
        <Reveal>
          <div className="rounded-[1.75rem] border border-line bg-sage/50 p-2.5 md:p-4">
            <div className="flex items-center justify-between px-2 pb-3 pt-1 text-xs text-muted">
              <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-emerald" /> Live POS · fictional products · nothing leaves your browser</span>
              <span className="hidden sm:inline">Prices in LKR · tax configurable</span>
            </div>
            <div className="rounded-2xl bg-ivory p-3 md:p-5"><Pos mode="demo" /></div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------- Problems */
const PROBLEMS = [
  ["Orders scattered across WhatsApp and Instagram", "A customer messages at 9pm, another comments on a post. By morning nobody knows which order is real, paid or packed."],
  ["Unexpected stock shortages", "The dress that sold three times online was already gone from the shelf. Now you are apologising instead of selling."],
  ["Missing COD payments", "Parcels are delivered, but the courier’s settlement is short — or never arrives. Without a reconciliation you won’t notice."],
  ["Manual invoices", "Typing the same details into a template, again and again, is how mistakes and late invoices happen."],
  ["Untracked expenses", "Packaging, ads, transport. Small costs that quietly turn a good month into an average one."],
  ["Low-margin products", "Your best seller might also be your least profitable — and a discount can turn it into a loss."],
  ["Poor visibility into performance", "Decisions made on a feeling, not on numbers that are one tap away."],
];
export function Problems() {
  return (
    <section className="section-y">
      <div className="container-rf grid gap-12 lg:grid-cols-[1fr_1.7fr] lg:gap-20">
        <div className="lg:sticky lg:top-28 lg:self-start">
          <p className="eyebrow">The problem</p>
          <TextReveal text={"Retail is hard.\nYour tools\nshouldn’t be."} className="display-lg mt-4" />
        </div>
        <ol className="border-t border-line">
          {PROBLEMS.map(([t, d], i) => (
            <Reveal as="li" key={t} className="group grid grid-cols-[3rem_1fr] gap-4 border-b border-line py-7 md:grid-cols-[5rem_1fr] md:py-9">
              <span className="num font-display text-3xl font-light text-emerald md:text-5xl">{String(i + 1).padStart(2, "0")}</span>
              <div className="transition-transform duration-500 group-hover:translate-x-2"><h3 className="font-display text-xl leading-snug tracking-tight md:text-3xl">{t}</h3><p className="mt-2 max-w-xl text-[15px] text-muted">{d}</p></div>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------ Analytics */
export function AnalyticsSection() {
  return (
    <section className="section-y bg-sage/45">
      <div className="container-rf">
        <p className="eyebrow">Analytics</p>
        <TextReveal text={"See the business\nin one glance."} className="display-lg mt-4" />
        <p className="lede mt-6">Seeded illustrative data, real calculations. Change the range or the channel and every tile recomputes.</p>
        <div className="mt-10"><AnalyticsBoard snapshot={demoSnapshot} /></div>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------- Offline */
export function OfflineSection() {
  return (
    <section className="on-dark section-y bg-charcoal text-ivory">
      <div className="container-rf">
        <p className="eyebrow !text-champagne">Offline-first</p>
        <TextReveal text={"The internet drops.\nThe till doesn’t."} className="display-lg mt-4" />
        <p className="lede mt-6 !text-ivory/70">Switch connectivity off, ring up a sale, and watch it wait safely on the device. Switch back and sync — duplicates are ignored.</p>
        <div className="mt-10"><OfflineDemo dark /></div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------- AI */
export function Intelligence() {
  return (
    <section className="section-y">
      <div className="container-rf">
        <p className="eyebrow">Smart features</p>
        <TextReveal text={"Intelligence that\nshows its working."} className="display-lg mt-4" />
        <p className="lede mt-6">No black boxes. Every score, alert and forecast below exposes the formula behind it — computed on seeded demo data.</p>
        <Tabs defaultValue="health" className="mt-10">
          <TabList label="Smart features" className="-mx-1 px-1">
            {[["health", "Health Score"], ["leaks", "Profit Leaks"], ["forecast", "Predictive Stock"], ["whatif", "What-If"], ["cod", "COD Reconciliation"], ["briefing", "Daily Briefing"], ["assistant", "Velnora Intelligence"]].map(([v, l]) => <Tab key={v} value={v}>{l}</Tab>)}
          </TabList>
          <div className="mt-6">
            <TabPanel value="health" className="outline-none"><HealthPanel snapshot={demoSnapshot} /></TabPanel>
            <TabPanel value="leaks" className="outline-none"><LeakPanel snapshot={demoSnapshot} /></TabPanel>
            <TabPanel value="forecast" className="outline-none"><ForecastPanel snapshot={demoSnapshot} /></TabPanel>
            <TabPanel value="whatif" className="outline-none"><WhatIfPanel /></TabPanel>
            <TabPanel value="cod" className="outline-none"><CodPanel snapshot={demoSnapshot} /></TabPanel>
            <TabPanel value="briefing" className="outline-none"><BriefingPanel snapshot={demoSnapshot} /></TabPanel>
            <TabPanel value="assistant" className="outline-none"><div className="mx-auto max-w-2xl"><AssistantPanel snapshot={demoSnapshot} /></div></TabPanel>
          </div>
        </Tabs>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------- Pricing */
const TIERS = [
  { name: "Starter", price: 4900, blurb: "For a single shop getting off paper.", feats: ["1 location, 2 users", "POS with variants and receipts", "Inventory and low-stock alerts", "Customers and orders", "Basic reports"] },
  { name: "Business", price: 12900, blurb: "For growing stores and social sellers.", feats: ["Up to 3 locations, 8 users", "Everything in Starter", "Social order inbox and delivery tracking", "COD reconciliation", "Expenses and gross-profit view"], featured: true },
  { name: "Professional", price: 24900, blurb: "For multi-branch operations.", feats: ["Unlimited locations, 25 users", "Everything in Business", "Business Health Score and Profit Leak Detector", "Predictive stock and What-If simulator", "Priority onboarding"] },
];
export function Pricing() {
  const [annual, setAnnual] = useState(false);
  return (
    <section className="section-y" id="pricing">
      <div className="container-rf">
        <p className="eyebrow">Proposed pricing</p>
        <TextReveal text={"Simple tiers.\nNo surprises."} className="display-lg mt-4" />
        <p className="lede mt-6">Proposed pricing for planning purposes — not final and not yet billable. Annual view shows twelve months at the same rate; no discount is assumed.</p>
        <div role="group" aria-label="Billing period" className="mt-8 inline-flex rounded-full border border-line bg-white p-1">
          {[["Monthly", false], ["Annual", true]].map(([l, v]) => <button key={String(l)} aria-pressed={annual === v} onClick={() => setAnnual(v as boolean)} className={cn("min-h-11 rounded-full px-6 text-sm font-medium transition-colors", annual === v ? "bg-forest text-ivory" : "hover:bg-charcoal/6")}>{l as string}</button>)}
        </div>
        <div className="mt-10 grid divide-y divide-line border-y border-line lg:grid-cols-3 lg:divide-x lg:divide-y-0">
          {TIERS.map((t) => (
            <div key={t.name} className={cn("flex flex-col p-6 md:p-10", t.featured && "bg-forest text-ivory")}>
              <h3 className="font-display text-3xl">{t.name}</h3>
              <p className={cn("mt-2 text-sm", t.featured ? "text-ivory/70" : "text-muted")}>{t.blurb}</p>
              <p className="mt-8"><span className="num font-display text-5xl tracking-tight">{lkr(annual ? t.price * 12 : t.price)}</span><span className={cn("ml-1 text-sm", t.featured ? "text-ivory/60" : "text-muted")}>/{annual ? "year" : "month"}</span></p>
              <ul className="mt-8 flex-1 space-y-3 text-sm">{t.feats.map((f) => <li key={f} className="flex gap-3"><Check className={cn("mt-0.5 size-4 shrink-0", t.featured ? "text-champagne" : "text-emerald")} aria-hidden />{f}</li>)}</ul>
              <ButtonLink href="/register" variant={t.featured ? "champagne" : "outline"} size="lg" className="mt-10">Start Free Trial</ButtonLink>
            </div>
          ))}
        </div>
        <p className="mt-4 text-xs text-muted">Excludes applicable taxes. Features per tier are proposed and may change.</p>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ FAQ */
export const FAQS = [
  { q: "Is this a finished product?", a: "No. Velnora is currently an interactive front-end prototype with a foundational multi-tenant backend in active development. Demo screens run in your browser on fictional data." },
  { q: "Does it really connect to WhatsApp and Instagram?", a: "Not yet. The social order inbox uses mock data and manual entry. No Meta or WhatsApp API integration is active, and we won’t claim otherwise until one is built and reviewed." },
  { q: "How does the offline mode work?", a: "The prototype stores demo transactions in IndexedDB and syncs them against a simulated, in-browser server using idempotency keys. It demonstrates the pattern, not production-grade sync." },
  { q: "Are the Velnora Intelligence features real predictions?", a: "The Business Health Score, Profit Leak Detector and stock forecast are transparent formulas, and Velnora Intelligence answers from deterministic calculations. No language model is connected yet." },
  { q: "Does it support Sinhala?", a: "The interface and Velnora Intelligence prototype include Sinhala text with appropriate font fallbacks. Full localisation of every screen is still to come." },
  { q: "Is my information stored when I submit a form?", a: "Demo forms save to this browser’s local storage only. Nothing is transmitted to a server, and we clearly say so next to each form." },
];
export function Faq() {
  return (
    <section className="section-y bg-sage/45">
      <div className="container-rf grid gap-12 lg:grid-cols-[1fr_1.8fr]">
        <div><p className="eyebrow">Questions</p><TextReveal text={"Honest\nanswers."} className="display-lg mt-4" /></div>
        <Accordion items={FAQS} />
      </div>
    </section>
  );
}

/* ----------------------------------------------------------- Inquiry form */
const schema = z.object({
  name: z.string().trim().min(2, "Please enter your name").max(80),
  email: z.string().trim().email("Enter a valid email address"),
  type: z.enum(["retail", "clothing", "online", "other"]),
  message: z.string().trim().min(10, "Tell us a little more (10+ characters)").max(1000),
  consent: z.literal(true, { error: "Please confirm" }),
});
type FormValues = z.infer<typeof schema>;

export function InquiryForm({ id = "inquiry" }: { id?: string }) {
  const [done, setDone] = useState(false);
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { type: "clothing" } });
  const onSubmit = handleSubmit(async (v) => {
    try {
      const key = "velnora-inquiries-v1";
      const legacy = JSON.parse(localStorage.getItem("retailflow-inquiries-v1") ?? "[]");
      const current = JSON.parse(localStorage.getItem(key) ?? "[]");
      const all = current.length ? current : legacy;
      all.push({ name: v.name, email: v.email, type: v.type, message: v.message, at: new Date().toISOString() });
      localStorage.setItem(key, JSON.stringify(all.slice(-20)));
      setDone(true); reset(); toast("Saved locally in this browser", "info");
    } catch { toast("Could not save locally (storage blocked)", "error"); }
  });
  return (
    <form id={id} onSubmit={onSubmit} noValidate className="space-y-4 rounded-2xl border border-line bg-white p-5 md:p-8">
      <div role="note" className="rounded-xl bg-sage/60 p-3 text-xs leading-relaxed text-forest"><strong>Demo form — local only.</strong> Your answers are saved to this browser’s local storage and are <strong>not transmitted</strong> to any server or to the Velnora team.</div>
      {done && <p role="status" className="rounded-xl bg-forest p-3 text-sm text-ivory">Thanks — your message was stored locally in this browser.</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Your name" error={errors.name?.message}>{(f) => <Input {...f} autoComplete="name" {...register("name")} />}</Field>
        <Field label="Email" error={errors.email?.message}>{(f) => <Input {...f} type="email" autoComplete="email" inputMode="email" {...register("email")} />}</Field>
      </div>
      <Field label="Type of business">{(f) => <Select {...f} {...register("type")}><option value="clothing">Clothing store</option><option value="retail">Retail shop</option><option value="online">Online seller</option><option value="other">Other</option></Select>}</Field>
      <Field label="How can we help?" error={errors.message?.message}>{(f) => <Textarea {...f} {...register("message")} />}</Field>
      <div><label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" className="mt-1 size-5 accent-emerald" {...register("consent")} /> I understand this demo form stores my message locally only.</label>{errors.consent && <p role="alert" className="text-xs text-danger">{errors.consent.message}</p>}</div>
      <Button type="submit" size="lg" disabled={isSubmitting} className="w-full sm:w-auto">Send message</Button>
    </form>
  );
}

export function ConversionSection() {
  return (
    <section className="on-dark section-y bg-forest text-ivory">
      <div className="container-rf grid gap-12 lg:grid-cols-2">
        <div>
          <p className="eyebrow !text-champagne">Get started</p>
          <TextReveal text={"Ready to run it\nwith Velnora?"} className="display-lg mt-4" />
          <p className="lede mt-6 !text-ivory/70">Tell us about your shop. Sinhala and English welcome.</p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row"><ButtonLink href="/register" variant="champagne" size="lg">Start Free Trial</ButtonLink><ButtonLink href="/demo/app" variant="outline" size="lg" className="border-ivory/40 text-ivory hover:bg-ivory/10 hover:border-ivory">Open demo dashboard <ArrowUpRight className="size-4" aria-hidden /></ButtonLink></div>
          <p className="mt-8 text-sm text-ivory/60">Contact details are placeholders in this prototype: <Link href="/contact" className="underline">contact page</Link>.</p>
        </div>
        <div className="text-charcoal"><InquiryForm /></div>
      </div>
    </section>
  );
}
