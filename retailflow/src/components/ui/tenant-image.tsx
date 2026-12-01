"use client";

import { useEffect, useState } from "react";
import { ImageIcon } from "lucide-react";
import { useAuth } from "@/features/auth/auth-context";
import {
  clearTenantImageCache,
  getCachedTenantImage,
  invalidateTenantImage,
  loadCachedTenantImage,
} from "@/lib/tenant-image-cache";
import { cn } from "@/lib/utils";

export { clearTenantImageCache, invalidateTenantImage };

/**
 * Renders a private, tenant-authorized product photograph streamed from velnora-api
 * using the in-memory Bearer token with bounded tenant-scoped LRU caching.
 */
export function TenantProductImage({
  src,
  alt,
  className,
}: {
  src?: string | null;
  alt: string;
  className?: string;
}) {
  const { session } = useAuth();
  const tenantId = session?.activeTenant.id ?? "";

  const [blobUrl, setBlobUrl] = useState<string | null>(() => {
    if (!src) return null;
    if (src.startsWith("blob:") || src.startsWith("/products/")) return src;
    if (!tenantId) return null;
    return getCachedTenantImage(tenantId, src);
  });

  useEffect(() => {
    let active = true;
    if (!src) {
      setBlobUrl(null);
      return;
    }
    if (src.startsWith("blob:") || src.startsWith("/products/")) {
      setBlobUrl(src);
      return;
    }
    if (!tenantId) {
      setBlobUrl(null);
      return;
    }
    const cached = getCachedTenantImage(tenantId, src);
    if (cached) {
      setBlobUrl(cached);
      return;
    }
    void loadCachedTenantImage(tenantId, src).then((url) => {
      if (active) setBlobUrl(url);
    });
    return () => {
      active = false;
    };
  }, [tenantId, src]);

  if (!blobUrl) {
    return (
      <span
        aria-label={alt}
        className={cn(
          "grid place-items-center overflow-hidden rounded-xl bg-[#F4F1EA] text-forest/35",
          className,
        )}
      >
        <ImageIcon className="size-6" aria-hidden />
      </span>
    );
  }

  return (
    <span className={cn("relative inline-block overflow-hidden rounded-xl bg-[#F4F1EA]", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={blobUrl}
        alt={alt}
        loading="lazy"
        decoding="async"
        className="size-full object-cover object-center"
      />
    </span>
  );
}
