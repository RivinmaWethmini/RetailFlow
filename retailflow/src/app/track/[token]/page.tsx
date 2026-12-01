"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import {
  AlertCircle,
  Box,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  ExternalLink,
  MapPin,
  Package,
  Phone,
  ShoppingBag,
  Truck,
} from "lucide-react";
import { Mark } from "@/components/ui/wordmark";
import { Button } from "@/components/ui/button";
import { formatDisplayLabel } from "@/lib/labels";
import {
  operationsApi,
  publicTrackingImageUrl,
  type PublicTrackingRecord,
} from "@/features/app/operations-api";

const STEPS = [
  { key: "UNFULFILLED", label: "Order placed", icon: ShoppingBag },
  { key: "CONFIRMED", label: "Confirmed", icon: ClipboardCheck },
  { key: "PACKED", label: "Packed", icon: Box },
  { key: "SHIPPED", label: "Shipped", icon: Package },
  { key: "IN_TRANSIT", label: "In transit", icon: Truck },
  { key: "OUT_FOR_DELIVERY", label: "Out for delivery", icon: MapPin },
  { key: "DELIVERED", label: "Delivered", icon: CheckCircle2 },
] as const;

const EXCEPTION_STATUSES = new Set(["FAILED_DELIVERY", "CANCELLED", "RETURNED"]);

function stepIndexForStatus(status: string): number {
  switch (status) {
    case "UNFULFILLED":
    case "PENDING":
      return 0;
    case "CONFIRMED":
    case "PACKING":
      return 1;
    case "PACKED":
      return 2;
    case "SHIPPED":
    case "PARTIALLY_SHIPPED":
      return 3;
    case "IN_TRANSIT":
      return 4;
    case "OUT_FOR_DELIVERY":
      return 5;
    case "DELIVERED":
      return 6;
    default:
      return 0;
  }
}

function fmtShortDate(iso?: string | null): string {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date(iso));
  } catch {
    return "";
  }
}

function fmtFullTimestamp(iso?: string | null): string {
  if (!iso) return "";
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return "";
  }
}

