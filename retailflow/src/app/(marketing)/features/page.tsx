import type { Metadata } from "next";
import { PageHero, CtaBand, Reveal } from "@/components/marketing/page-bits";

export const metadata: Metadata = { title: "Features" };

const GROUPS = [
  { h: "Run the day", items: [["Point of sale", "Product variants by size and colour, barcode entry, discounts, configurable tax, cash and card (simulated), and printable receipts with QR."], ["Inventory", "Stock by variant, movement history, low-stock warnings, suppliers, purchase orders and reorder suggestions."], ["Customers", "Profiles, purchase history, segments, outstanding balances and follow-up reminders."]] },
  { h: "Sell everywhere", items: [["Social commerce inbox", "A single list for WhatsApp, Instagram, online and in-store orders. Phase 1 uses manual entry and mock data — no live Meta integration."], ["Orders and fulfilment", "Statuses from new to delivered, cancellations that restock, and returns that refund."], ["Delivery and COD", "Parcel records, couriers, tracking numbers, COD amounts and reconciliation against settlements."]] },
  { h: "Understand the money", items: [["Finance", "Revenue, product costs, expenses, refunds and a clearly-labelled gross-profit estimate — not a full accounting report."], ["Analytics", "Revenue, profit, order volume, retention, inventory turnover and product performance with interactive filters."], ["Invoices and payments", "Invoices generated from orders, with payment status and reconciliation."]] },
  { h: "Decide with evidence", items: [["Business Health Score", "A transparent 0–100 score from six weighted indicators, with factors and suggested actions."], ["Profit Leak Detector", "Low margins, heavy discounts, delivery losses, unreconciled COD, refunds and dead stock — each with its calculation."], ["Predictive stock and What-If", "A documented baseline forecast with lead times and safety stock, plus a scenario simulator with visible assumptions."], ["Bilingual assistant", "English and Sinhala questions answered from deterministic demo metrics. Clearly marked as simulated."]] },
  { h: "Works anywhere", items: [["Offline-first PWA", "Installable, with a service worker, offline fallback and IndexedDB demo storage. Limits are documented."], ["Customer-facing display", "A second screen showing the cart and total as the cashier rings up the sale (same-browser sync in the prototype)."]] },
];

export default function Features() {
  return (
    <>
      <PageHero eyebrow="Features" title={"Everything a shop needs.\nNothing it doesn’t."} lede="One connected system from the counter to the courier. Items marked prototype run on demo data in your browser." />
      <div className="container-rf pb-24">
        {GROUPS.map((g) => (
          <section key={g.h} className="grid gap-6 border-t border-line py-10 md:grid-cols-[1fr_2.2fr] md:py-14">
            <h2 className="display-md md:sticky md:top-28 md:self-start">{g.h}</h2>
            <ul className="divide-y divide-line">
              {g.items.map(([t, d]) => <Reveal as="li" key={t} className="py-5 first:pt-0"><h3 className="font-display text-xl tracking-tight md:text-2xl">{t}</h3><p className="mt-1.5 max-w-xl text-[15px] text-muted">{d}</p></Reveal>)}
            </ul>
          </section>
        ))}
      </div>
      <CtaBand />
    </>
  );
}
