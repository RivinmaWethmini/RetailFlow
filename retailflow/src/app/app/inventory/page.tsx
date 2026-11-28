import type { Metadata } from "next";
import { Inventory } from "@/features/app/sections-a";

export const metadata: Metadata = { title: "Inventory" };
export default function AppInventoryPage() { return <Inventory />; }
