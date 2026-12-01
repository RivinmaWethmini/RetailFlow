import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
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

  // =========================================================================
  // Phase 3.5 Showcase Extension: Customers CRM, Couriers, Multi-Channel
  // Online Orders, Packing/Shipping, Public Tracking, COD Settlements,
  // Purchase Orders, Supplier Invoices & Expenses (100% real API calls)
  // =========================================================================

  // 10. Create 6 realistic fictional customers with Sri Lankan addresses
  const existingCust = await api<{ items: Array<{ id: string; fullName: string; phone: string | null }> }>(
    "/customers?pageSize=100",
    token,
  );
  const custByName = new Map(existingCust.items.map((c) => [c.fullName.toLowerCase(), c.id]));

  const showcaseCustomers = [
    {
      fullName: "Dilini Jayawardena",
      phone: "+94 77 412 8890",
      email: "dilini.j@example.lk",
      notes: "Prefers breathable linen dresses in Sand & Ivory.",
      address: { label: "Home", line1: "42 Horton Place", city: "Colombo 07", district: "Colombo" },
    },
    {
      fullName: "Kavinda Ratnayake",
      phone: "+94 71 298 4412",
      email: "kavinda.r@example.lk",
      notes: "Regular WhatsApp shopper — prefers Domex Express.",
      address: { label: "Office", line1: "185 Galle Road", city: "Colombo 03", district: "Colombo" },
    },
    {
      fullName: "Senuri Fernando",
      phone: "+94 76 530 1184",
      email: "senuri.f@example.lk",
      notes: "Instagram boutique follower; gift wraps seasonal purchases.",
      address: { label: "Home", line1: "19 Peradeniya Road", city: "Kandy", district: "Kandy" },
    },
    {
      fullName: "Ashan De Silva",
      phone: "+94 77 809 3321",
      email: "ashan.ds@example.lk",
      notes: "Prefers evening courier delivery after 5 PM.",
      address: { label: "Home", line1: "64 Lighthouse Street", city: "Galle Fort", district: "Galle" },
    },
    {
      fullName: "Tharushi Mendis",
      phone: "+94 70 611 7742",
      email: "tharushi.m@example.lk",
      notes: "Bank transfer customer for bulk family linen orders.",
      address: { label: "Home", line1: "12 Nawala Road", city: "Rajagiriya", district: "Colombo" },
    },
    {
      fullName: "Nadeesha Perera",
      phone: "+94 77 922 5508",
      email: "nadeesha.p@example.lk",
      notes: "VIP repeat buyer — eligible for early capsule previews.",
      address: { label: "Home", line1: "88 Barnes Place", city: "Colombo 07", district: "Colombo" },
    },
  ];

  for (const c of showcaseCustomers) {
    if (!custByName.has(c.fullName.toLowerCase())) {
      const created = await api<{ id: string }>("/customers", token, { method: "POST", body: c });
      custByName.set(c.fullName.toLowerCase(), created.id);
    }
  }
  console.log(`✔ Customers CRM ready (${custByName.size} profiles)`);

  // Award sample store credit & loyalty points to flagship customer if not yet recorded
  const diliniId = custByName.get("dilini jayawardena");
  if (diliniId) {
    const cred = await api<{ entries: unknown[] }>(`/customers/${diliniId}/credit`, token);
    if (cred.entries.length === 0) {
      await api(`/customers/${diliniId}/credit`, token, {
        method: "POST",
        body: { entryType: "CREDIT_ISSUED", amount: 2500, reason: "Seasonal VIP appreciation credit" },
      });
    }
    const loy = await api<{ entries: unknown[] }>(`/customers/${diliniId}/loyalty`, token);
    if (loy.entries.length === 0) {
      await api(`/customers/${diliniId}/loyalty`, token, {
        method: "POST",
        body: { entryType: "EARNED", points: 480, reason: "Repeat boutique purchases" },
      });
    }
  }

  // 11. Create 2 Sri Lankan courier partners
  const existingCouriers = await api<Array<{ id: string; code: string }>>("/delivery/couriers", token);
  const courierByCode = new Map(existingCouriers.map((c) => [c.code, c.id]));
  const courierBlueprints = [
    { code: "DOMEX", name: "Domex Express", phone: "+94 11 775 9759", defaultRate: 450 },
    { code: "PRONTO", name: "Pronto Lanka", phone: "+94 11 230 7700", defaultRate: 400 },
  ];
  for (const cr of courierBlueprints) {
    if (!courierByCode.has(cr.code)) {
      const created = await api<{ id: string }>("/delivery/couriers", token, { method: "POST", body: cr });
      courierByCode.set(cr.code, created.id);
    }
  }
  const domexId = courierByCode.get("DOMEX");
  const prontoId = courierByCode.get("PRONTO");
  console.log(`✔ Couriers ready (${courierByCode.size} partners)`);

  // 12. Create multi-channel online orders across ALL fulfillment stages + a camera-ready tracked parcel
  const teeM35 = variantBySku.get("LL-TEE-IVR-M");
  const hoodieM35 = variantBySku.get("LL-HDY-FOR-M");
  const trousers32_35 = variantBySku.get("LL-TRS-SND-32");
  const toteIvr35 = variantBySku.get("LL-TOT-IVR-STD");
  let showcaseTrackingPath: string | null = null;

  if (dressM && teeM35 && hoodieM35 && trousers32_35 && toteIvr35 && diliniId && domexId && prontoId) {
    // Stage A: Pending WhatsApp order awaiting confirmation
    await api("/orders/online", token, {
      method: "POST",
      body: {
        idempotencyKey: "showcase-35-pending-wa",
        channel: "WHATSAPP",
        locationId: mainLocationId,
        customerId: custByName.get("ashan de silva"),
        lines: [{ variantId: teeM35.id, quantity: 2 }],
        deliveryCharge: 450,
        paymentMethod: "CASH_ON_DELIVERY",
        confirmImmediately: false,
        notes: "Awaiting customer confirmation on size M",
      },
    });

    // Stage B: Confirmed Instagram order ready in Packing Queue
    await api("/orders/online", token, {
      method: "POST",
      body: {
        idempotencyKey: "showcase-35-confirmed-ig",
        channel: "INSTAGRAM",
        locationId: mainLocationId,
        customerId: custByName.get("tharushi mendis"),
        lines: [{ variantId: toteIvr35.id, quantity: 1 }],
        deliveryCharge: 400,
        paymentMethod: "BANK_TRANSFER",
        initialPaymentAmount: 4600,
        paymentReference: "COMBANK-881204",
        confirmImmediately: true,
        notes: "Confirmed & ready to pack",
      },
    });

    // Stage C: Camera-ready OUT_FOR_DELIVERY showcase order with rich multi-event timeline & real photos!
    const trackedOrder = await api<{ orderId: string; idempotentReplay?: boolean }>("/orders/online", token, {
      method: "POST",
      body: {
        idempotencyKey: "showcase-35-tracked-hero",
        channel: "WHATSAPP",
        locationId: mainLocationId,
        customerId: diliniId,
        lines: [
          { variantId: dressM.id, quantity: 1 },
          { variantId: toteIvr35.id, quantity: 1 },
        ],
        deliveryCharge: 450,
        paymentMethod: "CASH_ON_DELIVERY",
        expectedDeliveryDate: new Date(Date.now() + 2 * 86400000).toISOString(),
        confirmImmediately: true,
        notes: "Priority Colombo 07 delivery — gift boxed",
      },
    });

    const existingShipments = await api<Array<{ id: string; orderId: string }>>("/delivery/shipments", token);
    if (!existingShipments.some((s) => s.orderId === trackedOrder.orderId)) {
      const p1 = await api<{ id: string }>(`/delivery/orders/${trackedOrder.orderId}/shipments`, token, {
        method: "POST",
        body: { courierId: domexId, packingNotes: "Linen garment box + care card" },
      });
      await api(`/delivery/shipments/${p1.id}/pack`, token, {
        method: "POST",
        body: { weightGrams: 780, verifyAllItems: true },
      });
      const disp = await api<{ publicTrackingPath?: string }>(`/delivery/shipments/${p1.id}/dispatch`, token, {
        method: "POST",
        body: {
          courierId: domexId,
          trackingNumber: "DMX-LK-2026-88421",
          estimatedDeliveryStart: new Date(Date.now() + 1 * 86400000).toISOString(),
          estimatedDeliveryEnd: new Date(Date.now() + 2 * 86400000).toISOString(),
          locationLabel: "Colombo Flagship Dispatch",
          description: "Parcel collected by Domex Express pickup van.",
        },
      });
      await api(`/delivery/shipments/${p1.id}/events`, token, {
        method: "POST",
        body: {
          status: "IN_TRANSIT",
          title: "Arrived at Colombo Central Sorting Hub",
          locationLabel: "Colombo 10 Sorting Hub",
          description: "Scanned and routed for Colombo 07 morning delivery.",
        },
      });
      await api(`/delivery/shipments/${p1.id}/events`, token, {
        method: "POST",
        body: {
          status: "OUT_FOR_DELIVERY",
          title: "Out for delivery with courier rider",
          locationLabel: "Colombo 07 Delivery Station",
          description: "Your parcel is on the way today.",
        },
      });
      showcaseTrackingPath = disp.publicTrackingPath ?? null;
    } else {
      const minted = await api<{ publicTrackingPath: string }>(
        `/delivery/orders/${trackedOrder.orderId}/tracking-token`,
        token,
        { method: "POST", body: { rotate: false } },
      );
      showcaseTrackingPath = minted.publicTrackingPath;
    }

    // Stage D: Delivered COD order + settled COD payout
    const deliveredCodOrder = await api<{ orderId: string; codAmount: number }>("/orders/online", token, {
      method: "POST",
      body: {
        idempotencyKey: "showcase-35-delivered-cod",
        channel: "FACEBOOK",
        locationId: mainLocationId,
        customerId: custByName.get("senuri fernando"),
        lines: [{ variantId: hoodieM35.id, quantity: 1 }],
        deliveryCharge: 400,
        paymentMethod: "CASH_ON_DELIVERY",
        confirmImmediately: true,
      },
    });
    if (!existingShipments.some((s) => s.orderId === deliveredCodOrder.orderId)) {
      const p2 = await api<{ id: string }>(`/delivery/orders/${deliveredCodOrder.orderId}/shipments`, token, {
        method: "POST",
        body: { courierId: prontoId },
      });
      await api(`/delivery/shipments/${p2.id}/pack`, token, { method: "POST", body: { verifyAllItems: true } });
      await api(`/delivery/shipments/${p2.id}/dispatch`, token, {
        method: "POST",
        body: { courierId: prontoId, trackingNumber: "PRN-LK-2026-44109", locationLabel: "Colombo Dispatch" },
      });
      await api(`/delivery/shipments/${p2.id}/events`, token, {
        method: "POST",
        body: { status: "DELIVERED", title: "Delivered & COD collected", locationLabel: "Kandy City Hub" },
      });
      await api("/delivery/cod/settlements", token, {
        method: "POST",
        body: {
          idempotencyKey: "showcase-35-cod-settle-1",
          courierId: prontoId,
          reference: "PRONTO-WEEKLY-BATCH-01",
          items: [{ shipmentId: p2.id, settledAmount: deliveredCodOrder.codAmount }],
        },
      });
    }
    console.log("✔ Multi-channel online orders, shipments, tracking timeline & COD settlement synced");
  }

  // 13. Purchase Order + Partial GRN + Supplier Invoice & Payment + Business Expenses
  const existingPos = await api<Array<{ id: string }>>("/purchases/orders", token);
  const supKwm = supByCode.get("SUP-KWM");
  if (existingPos.length === 0 && supKwm && trousers32_35) {
    const po = await api<{ id: string; items: Array<{ id: string }> }>("/purchases/orders", token, {
      method: "POST",
      body: {
        supplierId: supKwm,
        locationId: mainLocationId,
        approveImmediately: true,
        notes: "Holiday linen restock batch",
        items: [{ variantId: trousers32_35.id, orderedQuantity: 20, unitCost: 4100 }],
      },
    });
    await api(`/purchases/orders/${po.id}/receive`, token, {
      method: "POST",
      body: {
        idempotencyKey: "showcase-35-grn-1",
        notes: "First shipment of 12 pairs received in good condition",
        items: [{ purchaseOrderItemId: po.items[0]!.id, quantity: 12, unitCost: 4100 }],
      },
    });
    const supInv = await api<{ id: string }>("/purchases/invoices", token, {
      method: "POST",
      body: {
        supplierId: supKwm,
        purchaseOrderId: po.id,
        invoiceNumber: "KWM-2026-0881",
        totalAmount: 82000,
        dueDate: new Date(Date.now() + 14 * 86400000).toISOString(),
      },
    });
    await api("/purchases/payments", token, {
      method: "POST",
      body: {
        supplierId: supKwm,
        supplierInvoiceId: supInv.id,
        method: "BANK_TRANSFER",
        amount: 45000,
        idempotencyKey: "showcase-35-sup-pay-1",
        reference: "CEFTS-KWM-01",
      },
    });
    console.log("✔ Purchase order, partial GRN, supplier invoice & partial payment synced");
  }

  const existingExps = await api<{ items: unknown[] }>("/finance/expenses", token);
  if (existingExps.items.length === 0) {
    const sampleExpenses = [
      { category: "Rent & Store Lease", description: "Colombo 07 Flagship monthly lease", amount: 145000, vendorName: "Horton Properties" },
      { category: "Packaging & Labels", description: "Custom linen garment boxes & ribbon", amount: 18500, vendorName: "Ceylon Pack Co." },
      { category: "Utilities & Internet", description: "Store electricity & fibre broadband", amount: 14200, vendorName: "SLT / CEB" },
      { category: "Marketing & Photography", description: "Capsule lookbook studio lighting rental", amount: 22000, vendorName: "Colombo Studio Loft" },
    ];
    for (const ex of sampleExpenses) {
      await api("/finance/expenses", token, { method: "POST", body: ex });
    }
    console.log(`✔ ${sampleExpenses.length} business expenses recorded`);
  }

  // =========================================================================
  // Phase 3.6 Multi-Month Business Intelligence Showcase Extension
  // (Strictly for Lanka Linen Co. — never affects newly registered stores!)
  // =========================================================================
  const directUrl =
    process.env.SHOWCASE_DIRECT_DATABASE_URL ??
    "postgresql://velnora_owner:velnora_owner_local_dev@127.0.0.1:5439/velnora?schema=public";
  const ownerDb = new PrismaClient({ datasources: { db: { url: directUrl } } });
  try {
    const shirtM = variantBySku.get("LL-SHIRT-IVR-M");
    const shirtL = variantBySku.get("LL-SHIRT-FOR-L");
    const sneaker41 = variantBySku.get("LL-SNK-WHT-41");
    const jacketSlow = variantBySku.get("LL-JKT-IND-L");
    const capOs = variantBySku.get("LL-CAP-SND-OS");

    if (shirtM && shirtL && sneaker41 && dressM && teeM35 && hoodieM35 && trousers32_35 && toteIvr35 && capOs) {
      const historicalOrders: Array<{
        key: string;
        daysAgo: number;
        channel: "POS" | "WHATSAPP" | "INSTAGRAM" | "WEBSITE";
        customerKey?: string;
        discount?: number;
        lines: Array<{ variantId: string; quantity: number }>;
      }> = [
        { key: "showcase-36-hist-01", daysAgo: 98, channel: "POS", customerKey: "dilini jayawardena", lines: [{ variantId: dressM.id, quantity: 2 }, { variantId: toteIvr35.id, quantity: 1 }] },
        { key: "showcase-36-hist-02", daysAgo: 86, channel: "WHATSAPP", customerKey: "kavinda ratnayake", lines: [{ variantId: shirtM.id, quantity: 2 }, { variantId: trousers32_35.id, quantity: 1 }] },
        { key: "showcase-36-hist-03", daysAgo: 75, channel: "INSTAGRAM", customerKey: "senuri fernando", lines: [{ variantId: teeM35.id, quantity: 3 }, { variantId: capOs.id, quantity: 2 }] },
        { key: "showcase-36-hist-04", daysAgo: 64, channel: "POS", customerKey: "nadeesha perera", lines: [{ variantId: sneaker41.id, quantity: 1 }, { variantId: hoodieM35.id, quantity: 2 }] },
        { key: "showcase-36-hist-05", daysAgo: 52, channel: "WEBSITE", customerKey: "tharushi mendis", lines: [{ variantId: dressM.id, quantity: 2 }, { variantId: shirtL.id, quantity: 2 }] },
        { key: "showcase-36-hist-06", daysAgo: 44, channel: "WHATSAPP", customerKey: "dilini jayawardena", lines: [{ variantId: shirtM.id, quantity: 3 }, { variantId: toteIvr35.id, quantity: 2 }] },
        { key: "showcase-36-hist-07", daysAgo: 35, channel: "POS", customerKey: "kavinda ratnayake", discount: 5000, lines: [{ variantId: sneaker41.id, quantity: 2 }, { variantId: teeM35.id, quantity: 2 }] },
        { key: "showcase-36-hist-08", daysAgo: 24, channel: "INSTAGRAM", customerKey: "nadeesha perera", lines: [{ variantId: dressM.id, quantity: 2 }, { variantId: hoodieM35.id, quantity: 1 }] },
        { key: "showcase-36-hist-09", daysAgo: 18, channel: "POS", customerKey: "senuri fernando", lines: [{ variantId: trousers32_35.id, quantity: 2 }, { variantId: shirtM.id, quantity: 2 }] },
        { key: "showcase-36-hist-10", daysAgo: 11, channel: "WHATSAPP", customerKey: "dilini jayawardena", lines: [{ variantId: dressM.id, quantity: 2 }, { variantId: shirtL.id, quantity: 1 }, { variantId: capOs.id, quantity: 1 }] },
        { key: "showcase-36-hist-11", daysAgo: 6, channel: "WEBSITE", customerKey: "ashan de silva", lines: [{ variantId: teeM35.id, quantity: 3 }, { variantId: hoodieM35.id, quantity: 1 }] },
        { key: "showcase-36-hist-12", daysAgo: 3, channel: "POS", customerKey: "nadeesha perera", lines: [{ variantId: sneaker41.id, quantity: 1 }, { variantId: shirtM.id, quantity: 2 }, { variantId: toteIvr35.id, quantity: 1 }] },
      ];

      // Ensure plenty of stock before historical orders so demo never goes negative
      await api("/inventory/receipts", token, {
        method: "POST",
        body: {
          locationId: mainLocationId,
          referenceNumber: "GRN-HIST-RESTOCK-36",
          notes: "Seasonal replenishment stock",
          lines: [
            { variantId: dressM.id, quantity: 14 },
            { variantId: shirtM.id, quantity: 18 },
            { variantId: shirtL.id, quantity: 10 },
            { variantId: sneaker41.id, quantity: 8 },
            { variantId: teeM35.id, quantity: 16 },
            { variantId: hoodieM35.id, quantity: 10 },
            { variantId: trousers32_35.id, quantity: 10 },
            { variantId: toteIvr35.id, quantity: 12 },
            { variantId: capOs.id, quantity: 10 },
          ],
        },
      }).catch(() => undefined);

      for (const h of historicalOrders) {
        const ts = new Date(Date.now() - h.daysAgo * 86_400_000);
        const custId = h.customerKey ? custByName.get(h.customerKey) : undefined;
        let orderId: string | undefined;
        let wasReplay = false;

        if (h.channel === "POS") {
          // Estimate total from variant selling prices to pay cleanly
          const estTotal = h.lines.reduce((sum, l) => {
            const match = Array.from(variantBySku.values()).find((v) => v.id === l.variantId);
            return sum + (match?.sellingPrice ?? 5000) * l.quantity;
          }, 0) - (h.discount ?? 0);
          const res = await api<{ orderId: string; idempotentReplay?: boolean }>("/pos/checkout", token, {
            method: "POST",
            body: {
              idempotencyKey: h.key,
              locationId: mainLocationId,
              customerId: custId,
              orderDiscount: h.discount ?? 0,
              discountReason: h.discount ? "VIP seasonal promotion" : undefined,
              lines: h.lines,
              payments: [{ method: h.daysAgo % 2 === 0 ? "CARD_TERMINAL" : "CASH", amount: Math.max(0, estTotal) }],
            },
          });
          orderId = res.orderId;
          wasReplay = Boolean(res.idempotentReplay);
        } else {
          const estTotal = h.lines.reduce((sum, l) => {
            const match = Array.from(variantBySku.values()).find((v) => v.id === l.variantId);
            return sum + (match?.sellingPrice ?? 5000) * l.quantity;
          }, 0) + 450;
          const res = await api<{ orderId: string; idempotentReplay?: boolean }>("/orders/online", token, {
            method: "POST",
            body: {
              idempotencyKey: h.key,
              channel: h.channel,
              locationId: mainLocationId,
              customerId: custId,
              lines: h.lines,
              deliveryCharge: 450,
              paymentMethod: "BANK_TRANSFER",
              initialPaymentAmount: estTotal,
              confirmImmediately: true,
              notes: "Completed seasonal online order",
            },
          });
          orderId = res.orderId;
          wasReplay = Boolean(res.idempotentReplay);
        }

        if (orderId) {
          await ownerDb.salesOrder.update({ where: { id: orderId }, data: { createdAt: ts, updatedAt: ts } });
          await ownerDb.salesOrderItem.updateMany({ where: { orderId }, data: { createdAt: ts } });
          await ownerDb.payment.updateMany({ where: { orderId }, data: { createdAt: ts } });
        }
      }

      // 1 damaged stock write-off (idempotent) for Profit Leak Detector -> Confirmed Losses
      await api("/inventory/adjustments", token, {
        method: "POST",
        body: {
          variantId: teeM35.id,
          locationId: mainLocationId,
          movementType: "DAMAGE",
          quantity: 1,
          reason: "Display garment ink stain written off",
          idempotencyKey: "showcase-36-damage-1",
        },
      }).catch(() => undefined);

      // Historical monthly operating expenses (3 prior months) + 1 duplicate candidate for Profit Leak Detector
      const allExps = await api<{ items: Array<{ description: string }> }>("/finance/expenses", token);
      if (!allExps.items.some((e) => e.description.includes("Month -1"))) {
        const histExps = [
          { daysAgo: 32, category: "Rent & Store Lease", description: "Colombo 07 Flagship lease (Month -1)", amount: 145000, vendorName: "Horton Properties" },
          { daysAgo: 62, category: "Rent & Store Lease", description: "Colombo 07 Flagship lease (Month -2)", amount: 145000, vendorName: "Horton Properties" },
          { daysAgo: 92, category: "Rent & Store Lease", description: "Colombo 07 Flagship lease (Month -3)", amount: 145000, vendorName: "Horton Properties" },
          { daysAgo: 40, category: "Marketing & Photography", description: "Instagram reel shoot & styling (Month -1)", amount: 26000, vendorName: "Colombo Studio Loft" },
          { daysAgo: 1, category: "Packaging & Labels", description: "Custom linen garment boxes (re-billed check)", amount: 18500, vendorName: "Ceylon Pack Co." },
        ];
        for (const hx of histExps) {
          const d = new Date(Date.now() - hx.daysAgo * 86_400_000).toISOString();
          await api("/finance/expenses", token, {
            method: "POST",
            body: {
              category: hx.category,
              description: hx.description,
              amount: hx.amount,
              vendorName: hx.vendorName,
              expenseDate: d,
            },
          });
        }
      }

      // Overdue delivered COD parcel (5 days old) for Profit Leak Detector -> Recoverable Outstanding
      if (domexId && custByName.get("kavinda ratnayake")) {
        const overdueOrder = await api<{ orderId: string; idempotentReplay?: boolean }>("/orders/online", token, {
          method: "POST",
          body: {
            idempotencyKey: "showcase-36-overdue-cod",
            channel: "WHATSAPP",
            locationId: mainLocationId,
            customerId: custByName.get("kavinda ratnayake"),
            lines: [{ variantId: shirtL.id, quantity: 1 }],
            deliveryCharge: 450,
            paymentMethod: "CASH_ON_DELIVERY",
            confirmImmediately: true,
          },
        });
        const shipsNow = await api<Array<{ id: string; orderId: string }>>("/delivery/shipments", token);
        if (!shipsNow.some((s) => s.orderId === overdueOrder.orderId)) {
          const pOverdue = await api<{ id: string }>(`/delivery/orders/${overdueOrder.orderId}/shipments`, token, {
            method: "POST",
            body: { courierId: domexId },
          });
          await api(`/delivery/shipments/${pOverdue.id}/pack`, token, { method: "POST", body: { verifyAllItems: true } });
          await api(`/delivery/shipments/${pOverdue.id}/dispatch`, token, {
            method: "POST",
            body: { courierId: domexId, trackingNumber: "DMX-LK-2026-55912", locationLabel: "Colombo Dispatch" },
          });
          await api(`/delivery/shipments/${pOverdue.id}/events`, token, {
            method: "POST",
            body: { status: "DELIVERED", title: "Delivered — awaiting COD remittance", locationLabel: "Colombo 03 Hub" },
          });
          const fiveDaysAgo = new Date(Date.now() - 5 * 86_400_000);
          await ownerDb.shipment.update({
            where: { id: pOverdue.id },
            data: { deliveredAt: fiveDaysAgo, createdAt: new Date(Date.now() - 7 * 86_400_000) },
          });
        }
      }

      // Age 1 slow-moving variant (LL-JKT-IND-L) by 58 days so Dead Stock Detector & Capital Tied Up look authentic
      if (jacketSlow) {
        const agedDate = new Date(Date.now() - 58 * 86_400_000);
        await ownerDb.productVariant.update({
          where: { id: jacketSlow.id },
          data: { createdAt: agedDate },
        });
        await ownerDb.stockMovement.updateMany({
          where: { variantId: jacketSlow.id, movementType: { in: ["OPENING_BALANCE", "STOCK_RECEIPT"] } },
          data: { createdAt: agedDate },
        });
      }

      // Stage E: Packed parcel awaiting dispatch + Stage F: Returned parcel (so EVERY shipment state is visible!)
      if (domexId && prontoId && custByName.get("ashan de silva") && custByName.get("nadeesha perera")) {
        const existingShipsForStages = await api<Array<{ id: string; orderId: string; status: string }>>("/delivery/shipments", token);
        if (!existingShipsForStages.some((s) => s.status === "PACKED")) {
          const packedOrder = await api<{ orderId: string }>("/orders/online", token, {
            method: "POST",
            body: {
              idempotencyKey: "showcase-36-packed-parcel",
              channel: "INSTAGRAM",
              locationId: mainLocationId,
              customerId: custByName.get("nadeesha perera"),
              lines: [{ variantId: dressM.id, quantity: 1 }],
              deliveryCharge: 450,
              paymentMethod: "BANK_TRANSFER",
              initialPaymentAmount: 10250,
              paymentReference: "HNB-2026-7731",
              confirmImmediately: true,
              notes: "Packed & verified — awaiting afternoon courier pickup",
            },
          });
          if (!existingShipsForStages.some((s) => s.orderId === packedOrder.orderId)) {
            const pPack = await api<{ id: string }>(`/delivery/orders/${packedOrder.orderId}/shipments`, token, {
              method: "POST",
              body: { courierId: domexId, packingNotes: "Gift wrapped — ready for Domex pickup" },
            });
            await api(`/delivery/shipments/${pPack.id}/pack`, token, {
              method: "POST",
              body: { weightGrams: 520, verifyAllItems: true },
            });
          }
        }
        if (!existingShipsForStages.some((s) => s.status === "RETURNED")) {
          const returnedOrder = await api<{ orderId: string }>("/orders/online", token, {
            method: "POST",
            body: {
              idempotencyKey: "showcase-36-returned-parcel-2",
              channel: "WEBSITE",
              locationId: mainLocationId,
              customerId: custByName.get("ashan de silva"),
              lines: [{ variantId: capOs.id, quantity: 1 }],
              deliveryCharge: 400,
              paymentMethod: "CASH_ON_DELIVERY",
              confirmImmediately: true,
              notes: "Customer requested return after missed delivery attempt",
            },
          });
          if (!existingShipsForStages.some((s) => s.orderId === returnedOrder.orderId)) {
            const pRet = await api<{ id: string }>(`/delivery/orders/${returnedOrder.orderId}/shipments`, token, {
              method: "POST",
              body: { courierId: prontoId },
            });
            await api(`/delivery/shipments/${pRet.id}/pack`, token, { method: "POST", body: { verifyAllItems: true } });
            await api(`/delivery/shipments/${pRet.id}/dispatch`, token, {
              method: "POST",
              body: { courierId: prontoId, trackingNumber: "PRN-LK-2026-44902", locationLabel: "Colombo Dispatch" },
            });
            await api(`/delivery/shipments/${pRet.id}/events`, token, {
              method: "POST",
              body: {
                status: "RETURNED",
                title: "Parcel returned to sender after two unsuccessful attempts",
                locationLabel: "Galle Delivery Station",
              },
            });
          }
        }
      }

      // Record 1 supplier unit-cost increase (+12%) so Supplier Cost Inflation shows cleanly in Profit Leak Detector
      if (supKwm && shirtM) {
        await ownerDb.supplierVariantCost.upsert({
          where: {
            tenantId_supplierId_variantId: {
              tenantId: (await ownerDb.productVariant.findUniqueOrThrow({ where: { id: shirtM.id }, select: { tenantId: true } })).tenantId,
              supplierId: supKwm,
              variantId: shirtM.id,
            },
          },
          update: { unitCost: 3980, isPreferred: true, leadTimeDays: 7 },
          create: {
            tenantId: (await ownerDb.productVariant.findUniqueOrThrow({ where: { id: shirtM.id }, select: { tenantId: true } })).tenantId,
            supplierId: supKwm,
            variantId: shirtM.id,
            unitCost: 3980,
            isPreferred: true,
            leadTimeDays: 7,
          },
        });
      }

      console.log("✔ Phase 3.6 multi-month BI history, slow-moving stock & operational anomaly showcase ready");
    }
  } finally {
    await ownerDb.$disconnect();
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
  console.log(`  Store:        Lanka Linen Co. (${dash.currency})`);
  console.log(`  Products:     ${dash.totalProducts} with real studio photos`);
  console.log(`  Orders:       ${dash.todayOrders} today`);
  console.log(`  Today Sales:  ${dash.currency} ${dash.todaySales.toLocaleString()}`);
  console.log(`  Net Sales:    ${dash.currency} ${dash.netSales.toLocaleString()}`);
  if (dash.estimatedGrossProfit !== undefined) {
    console.log(`  Est. Profit:  ${dash.currency} ${dash.estimatedGrossProfit.toLocaleString()}`);
  }
  console.log(`  Low Stock:    ${dash.lowStockCount} variant(s) flagged`);
  if (showcaseTrackingPath) {
    console.log(`  Public Track: http://localhost:3000${showcaseTrackingPath}`);
  }
  console.log("========================================================\n");
}

main().catch((err) => {
  console.error("Failed to populate showcase data:", err);
  process.exit(1);
});
