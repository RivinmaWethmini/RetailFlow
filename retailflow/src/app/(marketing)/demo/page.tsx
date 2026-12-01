import type { Metadata } from "next";
import { PageHero } from "@/components/marketing/page-bits";
import { Pos } from "@/features/pos/pos";
import { Modules } from "@/components/marketing/modules";
import { OfflineSection, Intelligence } from "@/components/marketing/sections";
import { ButtonLink } from "@/components/ui/button";

export const metadata: Metadata = { title: "Interactive demo" };
export default function DemoPage() {
  return (
    <>
      <PageHero eyebrow="Interactive demo" title={"Use it before\nyou believe it."} lede="Try Velnora's point of sale with sample store items — add variants, apply a discount, adjust tax, complete a payment, and preview a receipt.">
        <div className="mt-8"><ButtonLink href="/demo/app" variant="outline" size="lg">Open the interactive demo dashboard</ButtonLink></div>
      </PageHero>
      <div className="container-rf pb-16"><div className="rounded-2xl bg-sage/50 p-2.5 md:p-4"><div className="rounded-xl bg-ivory p-3 md:p-5"><Pos mode="demo" /></div></div></div>
      <Modules />
      <OfflineSection />
      <Intelligence />
    </>
  );
}
