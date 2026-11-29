import type { Metadata } from "next";
import { WorkspaceModulePlaceholder } from "@/features/app/workspace-views";

export const metadata: Metadata = { title: "Delivery" };
export default function AppDeliveryPage() {
  return <WorkspaceModulePlaceholder title="Delivery" description="Courier tracking, COD amounts, and Smart COD Reconciliation arrive in Phase 3.4." phase="Phase 3.4" requiredPermission="orders.read" demoPath="/demo/app/delivery" />;
}
