import type { Metadata } from "next";
import { WorkspaceModulePlaceholder } from "@/features/app/workspace-views";

export const metadata: Metadata = { title: "Expenses" };
export default function AppExpensesPage() {
  return <WorkspaceModulePlaceholder title="Expenses" description="Operating expense tracking and gross-profit visibility arrive in Phase 3.4." phase="Phase 3.4" requiredPermission="finance.read" demoPath="/demo/app/expenses" />;
}
