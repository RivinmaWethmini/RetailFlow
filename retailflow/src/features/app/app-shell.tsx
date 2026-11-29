"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bell, Boxes, ChevronsLeft, ChevronsRight, CreditCard, FileText, Gauge, LayoutDashboard, Menu, MoreHorizontal, Package, Receipt, Search, Settings, ShoppingCart,
  Sparkles, Store, Truck, Users, Wallet, Warehouse, ClipboardList, BarChart3, X, ClipboardCheck,
} from "lucide-react";
import { Wordmark, Mark } from "@/components/ui/wordmark";
import { cn } from "@/lib/utils";
import { useAppStore } from "@/store/retail";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Select } from "@/components/ui/kit";
import { toast } from "@/components/ui/toast";
import { useHydrated, useNotifications, useSnapshot, useUi } from "./hooks";

export const NAV = [
  { href: "/demo/app", label: "Overview", icon: LayoutDashboard },
  { href: "/demo/app/pos", label: "POS", icon: ShoppingCart },
  { href: "/demo/app/products", label: "Products", icon: Package },
  { href: "/demo/app/inventory", label: "Inventory", icon: Warehouse },
  { href: "/demo/app/customers", label: "Customers", icon: Users },
  { href: "/demo/app/orders", label: "Orders", icon: ClipboardList },
  { href: "/demo/app/suppliers", label: "Suppliers", icon: Store },
  { href: "/demo/app/purchases", label: "Purchases", icon: Boxes },
  { href: "/demo/app/invoices", label: "Invoices", icon: FileText },
  { href: "/demo/app/payments", label: "Payments", icon: CreditCard },
  { href: "/demo/app/expenses", label: "Expenses", icon: Wallet },
  { href: "/demo/app/delivery", label: "Delivery", icon: Truck },
  { href: "/demo/app/reports", label: "Reports", icon: BarChart3 },
  { href: "/demo/app/ai", label: "Velnora Intelligence", icon: Sparkles },
  { href: "/demo/app/notifications", label: "Notifications", icon: Bell },
  { href: "/demo/app/settings", label: "Settings", icon: Settings },
] as const;

const BOTTOM = ["/demo/app", "/demo/app/pos", "/demo/app/orders", "/demo/app/inventory"];

function useActive() {
  const p = usePathname();
  return (href: string) => (href === "/demo/app" ? p === "/demo/app" : p.startsWith(href));
}

