import type { Metadata } from "next";
import { AuthenticatedOrdersView } from "@/features/app/authenticated-orders";

export const metadata: Metadata = { title: "Orders" };

export default function AppOrdersPage() {
  return <AuthenticatedOrdersView />;
}
