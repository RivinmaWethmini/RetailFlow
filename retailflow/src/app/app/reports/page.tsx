import type { Metadata } from "next";
import { WorkspaceModulePlaceholder } from "@/features/app/workspace-views";

export const metadata: Metadata = { title: "Reports" };
export default function AppReportsPage() {
  return <WorkspaceModulePlaceholder title="Reports" description="Tenant-scoped revenue, margin, retention, and inventory analytics arrive in Phase 4." phase="Phase 4" requiredPermission="reports.read" demoPath="/demo/app/reports" />;
}
