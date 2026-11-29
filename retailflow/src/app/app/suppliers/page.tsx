import type { Metadata } from "next";
import { AuthenticatedSuppliersView } from "@/features/app/authenticated-suppliers";

export const metadata: Metadata = { title: "Suppliers" };
export default function AppSuppliersPage() {
  return <AuthenticatedSuppliersView />;
}
