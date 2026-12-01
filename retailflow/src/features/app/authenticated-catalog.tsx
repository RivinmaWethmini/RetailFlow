"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Barcode,
  Camera,
  Check,
  Download,
  FolderPlus,
  Grid2x2,
  ImagePlus,
  Layers,
  List,
  Package,
  PackagePlus,
  Plus,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Badge, Field, Input, Panel, Select } from "@/components/ui/kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { invalidateTenantImage, TenantProductImage } from "@/components/ui/tenant-image";
import { toast } from "@/components/ui/toast";
import { useAuth } from "@/features/auth/auth-context";
import {
  CLOTHING_SIZE_PRESETS,
  COLOUR_SWATCH_PRESETS,
  EXTENDED_CATEGORY_PRESETS,
  friendlyErrorMessage,
} from "@/lib/labels";
import { Kpi } from "./common";
import {
  catalogApi,
  triggerCsvDownload,
  type CategoryRecord,
  type CsvImportResult,
  type LocationRecord,
  type ProductRecord,
  type SupplierRecord,
} from "./catalog-api";
import { posApi } from "./pos-api";

interface PendingPhoto {
  id: string;
  file: File;
  previewUrl: string;
  isPrimary: boolean;
}

interface DraftVariantRow {
  id: string;
  name: string;
  sku: string;
  barcode: string;
  costPrice: string;
  sellingPrice: string;
  promotionalPrice: string;
  reorderPoint: string;
  initialStock: string;
  optionValues: Record<string, string>;
}

const ACCEPTED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_PHOTOS_PER_PRODUCT = 5;

const CSV_HEADER_ONLY =
  "product_name,category,supplier_code,brand,unit,sku,barcode,variant_name,cost_price,selling_price,reorder_point,opening_stock\n";

const CSV_TEMPLATE = [
  "product_name,category,supplier_code,brand,unit,sku,barcode,variant_name,cost_price,selling_price,reorder_point,opening_stock",
  "Classic Linen Shirt,Shirts,,Kandy Studio,pcs,LINEN-IVR-M,890123456001,Ivory / M,2800,5400,5,20",
].join("\n");

function makeSkuToken(input: string, fallback: string): string {
  const cleaned = input
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "")
    .slice(0, 6);
  return cleaned || fallback;
}

function generateInternalBarcode(): string {
  const rand = Math.floor(100000000 + Math.random() * 899999999);
  return `200${rand}`;
}

function parseCsvPreviewRows(csv: string): { headers: string[]; rows: string[][] } {
  const lines = csv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return { headers: [], rows: [] };
  const splitLine = (line: string) => line.split(",").map((cell) => cell.trim().replace(/^"|"$/g, ""));
  return {
    headers: splitLine(lines[0]),
    rows: lines.slice(1).map(splitLine),
  };
}

