import type { Metadata } from "next";
import { WorkspaceModulePlaceholder } from "@/features/app/workspace-views";

export const metadata: Metadata = { title: "Invoices" };
export default function AppInvoicesPage() {
  return <WorkspaceModulePlaceholder title="Invoices" description="Tenant-scoped invoices and opaque token QR receipt links arrive in Phase 3.4." phase="Phase 3.4" requiredPermission="orders.read" demoPath="/demo/app/invoices" />;
}
