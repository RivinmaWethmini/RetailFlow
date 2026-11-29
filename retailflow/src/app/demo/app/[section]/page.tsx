import { notFound } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { Pos } from "@/features/pos/pos";
import { Customers, Inventory, Products } from "@/features/app/sections-a";
import { DeliveryView, Expenses, Invoices, Orders, Payments, Purchases, Suppliers } from "@/features/app/sections-b";
import { AiIntelligence, Notifications, Reports, SettingsView } from "@/features/app/sections-c";

const SECTIONS = [
  "pos",
  "products",
  "inventory",
  "customers",
  "orders",
  "suppliers",
  "purchases",
  "invoices",
  "payments",
  "expenses",
  "delivery",
  "reports",
  "ai",
  "notifications",
  "settings",
] as const;

export function generateStaticParams() {
  return SECTIONS.map((section) => ({ section }));
}

export default async function DemoAppSectionPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;

  switch (section) {
    case "pos":
      return (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-sage/45 px-4 py-2.5 text-xs text-forest">
            <span>Public Demo Sandbox — checkouts update local sample inventory, orders, and analytics in this browser only.</span>
            <a href="/display" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold underline">
              Customer display <ExternalLink className="size-3.5" aria-hidden />
            </a>
          </div>
          <Pos mode="app" stickyBottom="bottom-20" />
        </div>
      );
    case "products": return <Products />;
    case "inventory": return <Inventory />;
    case "customers": return <Customers />;
    case "orders": return <Orders />;
    case "suppliers": return <Suppliers />;
    case "purchases": return <Purchases />;
    case "invoices": return <Invoices />;
    case "payments": return <Payments />;
    case "expenses": return <Expenses />;
    case "delivery": return <DeliveryView />;
    case "reports": return <Reports />;
    case "ai": return <AiIntelligence />;
    case "notifications": return <Notifications />;
    case "settings": return <SettingsView />;
    default: notFound();
  }
}
