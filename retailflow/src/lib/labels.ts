/**
 * Centralized human-readable UI label formatters & business-friendly error messages.
 * Mandatory commercial rule: raw enum tokens (e.g. LOW_STOCK, CASH_ON_DELIVERY) and
 * technical field names must NEVER appear with underscores in visible user interfaces.
 */

const EXPLICIT_LABELS: Record<string, string> = {
  // Stock & inventory statuses
  LOW_STOCK: "Low stock",
  OUT_OF_STOCK: "Out of stock",
  IN_STOCK: "In stock",
  HEALTHY: "Healthy",
  ACTIVE: "Active",
  DRAFT: "Draft",
  ARCHIVED: "Archived",

  // Stock movement types
  OPENING_BALANCE: "Opening stock",
  STOCK_RECEIPT: "Stock received",
  ADJUSTMENT_IN: "Stock added",
  ADJUSTMENT_OUT: "Stock removed",
  DAMAGE: "Damaged stock",
  RETURN_IN: "Customer return",
  TRANSFER_IN: "Transfer in",
  TRANSFER_OUT: "Transfer out",
  SALE_DEDUCTION: "Sale",

  // Location types
  STORE: "Store",
  WAREHOUSE: "Warehouse",
  ONLINE: "Online store",

  // Payment methods & statuses
  CASH: "Cash",
  cash: "Cash",
  CARD_TERMINAL: "Card payment",
  card: "Card payment",
  BANK_TRANSFER: "Bank transfer",
  bank: "Bank transfer",
  CASH_ON_DELIVERY: "Cash on delivery",
  cod: "Cash on delivery",
  MIXED: "Split payment",
  PAID: "Paid",
  UNPAID: "Unpaid",
  PARTIALLY_PAID: "Partially paid",
  PAYMENT_PENDING: "Payment pending",
  REFUNDED: "Refunded",
  PARTIALLY_REFUNDED: "Partially refunded",

  // Order & delivery statuses
  COMPLETED: "Completed",
  completed: "Completed",
  PENDING: "Pending",
  pending: "Pending",
  CONFIRMED: "Confirmed",
  UNFULFILLED: "Order placed",
  PACKING: "Packing",
  PACKED: "Packed",
  PARTIALLY_SHIPPED: "Partially shipped",
  SHIPPED: "Shipped",
  IN_PROGRESS: "In progress",
  IN_TRANSIT: "In transit",
  in_transit: "In transit",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  delivered: "Delivered",
  FAILED_DELIVERY: "Delivery unsuccessful",
  PARTIALLY_RETURNED: "Partially returned",
  RETURNED: "Returned",
  returned: "Returned",
  CANCELLED: "Cancelled",
  cancelled: "Cancelled",
  VOIDED: "Cancelled",
  new: "New",
  confirmed: "Confirmed",
  packed: "Packed",
  shipped: "Shipped",

  // Return item conditions
  RESELLABLE: "Resellable",
  DAMAGED: "Damaged",

  // Channels
  POS: "In-store POS",
  store: "In-store",
  whatsapp: "WhatsApp",
  WHATSAPP: "WhatsApp",
  instagram: "Instagram",
  INSTAGRAM: "Instagram",
  FACEBOOK: "Facebook",
  facebook: "Facebook",
  WEBSITE: "Website",
  website: "Website",
  PHONE: "Telephone",
  phone: "Telephone",
  online: "Online store",
  STORE_CREDIT: "Store credit",

  // Customer segments
  VIP: "VIP",
  RETURNING: "Returning",
  NEW: "New",
  AT_RISK: "At risk",

  // Purchases, COD & operations statuses
  APPROVED: "Approved",
  PARTIALLY_RECEIVED: "Partially received",
  RECEIVED: "Received",
  SETTLED: "Settled",
  DISCREPANCY: "Discrepancy",
  NOT_APPLICABLE: "Not applicable",
  CREDIT_ISSUED: "Credit issued",
  CREDIT_USED: "Credit used",
  EARNED: "Points earned",
  REDEEMED: "Points redeemed",
  ADJUSTMENT: "Adjustment",

  // Shifts & cash movements
  OPEN: "Open",
  CLOSED: "Closed",
  CASH_IN: "Cash added",
  CASH_OUT: "Cash removed",
  CASH_SALE: "Cash sale",
  CASH_REFUND: "Cash refund",

  // Roles
  owner: "Owner",
  manager: "Manager",
  staff: "Staff",
  cashier: "Cashier",

  // Audit outcomes & common actions
  SUCCESS: "Completed",
  FAILURE: "Failed",
  DENIED: "Restricted",

  // Analytics & Intelligence statuses
  STRONG: "Strong",
  NEEDS_ATTENTION: "Needs attention",
  CRITICAL: "Critical",
  INSUFFICIENT_DATA: "Insufficient data",
  REORDER_SOON: "Reorder soon",
  CONFIRMED_LOSS: "Confirmed loss",
  POTENTIAL_RISK: "Potential risk",
  RECOVERABLE_OUTSTANDING: "Recoverable balance",
  CAPITAL_TIED_UP: "Capital tied up",
  HIGH: "High",
  MEDIUM: "Medium",
  LOW: "Low",
};

