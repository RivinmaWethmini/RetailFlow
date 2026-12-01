"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Bell,
  Building2,
  ChevronsLeft,
  ChevronsRight,
  ClipboardList,
  CreditCard,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  MoreHorizontal,
  Package,
  Receipt,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Store,
  Truck,
  Users,
  Warehouse,
} from "lucide-react";
import { Mark, Wordmark } from "@/components/ui/wordmark";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Badge, Select } from "@/components/ui/kit";
import { toast } from "@/components/ui/toast";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { useUi } from "./hooks";
import { VelnoraChatbot } from "./velnora-chatbot";

export const AUTH_NAV = [
  { href: "/app", label: "Overview", icon: LayoutDashboard },
  { href: "/app/pos", label: "Point of sale", icon: ShoppingCart },
  { href: "/app/products", label: "Products", icon: Package },
  { href: "/app/inventory", label: "Inventory", icon: Warehouse },
  { href: "/app/customers", label: "Customers", icon: Users },
  { href: "/app/orders", label: "Orders", icon: ClipboardList },
  { href: "/app/delivery", label: "Delivery", icon: Truck },
  { href: "/app/purchases", label: "Purchases", icon: ShoppingBag },
  { href: "/app/invoices", label: "Invoices", icon: FileText },
  { href: "/app/payments", label: "Payments", icon: CreditCard },
  { href: "/app/expenses", label: "Expenses", icon: Receipt },
  { href: "/app/suppliers", label: "Suppliers", icon: Store },
  { href: "/app/reports", label: "Reports", icon: BarChart3 },
  { href: "/app/ai", label: "Intelligence", icon: Sparkles },
  { href: "/app/notifications", label: "Notifications", icon: Bell },
  { href: "/app/settings", label: "Settings", icon: Settings },
] as const;

const EXTRA_ROUTES: Record<string, string> = {
  "/app/customers": "Customers",
  "/app/purchases": "Purchases",
  "/app/expenses": "Expenses",
  "/app/delivery": "Delivery",
  "/app/reports": "Reports",
  "/app/ai": "Velnora Intelligence",
  "/app/notifications": "Notifications",
};

const BOTTOM = ["/app", "/app/pos", "/app/orders", "/app/settings"];

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("") || "VN";
}

function useActive() {
  const p = usePathname();
  return (href: string) => (href === "/app" ? p === "/app" : p.startsWith(href));
}

