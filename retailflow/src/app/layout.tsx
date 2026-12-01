import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { Providers } from "@/components/providers";

const inter = localFont({
  src: "./fonts/inter-latin.woff2",
  variable: "--font-inter",
  weight: "400 700",
  display: "swap",
});
const fraunces = localFont({
  src: "./fonts/fraunces-latin.woff2",
  variable: "--font-fraunces",
  weight: "400 700",
  display: "swap",
});
const sinhala = localFont({
  src: "./fonts/noto-sans-sinhala.woff2",
  variable: "--font-sinhala",
  weight: "400 700",
  display: "swap",
});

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
      "Premium intelligent business management software connecting point of sale, inventory, orders, and insights.",
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: "Velnora — Intelligent Business Suite",
    description: "Clarity in every business decision. Modern point of sale, inventory, and store operations.",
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
