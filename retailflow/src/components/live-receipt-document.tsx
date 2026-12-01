"use client";

import { useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { ExternalLink, FileText, Printer, Receipt as ReceiptIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Mark } from "@/components/ui/wordmark";
import { formatDisplayLabel } from "@/lib/labels";
import { fmtDateTime } from "@/lib/utils";

export interface PrintableReceiptData {
  invoiceNumber: string;
  businessName: string;
  businessAddress?: string | null;
  businessPhone?: string | null;
  currency: string;
  issuedAt: string;
  status: string;
  paymentStatus?: string;
  customerName?: string | null;
  customerPhone?: string | null;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  grandTotal: number;
  paidTotal: number;
  changeGiven: number;
  receiptFooter?: string | null;
  receiptToken?: string | null;
  items: Array<{
    id?: string;
    productName: string;
    variantName: string;
    sku?: string;
    quantity: number;
    unitPrice: number;
    discountAmount?: number;
    lineTotal: number;
  }>;
  payments: Array<{
    method: string;
    amount: number;
    externalReference?: string | null;
  }>;
}

function fmtMoney(currency: string, amount: number): string {
  return `${currency} ${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function LiveReceiptDocument({
  data,
  origin,
  initialMode = "thermal",
  isPublicView = false,
}: {
  data: PrintableReceiptData;
  origin: string;
  initialMode?: "thermal" | "a4";
  isPublicView?: boolean;
}) {
  const [mode, setMode] = useState<"thermal" | "a4">(initialMode);
  const receiptUrl = data.receiptToken ? `${origin}/receipt/live/${data.receiptToken}` : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        {!isPublicView ? (
          <div className="inline-flex rounded-full border border-line bg-white p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setMode("thermal")}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-medium ${
                mode === "thermal" ? "bg-forest text-ivory" : "text-muted hover:text-charcoal"
              }`}
            >
              <ReceiptIcon className="size-3.5" aria-hidden /> Thermal receipt
            </button>
            <button
              type="button"
              onClick={() => setMode("a4")}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-medium ${
                mode === "a4" ? "bg-forest text-ivory" : "text-muted hover:text-charcoal"
              }`}
            >
              <FileText className="size-3.5" aria-hidden /> A4 invoice
            </button>
          </div>
        ) : (
          <span className="text-xs text-muted">Digital receipt · {data.invoiceNumber}</span>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {receiptUrl && !isPublicView && (
            <Link
              href={`/receipt/live/${data.receiptToken}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-medium text-forest hover:border-forest"
            >
              Digital receipt <ExternalLink className="size-3.5" aria-hidden />
            </Link>
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="size-3.5" aria-hidden /> Print
          </Button>
        </div>
      </div>

      {mode === "thermal" ? (
        <div className="print-area mx-auto w-full max-w-xs rounded-2xl border border-dashed border-charcoal/30 bg-white p-5 text-[13px] text-charcoal">
          <div className="flex flex-col items-center gap-1 text-center">
            <Mark className="size-8" />
            <p className="font-display text-lg leading-tight">{data.businessName}</p>
            {data.businessAddress && <p className="text-[11px] text-muted">{data.businessAddress}</p>}
            {data.businessPhone && <p className="text-[11px] text-muted">{data.businessPhone}</p>}
            <p className="text-[11px] uppercase tracking-widest text-muted">Sales receipt</p>
          </div>

          <dl className="num mt-4 space-y-0.5 text-xs text-muted">
            <div className="flex justify-between">
              <dt>Invoice</dt>
              <dd className="font-mono font-semibold text-charcoal">{data.invoiceNumber}</dd>
            </div>
            <div className="flex justify-between">
              <dt>Date</dt>
              <dd className="text-charcoal">{fmtDateTime(data.issuedAt)}</dd>
            </div>
            {!isPublicView && data.customerName && (
              <div className="flex justify-between">
                <dt>Customer</dt>
                <dd className="text-charcoal">{data.customerName}</dd>
              </div>
            )}
            <div className="flex justify-between">
              <dt>Status</dt>
              <dd className="text-charcoal">{formatDisplayLabel(data.status)}</dd>
            </div>
          </dl>

          <ul className="mt-3 divide-y divide-dashed divide-charcoal/20 border-y border-dashed border-charcoal/30">
            {data.items.map((item, idx) => (
              <li key={item.id ?? idx} className="flex justify-between gap-3 py-2">
                <span>
                  <span className="font-medium text-charcoal">{item.productName}</span>
                  <span className="block text-xs text-muted">
                    {item.variantName} × {item.quantity} @ {fmtMoney(data.currency, item.unitPrice)}
                  </span>
                </span>
                <span className="num font-medium">{fmtMoney(data.currency, item.lineTotal)}</span>
              </li>
            ))}
          </ul>

          <dl className="num mt-3 space-y-1 text-xs">
            <div className="flex justify-between">
              <dt>Subtotal</dt>
              <dd>{fmtMoney(data.currency, data.subtotal)}</dd>
            </div>
            {data.discountTotal > 0 && (
              <div className="flex justify-between text-emerald">
                <dt>Discount</dt>
                <dd>-{fmtMoney(data.currency, data.discountTotal)}</dd>
              </div>
            )}
            {data.taxTotal > 0 && (
              <div className="flex justify-between">
                <dt>Tax</dt>
                <dd>{fmtMoney(data.currency, data.taxTotal)}</dd>
              </div>
            )}
            <div className="flex justify-between border-t border-charcoal pt-2 text-base font-semibold">
              <dt>Total</dt>
              <dd>{fmtMoney(data.currency, data.grandTotal)}</dd>
            </div>
          </dl>

          {data.payments.length > 0 && (
            <dl className="num mt-3 space-y-0.5 border-t border-dashed border-charcoal/20 pt-2 text-xs text-muted">
              {data.payments.map((p, idx) => (
                <div key={idx} className="flex justify-between">
                  <dt>{formatDisplayLabel(p.method)}</dt>
                  <dd className="text-charcoal">{fmtMoney(data.currency, p.amount)}</dd>
                </div>
              ))}
              {data.changeGiven > 0 && (
                <div className="flex justify-between font-semibold text-forest">
                  <dt>Change returned</dt>
                  <dd>{fmtMoney(data.currency, data.changeGiven)}</dd>
                </div>
              )}
            </dl>
          )}

          {receiptUrl && (
            <div className="mt-4 flex flex-col items-center gap-1.5 border-t border-dashed border-charcoal/20 pt-3">
              <QRCodeSVG value={receiptUrl} size={96} fgColor="#143D32" bgColor="#ffffff" level="M" />
              <p className="text-center text-[10px] leading-snug text-muted">
                Scan to view your digital receipt. No personal customer details are shared on this link.
              </p>
            </div>
          )}

          {data.receiptFooter && (
            <p className="mt-3 text-center text-[11px] text-muted">{data.receiptFooter}</p>
          )}
        </div>
      ) : (
        <div className="print-area mx-auto w-full rounded-2xl border border-line bg-white p-6 text-sm text-charcoal sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-5">
            <div className="flex items-start gap-3">
              <Mark className="size-9 shrink-0" />
              <div>
                <h3 className="font-display text-2xl text-forest">{data.businessName}</h3>
                {data.businessAddress && <p className="text-xs text-muted">{data.businessAddress}</p>}
                {data.businessPhone && <p className="text-xs text-muted">{data.businessPhone}</p>}
              </div>
            </div>
            <div className="text-right">
              <p className="text-xs uppercase tracking-widest text-muted">Invoice</p>
              <p className="font-mono text-lg font-semibold text-forest">{data.invoiceNumber}</p>
              <p className="text-xs text-muted">{fmtDateTime(data.issuedAt)}</p>
            </div>
          </div>

          {!isPublicView && (data.customerName || data.customerPhone) && (
            <div className="mt-4 rounded-xl bg-ivory/70 p-3 text-xs">
              <p className="uppercase tracking-wider text-muted">Customer</p>
              <p className="mt-0.5 font-medium text-charcoal">
                {data.customerName ?? "Walk-in customer"}
                {data.customerPhone ? ` · ${data.customerPhone}` : ""}
              </p>
            </div>
          )}

          <div className="mt-5 overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="py-2">Item</th>
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">Unit price</th>
                  <th className="py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.items.map((item, idx) => (
                  <tr key={item.id ?? idx}>
                    <td className="py-2.5">
                      <p className="font-medium text-charcoal">{item.productName}</p>
                      <p className="text-xs text-muted">
                        {item.variantName}
                        {item.sku ? ` · ${item.sku}` : ""}
                      </p>
                    </td>
                    <td className="num py-2.5 text-right">{item.quantity}</td>
                    <td className="num py-2.5 text-right">{fmtMoney(data.currency, item.unitPrice)}</td>
                    <td className="num py-2.5 text-right font-medium">{fmtMoney(data.currency, item.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-6 flex flex-wrap items-end justify-between gap-6 border-t border-line pt-5">
            <div className="space-y-2 text-xs text-muted">
              <p className="font-semibold uppercase tracking-wider text-charcoal">Payments received</p>
              {data.payments.map((p, idx) => (
                <p key={idx}>
                  {formatDisplayLabel(p.method)}: <strong className="num text-charcoal">{fmtMoney(data.currency, p.amount)}</strong>
                  {p.externalReference ? ` (${p.externalReference})` : ""}
                </p>
              ))}
              {data.changeGiven > 0 && (
                <p className="text-forest">
                  Change returned: <strong className="num">{fmtMoney(data.currency, data.changeGiven)}</strong>
                </p>
              )}
              {data.receiptFooter && <p className="pt-2 text-[11px]">{data.receiptFooter}</p>}
            </div>

            <div className="flex items-end gap-5">
              {receiptUrl && (
                <div className="flex flex-col items-center gap-1">
                  <QRCodeSVG value={receiptUrl} size={76} fgColor="#143D32" bgColor="#ffffff" level="M" />
                  <span className="text-[10px] text-muted">Digital receipt</span>
                </div>
              )}
              <dl className="num w-56 space-y-1 text-sm">
                <div className="flex justify-between text-muted">
                  <dt>Subtotal</dt>
                  <dd>{fmtMoney(data.currency, data.subtotal)}</dd>
                </div>
                {data.discountTotal > 0 && (
                  <div className="flex justify-between text-emerald">
                    <dt>Discount</dt>
                    <dd>-{fmtMoney(data.currency, data.discountTotal)}</dd>
                  </div>
                )}
                {data.taxTotal > 0 && (
                  <div className="flex justify-between text-muted">
                    <dt>Tax</dt>
                    <dd>{fmtMoney(data.currency, data.taxTotal)}</dd>
                  </div>
                )}
                <div className="flex justify-between border-t border-charcoal pt-2 text-base font-semibold text-forest">
                  <dt>Grand total</dt>
                  <dd>{fmtMoney(data.currency, data.grandTotal)}</dd>
                </div>
              </dl>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
