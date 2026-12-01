import type { Metadata } from "next";
import { WorkspaceModulePlaceholder } from "@/features/app/workspace-views";

export const metadata: Metadata = { title: "Reports" };
export default function AppReportsPage() {
  return <WorkspaceModulePlaceholder title="Reports" description="Explore detailed sales, margin, and inventory performance reports." requiredPermission="reports.read" demoPath="/demo/app/reports" />;
}
