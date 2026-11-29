import type { Metadata } from "next";
import { WorkspaceModulePlaceholder } from "@/features/app/workspace-views";

export const metadata: Metadata = { title: "Inventory" };
export default function AppInventoryPage() {
  return <WorkspaceModulePlaceholder title="Inventory" description="Real-time variant stock balances, immutable stock movement ledgers, and low-stock reorder rules arrive in Phase 3.3." phase="Phase 3.3" requiredPermission="inventory.read" demoPath="/demo/app/inventory" />;
}
