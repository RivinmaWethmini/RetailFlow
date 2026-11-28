import type { Metadata } from "next";
import { Customers } from "@/features/app/sections-a";

export const metadata: Metadata = { title: "Customers" };
export default function AppCustomersPage() { return <Customers />; }
