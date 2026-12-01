"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bell, CheckCheck, RefreshCw } from "lucide-react";
import { Badge, Panel } from "@/components/ui/kit";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { useAuth } from "@/features/auth/auth-context";
import { friendlyErrorMessage } from "@/lib/labels";
import { fmtDateTime } from "@/lib/utils";
import { operationsApi } from "./operations-api";

type NotificationsRes = Awaited<ReturnType<typeof operationsApi.listNotifications>>;

function linkForResource(resourceType: string | null): string | null {
  switch (resourceType) {
    case "inventory":
      return "/app/inventory";
    case "shipment":
      return "/app/delivery";
    case "supplier_invoice":
      return "/app/purchases";
    default:
      return null;
  }
}

export function AuthenticatedNotificationsView() {
  const { session } = useAuth();
  const tenantId = session?.activeTenant.id;

  const [data, setData] = useState<NotificationsRes | null>(null);
  const [loading, setLoading] = useState(true);
  const [unreadOnly, setUnreadOnly] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const res = await operationsApi.listNotifications();
      setData(res);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not load notifications."), "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tenantId) void loadAll();
  }, [tenantId, loadAll]);

  const handleMarkRead = async (id: string) => {
    try {
      await operationsApi.markNotificationRead(id);
      await loadAll();
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not mark notification read."), "error");
    }
  };

  const handleMarkAll = async () => {
    try {
      await operationsApi.markAllNotificationsRead();
      toast("All alerts marked as read", "success");
      await loadAll();
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not mark all read."), "error");
    }
  };

  const items = (data?.items ?? []).filter((n) => (!unreadOnly ? true : !n.isRead));

  return (
    <div className="space-y-5">
      <Panel
        title={`Business alerts (${data?.unreadCount ?? 0} unread)`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-muted">
              <input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />
              Unread only
            </label>
            <Button variant="outline" size="sm" onClick={() => void loadAll()}>
              <RefreshCw className="size-3.5" aria-hidden /> Refresh
            </Button>
            {(data?.unreadCount ?? 0) > 0 && (
              <Button variant="primary" size="sm" onClick={() => void handleMarkAll()}>
                <CheckCheck className="size-3.5" aria-hidden /> Mark all read
              </Button>
            )}
          </div>
        }
      >
        {loading ? (
          <div className="p-8 text-center text-sm text-muted">Checking business alerts…</div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
            <Bell className="size-8 text-forest/60" aria-hidden />
            <p className="font-display text-lg">All clear</p>
            <p className="max-w-md text-sm text-muted">
              Low-stock warnings, delayed deliveries, pending COD settlements, and overdue supplier invoices appear here automatically.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-line">
            {items.map((n) => {
              const targetHref = linkForResource(n.resourceType);
              return (
                <div
                  key={n.id}
                  className={`flex flex-wrap items-start justify-between gap-3 px-5 py-4 ${!n.isRead ? "bg-sage/20" : ""}`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={n.severity === "URGENT" ? "bad" : n.severity === "WARNING" ? "warn" : "neutral"}>
                        {n.severity === "URGENT" ? "Urgent" : n.severity === "WARNING" ? "Attention" : "Info"}
                      </Badge>
                      <p className="text-sm font-semibold text-charcoal">{n.title}</p>
                      {!n.isRead && <span className="size-2 rounded-full bg-emerald" aria-label="Unread" />}
                    </div>
                    <p className="text-xs text-muted">{n.message}</p>
                    <p className="text-[11px] text-muted">{fmtDateTime(n.createdAt)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {targetHref && (
                      <Link
                        href={targetHref}
                        className="rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-medium text-forest hover:bg-ivory"
                      >
                        Open
                      </Link>
                    )}
                    {!n.isRead && (
                      <Button variant="outline" size="sm" onClick={() => void handleMarkRead(n.id)}>
                        Mark read
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>
    </div>
  );
}