function Sidebar({ collapsed }: { collapsed: boolean }) {
  const active = useActive();
  return (
    <nav aria-label="Application" className="flex h-full flex-col">
      <div className={cn("flex h-16 items-center border-b border-ivory/10", collapsed ? "justify-center" : "px-5")}>
        {collapsed ? <Mark tone="ivory" /> : <Wordmark tone="ivory" href="/demo/app" />}
      </div>
      <ul className="flex-1 space-y-0.5 overflow-y-auto p-2.5">
        {NAV.map(({ href, label, icon: Icon }) => (
          <li key={href}>
            <Link href={href} aria-current={active(href) ? "page" : undefined} title={collapsed ? label : undefined}
              className={cn("flex min-h-11 items-center gap-3 rounded-xl px-3 text-[13px] font-medium transition-colors", active(href) ? "bg-ivory text-forest" : "text-ivory/75 hover:bg-ivory/10 hover:text-ivory", collapsed && "justify-center px-0")}>
              <Icon className="size-[18px] shrink-0" aria-hidden />
              <span className={cn(collapsed && "sr-only")}>{label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function GlobalSearch() {
  const router = useRouter();
  const products = useAppStore((s) => s.products);
  const customers = useAppStore((s) => s.customers);
  const orders = useAppStore((s) => s.orders);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2) return [];
    return [
      ...products.filter((p) => `${p.name} ${p.sku}`.toLowerCase().includes(t)).slice(0, 4).map((p) => ({ k: `p${p.id}`, label: p.name, kind: "Product", href: "/demo/app/products" })),
      ...customers.filter((c) => `${c.name} ${c.phone}`.toLowerCase().includes(t)).slice(0, 3).map((c) => ({ k: `c${c.id}`, label: c.name, kind: "Customer", href: "/demo/app/customers" })),
      ...orders.filter((o) => o.number.toLowerCase().includes(t)).slice(0, 3).map((o) => ({ k: `o${o.id}`, label: o.number, kind: "Order", href: "/demo/app/orders" })),
    ];
  }, [q, products, customers, orders]);
  useEffect(() => {
    const on = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", on); return () => document.removeEventListener("mousedown", on);
  }, []);
  return (
    <div ref={ref} className="relative min-w-0 flex-1 md:max-w-md">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-charcoal/45" aria-hidden />
      <input role="combobox" aria-expanded={open && results.length > 0} aria-controls="gs-list" aria-label="Global search" placeholder="Search products, customers, orders…" value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }} onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
        className="min-h-11 w-full rounded-full border border-charcoal/15 bg-white pl-10 pr-4 text-base md:text-sm" />
      {open && q.trim().length >= 2 && (
        <ul id="gs-list" role="listbox" className="absolute left-0 right-0 top-full z-40 mt-2 max-h-80 overflow-y-auto rounded-2xl border border-line bg-white p-1.5 shadow-xl">
          {results.length === 0 && <li className="px-3 py-3 text-sm text-muted">No results for “{q}”.</li>}
          {results.map((r) => <li key={r.k} role="option" aria-selected="false"><button className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3 text-left text-sm hover:bg-sage/50" onClick={() => { router.push(r.href); setOpen(false); setQ(""); }}><span>{r.label}</span><span className="text-xs text-muted">{r.kind}</span></button></li>)}
        </ul>
      )}
    </div>
  );
}

function NotificationBell() {
  const snap = useSnapshot();
  const notes = useNotifications(snap);
  const read = useAppStore((s) => s.readNotifications);
  const markRead = useAppStore((s) => s.markRead);
  const markAll = useAppStore((s) => s.markAllRead);
  const [open, setOpen] = useState(false);
  const unread = notes.filter((n) => !read.includes(n.id));
  return (
    <>
      <button aria-label={`Notifications, ${unread.length} unread`} onClick={() => setOpen(true)} className="relative grid size-11 shrink-0 place-items-center rounded-full hover:bg-charcoal/7">
        <Bell className="size-5" />
        {unread.length > 0 && <span className="num absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] font-bold text-white">{unread.length}</span>}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Notification centre" description="Derived from your current demo data.">
          <ul className="divide-y divide-line">
            {notes.length === 0 && <li className="py-6 text-center text-sm text-muted">You’re all caught up.</li>}
            {notes.map((n) => (
              <li key={n.id} className={cn("py-3", read.includes(n.id) && "opacity-55")}>
                <Link href={n.href} onClick={() => { markRead(n.id); setOpen(false); }} className="block min-h-11"><p className="text-sm font-medium">{n.title}</p><p className="text-xs text-muted">{n.body}</p></Link>
              </li>
            ))}
          </ul>
          {notes.length > 0 && <button onClick={() => { markAll(notes.map((n) => n.id)); toast("All notifications marked as read", "info"); }} className="mt-3 min-h-11 text-sm font-medium text-emerald underline">Mark all as read</button>}
        </DialogContent>
      </Dialog>
    </>
  );
}

function ProfileMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", on); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", on); document.removeEventListener("keydown", esc); };
  }, []);
  return (
    <div ref={ref} className="relative">
      <button aria-label="Profile menu" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(!open)} className="grid size-11 place-items-center rounded-full bg-forest text-sm font-semibold text-ivory">DU</button>
      {open && (
        <ul role="menu" className="absolute right-0 top-full z-40 mt-2 w-56 rounded-2xl border border-line bg-white p-1.5 shadow-xl">
          <li className="px-3 py-2 text-xs text-muted">Public Demo Sandbox<br />Fictional sample data only</li>
          {[["Demo settings", "/demo/app/settings"], ["Sign in to real workspace", "/login"], ["Customer display", "/display"], ["Back to website", "/"]].map(([l, h]) => <li key={h} role="none"><Link role="menuitem" href={h} className="flex min-h-11 items-center rounded-xl px-3 text-sm hover:bg-sage/50" onClick={() => setOpen(false)}>{l}</Link></li>)}
          <li role="none"><button role="menuitem" className="flex min-h-11 w-full items-center rounded-xl px-3 text-sm hover:bg-sage/50" onClick={() => { setOpen(false); toast("Signed out (demo only — there is no session)", "info"); }}>Sign out (demo)</button></li>
        </ul>
      )}
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { collapsed, toggle, range, setRange, business, setBusiness } = useUi();
  const hydrated = useHydrated();
  const active = useActive();
  const path = usePathname();
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [path]);
  const current = NAV.find((n) => active(n.href) && (n.href !== "/demo/app" || path === "/demo/app"));

  return (
    <div className="min-h-dvh bg-ivory text-[13.5px]">
      <aside className={cn("on-dark fixed inset-y-0 left-0 z-30 hidden bg-forest transition-[width] duration-300 lg:block", collapsed ? "w-[4.5rem]" : "w-60")}>
        <Sidebar collapsed={collapsed} />
        <button onClick={toggle} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} className="absolute bottom-4 left-1/2 grid size-11 -translate-x-1/2 place-items-center rounded-full text-ivory/70 hover:bg-ivory/10 hover:text-ivory">
          {collapsed ? <ChevronsRight className="size-5" /> : <ChevronsLeft className="size-5" />}
        </button>
      </aside>

      <div className={cn("transition-[padding] duration-300", collapsed ? "lg:pl-[4.5rem]" : "lg:pl-60")}>
        <header className="sticky top-0 z-20 border-b border-line bg-ivory/95 backdrop-blur" style={{ paddingTop: "var(--safe-top)" }}>
          <div className="flex items-center gap-2 px-3 py-2 md:gap-3 md:px-6">
            <button aria-label="Open navigation" onClick={() => setMore(true)} className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-charcoal/7 lg:hidden"><Menu className="size-5" /></button>
            <GlobalSearch />
            <div className="hidden items-center gap-2 xl:flex">
              <label className="sr-only" htmlFor="biz">Business (demo)</label>
              <Select id="biz" value={business} onChange={(e) => { setBusiness(e.target.value); toast("Demo selector: one shared dataset is used for every business", "info"); }} className="w-60 !min-h-10 text-[13px]">
                <option value="main">Lanka Linen — Colombo</option><option value="popup">Lanka Linen — Pop-up</option>
              </Select>
              <label className="sr-only" htmlFor="rng">Date range</label>
              <Select id="rng" value={range} onChange={(e) => setRange(Number(e.target.value))} className="w-40 !min-h-10 text-[13px]"><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={60}>Last 60 days</option></Select>
            </div>
            <NotificationBell />
            <ProfileMenu />
          </div>
        </header>

        <main id="main" className="px-3 pb-[calc(var(--safe-bottom)+6.5rem)] pt-5 md:px-6 lg:pb-10">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <h1 className="font-display text-3xl tracking-tight md:text-4xl">{current?.label ?? "Dashboard"}</h1>
            <p className="text-xs text-muted">Public Demo Sandbox · fictional sample data · <Link href="/register" className="font-semibold text-emerald underline">Create real business workspace</Link></p>
          </div>
          {hydrated ? children : <div className="space-y-3" aria-busy="true" aria-label="Loading"><div className="h-28 animate-pulse rounded-2xl bg-charcoal/8" /><div className="h-72 animate-pulse rounded-2xl bg-charcoal/8" /></div>}
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav aria-label="Quick navigation" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-ivory/97 pb-[var(--safe-bottom)] backdrop-blur lg:hidden">
        <ul className="grid grid-cols-5">
          {BOTTOM.map((h) => { const n = NAV.find((x) => x.href === h)!; const I = n.icon; return (
            <li key={h}><Link href={h} aria-current={active(h) ? "page" : undefined} className={cn("flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium", active(h) ? "text-forest" : "text-charcoal/60")}><I className={cn("size-5", active(h) && "text-emerald")} aria-hidden />{n.label}</Link></li>
          ); })}
          <li><button onClick={() => setMore(true)} className="flex min-h-14 w-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-charcoal/60"><MoreHorizontal className="size-5" aria-hidden />More</button></li>
        </ul>
      </nav>

      <Dialog open={more} onOpenChange={setMore}>
        <DialogContent title="Navigate">
          <ul className="grid grid-cols-2 gap-2">
            {NAV.map(({ href, label, icon: I }) => <li key={href}><Link href={href} aria-current={active(href) ? "page" : undefined} className={cn("flex min-h-12 items-center gap-3 rounded-xl border px-3 text-sm", active(href) ? "border-forest bg-sage" : "border-line")}><I className="size-4" aria-hidden />{label}</Link></li>)}
          </ul>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// keep tree-shaking quiet for icons used only conditionally
export const _icons = [Gauge, Receipt, X, ClipboardCheck];
