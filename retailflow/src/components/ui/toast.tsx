"use client";

import { create } from "zustand";
import { AnimatePresence, motion } from "motion/react";
import { CheckCircle2, Info, TriangleAlert, X } from "lucide-react";

type Tone = "success" | "info" | "error";
interface T { id: number; message: string; tone: Tone }
interface S { items: T[]; push: (message: string, tone?: Tone) => void; dismiss: (id: number) => void }
let n = 0;

export const useToasts = create<S>((set) => ({
  items: [],
  push: (message, tone = "success") => {
    const id = ++n;
    set((s) => ({ items: [...s.items.slice(-3), { id, message, tone }] }));
    setTimeout(() => set((s) => ({ items: s.items.filter((i) => i.id !== id) })), 4500);
  },
  dismiss: (id) => set((s) => ({ items: s.items.filter((i) => i.id !== id) })),
}));

export const toast = (message: string, tone?: Tone) => useToasts.getState().push(message, tone);

const icons = { success: CheckCircle2, info: Info, error: TriangleAlert };

export function Toaster() {
  const items = useToasts((s) => s.items);
  const dismiss = useToasts((s) => s.dismiss);
  return (
    <div role="region" aria-label="Notifications" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-0 z-[90] flex flex-col items-center gap-2 px-4 pb-[calc(var(--safe-bottom)+5.5rem)] md:items-end md:pb-6 md:pr-6">
      <AnimatePresence>
        {items.map((t) => {
          const Icon = icons[t.tone];
          return (
            <motion.div key={t.id} initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8 }} transition={{ duration: 0.25 }}
              className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl bg-forest px-4 py-3 text-sm text-ivory shadow-lg">
              <Icon className={`mt-0.5 size-4 shrink-0 ${t.tone === "error" ? "text-champagne" : "text-sage"}`} aria-hidden />
              <p className="flex-1">{t.message}</p>
              <button aria-label="Dismiss notification" onClick={() => dismiss(t.id)} className="-m-2 grid size-9 place-items-center rounded-full text-ivory/70 hover:text-ivory"><X className="size-4" /></button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
