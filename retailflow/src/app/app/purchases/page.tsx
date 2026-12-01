import type { Metadata } from "next";
import { AuthenticatedPurchasesView } from "@/features/app/authenticated-purchases";

export const metadata: Metadata = { title: "Purchases" };
export default function AppPurchasesPage() {
  return <AuthenticatedPurchasesView />;
}
