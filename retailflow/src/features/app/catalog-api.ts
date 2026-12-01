import { apiDownloadText, apiRequest } from "@/lib/api-client";

export interface CategoryRecord {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  productCount: number;
}

export interface SupplierRecord {
  id: string;
  code: string;
  name: string;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  paymentTermsDays: number;
  leadTimeDays: number;
  notes: string | null;
  isActive: boolean;
  productCount: number;
}

export interface ProductImageRecord {
  id: string;
  variantId: string | null;
  altText: string | null;
  isPrimary: boolean;
  sortOrder: number;
  width: number;
  height: number;
  url: string;
}

export interface ProductVariantRecord {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  optionValues: Record<string, string>;
  costPrice?: number;
  sellingPrice: number;
  compareAtPrice: number | null;
  promotionalPrice?: number | null;
  wholesalePrice?: number | null;
  reorderPoint: number;
  reorderQuantity: number;
  isActive: boolean;
  totalOnHand: number;
  totalAvailable: number;
  isLowStock: boolean;
}

export interface ProductRecord {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  brand: string | null;
  unit: string;
  status: "ACTIVE" | "DRAFT" | "ARCHIVED";
  trackInventory: boolean;
  category: { id: string; name: string; slug: string } | null;
  supplier: { id: string; code: string; name: string } | null;
  images: ProductImageRecord[];
  primaryImageUrl: string | null;
  variants: ProductVariantRecord[];
  totalOnHand: number;
}

export interface LocationRecord {
  id: string;
  code: string;
  name: string;
  type: "STORE" | "WAREHOUSE" | "ONLINE";
  address: string | null;
  isDefault: boolean;
  isActive: boolean;
}

export interface InventoryBalanceRecord {
  id: string;
  variantId: string;
  locationId: string;
  location: { id: string; code: string; name: string; type: string };
  sku: string;
  barcode: string | null;
  variantName: string;
  productId: string;
  productName: string;
  categoryName: string | null;
  supplier: { id: string; code: string; name: string; leadTimeDays: number } | null;
  unit: string;
  costPrice?: number;
  sellingPrice: number;
  reorderPoint: number;
  reorderQuantity: number;
  onHand: number;
  reserved: number;
  available: number;
  stockValueCost?: number;
  isLowStock: boolean;
  isOutOfStock: boolean;
  updatedAt: string;
}

export interface StockMovementRecord {
  id: string;
  movementType: string;
  quantityDelta: number;
  balanceAfter: number;
  unitCost: number | null;
  referenceType: string | null;
  referenceId: string | null;
  reason: string | null;
  variantId: string;
  sku: string;
  variantName: string;
  productName: string;
  location: { id: string; code: string; name: string };
  supplier: { id: string; code: string; name: string } | null;
  actor: { id: string; fullName: string; email: string } | null;
  createdAt: string;
}

export interface LowStockAlertRecord {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string;
  sku: string;
  categoryName: string | null;
  supplier: { id: string; code: string; name: string; leadTimeDays: number } | null;
  totalOnHand: number;
  reorderPoint: number;
  reorderQuantity: number;
  shortfall: number;
  costPrice?: number;
  sellingPrice: number;
  severity: "OUT_OF_STOCK" | "LOW_STOCK";
}

export interface ReorderRecommendationsResponse {
  count: number;
  totalSuggestedUnits: number;
  totalEstimatedCost?: number;
  items: Array<{
    variantId: string;
    sku: string;
    productName: string;
    variantName: string;
    severity: "OUT_OF_STOCK" | "LOW_STOCK";
    currentOnHand: number;
    reorderPoint: number;
    suggestedOrderQty: number;
    unitCost?: number;
    estimatedCost?: number;
    supplier: { id: string; code: string; name: string; leadTimeDays: number } | null;
    leadTimeDays: number | null;
  }>;
}

export interface WorkspaceInventorySummary {
  totalProducts: number;
  activeVariants: number;
  totalSuppliers: number;
  totalLocations: number;
  totalUnitsOnHand: number;
  lowStockCount: number;
  outOfStockCount: number;
}

export interface CsvImportResult {
  totalRows: number;
  createdProducts: number;
  createdVariants: number;
  updatedVariants: number;
  errors: Array<{ row: number; sku?: string; message: string }>;
}

