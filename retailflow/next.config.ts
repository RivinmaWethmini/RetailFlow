import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  compress: true,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  images: {
    unoptimized: true,
  },
  webpack: (config) => {
    // Avoid writing 350+ MB webpack packfiles to .next/cache on low-disk/low-RAM hosts
    config.cache = false;
    return config;
  },
  experimental: {
    webpackMemoryOptimizations: true,
    optimizePackageImports: [
      "lucide-react",
      "recharts",
      "motion",
      "@radix-ui/react-dialog",
      "@radix-ui/react-tabs",
      "@radix-ui/react-accordion",
    ],
  },
};

export default nextConfig;
