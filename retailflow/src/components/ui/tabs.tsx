"use client";

import * as T from "@radix-ui/react-tabs";
import * as A from "@radix-ui/react-accordion";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export const Tabs = T.Root;
export function TabList({ children, className, label }: { children: React.ReactNode; className?: string; label: string }) {
  return <T.List aria-label={label} className={cn("hide-scrollbar flex gap-1 overflow-x-auto", className)}>{children}</T.List>;
}
export function Tab({ value, children, className }: { value: string; children: React.ReactNode; className?: string }) {
  return (
    <T.Trigger value={value} className={cn("min-h-11 shrink-0 rounded-full px-4 text-sm font-medium text-charcoal/70 transition-colors hover:bg-charcoal/6 data-[state=active]:bg-forest data-[state=active]:text-ivory", className)}>
      {children}
    </T.Trigger>
  );
}
export const TabPanel = T.Content;

export function Accordion({ items }: { items: { q: string; a: string }[] }) {
  return (
    <A.Root type="single" collapsible className="divide-y divide-line border-y border-line">
      {items.map((it, i) => (
        <A.Item key={i} value={`i${i}`}>
          <A.Header>
            <A.Trigger className="group flex min-h-16 w-full items-center justify-between gap-6 py-5 text-left font-display text-lg tracking-tight md:text-2xl">
              {it.q}
              <ChevronDown className="size-5 shrink-0 text-emerald transition-transform duration-300 group-data-[state=open]:rotate-180" aria-hidden />
            </A.Trigger>
          </A.Header>
          <A.Content className="overflow-hidden data-[state=closed]:animate-[acc-up_0.25s_ease-out] data-[state=open]:animate-[acc-down_0.3s_ease-out]">
            <p className="max-w-3xl pb-6 text-[15px] leading-relaxed text-muted">{it.a}</p>
          </A.Content>
        </A.Item>
      ))}
    </A.Root>
  );
}
