import type { Metadata } from "next";
import { ExternalLink } from "lucide-react";
import { Pos } from "@/features/pos/pos";

export const metadata: Metadata = { title: "Point of Sale" };

export default function AppPosPage() {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-sage/45 px-4 py-2.5 text-xs text-forest">
        <span>Connected to your live demo store — every checkout updates inventory, orders and analytics immediately.</span>
        <a href="/display" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold underline">
          Customer display <ExternalLink className="size-3.5" aria-hidden />
        </a>
      </div>
      <Pos mode="app" stickyBottom="bottom-20" />
    </div>
  );
}
