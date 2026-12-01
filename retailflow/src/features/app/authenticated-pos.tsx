"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Banknote,
  Barcode,
  Building2,
  Clock,
  CreditCard,
  ExternalLink,
  Minus,
  PauseCircle,
  PlayCircle,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  Wallet,
} from "lucide-react";
import { LiveReceiptDocument, type PrintableReceiptData } from "@/components/live-receipt-document";
import { Badge, Field, Input, Panel, Select } from "@/components/ui/kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { TenantProductImage } from "@/components/ui/tenant-image";
import { toast } from "@/components/ui/toast";
import { useAuth } from "@/features/auth/auth-context";
import { apiRequest } from "@/lib/api-client";
import { formatDisplayLabel, friendlyErrorMessage } from "@/lib/labels";
import { catalogApi, type CategoryRecord, type LocationRecord, type ProductRecord, type ProductVariantRecord } from "./catalog-api";
import {
  posApi,
  type ActiveShiftRecord,
  type CheckoutResponse,
  type RegisterRecord,
  type SuspendedCartRecord,
} from "./pos-api";

type PaymentMethod = "CASH" | "CARD_TERMINAL" | "BANK_TRANSFER";

interface CartLine {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string;
  sku: string;
  imageUrl: string | null;
  unitPrice: number;
  maxAvailable: number;
  quantity: number;
  lineDiscount: number;
}

interface PaymentEntry {
  id: string;
  method: PaymentMethod;
  amount: string;
  externalReference: string;
}

function makeKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `pos-${crypto.randomUUID()}`;
  }
  return `pos-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function fmtMoney(currency: string, n: number): string {
  return `${currency} ${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function AuthenticatedPosView() {
  const { session, hasPermission } = useAuth();
  const canCheckout = hasPermission("pos.checkout");

  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [locations, setLocations] = useState<LocationRecord[]>([]);
  const [registers, setRegisters] = useState<RegisterRecord[]>([]);
  const [activeShift, setActiveShift] = useState<ActiveShiftRecord | null>(null);
  const [suspendedCarts, setSuspendedCarts] = useState<SuspendedCartRecord[]>([]);
  const [tenantTaxRate, setTenantTaxRate] = useState<number>(0);
  const [tenantTaxLabel, setTenantTaxLabel] = useState<string>("Tax");
  const [loading, setLoading] = useState(true);

  const [selectedLocationId, setSelectedLocationId] = useState("");
  const [selectedCategoryId, setSelectedCategoryId] = useState("");
  const [search, setSearch] = useState("");
  const [scanCode, setScanCode] = useState("");

  // Cart state
  const [cart, setCart] = useState<CartLine[]>([]);
  const [orderDiscount, setOrderDiscount] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [cartKey, setCartKey] = useState<string>(makeKey);
  const [payments, setPayments] = useState<PaymentEntry[]>([
    { id: "p1", method: "CASH", amount: "", externalReference: "" },
  ]);
  const [submitting, setSubmitting] = useState(false);

  // Modals
  const [variantPickerProduct, setVariantPickerProduct] = useState<ProductRecord | null>(null);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [openShiftModal, setOpenShiftModal] = useState(false);
  const [closeShiftModal, setCloseShiftModal] = useState(false);
  const [cashMoveModal, setCashMoveModal] = useState(false);
  const [suspendedModal, setSuspendedModal] = useState(false);
  const [holdModal, setHoldModal] = useState(false);

  // Shift form state
  const [shiftRegId, setShiftRegId] = useState("");
  const [openingCash, setOpeningCash] = useState("");
  const [actualCash, setActualCash] = useState("");
  const [shiftNotes, setShiftNotes] = useState("");
  const [cashMoveType, setCashMoveType] = useState<"CASH_IN" | "CASH_OUT">("CASH_IN");
  const [cashMoveAmount, setCashMoveAmount] = useState("");
  const [cashMoveReason, setCashMoveReason] = useState("");
  const [holdLabel, setHoldLabel] = useState("");
  const [shiftBusy, setShiftBusy] = useState(false);

  // Completed sale receipt modal
  const [lastReceipt, setLastReceipt] = useState<CheckoutResponse | null>(null);
  const [origin, setOrigin] = useState("");

  const broadcastRef = useRef<BroadcastChannel | null>(null);
  const tenantId = session?.activeTenant.id;

  useEffect(() => {
    setOrigin(window.location.origin);
    if (typeof BroadcastChannel !== "undefined") {
      broadcastRef.current = new BroadcastChannel("velnora-pos-live");
    }
    return () => {
      broadcastRef.current?.close();
    };
  }, []);

  const loadPosData = useCallback(async () => {
    setLoading(true);
    try {
      const [prods, cats, locs, regs, shift, held, tenantCfg] = await Promise.all([
        catalogApi.listProducts(),
        catalogApi.listCategories(),
        catalogApi.listLocations(),
        posApi.listRegisters(),
        posApi.getActiveShift(),
        posApi.listSuspendedCarts(),
        apiRequest<{ taxRate: number; taxLabel: string }>("/tenants/current").catch(() => ({ taxRate: 0, taxLabel: "Tax" })),
      ]);
      setProducts(prods);
      setCategories(cats);
      setLocations(locs);
      setRegisters(regs);
      setActiveShift(shift);
      setSuspendedCarts(held);
      setTenantTaxRate(Number(tenantCfg.taxRate) || 0);
      setTenantTaxLabel(tenantCfg.taxLabel || "Tax");

      const defaultLoc = shift?.location ?? locs.find((l) => l.isDefault) ?? locs[0];
      if (defaultLoc) setSelectedLocationId((prev) => prev || defaultLoc.id);
      if (regs[0]) setShiftRegId((prev) => prev || regs[0].id);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not load point of sale data."), "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tenantId) void loadPosData();
  }, [tenantId, loadPosData]);

  // Recalculate cart totals in exact integer cents using tenant's live tax rate
  const totals = useMemo(() => {
    let subtotalCents = 0;
    let lineDiscCents = 0;
    for (const line of cart) {
      subtotalCents += Math.round(line.unitPrice * 100) * line.quantity;
      lineDiscCents += Math.round(Math.max(0, line.lineDiscount) * 100);
    }
    const orderDiscCents = Math.round(Math.max(0, Number(orderDiscount) || 0) * 100);
    const totalDiscCents = Math.min(subtotalCents, lineDiscCents + orderDiscCents);
    const taxableCents = Math.max(0, subtotalCents - totalDiscCents);
    const taxCents = tenantTaxRate > 0 ? Math.round((taxableCents * tenantTaxRate) / 100) : 0;
    const totalCents = taxableCents + taxCents;
    return {
      subtotal: subtotalCents / 100,
      discount: totalDiscCents / 100,
      tax: taxCents / 100,
      total: totalCents / 100,
    };
  }, [cart, orderDiscount, tenantTaxRate]);

  const paidTotal = useMemo(() => {
    return payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  }, [payments]);

  const changeDue = Math.max(0, Number((paidTotal - totals.total).toFixed(2)));
  const balanceDue = Math.max(0, Number((totals.total - paidTotal).toFixed(2)));

  // Sync live customer display (zero PII, zero costs)
  useEffect(() => {
    if (!session || !broadcastRef.current) return;
    if (cart.length === 0) {
      if (!lastReceipt) {
        broadcastRef.current.postMessage({
          stage: "idle",
          currency: session.activeTenant.currency,
          business: session.activeTenant.name,
          items: [],
          totals: { subtotal: 0, discount: 0, tax: 0, total: 0 },
        });
      }
      return;
    }
    broadcastRef.current.postMessage({
      stage: "shopping",
      currency: session.activeTenant.currency,
      business: session.activeTenant.name,
      items: cart.map((c) => ({
        name: c.productName,
        variant: c.variantName,
        qty: c.quantity,
        price: c.unitPrice,
      })),
      totals,
    });
  }, [cart, totals, session, lastReceipt]);

  const addVariantToCart = useCallback((product: ProductRecord, variant: ProductVariantRecord) => {
    if (product.trackInventory && variant.totalAvailable <= 0) {
      toast(`"${product.name} (${variant.name})" is out of stock.`, "error");
      return;
    }

    setCart((prev) => {
      const idx = prev.findIndex((item) => item.variantId === variant.id);
      if (idx >= 0) {
        const current = prev[idx];
        if (product.trackInventory && current.quantity + 1 > variant.totalAvailable) {
          toast(`Only ${variant.totalAvailable} in stock for ${variant.name}.`, "error");
          return prev;
        }
        const next = [...prev];
        next[idx] = { ...current, quantity: current.quantity + 1 };
        return next;
      }
      const price = variant.promotionalPrice ?? variant.sellingPrice;
      return [
        ...prev,
        {
          variantId: variant.id,
          productId: product.id,
          productName: product.name,
          variantName: variant.name,
          sku: variant.sku,
          imageUrl: product.primaryImageUrl,
          unitPrice: price,
          maxAvailable: product.trackInventory ? variant.totalAvailable : 9999,
          quantity: 1,
          lineDiscount: 0,
        },
      ];
    });
    setCartKey(makeKey());
  }, []);

  const handleProductClick = (product: ProductRecord) => {
    if (product.variants.length === 0) return;
    if (product.variants.length === 1) {
      addVariantToCart(product, product.variants[0]);
    } else {
      setVariantPickerProduct(product);
    }
  };

  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = scanCode.trim().toLowerCase();
    if (!code) return;
    for (const p of products) {
      const match = p.variants.find(
        (v) => v.sku.toLowerCase() === code || (v.barcode && v.barcode.toLowerCase() === code),
      );
      if (match) {
        addVariantToCart(p, match);
        setScanCode("");
        toast(`Added ${p.name} (${match.name})`, "success");
        return;
      }
    }
    toast(`No item found matching "${scanCode.trim()}".`, "error");
  };

  const updateCartQty = (variantId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.variantId !== variantId) return item;
          const nextQty = item.quantity + delta;
          if (nextQty <= 0) return null;
          if (nextQty > item.maxAvailable) {
            toast(`Only ${item.maxAvailable} available in stock.`, "error");
            return item;
          }
          return { ...item, quantity: nextQty };
        })
        .filter((x): x is CartLine => x !== null),
    );
    setCartKey(makeKey());
  };

  const removeCartLine = (variantId: string) => {
    setCart((prev) => prev.filter((item) => item.variantId !== variantId));
    setCartKey(makeKey());
  };

  const clearCart = () => {
    setCart([]);
    setOrderDiscount("");
    setDiscountReason("");
    setCustomerName("");
    setCustomerPhone("");
    setPayments([{ id: "p1", method: "CASH", amount: "", externalReference: "" }]);
    setCartKey(makeKey());
  };

  const setExactPayment = (method: PaymentMethod) => {
    setPayments([{ id: "p1", method, amount: totals.total.toFixed(2), externalReference: "" }]);
  };

  const addSplitPayment = () => {
    if (payments.length >= 3) return;
    const rem = Math.max(0, Number((totals.total - paidTotal).toFixed(2)));
    setPayments((prev) => [
      ...prev,
      {
        id: `p-${Date.now()}`,
        method: prev[0]?.method === "CASH" ? "CARD_TERMINAL" : "CASH",
        amount: rem > 0 ? rem.toFixed(2) : "",
        externalReference: "",
      },
    ]);
  };

  const handleCheckout = async () => {
    if (!selectedLocationId || cart.length === 0) return;

    const preparedPayments = payments
      .map((p) => ({
        method: p.method,
        amount: Number(p.amount) || 0,
        ...(p.externalReference.trim() ? { externalReference: p.externalReference.trim() } : {}),
      }))
      .filter((p) => p.amount > 0);

    // If cashier hasn't typed an amount on a single payment line, default to exact total for faster checkout
    const finalPayments =
      preparedPayments.length === 0 && payments.length === 1
        ? [{ method: payments[0].method, amount: totals.total }]
        : preparedPayments;

    const totalTendered = finalPayments.reduce((s, p) => s + p.amount, 0);
    if (totalTendered + 0.001 < totals.total) {
      toast(`Payment is short by ${fmtMoney(session?.activeTenant.currency ?? "LKR", totals.total - totalTendered)}.`, "error");
      return;
    }

    setSubmitting(true);
    try {
      const result = await posApi.checkout({
        idempotencyKey: cartKey,
        locationId: selectedLocationId,
        ...(activeShift ? { shiftId: activeShift.id } : {}),
        ...(customerName.trim() ? { customerName: customerName.trim() } : {}),
        ...(customerPhone.trim() ? { customerPhone: customerPhone.trim() } : {}),
        ...(Number(orderDiscount) > 0 ? { orderDiscount: Number(orderDiscount) } : {}),
        ...(discountReason.trim() ? { discountReason: discountReason.trim() } : {}),
        lines: cart.map((c) => ({
          variantId: c.variantId,
          quantity: c.quantity,
          ...(c.lineDiscount > 0 ? { lineDiscount: c.lineDiscount } : {}),
        })),
        payments: finalPayments,
      });

      setLastReceipt(result);
      setMobileCartOpen(false);
      clearCart();
      toast(`Sale completed · ${result.invoiceNumber}`, "success");

      broadcastRef.current?.postMessage({
        stage: "paid",
        currency: result.currency,
        business: session?.activeTenant.name ?? "Velnora",
        receipt: result.invoiceNumber,
        changeGiven: result.changeGiven,
        items: [],
        totals: { subtotal: result.subtotal, discount: result.discountTotal, tax: result.taxTotal, total: result.grandTotal },
      });

      await loadPosData();
    } catch (err) {
      toast(friendlyErrorMessage(err, "Sale could not be completed."), "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shiftRegId) return;
    setShiftBusy(true);
    try {
      const opened = await posApi.openShift({
        registerId: shiftRegId,
        openingCash: Number(openingCash) || 0,
        ...(shiftNotes.trim() ? { notes: shiftNotes.trim() } : {}),
      });
      setActiveShift(opened);
      setSelectedLocationId(opened.location.id);
      setShiftNotes("");
      setOpenShiftModal(false);
      toast(`Shift opened on ${opened.register.name}`, "success");
      await loadPosData();
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not open shift."), "error");
    } finally {
      setShiftBusy(false);
    }
  };

  const handleCashMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShift) return;
    setShiftBusy(true);
    try {
      await posApi.recordCashMovement(activeShift.id, {
        movementType: cashMoveType,
        amount: Number(cashMoveAmount) || 0,
        reason: cashMoveReason.trim(),
      });
      toast(`${formatDisplayLabel(cashMoveType)} recorded`, "success");
      setCashMoveAmount("");
      setCashMoveReason("");
      setCashMoveModal(false);
      await loadPosData();
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not record cash movement."), "error");
    } finally {
      setShiftBusy(false);
    }
  };

  const handleCloseShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShift) return;
    setShiftBusy(true);
    try {
      const closed = await posApi.closeShift(activeShift.id, {
        actualCash: Number(actualCash) || 0,
        ...(shiftNotes.trim() ? { notes: shiftNotes.trim() } : {}),
      });
      toast(
        closed.variance === 0
          ? "Shift closed — cash drawer balanced"
          : `Shift closed with variance of ${fmtMoney(session?.activeTenant.currency ?? "LKR", closed.variance)}`,
        closed.variance === 0 ? "success" : "info",
      );
      setActualCash("");
      setShiftNotes("");
      setCloseShiftModal(false);
      setActiveShift(null);
      await loadPosData();
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not close shift."), "error");
    } finally {
      setShiftBusy(false);
    }
  };

  const handleSuspendCart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLocationId || cart.length === 0) return;
    setShiftBusy(true);
    try {
      await posApi.suspendCart({
        locationId: selectedLocationId,
        label: holdLabel.trim() || customerName.trim() || `Held cart ${new Date().toLocaleTimeString()}`,
        ...(customerName.trim() ? { customerName: customerName.trim() } : {}),
        discountAmount: Number(orderDiscount) || 0,
        items: cart.map((c) => ({
          variantId: c.variantId,
          quantity: c.quantity,
          ...(c.lineDiscount > 0 ? { lineDiscount: c.lineDiscount } : {}),
        })),
      });
      toast("Cart put on hold", "info");
      setHoldLabel("");
      setHoldModal(false);
      clearCart();
      await loadPosData();
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not hold cart."), "error");
    } finally {
      setShiftBusy(false);
    }
  };

  const handleResumeCart = async (cartId: string) => {
    try {
      const resumed = await posApi.resumeSuspendedCart(cartId);
      setSelectedLocationId(resumed.locationId);
      setCustomerName(resumed.customerName ?? "");
      setOrderDiscount(resumed.discountAmount > 0 ? String(resumed.discountAmount) : "");
      setCart(
        resumed.items.map((item) => {
          const prod = products.find((p) => p.variants.some((v) => v.id === item.variantId));
          return {
            variantId: item.variantId,
            productId: prod?.id ?? "",
            productName: item.productName,
            variantName: item.variantName,
            sku: item.sku,
            imageUrl: prod?.primaryImageUrl ?? null,
            unitPrice: item.unitPrice,
            maxAvailable: item.available,
            quantity: item.quantity,
            lineDiscount: item.lineDiscount,
          };
        }),
      );
      setCartKey(makeKey());
      setSuspendedModal(false);
      if (resumed.warnings.length > 0) {
        toast(resumed.warnings[0], "info");
      } else {
        toast(`Resumed "${resumed.label}"`, "success");
      }
      await loadPosData();
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not resume held cart."), "error");
    }
  };

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategoryId && p.category?.id !== selectedCategoryId) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.brand && p.brand.toLowerCase().includes(q)) ||
        p.variants.some(
          (v) =>
            v.sku.toLowerCase().includes(q) ||
            v.name.toLowerCase().includes(q) ||
            (v.barcode && v.barcode.toLowerCase().includes(q)),
        )
      );
    });
  }, [products, selectedCategoryId, search]);

  if (!session) return null;

  if (!canCheckout) {
    return (
      <Panel>
        <div role="alert" className="p-12 text-center">
          <p className="font-display text-2xl">Point of sale restricted</p>
          <p className="mt-2 text-sm text-muted">
            Your current role ({session.role.name}) does not include checkout access.
          </p>
        </div>
      </Panel>
    );
  }

  const currency = session.activeTenant.currency;
  const totalItemsInCart = cart.reduce((s, c) => s + c.quantity, 0);

  const printableReceipt: PrintableReceiptData | null = lastReceipt
    ? {
        invoiceNumber: lastReceipt.invoiceNumber,
        businessName: session.activeTenant.name,
        currency: lastReceipt.currency,
        issuedAt: lastReceipt.createdAt,
        status: lastReceipt.status,
        paymentStatus: lastReceipt.paymentStatus,
        subtotal: lastReceipt.subtotal,
        discountTotal: lastReceipt.discountTotal,
        taxTotal: lastReceipt.taxTotal,
        grandTotal: lastReceipt.grandTotal,
        paidTotal: lastReceipt.amountPaid,
        changeGiven: lastReceipt.changeGiven,
        receiptToken: lastReceipt.receiptToken,
        items: lastReceipt.items.map((i) => ({
          id: i.id,
          productName: i.productName,
          variantName: i.variantName,
          sku: i.sku,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
          discountAmount: i.lineDiscount,
          lineTotal: i.lineTotal,
        })),
        payments: lastReceipt.payments.map((p) => ({
          method: p.method,
          amount: p.amount,
          externalReference: p.externalReference,
        })),
      }
    : null;

  const cartPanelContent = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <ShoppingBag className="size-4 text-forest" aria-hidden />
          <h3 className="font-display text-base">Current sale ({totalItemsInCart})</h3>
        </div>
        <div className="flex items-center gap-1.5">
          {cart.length > 0 && (
            <>
              <Button type="button" variant="outline" size="sm" onClick={() => setHoldModal(true)}>
                <PauseCircle className="size-3.5" aria-hidden /> Hold
              </Button>
              <button
                type="button"
                onClick={clearCart}
                className="rounded-lg p-1.5 text-muted hover:bg-ivory hover:text-danger"
                aria-label="Clear cart"
              >
                <Trash2 className="size-4" aria-hidden />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Cart Lines */}
      <div className="flex-1 divide-y divide-line overflow-y-auto px-4">
        {cart.length === 0 ? (
          <div className="py-10 text-center text-xs text-muted">
            Tap any product or scan a barcode to start a sale.
          </div>
        ) : (
          cart.map((line) => (
            <div key={line.variantId} className="flex items-center gap-2.5 py-3">
              <TenantProductImage
                src={line.imageUrl}
                alt={line.productName}
                className="size-11 shrink-0 rounded-lg border border-line object-cover"
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-charcoal">{line.productName}</p>
                <p className="truncate text-[11px] text-muted">
                  {line.variantName} · {fmtMoney(currency, line.unitPrice)}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => updateCartQty(line.variantId, -1)}
                  aria-label={`Decrease quantity for ${line.productName}`}
                  className="grid size-7 place-items-center rounded-lg border border-line bg-white hover:border-forest"
                >
                  <Minus className="size-3" aria-hidden />
                </button>
                <span className="num w-6 text-center text-xs font-semibold">{line.quantity}</span>
                <button
                  type="button"
                  onClick={() => updateCartQty(line.variantId, 1)}
                  aria-label={`Increase quantity for ${line.productName}`}
                  className="grid size-7 place-items-center rounded-lg border border-line bg-white hover:border-forest"
                >
                  <Plus className="size-3" aria-hidden />
                </button>
              </div>
              <div className="w-20 text-right">
                <p className="num text-xs font-semibold text-charcoal">
                  {fmtMoney(currency, line.unitPrice * line.quantity)}
                </p>
                <button
                  type="button"
                  onClick={() => removeCartLine(line.variantId)}
                  className="text-[10px] text-danger hover:underline"
                >
                  Remove
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Discount, Customer & Payment Section */}
      {cart.length > 0 && (
        <div className="space-y-3 border-t border-line bg-ivory/60 p-4 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <Input
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Customer name (optional)"
              className="h-8 bg-white text-xs"
              aria-label="Customer name"
            />
            <Input
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              placeholder="Phone (optional)"
              className="h-8 bg-white text-xs"
              aria-label="Customer phone"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Input
              type="number"
              min={0}
              step="0.01"
              value={orderDiscount}
              onChange={(e) => {
                setOrderDiscount(e.target.value);
                setCartKey(makeKey());
              }}
              placeholder={`Order discount (${currency})`}
              className="h-8 bg-white text-xs"
              aria-label="Order discount"
            />
            <Input
              value={discountReason}
              onChange={(e) => setDiscountReason(e.target.value)}
              placeholder="Discount note"
              className="h-8 bg-white text-xs"
              aria-label="Discount reason"
            />
          </div>

          {/* Totals */}
          <dl className="num space-y-1 border-t border-line pt-2.5 text-xs">
            <div className="flex justify-between text-muted">
              <dt>Subtotal</dt>
              <dd>{fmtMoney(currency, totals.subtotal)}</dd>
            </div>
            {totals.discount > 0 && (
              <div className="flex justify-between text-emerald">
                <dt>Discount</dt>
                <dd>-{fmtMoney(currency, totals.discount)}</dd>
              </div>
            )}
            {totals.tax > 0 && (
              <div className="flex justify-between text-muted">
                <dt>
                  {tenantTaxLabel} ({tenantTaxRate}%)
                </dt>
                <dd>{fmtMoney(currency, totals.tax)}</dd>
              </div>
            )}
            <div className="flex justify-between pt-1 text-base font-semibold text-forest">
              <dt>Total due</dt>
              <dd>{fmtMoney(currency, totals.total)}</dd>
            </div>
          </dl>

          {/* Payment Method Quick Pills */}
          <div className="space-y-2 border-t border-line pt-2.5">
            <div className="flex items-center justify-between">
              <span className="font-medium text-charcoal">Payment</span>
              {payments.length < 3 && (
                <button type="button" onClick={addSplitPayment} className="text-[11px] font-medium text-emerald hover:underline">
                  + Split payment
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ["CASH", "Cash", Banknote],
                  ["CARD_TERMINAL", "Card", CreditCard],
                  ["BANK_TRANSFER", "Bank", Building2],
                ] as const
              ).map(([method, label, Icon]) => {
                const active = payments.length === 1 && payments[0].method === method;
                return (
                  <button
                    key={method}
                    type="button"
                    onClick={() => setExactPayment(method)}
                    className={`flex items-center justify-center gap-1 rounded-lg border py-1.5 text-xs font-medium ${
                      active ? "border-forest bg-forest text-ivory" : "border-line bg-white text-charcoal hover:border-forest/50"
                    }`}
                  >
                    <Icon className="size-3.5" aria-hidden /> {label}
                  </button>
                );
              })}
            </div>

            <div className="space-y-1.5">
              {payments.map((entry, idx) => (
                <div key={entry.id} className="flex items-center gap-1.5">
                  <Select
                    value={entry.method}
                    onChange={(e) =>
                      setPayments((prev) =>
                        prev.map((p) => (p.id === entry.id ? { ...p, method: e.target.value as PaymentMethod } : p)),
                      )
                    }
                    className="h-8 w-28 bg-white text-xs"
                    aria-label={`Payment method ${idx + 1}`}
                  >
                    <option value="CASH">Cash</option>
                    <option value="CARD_TERMINAL">Card payment</option>
                    <option value="BANK_TRANSFER">Bank transfer</option>
                  </Select>
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={entry.amount}
                    onChange={(e) =>
                      setPayments((prev) =>
                        prev.map((p) => (p.id === entry.id ? { ...p, amount: e.target.value } : p)),
                      )
                    }
                    placeholder={totals.total.toFixed(2)}
                    className="h-8 flex-1 bg-white text-xs"
                    aria-label={`Payment amount ${idx + 1}`}
                  />
                  {payments.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setPayments((prev) => prev.filter((p) => p.id !== entry.id))}
                      aria-label="Remove split payment"
                      className="text-danger"
                    >
                      <Trash2 className="size-3.5" aria-hidden />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {paidTotal > 0 && (
              <div className="num flex justify-between text-xs font-medium">
                {balanceDue > 0 ? (
                  <>
                    <span className="text-danger">Remaining</span>
                    <span className="text-danger">{fmtMoney(currency, balanceDue)}</span>
                  </>
                ) : (
                  <>
                    <span className="text-emerald">Change to return</span>
                    <span className="text-emerald">{fmtMoney(currency, changeDue)}</span>
                  </>
                )}
              </div>
            )}
          </div>

          <Button
            type="button"
            variant="primary"
            className="w-full"
            disabled={submitting || cart.length === 0}
            onClick={() => void handleCheckout()}
          >
            {submitting ? "Completing sale..." : `Complete sale · ${fmtMoney(currency, totals.total)}`}
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4 pb-20 lg:pb-0">
      {/* Top POS Operations Bar: Shift, Location, Suspended Carts, Customer Display */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-line bg-white px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          {activeShift ? (
            <>
              <Badge tone="good">
                Shift open · {activeShift.register.name}
              </Badge>
              <span className="num text-muted">
                Expected drawer: <strong className="text-charcoal">{fmtMoney(currency, activeShift.expectedCash)}</strong>
              </span>
              <Button type="button" variant="outline" size="sm" onClick={() => setCashMoveModal(true)}>
                <Wallet className="size-3.5" aria-hidden /> Cash in / out
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setActualCash(String(activeShift.expectedCash));
                  setCloseShiftModal(true);
                }}
              >
                Close shift
              </Button>
            </>
          ) : (
            <>
              <Badge tone="warn">No active shift</Badge>
              <Button type="button" variant="primary" size="sm" onClick={() => setOpenShiftModal(true)}>
                <Clock className="size-3.5" aria-hidden /> Open cashier shift
              </Button>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {locations.length > 1 && (
            <Select
              value={selectedLocationId}
              onChange={(e) => setSelectedLocationId(e.target.value)}
              className="h-8 w-40 text-xs"
              aria-label="Store location"
            >
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => setSuspendedModal(true)}>
            <PlayCircle className="size-3.5" aria-hidden /> Held carts ({suspendedCarts.length})
          </Button>
          <Link
            href="/display"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1.5 font-medium text-charcoal hover:border-forest"
          >
            Customer display <ExternalLink className="size-3.5" aria-hidden />
          </Link>
        </div>
      </div>

      {/* Main Responsive POS Split Grid */}
      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        {/* Left: Barcode Scan, Search, Categories & Product Tiles */}
        <div className="space-y-4">
          <div className="grid gap-2.5 sm:grid-cols-2">
            <form onSubmit={handleBarcodeSubmit} className="relative">
              <Barcode className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
              <Input
                value={scanCode}
                onChange={(e) => setScanCode(e.target.value)}
                placeholder="Scan barcode or SKU and press Enter"
                className="bg-white pl-9"
                aria-label="Barcode or SKU scanner"
              />
            </form>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search products by name, brand, or size..."
                className="bg-white pl-9"
                aria-label="Search POS products"
              />
            </div>
          </div>

          {/* Category Filter Chips */}
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategoryId("")}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                selectedCategoryId === ""
                  ? "bg-forest text-ivory"
                  : "border border-line bg-white text-charcoal hover:border-forest/40"
              }`}
            >
              All items
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedCategoryId(c.id)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  selectedCategoryId === c.id
                    ? "bg-forest text-ivory"
                    : "border border-line bg-white text-charcoal hover:border-forest/40"
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>

          {/* Product Grid */}
          {loading ? (
            <Panel>
              <div className="p-10 text-center text-sm text-muted">Loading products...</div>
            </Panel>
          ) : filteredProducts.length === 0 ? (
            <Panel>
              <div className="p-12 text-center">
                <p className="font-display text-xl">No products available</p>
                <p className="mt-1.5 text-sm text-muted">
                  Add products in your catalog to start selling from point of sale.
                </p>
                <Link href="/app/products" className="mt-3 inline-block text-sm font-semibold text-emerald underline">
                  Go to Products →
                </Link>
              </div>
            </Panel>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {filteredProducts.map((p) => {
                const prices = p.variants.map((v) => v.promotionalPrice ?? v.sellingPrice);
                const minPrice = prices.length ? Math.min(...prices) : 0;
                const soldOut = p.trackInventory && p.totalOnHand <= 0;

                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={soldOut}
                    onClick={() => handleProductClick(p)}
                    className={`group flex flex-col overflow-hidden rounded-2xl border text-left transition-all ${
                      soldOut
                        ? "cursor-not-allowed border-line bg-ivory/60 opacity-60"
                        : "border-line bg-white hover:border-forest hover:shadow-md"
                    }`}
                  >
                    <div className="relative aspect-[4/3] w-full overflow-hidden bg-ivory">
                      <TenantProductImage
                        src={p.primaryImageUrl}
                        alt={p.name}
                        className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                      <span
                        className={`absolute right-2 top-2 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          soldOut ? "bg-danger text-white" : "bg-white/90 text-forest backdrop-blur"
                        }`}
                      >
                        {soldOut ? "Out of stock" : `${p.totalOnHand} left`}
                      </span>
                    </div>
                    <div className="flex flex-1 flex-col justify-between p-3">
                      <div>
                        <p className="line-clamp-2 text-xs font-medium text-charcoal">{p.name}</p>
                        {p.variants.length > 1 && (
                          <p className="mt-0.5 text-[11px] text-muted">{p.variants.length} options</p>
                        )}
                      </div>
                      <p className="num mt-2 text-sm font-semibold text-forest">
                        {currency} {minPrice.toLocaleString()}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Persistent Desktop Cart */}
        <aside className="hidden rounded-2xl border border-line bg-white lg:sticky lg:top-20 lg:block lg:h-[calc(100dvh-108px)]">
          {cartPanelContent}
        </aside>
      </div>

      {/* Sticky Mobile Cart Bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white px-4 py-3 shadow-lg lg:hidden">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs text-muted">{totalItemsInCart} item(s) in cart</p>
            <p className="num text-base font-semibold text-forest">{fmtMoney(currency, totals.total)}</p>
          </div>
          <Button type="button" variant="primary" size="sm" onClick={() => setMobileCartOpen(true)}>
            <ShoppingBag className="size-4" aria-hidden /> View cart &amp; pay
          </Button>
        </div>
      </div>

      {/* Mobile Cart Sheet Dialog */}
      <Dialog open={mobileCartOpen} onOpenChange={setMobileCartOpen}>
        <DialogContent title="Cart & Checkout" className="max-h-[90vh] overflow-y-auto p-0">
          {cartPanelContent}
        </DialogContent>
      </Dialog>

      {/* Variant Picker Modal */}
      <Dialog open={Boolean(variantPickerProduct)} onOpenChange={(o) => !o && setVariantPickerProduct(null)}>
        <DialogContent title={variantPickerProduct?.name ?? "Choose option"}>
          {variantPickerProduct && (
            <div className="space-y-2">
              <p className="text-xs text-muted">Select size, colour, or variant to add to the sale:</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {variantPickerProduct.variants.map((v) => {
                  const unavailable = variantPickerProduct.trackInventory && v.totalAvailable <= 0;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      disabled={unavailable}
                      onClick={() => {
                        addVariantToCart(variantPickerProduct, v);
                        setVariantPickerProduct(null);
                      }}
                      className={`flex items-center justify-between rounded-xl border p-3 text-left transition-colors ${
                        unavailable
                          ? "cursor-not-allowed border-line bg-ivory/60 opacity-55"
                          : "border-line bg-white hover:border-forest hover:bg-sage/20"
                      }`}
                    >
                      <div>
                        <p className="text-sm font-medium text-charcoal">{v.name}</p>
                        <p className="font-mono text-[11px] text-muted">{v.sku}</p>
                      </div>
                      <div className="text-right">
                        <p className="num text-sm font-semibold text-forest">
                          {currency} {(v.promotionalPrice ?? v.sellingPrice).toLocaleString()}
                        </p>
                        <p className={`text-[11px] ${unavailable ? "text-danger" : "text-muted"}`}>
                          {unavailable ? "Out of stock" : `${v.totalAvailable} in stock`}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Open Shift Modal */}
      <Dialog open={openShiftModal} onOpenChange={setOpenShiftModal}>
        <DialogContent title="Open cashier shift">
          <form onSubmit={handleOpenShift} className="space-y-4">
            <Field label="Cash register">
              {(p) => (
                <Select {...p} value={shiftRegId} onChange={(e) => setShiftRegId(e.target.value)} required>
                  {registers.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.location.name})
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={`Opening cash float (${currency})`}>
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  min={0}
                  step="0.01"
                  value={openingCash}
                  onChange={(e) => setOpeningCash(e.target.value)}
                  required
                />
              )}
            </Field>
            <Field label="Notes (optional)">
              {(p) => <Input {...p} value={shiftNotes} onChange={(e) => setShiftNotes(e.target.value)} placeholder="Morning counter shift" />}
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setOpenShiftModal(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={shiftBusy}>
                {shiftBusy ? "Opening..." : "Open shift"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Cash In / Out Modal */}
      <Dialog open={cashMoveModal} onOpenChange={setCashMoveModal}>
        <DialogContent title="Drawer cash movement">
          <form onSubmit={handleCashMovement} className="space-y-4">
            <Field label="Movement type">
              {(p) => (
                <Select
                  {...p}
                  value={cashMoveType}
                  onChange={(e) => setCashMoveType(e.target.value as "CASH_IN" | "CASH_OUT")}
                >
                  <option value="CASH_IN">Cash added to drawer</option>
                  <option value="CASH_OUT">Cash removed from drawer</option>
                </Select>
              )}
            </Field>
            <Field label={`Amount (${currency})`}>
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  min={0.01}
                  step="0.01"
                  value={cashMoveAmount}
                  onChange={(e) => setCashMoveAmount(e.target.value)}
                  required
                />
              )}
            </Field>
            <Field label="Reason">
              {(p) => (
                <Input
                  {...p}
                  value={cashMoveReason}
                  onChange={(e) => setCashMoveReason(e.target.value)}
                  placeholder="e.g. Petty cash payout or change refill"
                  required
                />
              )}
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setCashMoveModal(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={shiftBusy}>
                {shiftBusy ? "Saving..." : "Save movement"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Close Shift Reconciliation Modal */}
      <Dialog open={closeShiftModal} onOpenChange={setCloseShiftModal}>
        <DialogContent title="Close cashier shift">
          {activeShift && (
            <form onSubmit={handleCloseShift} className="space-y-4">
              <div className="rounded-xl bg-ivory/70 p-3.5 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-muted">Opening cash float</span>
                  <span className="num font-medium">{fmtMoney(currency, activeShift.openingCash)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Expected cash in drawer</span>
                  <span className="num font-semibold text-forest">{fmtMoney(currency, activeShift.expectedCash)}</span>
                </div>
              </div>
              <Field label={`Counted cash in drawer (${currency})`}>
                {(p) => (
                  <Input
                    {...p}
                    type="number"
                    min={0}
                    step="0.01"
                    value={actualCash}
                    onChange={(e) => setActualCash(e.target.value)}
                    required
                  />
                )}
              </Field>
              <Field label="Closing notes (optional)">
                {(p) => <Input {...p} value={shiftNotes} onChange={(e) => setShiftNotes(e.target.value)} placeholder="End of day reconciliation" />}
              </Field>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setCloseShiftModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" disabled={shiftBusy}>
                  {shiftBusy ? "Closing..." : "Close shift"}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Hold Cart Modal */}
      <Dialog open={holdModal} onOpenChange={setHoldModal}>
        <DialogContent title="Hold current cart">
          <form onSubmit={handleSuspendCart} className="space-y-4">
            <Field label="Label or customer note">
              {(p) => (
                <Input
                  {...p}
                  value={holdLabel}
                  onChange={(e) => setHoldLabel(e.target.value)}
                  placeholder="e.g. Fitting room 2 or Customer getting cash"
                />
              )}
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setHoldModal(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={shiftBusy}>
                Hold cart
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Held / Suspended Carts Modal */}
      <Dialog open={suspendedModal} onOpenChange={setSuspendedModal}>
        <DialogContent title="Held carts">
          {suspendedCarts.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">No held carts right now.</p>
          ) : (
            <ul className="divide-y divide-line">
              {suspendedCarts.map((sc) => (
                <li key={sc.id} className="flex items-center justify-between gap-3 py-3 text-xs">
                  <div>
                    <p className="font-medium text-charcoal">{sc.label}</p>
                    <p className="text-muted">
                      {sc.items.reduce((s, i) => s + i.quantity, 0)} item(s) · {sc.cashierName}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button type="button" variant="primary" size="sm" onClick={() => void handleResumeCart(sc.id)}>
                      Resume
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={async () => {
                        await posApi.deleteSuspendedCart(sc.id);
                        await loadPosData();
                      }}
                    >
                      Discard
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>

      {/* Completed Sale Receipt & Invoice Modal */}
      <Dialog open={Boolean(lastReceipt)} onOpenChange={(o) => !o && setLastReceipt(null)}>
        <DialogContent title={`Sale completed · ${lastReceipt?.invoiceNumber ?? ""}`} className="max-h-[90vh] max-w-2xl overflow-y-auto">
          {printableReceipt && <LiveReceiptDocument data={printableReceipt} origin={origin} initialMode="thermal" />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
