import type { Metadata } from "next";
import { WorkspaceModulePlaceholder } from "@/features/app/workspace-views";

export const metadata: Metadata = { title: "Payments" };
export default function AppPaymentsPage() {
  return <WorkspaceModulePlaceholder title="Payments" description="Payment ledger, COD collection tracking, and refund reconciliation arrive in Phase 3.4." phase="Phase 3.4" requiredPermission="finance.read" demoPath="/demo/app/payments" />;
}
