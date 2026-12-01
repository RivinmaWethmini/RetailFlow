import type { Metadata } from "next";
import { WorkspaceModulePlaceholder } from "@/features/app/workspace-views";

export const metadata: Metadata = { title: "Purchases" };
export default function AppPurchasesPage() {
  return <WorkspaceModulePlaceholder title="Purchases" description="Create supplier purchase orders and receive deliveries directly into stock." requiredPermission="inventory.manage" demoPath="/demo/app/purchases" />;
}
