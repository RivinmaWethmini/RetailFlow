import { apiRequest, apiUploadForm } from "@/lib/api-client";

export interface ProductImageRecord {
  id: string;
  productId?: string;
  variantId: string | null;
  url: string;
  altText: string | null;
  isPrimary: boolean;
  sortOrder: number;
  width: number;
  height: number;
}

export interface RegisterRecord {
  id: string;
  code: string;
  name: string;
  location: { id: string; code: string; name: string };
  activeShift: {
    id: string;
    openedAt: string;
    openingCash: number;
    expectedCash: number;
    cashierName: string;
  } | null;
}

export interface ActiveShiftRecord {
  id: string;
  status: "OPEN" | "CLOSED";
  register: { id: string; code: string; name: string };
  location: { id: string; code: string; name: string };
  cashier: { id: string; fullName: string };
  openingCash: number;
  expectedCash: number;
  openedAt: string;
  notes: string | null;
  cashMovements: Array<{
    id: string;
    movementType: string;
    amount: number;
    reason: string;
    createdAt: string;
  }>;
}

export interface ShiftSummaryRecord {
  id: string;
  status: "OPEN" | "CLOSED";
  register: { id: string; code: string; name: string };
  cashierName: string;
  orderCount: number;
  openingCash: number;
  expectedCash: number;
  actualCash: number | null;
  variance: number | null;
  openedAt: string;
  closedAt: string | null;
  notes: string | null;
}

export interface CheckoutResponse {
  orderId: string;
  orderNumber: string;
  invoiceNumber: string;
  currency: string;
  status: string;
  paymentStatus: string;
  subtotal: number;
  discountTotal: number;
  taxRate: number;
  taxTotal: number;
  grandTotal: number;
  amountPaid: number;
  changeGiven: number;
  createdAt: string;
  receiptToken: string;
  idempotentReplay: boolean;
  items: Array<{
    id: string;
    variantId: string;
    sku: string;
    productName: string;
    variantName: string;
    quantity: number;
    unitPrice: number;
    lineDiscount: number;
    taxAmount: number;
    lineTotal: number;
  }>;
  payments: Array<{
    id: string;
    method: "CASH" | "CARD_TERMINAL" | "BANK_TRANSFER";
    amount: number;
    tenderedAmount: number;
    changeAmount: number;
    externalReference: string | null;
  }>;
}

export interface OrderListItem {
  id: string;
  orderNumber: string;
  invoiceNumber: string;
  channel: string;
  status: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  paymentMethod: string;
  currency: string;
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  cashierName: string | null;
  locationName: string;
  itemCount: number;
  returnCount: number;
  subtotal: number;
  discountTotal: number;
  deliveryCharge: number;
  taxTotal: number;
  grandTotal: number;
  amountPaid: number;
  codAmount: number;
  codCollected: boolean;
  refundedTotal: number;
  expectedDeliveryDate: string | null;
  costTotal?: number;
  estimatedProfit?: number;
  createdAt: string;
}

export interface OrderDetailRecord {
  id: string;
  orderNumber: string;
  invoiceNumber: string;
  channel: string;
  status: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  currency: string;
  business: {
    name: string;
    businessPhone: string | null;
    businessAddress: string | null;
    receiptFooter: string | null;
  };
  location: { id: string; code: string; name: string };
  cashierName: string | null;
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  shippingAddressSnapshot: {
    label?: string | null;
    recipientName?: string | null;
    phone?: string | null;
    line1: string;
    line2?: string | null;
    city: string;
    district?: string | null;
    postalCode?: string | null;
    country?: string | null;
  } | null;
  subtotal: number;
  discountTotal: number;
  deliveryCharge: number;
  taxRate: number;
  taxTotal: number;
  grandTotal: number;
  amountPaid: number;
  balanceDue: number;
  codAmount: number;
  codCollected: boolean;
  changeGiven: number;
  refundedTotal: number;
  costTotal?: number;
  expectedDeliveryDate: string | null;
  confirmedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  notes: string | null;
  createdAt: string;
  receiptToken?: string;
  publicReceiptPath?: string;
  items: Array<{
    id: string;
    productId: string;
    variantId: string;
    sku: string;
    productName: string;
    variantName: string;
    quantity: number;
    reservedQuantity: number;
    shippedQuantity: number;
    returnedQuantity: number;
    returnableQuantity: number;
    unitPrice: number;
    unitCost?: number;
    lineDiscount: number;
    taxRate: number;
    taxAmount: number;
    lineTotal: number;
  }>;
  payments: Array<{
    id: string;
    method: string;
    amount: number;
    tenderedAmount: number;
    changeAmount: number;
    externalReference: string | null;
    createdAt: string;
  }>;
  returns: Array<{
    id: string;
    returnNumber: string;
    reason: string;
    refundTotal: number;
    processedBy: string | null;
    createdAt: string;
    items: Array<{
      id: string;
      orderItemId: string;
      quantity: number;
      condition: "RESELLABLE" | "DAMAGED";
      restocked: boolean;
      refundAmount: number;
    }>;
  }>;
}

