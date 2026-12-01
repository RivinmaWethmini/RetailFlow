import type { Metadata } from "next";
import { AuthenticatedPosView } from "@/features/app/authenticated-pos";

export const metadata: Metadata = { title: "Point of Sale" };

export default function AppPosPage() {
  return <AuthenticatedPosView />;
}
