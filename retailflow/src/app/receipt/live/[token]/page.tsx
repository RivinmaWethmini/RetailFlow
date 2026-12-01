"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { LiveReceiptDocument, type PrintableReceiptData } from "@/components/live-receipt-document";
import { Wordmark } from "@/components/ui/wordmark";
import { posApi, type PublicReceiptRecord } from "@/features/app/pos-api";

export default function LiveDigitalReceiptPage({ params }: { params: Promise<{ token: string }> }) {
  const [receipt, setReceipt] = useState<PublicReceiptRecord | null | undefined>(undefined);
  const [tokenValue, setTokenValue] = useState<string>("");
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    let active = true;
    setOrigin(window.location.origin);
    params
      .then(({ token }) => {
        if (!active) return;
        setTokenValue(token);
        return posApi.getPublicReceipt(token);
      })
      .then((data) => {
        if (active) setReceipt(data ?? null);
      })
      .catch(() => {
        if (active) setReceipt(null);
      });
    return () => {
      active = false;
    };
  }, [params]);

  const printable: PrintableReceiptData | null = receipt
    ? {
        invoiceNumber: receipt.invoiceNumber,
        businessName: receipt.businessName,
        businessAddress: receipt.businessAddress,
        businessPhone: receipt.businessPhone,
        currency: receipt.currency,
        issuedAt: receipt.issuedAt,
        status: receipt.status,
        subtotal: receipt.subtotal,
        discountTotal: receipt.discountTotal,
        taxTotal: receipt.taxTotal,
        grandTotal: receipt.grandTotal,
        paidTotal: receipt.paidTotal,
        changeGiven: receipt.changeGiven,
        receiptFooter: receipt.receiptFooter,
        receiptToken: tokenValue,
        items: receipt.items,
        payments: receipt.payments,
      }
    : null;

  return (
    <main id="main" className="mx-auto min-h-dvh max-w-md px-5 py-10">
      <div className="mb-8 flex justify-center print:hidden">
        <Wordmark />
      </div>

      {receipt === undefined ? (
        <p className="text-center text-sm text-muted">Loading receipt…</p>
      ) : printable ? (
        <LiveReceiptDocument data={printable} origin={origin} initialMode="thermal" isPublicView />
      ) : (
        <div className="rounded-2xl border border-line bg-white p-6 text-center">
          <h1 className="font-display text-2xl">Receipt unavailable</h1>
          <p className="mt-2 text-sm text-muted">
            This digital receipt link could not be found or has expired. Please contact the store for assistance.
          </p>
          <Link href="/" className="mt-4 inline-block text-sm font-medium text-emerald underline">
            Back to Velnora
          </Link>
        </div>
      )}
    </main>
  );
}
