import { Hero, Problems, AnalyticsSection, OfflineSection, Intelligence, Pricing, Faq, ConversionSection } from "@/components/marketing/sections";
import { Modules } from "@/components/marketing/modules";

export default function Home() {
  return (
    <>
      <Hero />
      <Problems />
      <Modules />
      <AnalyticsSection />
      <OfflineSection />
      <Intelligence />
      <Pricing />
      <Faq />
      <ConversionSection />
    </>
  );
}