export interface DashboardSummary {
  currency: string;
  timezone: string;
  todaySales: number;
  todayOrders: number;
  totalOrders: number;
  netSales: number;
  cashCollected: number;
  cardAndBankCollected: number;
  returnedSales: number;
  estimatedGrossProfit?: number;
  totalProducts: number;
  activeVariants: number;
  totalSuppliers: number;
  totalUnitsOnHand: number;
  lowStockCount: number;
  recentTransactions: Array<{
    id: string;
    invoiceNumber: string;
    orderNumber: string;
    status: string;
    paymentStatus: string;
    customerName: string | null;
    cashierName: string | null;
    grandTotal: number;
    refundedTotal: number;
    createdAt: string;
  }>;
  topSellingProducts: Array<{
    productName: string;
    unitsSold: number;
    revenue: number;
  }>;
  dailyTrend?: Array<{
    date: string;
    sales: number;
    orders: number;
  }>;
}

export interface SuspendedCartRecord {
  id: string;
  label: string;
  customerName: string | null;
  locationId: string;
  locationName: string;
  cashierName: string;
  discountAmount: number;
  items: Array<{ variantId: string; quantity: number; lineDiscount?: number }>;
  notes: string | null;
  createdAt: string;
}

export interface PaymentLedgerItem {
  id: string;
  orderId: string;
  orderNumber: string;
  invoiceNumber: string;
  orderStatus: string;
  currency: string;
  method: string;
  amount: number;
  tenderedAmount: number;
  changeAmount: number;
  externalReference: string | null;
  recordedBy: string | null;
  createdAt: string;
}

