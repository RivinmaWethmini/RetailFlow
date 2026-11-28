"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Receipt } from "@/components/receipt";
import { loadReceipt, type ReceiptRecord } from "@/lib/receipts";
import { Wordmark } from "@/components/ui/wordmark";

export default function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const [r, setR] = useState<ReceiptRecord | null | undefined>(undefined);
  const [origin, setOrigin] = useState("");
  useEffect(() => {
    let alive = true;
    params.then(({ id }) => { if (alive) { setR(loadReceipt(id)); setOrigin(window.location.origin); } });
    return () => { alive = false; };
  }, [params]);
  return (
    <main id="main" className="mx-auto min-h-dvh max-w-md px-5 py-10">
      <div className="mb-8 flex justify-center print:hidden"><Wordmark /></div>
      {r === undefined ? <p className="text-center text-sm text-muted">Loading receipt…</p>
        : r ? <Receipt r={r} origin={origin} />
        : (
          <div className="rounded-2xl border border-line bg-white p-6 text-center">
            <h1 className="font-display text-2xl">Receipt not found</h1>
            <p className="mt-2 text-sm text-muted">Demo receipts are stored only in the browser that created them. In a production system this link would resolve to a tenant-scoped, unguessable receipt record on the server.</p>
            <Link href="/" className="mt-4 inline-block text-sm font-medium text-emerald underline">Back to Velnora</Link>
          </div>
        )}
    </main>
  );
}
