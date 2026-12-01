import type { Metadata } from "next";
import { WorkspaceModulePlaceholder } from "@/features/app/workspace-views";

export const metadata: Metadata = { title: "Notifications" };
export default function AppNotificationsPage() {
  return <WorkspaceModulePlaceholder title="Notifications" description="Receive low-stock alerts, order updates, and daily store summaries." requiredPermission="business.read" demoPath="/demo/app/notifications" />;
}
