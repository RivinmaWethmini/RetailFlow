"use client";

import { useEffect, useMemo, useState } from "react";
import { Minus, Plus, Search, Trash2 } from "lucide-react";
import { TenantProductImage } from "@/components/ui/tenant-image";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/kit";
import { toast } from "@/components/ui/toast";
import { friendlyErrorMessage } from "@/lib/labels";
import { catalogApi, type ProductRecord } from "./catalog-api";
import { operationsApi, type CustomerDetailRecord, type CustomerListItem } from "./operations-api";

interface CartLine {
  variantId: string;
  productName: string;
  variantName: string;
  sku: string;
  unitPrice: number;
  available: number;
  imageUrl: string | null;
  quantity: number;
}

export function NewOnlineOrderDialog({
  open,
  onOpenChange,
  currency,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currency: string;
  onCreated: () => void;
}) {
  const [channel, setChannel] = useState<"WHATSAPP" | "INSTAGRAM" | "FACEBOOK" | "WEBSITE" | "PHONE" | "POS">("WHATSAPP");
  const [customers, setCustomers] = useState<CustomerListItem[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [customerDetail, setCustomerDetail] = useState<CustomerDetailRecord | null>(null);
  const [selectedAddressId, setSelectedAddressId] = useState("");
  const [manualName, setManualName] = useState("");
  const [manualPhone, setManualPhone] = useState("");
  const [addrLine1, setAddrLine1] = useState("");
  const [addrCity, setAddrCity] = useState("");
  const [addrDistrict, setAddrDistrict] = useState("");

  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [productQuery, setProductQuery] = useState("");
  const [lines, setLines] = useState<CartLine[]>([]);

  const [orderDiscount, setOrderDiscount] = useState("0");
  const [deliveryCharge, setDeliveryCharge] = useState("450");
  const [paymentMethod, setPaymentMethod] = useState<"CASH_ON_DELIVERY" | "BANK_TRANSFER" | "CARD_TERMINAL" | "CASH">(
    "CASH_ON_DELIVERY",
  );
  const [initialPayment, setInitialPayment] = useState("0");
  const [paymentRef, setPaymentRef] = useState("");
  const [expectedDate, setExpectedDate] = useState("");
  const [notes, setNotes] = useState("");
  const [confirmImmediately, setConfirmImmediately] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    void (async () => {
      try {
        const [custRes, prodRes] = await Promise.all([
          operationsApi.listCustomers({ pageSize: 100 }),
          catalogApi.listProducts(),
        ]);
        setCustomers(custRes.items);
        setProducts(prodRes.filter((p) => p.status === "ACTIVE"));
      } catch {
        // Handled cleanly if empty
      }
    })();
  }, [open]);

  useEffect(() => {
    if (!selectedCustomerId) {
      setCustomerDetail(null);
      setSelectedAddressId("");
      return;
    }
    void (async () => {
      try {
        const detail = await operationsApi.getCustomer(selectedCustomerId);
        setCustomerDetail(detail);
        const def = detail.addresses.find((a) => a.isDefault) ?? detail.addresses[0];
        setSelectedAddressId(def?.id ?? "");
      } catch {
        setCustomerDetail(null);
      }
    })();
  }, [selectedCustomerId]);

  const filteredVariants = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    const out: Array<{
      variantId: string;
      productName: string;
      variantName: string;
      sku: string;
      unitPrice: number;
      available: number;
      imageUrl: string | null;
    }> = [];
    for (const p of products) {
      for (const v of p.variants) {
        if (!v.isActive) continue;
        if (
          q &&
          !p.name.toLowerCase().includes(q) &&
          !v.name.toLowerCase().includes(q) &&
          !v.sku.toLowerCase().includes(q)
        ) {
          continue;
        }
        out.push({
          variantId: v.id,
          productName: p.name,
          variantName: v.name,
          sku: v.sku,
          unitPrice: v.promotionalPrice ?? v.sellingPrice,
          available: v.totalAvailable,
          imageUrl: p.primaryImageUrl,
        });
      }
    }
    return out.slice(0, 16);
  }, [products, productQuery]);

  const addLine = (item: (typeof filteredVariants)[number]) => {
    setLines((prev) => {
      const existing = prev.find((l) => l.variantId === item.variantId);
      if (existing) {
        return prev.map((l) =>
          l.variantId === item.variantId ? { ...l, quantity: Math.min(l.quantity + 1, Math.max(1, l.available)) } : l,
        );
      }
      return [...prev, { ...item, quantity: 1 }];
    });
  };

  const updateQty = (variantId: string, delta: number) => {
    setLines((prev) =>
      prev
        .map((l) => (l.variantId === variantId ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0),
    );
  };

  const subtotal = lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  const discountNum = Math.max(0, Number(orderDiscount) || 0);
  const deliveryNum = Math.max(0, Number(deliveryCharge) || 0);
  const estimatedGrand = Math.max(0, subtotal - discountNum) + deliveryNum;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lines.length === 0) {
      toast("Add at least one product to the order.", "error");
      return;
    }
    setSubmitting(true);
    try {
      const idemKey = `online-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const res = await operationsApi.createOnlineOrder({
        idempotencyKey: idemKey,
        channel,
        customerId: selectedCustomerId || undefined,
        customerName: !selectedCustomerId ? manualName.trim() || undefined : undefined,
        customerPhone: !selectedCustomerId ? manualPhone.trim() || undefined : undefined,
        shippingAddressId: selectedCustomerId && selectedAddressId ? selectedAddressId : undefined,
        shippingAddress:
          !selectedAddressId && addrLine1.trim() && addrCity.trim()
            ? {
                line1: addrLine1.trim(),
                city: addrCity.trim(),
                district: addrDistrict.trim() || undefined,
              }
            : undefined,
        lines: lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })),
        orderDiscount: discountNum,
        deliveryCharge: deliveryNum,
        paymentMethod,
        initialPaymentAmount: Math.max(0, Number(initialPayment) || 0),
        paymentReference: paymentRef.trim() || undefined,
        expectedDeliveryDate: expectedDate ? new Date(expectedDate).toISOString() : undefined,
        notes: notes.trim() || undefined,
        confirmImmediately,
      });
      toast(
        res.stockReserved
          ? `Order ${res.orderNumber} confirmed and stock reserved`
          : `Order ${res.orderNumber} created (awaiting confirmation)`,
        "success",
      );
      setLines([]);
      setManualName("");
      setManualPhone("");
      setAddrLine1("");
      setAddrCity("");
      setAddrDistrict("");
      setOrderDiscount("0");
      setInitialPayment("0");
      setPaymentRef("");
      setNotes("");
      onOpenChange(false);
      onCreated();
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not create online order."), "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Create online order" className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Order channel *">
              {(p) => (
                <Select
                  {...p}
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as typeof channel)}
                >
                  <option value="WHATSAPP">WhatsApp</option>
                  <option value="INSTAGRAM">Instagram</option>
                  <option value="FACEBOOK">Facebook</option>
                  <option value="WEBSITE">Website</option>
                  <option value="PHONE">Telephone</option>
                  <option value="POS">Physical store</option>
                </Select>
              )}
            </Field>
            <Field label="Customer profile">
              {(p) => (
                <Select
                  {...p}
                  value={selectedCustomerId}
                  onChange={(e) => setSelectedCustomerId(e.target.value)}
                >
                  <option value="">Enter guest details below</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} {c.phone ? `(${c.phone})` : ""}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>

          {selectedCustomerId && customerDetail ? (
            customerDetail.addresses.length > 0 ? (
              <Field label="Delivery address">
                {(p) => (
                  <Select
                    {...p}
                    value={selectedAddressId}
                    onChange={(e) => setSelectedAddressId(e.target.value)}
                  >
                    <option value="">Enter custom delivery address</option>
                    {customerDetail.addresses.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label}: {a.line1}, {a.city}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            ) : null
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Customer name">
                {(p) => (
                  <Input
                    {...p}
                    value={manualName}
                    onChange={(e) => setManualName(e.target.value)}
                    placeholder="e.g. Nimali Perera"
                  />
                )}
              </Field>
              <Field label="Phone number">
                {(p) => (
                  <Input
                    {...p}
                    value={manualPhone}
                    onChange={(e) => setManualPhone(e.target.value)}
                    placeholder="+94 77 123 4567"
                  />
                )}
              </Field>
            </div>
          )}

          {!selectedAddressId && (
            <div className="grid gap-3 rounded-xl border border-line bg-ivory/40 p-3 sm:grid-cols-3">
              <Field label="Delivery street">
                {(p) => (
                  <Input
                    {...p}
                    value={addrLine1}
                    onChange={(e) => setAddrLine1(e.target.value)}
                    placeholder="28 Galle Road"
                  />
                )}
              </Field>
              <Field label="City">
                {(p) => (
                  <Input
                    {...p}
                    value={addrCity}
                    onChange={(e) => setAddrCity(e.target.value)}
                    placeholder="Colombo 03"
                  />
                )}
              </Field>
              <Field label="District">
                {(p) => (
                  <Input
                    {...p}
                    value={addrDistrict}
                    onChange={(e) => setAddrDistrict(e.target.value)}
                    placeholder="Colombo"
                  />
                )}
              </Field>
            </div>
          )}

          {/* Product picker */}
          <div className="space-y-2 rounded-xl border border-line p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-forest">Select products</p>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted" aria-hidden />
                <Input
                  value={productQuery}
                  onChange={(e) => setProductQuery(e.target.value)}
                  placeholder="Search catalogue or SKU…"
                  className="w-56 pl-8 text-xs"
                />
              </div>
            </div>

            <div className="grid max-h-44 gap-2 overflow-y-auto sm:grid-cols-2">
              {filteredVariants.map((v) => (
                <button
                  key={v.variantId}
                  type="button"
                  disabled={v.available <= 0}
                  onClick={() => addLine(v)}
                  className="flex items-center gap-2.5 rounded-xl border border-line bg-white p-2 text-left text-xs hover:border-forest/50 disabled:opacity-45"
                >
                  <div className="size-10 shrink-0 overflow-hidden rounded-lg bg-ivory">
                    {v.imageUrl ? (
                      <TenantProductImage src={v.imageUrl} alt={v.productName} className="size-full object-cover" />
                    ) : (
                      <div className="grid size-full place-items-center text-[10px] text-muted">No photo</div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-charcoal">{v.productName}</p>
                    <p className="truncate text-[11px] text-muted">
                      {v.variantName} · {v.available} avail
                    </p>
                  </div>
                  <span className="num shrink-0 font-semibold text-forest">
                    {currency} {v.unitPrice.toLocaleString()}
                  </span>
                </button>
              ))}
            </div>

            {lines.length > 0 && (
              <div className="mt-3 space-y-1.5 border-t border-line pt-2.5">
                {lines.map((l) => (
                  <div key={l.variantId} className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <span className="font-medium text-charcoal">{l.productName}</span>{" "}
                      <span className="text-muted">({l.variantName})</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateQty(l.variantId, -1)}
                        className="grid size-7 place-items-center rounded-lg border border-line hover:bg-ivory"
                      >
                        <Minus className="size-3" aria-hidden />
                      </button>
                      <span className="num w-6 text-center font-medium">{l.quantity}</span>
                      <button
                        type="button"
                        onClick={() => updateQty(l.variantId, 1)}
                        className="grid size-7 place-items-center rounded-lg border border-line hover:bg-ivory"
                      >
                        <Plus className="size-3" aria-hidden />
                      </button>
                      <span className="num w-24 text-right font-semibold">
                        {currency} {(l.unitPrice * l.quantity).toLocaleString()}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateQty(l.variantId, -l.quantity)}
                        className="p-1 text-muted hover:text-danger"
                      >
                        <Trash2 className="size-3.5" aria-hidden />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={`Order discount (${currency})`}>
              {(p) => (
                <Input {...p} type="number" min="0" step="0.01" value={orderDiscount} onChange={(e) => setOrderDiscount(e.target.value)} />
              )}
            </Field>
            <Field label={`Delivery charge (${currency})`}>
              {(p) => (
                <Input {...p} type="number" min="0" step="0.01" value={deliveryCharge} onChange={(e) => setDeliveryCharge(e.target.value)} />
              )}
            </Field>
            <Field label="Expected delivery">
              {(p) => <Input {...p} type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} />}
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Payment method">
              {(p) => (
                <Select
                  {...p}
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as typeof paymentMethod)}
                >
                  <option value="CASH_ON_DELIVERY">Cash on delivery</option>
                  <option value="BANK_TRANSFER">Bank transfer</option>
                  <option value="CARD_TERMINAL">Card payment</option>
                  <option value="CASH">Cash</option>
                </Select>
              )}
            </Field>
            <Field label={`Paid upfront (${currency})`}>
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  min="0"
                  step="0.01"
                  value={initialPayment}
                  onChange={(e) => setInitialPayment(e.target.value)}
                />
              )}
            </Field>
            <Field label="Transfer reference">
              {(p) => (
                <Input
                  {...p}
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  placeholder="Optional bank slip ref"
                />
              )}
            </Field>
          </div>

          <Field label="Order notes">
            {(p) => (
              <Input
                {...p}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Gift wrapping, preferred courier window, WhatsApp message note…"
              />
            )}
          </Field>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-ivory/70 p-3.5 text-xs">
            <label className="flex items-center gap-2 font-medium text-forest">
              <input
                type="checkbox"
                checked={confirmImmediately}
                onChange={(e) => setConfirmImmediately(e.target.checked)}
              />
              Confirm order &amp; reserve stock immediately
            </label>
            <div className="text-right">
              <p className="text-muted">Estimated total</p>
              <p className="num text-base font-bold text-forest">
                {currency} {estimatedGrand.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </p>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting || lines.length === 0}>
              {submitting ? "Creating order…" : "Create order"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
