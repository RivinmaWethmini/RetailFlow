import type { Metadata } from "next";
import Link from "next/link";
import { WifiOff } from "lucide-react";
import { Wordmark } from "@/components/ui/wordmark";

export const metadata: Metadata = { title: "Offline" };

export default function OfflinePage() {
  return (
    <main id="main" className="grid min-h-dvh place-items-center bg-ivory px-6 py-16 text-center text-charcoal">
      <div className="max-w-md space-y-5">
        <div className="flex justify-center"><Wordmark /></div>
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-sage text-forest"><WifiOff className="size-6" aria-hidden /></span>
        <h1 className="display-md">You’re offline</h1>
        <p className="text-sm leading-relaxed text-muted">
          This route isn’t cached yet. Previously visited pages and the local POS demo continue to work inside your browser while offline; queued demo transactions remain safely in IndexedDB until you reconnect.
        </p>
        <div className="flex justify-center gap-3">
          <Link href="/" className="inline-flex min-h-11 items-center rounded-full bg-forest px-5 text-sm font-medium text-ivory">Return home</Link>
          <Link href="/app/pos" className="inline-flex min-h-11 items-center rounded-full border border-charcoal/25 px-5 text-sm font-medium">Open POS</Link>
        </div>
      </div>
    </main>
  );
}
