import type { Metadata } from "next";
import { DeliveryView } from "@/features/app/sections-b";

export const metadata: Metadata = { title: "Delivery" };
export default function AppDeliveryPage() { return <DeliveryView />; }
