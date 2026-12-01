import { apiDownloadText, apiRequest } from "@/lib/api-client";

export type AnalyticsGranularity = "daily" | "weekly" | "monthly" | "yearly";

export type FinancialReportType =
  | "sales"
  | "gross-profit"
  | "expenses"
  | "operating-profit"
  | "cash-collection"
  | "inventory-valuation"
  | "customer-balances"
  | "supplier-balances"
  | "cod-settlements";

export interface ExecutiveOverviewData {
  currency: string;
  timezone: string;
  granularity: AnalyticsGranularity;
  period: {
    from: string;
    to: string;
    days: number;
    previousFrom: string;
    previousTo: string;
  };
  disclosure: string;
  kpis: {
    orderCount: number;
    previousOrderCount: number;
    orderGrowthPct: number | null;
    grossSales: number;
    returnsAndRefunds: number;
    netSales: number;
    previousNetSales: number;
    salesGrowthPct: number | null;
    averageOrderValue: number;
    previousAverageOrderValue: number;
    aovGrowthPct: number | null;
    totalDiscounts: number;
    collectedPayments: number;
    cashCollected: number;
    returnRatePct: number;
    outstandingCustomerBalances: number;
    pendingCodSettlements: number;
    inventoryUnitsOnHand: number;
    inventoryRetailValue: number;
    estimatedCogs?: number;
    estimatedGrossProfit?: number;
    grossMarginPct?: number;
    inventoryCostValue?: number;
    operatingExpenses?: number;
    previousOperatingExpenses?: number;
    outstandingSupplierPayments?: number;
    estimatedOperatingProfit?: number;
    operatingMarginPct?: number;
  };
  salesTrend: Array<{
    bucket: string;
    netSales: number;
    orders: number;
    estimatedGrossProfit?: number;
  }>;
  paymentDistribution: Array<{
    method: string;
    count: number;
    amount: number;
  }>;
  salesByChannel: Array<{
    channel: string;
    orders: number;
    netSales: number;
    sharePct: number;
  }>;
  salesByLocation: Array<{
    location: string;
    orders: number;
    netSales: number;
  }>;
  salesByCategory: Array<{
    category: string;
    unitsSold: number;
    netSales: number;
    estimatedGrossProfit?: number;
  }>;
}

export interface FashionProductSummary {
  productId: string;
  productName: string;
  categoryName: string;
  primaryImageUrl: string | null;
  unitsSold: number;
  returnedQty: number;
  returnRatePct: number;
  netRevenue: number;
  estimatedProfit?: number;
  marginPct?: number;
  onHand: number;
  salesVelocityPerDay: number;
  daysOfInventoryRemaining: number | null;
}

export interface FashionIntelligenceData {
  currency: string;
  windowDays: number;
  bestSelling: FashionProductSummary[];
  leastSelling: FashionProductSummary[];
  mostProfitable: FashionProductSummary[];
  highestReturnProducts: FashionProductSummary[];
  sizeDemand: Array<{ size: string; unitsSold: number; netRevenue: number; stockOnHand: number }>;
  colourDemand: Array<{ colour: string; unitsSold: number; netRevenue: number; stockOnHand: number }>;
  categoryPerformance: Array<{
    categoryId: string | null;
    categoryName: string;
    unitsSold: number;
    returnedQty: number;
    netRevenue: number;
    estimatedProfit?: number;
    stockOnHand: number;
  }>;
  variantPerformance: Array<{
    variantId: string;
    productId: string;
    productName: string;
    variantName: string;
    sku: string;
    categoryName: string;
    primaryImageUrl: string | null;
    size: string | null;
    colour: string | null;
    unitsSold: number;
    returnedQty: number;
    returnRatePct: number;
    netRevenue: number;
    estimatedProfit?: number;
    onHand: number;
    available: number;
    salesVelocityPerDay: number;
    daysOfInventoryRemaining: number | null;
    stockAgeDays: number;
    inventoryTurnover: number;
  }>;
}

export interface DeadStockData {
  currency: string;
  rules: { daysThreshold: number; minQty: number };
  insufficientHistory: boolean;
  businessHistoryDays: number;
  newlyIntroducedCount: number;
  affectedVariantsCount: number;
  totalUnitsAffected: number;
  totalCapitalTiedUp?: number;
  totalRetailValueAtRisk: number;
  items: Array<{
    variantId: string;
    productId: string;
    productName: string;
    variantName: string;
    sku: string;
    categoryName: string;
    primaryImageUrl: string | null;
    onHand: number;
    available: number;
    lastSaleAt: string | null;
    stockReceivedAt: string;
    inventoryAgeDays: number;
    daysSinceLastSale: number | null;
    totalUnitsSold: number;
    capitalTiedUp?: number;
    retailValueAtRisk: number;
    reason: string;
    suggestedAction: string;
  }>;
}

