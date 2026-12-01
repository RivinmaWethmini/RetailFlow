import type { Metadata } from "next";
import { WorkspaceModulePlaceholder } from "@/features/app/workspace-views";

export const metadata: Metadata = { title: "Delivery" };
export default function AppDeliveryPage() {
  return <WorkspaceModulePlaceholder title="Delivery" description="Track courier dispatches, delivery statuses, and cash-on-delivery settlements." requiredPermission="orders.read" demoPath="/demo/app/delivery" />;
}
