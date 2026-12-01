import fs from "node:fs";
import path from "node:path";
import { SEED_DEV_PASSWORD } from "../prisma/seed";

const API_BASE = (process.env.VELNORA_API_URL ?? "http://127.0.0.1:4000/api/v1").replace(/\/+$/, "");
const PHOTO_DIR = path.resolve(process.cwd(), "..", "retailflow", "public", "products");

interface Envelope<T> {
  success: boolean;
  data?: T;
  error?: { message?: string };
}

async function api<T>(
  endpoint: string,
  token: string | null,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (token) headers["Authorization"] = `Bearer ${token}`;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";

  const res = await fetch(`${API_BASE}${endpoint}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const json = (await res.json()) as Envelope<T>;
  if (!res.ok || !json.success) {
    throw new Error(`${options.method ?? "GET"} ${endpoint} failed (${res.status}): ${json.error?.message ?? res.statusText}`);
  }
  return json.data as T;
}

async function uploadPhoto(productId: string, filename: string, altText: string, token: string): Promise<void> {
  const filePath = path.join(PHOTO_DIR, filename);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing product photo: ${filePath}`);
  }
  const bytes = fs.readFileSync(filePath);
  const blob = new Blob([bytes], { type: "image/jpeg" });
  const form = new FormData();
  form.append("file", blob, filename);
  form.append("altText", altText);
  form.append("isPrimary", "true");

  const res = await fetch(`${API_BASE}/products/${productId}/images`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const json = (await res.json()) as Envelope<unknown>;
  if (!res.ok || !json.success) {
    throw new Error(`Upload ${filename} failed (${res.status}): ${json.error?.message ?? res.statusText}`);
  }
}

interface ProductItem {
  id: string;
  name: string;
  slug: string;
  images: Array<{ id: string }>;
  variants: Array<{ id: string; sku: string; name: string; sellingPrice: number }>;
}