export interface PublicReceiptRecord {
  invoiceNumber: string;
  businessName: string;
  businessAddress: string | null;
  businessPhone: string | null;
  receiptFooter: string | null;
  currency: string;
  issuedAt: string;
  status: string;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  grandTotal: number;
  paidTotal: number;
  changeGiven: number;
  items: Array<{
    productName: string;
    variantName: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  payments: Array<{
    method: string;
    amount: number;
  }>;
}

export const posApi = {
  // Product Media
  uploadProductImage: (productId: string, file: File, opts?: { variantId?: string; isPrimary?: boolean; altText?: string }) => {
    const fd = new FormData();
    fd.append("file", file);
    if (opts?.variantId) fd.append("variantId", opts.variantId);
    if (opts?.isPrimary) fd.append("isPrimary", "true");
    if (opts?.altText) fd.append("altText", opts.altText);
    return apiUploadForm<ProductImageRecord>(`/products/${productId}/images`, fd);
  },
  setPrimaryImage: (productId: string, imageId: string) =>
    apiRequest<ProductImageRecord>(`/products/${productId}/images/${imageId}`, {
      method: "PATCH",
      body: { isPrimary: true },
    }),
  deleteProductImage: (productId: string, imageId: string) =>
    apiRequest<{ id: string; deleted: boolean }>(`/products/${productId}/images/${imageId}`, { method: "DELETE" }),

  // POS Checkout
  checkout: (body: {
    idempotencyKey: string;
    locationId: string;
    shiftId?: string;
    customerName?: string;
    customerPhone?: string;
    orderDiscount?: number;
    discountReason?: string;
    notes?: string;
    lines: Array<{ variantId: string; quantity: number; lineDiscount?: number }>;
    payments: Array<{ method: "CASH" | "CARD_TERMINAL" | "BANK_TRANSFER"; amount: number; externalReference?: string }>;
  }) => apiRequest<CheckoutResponse>("/pos/checkout", { method: "POST", body }),

  // Registers & Shifts
  listRegisters: () => apiRequest<RegisterRecord[]>("/pos/registers"),
  getActiveShift: () => apiRequest<ActiveShiftRecord | null>("/pos/shifts/active"),
  listShifts: () => apiRequest<ShiftSummaryRecord[]>("/pos/shifts"),
  openShift: (body: { registerId: string; openingCash: number; notes?: string }) =>
    apiRequest<ActiveShiftRecord>("/pos/shifts/open", { method: "POST", body }),
  recordCashMovement: (shiftId: string, body: { movementType: "CASH_IN" | "CASH_OUT"; amount: number; reason: string }) =>
    apiRequest<{ id: string; expectedCash: number }>(`/pos/shifts/${shiftId}/cash-movements`, { method: "POST", body }),
  closeShift: (shiftId: string, body: { actualCash: number; notes?: string }) =>
    apiRequest<{ id: string; expectedCash: number; actualCash: number; variance: number }>(`/pos/shifts/${shiftId}/close`, {
      method: "POST",
      body,
    }),

  // Suspended Carts
  listSuspendedCarts: () => apiRequest<SuspendedCartRecord[]>("/pos/suspended-carts"),
  suspendCart: (body: {
    locationId: string;
    label: string;
    customerName?: string;
    discountAmount?: number;
    items: Array<{ variantId: string; quantity: number; lineDiscount?: number }>;
  }) => apiRequest<{ id: string; label: string }>("/pos/suspended-carts", { method: "POST", body }),
  resumeSuspendedCart: (cartId: string) =>
    apiRequest<{
      label: string;
      locationId: string;
      customerName: string | null;
      discountAmount: number;
      items: Array<{
        variantId: string;
        sku: string;
        productName: string;
        variantName: string;
        unitPrice: number;
        available: number;
        quantity: number;
        lineDiscount: number;
      }>;
      warnings: string[];
    }>(`/pos/suspended-carts/${cartId}/resume`, { method: "POST" }),
  deleteSuspendedCart: (cartId: string) =>
    apiRequest<{ id: string }>(`/pos/suspended-carts/${cartId}`, { method: "DELETE" }),

  // Orders, Invoices, Returns, Payments & Dashboard
  getDashboardSummary: () => apiRequest<DashboardSummary>("/orders/dashboard/summary"),
  listOrders: (params?: {
    search?: string;
    status?: string;
    fulfillmentStatus?: string;
    channel?: string;
    paymentMethod?: string;
    page?: number;
    pageSize?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set("search", params.search);
    if (params?.status) qs.set("status", params.status);
    if (params?.fulfillmentStatus) qs.set("fulfillmentStatus", params.fulfillmentStatus);
    if (params?.channel) qs.set("channel", params.channel);
    if (params?.paymentMethod) qs.set("paymentMethod", params.paymentMethod);
    if (params?.page) qs.set("page", String(params.page));
    if (params?.pageSize) qs.set("pageSize", String(params.pageSize));
    const q = qs.toString();
    return apiRequest<{ page: number; pageSize: number; total: number; totalPages: number; items: OrderListItem[] }>(
      `/orders${q ? `?${q}` : ""}`,
    );
  },
  getOrder: (id: string) => apiRequest<OrderDetailRecord>(`/orders/${id}`),
  getInvoice: (id: string) => apiRequest<OrderDetailRecord>(`/orders/${id}/invoice`),
  listPayments: () => apiRequest<PaymentLedgerItem[]>("/orders/payments/ledger"),
  createReturn: (
    orderId: string,
    body: {
      reason: string;
      refundMethod: "CASH" | "CARD_TERMINAL" | "BANK_TRANSFER";
      externalReference?: string;
      items: Array<{ orderItemId: string; quantity: number; condition: "RESELLABLE" | "DAMAGED" }>;
    },
  ) =>
    apiRequest<{ returnId: string; returnNumber: string; refundTotal: number; orderStatus: string }>(
      `/orders/${orderId}/returns`,
      { method: "POST", body },
    ),
  getPublicReceipt: (token: string) =>
    apiRequest<PublicReceiptRecord>(`/receipts/public/${encodeURIComponent(token)}`, { auth: false }),
};
