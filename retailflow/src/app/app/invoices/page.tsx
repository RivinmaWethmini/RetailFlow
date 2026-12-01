import type { Metadata } from "next";
import { AuthenticatedOrdersView } from "@/features/app/authenticated-orders";

export const metadata: Metadata = { title: "Invoices" };

export default function AppInvoicesPage() {
  return <AuthenticatedOrdersView invoiceFocus />;
}
