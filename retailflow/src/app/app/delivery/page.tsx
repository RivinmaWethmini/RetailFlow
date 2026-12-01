import type { Metadata } from "next";
import { AuthenticatedDeliveryView } from "@/features/app/authenticated-delivery";

export const metadata: Metadata = { title: "Delivery & fulfillment" };
export default function AppDeliveryPage() {
  return <AuthenticatedDeliveryView />;
}
