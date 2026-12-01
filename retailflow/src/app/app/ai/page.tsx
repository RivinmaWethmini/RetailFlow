import type { Metadata } from "next";
import { AuthenticatedIntelligence } from "@/features/app/authenticated-intelligence";

export const metadata: Metadata = { title: "Velnora Intelligence" };

export default function AppAiPage() {
  return <AuthenticatedIntelligence />;
}