export interface CustomerDeliveryData {
  currency: string;
  customerMetrics: {
    totalCustomers: number;
    activeBuyers: number;
    returningCustomerRatePct: number;
    averageLifetimeValue: number;
    averagePurchaseFrequency: number;
    averageCustomerOrderValue: number;
    segmentBreakdown: { VIP: number; RETURNING: number; NEW: number; AT_RISK: number };
  };
  retentionTrend: Array<{ month: string; orders: number; activeCustomers: number }>;
  channelSplit: {
    physicalStore: { orders: number; netSales: number; sharePct: number };
    onlineChannels: { orders: number; netSales: number; sharePct: number };
  };
  deliverySummary: {
    totalShipments: number;
    avgCodSettlementHours: number | null;
  };
  courierComparison: Array<{
    courierId: string;
    code: string;
    name: string;
    defaultRate: number;
    totalParcels: number;
    deliveredCount: number;
    delayRatePct: number;
    failedDeliveryRatePct: number;
    avgCodSettlementHours: number | null;
    pendingCodAmount: number;
  }>;
}

export interface FinancialReportData {
  reportType: FinancialReportType;
  title: string;
  businessName: string;
  currency: string;
  from: string;
  to: string;
  disclosure: string;
  summary: Record<string, number>;
  columns: string[];
  rows: Array<Record<string, string | number | null>>;
}

export interface ProfitLeakFinding {
  id: string;
  bucket: "CONFIRMED_LOSS" | "POTENTIAL_RISK" | "RECOVERABLE_OUTSTANDING" | "CAPITAL_TIED_UP";
  category: string;
  severity: "HIGH" | "MEDIUM" | "LOW";
  title: string;
  amount: number;
  detail: string;
  references: string[];
  recommendation: string;
}

export interface ProfitLeakBucket {
  label: string;
  total: number;
  count: number;
  findings: ProfitLeakFinding[];
}

export interface ProfitLeaksData {
  currency: string;
  period: { from: string; to: string };
  note: string;
  buckets: {
    confirmedLosses: ProfitLeakBucket;
    potentialRisks: ProfitLeakBucket;
    recoverableOutstanding: ProfitLeakBucket;
    capitalTiedUp: ProfitLeakBucket;
  };
}

export interface HealthScoreData {
  currency: string;
  period: { from: string; to: string };
  overallScore: number | null;
  status: "INSUFFICIENT_DATA" | "STRONG" | "HEALTHY" | "NEEDS_ATTENTION" | "CRITICAL";
  disclosure: string;
  factors: Array<{
    key: string;
    label: string;
    score: number | null;
    weight: number;
    summary: string;
    recommendation: string | null;
  }>;
}

export interface WhatIfPayload {
  dateFrom?: string;
  dateTo?: string;
  sellingPriceChangePct: number;
  purchaseCostChangePct: number;
  discountPct: number;
  salesQuantityChangePct: number;
  deliveryChargeChangePct: number;
  deliveryCostChangePct: number;
  operatingExpensesChangePct: number;
}

export interface WhatIfData {
  currency: string;
  hasBaselineData: boolean;
  period: { from: string; to: string; days: number };
  baseline: {
    unitsSold: number;
    avgUnitSellingPrice: number;
    avgUnitCost: number;
    avgDiscountPct: number;
    deliveryRevenue: number;
    deliveryCost: number;
    operatingExpenses: number;
  };
  assumptions: string[];
  current: {
    unitsSold: number;
    revenue: number;
    grossProfit: number;
    grossMarginPct: number;
    operatingProfit: number;
    breakEvenUnits: number | null;
  };
  simulated: {
    unitsSold: number;
    revenue: number;
    grossProfit: number;
    grossMarginPct: number;
    operatingProfit: number;
    breakEvenUnits: number | null;
  };
  deltas: {
    revenue: number;
    grossProfit: number;
    grossMarginPctPts: number;
    operatingProfit: number;
  };
}

