import type { Metadata } from "next";
import { AuthenticatedExpensesView } from "@/features/app/authenticated-expenses";

export const metadata: Metadata = { title: "Expenses" };
export default function AppExpensesPage() {
  return <AuthenticatedExpensesView />;
}
