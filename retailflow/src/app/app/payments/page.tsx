import type { Metadata } from "next";
import { AuthenticatedPaymentsView } from "@/features/app/authenticated-orders";

export const metadata: Metadata = { title: "Payments" };

export default function AppPaymentsPage() {
  return <AuthenticatedPaymentsView />;
}
