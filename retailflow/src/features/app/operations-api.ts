import { API_BASE_URL, apiRequest, apiUploadForm } from "@/lib/api-client";

export function publicTrackingImageUrl(token: string, imageId: string): string {
  return `${API_BASE_URL}/track/${encodeURIComponent(token)}/media/${encodeURIComponent(imageId)}`;
}

export interface CourierRecord {
  id: string;
  code: string;
  name: string;
  contactName: string | null;
  phone: string | null;
  trackingUrlTemplate: string | null;
  defaultRate: number;
  isActive: boolean;
  shipmentCount: number;
}

export interface PackingQueueOrder {
  orderId: string;
  orderNumber: string;
  invoiceNumber: string;
  channel: string;
  fulfillmentStatus: string;
  paymentStatus: string;
  customerName: string | null;
  customerPhone: string | null;
  shippingAddressSnapshot: {
    line1: string;
    line2?: string | null;
    city: string;
    district?: string | null;
  } | null;
  codAmount: number;
  expectedDeliveryDate: string | null;
  createdAt: string;
  hasUnallocatedItems: boolean;
  items: Array<{
    orderItemId: string;
    productName: string;
    variantName: string;
    sku: string;
    barcode: string | null;
    quantity: number;
    allocatedQuantity: number;
    unallocatedQuantity: number;
    shippedQuantity: number;
  }>;
  shipments: Array<{ id: string; parcelNumber: string; status: string; trackingNumber: string | null }>;
}

export interface ShipmentRecord {
  id: string;
  orderId: string;
  orderNumber: string;
  invoiceNumber: string;
  channel: string;
  customerName: string | null;
  customerPhone: string | null;
  currency: string;
  parcelNumber: string;
  trackingNumber: string | null;
  status: string;
  courier: { id: string; code: string; name: string; trackingUrlTemplate: string | null } | null;
  estimatedDeliveryStart: string | null;
  estimatedDeliveryEnd: string | null;
  weightGrams: number | null;
  packingNotes: string | null;
  packedAt: string | null;
  shippedAt: string | null;
  deliveredAt: string | null;
  codAmount: number;
  codSettlementStatus: string;
  hasActiveTrackingLink: boolean;
  shippingAddressSnapshot: {
    line1: string;
    line2?: string | null;
    city: string;
    district?: string | null;
  } | null;
  items: Array<{
    id: string;
    orderItemId: string;
    productName: string;
    variantName: string;
    sku: string;
    barcode: string | null;
    quantity: number;
    verifiedQuantity: number;
    isVerified: boolean;
  }>;
  events: Array<{
    id: string;
    status: string;
    title: string;
    description: string | null;
    locationLabel: string | null;
    occurredAt: string;
  }>;
  createdAt: string;
}

export interface ShippingLabelRecord {
  parcelNumber: string;
  trackingNumber: string | null;
  orderNumber: string;
  invoiceNumber: string;
  status: string;
  courierName: string | null;
  weightGrams: number | null;
  codAmount: number;
  currency: string;
  sender: { name: string; businessPhone: string | null; businessAddress: string | null };
  recipient: {
    name: string | null;
    phone: string | null;
    address: { line1: string; line2?: string | null; city: string; district?: string | null; postalCode?: string | null } | null;
  };
  items: Array<{ productName: string; variantName: string; sku: string; quantity: number }>;
}

export interface PublicTrackingRecord {
  store: { name: string; phone: string | null; address: string | null };
  orderNumber: string;
  channel: string;
  orderStatus: string;
  fulfillmentStatus: string;
  currency: string;
  placedAt: string;
  confirmedAt: string | null;
  expectedDeliveryDate: string | null;
  orderItems: Array<{
    productName: string;
    variantName: string;
    sku: string;
    quantity: number;
    primaryImageId: string | null;
  }>;
  parcels: Array<{
    parcelNumber: string;
    status: string;
    courierName: string | null;
    courierTrackingUrlTemplate: string | null;
    trackingNumber: string | null;
    estimatedDeliveryStart: string | null;
    estimatedDeliveryEnd: string | null;
    packedAt: string | null;
    shippedAt: string | null;
    deliveredAt: string | null;
    items: Array<{
      productName: string;
      variantName: string;
      sku: string;
      quantity: number;
      primaryImageId: string | null;
    }>;
    events: Array<{
      status: string;
      title: string;
      description: string | null;
      locationLabel: string | null;
      occurredAt: string;
    }>;
  }>;
}

