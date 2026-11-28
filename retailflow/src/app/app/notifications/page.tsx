import type { Metadata } from "next";
import { Notifications } from "@/features/app/sections-c";

export const metadata: Metadata = { title: "Notifications" };
export default function AppNotificationsPage() { return <Notifications />; }
