"use client";

import * as D from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

/** `sheet` renders as a bottom sheet on mobile and a centred modal from md up. */
export function DialogContent({ title, description, children, className, sheet = true }: { title: string; description?: string; children: React.ReactNode; className?: string; sheet?: boolean }) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-[80] bg-charcoal/50 data-[state=open]:animate-in data-[state=open]:fade-in" />
      <D.Content
        aria-describedby={description ? undefined : undefined}
        className={cn(
          "fixed z-[81] flex max-h-[92dvh] flex-col bg-ivory text-charcoal shadow-2xl outline-none",
          sheet
            ? "inset-x-0 bottom-0 rounded-t-3xl pb-[var(--safe-bottom)] md:inset-auto md:left-1/2 md:top-1/2 md:w-[min(92vw,34rem)] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-3xl md:pb-0"
            : "left-1/2 top-1/2 w-[min(92vw,34rem)] -translate-x-1/2 -translate-y-1/2 rounded-3xl",
          className,
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 md:px-6">
          <div>
            <D.Title className="font-display text-xl tracking-tight">{title}</D.Title>
            {description ? <D.Description className="mt-1 text-sm text-muted">{description}</D.Description> : <D.Description className="sr-only">{title}</D.Description>}
          </div>
          <D.Close aria-label="Close dialog" className="-mr-2 grid size-11 shrink-0 place-items-center rounded-full hover:bg-charcoal/7"><X className="size-5" /></D.Close>
        </div>
        <div className="overflow-y-auto px-5 py-5 md:px-6">{children}</div>
      </D.Content>
    </D.Portal>
  );
}
