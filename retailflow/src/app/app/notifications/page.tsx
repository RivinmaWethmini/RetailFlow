import type { Metadata } from "next";
import { WorkspaceModulePlaceholder } from "@/features/app/workspace-views";

export const metadata: Metadata = { title: "Notifications" };
export default function AppNotificationsPage() {
  return <WorkspaceModulePlaceholder title="Notifications" description="Real-time low-stock, COD, and order alerts backed by server events arrive in Phase 3.4." phase="Phase 3.4" requiredPermission="business.read" demoPath="/demo/app/notifications" />;
}
