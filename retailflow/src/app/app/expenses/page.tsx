import type { Metadata } from "next";
import { WorkspaceModulePlaceholder } from "@/features/app/workspace-views";

export const metadata: Metadata = { title: "Expenses" };
export default function AppExpensesPage() {
  return <WorkspaceModulePlaceholder title="Expenses" description="Track store operating expenses, rent, utilities, and supplier bills in one place." requiredPermission="finance.read" demoPath="/demo/app/expenses" />;
}
