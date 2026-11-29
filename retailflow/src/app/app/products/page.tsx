import type { Metadata } from "next";
import { AuthenticatedProductsView } from "@/features/app/authenticated-catalog";

export const metadata: Metadata = { title: "Products" };
export default function AppProductsPage() {
  return <AuthenticatedProductsView />;
}
