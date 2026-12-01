import type { Metadata } from "next";
import { AuthenticatedCustomersView } from "@/features/app/authenticated-customers";

export const metadata: Metadata = { title: "Customers" };
export default function AppCustomersPage() {
  return <AuthenticatedCustomersView />;
}
