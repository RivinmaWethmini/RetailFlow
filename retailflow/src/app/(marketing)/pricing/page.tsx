import type { Metadata } from "next";
import { Pricing, Faq } from "@/components/marketing/sections";

export const metadata: Metadata = { title: "Pricing" };
export default function PricingPage() {
  return (<><div className="pt-8 md:pt-16"><Pricing /></div><Faq /></>);
}
