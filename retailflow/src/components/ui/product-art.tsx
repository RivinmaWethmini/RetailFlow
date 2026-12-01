import Image from "next/image";
import type { ArtKind } from "@/domain/types";
import { cn } from "@/lib/utils";

export const PRODUCT_PHOTO_MAP: Record<ArtKind, { src: string; label: string }> = {
  shirt: { src: "/products/linen-shirt.jpg", label: "Shirt" },
  tee: { src: "/products/cotton-tee.jpg", label: "T-Shirt" },
  hoodie: { src: "/products/hoodie.jpg", label: "Hoodie" },
  dress: { src: "/products/midi-dress.jpg", label: "Dress" },
  trousers: { src: "/products/trousers.jpg", label: "Trousers & Shorts" },
  jacket: { src: "/products/denim-jacket.jpg", label: "Jacket & Outerwear" },
  bag: { src: "/products/canvas-tote.jpg", label: "Bag & Tote" },
  cap: { src: "/products/dad-cap.jpg", label: "Cap & Headwear" },
  shoe: { src: "/products/leather-sneaker.jpg", label: "Footwear" },
  cosmetics: { src: "/products/cosmetics-set.jpg", label: "Cosmetics & Retail" },
};

export const PRODUCT_PHOTO_OPTIONS = Object.entries(PRODUCT_PHOTO_MAP).map(([value, meta]) => ({
  value: value as ArtKind,
  label: meta.label,
  src: meta.src,
}));

/**
 * Renders realistic neutral-backdrop studio product photography for Velnora's demo catalogue
 * and interactive POS previews, with an optional subtle variant colour indicator.
 */
export function ProductArt({
  kind,
  color,
  src,
  alt,
  className,
}: {
  kind: ArtKind;
  color?: string;
  src?: string;
  alt?: string;
  className?: string;
}) {
  const entry = PRODUCT_PHOTO_MAP[kind] ?? PRODUCT_PHOTO_MAP.shirt;
  const imgSrc = src ?? entry.src;

  return (
    <span className={cn("relative inline-block overflow-hidden rounded-lg bg-[#F4F1EA]", className)}>
      <Image
        src={imgSrc}
        alt={alt ?? `${entry.label} product photograph`}
        fill
        sizes="(max-width: 768px) 160px, 240px"
        className="object-cover object-center"
      />
      {color && (
        <span
          aria-hidden
          className="absolute bottom-1 right-1 size-2.5 rounded-full border border-white/90 shadow-sm"
          style={{ backgroundColor: color }}
        />
      )}
    </span>
  );
}
