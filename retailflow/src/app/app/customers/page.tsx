import type { Metadata } from "next";
import { WorkspaceModulePlaceholder } from "@/features/app/workspace-views";

export const metadata: Metadata = { title: "Customers" };
export default function AppCustomersPage() {
  return <WorkspaceModulePlaceholder title="Customers" description="Manage customer profiles, purchase histories, and loyalty notes." requiredPermission="customers.read" demoPath="/demo/app/customers" />;
}
