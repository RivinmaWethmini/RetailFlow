import Link from "next/link";
import { cn } from "@/lib/utils";

type Variant = "primary" | "emerald" | "outline" | "ghost" | "light" | "champagne" | "danger";
type Size = "sm" | "md" | "lg" | "icon";

const base =
  "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full font-medium transition-[transform,background-color,color,box-shadow,border-color] duration-200 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-45";
const variants: Record<Variant, string> = {
  primary: "bg-forest text-ivory hover:bg-emerald",
  emerald: "bg-emerald text-white hover:bg-forest",
  outline: "border border-charcoal/25 text-charcoal hover:border-charcoal hover:bg-charcoal/5",
  ghost: "text-charcoal hover:bg-charcoal/7",
  light: "bg-ivory text-forest hover:bg-white",
  champagne: "bg-champagne text-forest hover:bg-[#e0cba5]",
  danger: "bg-danger text-white hover:bg-[#8c3226]",
};
const sizes: Record<Size, string> = {
  sm: "min-h-9 px-4 text-[13px]",
  md: "min-h-11 px-5 text-sm",
  lg: "min-h-[3.25rem] px-7 text-[15px]",
  icon: "size-11",
};

export function buttonStyles(variant: Variant = "primary", size: Size = "md", className?: string) {
  return cn(base, variants[variant], sizes[size], className);
}

export function Button({ variant, size, className, type = "button", ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }) {
  return <button type={type} className={buttonStyles(variant, size, className)} {...props} />;
}

export function ButtonLink({ variant, size, className, ...props }: React.ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link className={buttonStyles(variant, size, className)} {...props} />;
}
