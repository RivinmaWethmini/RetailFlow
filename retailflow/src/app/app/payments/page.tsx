import type { Metadata } from "next";
import { Payments } from "@/features/app/sections-b";

export const metadata: Metadata = { title: "Payments" };
export default function AppPaymentsPage() { return <Payments />; }
