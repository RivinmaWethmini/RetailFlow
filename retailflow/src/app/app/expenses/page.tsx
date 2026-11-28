import type { Metadata } from "next";
import { Expenses } from "@/features/app/sections-b";

export const metadata: Metadata = { title: "Expenses" };
export default function AppExpensesPage() { return <Expenses />; }
