import type { Metadata } from "next";
import { Products } from "@/features/app/sections-a";

export const metadata: Metadata = { title: "Products" };
export default function AppProductsPage() { return <Products />; }
