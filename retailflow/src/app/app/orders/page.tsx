import type { Metadata } from "next";
import { Orders } from "@/features/app/sections-b";

export const metadata: Metadata = { title: "Orders" };
export default function AppOrdersPage() { return <Orders />; }
