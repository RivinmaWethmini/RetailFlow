import type { Metadata } from "next";
import { WorkspaceModulePlaceholder } from "@/features/app/workspace-views";

export const metadata: Metadata = { title: "Velnora Intelligence" };
export default function AppAiPage() {
  return <WorkspaceModulePlaceholder title="Velnora Intelligence" description="Explore store health insights, margin guidance, and bilingual assistant support." requiredPermission="reports.read" demoPath="/demo/app/ai" />;
}
