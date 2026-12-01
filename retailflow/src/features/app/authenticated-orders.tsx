"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  CreditCard,
  FileText,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  ShoppingBag,
  Wallet,
  XCircle,
} from "lucide-react";
import { LiveReceiptDocument, type PrintableReceiptData } from "@/components/live-receipt-document";
import { Badge, Field, Input, Panel, Select } from "@/components/ui/kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { useAuth } from "@/features/auth/auth-context";
import { formatDisplayLabel, friendlyErrorMessage } from "@/lib/labels";
import { fmtDateTime } from "@/lib/utils";
import { Kpi } from "./common";
import { NewOnlineOrderDialog } from "./new-online-order-dialog";
import { operationsApi } from "./operations-api";
import {
  posApi,
  type OrderDetailRecord,
  type OrderListItem,
  type PaymentLedgerItem,
  type ShiftSummaryRecord,
} from "./pos-api";

function fmtMoney(currency: string, amount: number): string {
  return `${currency} ${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function statusTone(status: string): "good" | "warn" | "bad" | "neutral" {
  switch (status) {
    case "COMPLETED":
    case "DELIVERED":
    case "CONFIRMED":
    case "PAID":
    case "OPEN":
      return "good";
    case "PARTIALLY_RETURNED":
    case "PARTIALLY_REFUNDED":
    case "PARTIALLY_PAID":
    case "PENDING":
    case "UNPAID":
    case "PACKED":
    case "SHIPPED":
    case "IN_TRANSIT":
    case "OUT_FOR_DELIVERY":
      return "warn";
    case "RETURNED":
    case "REFUNDED":
    case "CANCELLED":
    case "FAILED_DELIVERY":
    case "VOIDED":
      return "bad";
    default:
      return "neutral";
  }
}

function orderToPrintable(order: OrderDetailRecord): PrintableReceiptData {
  return {
    invoiceNumber: order.invoiceNumber,
    businessName: order.business.name,
    businessAddress: order.business.businessAddress,
    businessPhone: order.business.businessPhone,
    currency: order.currency,
    issuedAt: order.createdAt,
    status: order.status,
    paymentStatus: order.paymentStatus,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    subtotal: order.subtotal,
    discountTotal: order.discountTotal,
    taxTotal: order.taxTotal,
    grandTotal: order.grandTotal,
    paidTotal: order.amountPaid,
    changeGiven: order.changeGiven,
    receiptFooter: order.business.receiptFooter,
    receiptToken: order.receiptToken ?? null,
    items: order.items.map((i) => ({
      id: i.id,
      productName: i.productName,
      variantName: i.variantName,
      sku: i.sku,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      discountAmount: i.lineDiscount,
      lineTotal: i.lineTotal,
    })),
    payments: order.payments.map((p) => ({
      method: p.method,
      amount: p.amount,
      externalReference: p.externalReference,
    })),
  };
}

/* ===================================================================== Orders */
export function AuthenticatedOrdersView({ invoiceFocus = false }: { invoiceFocus?: boolean }) {
  const { session, hasPermission } = useAuth();
  const canManageOrders = hasPermission("orders.manage");
  const canRefund = hasPermission("refunds.approve");
  const canSeeProfit = hasPermission("reports.profit");

  const [orders, setOrders] = useState<OrderListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [channelFilter, setChannelFilter] = useState("");
  const [paymentFilter, setPaymentFilter] = useState("");
  const [showNewOnline, setShowNewOnline] = useState(false);

  const [selectedOrder, setSelectedOrder] = useState<OrderDetailRecord | null>(null);
  const [invoiceMode, setInvoiceMode] = useState<"thermal" | "a4">(invoiceFocus ? "a4" : "thermal");
  const [showReceiptModal, setShowReceiptModal] = useState(false);

  // Payment recording / cancel modal state
  const [showPayModal, setShowPayModal] = useState(false);
  const [payMethod, setPayMethod] = useState<"BANK_TRANSFER" | "CASH" | "CARD_TERMINAL" | "CASH_ON_DELIVERY">("BANK_TRANSFER");
  const [payAmount, setPayAmount] = useState("");
  const [payRef, setPayRef] = useState("");
  const [submittingAction, setSubmittingAction] = useState(false);

  // Return modal state
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [returnReason, setReturnReason] = useState("");
  const [refundMethod, setRefundMethod] = useState<"CASH" | "CARD_TERMINAL" | "BANK_TRANSFER">("CASH");
  const [returnQtys, setReturnQtys] = useState<Record<string, number>>({});
  const [returnConds, setReturnConds] = useState<Record<string, "RESELLABLE" | "DAMAGED">>({});
  const [submittingReturn, setSubmittingReturn] = useState(false);
  const [origin, setOrigin] = useState("");

  const tenantId = session?.activeTenant.id;

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const loadOrders = useCallback(async (p: number, q: string, st: string, pm: string, ch = "") => {
    setLoading(true);
    try {
      const res = await posApi.listOrders({
        page: p,
        pageSize: 20,
        search: q.trim() || undefined,
        status: st || undefined,
        channel: ch || undefined,
        paymentMethod: pm || undefined,
      });
      setOrders(res.items);
      setTotal(res.total);
      setPage(res.page);
      setTotalPages(res.totalPages);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not load sales history."), "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tenantId) void loadOrders(1, "", "", "", "");
  }, [tenantId, loadOrders]);

  const handleConfirmOrder = async (orderId: string) => {
    setSubmittingAction(true);
    try {
      await operationsApi.confirmOrder(orderId);
      toast("Order confirmed and stock reserved", "success");
      const refreshed = await posApi.getInvoice(orderId);
      setSelectedOrder(refreshed);
      await loadOrders(page, search, statusFilter, paymentFilter, channelFilter);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not confirm order."), "error");
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    const reason = window.prompt("Reason for cancelling this order:", "Customer requested cancellation");
    if (!reason || reason.trim().length < 3) return;
    setSubmittingAction(true);
    try {
      const res = await operationsApi.cancelOrder(orderId, reason.trim());
      toast(
        res.releasedReservedUnits > 0
          ? `Order cancelled (${res.releasedReservedUnits} reserved unit(s) released)`
          : "Order cancelled",
        "info",
      );
      const refreshed = await posApi.getInvoice(orderId);
      setSelectedOrder(refreshed);
      await loadOrders(page, search, statusFilter, paymentFilter, channelFilter);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not cancel order."), "error");
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) return;
    const amt = Number(payAmount);
    if (!amt || amt <= 0) return;
    setSubmittingAction(true);
    try {
      await operationsApi.recordOrderPayment(selectedOrder.id, {
        method: payMethod,
        amount: amt,
        externalReference: payRef.trim() || undefined,
      });
      toast("Payment recorded", "success");
      setShowPayModal(false);
      setPayRef("");
      const refreshed = await posApi.getInvoice(selectedOrder.id);
      setSelectedOrder(refreshed);
      await loadOrders(page, search, statusFilter, paymentFilter, channelFilter);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not record payment."), "error");
    } finally {
      setSubmittingAction(false);
    }
  };

  const openOrderDetail = async (id: string, openInvoiceDirectly = false) => {
    try {
      const detail = await posApi.getInvoice(id);
      setSelectedOrder(detail);
      if (openInvoiceDirectly) {
        setInvoiceMode(invoiceFocus ? "a4" : "thermal");
        setShowReceiptModal(true);
      }
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not load order details."), "error");
    }
  };

  const openReturnDialog = (order: OrderDetailRecord) => {
    const initialQtys: Record<string, number> = {};
    const initialConds: Record<string, "RESELLABLE" | "DAMAGED"> = {};
    for (const item of order.items) {
      initialQtys[item.id] = item.returnableQuantity > 0 ? 1 : 0;
      initialConds[item.id] = "RESELLABLE";
    }
    setReturnQtys(initialQtys);
    setReturnConds(initialConds);
    setReturnReason("");
    setRefundMethod("CASH");
    setShowReturnModal(true);
  };

  const handleCreateReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) return;
    const items = selectedOrder.items
      .map((item) => ({
        orderItemId: item.id,
        quantity: returnQtys[item.id] ?? 0,
        condition: returnConds[item.id] ?? ("RESELLABLE" as const),
      }))
      .filter((i) => i.quantity > 0);

    if (items.length === 0) {
      toast("Select at least one item quantity to return.", "error");
      return;
    }

    setSubmittingReturn(true);
    try {
      const res = await posApi.createReturn(selectedOrder.id, {
        reason: returnReason.trim() || "Customer return",
        refundMethod,
        items,
      });
      toast(`Return ${res.returnNumber} processed (${fmtMoney(selectedOrder.currency, res.refundTotal)})`, "success");
      setShowReturnModal(false);
      const refreshed = await posApi.getInvoice(selectedOrder.id);
      setSelectedOrder(refreshed);
      await loadOrders(page, search, statusFilter, paymentFilter);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Return could not be processed."), "error");
    } finally {
      setSubmittingReturn(false);
    }
  };

  if (!session) return null;

  const currency = session.activeTenant.currency;
  const pageRevenue = orders.reduce((s, o) => s + o.grandTotal, 0);
  const pageRefunds = orders.reduce((s, o) => s + o.refundedTotal, 0);
  const returnCount = orders.filter((o) => o.returnCount > 0).length;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={invoiceFocus ? "Invoices issued" : "Total orders"} value={total} sub="Saved sales records" />
        <Kpi
          label="Gross sales (page)"
          value={fmtMoney(currency, pageRevenue)}
          sub={`Showing ${orders.length} transaction(s)`}
        />
        <Kpi
          label="Returns & refunds"
          value={fmtMoney(currency, pageRefunds)}
          sub={`${returnCount} order(s) with returns`}
          tone={pageRefunds > 0 ? "bad" : "good"}
        />
        <Kpi
          label="Net sales (page)"
          value={fmtMoney(currency, Math.max(0, pageRevenue - pageRefunds))}
          sub="After customer refunds"
          tone="good"
        />
      </div>

      <Panel
        title={invoiceFocus ? "Invoices & digital receipts" : "Sales orders"}
        action={
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loadOrders(1, search, statusFilter, paymentFilter);
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Invoice, order #, customer..."
                className="w-48 pl-9 text-xs"
                aria-label="Search orders"
              />
            </div>
            <Select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                void loadOrders(1, search, e.target.value, paymentFilter, channelFilter);
              }}
              className="w-36 text-xs"
              aria-label="Filter by status"
            >
              <option value="">All statuses</option>
              <option value="PENDING">Pending</option>
              <option value="CONFIRMED">Confirmed</option>
              <option value="COMPLETED">Completed</option>
              <option value="PARTIALLY_RETURNED">Partially returned</option>
              <option value="RETURNED">Returned</option>
              <option value="CANCELLED">Cancelled</option>
            </Select>
            {!invoiceFocus && (
              <Select
                value={channelFilter}
                onChange={(e) => {
                  setChannelFilter(e.target.value);
                  void loadOrders(1, search, statusFilter, paymentFilter, e.target.value);
                }}
                className="w-36 text-xs"
                aria-label="Filter by channel"
              >
                <option value="">All channels</option>
                <option value="POS">In-store POS</option>
                <option value="WHATSAPP">WhatsApp</option>
                <option value="INSTAGRAM">Instagram</option>
                <option value="FACEBOOK">Facebook</option>
                <option value="WEBSITE">Website</option>
                <option value="PHONE">Telephone</option>
              </Select>
            )}
            <Select
              value={paymentFilter}
              onChange={(e) => {
                setPaymentFilter(e.target.value);
                void loadOrders(1, search, statusFilter, e.target.value, channelFilter);
              }}
              className="w-36 text-xs"
              aria-label="Filter by payment method"
            >
              <option value="">All payments</option>
              <option value="CASH">Cash</option>
              <option value="CARD_TERMINAL">Card payment</option>
              <option value="BANK_TRANSFER">Bank transfer</option>
              <option value="CASH_ON_DELIVERY">Cash on delivery</option>
            </Select>
            {canManageOrders && !invoiceFocus && (
              <Button type="button" variant="primary" size="sm" onClick={() => setShowNewOnline(true)}>
                <Plus className="size-4" aria-hidden /> New online order
              </Button>
            )}
          </form>
        }
      >
        {loading ? (
          <div className="p-8 text-center text-sm text-muted">Loading sales records...</div>
        ) : orders.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <span className="grid size-12 place-items-center rounded-full bg-sage text-forest">
              {invoiceFocus ? <FileText className="size-6" aria-hidden /> : <ShoppingBag className="size-6" aria-hidden />}
            </span>
            <h3 className="font-display text-xl">No sales yet</h3>
            <p className="max-w-md text-sm text-muted">
              Complete a sale in Point of Sale to generate numbered invoices, payment records, and digital QR receipts.
            </p>
            <Link href="/app/pos" className="text-sm font-semibold text-emerald underline">
              Open Point of Sale →
            </Link>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line bg-ivory/70 text-xs uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-4 py-3">Invoice</th>
                    <th className="px-4 py-3">Date &amp; cashier</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Payment</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    {canSeeProfit && !invoiceFocus && <th className="px-4 py-3 text-right">Est. profit</th>}
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {orders.map((order) => (
                    <tr key={order.id} className="hover:bg-ivory/50">
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs font-semibold text-forest">{order.invoiceNumber}</p>
                        <p className="text-[11px] text-muted">{order.itemCount} item(s) · {order.locationName}</p>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <p className="text-charcoal">{fmtDateTime(order.createdAt)}</p>
                        <p className="text-muted">{order.cashierName ?? "Staff"}</p>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <p className="text-charcoal">{order.customerName ?? "Walk-in customer"}</p>
                        <p className="text-[11px] text-muted">{formatDisplayLabel(order.channel)}</p>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <p>{formatDisplayLabel(order.paymentMethod)}</p>
                        <Badge tone={statusTone(order.paymentStatus)} className="mt-1">
                          {formatDisplayLabel(order.paymentStatus)}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <Badge tone={statusTone(order.status)}>{formatDisplayLabel(order.status)}</Badge>
                          {order.channel !== "POS" && (
                            <Badge tone={statusTone(order.fulfillmentStatus)}>
                              {formatDisplayLabel(order.fulfillmentStatus)}
                            </Badge>
                          )}
                        </div>
                      </td>
                      <td className="num px-4 py-3 text-right font-semibold">
                        {fmtMoney(order.currency, order.grandTotal)}
                        {order.refundedTotal > 0 && (
                          <span className="block text-[11px] font-normal text-danger">
                            -{fmtMoney(order.currency, order.refundedTotal)} refunded
                          </span>
                        )}
                      </td>
                      {canSeeProfit && !invoiceFocus && (
                        <td className="num px-4 py-3 text-right text-xs text-emerald">
                          {order.estimatedProfit !== undefined ? fmtMoney(order.currency, order.estimatedProfit) : "—"}
                        </td>
                      )}
                      <td className="px-4 py-3 text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void openOrderDetail(order.id, invoiceFocus)}
                          >
                            {invoiceFocus ? "Invoice" : "Details"}
                          </Button>
                          {!invoiceFocus && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => void openOrderDetail(order.id, true)}
                            >
                              <Receipt className="size-3.5" aria-hidden />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-line px-4 py-3 text-xs">
                <span className="text-muted">
                  Page {page} of {totalPages}
                </span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => void loadOrders(page - 1, search, statusFilter, paymentFilter)}
                  >
                    Previous
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page >= totalPages}
                    onClick={() => void loadOrders(page + 1, search, statusFilter, paymentFilter)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Panel>

      {/* Order Detail Modal */}
      <Dialog
        open={Boolean(selectedOrder) && !showReceiptModal && !showReturnModal && !showPayModal}
        onOpenChange={(o) => !o && setSelectedOrder(null)}
      >
        <DialogContent title={`Order ${selectedOrder?.invoiceNumber ?? ""}`} className="max-h-[90vh] max-w-2xl overflow-y-auto">
          {selectedOrder && (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-ivory/70 p-3.5">
                <div>
                  <p className="font-semibold text-charcoal">{selectedOrder.customerName ?? "Walk-in customer"}</p>
                  <p className="text-muted">
                    {fmtDateTime(selectedOrder.createdAt)} · {selectedOrder.location.name} · Cashier:{" "}
                    {selectedOrder.cashierName ?? "Staff"}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={statusTone(selectedOrder.status)}>{formatDisplayLabel(selectedOrder.status)}</Badge>
                  <Badge tone={statusTone(selectedOrder.paymentStatus)}>
                    {formatDisplayLabel(selectedOrder.paymentStatus)}
                  </Badge>
                  <Badge tone={statusTone(selectedOrder.fulfillmentStatus)}>
                    {formatDisplayLabel(selectedOrder.fulfillmentStatus)}
                  </Badge>
                  {canManageOrders && selectedOrder.status === "PENDING" && (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={submittingAction}
                      onClick={() => void handleConfirmOrder(selectedOrder.id)}
                    >
                      <CheckCircle2 className="size-3.5" aria-hidden /> Confirm &amp; reserve
                    </Button>
                  )}
                  {canManageOrders &&
                    (selectedOrder.status === "PENDING" || selectedOrder.status === "CONFIRMED") &&
                    selectedOrder.items.every((i) => i.shippedQuantity === 0) && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={submittingAction}
                        onClick={() => void handleCancelOrder(selectedOrder.id)}
                      >
                        <XCircle className="size-3.5" aria-hidden /> Cancel order
                      </Button>
                    )}
                  {canManageOrders &&
                    selectedOrder.balanceDue > 0 &&
                    selectedOrder.status !== "CANCELLED" &&
                    selectedOrder.status !== "RETURNED" && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setPayAmount(String(selectedOrder.balanceDue));
                          setPayMethod(selectedOrder.codAmount > 0 ? "CASH_ON_DELIVERY" : "BANK_TRANSFER");
                          setShowPayModal(true);
                        }}
                      >
                        <CreditCard className="size-3.5" aria-hidden /> Record payment
                      </Button>
                    )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setInvoiceMode("a4");
                      setShowReceiptModal(true);
                    }}
                  >
                    <FileText className="size-3.5" aria-hidden /> Invoice &amp; QR
                  </Button>
                  {canRefund && selectedOrder.items.some((i) => i.returnableQuantity > 0) && (
                    <Button type="button" variant="outline" size="sm" onClick={() => openReturnDialog(selectedOrder)}>
                      <RotateCcw className="size-3.5" aria-hidden /> Process return
                    </Button>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-line">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-line bg-ivory/70 text-[11px] uppercase text-muted">
                    <tr>
                      <th className="px-3 py-2">Item</th>
                      <th className="px-3 py-2 text-right">Qty</th>
                      <th className="px-3 py-2 text-right">Price</th>
                      <th className="px-3 py-2 text-right">Line total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {selectedOrder.items.map((item) => (
                      <tr key={item.id}>
                        <td className="px-3 py-2">
                          <p className="font-medium text-charcoal">{item.productName}</p>
                          <p className="text-muted">
                            {item.variantName} · <span className="font-mono">{item.sku}</span>
                            {item.reservedQuantity > 0 ? ` · ${item.reservedQuantity} reserved` : ""}
                            {item.shippedQuantity > 0 && selectedOrder.channel !== "POS" ? ` · ${item.shippedQuantity} shipped` : ""}
                            {item.returnedQuantity > 0 ? ` · ${item.returnedQuantity} returned` : ""}
                          </p>
                        </td>
                        <td className="num px-3 py-2 text-right">{item.quantity}</td>
                        <td className="num px-3 py-2 text-right">{fmtMoney(selectedOrder.currency, item.unitPrice)}</td>
                        <td className="num px-3 py-2 text-right font-medium">
                          {fmtMoney(selectedOrder.currency, item.lineTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-line p-3">
                  <p className="font-semibold uppercase tracking-wider text-muted">Payments</p>
                  <ul className="mt-2 space-y-1">
                    {selectedOrder.payments.map((p) => (
                      <li key={p.id} className="flex justify-between">
                        <span>{formatDisplayLabel(p.method)}</span>
                        <span className="num font-medium">{fmtMoney(selectedOrder.currency, p.amount)}</span>
                      </li>
                    ))}
                    {selectedOrder.changeGiven > 0 && (
                      <li className="flex justify-between text-emerald">
                        <span>Change returned</span>
                        <span className="num">{fmtMoney(selectedOrder.currency, selectedOrder.changeGiven)}</span>
                      </li>
                    )}
                  </ul>
                </div>

                <dl className="num space-y-1 rounded-xl border border-line p-3">
                  <div className="flex justify-between text-muted">
                    <dt>Subtotal</dt>
                    <dd>{fmtMoney(selectedOrder.currency, selectedOrder.subtotal)}</dd>
                  </div>
                  {selectedOrder.discountTotal > 0 && (
                    <div className="flex justify-between text-emerald">
                      <dt>Discount</dt>
                      <dd>-{fmtMoney(selectedOrder.currency, selectedOrder.discountTotal)}</dd>
                    </div>
                  )}
                  {selectedOrder.deliveryCharge > 0 && (
                    <div className="flex justify-between text-muted">
                      <dt>Delivery charge</dt>
                      <dd>{fmtMoney(selectedOrder.currency, selectedOrder.deliveryCharge)}</dd>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-line pt-1.5 text-sm font-semibold text-forest">
                    <dt>Grand total</dt>
                    <dd>{fmtMoney(selectedOrder.currency, selectedOrder.grandTotal)}</dd>
                  </div>
                  {selectedOrder.balanceDue > 0 && (
                    <div className="flex justify-between text-amber-800">
                      <dt>Balance due</dt>
                      <dd>{fmtMoney(selectedOrder.currency, selectedOrder.balanceDue)}</dd>
                    </div>
                  )}
                  {selectedOrder.refundedTotal > 0 && (
                    <div className="flex justify-between text-danger">
                      <dt>Refunded</dt>
                      <dd>-{fmtMoney(selectedOrder.currency, selectedOrder.refundedTotal)}</dd>
                    </div>
                  )}
                </dl>
              </div>

              {selectedOrder.returns.length > 0 && (
                <div className="rounded-xl border border-line p-3">
                  <p className="font-semibold uppercase tracking-wider text-muted">Return history</p>
                  <ul className="mt-2 divide-y divide-line">
                    {selectedOrder.returns.map((ret) => (
                      <li key={ret.id} className="flex items-center justify-between py-2">
                        <div>
                          <p className="font-medium text-charcoal">
                            {ret.returnNumber} · {ret.reason}
                          </p>
                          <p className="text-muted">
                            {ret.items
                              .map((ri) => `${ri.quantity} × ${formatDisplayLabel(ri.condition)}${ri.restocked ? " (restocked)" : ""}`)
                              .join(", ")}
                          </p>
                        </div>
                        <span className="num font-semibold text-danger">
                          -{fmtMoney(selectedOrder.currency, ret.refundTotal)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Printable Invoice & Thermal Receipt Modal */}
      <Dialog open={showReceiptModal && Boolean(selectedOrder)} onOpenChange={setShowReceiptModal}>
        <DialogContent title={`Invoice ${selectedOrder?.invoiceNumber ?? ""}`} className="max-h-[90vh] max-w-2xl overflow-y-auto">
          {selectedOrder && (
            <LiveReceiptDocument data={orderToPrintable(selectedOrder)} origin={origin} initialMode={invoiceMode} />
          )}
        </DialogContent>
      </Dialog>

      {/* Return & Refund Modal */}
      <Dialog open={showReturnModal && Boolean(selectedOrder)} onOpenChange={setShowReturnModal}>
        <DialogContent title={`Process return · ${selectedOrder?.invoiceNumber ?? ""}`} className="max-w-xl">
          {selectedOrder && (
            <form onSubmit={handleCreateReturn} className="space-y-4">
              <div className="space-y-2 rounded-xl border border-line p-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted">Items to return</p>
                {selectedOrder.items
                  .filter((i) => i.returnableQuantity > 0)
                  .map((item) => (
                    <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 first:border-t-0 first:pt-0 text-xs">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-charcoal">{item.productName}</p>
                        <p className="text-muted">
                          {item.variantName} · Returnable: {item.returnableQuantity}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Input
                          type="number"
                          min={0}
                          max={item.returnableQuantity}
                          value={String(returnQtys[item.id] ?? 0)}
                          onChange={(e) =>
                            setReturnQtys((prev) => ({
                              ...prev,
                              [item.id]: Math.min(item.returnableQuantity, Math.max(0, Number(e.target.value) || 0)),
                            }))
                          }
                          className="h-8 w-16 text-xs"
                          aria-label={`Return quantity for ${item.productName}`}
                        />
                        <Select
                          value={returnConds[item.id] ?? "RESELLABLE"}
                          onChange={(e) =>
                            setReturnConds((prev) => ({
                              ...prev,
                              [item.id]: e.target.value as "RESELLABLE" | "DAMAGED",
                            }))
                          }
                          className="h-8 w-32 text-xs"
                          aria-label={`Return condition for ${item.productName}`}
                        >
                          <option value="RESELLABLE">Resellable (restock)</option>
                          <option value="DAMAGED">Damaged (no restock)</option>
                        </Select>
                      </div>
                    </div>
                  ))}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Refund method">
                  {(p) => (
                    <Select
                      {...p}
                      value={refundMethod}
                      onChange={(e) => setRefundMethod(e.target.value as "CASH" | "CARD_TERMINAL" | "BANK_TRANSFER")}
                    >
                      <option value="CASH">Cash refund</option>
                      <option value="CARD_TERMINAL">Card refund</option>
                      <option value="BANK_TRANSFER">Bank transfer</option>
                    </Select>
                  )}
                </Field>
                <Field label="Reason *">
                  {(p) => (
                    <Input
                      {...p}
                      value={returnReason}
                      onChange={(e) => setReturnReason(e.target.value)}
                      placeholder="e.g. Size exchange or defective stitch"
                      required
                    />
                  )}
                </Field>
              </div>

              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setShowReturnModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" disabled={submittingReturn}>
                  {submittingReturn ? "Processing..." : "Confirm return & refund"}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Record Payment Modal */}
      <Dialog open={showPayModal && Boolean(selectedOrder)} onOpenChange={setShowPayModal}>
        <DialogContent title={`Record payment · ${selectedOrder?.orderNumber ?? ""}`} className="max-w-md">
          {selectedOrder && (
            <form onSubmit={handleRecordPayment} className="space-y-4">
              <div className="rounded-xl bg-ivory/70 p-3 text-xs">
                <p className="text-muted">Remaining balance due</p>
                <p className="num text-base font-bold text-forest">
                  {fmtMoney(selectedOrder.currency, selectedOrder.balanceDue)}
                </p>
              </div>
              <Field label="Payment method">
                {(p) => (
                  <Select
                    {...p}
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value as typeof payMethod)}
                  >
                    <option value="BANK_TRANSFER">Bank transfer</option>
                    <option value="CASH_ON_DELIVERY">Cash on delivery</option>
                    <option value="CASH">Cash</option>
                    <option value="CARD_TERMINAL">Card payment</option>
                  </Select>
                )}
              </Field>
              <Field label={`Amount (${selectedOrder.currency}) *`}>
                {(p) => (
                  <Input
                    {...p}
                    required
                    type="number"
                    min="0.01"
                    max={selectedOrder.balanceDue}
                    step="0.01"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                  />
                )}
              </Field>
              <Field label="Reference (optional)">
                {(p) => (
                  <Input
                    {...p}
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder="Bank slip or courier receipt reference"
                  />
                )}
              </Field>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setShowPayModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" disabled={submittingAction}>
                  {submittingAction ? "Saving…" : "Record payment"}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <NewOnlineOrderDialog
        open={showNewOnline}
        onOpenChange={setShowNewOnline}
        currency={currency}
        onCreated={() => void loadOrders(1, search, statusFilter, paymentFilter, channelFilter)}
      />
    </div>
  );
}

/* ===================================================== Payments & Shifts View */
export function AuthenticatedPaymentsView() {
  const { session } = useAuth();
  const [payments, setPayments] = useState<PaymentLedgerItem[]>([]);
  const [shifts, setShifts] = useState<ShiftSummaryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const tenantId = session?.activeTenant.id;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [pay, sh] = await Promise.all([posApi.listPayments(), posApi.listShifts()]);
      setPayments(pay);
      setShifts(sh);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not load payments."), "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tenantId) void load();
  }, [tenantId, load]);

  if (!session) return null;

  const currency = session.activeTenant.currency;
  const cashTotal = payments.filter((p) => p.method === "CASH").reduce((s, p) => s + p.amount, 0);
  const cardTotal = payments.filter((p) => p.method === "CARD_TERMINAL").reduce((s, p) => s + p.amount, 0);
  const bankTotal = payments.filter((p) => p.method === "BANK_TRANSFER").reduce((s, p) => s + p.amount, 0);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Cash collected" value={fmtMoney(currency, cashTotal)} sub="Recorded cash payments" />
        <Kpi label="Card payments" value={fmtMoney(currency, cardTotal)} sub="Card terminal receipts" />
        <Kpi label="Bank transfers" value={fmtMoney(currency, bankTotal)} sub="Direct transfers" />
        <Kpi label="Cashier shifts" value={shifts.length} sub={`${shifts.filter((s) => s.status === "OPEN").length} currently open`} />
      </div>

      <Panel title="Payment records">
        {loading ? (
          <div className="p-8 text-center text-sm text-muted">Loading payments...</div>
        ) : payments.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
            <CreditCard className="size-8 text-forest/60" aria-hidden />
            <p className="font-display text-lg">No payments recorded yet</p>
            <p className="text-sm text-muted">Payments from completed POS sales appear here automatically.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-ivory/70 text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-3">Date &amp; time</th>
                  <th className="px-4 py-3">Invoice</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {payments.map((p) => (
                  <tr key={p.id} className="hover:bg-ivory/50">
                    <td className="px-4 py-3 text-xs text-muted">{fmtDateTime(p.createdAt)}</td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-forest">{p.invoiceNumber}</td>
                    <td className="px-4 py-3 text-xs">
                      <Badge tone="neutral">{formatDisplayLabel(p.method)}</Badge>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">{p.externalReference ?? "—"}</td>
                    <td className="num px-4 py-3 text-right font-semibold">{fmtMoney(p.currency, p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Cashier shift reconciliations">
        {shifts.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
            <Wallet className="size-7 text-forest/60" aria-hidden />
            <p className="text-sm text-muted">No cashier shifts have been opened yet.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-ivory/70 text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-3">Register &amp; cashier</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Opening</th>
                  <th className="px-4 py-3 text-right">Expected</th>
                  <th className="px-4 py-3 text-right">Counted</th>
                  <th className="px-4 py-3 text-right">Variance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {shifts.map((s) => (
                  <tr key={s.id} className="hover:bg-ivory/50">
                    <td className="px-4 py-3 text-xs">
                      <p className="font-medium text-charcoal">{s.register.name}</p>
                      <p className="text-muted">
                        {s.cashierName} · {s.orderCount} sale(s)
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={statusTone(s.status)}>{formatDisplayLabel(s.status)}</Badge>
                    </td>
                    <td className="num px-4 py-3 text-right text-xs">{fmtMoney(currency, s.openingCash)}</td>
                    <td className="num px-4 py-3 text-right text-xs font-medium">{fmtMoney(currency, s.expectedCash)}</td>
                    <td className="num px-4 py-3 text-right text-xs">
                      {s.actualCash !== null ? fmtMoney(currency, s.actualCash) : "—"}
                    </td>
                    <td
                      className={`num px-4 py-3 text-right text-xs font-semibold ${
                        s.variance === null
                          ? "text-muted"
                          : s.variance === 0
                            ? "text-emerald"
                            : "text-danger"
                      }`}
                    >
                      {s.variance !== null ? fmtMoney(currency, s.variance) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