function AuthProfileMenu() {
  const router = useRouter();
  const { session, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const on = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", on);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", on);
      document.removeEventListener("keydown", esc);
    };
  }, []);

  if (!session) return null;

  async function onLogout() {
    setOpen(false);
    await logout();
    toast("Signed out", "info");
    router.replace("/login");
  }

  return (
    <div ref={ref} className="relative">
      <button
        aria-label="Account menu"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((o) => !o)}
        className="grid size-11 place-items-center rounded-full bg-forest text-sm font-semibold text-ivory"
      >
        {initials(session.user.fullName)}
      </button>
      {open && (
        <ul
          role="menu"
          className="absolute right-0 top-full z-40 mt-2 w-64 rounded-2xl border border-line bg-white p-1.5 shadow-xl"
        >
          <li className="border-b border-line px-3 py-2.5 text-xs">
            <p className="font-semibold text-charcoal">{session.user.fullName}</p>
            <p className="truncate text-muted">{session.user.email}</p>
            <Badge tone="good" className="mt-1.5">{session.role.name}</Badge>
          </li>
          <li role="none">
            <Link role="menuitem" href="/app/settings" className="flex min-h-11 items-center rounded-xl px-3 text-sm hover:bg-sage/50" onClick={() => setOpen(false)}>
              Account & business settings
            </Link>
          </li>
          <li role="none">
            <Link role="menuitem" href="/demo/app" className="flex min-h-11 items-center rounded-xl px-3 text-sm hover:bg-sage/50" onClick={() => setOpen(false)}>
              Public interactive demo
            </Link>
          </li>
          <li role="none">
            <Link role="menuitem" href="/" className="flex min-h-11 items-center rounded-xl px-3 text-sm hover:bg-sage/50" onClick={() => setOpen(false)}>
              Velnora website
            </Link>
          </li>
          <li role="none" className="mt-1 border-t border-line pt-1">
            <button
              role="menuitem"
              onClick={onLogout}
              className="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-sm text-danger hover:bg-[#f7e5e2]"
            >
              <LogOut className="size-4" aria-hidden /> Sign out
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}

export function AuthAppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const { status, session, switchTenant } = useAuth();
  const { collapsed, toggle } = useUi();
  const active = useActive();
  const [more, setMore] = useState(false);
  const [switching, setSwitching] = useState(false);

  useEffect(() => setMore(false), [path]);

  useEffect(() => {
    if (status === "unauthenticated") {
      const next = encodeURIComponent(path || "/app");
      router.replace(`/login?next=${next}`);
    }
  }, [status, path, router]);

  async function onSwitchBusiness(tenantId: string) {
    if (!session || tenantId === session.activeTenant.id) return;
    setSwitching(true);
    try {
      const next = await switchTenant(tenantId);
      toast(`Switched to ${next.activeTenant.name} (${next.role.name})`);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not switch business", "error");
    } finally {
      setSwitching(false);
    }
  }

  if (status === "loading" || !session) {
    return (
      <div className="grid min-h-dvh place-items-center bg-ivory px-6">
        <div className="w-full max-w-md space-y-4 text-center" aria-busy="true" aria-label="Verifying session">
          <div className="flex justify-center"><Wordmark /></div>
          <p className="text-sm text-muted">
            {status === "unauthenticated" ? "Redirecting to sign in…" : "Restoring your workspace session…"}
          </p>
          <div className="h-2 overflow-hidden rounded-full bg-sage"><div className="h-full w-1/2 animate-pulse rounded-full bg-emerald" /></div>
        </div>
      </div>
    );
  }

  const current = AUTH_NAV.find((n) => active(n.href) && (n.href !== "/app" || path === "/app"));

  return (
    <div className="min-h-dvh overflow-x-clip bg-ivory text-[13.5px]">
      <aside className={cn("on-dark fixed inset-y-0 left-0 z-30 hidden bg-forest transition-[width] duration-300 lg:block", collapsed ? "w-[4.5rem]" : "w-60")}>
        <nav aria-label="Workspace navigation" className="flex h-full flex-col">
          <div className={cn("flex h-16 items-center border-b border-ivory/10", collapsed ? "justify-center" : "px-5")}>
            {collapsed ? <Mark tone="ivory" /> : <Wordmark tone="ivory" href="/app" />}
          </div>
          <ul className="flex-1 space-y-0.5 overflow-y-auto p-2.5 pb-16">
            {AUTH_NAV.map(({ href, label, icon: Icon }) => (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active(href) ? "page" : undefined}
                  title={collapsed ? label : undefined}
                  className={cn(
                    "flex min-h-11 items-center gap-3 rounded-xl px-3 text-[13px] font-medium transition-colors",
                    active(href) ? "bg-ivory text-forest" : "text-ivory/75 hover:bg-ivory/10 hover:text-ivory",
                    collapsed && "justify-center px-0",
                  )}
                >
                  <Icon className="size-[18px] shrink-0" aria-hidden />
                  <span className={cn(collapsed && "sr-only")}>{label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <button
          onClick={toggle}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="absolute bottom-4 left-1/2 grid size-11 -translate-x-1/2 place-items-center rounded-full text-ivory/70 hover:bg-ivory/10 hover:text-ivory"
        >
          {collapsed ? <ChevronsRight className="size-5" /> : <ChevronsLeft className="size-5" />}
        </button>
      </aside>

      <div className={cn("transition-[padding] duration-300", collapsed ? "lg:pl-[4.5rem]" : "lg:pl-60")}>
        <header className="sticky top-0 z-20 border-b border-line bg-ivory/95 backdrop-blur" style={{ paddingTop: "var(--safe-top)" }}>
          <div className="flex items-center justify-between gap-2 px-3 py-2 md:gap-3 md:px-6">
            <div className="flex min-w-0 items-center gap-2">
              <button aria-label="Open navigation" onClick={() => setMore(true)} className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-charcoal/7 lg:hidden">
                <Menu className="size-5" />
              </button>
              <div className="flex min-w-0 items-center gap-2">
                <Building2 className="hidden size-4 shrink-0 text-emerald sm:block" aria-hidden />
                {session.memberships.length > 1 ? (
                  <>
                    <label className="sr-only" htmlFor="auth-tenant-switch">Active business</label>
                    <Select
                      id="auth-tenant-switch"
                      aria-label="Active business"
                      value={session.activeTenant.id}
                      disabled={switching}
                      onChange={(e) => void onSwitchBusiness(e.target.value)}
                      className="max-w-[14rem] !min-h-10 text-[13px] sm:max-w-[17rem]"
                    >
                      {session.memberships.map((m) => (
                        <option key={m.tenantId} value={m.tenantId}>
                          {m.tenantName} ({m.roleName})
                        </option>
                      ))}
                    </Select>
                  </>
                ) : (
                  <span className="truncate font-medium text-charcoal">{session.activeTenant.name}</span>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <span className="hidden items-center gap-1.5 rounded-full bg-sage px-3 py-1 text-xs font-medium text-forest md:inline-flex">
                <ShieldCheck className="size-3.5" aria-hidden />
                {session.role.name}
              </span>
              <AuthProfileMenu />
            </div>
          </div>
        </header>

        <main id="main" className="px-3 pb-[calc(var(--safe-bottom)+6.5rem)] pt-5 md:px-6 lg:pb-10">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-emerald">{session.activeTenant.name} · {session.activeTenant.currency}</p>
              <h1 className="font-display text-3xl tracking-tight md:text-4xl">
                {current?.label ?? EXTRA_ROUTES[path] ?? "Workspace"}
              </h1>
            </div>
            <p className="text-xs text-muted">{session.activeTenant.timezone}</p>
          </div>
          {children}
        </main>
      </div>

      <nav aria-label="Quick navigation" className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-ivory/97 pb-[var(--safe-bottom)] backdrop-blur lg:hidden">
        <ul className="grid grid-cols-5">
          {BOTTOM.map((h) => {
            const n = AUTH_NAV.find((x) => x.href === h)!;
            const I = n.icon;
            return (
              <li key={h}>
                <Link
                  href={h}
                  aria-current={active(h) ? "page" : undefined}
                  className={cn("flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium", active(h) ? "text-forest" : "text-charcoal/60")}
                >
                  <I className={cn("size-5", active(h) && "text-emerald")} aria-hidden />
                  {n.label}
                </Link>
              </li>
            );
          })}
          <li>
            <button onClick={() => setMore(true)} className="flex min-h-14 w-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-charcoal/60">
              <MoreHorizontal className="size-5" aria-hidden />
              More
            </button>
          </li>
        </ul>
      </nav>

      <Dialog open={more} onOpenChange={setMore}>
        <DialogContent title="Workspace navigation">
          <ul className="grid grid-cols-2 gap-2">
            {AUTH_NAV.map(({ href, label, icon: I }) => (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active(href) ? "page" : undefined}
                  className={cn("flex min-h-12 items-center gap-3 rounded-xl border px-3 text-sm", active(href) ? "border-forest bg-sage" : "border-line")}
                >
                  <I className="size-4" aria-hidden />
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
      <VelnoraChatbot />
    </div>
  );
}
