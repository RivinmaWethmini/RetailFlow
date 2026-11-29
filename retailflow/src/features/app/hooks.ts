"use client";

import { useEffect, useMemo, useState } from "react";
import { create } from "zustand";
import { snapshotOf, useAppStore } from "@/store/retail";
import { buildForecasts } from "@/domain/forecast";
import { reconcileCod } from "@/domain/cod";
import { isActive } from "@/domain/analytics";
import type { Snapshot } from "@/domain/types";

interface Ui { range: number; setRange: (n: number) => void; collapsed: boolean; toggle: () => void; business: string; setBusiness: (b: string) => void }
export const useUi = create<Ui>((set) => ({
  range: 30, setRange: (range) => set({ range }),
  collapsed: false, toggle: () => set((s) => ({ collapsed: !s.collapsed })),
  business: "main", setBusiness: (business) => set({ business }),
}));

export function useHydrated() {
  const [h, setH] = useState(false);
  useEffect(() => {
    const un = useAppStore.persist.onFinishHydration(() => setH(true));
    if (useAppStore.persist.hasHydrated()) setH(true);
    return un;
  }, []);
  return h;
}

export function useSnapshot(): Snapshot {
  const orders = useAppStore((s) => s.orders);
  const variants = useAppStore((s) => s.variants);
  const products = useAppStore((s) => s.products);
  const customers = useAppStore((s) => s.customers);
  const suppliers = useAppStore((s) => s.suppliers);
  const deliveries = useAppStore((s) => s.deliveries);
  const settlements = useAppStore((s) => s.settlements);
  const expenses = useAppStore((s) => s.expenses);
  return useMemo(() => snapshotOf({ orders, variants, products, customers, suppliers, deliveries, settlements, expenses } as Parameters<typeof snapshotOf>[0]), [orders, variants, products, customers, suppliers, deliveries, settlements, expenses]);
}

export interface Note { id: string; title: string; body: string; href: string; tone: "bad" | "warn" | "info" }
export function useNotifications(snap: Snapshot): Note[] {
  return useMemo(() => {
    const out: Note[] = [];
    buildForecasts(snap).filter((f) => f.status === "critical").slice(0, 6).forEach((f) => out.push({ id: `stock-${f.variant.id}`, tone: "bad", title: `Stockout risk: ${f.product.name}`, body: `${f.variant.color}/${f.variant.size} has ${f.daysCover?.toFixed(1)} days of cover vs ${f.leadTimeDays}-day lead time.`, href: "/demo/app/inventory" }));
    const cod = reconcileCod(snap.deliveries, snap.settlements);
    cod.rows.filter((r) => r.status === "missing" || r.status === "partial").slice(0, 4).forEach((r) => out.push({ id: `cod-${r.tracking}`, tone: "warn", title: `COD ${r.status}: ${r.tracking}`, body: `${r.courier} — expected LKR ${r.expected.toLocaleString("en-US")}.`, href: "/demo/app/delivery" }));
    snap.orders.filter((o) => o.status === "new" && isActive(o)).slice(0, 4).forEach((o) => out.push({ id: `new-${o.id}`, tone: "info", title: `New ${o.channel} order ${o.number}`, body: "Waiting to be confirmed.", href: "/demo/app/orders" }));
    return out;
  }, [snap]);
}
