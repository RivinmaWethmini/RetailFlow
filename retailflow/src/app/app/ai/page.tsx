import type { Metadata } from "next";
import { WorkspaceModulePlaceholder } from "@/features/app/workspace-views";

export const metadata: Metadata = { title: "Velnora Intelligence" };
export default function AppAiPage() {
  return <WorkspaceModulePlaceholder title="Velnora Intelligence" description="Read-only tenant-scoped analytics tools, Business Health Score, Profit Leak Detector, and bilingual assistant integration arrive in Phase 4." phase="Phase 4" requiredPermission="reports.read" demoPath="/demo/app/ai" />;
}