/** Converts any enum value or technical identifier into clean sentence-case display text with zero underscores. */
export function formatDisplayLabel(value: string | null | undefined, fallback = "—"): string {
  if (!value) return fallback;
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  if (EXPLICIT_LABELS[trimmed]) return EXPLICIT_LABELS[trimmed];
  const upper = trimmed.toUpperCase();
  if (EXPLICIT_LABELS[upper]) return EXPLICIT_LABELS[upper];
  const lower = trimmed.toLowerCase();
  if (EXPLICIT_LABELS[lower]) return EXPLICIT_LABELS[lower];

  // Fallback for dotted audit actions (e.g., "inventory.receipt_recorded" -> "Inventory: receipt recorded")
  const cleaned = trimmed
    .replace(/\./g, ": ")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
}

/** Formats technical or server errors into clear, customer-friendly retail messages. */
export function friendlyErrorMessage(err: unknown, fallback = "We couldn't save your changes. Please try again."): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  if (!raw) return fallback;
  const lower = raw.toLowerCase();

  if (lower.includes("cannot reach") || lower.includes("network") || lower.includes("failed to fetch")) {
    return "Connection lost. Please check your connection and try again.";
  }
  if (lower.includes("unauthorized") || lower.includes("session") || lower.includes("expired")) {
    return "Your session has expired. Please sign in again.";
  }
  if (lower.includes("forbidden") || lower.includes("permission")) {
    return "You don't have permission to perform this action.";
  }
  if (lower.includes("duplicate") || lower.includes("already exists") || lower.includes("unique constraint")) {
    return "This code or identifier is already in use. Please enter a different value.";
  }
  if (lower.includes("insufficient stock") || lower.includes("not enough stock")) {
    return "The available stock has changed. Please review quantities before continuing.";
  }
  if (lower.includes("manager approval") || lower.includes("discount")) {
    return raw;
  }
  if (lower.includes("prisma") || lower.includes("sql") || lower.includes("tenant context") || lower.includes("request failed (5")) {
    return fallback;
  }
  return raw;
}

/** Standard retail & clothing category presets for fast onboarding and extended category support. */
export const EXTENDED_CATEGORY_PRESETS = [
  "T-Shirts",
  "Shirts",
  "Hoodies & Sweatshirts",
  "Dresses",
  "Trousers & Denim",
  "Shorts",
  "Outerwear & Jackets",
  "Activewear",
  "Ethnic & Linen Wear",
  "Footwear",
  "Handbags & Totes",
  "Caps & Headwear",
  "Accessories",
  "Cosmetics & Skincare",
  "Home & Living",
  "Electronics & Gadgets",
  "Stationery & Gifts",
  "General Retail",
] as const;

export const CLOTHING_SIZE_PRESETS = ["XS", "S", "M", "L", "XL", "XXL"] as const;

export const COLOUR_SWATCH_PRESETS: ReadonlyArray<{ name: string; hex: string }> = [
  { name: "Ivory", hex: "#EDE6D6" },
  { name: "Black", hex: "#1F2421" },
  { name: "Forest", hex: "#1E4D3F" },
  { name: "Sand", hex: "#CDB894" },
  { name: "Navy", hex: "#23304A" },
  { name: "Rust", hex: "#A24E2E" },
  { name: "Sky", hex: "#9CB8C9" },
  { name: "Olive", hex: "#6B7048" },
  { name: "Rose", hex: "#D8A7A0" },
  { name: "Slate", hex: "#4A4F4C" },
  { name: "White", hex: "#FFFFFF" },
  { name: "Burgundy", hex: "#6E2630" },
];