async function main() {
  console.log(`Connecting to live Velnora API at ${API_BASE}...`);

  // 1. Authenticate as Lanka Linen Co. Owner via real login endpoint
  const loginRes = await api<{ accessToken: string; activeTenant: { name: string } }>("/auth/login", null, {
    method: "POST",
    body: { email: "nimali@lankalinen.example", password: SEED_DEV_PASSWORD },
  });
  const token = loginRes.accessToken;
  console.log(`✔ Signed in as Owner of ${loginRes.activeTenant.name}`);

  // 2. Ensure realistic suppliers exist
  const existingSuppliers = await api<Array<{ id: string; code: string; name: string }>>("/suppliers", token);
  const supByCode = new Map(existingSuppliers.map((s) => [s.code, s.id]));

  const desiredSuppliers = [
    {
      code: "SUP-CCC",
      name: "Ceylon Cotton Collective",
      contactName: "Malith Gunasekara",
      email: "wholesale@ceyloncotton.lk",
      phone: "+94 11 258 9020",
      paymentTermsDays: 30,
      leadTimeDays: 4,
    },
    {
      code: "SUP-GLC",
      name: "Galle Leather & Craft",
      contactName: "Hasini Wijesinghe",
      email: "orders@gallecraft.lk",
      phone: "+94 91 224 3180",
      paymentTermsDays: 15,
      leadTimeDays: 7,
    },
    {
      code: "SUP-BCN",
      name: "Botanica Ceylon Naturals",
      contactName: "Nadeesha Senanayake",
      email: "supply@botanicaceylon.lk",
      phone: "+94 81 238 6120",
      paymentTermsDays: 30,
      leadTimeDays: 6,
    },
  ];

  for (const s of desiredSuppliers) {
    if (!supByCode.has(s.code)) {
      const created = await api<{ id: string; code: string }>("/suppliers", token, { method: "POST", body: s });
      supByCode.set(created.code, created.id);
    }
  }
  console.log(`✔ Suppliers ready (${supByCode.size} active vendors)`);

  // 3. Ensure extended retail & clothing categories exist
  const existingCats = await api<Array<{ id: string; name: string }>>("/categories", token);
  const catByName = new Map(existingCats.map((c) => [c.name.toLowerCase(), c.id]));

  const desiredCategories = [
    { name: "Linen Shirts", description: "Breathable woven linen shirts and resort tops" },
    { name: "T-Shirts", description: "Organic cotton tees and everyday essentials" },
    { name: "Hoodies & Sweatshirts", description: "Heavyweight loopback fleece hoodies and pullovers" },
    { name: "Dresses", description: "Tailored linen and cotton resort dresses" },
    { name: "Trousers & Denim", description: "Pleated linen trousers and relaxed tailoring" },
    { name: "Outerwear & Jackets", description: "Structured denim jackets and light layers" },
    { name: "Handbags & Totes", description: "Canvas totes and structured daily bags" },
    { name: "Caps & Headwear", description: "Washed cotton caps and sun hats" },
    { name: "Footwear", description: "Minimalist handcrafted leather sneakers" },
    { name: "Cosmetics & Skincare", description: "Botanical oils, serums, and gift sets" },
  ];

  for (const c of desiredCategories) {
    if (!catByName.has(c.name.toLowerCase())) {
      const created = await api<{ id: string; name: string }>("/categories", token, { method: "POST", body: c });
      catByName.set(created.name.toLowerCase(), created.id);
    }
  }
  console.log(`✔ Categories ready (${catByName.size} collections)`);

  // 4. Create rich showcase catalog + upload real studio photos to PostgreSQL/media storage
  let existingProducts = await api<ProductItem[]>("/products", token);
  const prodByName = new Map(existingProducts.map((p) => [p.name.toLowerCase(), p]));

  // Attach real linen-shirt.jpg to the seeded Ceylon Linen Camp Shirt if it doesn't have a photo yet
  const seededShirt = prodByName.get("ceylon linen camp shirt");
  if (seededShirt && seededShirt.images.length === 0) {
    await uploadPhoto(seededShirt.id, "linen-shirt.jpg", "Ceylon Linen Camp Shirt", token);
    console.log("✔ Uploaded studio photo for Ceylon Linen Camp Shirt");
  }

  const catalogBlueprint = [
    {
      name: "Organic Heavyweight Cotton Tee",
      brand: "Lanka Linen",
      category: "T-Shirts",
      supplierCode: "SUP-CCC",
      unit: "pcs",
      description: "240 GSM combed Sri Lankan cotton relaxed-fit crew tee.",
      photo: "cotton-tee.jpg",
      variants: [
        { sku: "LL-TEE-IVR-S", barcode: "890420001011", name: "Ivory / S", costPrice: 1450, sellingPrice: 3450, reorderPoint: 6, initialStock: 24 },
        { sku: "LL-TEE-IVR-M", barcode: "890420001012", name: "Ivory / M", costPrice: 1450, sellingPrice: 3450, reorderPoint: 6, initialStock: 30 },
        { sku: "LL-TEE-BLK-M", barcode: "890420001013", name: "Black / M", costPrice: 1450, sellingPrice: 3450, reorderPoint: 6, initialStock: 18 },
        { sku: "LL-TEE-BLK-L", barcode: "890420001014", name: "Black / L", costPrice: 1450, sellingPrice: 3450, reorderPoint: 6, initialStock: 14 },
      ],
    },
    {
      name: "Colombo Coastal Pullover Hoodie",
      brand: "Lanka Linen",
      category: "Hoodies & Sweatshirts",
      supplierCode: "SUP-CCC",
      unit: "pcs",
      description: "Brushed organic cotton fleece pullover in deep forest tones.",
      photo: "hoodie.jpg",
      variants: [
        { sku: "LL-HDY-FOR-M", barcode: "890420002011", name: "Forest / M", costPrice: 4100, sellingPrice: 8900, reorderPoint: 5, initialStock: 15 },
        { sku: "LL-HDY-FOR-L", barcode: "890420002012", name: "Forest / L", costPrice: 4100, sellingPrice: 8900, reorderPoint: 5, initialStock: 12 },
        { sku: "LL-HDY-SLT-XL", barcode: "890420002013", name: "Slate / XL", costPrice: 4100, sellingPrice: 8900, reorderPoint: 5, initialStock: 4 },
      ],
    },
    {
      name: "Galle Breeze Linen Midi Dress",
      brand: "Lanka Linen",
      category: "Dresses",
      supplierCode: "SUP-KWM",
      unit: "pcs",
      description: "Flowing pure linen midi dress with belted waist and side pockets.",
      photo: "midi-dress.jpg",
      variants: [
        { sku: "LL-DRS-SND-S", barcode: "890420003011", name: "Sand / S", costPrice: 5200, sellingPrice: 11400, reorderPoint: 4, initialStock: 12 },
        { sku: "LL-DRS-SND-M", barcode: "890420003012", name: "Sand / M", costPrice: 5200, sellingPrice: 11400, reorderPoint: 4, initialStock: 16 },
        { sku: "LL-DRS-ROS-L", barcode: "890420003013", name: "Rose / L", costPrice: 5200, sellingPrice: 11400, reorderPoint: 4, initialStock: 3 },
      ],
    },
    {
      name: "Tailored Pleated Linen Trousers",
      brand: "Lanka Linen",
      category: "Trousers & Denim",
      supplierCode: "SUP-KWM",
      unit: "pcs",
      description: "Relaxed high-waisted trousers crafted from breathable woven linen.",
      photo: "trousers.jpg",
      variants: [
        { sku: "LL-TRS-SND-30", barcode: "890420004011", name: "Sand / 30", costPrice: 4200, sellingPrice: 9200, reorderPoint: 5, initialStock: 14 },
        { sku: "LL-TRS-SND-32", barcode: "890420004012", name: "Sand / 32", costPrice: 4200, sellingPrice: 9200, reorderPoint: 5, initialStock: 18 },
        { sku: "LL-TRS-OLV-34", barcode: "890420004013", name: "Olive / 34", costPrice: 4200, sellingPrice: 9200, reorderPoint: 5, initialStock: 9 },
      ],
    },
    {
      name: "Heritage Indigo Denim Jacket",
      brand: "Ceylon Denim Co.",
      category: "Outerwear & Jackets",
      supplierCode: "SUP-CCC",
      unit: "pcs",
      description: "12oz rinsed selvedge denim trucker jacket with brass hardware.",
      photo: "denim-jacket.jpg",
      variants: [
        { sku: "LL-JKT-NVY-M", barcode: "890420005011", name: "Navy / M", costPrice: 6800, sellingPrice: 14500, reorderPoint: 4, initialStock: 10 },
        { sku: "LL-JKT-NVY-L", barcode: "890420005012", name: "Navy / L", costPrice: 6800, sellingPrice: 14500, reorderPoint: 4, initialStock: 8 },
        { sku: "LL-JKT-NVY-XL", barcode: "890420005013", name: "Navy / XL", costPrice: 6800, sellingPrice: 14500, reorderPoint: 4, initialStock: 2 },
      ],
    },
    {
      name: "Woven Canvas Market Tote",
      brand: "Galle Craft",
      category: "Handbags & Totes",
      supplierCode: "SUP-GLC",
      unit: "pcs",
      description: "Heavy cotton canvas carryall with vegetable-tanned leather trim.",
      photo: "canvas-tote.jpg",
      variants: [
        { sku: "LL-TOT-IVR-STD", barcode: "890420006011", name: "Ivory / Standard", costPrice: 1750, sellingPrice: 4200, reorderPoint: 6, initialStock: 26 },
        { sku: "LL-TOT-FOR-STD", barcode: "890420006012", name: "Forest / Standard", costPrice: 1750, sellingPrice: 4200, reorderPoint: 6, initialStock: 19 },
      ],
    },
    {
      name: "Washed Cotton Dad Cap",
      brand: "Lanka Linen",
      category: "Caps & Headwear",
      supplierCode: "SUP-CCC",
      unit: "pcs",
      description: "Garment-washed six-panel twill cap with brushed brass clasp.",
      photo: "dad-cap.jpg",
      variants: [
        { sku: "LL-CAP-FOR-OS", barcode: "890420007011", name: "Forest / One Size", costPrice: 1050, sellingPrice: 2650, reorderPoint: 8, initialStock: 32 },
        { sku: "LL-CAP-SND-OS", barcode: "890420007012", name: "Sand / One Size", costPrice: 1050, sellingPrice: 2650, reorderPoint: 8, initialStock: 22 },
      ],
    },
    {
      name: "Minimalist White Leather Sneakers",
      brand: "Galle Craft",
      category: "Footwear",
      supplierCode: "SUP-GLC",
      unit: "pair",
      description: "Full-grain calfskin low-top court sneakers with stitched cupsole.",
      photo: "leather-sneaker.jpg",
      variants: [
        { sku: "LL-SNK-WHT-41", barcode: "890420008011", name: "White / 41", costPrice: 9200, sellingPrice: 18500, reorderPoint: 3, initialStock: 9 },
        { sku: "LL-SNK-WHT-42", barcode: "890420008012", name: "White / 42", costPrice: 9200, sellingPrice: 18500, reorderPoint: 3, initialStock: 11 },
        { sku: "LL-SNK-WHT-43", barcode: "890420008013", name: "White / 43", costPrice: 9200, sellingPrice: 18500, reorderPoint: 3, initialStock: 7 },
      ],
    },
    {
      name: "Ceylon Botanical Skincare Gift Set",
      brand: "Botanica Ceylon",
      category: "Cosmetics & Skincare",
      supplierCode: "SUP-BCN",
      unit: "set",
      description: "Cold-pressed Ceylon white tea serum, facial mist, and hand balm trio.",
      photo: "cosmetics-set.jpg",
      variants: [
        { sku: "LL-COS-SET-STD", barcode: "890420009011", name: "Signature Trio Set", costPrice: 3400, sellingPrice: 7800, reorderPoint: 5, initialStock: 20 },
      ],
    },
  ];

  for (const item of catalogBlueprint) {
    let prod = prodByName.get(item.name.toLowerCase());
    if (!prod) {
      prod = await api<ProductItem>("/products", token, {
        method: "POST",
        body: {
          name: item.name,
          brand: item.brand,
          unit: item.unit,
          description: item.description,
          categoryId: catByName.get(item.category.toLowerCase()),
          supplierId: supByCode.get(item.supplierCode),
          variants: item.variants,
        },
      });
      await uploadPhoto(prod.id, item.photo, item.name, token);
      console.log(`✔ Added "${item.name}" (${item.variants.length} variants + studio photo)`);
    } else if (prod.images.length === 0) {
      await uploadPhoto(prod.id, item.photo, item.name, token);
      console.log(`✔ Uploaded studio photo for "${item.name}"`);
    }
  }

  // Refresh products & build SKU map
  existingProducts = await api<ProductItem[]>("/products", token);
  const variantBySku = new Map<string, { id: string; sellingPrice: number }>();
  for (const p of existingProducts) {
    for (const v of p.variants) {
      variantBySku.set(v.sku, { id: v.id, sellingPrice: v.sellingPrice });
    }
  }

  // 5. Ensure an active cashier shift is open on Main Counter (LKR 15,000 opening float)
  const registers = await api<Array<{ id: string; name: string; location: { id: string } }>>("/pos/registers", token);
  const mainReg = registers[0];
  let activeShift = await api<{ id: string } | null>("/pos/shifts/active", token);
  if (!activeShift && mainReg) {
    activeShift = await api<{ id: string }>("/pos/shifts/open", token, {
      method: "POST",
      body: { registerId: mainReg.id, openingCash: 15000, notes: "Colombo Flagship morning shift" },
    });
    console.log(`✔ Opened active shift on ${mainReg.name} (LKR 15,000 float)`);
  } else if (activeShift) {
    console.log("✔ Active cashier shift already open");
  }

  // 6. Record a supplier stock receipt so stock movement ledger shows realistic restocking
  const mainLocationId = mainReg.location.id;
  const teeM = variantBySku.get("LL-TEE-IVR-M");
  const capFor = variantBySku.get("LL-CAP-FOR-OS");
  if (teeM && capFor) {
    await api("/inventory/receipts", token, {
      method: "POST",
      body: {
        locationId: mainLocationId,
        supplierId: supByCode.get("SUP-CCC"),
        referenceNumber: "GRN-2026-041",
        notes: "Weekly Colombo flagship restock delivery",
        idempotencyKey: "showcase-grn-2026-041",
        lines: [
          { variantId: teeM.id, quantity: 10, unitCost: 1450 },
          { variantId: capFor.id, quantity: 8, unitCost: 1050 },
        ],
      },
    });
    console.log("✔ Recorded supplier stock receipt GRN-2026-041");
  }

  // 7. Create 8 realistic boutique POS sales (idempotent keys so re-running never duplicates!)
  const salesBlueprint: Array<{
    key: string;
    customerName?: string;
    customerPhone?: string;
    orderDiscount?: number;
    discountReason?: string;
    lines: Array<{ sku: string; qty: number }>;
    payments: Array<{ method: "CASH" | "CARD_TERMINAL" | "BANK_TRANSFER"; amount: number; externalReference?: string }>;
  }> = [
    {
      key: "showcase-sale-001",
      customerName: "Kavindi Jayawardena",
      customerPhone: "+94 77 412 8820",
      lines: [
        { sku: "LL-DRS-SND-M", qty: 1 },
        { sku: "LL-TOT-IVR-STD", qty: 1 },
      ],
      payments: [{ method: "CARD_TERMINAL", amount: 15600, externalReference: "VISA-4821" }],
    },
    {
      key: "showcase-sale-002",
      customerName: "Shehan Rodrigo",
      customerPhone: "+94 71 903 4412",
      orderDiscount: 500,
      discountReason: "Loyalty member perk",
      lines: [
        { sku: "LL-SHIRT-IVR-M", qty: 2 },
        { sku: "LL-TRS-SND-32", qty: 1 },
      ],
      payments: [
        { method: "CARD_TERMINAL", amount: 15000, externalReference: "MC-1094" },
        { method: "CASH", amount: 8000 },
      ],
    },
    {
      key: "showcase-sale-003",
      customerName: "Tharushi De Silva",
      lines: [
        { sku: "LL-SNK-WHT-42", qty: 1 },
        { sku: "LL-TEE-IVR-S", qty: 2 },
      ],
      payments: [{ method: "BANK_TRANSFER", amount: 25400, externalReference: "COMBANK-88412" }],
    },
    {
      key: "showcase-sale-004",
      customerName: "Asvin Perera",
      lines: [
        { sku: "LL-JKT-NVY-L", qty: 1 },
        { sku: "LL-CAP-FOR-OS", qty: 1 },
      ],
      payments: [{ method: "CASH", amount: 18000 }],
    },
    {
      key: "showcase-sale-005",
      customerName: "Dinali Fernando",
      customerPhone: "+94 76 551 2098",
      lines: [
        { sku: "LL-COS-SET-STD", qty: 2 },
        { sku: "LL-TOT-FOR-STD", qty: 1 },
      ],
      payments: [{ method: "CARD_TERMINAL", amount: 19800, externalReference: "VISA-7719" }],
    },
    {
      key: "showcase-sale-006",
      customerName: "Ruwan Bandara",
      lines: [
        { sku: "LL-HDY-FOR-M", qty: 1 },
        { sku: "LL-TEE-BLK-M", qty: 2 },
      ],
      payments: [{ method: "CASH", amount: 16000 }],
    },
    {
      key: "showcase-sale-007",
      lines: [
        { sku: "LL-SHIRT-IVR-M", qty: 1 },
        { sku: "LL-CAP-SND-OS", qty: 1 },
      ],
      payments: [{ method: "CASH", amount: 10000 }],
    },
    {
      key: "showcase-sale-008",
      customerName: "Anushka Senaratne",
      orderDiscount: 1000,
      discountReason: "Bundle offer",
      lines: [
        { sku: "LL-SNK-WHT-41", qty: 1 },
        { sku: "LL-HDY-FOR-L", qty: 1 },
        { sku: "LL-TRS-SND-30", qty: 1 },
      ],
      payments: [{ method: "CARD_TERMINAL", amount: 35600, externalReference: "AMEX-3310" }],
    },
  ];

  let returnCandidate: { orderId: string; orderItemId: string } | null = null;
  let completedSales = 0;

  for (const s of salesBlueprint) {
    const lines = s.lines.map((l) => {
      const v = variantBySku.get(l.sku);
      if (!v) throw new Error(`Missing variant SKU ${l.sku}`);
      return { variantId: v.id, quantity: l.qty };
    });

    const sale = await api<{
      orderId: string;
      invoiceNumber: string;
      grandTotal: number;
      idempotentReplay: boolean;
      items: Array<{ id: string; sku: string; quantity: number }>;
    }>("/pos/checkout", token, {
      method: "POST",
      body: {
        idempotencyKey: s.key,
        locationId: mainLocationId,
        shiftId: activeShift?.id,
        customerName: s.customerName,
        customerPhone: s.customerPhone,
        orderDiscount: s.orderDiscount,
        discountReason: s.discountReason,
        lines,
        payments: s.payments,
      },
    });
    completedSales++;
    if (s.key === "showcase-sale-006" && !sale.idempotentReplay && sale.items[1]) {
      returnCandidate = { orderId: sale.orderId, orderItemId: sale.items[1].id };
    }
  }
  console.log(`✔ ${completedSales} live POS sales synced to PostgreSQL`);

  // 8. Process 1 realistic partial return (Resellable -> restocked) so Returns & Refund flow is showcased
  if (returnCandidate) {
    await api(`/orders/${returnCandidate.orderId}/returns`, token, {
      method: "POST",
      body: {
        reason: "Customer preferred smaller fit — exchanged",
        refundMethod: "CASH",
        items: [{ orderItemId: returnCandidate.orderItemId, quantity: 1, condition: "RESELLABLE" }],
      },
    });
    console.log("✔ Recorded 1 partial customer return (resellable item restocked)");
  }

  // 9. Park 1 realistic held cart so Hold/Resume can be demoed cleanly in POS
  const heldCarts = await api<Array<{ id: string; label: string }>>("/pos/suspended-carts", token);
  const dressM = variantBySku.get("LL-DRS-SND-M");
  const cosSet = variantBySku.get("LL-COS-SET-STD");
  if (heldCarts.length === 0 && dressM && cosSet) {
    await api("/pos/suspended-carts", token, {
      method: "POST",
      body: {
        locationId: mainLocationId,
        label: "Fitting Room 2 — Ishara",
        customerName: "Ishara Wickramasinghe",
        discountAmount: 0,
        items: [
          { variantId: dressM.id, quantity: 1 },
          { variantId: cosSet.id, quantity: 1 },
        ],
      },
    });
    console.log("✔ Added 1 held cart for POS Hold/Resume demonstration");
  }

  const dash = await api<{
    currency: string;
    todaySales: number;
    todayOrders: number;
    netSales: number;
    estimatedGrossProfit?: number;
    totalProducts: number;
    lowStockCount: number;
  }>("/orders/dashboard/summary", token);

  console.log("\n========================================================");
  console.log("  VELNORA SHOWCASE STORE READY FOR LINKEDIN VIDEO");
  console.log("========================================================");
  console.log(`  Store:       Lanka Linen Co. (${dash.currency})`);
  console.log(`  Products:    ${dash.totalProducts} with real studio photos`);
  console.log(`  Orders:      ${dash.todayOrders} today`);
  console.log(`  Today Sales: ${dash.currency} ${dash.todaySales.toLocaleString()}`);
  console.log(`  Net Sales:   ${dash.currency} ${dash.netSales.toLocaleString()}`);
  if (dash.estimatedGrossProfit !== undefined) {
    console.log(`  Est. Profit: ${dash.currency} ${dash.estimatedGrossProfit.toLocaleString()}`);
  }
  console.log(`  Low Stock:   ${dash.lowStockCount} variant(s) flagged`);
  console.log("========================================================\n");
}

main().catch((err) => {
  console.error("Failed to populate showcase data:", err);
  process.exit(1);
});