export type CustomerSegment = "VIP" | "RETURNING" | "NEW" | "AT_RISK";

export interface CustomerAddressRecord {
  id: string;
  label: string;
  recipientName: string | null;
  phone: string | null;
  line1: string;
  line2: string | null;
  city: string;
  district: string | null;
  postalCode: string | null;
  country: string;
  isDefault: boolean;
}

export interface CustomerListItem {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  notes: string | null;
  tags: string[];
  creditBalance: number;
  loyaltyPoints: number;
  orderCount: number;
  totalSpent: number;
  returnCount: number;
  lastOrderAt: string | null;
  segment: CustomerSegment;
  defaultAddress: {
    id: string;
    label: string;
    line1: string;
    line2: string | null;
    city: string;
    district: string | null;
    postalCode: string | null;
    country: string;
  } | null;
  createdAt: string;
}

export interface CustomerDetailRecord {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  notes: string | null;
  tags: string[];
  creditBalance: number;
  loyaltyPoints: number;
  isActive: boolean;
  orderCount: number;
  totalSpent: number;
  returnCount: number;
  lastOrderAt: string | null;
  segment: CustomerSegment;
  createdAt: string;
  addresses: CustomerAddressRecord[];
  orders: Array<{
    id: string;
    orderNumber: string;
    invoiceNumber: string;
    channel: string;
    status: string;
    paymentStatus: string;
    fulfillmentStatus: string;
    currency: string;
    grandTotal: number;
    refundedTotal: number;
    itemCount: number;
    createdAt: string;
  }>;
  returns: Array<{
    id: string;
    returnNumber: string;
    orderId: string;
    orderNumber: string;
    invoiceNumber: string;
    reason: string;
    refundTotal: number;
    createdAt: string;
  }>;
}

