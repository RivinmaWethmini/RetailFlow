import type { Metadata } from "next";
import { Invoices } from "@/features/app/sections-b";

export const metadata: Metadata = { title: "Invoices" };
export default function AppInvoicesPage() { return <Invoices />; }
