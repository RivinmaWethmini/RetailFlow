import type { Metadata } from "next";
import { AppShell } from "@/features/app/app-shell";

export const metadata: Metadata = {
  title: { default: "Dashboard", template: "%s · Velnora" },
};

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
