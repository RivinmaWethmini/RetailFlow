"use client";

import { useEffect, useState } from "react";
import { Mark } from "@/components/ui/wordmark";
import { lkr } from "@/lib/utils";

interface Msg { stage: "idle" | "shopping" | "paid"; items: { name: string; size: string; color: string; qty: number; price: number }[]; totals: { subtotal: number; discount: number; tax: number; total: number }; taxRate: number; business: string; receipt?: string }

export default function CustomerDisplay() {
  const [m, setM] = useState<Msg | null>(null);
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const ch = new BroadcastChannel("velnora-pos");
    const legacy = new BroadcastChannel("retailflow-pos");
    ch.onmessage = (e: MessageEvent<Msg>) => setM(e.data);
    legacy.onmessage = (e: MessageEvent<Msg>) => setM(e.data);
    return () => { ch.close(); legacy.close(); };
  }, []);
  const stage = m?.stage ?? "idle";
  return (
    <main id="main" className="on-dark grid min-h-dvh grid-rows-[auto_1fr] bg-forest p-6 text-ivory md:p-12">
      <header className="flex items-center justify-between">
        <span className="flex items-center gap-2 font-display text-2xl"><Mark tone="ivory" className="size-8" />{m?.business ?? "velnora"}</span>
        <span className="text-xs uppercase tracking-widest text-ivory/60">Customer display · local demo</span>
      </header>
      {stage === "idle" && (
        <section className="grid place-items-center text-center" aria-live="polite">
          <div><p className="display-lg">Welcome.</p><p className="mt-4 text-ivory/70">Your items will appear here as they are scanned.</p>
            <p className="mt-10 text-xs text-ivory/50">Open the POS in another tab of this browser to see it sync (BroadcastChannel — same browser only).</p></div>
        </section>
      )}
      {stage === "shopping" && m && (
        <section className="grid items-end gap-8 pt-8 md:grid-cols-[1.4fr_1fr]" aria-live="polite">
          <ul className="divide-y divide-ivory/15 self-start">
            {m.items.map((i, k) => (
              <li key={k} className="flex justify-between gap-4 py-4 text-lg md:text-2xl"><span>{i.name}<span className="block text-sm text-ivory/60">{i.color} / {i.size} × {i.qty}</span></span><span className="num">{lkr(i.qty * i.price)}</span></li>
            ))}
          </ul>
          <dl className="num space-y-2 text-lg">
            <div className="flex justify-between text-ivory/70"><dt>Subtotal</dt><dd>{lkr(m.totals.subtotal, 2)}</dd></div>
            {m.totals.discount > 0 && <div className="flex justify-between text-champagne"><dt>Discount</dt><dd>-{lkr(m.totals.discount, 2)}</dd></div>}
            <div className="flex justify-between text-ivory/70"><dt>Tax ({m.taxRate}%)</dt><dd>{lkr(m.totals.tax, 2)}</dd></div>
            <div className="border-t border-ivory/30 pt-3"><dt className="text-xs uppercase tracking-widest text-ivory/60">Total due</dt><dd className="display-lg mt-1">{lkr(m.totals.total, 2)}</dd></div>
          </dl>
        </section>
      )}
      {stage === "paid" && (
        <section className="grid place-items-center text-center" aria-live="polite"><div><p className="eyebrow !text-champagne">Payment received</p><p className="display-lg mt-2">Thank you.</p><p className="mt-4 text-ivory/70">Receipt {m?.receipt}</p></div></section>
      )}
    </main>
  );
}
