import type { Metadata } from "next";
import { AuthenticatedReports } from "@/features/app/authenticated-reports";

export const metadata: Metadata = { title: "Reports & Analytics" };

export default function AppReportsPage() {
  return <AuthenticatedReports />;
}
