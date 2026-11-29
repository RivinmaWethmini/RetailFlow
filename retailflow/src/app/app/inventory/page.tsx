import type { Metadata } from "next";
import { AuthenticatedInventoryView } from "@/features/app/authenticated-inventory";

export const metadata: Metadata = { title: "Inventory" };
export default function AppInventoryPage() {
  return <AuthenticatedInventoryView />;
}