export const catalogApi = {
  // Categories
  listCategories: () => apiRequest<CategoryRecord[]>("/categories"),
  createCategory: (body: { name: string; description?: string }) =>
    apiRequest<CategoryRecord>("/categories", { method: "POST", body }),
  deleteCategory: (id: string) => apiRequest<{ id: string }>(`/categories/${id}`, { method: "DELETE" }),

  // Suppliers
  listSuppliers: (search?: string) =>
    apiRequest<SupplierRecord[]>(`/suppliers${search ? `?search=${encodeURIComponent(search)}` : ""}`),
  createSupplier: (body: {
    code?: string;
    name: string;
    contactName?: string;
    email?: string;
    phone?: string;
    address?: string;
    paymentTermsDays?: number;
    leadTimeDays?: number;
  }) => apiRequest<SupplierRecord>("/suppliers", { method: "POST", body }),
  updateSupplier: (id: string, body: Partial<SupplierRecord>) =>
    apiRequest<SupplierRecord>(`/suppliers/${id}`, { method: "PATCH", body }),
  deleteSupplier: (id: string) => apiRequest<{ id: string }>(`/suppliers/${id}`, { method: "DELETE" }),

  // Products & Variants
  listProducts: (params?: { search?: string; categoryId?: string }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set("search", params.search);
    if (params?.categoryId) qs.set("categoryId", params.categoryId);
    const q = qs.toString();
    return apiRequest<ProductRecord[]>(`/products${q ? `?${q}` : ""}`);
  },
  lookupCode: (code: string) =>
    apiRequest<{
      id: string;
      sku: string;
      barcode: string | null;
      name: string;
      sellingPrice: number;
      product: { id: string; name: string };
      balances: Array<{ locationName: string; onHand: number }>;
    }>(`/products/lookup?code=${encodeURIComponent(code)}`),
  createProduct: (body: {
    name: string;
    categoryId?: string;
    supplierId?: string;
    description?: string;
    brand?: string;
    unit?: string;
    status?: "ACTIVE" | "DRAFT" | "ARCHIVED";
    trackInventory?: boolean;
    variants: Array<{
      sku: string;
      barcode?: string;
      name: string;
      optionValues?: Record<string, string>;
      costPrice: number;
      sellingPrice: number;
      compareAtPrice?: number;
      promotionalPrice?: number;
      wholesalePrice?: number;
      reorderPoint?: number;
      reorderQuantity?: number;
      initialStock?: number;
    }>;
  }) => apiRequest<ProductRecord>("/products", { method: "POST", body }),
  updateProduct: (
    productId: string,
    body: {
      name?: string;
      categoryId?: string | null;
      supplierId?: string | null;
      description?: string;
      brand?: string;
      unit?: string;
      status?: "ACTIVE" | "DRAFT" | "ARCHIVED";
    },
  ) => apiRequest<ProductRecord>(`/products/${productId}`, { method: "PATCH", body }),
  addVariant: (
    productId: string,
    body: {
      sku: string;
      barcode?: string;
      name: string;
      optionValues?: Record<string, string>;
      costPrice: number;
      sellingPrice: number;
      promotionalPrice?: number;
      wholesalePrice?: number;
      reorderPoint?: number;
      reorderQuantity?: number;
      initialStock?: number;
    },
  ) => apiRequest<ProductVariantRecord>(`/products/${productId}/variants`, { method: "POST", body }),
  updateVariant: (
    productId: string,
    variantId: string,
    body: {
      sku?: string;
      barcode?: string;
      name?: string;
      costPrice?: number;
      sellingPrice?: number;
      promotionalPrice?: number | null;
      wholesalePrice?: number | null;
      reorderPoint?: number;
      reorderQuantity?: number;
    },
  ) => apiRequest<ProductVariantRecord>(`/products/${productId}/variants/${variantId}`, { method: "PATCH", body }),
  exportProductsCsv: () => apiDownloadText("/products/export/csv"),
  importProductsCsv: (csv: string) =>
    apiRequest<CsvImportResult>("/products/import/csv", { method: "POST", body: { csv } }),

  // Inventory
  getSummary: () => apiRequest<WorkspaceInventorySummary>("/inventory/summary"),
  listLocations: () => apiRequest<LocationRecord[]>("/inventory/locations"),
  createLocation: (body: { code: string; name: string; type: "STORE" | "WAREHOUSE" | "ONLINE"; address?: string }) =>
    apiRequest<LocationRecord>("/inventory/locations", { method: "POST", body }),
  listBalances: (params?: { locationId?: string; search?: string; lowStockOnly?: boolean }) => {
    const qs = new URLSearchParams();
    if (params?.locationId) qs.set("locationId", params.locationId);
    if (params?.search) qs.set("search", params.search);
    if (params?.lowStockOnly) qs.set("lowStockOnly", "true");
    const q = qs.toString();
    return apiRequest<InventoryBalanceRecord[]>(`/inventory/balances${q ? `?${q}` : ""}`);
  },
  listMovements: (params?: { locationId?: string; variantId?: string }) => {
    const qs = new URLSearchParams();
    if (params?.locationId) qs.set("locationId", params.locationId);
    if (params?.variantId) qs.set("variantId", params.variantId);
    const q = qs.toString();
    return apiRequest<StockMovementRecord[]>(`/inventory/movements${q ? `?${q}` : ""}`);
  },
  recordAdjustment: (body: {
    variantId: string;
    locationId: string;
    movementType: "ADJUSTMENT_IN" | "ADJUSTMENT_OUT" | "DAMAGE" | "RETURN_IN";
    quantity: number;
    reason: string;
    idempotencyKey?: string;
  }) => apiRequest<{ movementId: string; balanceAfter: number }>("/inventory/adjustments", { method: "POST", body }),
  recordReceipt: (body: {
    locationId: string;
    supplierId?: string;
    referenceNumber?: string;
    notes?: string;
    updateVariantCost?: boolean;
    lines: Array<{ variantId: string; quantity: number; unitCost?: number }>;
  }) => apiRequest<{ referenceNumber: string }>("/inventory/receipts", { method: "POST", body }),
  listAlerts: () => apiRequest<LowStockAlertRecord[]>("/inventory/alerts"),
  getReorderRecommendations: () => apiRequest<ReorderRecommendationsResponse>("/inventory/reorder-recommendations"),
  exportInventoryCsv: (locationId?: string) =>
    apiDownloadText(`/inventory/export/csv${locationId ? `?locationId=${encodeURIComponent(locationId)}` : ""}`),
};

export function triggerCsvDownload(csvText: string, filename: string) {
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
