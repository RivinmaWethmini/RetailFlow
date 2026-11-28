import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHero, CtaBand, Reveal } from "@/components/marketing/page-bits";
import { ButtonLink } from "@/components/ui/button";
import { Check } from "lucide-react";

const DATA = {
  retail: { name: "Retail shops", title: "A counter, a stockroom\nand one source of truth.", lede: "For general retailers who want quick checkout, accurate stock and fewer end-of-day surprises.", points: ["Fast barcode-driven checkout", "Supplier lead times in reorder suggestions", "Low-stock and dead-stock visibility", "Daily briefing of sales, stock and payments"], quote: "Know what to reorder before the shelf is empty." },
  "clothing-stores": { name: "Clothing stores", title: "Sizes and colours,\nfinally under control.", lede: "Every product has variants. Velnora treats size and colour as first-class stock, not a spreadsheet column.", points: ["Size and colour variant selection at the till", "Stock per variant, not per product", "Returns that restock automatically", "Margin by product, so discounts don’t hide losses"], quote: "Stop selling the size you don’t have." },
  "online-sellers": { name: "Online sellers", title: "From a DM to a delivered\nparcel — in one place.", lede: "For sellers taking orders in WhatsApp and Instagram chats and shipping with couriers.", points: ["Manual social order entry (mock inbox in Phase 1)", "Courier, tracking number and COD per parcel", "COD reconciliation against settlements", "Profit-leak checks on discounts and delivery cost"], quote: "Know which COD payments haven’t arrived." },
} as const;

export function generateStaticParams() { return Object.keys(DATA).map((slug) => ({ slug })); }
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params; const d = DATA[slug as keyof typeof DATA];
  return { title: d?.name ?? "Solutions" };
}

export default async function Solution({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const d = DATA[slug as keyof typeof DATA];
  if (!d) notFound();
  return (
    <>
      <PageHero eyebrow={d.name} title={d.title} lede={d.lede}>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row"><ButtonLink href="/demo" size="lg">Explore Demo</ButtonLink><ButtonLink href="/features" variant="outline" size="lg">All features</ButtonLink></div>
      </PageHero>
      <section className="container-rf pb-24">
        <div className="grid gap-10 border-t border-line pt-12 md:grid-cols-2">
          <Reveal><p className="display-md">“{d.quote}”</p><p className="mt-3 text-xs text-muted">Positioning statement — not a customer testimonial.</p></Reveal>
          <ul className="space-y-4">{d.points.map((p) => <Reveal as="li" key={p}><span className="flex gap-3 text-lg"><Check className="mt-1.5 size-5 shrink-0 text-emerald" aria-hidden />{p}</span></Reveal>)}</ul>
        </div>
      </section>
      <CtaBand />
    </>
  );
}
