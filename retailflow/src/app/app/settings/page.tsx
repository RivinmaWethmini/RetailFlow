import type { Metadata } from "next";
import { AuthenticatedSettings } from "@/features/app/authenticated-settings";

export const metadata: Metadata = { title: "Settings" };

export default function AppSettingsPage() {
  return <AuthenticatedSettings />;
}
