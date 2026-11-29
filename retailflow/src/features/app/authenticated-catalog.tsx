"use client";

import { useCallback, useEffect, useState } from "react";
import { Barcode, Download, FolderPlus, Package, Plus, Search, Upload } from "lucide-react";
import { Badge, Field, Input, Panel, Select } from "@/components/ui/kit";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api-client";
import { useAuth } from "@/features/auth/auth-context";
import { Kpi } from "./common";
import {
  catalogApi,
  triggerCsvDownload,
  type CategoryRecord,
  type CsvImportResult,
  type ProductRecord,
  type SupplierRecord,
} from "./catalog-api";

export function AuthenticatedProductsView() {
  const { session, hasPermission } = useAuth();
  const canManage = hasPermission("catalog.manage");

  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [loading, setLoading] = useState(true);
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

  const [catName, setCatName] = useState("");
  const [catDesc, setCatDesc] = useState("");

  const [prodName, setProdName] = useState("");
  const [prodCatId, setProdCatId] = useState("");
  const [prodSupId, setProdSupId] = useState("");
  const [prodBrand, setProdBrand] = useState("");
  const [sku, setSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const [variantName, setVariantName] = useState("Standard");
  const [costPrice, setCostPrice] = useState("0");
  const [sellingPrice, setSellingPrice] = useState("0");
  const [reorderPoint, setReorderPoint] = useState("5");
  const [initialStock, setInitialStock] = useState("0");

  const [csvText, setCsvText] = useState(
    "product_name,category,sku,barcode,variant_name,cost_price,selling_price,reorder_point,opening_stock\n",
  );
  const [importResult, setImportResult] = useState<CsvImportResult | null>(null);

  const tenantId = session?.activeTenant.id;
  const loadAll = useCallback(async (q: string, catId: string) => {
    setLoading(true);
    try {
      const [p, c, s] = await Promise.all([
        catalogApi.listProducts({ search: q.trim() || undefined, categoryId: catId || undefined }),
        catalogApi.listCategories(),
        catalogApi.listSuppliers(),
      ]);
      setProducts(p);
      setCategories(c);
      setSuppliers(s);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Failed to load catalog", "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tenantId) void loadAll("", "");
  }, [tenantId, loadAll]);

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
      toast(err instanceof ApiError ? err.message : "Code not found", "error");
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    setSaving(true);
    try {
      await catalogApi.createCategory({ name: catName.trim(), description: catDesc.trim() || undefined });
      toast(`Category "${catName.trim()}" created`, "success");
      setCatName("");
      setCatDesc("");
      setOpenCategory(false);
      await loadAll(search, categoryFilter);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not create category", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prodName.trim() || !sku.trim()) return;
    setSaving(true);
    try {
      await catalogApi.createProduct({
        name: prodName.trim(),
        ...(prodCatId ? { categoryId: prodCatId } : {}),
        ...(prodSupId ? { supplierId: prodSupId } : {}),
        ...(prodBrand.trim() ? { brand: prodBrand.trim() } : {}),
        variants: [
          {
            sku: sku.trim(),
            ...(barcode.trim() ? { barcode: barcode.trim() } : {}),
            name: variantName.trim() || "Standard",
            costPrice: Number(costPrice) || 0,
            sellingPrice: Number(sellingPrice) || 0,
            reorderPoint: Number(reorderPoint) || 5,
            initialStock: Number(initialStock) || 0,
          },
        ],
      });
      toast(`Product "${prodName.trim()}" created`, "success");
      setProdName("");
      setProdBrand("");
      setSku("");
      setBarcode("");
      setVariantName("Standard");
      setCostPrice("0");
      setSellingPrice("0");
      setReorderPoint("5");
      setInitialStock("0");
      setOpenProduct(false);
      await loadAll(search, categoryFilter);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "Could not create product", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = async () => {
    try {
      const csv = await catalogApi.exportProductsCsv();
      triggerCsvDownload(csv, `velnora-products-${session?.activeTenant.slug ?? "catalog"}.csv`);
      toast("Catalog CSV exported", "success");
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "CSV export failed", "error");
    }
  };

  const handleImportCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await catalogApi.importProductsCsv(csvText);
      setImportResult(res);
      toast(`Imported ${res.createdProducts} products / ${res.createdVariants} SKUs`, "success");
      await loadAll(search, categoryFilter);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : "CSV import failed", "error");
    } finally {
      setSaving(false);
    }
  };

  if (!session) return null;

  const currency = session.activeTenant.currency;
  const totalVariants = products.reduce((s, p) => s + p.variants.length, 0);
  const lowStockVariants = products.reduce((s, p) => s + p.variants.filter((v) => v.isLowStock).length, 0);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Products" value={products.length} sub="Live tenant catalog" />
        <Kpi label="Active SKUs / variants" value={totalVariants} sub="Unique SKU & barcode index" />
        <Kpi label="Categories" value={categories.length} sub="Tenant-scoped hierarchy" />
        <Kpi
          label="Low-stock SKUs"
          value={lowStockVariants}
          sub="At or below reorder point"
          tone={lowStockVariants > 0 ? "bad" : "good"}
        />
      </div>

      <Panel title="SKU & barcode lookup">
        <div className="flex flex-wrap items-center gap-3 p-4">
          <form onSubmit={handleLookup} className="flex min-w-[240px] flex-1 items-center gap-2">
            <div className="relative flex-1">
              <Barcode className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
              <Input
                value={scanCode}
                onChange={(e) => setScanCode(e.target.value)}
                placeholder="Scan barcode or enter exact SKU (e.g. LL-SHIRT-IVR-M)"
                className="pl-9"
                aria-label="SKU or barcode lookup"
              />
            </div>
            <Button type="submit" variant="outline" size="sm">
              Lookup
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
                  className="w-52 pl-9 text-xs"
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
                className="w-40 text-xs"
              >
                <option value="">All categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </form>
            <Button variant="outline" size="sm" onClick={() => void handleExportCsv()}>
              <Download className="size-3.5" aria-hidden /> Export CSV
            </Button>
            {canManage && (
              <>
                <Button variant="outline" size="sm" onClick={() => setOpenImport(true)}>
                  <Upload className="size-3.5" aria-hidden /> Import CSV
                </Button>
                <Button variant="outline" size="sm" onClick={() => setOpenCategory(true)}>
                  <FolderPlus className="size-3.5" aria-hidden /> Category
                </Button>
                <Button variant="primary" size="sm" onClick={() => setOpenProduct(true)}>
                  <Plus className="size-4" aria-hidden /> New product
                </Button>
              </>
            )}
          </div>
        }
      >
        {loading ? (
          <div className="p-8 text-center text-sm text-muted">Loading catalog from PostgreSQL...</div>
        ) : products.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-sage text-forest">
              <Package className="size-5" aria-hidden />
            </span>
            <h3 className="font-display text-xl">No products in this workspace yet</h3>
            <p className="max-w-md text-sm text-muted">
              Create your first real product with SKU, barcode, pricing, and opening stock, or import a CSV spreadsheet into{" "}
              <strong className="text-charcoal">{session.activeTenant.name}</strong>.
            </p>
            {canManage && (
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" size="sm" onClick={() => setOpenProduct(true)}>
                  <Plus className="size-4" aria-hidden /> Create first product
                </Button>
                <Button variant="outline" size="sm" onClick={() => setOpenImport(true)}>
                  <Upload className="size-3.5" aria-hidden /> Import CSV
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-ivory/70 text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Category / Supplier</th>
                  <th className="px-4 py-3">SKU &amp; Variant</th>
                  <th className="px-4 py-3 text-right">Cost</th>
                  <th className="px-4 py-3 text-right">Selling</th>
                  <th className="px-4 py-3 text-right">On hand</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {products.flatMap((p) =>
                  p.variants.map((v) => (
                    <tr key={v.id} className="hover:bg-ivory/50">
                      <td className="px-4 py-3">
                        <p className="font-medium text-charcoal">{p.name}</p>
                        {p.brand && <p className="text-xs text-muted">{p.brand}</p>}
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
                      <td className="num px-4 py-3 text-right text-xs text-muted">
                        {currency} {v.costPrice.toLocaleString()}
                      </td>
                      <td className="num px-4 py-3 text-right font-medium">
                        {currency} {v.sellingPrice.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Badge tone={v.totalOnHand === 0 ? "bad" : v.isLowStock ? "warn" : "good"}>
                          {v.totalOnHand} {p.unit}
                        </Badge>
                      </td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Dialog open={openCategory} onOpenChange={setOpenCategory}>
        <DialogContent title="Create product category">
          <form onSubmit={handleCreateCategory} className="space-y-4">
            <Field label="Category name *">
              {(p) => <Input {...p} value={catName} onChange={(e) => setCatName(e.target.value)} placeholder="e.g. Linen Shirts" required />}
            </Field>
            <Field label="Description">
              {(p) => <Input {...p} value={catDesc} onChange={(e) => setCatDesc(e.target.value)} placeholder="Optional notes" />}
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setOpenCategory(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={saving}>
                {saving ? "Creating..." : "Create category"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={openProduct} onOpenChange={setOpenProduct}>
        <DialogContent title="Create product & initial SKU">
          <form onSubmit={handleCreateProduct} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Product name *">
                {(p) => <Input {...p} value={prodName} onChange={(e) => setProdName(e.target.value)} placeholder="e.g. Ceylon Linen Shirt" required />}
              </Field>
              <Field label="Brand">
                {(p) => <Input {...p} value={prodBrand} onChange={(e) => setProdBrand(e.target.value)} placeholder="Optional brand" />}
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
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
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="SKU *">
                {(p) => <Input {...p} value={sku} onChange={(e) => setSku(e.target.value)} placeholder="e.g. SW-SHIRT-M" required />}
              </Field>
              <Field label="Barcode">
                {(p) => <Input {...p} value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="Optional EAN/UPC" />}
              </Field>
              <Field label="Variant label *">
                {(p) => <Input {...p} value={variantName} onChange={(e) => setVariantName(e.target.value)} placeholder="Ivory / Medium" required />}
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label={`Cost (${currency})`}>
                {(p) => <Input {...p} type="number" min={0} step="0.01" value={costPrice} onChange={(e) => setCostPrice(e.target.value)} required />}
              </Field>
              <Field label={`Price (${currency})`}>
                {(p) => <Input {...p} type="number" min={0} step="0.01" value={sellingPrice} onChange={(e) => setSellingPrice(e.target.value)} required />}
              </Field>
              <Field label="Reorder point">
                {(p) => <Input {...p} type="number" min={0} value={reorderPoint} onChange={(e) => setReorderPoint(e.target.value)} />}
              </Field>
              <Field label="Opening stock">
                {(p) => <Input {...p} type="number" min={0} value={initialStock} onChange={(e) => setInitialStock(e.target.value)} />}
              </Field>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setOpenProduct(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={saving}>
                {saving ? "Saving..." : "Create product"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={openImport} onOpenChange={setOpenImport}>
        <DialogContent title="Import products from CSV">
          <form onSubmit={handleImportCsv} className="space-y-4">
            <p className="text-xs text-muted">
              Required columns: <code className="font-mono">product_name, sku, selling_price</code>. Optional:{" "}
              <code className="font-mono">category, supplier_code, barcode, variant_name, cost_price, reorder_point, opening_stock</code>.
            </p>
            <textarea
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              rows={7}
              className="w-full rounded-xl border border-line bg-white p-3 font-mono text-xs focus:border-emerald focus:outline-none"
              aria-label="CSV content"
            />
            {importResult && (
              <div className="rounded-xl border border-line bg-ivory p-3 text-xs">
                <p className="font-semibold text-forest">
                  Processed {importResult.totalRows} rows: {importResult.createdProducts} products created,{" "}
                  {importResult.createdVariants} SKUs created, {importResult.updatedVariants} updated.
                </p>
                {importResult.errors.length > 0 && (
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-danger">
                    {importResult.errors.map((er, i) => (
                      <li key={i}>
                        Row {er.row}: {er.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setOpenImport(false)}>
                Close
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={saving}>
                {saving ? "Importing..." : "Run CSV import"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
