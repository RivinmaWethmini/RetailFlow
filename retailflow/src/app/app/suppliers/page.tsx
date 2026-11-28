import type { Metadata } from "next";
import { Suppliers } from "@/features/app/sections-b";

export const metadata: Metadata = { title: "Suppliers" };
export default function AppSuppliersPage() { return <Suppliers />; }