export const operationsApi = {
  // Customers CRM
  listCustomers: (params?: { search?: string; segment?: string; page?: number; pageSize?: number }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set("search", params.search);
    if (params?.segment && params.segment !== "ALL") qs.set("segment", params.segment);
    if (params?.page) qs.set("page", String(params.page));
    if (params?.pageSize) qs.set("pageSize", String(params.pageSize));
    const q = qs.toString();
    return apiRequest<{
      page: number;
      pageSize: number;
      total: number;
      totalPages: number;
      segmentCounts: Record<"ALL" | CustomerSegment, number>;
      items: CustomerListItem[];
    }>(`/customers${q ? `?${q}` : ""}`);
  },
  checkDuplicateCustomer: (params: { phone?: string; email?: string; excludeId?: string }) => {
    const qs = new URLSearchParams();
    if (params.phone) qs.set("phone", params.phone);
    if (params.email) qs.set("email", params.email);
    if (params.excludeId) qs.set("excludeId", params.excludeId);
    return apiRequest<{
      hasDuplicates: boolean;
      matches: Array<{ id: string; fullName: string; phone: string | null; email: string | null }>;
    }>(`/customers/check-duplicate?${qs.toString()}`);
  },
  getCustomer: (id: string) => apiRequest<CustomerDetailRecord>(`/customers/${id}`),
  createCustomer: (body: {
    fullName: string;
    phone?: string;
    email?: string;
    notes?: string;
    tags?: string[];
    allowDuplicate?: boolean;
    address?: {
      label?: string;
      recipientName?: string;
      phone?: string;
      line1: string;
      line2?: string;
      city: string;
      district?: string;
      postalCode?: string;
      country?: string;
    };
  }) => apiRequest<{ id: string; fullName: string }>("/customers", { method: "POST", body }),
  updateCustomer: (
    id: string,
    body: {
      fullName?: string;
      phone?: string;
      email?: string;
      notes?: string;
      tags?: string[];
      allowDuplicate?: boolean;
    },
  ) => apiRequest<{ id: string }>(`/customers/${id}`, { method: "PATCH", body }),
  addCustomerAddress: (
    customerId: string,
    body: {
      label?: string;
      recipientName?: string;
      phone?: string;
      line1: string;
      line2?: string;
      city: string;
      district?: string;
      postalCode?: string;
      country?: string;
      isDefault?: boolean;
    },
  ) => apiRequest<CustomerAddressRecord>(`/customers/${customerId}/addresses`, { method: "POST", body }),
  updateCustomerAddress: (
    customerId: string,
    addressId: string,
    body: Partial<{
      label: string;
      recipientName: string;
      phone: string;
      line1: string;
      line2: string;
      city: string;
      district: string;
      postalCode: string;
      isDefault: boolean;
    }>,
  ) =>
    apiRequest<CustomerAddressRecord>(`/customers/${customerId}/addresses/${addressId}`, {
      method: "PATCH",
      body,
    }),
  deleteCustomerAddress: (customerId: string, addressId: string) =>
    apiRequest<{ id: string; deleted: boolean }>(`/customers/${customerId}/addresses/${addressId}`, {
      method: "DELETE",
    }),

  // Online Orders & Stock Reservation
  createOnlineOrder: (body: {
    idempotencyKey: string;
    channel: "WHATSAPP" | "INSTAGRAM" | "FACEBOOK" | "WEBSITE" | "PHONE" | "POS";
    locationId?: string;
    customerId?: string;
    customerName?: string;
    customerPhone?: string;
    shippingAddressId?: string;
    shippingAddress?: {
      label?: string;
      recipientName?: string;
      phone?: string;
      line1: string;
      line2?: string;
      city: string;
      district?: string;
      postalCode?: string;
    };
    lines: Array<{ variantId: string; quantity: number; lineDiscount?: number }>;
    orderDiscount?: number;
    deliveryCharge?: number;
    paymentMethod: "CASH_ON_DELIVERY" | "BANK_TRANSFER" | "CASH" | "CARD_TERMINAL";
    initialPaymentAmount?: number;
    paymentReference?: string;
    expectedDeliveryDate?: string;
    notes?: string;
    confirmImmediately?: boolean;
  }) =>
    apiRequest<{
      orderId: string;
      orderNumber: string;
      invoiceNumber: string;
      status: string;
      paymentStatus: string;
      fulfillmentStatus: string;
      grandTotal: number;
      codAmount: number;
      stockReserved: boolean;
    }>("/orders/online", { method: "POST", body }),
  confirmOrder: (orderId: string) =>
    apiRequest<{ orderId: string; orderNumber: string; status: string; fulfillmentStatus: string }>(
      `/orders/${orderId}/confirm`,
      { method: "POST" },
    ),
  cancelOrder: (orderId: string, reason: string) =>
    apiRequest<{ orderId: string; status: string; releasedReservedUnits: number }>(`/orders/${orderId}/cancel`, {
      method: "POST",
      body: { reason },
    }),
  recordOrderPayment: (
    orderId: string,
    body: {
      method: "CASH" | "CARD_TERMINAL" | "BANK_TRANSFER" | "CASH_ON_DELIVERY";
      amount: number;
      externalReference?: string;
    },
  ) =>
    apiRequest<{ paymentId: string; amountPaid: number; balanceDue: number; paymentStatus: string }>(
      `/orders/${orderId}/payments`,
      { method: "POST", body },
    ),

  // Delivery, Packing, Couriers & Tracking
  listCouriers: () => apiRequest<CourierRecord[]>("/delivery/couriers"),
  createCourier: (body: {
    code: string;
    name: string;
    contactName?: string;
    phone?: string;
    trackingUrlTemplate?: string;
    defaultRate?: number;
  }) => apiRequest<CourierRecord>("/delivery/couriers", { method: "POST", body }),
  updateCourier: (id: string, body: Partial<{ name: string; phone: string; defaultRate: number; isActive: boolean }>) =>
    apiRequest<CourierRecord>(`/delivery/couriers/${id}`, { method: "PATCH", body }),
  listPackingQueue: () => apiRequest<PackingQueueOrder[]>("/delivery/packing-queue"),
  listShipments: (params?: { status?: string; courierId?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set("status", params.status);
    if (params?.courierId) qs.set("courierId", params.courierId);
    if (params?.search) qs.set("search", params.search);
    const q = qs.toString();
    return apiRequest<ShipmentRecord[]>(`/delivery/shipments${q ? `?${q}` : ""}`);
  },
  createShipment: (
    orderId: string,
    body?: {
      items?: Array<{ orderItemId: string; quantity: number }>;
      courierId?: string;
      codAmount?: number;
      packingNotes?: string;
    },
  ) =>
    apiRequest<{ id: string; parcelNumber: string; status: string }>(`/delivery/orders/${orderId}/shipments`, {
      method: "POST",
      body: body ?? {},
    }),
  verifyScan: (shipmentId: string, body: { code?: string; shipmentItemId?: string; quantity?: number }) =>
    apiRequest<{
      matchedItemId: string;
      sku: string;
      verifiedQuantity: number;
      requiredQuantity: number;
      allVerified: boolean;
    }>(`/delivery/shipments/${shipmentId}/verify-scan`, { method: "POST", body }),
  confirmPacked: (shipmentId: string, body?: { weightGrams?: number; packingNotes?: string; verifyAllItems?: boolean }) =>
    apiRequest<{ id: string; status: string }>(`/delivery/shipments/${shipmentId}/pack`, {
      method: "POST",
      body: body ?? {},
    }),
  dispatchShipment: (
    shipmentId: string,
    body: {
      courierId?: string;
      trackingNumber: string;
      estimatedDeliveryStart?: string;
      estimatedDeliveryEnd?: string;
      locationLabel?: string;
      description?: string;
    },
  ) =>
    apiRequest<{ id: string; status: string; trackingToken?: string; publicTrackingPath?: string }>(
      `/delivery/shipments/${shipmentId}/dispatch`,
      { method: "POST", body },
    ),
  appendShipmentEvent: (
    shipmentId: string,
    body: {
      status: string;
      title: string;
      description?: string;
      locationLabel?: string;
    },
  ) =>
    apiRequest<{ eventId: string; status: string }>(`/delivery/shipments/${shipmentId}/events`, {
      method: "POST",
      body,
    }),
  getShippingLabel: (shipmentId: string) => apiRequest<ShippingLabelRecord>(`/delivery/shipments/${shipmentId}/label`),
  issueTrackingToken: (orderId: string, rotate = false) =>
    apiRequest<{ tokenId: string; orderNumber: string; trackingToken: string; publicTrackingPath: string }>(
      `/delivery/orders/${orderId}/tracking-token`,
      { method: "POST", body: { rotate } },
    ),
  revokeTrackingTokens: (orderId: string) =>
    apiRequest<{ orderId: string; revokedCount: number }>(`/delivery/orders/${orderId}/tracking-token`, {
      method: "DELETE",
    }),
  lookupPublicTracking: (token: string) =>
    apiRequest<PublicTrackingRecord>(`/track/${encodeURIComponent(token)}`, { auth: false }),

  // Customer Credit & Loyalty Ledgers
  listCustomerCredit: (customerId: string) =>
    apiRequest<{
      creditBalance: number;
      entries: Array<{
        id: string;
        entryType: string;
        amountDelta: number;
        balanceAfter: number;
        reason: string;
        referenceId: string | null;
        actorName: string | null;
        createdAt: string;
      }>;
    }>(`/customers/${customerId}/credit`),
  recordCustomerCredit: (
    customerId: string,
    body: { entryType: "CREDIT_ISSUED" | "CREDIT_USED" | "ADJUSTMENT"; amount: number; reason: string; referenceId?: string },
  ) => apiRequest<{ entryId: string; creditBalance: number }>(`/customers/${customerId}/credit`, { method: "POST", body }),
  listCustomerLoyalty: (customerId: string) =>
    apiRequest<{
      loyaltyPoints: number;
      entries: Array<{
        id: string;
        entryType: string;
        pointsDelta: number;
        balanceAfter: number;
        reason: string;
        referenceId: string | null;
        actorName: string | null;
        createdAt: string;
      }>;
    }>(`/customers/${customerId}/loyalty`),
  recordCustomerLoyalty: (
    customerId: string,
    body: { entryType: "EARNED" | "REDEEMED" | "ADJUSTMENT"; points: number; reason: string; referenceId?: string },
  ) => apiRequest<{ entryId: string; loyaltyPoints: number }>(`/customers/${customerId}/loyalty`, { method: "POST", body }),

  // COD Settlements, CSV Reconciliation & Courier Analytics
  listPendingCod: () =>
    apiRequest<{
      deliveredAwaitingSettlementTotal: number;
      inTransitCodTotal: number;
      missingSettlementCount: number;
      items: Array<{
        shipmentId: string;
        parcelNumber: string;
        trackingNumber: string | null;
        orderNumber: string;
        customerName: string | null;
        currency: string;
        courier: { id: string; code: string; name: string } | null;
        shipmentStatus: string;
        codAmount: number;
        codSettlementStatus: string;
        deliveredAt: string | null;
        isDeliveredAwaitingSettlement: boolean;
        isMissingSettlementAlert: boolean;
      }>;
    }>("/delivery/cod/pending"),
  listCodSettlements: () =>
    apiRequest<
      Array<{
        id: string;
        settlementNumber: string;
        courier: { id: string; code: string; name: string } | null;
        expectedTotal: number;
        settledTotal: number;
        discrepancyTotal: number;
        reference: string | null;
        parcelCount: number;
        recordedBy: string | null;
        settledAt: string;
      }>
    >("/delivery/cod/settlements"),
  recordCodSettlement: (body: {
    idempotencyKey: string;
    courierId?: string;
    reference?: string;
    notes?: string;
    items: Array<{ shipmentId: string; settledAmount: number }>;
  }) =>
    apiRequest<{ settlementId: string; settlementNumber: string; settledTotal: number; discrepancyTotal: number }>(
      "/delivery/cod/settlements",
      { method: "POST", body },
    ),
  reconcileCodCsv: (csvText: string) =>
    apiRequest<{
      parsedRowCount: number;
      matched: Array<{
        shipmentId: string;
        parcelNumber: string;
        trackingNumber: string;
        orderNumber: string;
        expectedAmount: number;
        settledAmount: number;
        discrepancy: number;
      }>;
      discrepancies: Array<{
        shipmentId: string;
        parcelNumber: string;
        trackingNumber: string;
        orderNumber: string;
        expectedAmount: number;
        settledAmount: number;
        discrepancy: number;
      }>;
      missingFromCsv: Array<{
        shipmentId: string;
        parcelNumber: string;
        trackingNumber: string | null;
        orderNumber: string;
        courierName: string | null;
        expectedAmount: number;
        deliveredAt: string | null;
      }>;
      unknownTrackingNumbers: Array<{ trackingNumber: string; settledAmount: number }>;
    }>("/delivery/cod/reconcile-csv", { method: "POST", body: { csvText } }),
  getDeliveryAnalytics: () =>
    apiRequest<{
      delayedCount: number;
      delayedShipments: Array<{
        shipmentId: string;
        parcelNumber: string;
        trackingNumber: string | null;
        orderNumber: string;
        customerName: string | null;
        courierName: string;
        status: string;
        estimatedDeliveryEnd: string | null;
        hoursOverdue: number;
      }>;
      courierPerformance: Array<{
        courierId: string;
        code: string;
        name: string;
        totalParcels: number;
        deliveredCount: number;
        failedOrReturnedCount: number;
        onTimeRatePct: number | null;
        failureRatePct: number;
        avgTransitHours: number | null;
        pendingCodAmount: number;
      }>;
    }>("/delivery/analytics"),

  // Purchases, GRNs & Supplier Ledger
  listPurchaseOrders: () =>
    apiRequest<
      Array<{
        id: string;
        poNumber: string;
        status: string;
        currency: string;
        supplier: { id: string; code: string; name: string };
        location: { id: string; code: string; name: string };
        subtotal: number;
        grandTotal: number;
        expectedDate: string | null;
        notes: string | null;
        createdAt: string;
        items: Array<{
          id: string;
          variantId: string;
          productName: string;
          variantName: string;
          sku: string;
          orderedQuantity: number;
          receivedQuantity: number;
          remainingQuantity: number;
          unitCost: number;
          lineTotal: number;
        }>;
        grns: Array<{ id: string; grnNumber: string; receivedAt: string; notes: string | null }>;
      }>
    >("/purchases/orders"),
  createPurchaseOrder: (body: {
    supplierId: string;
    locationId?: string;
    expectedDate?: string;
    notes?: string;
    approveImmediately?: boolean;
    items: Array<{ variantId: string; orderedQuantity: number; unitCost: number }>;
  }) => apiRequest<{ id: string; poNumber: string; status: string }>("/purchases/orders", { method: "POST", body }),
  approvePurchaseOrder: (id: string) =>
    apiRequest<{ id: string; status: string }>(`/purchases/orders/${id}/approve`, { method: "POST" }),
  receiveGoods: (
    poId: string,
    body: {
      idempotencyKey: string;
      notes?: string;
      items: Array<{ purchaseOrderItemId: string; quantity: number; unitCost?: number }>;
    },
  ) =>
    apiRequest<{ grnId: string; grnNumber: string; purchaseOrderStatus: string }>(`/purchases/orders/${poId}/receive`, {
      method: "POST",
      body,
    }),
  listSupplierInvoices: () =>
    apiRequest<
      Array<{
        id: string;
        invoiceNumber: string;
        supplier: { id: string; code: string; name: string };
        purchaseOrder: { id: string; poNumber: string } | null;
        issueDate: string;
        dueDate: string | null;
        totalAmount: number;
        paidAmount: number;
        outstandingBalance: number;
        status: string;
        isOverdue: boolean;
      }>
    >("/purchases/invoices"),
  createSupplierInvoice: (body: {
    supplierId: string;
    purchaseOrderId?: string;
    invoiceNumber: string;
    dueDate?: string;
    totalAmount: number;
    notes?: string;
  }) => apiRequest<{ id: string; invoiceNumber: string }>("/purchases/invoices", { method: "POST", body }),
  recordSupplierPayment: (body: {
    supplierId: string;
    supplierInvoiceId?: string;
    method: "BANK_TRANSFER" | "CASH" | "CARD_TERMINAL";
    amount: number;
    idempotencyKey: string;
    reference?: string;
    notes?: string;
  }) => apiRequest<{ paymentId: string; amount: number }>("/purchases/payments", { method: "POST", body }),
  listSupplierBalances: () =>
    apiRequest<
      Array<{
        supplierId: string;
        code: string;
        name: string;
        poCount: number;
        totalInvoiced: number;
        totalPaid: number;
        outstandingBalance: number;
        overdueInvoices: number;
      }>
    >("/purchases/suppliers/balances"),

  // Finance & Expenses
  getFinanceSummary: () =>
    apiRequest<{
      currency: string;
      netSales: number;
      estimatedCogs: number;
      operatingExpenses: number;
      estimatedNetOperatingResult: number;
      outstandingSupplierPayables: number;
      pendingCodReceivables: number;
      disclosure: string;
    }>("/finance/summary"),
  listExpenses: (params?: { category?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.category) qs.set("category", params.category);
    if (params?.search) qs.set("search", params.search);
    const q = qs.toString();
    return apiRequest<{
      totalAmount: number;
      categories: Array<{ category: string; total: number }>;
      items: Array<{
        id: string;
        category: string;
        description: string;
        amount: number;
        currency: string;
        expenseDate: string;
        paymentMethod: string;
        vendorName: string | null;
        reference: string | null;
        hasReceipt: boolean;
        receiptUrl: string | null;
        recordedBy: string | null;
      }>;
    }>(`/finance/expenses${q ? `?${q}` : ""}`);
  },
  createExpense: (body: {
    category: string;
    description: string;
    amount: number;
    expenseDate?: string;
    paymentMethod?: "CASH" | "CARD_TERMINAL" | "BANK_TRANSFER";
    vendorName?: string;
    reference?: string;
  }) => apiRequest<{ id: string }>("/finance/expenses", { method: "POST", body }),
  uploadExpenseReceipt: (expenseId: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return apiUploadForm<{ expenseId: string; receiptUrl: string }>(`/finance/expenses/${expenseId}/receipt`, fd);
  },
  deleteExpense: (id: string) => apiRequest<{ id: string }>(`/finance/expenses/${id}`, { method: "DELETE" }),

  // Business Notifications
  listNotifications: () =>
    apiRequest<{
      unreadCount: number;
      items: Array<{
        id: string;
        type: string;
        severity: "INFO" | "WARNING" | "URGENT";
        title: string;
        message: string;
        resourceType: string | null;
        resourceId: string | null;
        isRead: boolean;
        createdAt: string;
      }>;
    }>("/notifications"),
  markNotificationRead: (id: string) => apiRequest<{ id: string }>(`/notifications/${id}/read`, { method: "POST" }),
  markAllNotificationsRead: () => apiRequest<{ markedCount: number }>("/notifications/read-all", { method: "POST" }),
};
