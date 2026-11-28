import type { Metadata } from "next";
import { PageHero } from "@/components/marketing/page-bits";
import { InquiryForm } from "@/components/marketing/sections";

export const metadata: Metadata = { title: "Contact" };
export default function Contact() {
  return (
    <>
      <PageHero eyebrow="Contact" title={"Let’s talk\nabout your shop."} lede="This is a prototype: the form below stores your message in your own browser only. There is no live inbox yet." />
      <div className="container-rf grid gap-10 pb-24 lg:grid-cols-[1fr_1.4fr]">
        <dl className="space-y-6 text-sm"><div><dt className="eyebrow">Email</dt><dd className="mt-1 text-lg">hello@velnora.example <span className="text-xs text-muted">(placeholder)</span></dd></div><div><dt className="eyebrow">Languages</dt><dd className="mt-1 text-lg">English · සිංහල</dd></div><div><dt className="eyebrow">Status</dt><dd className="mt-1 text-lg">Prototype — no support team yet</dd></div></dl>
        <InquiryForm />
      </div>
    </>
  );
}
