"use client";

import { useId } from "react";
import { AlertTriangle, Inbox } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./button";

export function Badge({ tone = "neutral", children, className }: { tone?: "neutral" | "good" | "warn" | "bad" | "gold" | "dark"; children: React.ReactNode; className?: string }) {
  const t = {
    neutral: "bg-charcoal/7 text-charcoal/80",
    good: "bg-sage text-forest",
    warn: "bg-[#f1e3c4] text-[#7a4f0f]",
    bad: "bg-[#f0d6d1] text-danger",
    gold: "bg-champagne/40 text-forest",
    dark: "bg-forest text-ivory",
  }[tone];
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide", t, className)}>{children}</span>;
}

const field = "w-full min-h-11 rounded-xl border border-charcoal/20 bg-white px-3.5 text-base text-charcoal placeholder:text-charcoal/40 transition-colors hover:border-charcoal/40 focus-visible:border-emerald md:text-sm";

export function Field({ label, error, hint, children, className }: { label: string; error?: string; hint?: string; children: (p: { id: string; "aria-invalid": boolean; "aria-describedby"?: string }) => React.ReactNode; className?: string }) {
  const id = useId();
  const desc = error ? `${id}-e` : hint ? `${id}-h` : undefined;
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={id} className="block text-[13px] font-medium">{label}</label>
      {children({ id, "aria-invalid": !!error, "aria-describedby": desc })}
      {error ? <p id={`${id}-e`} role="alert" className="text-xs text-danger">{error}</p> : hint ? <p id={`${id}-h`} className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export function Input({ className, ...p }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(field, className)} {...p} />;
}
export function Select({ className, ...p }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(field, "pr-8", className)} {...p} />;
}
export function Textarea({ className, ...p }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(field, "min-h-28 py-3", className)} {...p} />;
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
      className={cn("relative inline-flex h-8 w-14 shrink-0 items-center rounded-full transition-colors", checked ? "bg-emerald" : "bg-charcoal/25")}>
      <span className={cn("absolute left-1 size-6 rounded-full bg-white shadow transition-transform duration-200", checked && "translate-x-6")} />
    </button>
  );
}

export function Slider({ label, value, min, max, step = 1, onChange, format }: { label: string; value: number; min: number; max: number; step?: number; onChange: (n: number) => void; format?: (n: number) => string }) {
  const id = useId();
  const pctFill = ((value - min) / (max - min)) * 100;
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-3 text-[13px]">
        <label htmlFor={id} className="font-medium">{label}</label>
        <output htmlFor={id} className="num font-semibold text-emerald">{format ? format(value) : value}</output>
      </div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))}
        style={{ background: `linear-gradient(to right, var(--color-emerald) ${pctFill}%, rgb(23 38 32 / 0.15) ${pctFill}%)` }}
        className="h-2 w-full cursor-pointer appearance-none rounded-full [&::-moz-range-thumb]:size-6 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-forest [&::-webkit-slider-thumb]:size-6 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-forest" />
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
      <span className="grid size-12 place-items-center rounded-full bg-sage text-forest"><Inbox className="size-5" aria-hidden /></span>
      <p className="font-display text-xl">{title}</p>
      {body && <p className="max-w-sm text-sm text-muted">{body}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <span className="grid size-12 place-items-center rounded-full bg-[#f0d6d1] text-danger"><AlertTriangle className="size-5" aria-hidden /></span>
      <p className="font-display text-xl">Something went wrong</p>
      <p className="max-w-sm text-sm text-muted">{message}</p>
      {onRetry && <Button variant="outline" size="sm" onClick={onRetry}>Try again</Button>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("animate-pulse rounded-lg bg-charcoal/10", className)} />;
}

export function Panel({ children, className, title, action, id }: { children: React.ReactNode; className?: string; title?: string; action?: React.ReactNode; id?: string }) {
  return (
    <section id={id} className={cn("rounded-2xl border border-line bg-white", className)}>
      {title && (
        <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 md:px-5">
          <h3 className="text-sm font-semibold">{title}</h3>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}