export default function PublicTrackingPage() {
  const params = useParams<{ token: string }>();
  const token = typeof params?.token === "string" ? params.token : "";

  const [data, setData] = useState<PublicTrackingRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeParcelIdx, setActiveParcelIdx] = useState(0);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    if (!token) return;
    let active = true;
    setLoading(true);
    setError(null);
    operationsApi
      .lookupPublicTracking(token)
      .then((res) => {
        if (active) {
          setData(res);
          setActiveParcelIdx(0);
        }
      })
      .catch(() => {
        if (active) {
          setError("This tracking link is invalid, expired, or has been revoked by the store.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const activeParcel = data?.parcels[activeParcelIdx] ?? null;

  const activeStatus = activeParcel ? activeParcel.status : data?.fulfillmentStatus ?? "UNFULFILLED";
  const isException = EXCEPTION_STATUSES.has(activeStatus) || data?.orderStatus === "CANCELLED";
  const currentStep = stepIndexForStatus(activeStatus);

  const estimatedWindow = useMemo(() => {
    const start = activeParcel?.estimatedDeliveryStart ?? data?.expectedDeliveryDate;
    const end = activeParcel?.estimatedDeliveryEnd;
    if (start && end) {
      const s = fmtShortDate(start);
      const e = fmtShortDate(end);
      return s === e ? s : `${s} – ${e}`;
    }
    if (start) return fmtShortDate(start);
    return null;
  }, [activeParcel, data]);

  const timelineEvents = useMemo(() => {
    if (!data) return [];
    const list: Array<{
      title: string;
      description?: string | null;
      locationLabel?: string | null;
      occurredAt: string;
      status: string;
    }> = [];
    if (activeParcel && activeParcel.events.length > 0) {
      for (const ev of activeParcel.events) {
        list.push(ev);
      }
    }
    if (data.confirmedAt) {
      list.push({
        status: "CONFIRMED",
        title: "Order confirmed by store",
        description: "Items reserved and queued for preparation.",
        locationLabel: data.store.name,
        occurredAt: data.confirmedAt,
      });
    }
    list.push({
      status: "UNFULFILLED",
      title: "Order placed",
      description: `Order ${data.orderNumber} received.`,
      locationLabel: data.store.name,
      occurredAt: data.placedAt,
    });
    return list.sort((a, b) => {
      const diff = new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime();
      if (diff !== 0) return diff;
      return stepIndexForStatus(b.status) - stepIndexForStatus(a.status);
    });
  }, [data, activeParcel]);

  const displayItems = activeParcel ? activeParcel.items : data?.orderItems ?? [];

  const copyTrackingCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  if (loading) {
    return (
      <div className="min-h-dvh bg-ivory px-4 py-12">
        <div className="mx-auto max-w-3xl space-y-4">
          <div className="h-14 animate-pulse rounded-2xl bg-white/80" />
          <div className="h-44 animate-pulse rounded-3xl bg-white/80" />
          <div className="h-64 animate-pulse rounded-3xl bg-white/80" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="grid min-h-dvh place-items-center bg-ivory px-4 py-12">
        <div className="w-full max-w-md rounded-3xl border border-line bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-4 grid size-14 place-items-center rounded-full bg-sage text-forest">
            <AlertCircle className="size-7" aria-hidden />
          </div>
          <h1 className="font-display text-2xl text-forest">Tracking unavailable</h1>
          <p className="mt-2 text-sm text-muted">
            {error ?? "We could not locate this shipment. Please contact the store for a fresh tracking link."}
          </p>
        </div>
      </div>
    );
  }

  const latestEvent = timelineEvents[0];
  const contactDigits = data.store.phone?.replace(/\D/g, "") ?? "";
  const contactHref = contactDigits ? `tel:${data.store.phone}` : undefined;
  const externalCourierUrl =
    activeParcel?.courierTrackingUrlTemplate && activeParcel.trackingNumber
      ? activeParcel.courierTrackingUrlTemplate.replace("{trackingNumber}", encodeURIComponent(activeParcel.trackingNumber))
      : null;

  return (
    <div className="min-h-dvh bg-ivory text-charcoal">
      {/* Store Top Header */}
      <header className="sticky top-0 z-20 border-b border-line bg-ivory/95 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Mark tone="forest" />
            <div className="min-w-0">
              <p className="truncate font-display text-lg font-semibold text-forest">{data.store.name}</p>
              <p className="text-[11px] uppercase tracking-wider text-muted">Order tracking</p>
            </div>
          </div>
          {contactHref && (
            <a
              href={contactHref}
              className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full border border-forest/20 bg-white px-4 text-xs font-semibold text-forest transition-colors hover:bg-sage/60"
            >
              <Phone className="size-3.5" aria-hidden />
              <span>Contact store</span>
            </a>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-6 sm:py-8">
        {/* Hero Status & Estimated Delivery Banner (SHEIN-inspired clean hierarchy, Velnora aesthetic) */}
        <section className="overflow-hidden rounded-3xl border border-line bg-white shadow-sm">
          <div className="bg-forest px-5 py-5 text-ivory sm:px-7 sm:py-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium uppercase tracking-widest text-ivory/70">
                  Order {data.orderNumber}
                </p>
                <h1 className="mt-1 font-display text-2xl tracking-tight sm:text-3xl">
                  {formatDisplayLabel(activeStatus)}
                </h1>
                {latestEvent && (
                  <p className="mt-1.5 text-xs text-ivory/85 sm:text-sm">
                    {latestEvent.title}
                    {latestEvent.locationLabel ? ` · ${latestEvent.locationLabel}` : ""}
                  </p>
                )}
              </div>

              {estimatedWindow && !isException && activeStatus !== "DELIVERED" && (
                <div className="rounded-2xl bg-ivory/12 px-4 py-3 backdrop-blur-sm">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-ivory/75">
                    <Calendar className="size-3.5" aria-hidden />
                    Estimated delivery
                  </div>
                  <p className="mt-0.5 font-display text-lg font-semibold text-ivory">{estimatedWindow}</p>
                </div>
              )}

              {activeStatus === "DELIVERED" && activeParcel?.deliveredAt && (
                <div className="rounded-2xl bg-emerald/35 px-4 py-3">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-ivory/85">Delivered on</p>
                  <p className="mt-0.5 font-display text-base font-semibold text-ivory">
                    {fmtFullTimestamp(activeParcel.deliveredAt)}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Multi-parcel tabs when an order ships in multiple parcels */}
          {data.parcels.length > 1 && (
            <div className="flex gap-2 overflow-x-auto border-b border-line bg-ivory/50 px-5 py-3 sm:px-7">
              {data.parcels.map((p, idx) => (
                <button
                  key={p.parcelNumber}
                  type="button"
                  onClick={() => setActiveParcelIdx(idx)}
                  className={`shrink-0 rounded-full px-4 py-1.5 text-xs font-semibold transition-colors ${
                    idx === activeParcelIdx
                      ? "bg-forest text-ivory"
                      : "border border-line bg-white text-charcoal hover:border-forest/40"
                  }`}
                >
                  Parcel {idx + 1} · {formatDisplayLabel(p.status)}
                </button>
              ))}
            </div>
          )}

          {/* Progress Stepper — Exception state OR Normal 7-stage SHEIN-inspired visual bar */}
          <div className="px-5 py-6 sm:px-7">
            {isException ? (
              <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
                <AlertCircle className="mt-0.5 size-5 shrink-0 text-amber-700" aria-hidden />
                <div>
                  <p className="font-semibold">{formatDisplayLabel(activeStatus)}</p>
                  <p className="mt-0.5 text-xs text-amber-900/80">
                    {activeStatus === "FAILED_DELIVERY"
                      ? "The courier was unable to complete delivery. Please contact the store to arrange re-delivery."
                      : activeStatus === "RETURNED"
                        ? "This parcel has been marked as returned."
                        : "This order has been cancelled."}
                  </p>
                </div>
              </div>
            ) : (
              <>
                {/* Desktop Horizontal Stepper */}
                <div className="hidden md:block">
                  <div className="relative flex items-start justify-between">
                    <div
                      aria-hidden
                      className="absolute left-5 right-5 top-4 h-0.5 bg-line"
                    />
                    <div
                      aria-hidden
                      className="absolute left-5 top-4 h-0.5 bg-emerald transition-all duration-500"
                      style={{ width: `calc(${(currentStep / (STEPS.length - 1)) * 100}% - 2.5rem)` }}
                    />
                    {STEPS.map((step, idx) => {
                      const done = idx < currentStep || (idx === currentStep && activeStatus === "DELIVERED");
                      const active = idx === currentStep && activeStatus !== "DELIVERED";
                      const Icon = step.icon;
                      return (
                        <div key={step.key} className="relative z-10 flex w-24 flex-col items-center text-center">
                          <div
                            className={`grid size-8 place-items-center rounded-full border-2 transition-colors ${
                              done
                                ? "border-emerald bg-emerald text-ivory"
                                : active
                                  ? "border-forest bg-forest text-ivory ring-4 ring-emerald/20"
                                  : "border-line bg-white text-muted"
                            }`}
                          >
                            {done ? <Check className="size-4" aria-hidden /> : <Icon className="size-3.5" aria-hidden />}
                          </div>
                          <span
                            className={`mt-2 text-[11px] leading-tight ${
                              done || active ? "font-semibold text-forest" : "text-muted"
                            }`}
                          >
                            {step.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Mobile Compact Vertical Progress */}
                <div className="space-y-3 md:hidden">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-forest">
                      Step {currentStep + 1} of {STEPS.length}: {STEPS[currentStep]?.label}
                    </span>
                    <span className="text-muted">{Math.round(((currentStep + 1) / STEPS.length) * 100)}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-sage">
                    <div
                      className="h-full rounded-full bg-emerald transition-all duration-500"
                      style={{ width: `${((currentStep + 1) / STEPS.length) * 100}%` }}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    {STEPS.map((step, idx) => {
                      const reached = idx <= currentStep;
                      return (
                        <div key={step.key} className="flex items-center gap-2 text-xs">
                          <span
                            className={`grid size-4 shrink-0 place-items-center rounded-full ${
                              reached ? "bg-emerald text-ivory" : "bg-line text-muted"
                            }`}
                          >
                            {reached ? <Check className="size-2.5" aria-hidden /> : null}
                          </span>
                          <span className={reached ? "font-medium text-forest" : "text-muted"}>{step.label}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
        </section>

        {/* Courier & Tracking Number Strip */}
        {activeParcel && (activeParcel.courierName || activeParcel.trackingNumber) && (
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-white px-5 py-4 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-sage text-forest">
                <Truck className="size-5" aria-hidden />
              </div>
              <div>
                <p className="text-xs text-muted">
                  {activeParcel.courierName ?? "Courier"} · {activeParcel.parcelNumber}
                </p>
                <p className="font-mono text-sm font-semibold text-forest">
                  {activeParcel.trackingNumber ?? "Tracking number pending"}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {activeParcel.trackingNumber && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void copyTrackingCode(activeParcel.trackingNumber!)}
                >
                  <Copy className="size-3.5" aria-hidden />
                  {copiedCode ? "Copied" : "Copy number"}
                </Button>
              )}
              {externalCourierUrl && (
                <a
                  href={externalCourierUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-forest px-3.5 text-xs font-medium text-ivory hover:bg-forest/90"
                >
                  Courier site <ExternalLink className="size-3.5" aria-hidden />
                </a>
              )}
            </div>
          </section>
        )}

        <div className="grid gap-5 lg:grid-cols-5">
          {/* Chronological Logistics History Timeline */}
          <section className="rounded-3xl border border-line bg-white p-5 shadow-sm sm:p-6 lg:col-span-3">
            <h2 className="font-display text-lg font-semibold text-forest">Shipment updates</h2>
            <p className="mt-0.5 text-xs text-muted">Latest logistics activity recorded for your order.</p>

            <ol className="mt-5 space-y-5 border-l-2 border-sage pl-5">
              {timelineEvents.map((ev, idx) => (
                <li key={`${ev.occurredAt}-${idx}`} className="relative">
                  <span
                    aria-hidden
                    className={`absolute -left-[27px] top-1 size-3.5 rounded-full border-2 ${
                      idx === 0
                        ? "border-emerald bg-emerald ring-4 ring-emerald/15"
                        : "border-forest/40 bg-white"
                    }`}
                  />
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className={`text-sm ${idx === 0 ? "font-semibold text-forest" : "font-medium text-charcoal"}`}>
                        {ev.title}
                      </p>
                      <time className="text-[11px] text-muted">{fmtFullTimestamp(ev.occurredAt)}</time>
                    </div>
                    {ev.locationLabel && (
                      <p className="text-xs font-medium text-emerald">{ev.locationLabel}</p>
                    )}
                    {ev.description && <p className="text-xs text-muted">{ev.description}</p>}
                  </div>
                </li>
              ))}
            </ol>
          </section>

          {/* Items in Parcel (real product photography via narrow public media endpoint) */}
          <section className="rounded-3xl border border-line bg-white p-5 shadow-sm sm:p-6 lg:col-span-2">
            <h2 className="font-display text-lg font-semibold text-forest">
              Items ({displayItems.reduce((s, i) => s + i.quantity, 0)})
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              {activeParcel ? `Packed in ${activeParcel.parcelNumber}` : "Included in your order"}
            </p>

            <ul className="mt-4 divide-y divide-line">
              {displayItems.map((item, idx) => (
                <li key={`${item.sku}-${idx}`} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="size-16 shrink-0 overflow-hidden rounded-xl border border-line bg-ivory">
                    {item.primaryImageId ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={publicTrackingImageUrl(token, item.primaryImageId)}
                        alt={item.productName}
                        loading="lazy"
                        className="size-full object-cover"
                      />
                    ) : (
                      <div className="grid size-full place-items-center text-muted">
                        <Package className="size-5 opacity-50" aria-hidden />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-charcoal">{item.productName}</p>
                    <p className="truncate text-xs text-muted">{item.variantName}</p>
                    <p className="mt-1 text-xs font-semibold text-forest">Qty: {item.quantity}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <footer className="pb-6 pt-2 text-center text-xs text-muted">
          <p>
            Need help with order {data.orderNumber}?{" "}
            {contactHref ? (
              <a href={contactHref} className="font-medium text-forest underline">
                Contact {data.store.name.replace(/\.+$/, "")}
              </a>
            ) : (
              <span>Reach out to {data.store.name.replace(/\.+$/, "")}.</span>
            )}
          </p>
        </footer>
      </main>
    </div>
  );
}
