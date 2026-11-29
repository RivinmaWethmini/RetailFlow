import type { Metadata } from "next";
import { WorkspaceModulePlaceholder } from "@/features/app/workspace-views";

export const metadata: Metadata = { title: "Point of Sale" };
export default function AppPosPage() {
  return <WorkspaceModulePlaceholder title="Point of Sale" description="Server-persisted checkout, barcode scanning, stock deduction, and offline sync queue are scheduled for Phase 3.4." phase="Phase 3.4" requiredPermission="pos.checkout" demoPath="/demo/app/pos" />;
}