export function AuthenticatedProductsView() {
  const { session, hasPermission } = useAuth();
  const canManage = hasPermission("catalog.manage");
  const canSeeCost = hasPermission("reports.profit");
  const canReceiveStock = hasPermission("inventory.manage");

  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [locations, setLocations] = useState<LocationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<"grid" | "table">("grid");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");

  const [scanCode, setScanCode] = useState("");
  const [scanResult, setScanResult] = useState<{
    sku: string;
    name: string;
    sellingPrice: number;
    productName: string;
    stockSummary: string;
  } | null>(null);

  const [openProduct, setOpenProduct] = useState(false);
  const [openCategory, setOpenCategory] = useState(false);
  const [openImport, setOpenImport] = useState(false);
  const [saving, setSaving] = useState(false);

  // Category creation state
  const [catName, setCatName] = useState("");
  const [catDesc, setCatDesc] = useState("");

  // Add Product commercial form state
  const [prodName, setProdName] = useState("");
  const [prodCatId, setProdCatId] = useState("");
  const [prodSupId, setProdSupId] = useState("");
  const [prodBrand, setProdBrand] = useState("");
  const [prodUnit, setProdUnit] = useState("pcs");
  const [prodDesc, setProdDesc] = useState("");
  const [baseCostPrice, setBaseCostPrice] = useState("");
  const [baseSellingPrice, setBaseSellingPrice] = useState("");
  const [basePromoPrice, setBasePromoPrice] = useState("");
  const [baseReorderPoint, setBaseReorderPoint] = useState("5");
  const [baseOpeningStock, setBaseOpeningStock] = useState("10");

  // Photo staging state
  const [pendingPhotos, setPendingPhotos] = useState<PendingPhoto[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  // Flexible variant builder state
  const [variantMode, setVariantMode] = useState<"simple" | "matrix">("simple");
  const [simpleSku, setSimpleSku] = useState("");
  const [simpleBarcode, setSimpleBarcode] = useState("");
  const [simpleVariantLabel, setSimpleVariantLabel] = useState("Standard");
  const [selectedSizes, setSelectedSizes] = useState<string[]>(["S", "M", "L"]);
  const [selectedColours, setSelectedColours] = useState<string[]>(["Ivory"]);
  const [customSizeInput, setCustomSizeInput] = useState("");
  const [matrixRows, setMatrixRows] = useState<DraftVariantRow[]>([]);

  // Existing product detail / photos / restock modal
  const [activeProductId, setActiveProductId] = useState<string | null>(null);
  const [restockVariantId, setRestockVariantId] = useState("");
  const [restockLocationId, setRestockLocationId] = useState("");
  const [restockQty, setRestockQty] = useState("10");
  const [restockRef, setRestockRef] = useState("");
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const manageFileInputRef = useRef<HTMLInputElement | null>(null);

  // CSV Import state
  const [csvText, setCsvText] = useState(CSV_HEADER_ONLY);
  const [csvPreviewStep, setCsvPreviewStep] = useState(false);
  const [importResult, setImportResult] = useState<CsvImportResult | null>(null);

  const tenantId = session?.activeTenant.id;
  const loadAll = useCallback(async (q: string, catId: string) => {
    setLoading(true);
    try {
      const [p, c, s, l] = await Promise.all([
        catalogApi.listProducts({ search: q.trim() || undefined, categoryId: catId || undefined }),
        catalogApi.listCategories(),
        catalogApi.listSuppliers(),
        catalogApi.listLocations().catch(() => [] as LocationRecord[]),
      ]);
      setProducts(p);
      setCategories(c);
      setSuppliers(s);
      setLocations(l);
      const defLoc = l.find((loc) => loc.isDefault) ?? l[0];
      if (defLoc) setRestockLocationId((prev) => prev || defLoc.id);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not load products."), "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tenantId) void loadAll("", "");
  }, [tenantId, loadAll]);

  // Revoke staged object URLs on unmount
  useEffect(() => {
    return () => {
      pendingPhotos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    };
  }, [pendingPhotos]);

  const activeProduct = useMemo(
    () => products.find((p) => p.id === activeProductId) ?? null,
    [products, activeProductId],
  );

  useEffect(() => {
    if (activeProduct && activeProduct.variants[0]) {
      setRestockVariantId(activeProduct.variants[0].id);
    }
  }, [activeProduct]);

  const addStagedPhotos = (files: FileList | File[]) => {
    const incoming = Array.from(files);
    if (incoming.length === 0) return;

    setPendingPhotos((prev) => {
      const remainingSlots = MAX_PHOTOS_PER_PRODUCT - prev.length;
      if (remainingSlots <= 0) {
        toast(`You can upload up to ${MAX_PHOTOS_PER_PRODUCT} photos per product.`, "info");
        return prev;
      }

      const next = [...prev];
      for (const file of incoming.slice(0, remainingSlots)) {
        if (!ACCEPTED_IMAGE_TYPES.has(file.type)) {
          toast(`"${file.name}" is not supported. Use JPEG, PNG, or WebP images.`, "error");
          continue;
        }
        if (file.size > MAX_IMAGE_BYTES) {
          toast(`"${file.name}" exceeds the 8 MB size limit.`, "error");
          continue;
        }
        next.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          file,
          previewUrl: URL.createObjectURL(file),
          isPrimary: next.length === 0,
        });
      }
      return next;
    });
  };

  const removeStagedPhoto = (id: string) => {
    setPendingPhotos((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      const remaining = prev.filter((p) => p.id !== id);
      if (remaining.length > 0 && !remaining.some((p) => p.isPrimary)) {
        remaining[0] = { ...remaining[0], isPrimary: true };
      }
      return remaining;
    });
  };

  const setPrimaryStagedPhoto = (id: string) => {
    setPendingPhotos((prev) => prev.map((p) => ({ ...p, isPrimary: p.id === id })));
  };

  const generateMatrix = () => {
    const sizes = selectedSizes.length > 0 ? selectedSizes : ["Standard"];
    const colours = selectedColours.length > 0 ? selectedColours : ["Default"];
    const prefix = makeSkuToken(prodName, "ITEM");
    const cost = baseCostPrice || "0";
    const sell = baseSellingPrice || "0";
    const promo = basePromoPrice || "";
    const reorder = baseReorderPoint || "5";
    const opening = baseOpeningStock || "0";

    const rows: DraftVariantRow[] = [];
    for (const colour of colours) {
      for (const size of sizes) {
        const label = colour === "Default" ? size : size === "Standard" ? colour : `${colour} / ${size}`;
        const skuParts = [
          prefix,
          colour !== "Default" ? makeSkuToken(colour, "CLR").slice(0, 3) : null,
          size !== "Standard" ? makeSkuToken(size, "SZ").slice(0, 4) : null,
        ].filter(Boolean);
        rows.push({
          id: `${colour}-${size}-${Math.random().toString(36).slice(2, 6)}`,
          name: label,
          sku: skuParts.join("-"),
          barcode: "",
          costPrice: cost,
          sellingPrice: sell,
          promotionalPrice: promo,
          reorderPoint: reorder,
          initialStock: opening,
          optionValues: {
            ...(colour !== "Default" ? { colour } : {}),
            ...(size !== "Standard" ? { size } : {}),
          },
        });
      }
    }
    setMatrixRows(rows);
    toast(`Generated ${rows.length} variant combination${rows.length === 1 ? "" : "s"}.`, "info");
  };

  const resetProductForm = () => {
    pendingPhotos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
    setPendingPhotos([]);
    setProdName("");
    setProdCatId("");
    setProdSupId("");
    setProdBrand("");
    setProdUnit("pcs");
    setProdDesc("");
    setBaseCostPrice("");
    setBaseSellingPrice("");
    setBasePromoPrice("");
    setBaseReorderPoint("5");
    setBaseOpeningStock("10");
    setVariantMode("simple");
    setSimpleSku("");
    setSimpleBarcode("");
    setSimpleVariantLabel("Standard");
    setSelectedSizes(["S", "M", "L"]);
    setSelectedColours(["Ivory"]);
    setMatrixRows([]);
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scanCode.trim()) return;
    try {
      const found = await catalogApi.lookupCode(scanCode.trim());
      setScanResult({
        sku: found.sku,
        name: found.name,
        sellingPrice: found.sellingPrice,
        productName: found.product.name,
        stockSummary:
          found.balances.length > 0
            ? found.balances.map((b) => `${b.locationName}: ${b.onHand}`).join(" · ")
            : "0 on hand",
      });
    } catch (err) {
      setScanResult(null);
      toast(friendlyErrorMessage(err, "No matching product found."), "error");
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    setSaving(true);
    try {
      const created = await catalogApi.createCategory({
        name: catName.trim(),
        description: catDesc.trim() || undefined,
      });
      toast(`Category "${created.name}" added`, "success");
      setCatName("");
      setCatDesc("");
      setOpenCategory(false);
      await loadAll(search, categoryFilter);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not add category."), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prodName.trim()) return;

    const variantsToSubmit =
      variantMode === "matrix" && matrixRows.length > 0
        ? matrixRows.map((row) => ({
            sku: row.sku.trim(),
            ...(row.barcode.trim() ? { barcode: row.barcode.trim() } : {}),
            name: row.name.trim() || "Standard",
            optionValues: row.optionValues,
            costPrice: canSeeCost ? Number(row.costPrice) || 0 : 0,
            sellingPrice: Number(row.sellingPrice) || 0,
            ...(row.promotionalPrice.trim() ? { promotionalPrice: Number(row.promotionalPrice) } : {}),
            reorderPoint: Number(row.reorderPoint) || 5,
            initialStock: Number(row.initialStock) || 0,
          }))
        : [
            {
              sku: simpleSku.trim() || `${makeSkuToken(prodName, "ITEM")}-${Date.now().toString().slice(-4)}`,
              ...(simpleBarcode.trim() ? { barcode: simpleBarcode.trim() } : {}),
              name: simpleVariantLabel.trim() || "Standard",
              costPrice: canSeeCost ? Number(baseCostPrice) || 0 : 0,
              sellingPrice: Number(baseSellingPrice) || 0,
              ...(basePromoPrice.trim() ? { promotionalPrice: Number(basePromoPrice) } : {}),
              reorderPoint: Number(baseReorderPoint) || 5,
              initialStock: Number(baseOpeningStock) || 0,
            },
          ];

    if (variantsToSubmit.some((v) => !v.sku)) {
      toast("Every variant must have a SKU code.", "error");
      return;
    }

    setSaving(true);
    try {
      const created = await catalogApi.createProduct({
        name: prodName.trim(),
        ...(prodCatId ? { categoryId: prodCatId } : {}),
        ...(prodSupId ? { supplierId: prodSupId } : {}),
        ...(prodBrand.trim() ? { brand: prodBrand.trim() } : {}),
        ...(prodDesc.trim() ? { description: prodDesc.trim() } : {}),
        unit: prodUnit || "pcs",
        variants: variantsToSubmit,
      });

      // Upload staged photos sequentially (primary first)
      const orderedPhotos = [...pendingPhotos].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
      let uploadedCount = 0;
      for (const photo of orderedPhotos) {
        try {
          await posApi.uploadProductImage(created.id, photo.file, {
            altText: prodName.trim(),
            isPrimary: photo.isPrimary,
          });
          uploadedCount++;
        } catch (imgErr) {
          toast(
            friendlyErrorMessage(imgErr, `Product saved, but photo "${photo.file.name}" could not be uploaded.`),
            "error",
          );
        }
      }

      toast(
        uploadedCount > 0
          ? `"${prodName.trim()}" saved with ${variantsToSubmit.length} variant(s) and ${uploadedCount} photo(s).`
          : `"${prodName.trim()}" saved with ${variantsToSubmit.length} variant(s).`,
        "success",
      );
      resetProductForm();
      setOpenProduct(false);
      await loadAll(search, categoryFilter);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not save product."), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleUploadManagePhoto = async (files: FileList | null) => {
    if (!files || !activeProduct) return;
    const file = files[0];
    if (!file) return;
    if (!ACCEPTED_IMAGE_TYPES.has(file.type)) {
      toast("Please choose a JPEG, PNG, or WebP image.", "error");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast("Image exceeds the 8 MB size limit.", "error");
      return;
    }
    setUploadingPhoto(true);
    try {
      await posApi.uploadProductImage(activeProduct.id, file, {
        altText: activeProduct.name,
        isPrimary: activeProduct.images.length === 0,
      });
      invalidateTenantImage();
      toast("Product photo uploaded", "success");
      await loadAll(search, categoryFilter);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Photo upload failed."), "error");
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSetPrimaryPhoto = async (productId: string, imageId: string) => {
    try {
      await posApi.setPrimaryImage(productId, imageId);
      invalidateTenantImage();
      toast("Primary photo updated", "success");
      await loadAll(search, categoryFilter);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not update primary photo."), "error");
    }
  };

  const handleDeletePhoto = async (productId: string, imageId: string) => {
    try {
      await posApi.deleteProductImage(productId, imageId);
      invalidateTenantImage(`/api/v1/media/products/${imageId}`);
      toast("Photo removed", "info");
      await loadAll(search, categoryFilter);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not remove photo."), "error");
    }
  };

  const handleQuickRestock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restockVariantId || !restockLocationId) return;
    setSaving(true);
    try {
      const res = await catalogApi.recordReceipt({
        locationId: restockLocationId,
        ...(activeProduct?.supplier?.id ? { supplierId: activeProduct.supplier.id } : {}),
        ...(restockRef.trim() ? { referenceNumber: restockRef.trim() } : {}),
        lines: [{ variantId: restockVariantId, quantity: Math.max(1, Number(restockQty) || 1) }],
      });
      toast(`Stock received (${res.referenceNumber})`, "success");
      setRestockQty("10");
      setRestockRef("");
      await loadAll(search, categoryFilter);
    } catch (err) {
      toast(friendlyErrorMessage(err, "Could not receive stock."), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = async () => {
    try {
      const csv = await catalogApi.exportProductsCsv();
      triggerCsvDownload(csv, `velnora-products-${session?.activeTenant.slug ?? "catalog"}.csv`);
      toast("Product catalog exported", "success");
    } catch (err) {
      toast(friendlyErrorMessage(err, "Export failed."), "error");
    }
  };

  const handleImportCsv = async () => {
    setSaving(true);
    try {
      const res = await catalogApi.importProductsCsv(csvText);
      setImportResult(res);
      toast(`Imported ${res.createdProducts} products and ${res.createdVariants} variants`, "success");
      await loadAll(search, categoryFilter);
    } catch (err) {
      toast(friendlyErrorMessage(err, "CSV import failed."), "error");
    } finally {
      setSaving(false);
    }
  };

  const csvPreview = useMemo(() => parseCsvPreviewRows(csvText), [csvText]);

  if (!session) return null;

  const currency = session.activeTenant.currency;
  const totalVariants = products.reduce((s, p) => s + p.variants.length, 0);
  const lowStockVariants = products.reduce((s, p) => s + p.variants.filter((v) => v.isLowStock).length, 0);
  const productsWithPhotos = products.filter((p) => p.images.length > 0).length;

  const previewCost = Number(baseCostPrice) || 0;
  const previewSell = Number(baseSellingPrice) || 0;
  const previewProfit = previewSell - previewCost;
  const previewMargin = previewSell > 0 ? Math.round((previewProfit / previewSell) * 100) : 0;

  const draftVariantCount = variantMode === "matrix" && matrixRows.length > 0 ? matrixRows.length : 1;
  const draftTotalStock =
    variantMode === "matrix" && matrixRows.length > 0
      ? matrixRows.reduce((s, r) => s + (Number(r.initialStock) || 0), 0)
      : Number(baseOpeningStock) || 0;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Products" value={products.length} sub={`${productsWithPhotos} with product photos`} />
        <Kpi label="Active variants" value={totalVariants} sub="Ready for point of sale" />
        <Kpi label="Categories" value={categories.length} sub="Store collections" />
        <Kpi
          label="Low-stock items"
          value={lowStockVariants}
          sub="At or below reorder alert"
          tone={lowStockVariants > 0 ? "bad" : "good"}
        />
      </div>

      <Panel title="Quick barcode & SKU lookup">
        <div className="flex flex-wrap items-center gap-3 p-4">
          <form onSubmit={handleLookup} className="flex min-w-[240px] flex-1 items-center gap-2">
            <div className="relative flex-1">
              <Barcode className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
              <Input
                value={scanCode}
                onChange={(e) => setScanCode(e.target.value)}
                placeholder="Scan barcode or type SKU code"
                className="pl-9"
                aria-label="SKU or barcode lookup"
              />
            </div>
            <Button type="submit" variant="outline" size="sm">
              Check price &amp; stock
            </Button>
          </form>
          {scanResult && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald/25 bg-sage/40 px-3 py-2 text-xs">
              <span className="font-mono font-semibold text-forest">{scanResult.sku}</span>
              <span className="font-medium text-charcoal">
                {scanResult.productName} ({scanResult.name})
              </span>
              <Badge tone="good">
                {currency} {scanResult.sellingPrice.toLocaleString()}
              </Badge>
              <span className="text-muted">{scanResult.stockSummary}</span>
            </div>
          )}
        </div>
      </Panel>

      <Panel
        title="Product catalog"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadAll(search, categoryFilter);
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search product, SKU, barcode..."
                  className="w-48 pl-9 text-xs"
                  aria-label="Search catalog"
                />
              </div>
              <Select
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  void loadAll(search, e.target.value);
                }}
                aria-label="Filter by category"
                className="w-36 text-xs"
              >
                <option value="">All categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </form>

            <div className="inline-flex rounded-full border border-line bg-white p-0.5" role="group" aria-label="Catalog view">
              <button
                type="button"
                onClick={() => setViewMode("grid")}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${
                  viewMode === "grid" ? "bg-forest text-ivory" : "text-muted hover:text-charcoal"
                }`}
                aria-pressed={viewMode === "grid"}
              >
                <Grid2x2 className="size-3.5" aria-hidden /> Grid
              </button>
              <button
                type="button"
                onClick={() => setViewMode("table")}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${
                  viewMode === "table" ? "bg-forest text-ivory" : "text-muted hover:text-charcoal"
                }`}
                aria-pressed={viewMode === "table"}
              >
                <List className="size-3.5" aria-hidden /> Table
              </button>
            </div>

            <Button variant="outline" size="sm" onClick={() => void handleExportCsv()}>
              <Download className="size-3.5" aria-hidden /> Export
            </Button>
            {canManage && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setCsvPreviewStep(false);
                    setImportResult(null);
                    setOpenImport(true);
                  }}
                >
                  <Upload className="size-3.5" aria-hidden /> Import CSV
                </Button>
                <Button variant="outline" size="sm" onClick={() => setOpenCategory(true)}>
                  <FolderPlus className="size-3.5" aria-hidden /> Category
                </Button>
                <Button variant="primary" size="sm" onClick={() => setOpenProduct(true)}>
                  <Plus className="size-4" aria-hidden /> Add product
                </Button>
              </>
            )}
          </div>
        }
      >
        {loading ? (
          <div className="p-8 text-center text-sm text-muted">Loading products...</div>
        ) : products.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <span className="grid size-12 place-items-center rounded-full bg-sage text-forest">
              <Package className="size-6" aria-hidden />
            </span>
            <h3 className="font-display text-xl">Add your first product</h3>
            <p className="max-w-md text-sm text-muted">
              Upload real product photos, set selling prices, add sizes or colours, and enter opening stock for{" "}
              <strong className="text-charcoal">{session.activeTenant.name}</strong>.
            </p>
            {canManage && (
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" size="sm" onClick={() => setOpenProduct(true)}>
                  <Plus className="size-4" aria-hidden /> Add first product
                </Button>
                <Button variant="outline" size="sm" onClick={() => setOpenImport(true)}>
                  <Upload className="size-3.5" aria-hidden /> Import from CSV
                </Button>
              </div>
            )}
          </div>
        ) : viewMode === "grid" ? (
          <div className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {products.map((p) => {
              const prices = p.variants.map((v) => v.sellingPrice);
              const minPrice = prices.length ? Math.min(...prices) : 0;
              const maxPrice = prices.length ? Math.max(...prices) : 0;
              const hasLow = p.variants.some((v) => v.isLowStock);
              const isOut = p.totalOnHand === 0 && p.trackInventory;

              return (
                <article
                  key={p.id}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-line bg-white transition-shadow hover:shadow-md"
                >
                  <div className="relative aspect-[4/3] overflow-hidden bg-ivory">
                    <TenantProductImage
                      src={p.primaryImageUrl}
                      alt={p.name}
                      className="size-full object-cover"
                    />
                    <div className="absolute left-2.5 top-2.5 flex flex-wrap gap-1.5">
                      {p.category && (
                        <span className="rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-medium text-charcoal backdrop-blur">
                          {p.category.name}
                        </span>
                      )}
                    </div>
                    <div className="absolute right-2.5 top-2.5">
                      <Badge tone={isOut ? "bad" : hasLow ? "warn" : "good"}>
                        {p.totalOnHand} {p.unit}
                      </Badge>
                    </div>
                    {p.images.length > 1 && (
                      <span className="absolute bottom-2 right-2 rounded-full bg-charcoal/75 px-2 py-0.5 text-[10px] font-medium text-ivory">
                        {p.images.length} photos
                      </span>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col justify-between p-3.5">
                    <div>
                      <h3 className="truncate font-medium text-charcoal">{p.name}</h3>
                      <p className="mt-0.5 truncate text-xs text-muted">
                        {p.brand ? `${p.brand} · ` : ""}
                        {p.variants.length} variant{p.variants.length === 1 ? "" : "s"}
                      </p>
                      <p className="num mt-2 text-sm font-semibold text-forest">
                        {minPrice === maxPrice
                          ? `${currency} ${minPrice.toLocaleString()}`
                          : `${currency} ${minPrice.toLocaleString()} – ${maxPrice.toLocaleString()}`}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1">
                        {p.variants.slice(0, 4).map((v) => (
                          <span
                            key={v.id}
                            className="rounded-md border border-line bg-ivory/70 px-1.5 py-0.5 text-[11px] text-charcoal"
                          >
                            {v.name} ({v.totalOnHand})
                          </span>
                        ))}
                        {p.variants.length > 4 && (
                          <span className="rounded-md px-1.5 py-0.5 text-[11px] text-muted">
                            +{p.variants.length - 4} more
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="flex-1 text-xs"
                        onClick={() => setActiveProductId(p.id)}
                      >
                        {canManage || canReceiveStock ? "Photos & stock" : "View details"}
                      </Button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-ivory/70 text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Category &amp; supplier</th>
                  <th className="px-4 py-3">SKU &amp; variant</th>
                  {canSeeCost && <th className="px-4 py-3 text-right">Buying price</th>}
                  <th className="px-4 py-3 text-right">Selling price</th>
                  <th className="px-4 py-3 text-right">In stock</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {products.flatMap((p) =>
                  p.variants.map((v) => (
                    <tr key={v.id} className="hover:bg-ivory/50">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <TenantProductImage
                            src={p.primaryImageUrl}
                            alt={p.name}
                            className="size-10 shrink-0 rounded-lg border border-line object-cover"
                          />
                          <div>
                            <p className="font-medium text-charcoal">{p.name}</p>
                            {p.brand && <p className="text-xs text-muted">{p.brand}</p>}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <p className="text-charcoal">{p.category?.name ?? "Uncategorized"}</p>
                        <p className="text-muted">{p.supplier?.name ?? "No supplier"}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs font-semibold text-forest">{v.sku}</p>
                        <p className="text-xs text-muted">
                          {v.name}
                          {v.barcode ? ` · ${v.barcode}` : ""}
                        </p>
                      </td>
                      {canSeeCost && (
                        <td className="num px-4 py-3 text-right text-xs text-muted">
                          {v.costPrice !== undefined ? `${currency} ${v.costPrice.toLocaleString()}` : "—"}
                        </td>
                      )}
                      <td className="num px-4 py-3 text-right font-medium">
                        {currency} {v.sellingPrice.toLocaleString()}
                        {v.promotionalPrice ? (
                          <span className="block text-[11px] text-emerald">
                            Promo {currency} {v.promotionalPrice.toLocaleString()}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Badge tone={v.totalOnHand === 0 ? "bad" : v.isLowStock ? "warn" : "good"}>
                          {v.totalOnHand} {p.unit}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button variant="outline" size="sm" onClick={() => setActiveProductId(p.id)}>
                          Manage
                        </Button>
                      </td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {/* Category Modal with Extended Presets */}
      <Dialog open={openCategory} onOpenChange={setOpenCategory}>
        <DialogContent title="Add product category">
          <form onSubmit={handleCreateCategory} className="space-y-4">
            <Field label="Category name *">
              {(p) => (
                <Input
                  {...p}
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="e.g. Shirts, Dresses, Footwear, Cosmetics"
                  required
                />
              )}
            </Field>
            <div>
              <p className="mb-1.5 text-xs font-medium text-muted">Popular retail categories</p>
              <div className="flex flex-wrap gap-1.5">
                {EXTENDED_CATEGORY_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setCatName(preset)}
                    className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                      catName === preset
                        ? "border-forest bg-forest text-ivory"
                        : "border-line bg-ivory/60 text-charcoal hover:border-forest/40"
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
            <Field label="Description">
              {(p) => <Input {...p} value={catDesc} onChange={(e) => setCatDesc(e.target.value)} placeholder="Optional notes" />}
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setOpenCategory(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={saving}>
                {saving ? "Saving..." : "Save category"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Commercial Add Product Dialog (Photos + Pricing + Flexible Variant Matrix) */}
      <Dialog open={openProduct} onOpenChange={setOpenProduct}>
        <DialogContent title="Add product" className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <form onSubmit={handleCreateProduct} className="space-y-5">
            {/* Section 1: Basic Info */}
            <div className="space-y-3 rounded-xl border border-line bg-ivory/40 p-4">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-forest">1. Product details</h4>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Product name *">
                  {(p) => (
                    <Input
                      {...p}
                      value={prodName}
                      onChange={(e) => setProdName(e.target.value)}
                      placeholder="e.g. Ceylon Linen Overshirt"
                      required
                    />
                  )}
                </Field>
                <Field label="Brand">
                  {(p) => <Input {...p} value={prodBrand} onChange={(e) => setProdBrand(e.target.value)} placeholder="Optional brand" />}
                </Field>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Category">
                  {(p) => (
                    <Select {...p} value={prodCatId} onChange={(e) => setProdCatId(e.target.value)}>
                      <option value="">Uncategorized</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="Supplier">
                  {(p) => (
                    <Select {...p} value={prodSupId} onChange={(e) => setProdSupId(e.target.value)}>
                      <option value="">No supplier</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.code})
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="Unit">
                  {(p) => (
                    <Select {...p} value={prodUnit} onChange={(e) => setProdUnit(e.target.value)}>
                      <option value="pcs">Pieces (pcs)</option>
                      <option value="pair">Pairs (pair)</option>
                      <option value="set">Sets (set)</option>
                      <option value="box">Boxes (box)</option>
                      <option value="pack">Packs (pack)</option>
                      <option value="bottle">Bottles</option>
                      <option value="kg">Kilograms (kg)</option>
                    </Select>
                  )}
                </Field>
              </div>
              <Field label="Short description">
                {(p) => (
                  <Input
                    {...p}
                    value={prodDesc}
                    onChange={(e) => setProdDesc(e.target.value)}
                    placeholder="Fabric, fit, or key details for your staff"
                  />
                )}
              </Field>
            </div>

            {/* Section 2: Product Photos */}
            <div className="space-y-3 rounded-xl border border-line bg-ivory/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-forest">
                  2. Product photos ({pendingPhotos.length}/{MAX_PHOTOS_PER_PRODUCT})
                </h4>
                <span className="text-[11px] text-muted">JPEG, PNG or WebP · Max 8 MB each</span>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  addStagedPhotos(e.dataTransfer.files);
                }}
                className={`flex flex-col items-center gap-2 rounded-xl border-2 border-dashed p-5 text-center transition-colors ${
                  dragActive ? "border-forest bg-sage/40" : "border-line bg-white"
                }`}
              >
                <ImagePlus className="size-6 text-forest/70" aria-hidden />
                <p className="text-xs text-muted">Drag product photos here, browse your device, or take a photo</p>
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="size-3.5" aria-hidden /> Choose photos
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => cameraInputRef.current?.click()}
                  >
                    <Camera className="size-3.5" aria-hidden /> Take photo
                  </Button>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  aria-label="Upload product photos"
                  className="sr-only"
                  onChange={(e) => {
                    if (e.target.files) addStagedPhotos(e.target.files);
                    e.target.value = "";
                  }}
                />
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  aria-label="Take product photo with camera"
                  className="sr-only"
                  onChange={(e) => {
                    if (e.target.files) addStagedPhotos(e.target.files);
                    e.target.value = "";
                  }}
                />
              </div>

              {pendingPhotos.length > 0 && (
                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
                  {pendingPhotos.map((photo) => (
                    <div
                      key={photo.id}
                      className={`relative overflow-hidden rounded-xl border-2 bg-white ${
                        photo.isPrimary ? "border-forest" : "border-line"
                      }`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={photo.previewUrl} alt="Product upload preview" className="aspect-square w-full object-cover" />
                      <div className="flex items-center justify-between bg-white/95 px-1.5 py-1 text-[10px]">
                        <button
                          type="button"
                          onClick={() => setPrimaryStagedPhoto(photo.id)}
                          className={`inline-flex items-center gap-0.5 font-medium ${
                            photo.isPrimary ? "text-forest" : "text-muted hover:text-charcoal"
                          }`}
                        >
                          <Star className={`size-3 ${photo.isPrimary ? "fill-forest" : ""}`} aria-hidden />
                          {photo.isPrimary ? "Main" : "Set main"}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeStagedPhoto(photo.id)}
                          aria-label="Remove photo"
                          className="text-danger hover:opacity-80"
                        >
                          <X className="size-3.5" aria-hidden />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Section 3: Pricing */}
            <div className="space-y-3 rounded-xl border border-line bg-ivory/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-forest">3. Pricing &amp; stock defaults</h4>
                {canSeeCost && previewSell > 0 && (
                  <Badge tone={previewProfit >= 0 ? "good" : "bad"}>
                    Est. profit: {currency} {previewProfit.toLocaleString()} ({previewMargin}% margin)
                  </Badge>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-4">
                {canSeeCost && (
                  <Field label={`Buying price (${currency}) *`}>
                    {(p) => (
                      <Input
                        {...p}
                        type="number"
                        min={0}
                        step="0.01"
                        value={baseCostPrice}
                        onChange={(e) => setBaseCostPrice(e.target.value)}
                        placeholder="0.00"
                        required
                      />
                    )}
                  </Field>
                )}
                <Field label={`Selling price (${currency}) *`}>
                  {(p) => (
                    <Input
                      {...p}
                      type="number"
                      min={0}
                      step="0.01"
                      value={baseSellingPrice}
                      onChange={(e) => setBaseSellingPrice(e.target.value)}
                      placeholder="0.00"
                      required
                    />
                  )}
                </Field>
                <Field label={`Promo price (${currency})`}>
                  {(p) => (
                    <Input
                      {...p}
                      type="number"
                      min={0}
                      step="0.01"
                      value={basePromoPrice}
                      onChange={(e) => setBasePromoPrice(e.target.value)}
                      placeholder="Optional"
                    />
                  )}
                </Field>
                <Field label="Low-stock alert at">
                  {(p) => (
                    <Input
                      {...p}
                      type="number"
                      min={0}
                      value={baseReorderPoint}
                      onChange={(e) => setBaseReorderPoint(e.target.value)}
                    />
                  )}
                </Field>
              </div>
            </div>

            {/* Section 4: Flexible Variants & Opening Stock */}
            <div className="space-y-3 rounded-xl border border-line bg-ivory/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-forest">4. Variants &amp; opening stock</h4>
                <div className="inline-flex rounded-full border border-line bg-white p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setVariantMode("simple")}
                    className={`rounded-full px-3 py-1 font-medium ${
                      variantMode === "simple" ? "bg-forest text-ivory" : "text-muted"
                    }`}
                  >
                    Single item
                  </button>
                  <button
                    type="button"
                    onClick={() => setVariantMode("matrix")}
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-medium ${
                      variantMode === "matrix" ? "bg-forest text-ivory" : "text-muted"
                    }`}
                  >
                    <Layers className="size-3.5" aria-hidden /> Size &amp; colour matrix
                  </button>
                </div>
              </div>

              {variantMode === "simple" ? (
                <div className="grid gap-3 sm:grid-cols-4">
                  <Field label="SKU *">
                    {(p) => (
                      <div className="flex gap-1.5">
                        <Input
                          {...p}
                          value={simpleSku}
                          onChange={(e) => setSimpleSku(e.target.value)}
                          placeholder="e.g. SHIRT-IVR-M"
                          required
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            setSimpleSku(`${makeSkuToken(prodName, "ITEM")}-${Math.floor(100 + Math.random() * 900)}`)
                          }
                        >
                          Auto
                        </Button>
                      </div>
                    )}
                  </Field>
                  <Field label="Barcode">
                    {(p) => (
                      <div className="flex gap-1.5">
                        <Input
                          {...p}
                          value={simpleBarcode}
                          onChange={(e) => setSimpleBarcode(e.target.value)}
                          placeholder="Scan or auto"
                        />
                        <Button type="button" variant="outline" size="sm" onClick={() => setSimpleBarcode(generateInternalBarcode())}>
                          Gen
                        </Button>
                      </div>
                    )}
                  </Field>
                  <Field label="Variant label">
                    {(p) => (
                      <Input
                        {...p}
                        value={simpleVariantLabel}
                        onChange={(e) => setSimpleVariantLabel(e.target.value)}
                        placeholder="Standard"
                      />
                    )}
                  </Field>
                  <Field label="Opening stock *">
                    {(p) => (
                      <Input
                        {...p}
                        type="number"
                        min={0}
                        value={baseOpeningStock}
                        onChange={(e) => setBaseOpeningStock(e.target.value)}
                        required
                      />
                    )}
                  </Field>
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <p className="mb-1.5 text-xs font-medium text-charcoal">Sizes</p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {CLOTHING_SIZE_PRESETS.map((sz) => {
                        const active = selectedSizes.includes(sz);
                        return (
                          <button
                            key={sz}
                            type="button"
                            onClick={() =>
                              setSelectedSizes((prev) =>
                                prev.includes(sz) ? prev.filter((x) => x !== sz) : [...prev, sz],
                              )
                            }
                            className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                              active ? "border-forest bg-forest text-ivory" : "border-line bg-white text-charcoal"
                            }`}
                          >
                            {sz}
                          </button>
                        );
                      })}
                      <div className="flex items-center gap-1">
                        <Input
                          value={customSizeInput}
                          onChange={(e) => setCustomSizeInput(e.target.value)}
                          placeholder="Custom (e.g. 32, 250ml)"
                          className="h-7 w-36 text-xs"
                          aria-label="Custom size or option"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const val = customSizeInput.trim();
                            if (val && !selectedSizes.includes(val)) {
                              setSelectedSizes((prev) => [...prev, val]);
                              setCustomSizeInput("");
                            }
                          }}
                        >
                          Add
                        </Button>
                      </div>
                    </div>
                  </div>

                  <div>
                    <p className="mb-1.5 text-xs font-medium text-charcoal">Colours</p>
                    <div className="flex flex-wrap gap-1.5">
                      {COLOUR_SWATCH_PRESETS.map((c) => {
                        const active = selectedColours.includes(c.name);
                        return (
                          <button
                            key={c.name}
                            type="button"
                            onClick={() =>
                              setSelectedColours((prev) =>
                                prev.includes(c.name) ? prev.filter((x) => x !== c.name) : [...prev, c.name],
                              )
                            }
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${
                              active ? "border-forest bg-forest text-ivory" : "border-line bg-white text-charcoal"
                            }`}
                          >
                            <span
                              className="size-3 rounded-full border border-charcoal/20"
                              style={{ backgroundColor: c.hex }}
                              aria-hidden
                            />
                            {c.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-end gap-3">
                    <Field label="Opening stock per variant">
                      {(p) => (
                        <Input
                          {...p}
                          type="number"
                          min={0}
                          value={baseOpeningStock}
                          onChange={(e) => setBaseOpeningStock(e.target.value)}
                          className="w-32"
                        />
                      )}
                    </Field>
                    <Button type="button" variant="outline" size="sm" onClick={generateMatrix}>
                      <Layers className="size-3.5" aria-hidden /> Generate variants ({Math.max(1, selectedSizes.length) * Math.max(1, selectedColours.length)})
                    </Button>
                  </div>

                  {matrixRows.length > 0 && (
                    <div className="overflow-x-auto rounded-xl border border-line bg-white">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-line bg-ivory/70 text-[11px] uppercase text-muted">
                          <tr>
                            <th className="px-2.5 py-2">Variant</th>
                            <th className="px-2.5 py-2">SKU</th>
                            {canSeeCost && <th className="px-2.5 py-2">Buying</th>}
                            <th className="px-2.5 py-2">Selling</th>
                            <th className="px-2.5 py-2">Stock</th>
                            <th className="px-2 py-2" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {matrixRows.map((row) => (
                            <tr key={row.id}>
                              <td className="px-2.5 py-1.5 font-medium text-charcoal">{row.name}</td>
                              <td className="px-2.5 py-1.5">
                                <Input
                                  value={row.sku}
                                  onChange={(e) =>
                                    setMatrixRows((prev) =>
                                      prev.map((r) => (r.id === row.id ? { ...r, sku: e.target.value } : r)),
                                    )
                                  }
                                  className="h-8 font-mono text-xs"
                                />
                              </td>
                              {canSeeCost && (
                                <td className="px-2.5 py-1.5">
                                  <Input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    value={row.costPrice}
                                    onChange={(e) =>
                                      setMatrixRows((prev) =>
                                        prev.map((r) => (r.id === row.id ? { ...r, costPrice: e.target.value } : r)),
                                      )
                                    }
                                    className="h-8 w-24 text-xs"
                                  />
                                </td>
                              )}
                              <td className="px-2.5 py-1.5">
                                <Input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={row.sellingPrice}
                                  onChange={(e) =>
                                    setMatrixRows((prev) =>
                                      prev.map((r) => (r.id === row.id ? { ...r, sellingPrice: e.target.value } : r)),
                                    )
                                  }
                                  className="h-8 w-24 text-xs"
                                />
                              </td>
                              <td className="px-2.5 py-1.5">
                                <Input
                                  type="number"
                                  min={0}
                                  value={row.initialStock}
                                  onChange={(e) =>
                                    setMatrixRows((prev) =>
                                      prev.map((r) => (r.id === row.id ? { ...r, initialStock: e.target.value } : r)),
                                    )
                                  }
                                  className="h-8 w-20 text-xs"
                                />
                              </td>
                              <td className="px-2 py-1.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => setMatrixRows((prev) => prev.filter((r) => r.id !== row.id))}
                                  aria-label={`Remove ${row.name}`}
                                  className="text-danger hover:opacity-75"
                                >
                                  <Trash2 className="size-3.5" aria-hidden />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Live Summary Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald/25 bg-sage/30 px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-semibold text-forest">{prodName.trim() || "New product"}</span>
                <span className="text-muted">{pendingPhotos.length} photo(s)</span>
                <span className="text-muted">{draftVariantCount} variant(s)</span>
                <span className="text-muted">{draftTotalStock} opening units</span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    resetProductForm();
                    setOpenProduct(false);
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" size="sm" disabled={saving}>
                  {saving ? "Saving..." : "Save product"}
                </Button>
              </div>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Product Detail, Photos & Restock Dialog */}
      <Dialog open={Boolean(activeProduct)} onOpenChange={(open) => !open && setActiveProductId(null)}>
        <DialogContent title={activeProduct?.name ?? "Product details"} className="max-h-[90vh] max-w-2xl overflow-y-auto">
          {activeProduct && (
            <div className="space-y-5">
              {/* Photos gallery */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-forest">
                    Product photos ({activeProduct.images.length}/{MAX_PHOTOS_PER_PRODUCT})
                  </h4>
                  {canManage && activeProduct.images.length < MAX_PHOTOS_PER_PRODUCT && (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={uploadingPhoto}
                        onClick={() => manageFileInputRef.current?.click()}
                      >
                        <ImagePlus className="size-3.5" aria-hidden /> {uploadingPhoto ? "Uploading..." : "Add photo"}
                      </Button>
                      <input
                        ref={manageFileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="sr-only"
                        aria-label="Add product photo"
                        onChange={(e) => {
                          void handleUploadManagePhoto(e.target.files);
                          e.target.value = "";
                        }}
                      />
                    </>
                  )}
                </div>

                {activeProduct.images.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-line bg-ivory/50 p-4 text-center text-xs text-muted">
                    No photos uploaded yet. Upload a clear product photo so cashiers recognize it instantly at checkout.
                  </p>
                ) : (
                  <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5">
                    {activeProduct.images.map((img) => (
                      <div
                        key={img.id}
                        className={`overflow-hidden rounded-xl border-2 bg-white ${
                          img.isPrimary ? "border-forest" : "border-line"
                        }`}
                      >
                        <TenantProductImage
                          src={img.url}
                          alt={img.altText ?? activeProduct.name}
                          className="aspect-square w-full object-cover"
                        />
                        {canManage && (
                          <div className="flex items-center justify-between px-1.5 py-1 text-[10px]">
                            <button
                              type="button"
                              onClick={() => void handleSetPrimaryPhoto(activeProduct.id, img.id)}
                              className={`inline-flex items-center gap-0.5 font-medium ${
                                img.isPrimary ? "text-forest" : "text-muted hover:text-charcoal"
                              }`}
                            >
                              <Star className={`size-3 ${img.isPrimary ? "fill-forest" : ""}`} aria-hidden />
                              {img.isPrimary ? "Main" : "Main"}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeletePhoto(activeProduct.id, img.id)}
                              aria-label="Delete photo"
                              className="text-danger hover:opacity-75"
                            >
                              <Trash2 className="size-3" aria-hidden />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Variants Table */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-forest">Variants &amp; stock</h4>
                <div className="overflow-x-auto rounded-xl border border-line">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-line bg-ivory/70 text-[11px] uppercase text-muted">
                      <tr>
                        <th className="px-3 py-2">Variant</th>
                        <th className="px-3 py-2">SKU</th>
                        {canSeeCost && <th className="px-3 py-2 text-right">Buying</th>}
                        <th className="px-3 py-2 text-right">Selling</th>
                        <th className="px-3 py-2 text-right">In stock</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {activeProduct.variants.map((v) => (
                        <tr key={v.id}>
                          <td className="px-3 py-2 font-medium text-charcoal">{v.name}</td>
                          <td className="px-3 py-2 font-mono text-forest">{v.sku}</td>
                          {canSeeCost && (
                            <td className="num px-3 py-2 text-right text-muted">
                              {v.costPrice !== undefined ? `${currency} ${v.costPrice.toLocaleString()}` : "—"}
                            </td>
                          )}
                          <td className="num px-3 py-2 text-right font-medium">
                            {currency} {v.sellingPrice.toLocaleString()}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <Badge tone={v.totalOnHand === 0 ? "bad" : v.isLowStock ? "warn" : "good"}>
                              {v.totalOnHand} {activeProduct.unit}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Quick Restock Existing Product */}
              {canReceiveStock && locations.length > 0 && (
                <form onSubmit={handleQuickRestock} className="space-y-3 rounded-xl border border-line bg-ivory/50 p-4">
                  <div className="flex items-center gap-2">
                    <PackagePlus className="size-4 text-forest" aria-hidden />
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-forest">Receive new stock</h4>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-4">
                    <Field label="Variant">
                      {(p) => (
                        <Select {...p} value={restockVariantId} onChange={(e) => setRestockVariantId(e.target.value)}>
                          {activeProduct.variants.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.name} ({v.sku})
                            </option>
                          ))}
                        </Select>
                      )}
                    </Field>
                    <Field label="Location">
                      {(p) => (
                        <Select {...p} value={restockLocationId} onChange={(e) => setRestockLocationId(e.target.value)}>
                          {locations.map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.name}
                            </option>
                          ))}
                        </Select>
                      )}
                    </Field>
                    <Field label="Quantity received">
                      {(p) => (
                        <Input
                          {...p}
                          type="number"
                          min={1}
                          value={restockQty}
                          onChange={(e) => setRestockQty(e.target.value)}
                          required
                        />
                      )}
                    </Field>
                    <Field label="Reference (optional)">
                      {(p) => (
                        <Input
                          {...p}
                          value={restockRef}
                          onChange={(e) => setRestockRef(e.target.value)}
                          placeholder="e.g. GRN-102"
                        />
                      )}
                    </Field>
                  </div>
                  <div className="flex justify-end">
                    <Button type="submit" variant="primary" size="sm" disabled={saving}>
                      {saving ? "Receiving..." : "Receive stock"}
                    </Button>
                  </div>
                </form>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* CSV Import with Template + Preview Confirmation */}
      <Dialog open={openImport} onOpenChange={setOpenImport}>
        <DialogContent title="Import products from CSV" className="max-w-2xl">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-ivory/70 p-3 text-xs">
              <span className="text-muted">Upload a spreadsheet or paste CSV rows below.</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => triggerCsvDownload(CSV_TEMPLATE, "velnora-product-template.csv")}
              >
                <Download className="size-3.5" aria-hidden /> Download template
              </Button>
            </div>

            {!csvPreviewStep ? (
              <>
                <textarea
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  rows={8}
                  aria-label="CSV product rows"
                  className="w-full rounded-xl border border-line bg-white p-3 font-mono text-xs focus:border-forest focus:outline-none"
                />
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setOpenImport(false)}>
                    Close
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={csvPreview.rows.length === 0}
                    onClick={() => setCsvPreviewStep(true)}
                  >
                    Preview {csvPreview.rows.length} row(s)
                  </Button>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-2">
                  <p className="text-xs font-medium text-charcoal">
                    Ready to import <strong>{csvPreview.rows.length}</strong> row(s). Review the sample below before confirming:
                  </p>
                  <div className="max-h-52 overflow-auto rounded-xl border border-line">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-line bg-ivory/70 text-[11px] text-muted">
                        <tr>
                          {csvPreview.headers.slice(0, 6).map((h) => (
                            <th key={h} className="px-2.5 py-2">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {csvPreview.rows.slice(0, 8).map((row, idx) => (
                          <tr key={idx}>
                            {row.slice(0, 6).map((cell, ci) => (
                              <td key={ci} className="px-2.5 py-1.5">{cell || "—"}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                {importResult && (
                  <div className="rounded-xl border border-emerald/25 bg-sage/40 p-3 text-xs">
                    <p className="flex items-center gap-1.5 font-semibold text-forest">
                      <Check className="size-4" aria-hidden />
                      Created {importResult.createdProducts} products, {importResult.createdVariants} variants, updated{" "}
                      {importResult.updatedVariants}.
                    </p>
                    {importResult.errors.length > 0 && (
                      <ul className="mt-1 list-disc pl-4 text-danger">
                        {importResult.errors.slice(0, 5).map((e, i) => (
                          <li key={i}>
                            Row {e.row}: {e.message}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setCsvPreviewStep(false)}>
                    Back to edit
                  </Button>
                  <Button type="button" variant="primary" size="sm" disabled={saving} onClick={() => void handleImportCsv()}>
                    {saving ? "Importing..." : "Confirm import"}
                  </Button>
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
