import Link from "next/link";
import { TextReveal, Reveal } from "@/components/ui/motion";
import { ButtonLink } from "@/components/ui/button";
import { InquiryForm } from "@/components/marketing/sections";

export function PageHero({ eyebrow, title, lede, children }: { eyebrow: string; title: string; lede?: string; children?: React.ReactNode }) {
  return (
    <section className="container-rf pb-10 pt-12 md:pb-16 md:pt-24">
      <p className="eyebrow">{eyebrow}</p>
      <TextReveal as="h1" text={title} className="display-xl mt-5 max-w-5xl !text-[clamp(2.5rem,7vw,6rem)]" />
      {lede && <p className="lede mt-8">{lede}</p>}
      {children}
    </section>
  );
}

export function CtaBand() {
  return (
    <section className="on-dark bg-forest py-20 text-ivory md:py-28">
      <div className="container-rf flex flex-col items-start justify-between gap-8 md:flex-row md:items-end">
        <TextReveal text={"See it working,\nnot described."} className="display-lg" />
        <div className="flex flex-col gap-3 sm:flex-row"><ButtonLink href="/demo" variant="champagne" size="lg">Explore Demo</ButtonLink><ButtonLink href="/register" variant="outline" size="lg" className="border-ivory/40 text-ivory hover:bg-ivory/10">Start Free Trial</ButtonLink></div>
      </div>
    </section>
  );
}

export { Link, Reveal, InquiryForm };
