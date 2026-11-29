import type { Metadata } from "next";
import { WorkspaceModulePlaceholder } from "@/features/app/workspace-views";

export const metadata: Metadata = { title: "Purchases" };
export default function AppPurchasesPage() {
  return <WorkspaceModulePlaceholder title="Purchases" description="Supplier purchase orders and goods-received stock updates arrive in Phase 3.3." phase="Phase 3.3" requiredPermission="inventory.manage" demoPath="/demo/app/purchases" />;
}
