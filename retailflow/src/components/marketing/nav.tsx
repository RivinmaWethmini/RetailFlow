"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown, Menu, X } from "lucide-react";
import { Wordmark } from "@/components/ui/wordmark";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const SOLUTIONS = [
  { href: "/solutions/retail", label: "Retail shops", d: "Counter sales, stock and suppliers" },
  { href: "/solutions/clothing-stores", label: "Clothing stores", d: "Size and colour variants" },
  { href: "/solutions/online-sellers", label: "Online sellers", d: "WhatsApp, Instagram and COD" },
];
const LINKS = [{ href: "/features", label: "Product" }, { href: "/features", label: "Features" }, { href: "/pricing", label: "Pricing" }];

export function Nav() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [sol, setSol] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const solRef = useRef<HTMLLIElement>(null);

  useEffect(() => { setOpen(false); setSol(false); }, [path]);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 12);
    on(); window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); setSol(false); } };
    window.addEventListener("keydown", esc);
    return () => { window.removeEventListener("keydown", esc); document.body.style.overflow = ""; };
  }, [open]);
  useEffect(() => {
    const click = (e: MouseEvent) => { if (solRef.current && !solRef.current.contains(e.target as Node)) setSol(false); };
    document.addEventListener("mousedown", click);
    return () => document.removeEventListener("mousedown", click);
  }, []);

  return (
    <header className={cn("sticky top-0 z-50 transition-colors duration-300", scrolled || open ? "bg-ivory/92 backdrop-blur-md border-b border-line" : "bg-transparent")} style={{ paddingTop: "var(--safe-top)" }}>
      <nav aria-label="Primary" className="container-rf flex h-16 items-center justify-between gap-6 md:h-[4.5rem]">
        <Wordmark />
        <ul className="hidden items-center gap-1 lg:flex">
          <li><Link href="/features" className="rounded-full px-4 py-2 text-sm hover:bg-charcoal/6">Product</Link></li>
          <li ref={solRef} className="relative">
            <button aria-expanded={sol} aria-haspopup="true" onClick={() => setSol(!sol)} className="inline-flex items-center gap-1 rounded-full px-4 py-2 text-sm hover:bg-charcoal/6">Solutions <ChevronDown className={cn("size-3.5 transition-transform", sol && "rotate-180")} aria-hidden /></button>
            <AnimatePresence>
              {sol && (
                <motion.ul initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }} className="absolute left-0 top-full mt-2 w-72 rounded-2xl border border-line bg-white p-2 shadow-xl">
                  {SOLUTIONS.map((s) => <li key={s.href}><Link href={s.href} className="block rounded-xl px-3 py-2.5 hover:bg-sage/50"><span className="block text-sm font-medium">{s.label}</span><span className="block text-xs text-muted">{s.d}</span></Link></li>)}
                </motion.ul>
              )}
            </AnimatePresence>
          </li>
          <li><Link href="/features" className="rounded-full px-4 py-2 text-sm hover:bg-charcoal/6">Features</Link></li>
          <li><Link href="/pricing" className="rounded-full px-4 py-2 text-sm hover:bg-charcoal/6">Pricing</Link></li>
        </ul>
        <div className="hidden items-center gap-2 lg:flex">
          <Link href="/login" className="rounded-full px-4 py-2 text-sm hover:bg-charcoal/6">Sign In</Link>
          <ButtonLink href="/demo" variant="outline" size="sm">Explore Demo</ButtonLink>
          <ButtonLink href="/register" variant="primary" size="sm">Start Free Trial</ButtonLink>
        </div>
        <button aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="mobile-menu" onClick={() => setOpen(!open)} className="-mr-2 grid size-11 place-items-center rounded-full hover:bg-charcoal/7 lg:hidden">
          {open ? <X className="size-6" /> : <Menu className="size-6" />}
        </button>
      </nav>

      <AnimatePresence>
        {open && (
          <motion.div id="mobile-menu" initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="fixed inset-x-0 bottom-0 top-16 overflow-y-auto bg-ivory px-5 pb-[calc(var(--safe-bottom)+1.5rem)] pt-4 lg:hidden" style={{ top: "calc(4rem + var(--safe-top))" }}>
            <ul className="divide-y divide-line border-b border-line font-display text-3xl tracking-tight">
              {[...LINKS.slice(0, 1), ...SOLUTIONS.map((s) => ({ href: s.href, label: s.label })), ...LINKS.slice(1)].map((l, i) => (
                <motion.li key={l.href + l.label} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.04 * i }}>
                  <Link href={l.href} className="flex min-h-16 items-center justify-between py-3">{l.label}<span aria-hidden className="text-emerald">→</span></Link>
                </motion.li>
              ))}
            </ul>
            <div className="mt-6 grid gap-3">
              <ButtonLink href="/register" size="lg">Start Free Trial</ButtonLink>
              <ButtonLink href="/demo" variant="outline" size="lg">Explore Demo</ButtonLink>
              <ButtonLink href="/login" variant="ghost" size="lg">Sign In</ButtonLink>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
