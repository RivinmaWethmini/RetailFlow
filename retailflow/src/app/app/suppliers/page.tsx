import type { Metadata } from "next";
import { WorkspaceModulePlaceholder } from "@/features/app/workspace-views";

export const metadata: Metadata = { title: "Suppliers" };
export default function AppSuppliersPage() {
  return <WorkspaceModulePlaceholder title="Suppliers" description="Supplier directory, lead times, and purchase order workflows arrive in Phase 3.3." phase="Phase 3.3" requiredPermission="inventory.read" demoPath="/demo/app/suppliers" />;
}
