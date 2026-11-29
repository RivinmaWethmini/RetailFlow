import type { Metadata } from "next";
import { AppShell } from "@/features/app/app-shell";

export const metadata: Metadata = {
  title: { default: "Interactive Demo Dashboard", template: "%s · Velnora Demo" },
};

export default function DemoAppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
