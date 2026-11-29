import type { Metadata } from "next";
import { WorkspaceModulePlaceholder } from "@/features/app/workspace-views";

export const metadata: Metadata = { title: "Customers" };
export default function AppCustomersPage() {
  return <WorkspaceModulePlaceholder title="Customers" description="Tenant-scoped customer CRM profiles, purchase histories, and follow-up reminders arrive in Phase 3.4." phase="Phase 3.4" requiredPermission="customers.read" demoPath="/demo/app/customers" />;
}
