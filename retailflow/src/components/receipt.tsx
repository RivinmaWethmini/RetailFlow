"use client";

import { QRCodeSVG } from "qrcode.react";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Mark } from "@/components/ui/wordmark";
import { fmtDateTime, lkr } from "@/lib/utils";
import type { ReceiptRecord } from "@/lib/receipts";

export function Receipt({ r, origin }: { r: ReceiptRecord; origin: string }) {
  const url = `${origin}/receipt/${r.id}`;
  return (
    <div>
      <div className="print-area mx-auto w-full max-w-xs rounded-2xl border border-dashed border-charcoal/30 bg-white p-5 text-[13px] text-charcoal">
        <div className="flex flex-col items-center gap-1 text-center">
          <Mark className="size-8" />
          <p className="font-display text-lg leading-tight">{r.business}</p>
          <p className="text-[11px] uppercase tracking-widest text-muted">Demo receipt — not a tax invoice</p>
        </div>
        <dl className="num mt-4 space-y-0.5 text-xs text-muted">
          <div className="flex justify-between"><dt>Receipt</dt><dd className="text-charcoal">{r.number}</dd></div>
          <div className="flex justify-between"><dt>Date</dt><dd className="text-charcoal">{fmtDateTime(r.date)}</dd></div>
          <div className="flex justify-between"><dt>Payment</dt><dd className="text-charcoal capitalize">{r.payMethod}</dd></div>
        </dl>
        <ul className="mt-3 divide-y divide-dashed divide-charcoal/20 border-y border-dashed border-charcoal/30">
          {r.lines.map((l, i) => (
            <li key={i} className="flex justify-between gap-3 py-2">
              <span>{l.name}<br /><span className="text-xs text-muted">{l.color} / {l.size} × {l.qty}</span></span>
              <span className="num">{lkr(l.qty * l.unitPrice)}</span>
            </li>
          ))}
        </ul>
        <dl className="num mt-3 space-y-1">
          <div className="flex justify-between"><dt>Subtotal</dt><dd>{lkr(r.subtotal)}</dd></div>
          {r.discount > 0 && <div className="flex justify-between"><dt>Discount</dt><dd>-{lkr(r.discount)}</dd></div>}
          {r.tax > 0 && <div className="flex justify-between"><dt>Tax ({r.taxRate}%)</dt><dd>{lkr(r.tax, 2)}</dd></div>}
          {r.deliveryFee > 0 && <div className="flex justify-between"><dt>Delivery</dt><dd>{lkr(r.deliveryFee)}</dd></div>}
          <div className="flex justify-between border-t border-charcoal pt-2 text-base font-semibold"><dt>Total</dt><dd>{lkr(r.total, 2)}</dd></div>
        </dl>
        <div className="mt-4 flex flex-col items-center gap-1.5">
          <QRCodeSVG value={url} size={96} fgColor="#143D32" bgColor="#ffffff" level="M" />
          <p className="text-center text-[10px] leading-snug text-muted">QR opens this receipt record only (no customer details). Demo records are stored in this browser.</p>
        </div>
      </div>
      <div className="mt-4 flex justify-center print:hidden">
        <Button variant="outline" onClick={() => window.print()}><Printer className="size-4" aria-hidden /> Print receipt</Button>
      </div>
    </div>
  );
}
