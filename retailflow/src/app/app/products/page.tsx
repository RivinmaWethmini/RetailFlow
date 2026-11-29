import type { Metadata } from "next";
import { WorkspaceModulePlaceholder } from "@/features/app/workspace-views";

export const metadata: Metadata = { title: "Products" };
export default function AppProductsPage() {
  return <WorkspaceModulePlaceholder title="Products" description="Tenant-isolated product catalog, SKU management, and size/colour variants are scheduled for Phase 3.3." phase="Phase 3.3" requiredPermission="catalog.read" demoPath="/demo/app/products" />;
}
