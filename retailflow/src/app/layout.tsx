import type { Metadata, Viewport } from "next";
import { Fraunces, Inter, Noto_Sans_Sinhala } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/providers";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const fraunces = Fraunces({ subsets: ["latin"], variable: "--font-fraunces", display: "swap", axes: ["opsz"] });
const sinhala = Noto_Sans_Sinhala({ subsets: ["sinhala"], variable: "--font-sinhala", display: "swap" });

export const metadata: Metadata = {
  applicationName: "Velnora",
  title: {
    default: "Velnora — Clarity in every business decision.",
    template: "%s · Velnora",
  },
  description:
    "Velnora is a premium intelligent business suite: point of sale, inventory, CRM, orders, delivery, finance and Velnora Intelligence — connected.",
  keywords: [
    "Velnora",
    "Intelligent Business Suite",
    "POS",
    "Inventory Management",
    "Retail Management Software",
    "Business Intelligence",
  ],
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icons/icon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: "/icons/icon-192.png",
  },
  openGraph: {
    type: "website",
    siteName: "Velnora",
    title: "Velnora — Clarity in every business decision.",
    description:
      "Every sale, every customer, every decision — connected. Premium intelligent business management software.",
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: "Velnora — Intelligent Business Suite",
    description: "Clarity in every business decision. Every sale, every customer, every decision — connected.",
  },
  appleWebApp: { capable: true, title: "Velnora", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#143D32",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${fraunces.variable} ${sinhala.variable}`}>
      <body>
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-full focus:bg-forest focus:px-4 focus:py-2 focus:text-ivory">Skip to content</a>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
