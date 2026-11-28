import type { Metadata } from "next";
import { Purchases } from "@/features/app/sections-b";

export const metadata: Metadata = { title: "Purchases" };
export default function AppPurchasesPage() { return <Purchases />; }
