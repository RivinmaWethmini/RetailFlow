import type { Metadata } from "next";
import { AuthenticatedNotificationsView } from "@/features/app/authenticated-notifications";

export const metadata: Metadata = { title: "Notifications" };
export default function AppNotificationsPage() {
  return <AuthenticatedNotificationsView />;
}
