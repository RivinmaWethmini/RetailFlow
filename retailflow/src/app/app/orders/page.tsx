import type { Metadata } from "next";
import { WorkspaceModulePlaceholder } from "@/features/app/workspace-views";

export const metadata: Metadata = { title: "Orders" };
export default function AppOrdersPage() {
  return <WorkspaceModulePlaceholder title="Orders" description="Multi-channel order management, fulfillment statuses, cancellations, and returns arrive in Phase 3.4." phase="Phase 3.4" requiredPermission="orders.read" demoPath="/demo/app/orders" />;
}
