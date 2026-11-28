"use client";

import type { OrderStatus } from "@/domain/types";
import { Badge, Panel } from "@/components/ui/kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogClose } from "@/components/ui/dialog";

export const statusTone = (s: OrderStatus) =>
  (({ new: "gold", confirmed: "neutral", packed: "neutral", shipped: "dark", delivered: "good", completed: "good", cancelled: "bad", returned: "warn" }) as const)[s];

export const ORDER_STATUSES: OrderStatus[] = ["new", "confirmed", "packed", "shipped", "delivered", "completed", "cancelled", "returned"];
export const channelLabel = { store: "Store", whatsapp: "WhatsApp", instagram: "Instagram", online: "Online shop" } as const;

export function StatusBadge({ s }: { s: OrderStatus }) {
  return <Badge tone={statusTone(s)}>{s}</Badge>;
}

export function ConfirmDialog({ open, onOpenChange, title, body, confirmLabel, onConfirm, danger }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; body: string; confirmLabel: string; onConfirm: () => void; danger?: boolean }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={title} description={body}>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
          <Button variant={danger ? "danger" : "primary"} onClick={() => { onConfirm(); onOpenChange(false); }}>{confirmLabel}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function Kpi({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: string; tone?: "bad" | "good" }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-4 md:p-5">
      <p className="text-[11px] uppercase tracking-widest text-muted">{label}</p>
      <p className="num mt-1.5 font-display text-2xl tracking-tight md:text-3xl">{value}</p>
      {sub && <p className={`num mt-0.5 text-xs ${tone === "bad" ? "text-danger" : tone === "good" ? "text-emerald" : "text-muted"}`}>{sub}</p>}
    </div>
  );
}

export { Panel };
