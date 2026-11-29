import type { Metadata } from "next";
import { AuthAppShell } from "@/features/app/auth-app-shell";

export const metadata: Metadata = {
  title: { default: "Workspace", template: "%s · Velnora" },
};

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AuthAppShell>{children}</AuthAppShell>;
}
