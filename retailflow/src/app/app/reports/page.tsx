import type { Metadata } from "next";
import { Reports } from "@/features/app/sections-c";

export const metadata: Metadata = { title: "Reports" };
export default function AppReportsPage() { return <Reports />; }
