import Link from "next/link";
import { cn } from "@/lib/utils";

/** Minimalist geometric V-inspired monogram for Velnora. */
export function Mark({ className, tone = "forest" }: { className?: string; tone?: "forest" | "ivory" }) {
  const primary = tone === "forest" ? "#143D32" : "#F8F7F2";
  const accent = tone === "forest" ? "#287D61" : "#D4BB91";
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-7", className)}>
      <path
        d="M5.5 7.5 L15.2 25.5 L26.5 7.5"
        fill="none"
        stroke={primary}
        strokeWidth="3.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M12.2 7.5 L16 14.8 L22.2 7.5"
        fill="none"
        stroke={accent}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Wordmark({ tone = "forest", href = "/", className }: { tone?: "forest" | "ivory"; href?: string; className?: string }) {
  return (
    <Link href={href} aria-label="Velnora home" className={cn("inline-flex items-center gap-2.5", className)}>
      <Mark tone={tone} />
      <span
        className={cn(
          "font-display text-[1.5rem] font-normal lowercase leading-none tracking-[-0.035em]",
          tone === "forest" ? "text-forest" : "text-ivory",
        )}
      >
        velnora
      </span>
    </Link>
  );
}
