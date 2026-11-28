import type { Metadata } from "next";
import { SettingsView } from "@/features/app/sections-c";

export const metadata: Metadata = { title: "Settings" };
export default function AppSettingsPage() { return <SettingsView />; }
