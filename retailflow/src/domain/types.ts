export type Channel = "store" | "whatsapp" | "instagram" | "online";
export type OrderStatus =
  | "new"
  | "confirmed"
  | "packed"
  | "shipped"
  | "delivered"
  | "completed"
  | "cancelled"
  | "returned";
export type PayMethod = "cash" | "card" | "cod" | "bank";
export type ArtKind =
  | "tee"
  | "shirt"
  | "hoodie"
  | "dress"
  | "trousers"
  | "jacket"
  | "bag"
  | "cap"
  | "shoe"
  | "cosmetics";

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: string;
  price: number;
  cost: number;
  art: ArtKind;
  supplierId: string;
  /** Marked in seed data so the demo contains a dead-stock example. */
  slow?: boolean;
}

export interface Variant {
  id: string;
  productId: string;
  sku: string;
  size: string;
  color: string;
  colorHex: string;
  stock: number;
  reorderPoint: number;
  barcode: string;
}

export interface OrderLine {
  variantId: string;
  productId: string;
  name: string;
  size: string;
  color: string;
  qty: number;
  unitPrice: number;
  unitCost: number;
}

export interface Order {
  id: string;
  number: string;
  date: string;
  channel: Channel;
  customerId: string | null;
  status: OrderStatus;
  payMethod: PayMethod;
  paid: boolean;
  lines: OrderLine[];
  subtotal: number;
  discount: number;
  tax: number;
  taxRate: number;
  deliveryFee: number;
  deliveryCost: number;
  total: number;
  refunded: number;
  note?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  city: string;
  joined: string;
  followUp?: string;
}

export interface Supplier {
  id: string;
  name: string;
  leadTimeDays: number;
  contact: string;
}

export interface PurchaseOrder {
  id: string;
  supplierId: string;
  date: string;
  status: "ordered" | "received";
  lines: { variantId: string; qty: number; unitCost: number }[];
}

export interface Expense {
  id: string;
  date: string;
  category: string;
  amount: number;
  note: string;
}

export type DeliveryStatus = "pending" | "in_transit" | "delivered" | "returned";
export interface Delivery {
  id: string;
  orderId: string;
  courier: string;
  tracking: string;
  cod: number;
  status: DeliveryStatus;
  date: string;
  cost: number;
}

export interface Settlement {
  id: string;
  courier: string;
  tracking: string;
  amount: number;
  date: string;
}

export interface StockMovement {
  id: string;
  date: string;
  variantId: string;
  delta: number;
  reason: string;
}

export interface Settings {
  businessName: string;
  taxRate: number; // percentage, e.g. 8 = 8%
  taxLabel: string;
  lang: "en" | "si";
  lowStockThreshold: number;
}

/** Read-only slice of the shared store used by pure analytics functions. */
export interface Snapshot {
  products: Product[];
  variants: Variant[];
  orders: Order[];
  customers: Customer[];
  suppliers: Supplier[];
  deliveries: Delivery[];
  settlements: Settlement[];
  expenses: Expense[];
  now: Date;
}
