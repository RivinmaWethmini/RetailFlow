"use client";

import { useEffect, useState } from "react";
import { Mark } from "@/components/ui/wordmark";

interface DisplayMsg {
  stage: "idle" | "shopping" | "paid";
  currency?: string;
  items: { name: string; size?: string; color?: string; variant?: string; qty: number; price: number }[];
  totals: { subtotal: number; discount: number; tax: number; total: number };
  taxRate?: number;
  business: string;
  receipt?: string;
  changeGiven?: number;
}

function fmtAmount(currency: string, amount: number): string {
  return `${currency} ${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function CustomerDisplay() {
  const [m, setM] = useState<DisplayMsg | null>(null);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const liveCh = new BroadcastChannel("velnora-pos-live");
    const demoCh = new BroadcastChannel("velnora-pos");
    const legacyCh = new BroadcastChannel("retailflow-pos");
    const handle = (e: MessageEvent<DisplayMsg>) => setM(e.data);
    liveCh.onmessage = handle;
    demoCh.onmessage = handle;
    legacyCh.onmessage = handle;
    return () => {
      liveCh.close();
      demoCh.close();
      legacyCh.close();
    };
  }, []);

  const stage = m?.stage ?? "idle";
  const currency = m?.currency ?? "LKR";

  return (
    <main id="main" className="on-dark grid min-h-dvh grid-rows-[auto_1fr] bg-forest p-6 text-ivory md:p-12">
      <header className="flex items-center justify-between">
        <span className="flex items-center gap-2 font-display text-2xl">
          <Mark tone="ivory" className="size-8" />
          {m?.business ?? "velnora"}
        </span>
        <span className="text-xs uppercase tracking-widest text-ivory/60">Customer display</span>
      </header>

      {stage === "idle" && (
        <section className="grid place-items-center text-center" aria-live="polite">
          <div>
            <p className="display-lg">Welcome.</p>
            <p className="mt-4 text-ivory/75">Your items and total will appear here as they are scanned.</p>
          </div>
        </section>
      )}

      {stage === "shopping" && m && (
        <section className="grid items-end gap-8 pt-8 md:grid-cols-[1.4fr_1fr]" aria-live="polite">
          <ul className="divide-y divide-ivory/15 self-start">
            {m.items.map((item, idx) => (
              <li key={idx} className="flex justify-between gap-4 py-4 text-lg md:text-2xl">
                <span>
                  {item.name}
                  <span className="block text-sm text-ivory/65">
                    {item.variant ?? [item.color, item.size].filter(Boolean).join(" / ")} × {item.qty}
                  </span>
                </span>
                <span className="num">{fmtAmount(currency, item.qty * item.price)}</span>
              </li>
            ))}
          </ul>
          <dl className="num space-y-2 text-lg">
            <div className="flex justify-between text-ivory/70">
              <dt>Subtotal</dt>
              <dd>{fmtAmount(currency, m.totals.subtotal)}</dd>
            </div>
            {m.totals.discount > 0 && (
              <div className="flex justify-between text-champagne">
                <dt>Discount</dt>
                <dd>-{fmtAmount(currency, m.totals.discount)}</dd>
              </div>
            )}
            {m.totals.tax > 0 && (
              <div className="flex justify-between text-ivory/70">
                <dt>Tax{m.taxRate !== undefined ? ` (${m.taxRate}%)` : ""}</dt>
                <dd>{fmtAmount(currency, m.totals.tax)}</dd>
              </div>
            )}
            <div className="border-t border-ivory/30 pt-3">
              <dt className="text-xs uppercase tracking-widest text-ivory/60">Total due</dt>
              <dd className="display-lg mt-1">{fmtAmount(currency, m.totals.total)}</dd>
            </div>
          </dl>
        </section>
      )}

      {stage === "paid" && (
        <section className="grid place-items-center text-center" aria-live="polite">
          <div>
            <p className="eyebrow !text-champagne">Payment received</p>
            <p className="display-lg mt-2">Thank you.</p>
            {m?.receipt && <p className="mt-4 text-ivory/75">Receipt {m.receipt}</p>}
            {m?.changeGiven && m.changeGiven > 0 ? (
              <p className="mt-2 text-lg font-medium text-champagne">
                Change returned: {fmtAmount(currency, m.changeGiven)}
              </p>
            ) : null}
          </div>
        </section>
      )}
    </main>
  );
}
