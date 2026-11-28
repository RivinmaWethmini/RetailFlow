import type { Metadata } from "next";
import { PageHero, CtaBand, Reveal } from "@/components/marketing/page-bits";

export const metadata: Metadata = { title: "About" };
export default function About() {
  return (
    <>
      <PageHero eyebrow="About" title={"Built for the people\nbehind the counter."} lede="Velnora is a premium intelligent business suite prototype exploring how modern software can bring clarity to every decision for small and medium businesses." />
      <section className="container-rf grid gap-10 border-t border-line pb-24 pt-12 md:grid-cols-3">
        {[["Human-centred", "Software should reduce the day’s friction, not add screens. Every flow is designed for a busy person standing up."], ["Transparent", "Scores, forecasts and alerts show their formulas. If we can’t explain it, we don’t ship it."], ["Honest", "This is a prototype. We label what is simulated, what is local, and what is not built yet."]].map(([t, d]) => (
          <Reveal key={t}><h2 className="display-md">{t}</h2><p className="mt-3 text-[15px] text-muted">{d}</p></Reveal>
        ))}
      </section>
      <CtaBand />
    </>
  );
}