export interface ReorderItem {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string;
  sku: string;
  primaryImageUrl: string | null;
  supplier: { id: string; code: string; name: string; leadTimeDays: number } | null;
  leadTimeDays: number;
  onHand: number;
  reserved: number;
  available: number;
  incomingQty: number;
  unitsSoldInWindow: number;
  unitCost?: number;
  estimatedOrderCost?: number;
  sufficientData: boolean;
  avgDailyDemand: number;
  daysOfInventoryRemaining: number | null;
  safetyStockUnits: number;
  reorderTriggerLevel: number;
  targetStockLevel: number;
  recommendedOrderQty: number;
  urgency: "OUT_OF_STOCK" | "CRITICAL" | "REORDER_SOON" | "HEALTHY" | "INSUFFICIENT_DATA";
  explanation: string;
}

export interface AssistantChatResponse {
  reply: string;
  metrics: Array<{ label: string; value: string }>;
  links: Array<{ label: string; href: string }>;
  suggestions: string[];
  answeredAt?: string;
  disclosure: string;
}

export interface ReorderAssistantData {
  currency: string;
  methodology: string;
  parameters: { lookbackDays: number; safetyStockDays: number; targetCoverDays: number };
  actionableCount: number;
  totalRecommendedUnits: number;
  totalEstimatedBudget?: number;
  disclosure: string;
  items: ReorderItem[];
}

export interface AssistantChatResponse {
  reply: string;
  metrics: Array<{ label: string; value: string }>;
  links: Array<{ label: string; href: string }>;
  suggestions: string[];
  answeredAt?: string;
  disclosure: string;
}

function buildQs(params: Record<string, string | number | undefined>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export const analyticsApi = {
  getOverview(params: { dateFrom?: string; dateTo?: string; granularity?: AnalyticsGranularity }) {
    return apiRequest<ExecutiveOverviewData>(`/analytics/overview${buildQs(params)}`);
  },

  getFashion(params: { dateFrom?: string; dateTo?: string; categoryId?: string; productId?: string }) {
    return apiRequest<FashionIntelligenceData>(`/analytics/fashion${buildQs(params)}`);
  },

  getDeadStock(params: { daysThreshold?: number; minQty?: number }) {
    return apiRequest<DeadStockData>(`/analytics/dead-stock${buildQs(params)}`);
  },

  getCustomerDelivery(params: { dateFrom?: string; dateTo?: string }) {
    return apiRequest<CustomerDeliveryData>(`/analytics/customer-delivery${buildQs(params)}`);
  },

  getReport(reportType: FinancialReportType, params: { dateFrom?: string; dateTo?: string }) {
    return apiRequest<FinancialReportData>(`/analytics/reports/${reportType}${buildQs(params)}`);
  },

  exportReportCsv(reportType: FinancialReportType, params: { dateFrom?: string; dateTo?: string }) {
    return apiDownloadText(`/analytics/reports/${reportType}/export.csv${buildQs(params)}`);
  },

  getProfitLeaks(params: { dateFrom?: string; dateTo?: string }) {
    return apiRequest<ProfitLeaksData>(`/intelligence/profit-leaks${buildQs(params)}`);
  },

  getHealthScore(params: {
    dateFrom?: string;
    dateTo?: string;
    wSales?: number;
    wMargins?: number;
    wInventory?: number;
    wDelivery?: number;
    wCash?: number;
    wRetention?: number;
    wExpenses?: number;
  }) {
    return apiRequest<HealthScoreData>(`/intelligence/health-score${buildQs(params)}`);
  },

  simulateWhatIf(payload: WhatIfPayload) {
    return apiRequest<WhatIfData>("/intelligence/what-if", {
      method: "POST",
      body: payload,
    });
  },

  getReorderRecommendations(params: { lookbackDays?: number; safetyStockDays?: number; targetCoverDays?: number }) {
    return apiRequest<ReorderAssistantData>(`/intelligence/reorder-assistant${buildQs(params)}`);
  },

  createDraftPoFromReorder(payload: {
    supplierId: string;
    locationId: string;
    notes?: string;
    items: Array<{ variantId: string; orderedQuantity: number; unitCost: number }>;
  }) {
    return apiRequest<{ id: string; poNumber: string; status: string }>("/intelligence/reorder-assistant/create-draft-po", {
      method: "POST",
      body: payload,
    });
  },

  askAssistant(message: string, language?: "en" | "si") {
    return apiRequest<AssistantChatResponse>("/intelligence/chat", {
      method: "POST",
      body: { message, language },
    });
  },
};
