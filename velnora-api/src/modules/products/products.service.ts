import { randomBytes, randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { parseCsv, serializeCsv, slugifyText } from "../../common/utils/csv.util";
import { TenantDbService } from "../../database/tenant-db.service";
import { AuditService } from "../auth/services/audit.service";
import type { AuthContext } from "../auth/auth.types";
import {
  CreateCategoryDto,
  CreateProductDto,
  CreateVariantInputDto,
  ImportProductsCsvDto,
  ListProductsQueryDto,
  UpdateCategoryDto,
  UpdateProductDto,
  UpdateVariantDto,
} from "./dto/products.dto";

@Injectable()
export class ProductsService {
  constructor(
    private readonly tenantDb: TenantDbService,
    private readonly audit: AuditService,
  ) {}

  /* ---------------------------------------------------------------- Categories */
  async listCategories(auth: AuthContext) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const categories = await tx.productCategory.findMany({
        where: { tenantId: auth.tenantId, isActive: true },
        include: { _count: { select: { products: true } } },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      });
      return categories.map((c) => ({
        id: c.id,
        parentId: c.parentId,
        name: c.name,
        slug: c.slug,
        description: c.description,
        sortOrder: c.sortOrder,
        isActive: c.isActive,
        productCount: c._count.products,
      }));
    });
  }

  async createCategory(auth: AuthContext, dto: CreateCategoryDto, requestId?: string) {
    const baseSlug = slugifyText(dto.name, "category");
    try {
      return await this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
        if (dto.parentId) {
          const parent = await tx.productCategory.findFirst({
            where: { id: dto.parentId, tenantId: auth.tenantId },
          });
          if (!parent) throw new NotFoundException("Parent category not found");
        }

        const existingSlug = await tx.productCategory.findUnique({
          where: { tenantId_slug: { tenantId: auth.tenantId, slug: baseSlug } },
        });
        const slug = existingSlug ? `${baseSlug}-${randomBytes(2).toString("hex")}` : baseSlug;

        const created = await tx.productCategory.create({
          data: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            parentId: dto.parentId ?? null,
            name: dto.name,
            slug,
            description: dto.description?.trim() || null,
            sortOrder: dto.sortOrder ?? 0,
          },
        });

        await this.audit.recordInTx(tx, {
          tenantId: auth.tenantId,
          actorUserId: auth.userId,
          action: "category.created",
          resourceType: "product_category",
          resourceId: created.id,
          requestId,
          metadata: { name: created.name, slug: created.slug },
        });

        return created;
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        throw new ConflictException("Category slug already exists in this business");
      }
      throw err;
    }
  }

  async updateCategory(auth: AuthContext, id: string, dto: UpdateCategoryDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const existing = await tx.productCategory.findFirst({ where: { id, tenantId: auth.tenantId } });
      if (!existing) throw new NotFoundException("Category not found");

      if (dto.parentId === id) {
        throw new BadRequestException("A category cannot be its own parent");
      }
      if (dto.parentId) {
        const parent = await tx.productCategory.findFirst({
          where: { id: dto.parentId, tenantId: auth.tenantId },
        });
        if (!parent) throw new NotFoundException("Parent category not found");
      }

      const updated = await tx.productCategory.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.description !== undefined ? { description: dto.description.trim() || null } : {}),
          ...(dto.parentId !== undefined ? { parentId: dto.parentId } : {}),
          ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "category.updated",
        resourceType: "product_category",
        resourceId: id,
        requestId,
        metadata: { fields: Object.keys(dto) },
      });

      return updated;
    });
  }

  async deleteCategory(auth: AuthContext, id: string, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const existing = await tx.productCategory.findFirst({
        where: { id, tenantId: auth.tenantId },
        include: { _count: { select: { products: true, children: true } } },
      });
      if (!existing) throw new NotFoundException("Category not found");
      if (existing._count.products > 0 || existing._count.children > 0) {
        await tx.productCategory.update({ where: { id }, data: { isActive: false } });
        return { id, archived: true };
      }
      await tx.productCategory.delete({ where: { id } });
      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "category.deleted",
        resourceType: "product_category",
        resourceId: id,
        requestId,
      });
      return { id, deleted: true };
    });
  }

  /* --------------------------------------------------------- Products & SKUs */
  async listProducts(auth: AuthContext, query: ListProductsQueryDto) {
    const canSeeCost = auth.permissions.includes("reports.profit");
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const search = query.search?.trim();
      const products = await tx.product.findMany({
        where: {
          tenantId: auth.tenantId,
          ...(query.status ? { status: query.status } : { status: { not: "ARCHIVED" } }),
          ...(query.categoryId ? { categoryId: query.categoryId } : {}),
          ...(query.supplierId ? { supplierId: query.supplierId } : {}),
          ...(search
            ? {
                OR: [
                  { name: { contains: search, mode: "insensitive" } },
                  { brand: { contains: search, mode: "insensitive" } },
                  {
                    variants: {
                      some: {
                        OR: [
                          { sku: { contains: search, mode: "insensitive" } },
                          { barcode: { contains: search, mode: "insensitive" } },
                          { name: { contains: search, mode: "insensitive" } },
                        ],
                      },
                    },
                  },
                ],
              }
            : {}),
        },
        include: {
          category: { select: { id: true, name: true, slug: true } },
          supplier: { select: { id: true, code: true, name: true } },
          images: {
            orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
            select: {
              id: true,
              variantId: true,
              altText: true,
              isPrimary: true,
              sortOrder: true,
              width: true,
              height: true,
            },
          },
          variants: {
            where: { isActive: true },
            include: {
              inventoryBalances: {
                select: { locationId: true, onHand: true, reserved: true },
              },
            },
            orderBy: { sku: "asc" },
          },
        },
        orderBy: [{ updatedAt: "desc" }],
        take: query.limit ?? 100,
      });

      return products.map((p) => {
        const images = p.images.map((img) => ({
          ...img,
          url: `/api/v1/media/products/${img.id}`,
        }));
        const variants = p.variants.map((v) => {
          const onHand = v.inventoryBalances.reduce((sum, b) => sum + b.onHand, 0);
          const reserved = v.inventoryBalances.reduce((sum, b) => sum + b.reserved, 0);
          return {
            id: v.id,
            sku: v.sku,
            barcode: v.barcode,
            name: v.name,
            optionValues: v.optionValues,
            ...(canSeeCost ? { costPrice: Number(v.costPrice) } : {}),
            sellingPrice: Number(v.sellingPrice),
            compareAtPrice: v.compareAtPrice !== null ? Number(v.compareAtPrice) : null,
            promotionalPrice: v.promotionalPrice !== null ? Number(v.promotionalPrice) : null,
            wholesalePrice: v.wholesalePrice !== null ? Number(v.wholesalePrice) : null,
            reorderPoint: v.reorderPoint,
            reorderQuantity: v.reorderQuantity,
            isActive: v.isActive,
            totalOnHand: onHand,
            totalAvailable: Math.max(onHand - reserved, 0),
            isLowStock: p.trackInventory && onHand <= v.reorderPoint,
          };
        });
        return {
          id: p.id,
          name: p.name,
          slug: p.slug,
          description: p.description,
          brand: p.brand,
          unit: p.unit,
          status: p.status,
          taxRateOverride: p.taxRateOverride !== null ? Number(p.taxRateOverride) : null,
          trackInventory: p.trackInventory,
          category: p.category,
          supplier: p.supplier,
          images,
          primaryImageUrl: images[0]?.url ?? null,
          variants,
          totalOnHand: variants.reduce((sum, v) => sum + v.totalOnHand, 0),
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
        };
      });
    });
  }

  async getProduct(auth: AuthContext, id: string) {
    const canSeeCost = auth.permissions.includes("reports.profit");
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const p = await tx.product.findFirst({
        where: { id, tenantId: auth.tenantId },
        include: {
          category: { select: { id: true, name: true, slug: true } },
          supplier: { select: { id: true, code: true, name: true } },
          images: {
            orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
            select: {
              id: true,
              variantId: true,
              altText: true,
              isPrimary: true,
              sortOrder: true,
              width: true,
              height: true,
            },
          },
          variants: {
            include: {
              inventoryBalances: {
                include: { location: { select: { id: true, code: true, name: true } } },
              },
            },
            orderBy: { sku: "asc" },
          },
        },
      });
      if (!p) throw new NotFoundException("Product not found");
      const images = p.images.map((img) => ({
        ...img,
        url: `/api/v1/media/products/${img.id}`,
      }));
      return {
        ...p,
        images,
        primaryImageUrl: images[0]?.url ?? null,
        taxRateOverride: p.taxRateOverride !== null ? Number(p.taxRateOverride) : null,
        variants: p.variants.map((v) => {
          const { costPrice: rawCost, ...rest } = v;
          return {
            ...rest,
            ...(canSeeCost ? { costPrice: Number(rawCost) } : {}),
            sellingPrice: Number(v.sellingPrice),
            compareAtPrice: v.compareAtPrice !== null ? Number(v.compareAtPrice) : null,
            promotionalPrice: v.promotionalPrice !== null ? Number(v.promotionalPrice) : null,
            wholesalePrice: v.wholesalePrice !== null ? Number(v.wholesalePrice) : null,
          };
        }),
      };
    });
  }

  async lookupByCode(auth: AuthContext, code: string) {
    const trimmed = code.trim();
    if (!trimmed) throw new BadRequestException("Lookup code is required");
    const canSeeCost = auth.permissions.includes("reports.profit");

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const variant = await tx.productVariant.findFirst({
        where: {
          tenantId: auth.tenantId,
          isActive: true,
          OR: [{ sku: { equals: trimmed, mode: "insensitive" } }, { barcode: trimmed }],
        },
        include: {
          product: {
            select: { id: true, name: true, status: true, unit: true, trackInventory: true },
          },
          inventoryBalances: {
            include: { location: { select: { id: true, code: true, name: true } } },
          },
        },
      });
      if (!variant) throw new NotFoundException(`No product found for "${trimmed}"`);

      return {
        id: variant.id,
        sku: variant.sku,
        barcode: variant.barcode,
        name: variant.name,
        ...(canSeeCost ? { costPrice: Number(variant.costPrice) } : {}),
        sellingPrice: Number(variant.sellingPrice),
        reorderPoint: variant.reorderPoint,
        product: variant.product,
        balances: variant.inventoryBalances.map((b) => ({
          locationId: b.locationId,
          locationCode: b.location.code,
          locationName: b.location.name,
          onHand: b.onHand,
          available: Math.max(b.onHand - b.reserved, 0),
        })),
      };
    });
  }

  async createProduct(auth: AuthContext, dto: CreateProductDto, requestId?: string) {
    const baseSlug = slugifyText(dto.name, "product");
    try {
      return await this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
        if (dto.categoryId) {
          const cat = await tx.productCategory.findFirst({ where: { id: dto.categoryId, tenantId: auth.tenantId } });
          if (!cat) throw new NotFoundException("Category not found");
        }
        if (dto.supplierId) {
          const sup = await tx.supplier.findFirst({ where: { id: dto.supplierId, tenantId: auth.tenantId } });
          if (!sup) throw new NotFoundException("Supplier not found");
        }

        const existingSlug = await tx.product.findUnique({
          where: { tenantId_slug: { tenantId: auth.tenantId, slug: baseSlug } },
        });
        const slug = existingSlug ? `${baseSlug}-${randomBytes(2).toString("hex")}` : baseSlug;

        const product = await tx.product.create({
          data: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            categoryId: dto.categoryId ?? null,
            supplierId: dto.supplierId ?? null,
            name: dto.name,
            slug,
            description: dto.description?.trim() || null,
            brand: dto.brand?.trim() || null,
            unit: dto.unit?.trim() || "pcs",
            status: dto.status ?? "ACTIVE",
            taxRateOverride: dto.taxRateOverride ?? null,
            trackInventory: dto.trackInventory ?? true,
          },
        });

        let defaultLoc = await tx.inventoryLocation.findFirst({
          where: { tenantId: auth.tenantId, isDefault: true, isActive: true },
        });
        if (!defaultLoc) {
          defaultLoc = await tx.inventoryLocation.findFirst({
            where: { tenantId: auth.tenantId, isActive: true },
          });
        }

        const createdVariants = [];
        for (const v of dto.variants) {
          const variant = await tx.productVariant.create({
            data: {
              id: randomUUID(),
              tenantId: auth.tenantId,
              productId: product.id,
              sku: v.sku,
              barcode: v.barcode ?? null,
              name: v.name,
              optionValues: v.optionValues ?? {},
              costPrice: v.costPrice,
              sellingPrice: v.sellingPrice,
              compareAtPrice: v.compareAtPrice ?? null,
              promotionalPrice: v.promotionalPrice ?? null,
              wholesalePrice: v.wholesalePrice ?? null,
              reorderPoint: v.reorderPoint ?? 5,
              reorderQuantity: v.reorderQuantity ?? 20,
            },
          });

          if (defaultLoc) {
            const initialQty = v.initialStock ?? 0;
            await tx.inventoryBalance.create({
              data: {
                id: randomUUID(),
                tenantId: auth.tenantId,
                variantId: variant.id,
                locationId: defaultLoc.id,
                onHand: initialQty,
                reserved: 0,
              },
            });

            if (initialQty > 0) {
              await tx.stockMovement.create({
                data: {
                  id: randomUUID(),
                  tenantId: auth.tenantId,
                  variantId: variant.id,
                  locationId: defaultLoc.id,
                  supplierId: dto.supplierId ?? null,
                  movementType: "OPENING_BALANCE",
                  quantityDelta: initialQty,
                  balanceAfter: initialQty,
                  unitCost: v.costPrice,
                  referenceType: "product_create",
                  referenceId: product.id,
                  reason: "Opening balance on product creation",
                  actorUserId: auth.userId,
                },
              });
            }
          }

          createdVariants.push({
            ...variant,
            costPrice: Number(variant.costPrice),
            sellingPrice: Number(variant.sellingPrice),
          });
        }

        await this.audit.recordInTx(tx, {
          tenantId: auth.tenantId,
          actorUserId: auth.userId,
          action: "product.created",
          resourceType: "product",
          resourceId: product.id,
          requestId,
          metadata: { name: product.name, variantCount: createdVariants.length },
        });

        return { ...product, variants: createdVariants };
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        throw new ConflictException("Duplicate SKU, barcode, or product slug inside this business");
      }
      throw err;
    }
  }

  async updateProduct(auth: AuthContext, id: string, dto: UpdateProductDto, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const existing = await tx.product.findFirst({ where: { id, tenantId: auth.tenantId } });
      if (!existing) throw new NotFoundException("Product not found");

      if (dto.categoryId) {
        const cat = await tx.productCategory.findFirst({ where: { id: dto.categoryId, tenantId: auth.tenantId } });
        if (!cat) throw new NotFoundException("Category not found");
      }
      if (dto.supplierId) {
        const sup = await tx.supplier.findFirst({ where: { id: dto.supplierId, tenantId: auth.tenantId } });
        if (!sup) throw new NotFoundException("Supplier not found");
      }

      const updated = await tx.product.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId } : {}),
          ...(dto.supplierId !== undefined ? { supplierId: dto.supplierId } : {}),
          ...(dto.description !== undefined ? { description: dto.description.trim() || null } : {}),
          ...(dto.brand !== undefined ? { brand: dto.brand.trim() || null } : {}),
          ...(dto.unit !== undefined ? { unit: dto.unit.trim() || "pcs" } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(dto.taxRateOverride !== undefined ? { taxRateOverride: dto.taxRateOverride } : {}),
          ...(dto.trackInventory !== undefined ? { trackInventory: dto.trackInventory } : {}),
        },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "product.updated",
        resourceType: "product",
        resourceId: id,
        requestId,
        metadata: { fields: Object.keys(dto) },
      });

      return updated;
    });
  }

  async deleteOrArchiveProduct(auth: AuthContext, id: string, requestId?: string) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const product = await tx.product.findFirst({
        where: { id, tenantId: auth.tenantId },
        include: { variants: { select: { id: true } } },
      });
      if (!product) throw new NotFoundException("Product not found");

      const variantIds = product.variants.map((v) => v.id);
      const movementCount =
        variantIds.length > 0
          ? await tx.stockMovement.count({ where: { tenantId: auth.tenantId, variantId: { in: variantIds } } })
          : 0;

      if (movementCount > 0) {
        await tx.product.update({ where: { id }, data: { status: "ARCHIVED" } });
        await this.audit.recordInTx(tx, {
          tenantId: auth.tenantId,
          actorUserId: auth.userId,
          action: "product.archived",
          resourceType: "product",
          resourceId: id,
          requestId,
          metadata: { reason: "stock_ledger_preserved" },
        });
        return { id, archived: true };
      }

      await tx.product.delete({ where: { id } });
      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "product.deleted",
        resourceType: "product",
        resourceId: id,
        requestId,
      });
      return { id, deleted: true };
    });
  }

  async addVariant(auth: AuthContext, productId: string, dto: CreateVariantInputDto, requestId?: string) {
    try {
      return await this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
        const product = await tx.product.findFirst({ where: { id: productId, tenantId: auth.tenantId } });
        if (!product) throw new NotFoundException("Product not found");

        const variant = await tx.productVariant.create({
          data: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            productId,
            sku: dto.sku,
            barcode: dto.barcode ?? null,
            name: dto.name,
            optionValues: dto.optionValues ?? {},
            costPrice: dto.costPrice,
            sellingPrice: dto.sellingPrice,
            compareAtPrice: dto.compareAtPrice ?? null,
            promotionalPrice: dto.promotionalPrice ?? null,
            wholesalePrice: dto.wholesalePrice ?? null,
            reorderPoint: dto.reorderPoint ?? 5,
            reorderQuantity: dto.reorderQuantity ?? 20,
          },
        });

        const defaultLoc = await tx.inventoryLocation.findFirst({
          where: { tenantId: auth.tenantId, isActive: true },
          orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
        });
        if (defaultLoc) {
          const initialQty = dto.initialStock ?? 0;
          await tx.inventoryBalance.create({
            data: {
              id: randomUUID(),
              tenantId: auth.tenantId,
              variantId: variant.id,
              locationId: defaultLoc.id,
              onHand: initialQty,
              reserved: 0,
            },
          });
          if (initialQty > 0) {
            await tx.stockMovement.create({
              data: {
                id: randomUUID(),
                tenantId: auth.tenantId,
                variantId: variant.id,
                locationId: defaultLoc.id,
                supplierId: product.supplierId,
                movementType: "OPENING_BALANCE",
                quantityDelta: initialQty,
                balanceAfter: initialQty,
                unitCost: dto.costPrice,
                referenceType: "variant_create",
                referenceId: variant.id,
                reason: "Opening balance on variant creation",
                actorUserId: auth.userId,
              },
            });
          }
        }

        await this.audit.recordInTx(tx, {
          tenantId: auth.tenantId,
          actorUserId: auth.userId,
          action: "variant.created",
          resourceType: "product_variant",
          resourceId: variant.id,
          requestId,
          metadata: { productId, sku: variant.sku },
        });

        return {
          ...variant,
          costPrice: Number(variant.costPrice),
          sellingPrice: Number(variant.sellingPrice),
        };
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        throw new ConflictException(`SKU "${dto.sku}" or barcode already exists in this business`);
      }
      throw err;
    }
  }

  async updateVariant(
    auth: AuthContext,
    productId: string,
    variantId: string,
    dto: UpdateVariantDto,
    requestId?: string,
  ) {
    try {
      return await this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
        const variant = await tx.productVariant.findFirst({
          where: { id: variantId, productId, tenantId: auth.tenantId },
        });
        if (!variant) throw new NotFoundException("Variant not found");

        const updated = await tx.productVariant.update({
          where: { id: variantId },
          data: {
            ...(dto.sku !== undefined ? { sku: dto.sku } : {}),
            ...(dto.barcode !== undefined ? { barcode: dto.barcode } : {}),
            ...(dto.name !== undefined ? { name: dto.name } : {}),
            ...(dto.optionValues !== undefined ? { optionValues: dto.optionValues } : {}),
            ...(dto.costPrice !== undefined ? { costPrice: dto.costPrice } : {}),
            ...(dto.sellingPrice !== undefined ? { sellingPrice: dto.sellingPrice } : {}),
            ...(dto.compareAtPrice !== undefined ? { compareAtPrice: dto.compareAtPrice } : {}),
            ...(dto.promotionalPrice !== undefined ? { promotionalPrice: dto.promotionalPrice } : {}),
            ...(dto.wholesalePrice !== undefined ? { wholesalePrice: dto.wholesalePrice } : {}),
            ...(dto.reorderPoint !== undefined ? { reorderPoint: dto.reorderPoint } : {}),
            ...(dto.reorderQuantity !== undefined ? { reorderQuantity: dto.reorderQuantity } : {}),
            ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          },
        });

        await this.audit.recordInTx(tx, {
          tenantId: auth.tenantId,
          actorUserId: auth.userId,
          action: "variant.updated",
          resourceType: "product_variant",
          resourceId: variantId,
          requestId,
          metadata: { fields: Object.keys(dto) },
        });

        return {
          ...updated,
          costPrice: Number(updated.costPrice),
          sellingPrice: Number(updated.sellingPrice),
        };
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        throw new ConflictException("Duplicate SKU or barcode inside this business");
      }
      throw err;
    }
  }

  /* ------------------------------------------------------ CSV Export & Import */
  async exportProductsCsv(auth: AuthContext): Promise<string> {
    const products = await this.listProducts(auth, { limit: 200 });
    const headers = [
      "product_name",
      "category",
      "supplier_code",
      "brand",
      "unit",
      "sku",
      "barcode",
      "variant_name",
      "cost_price",
      "selling_price",
      "reorder_point",
      "reorder_quantity",
      "on_hand",
    ];
    const rows: Array<Array<unknown>> = [];
    for (const p of products) {
      for (const v of p.variants) {
        rows.push([
          p.name,
          p.category?.name ?? "",
          p.supplier?.code ?? "",
          p.brand ?? "",
          p.unit,
          v.sku,
          v.barcode ?? "",
          v.name,
          v.costPrice !== undefined ? v.costPrice.toFixed(2) : "",
          v.sellingPrice.toFixed(2),
          v.reorderPoint,
          v.reorderQuantity,
          v.totalOnHand,
        ]);
      }
    }
    return serializeCsv(headers, rows);
  }

  async importProductsCsv(auth: AuthContext, dto: ImportProductsCsvDto, requestId?: string) {
    let parsed;
    try {
      parsed = parseCsv(dto.csv, 500);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : "Invalid CSV payload");
    }

    if (parsed.rows.length === 0) {
      throw new BadRequestException("CSV must include a header row and at least one product row");
    }
    for (const required of ["product_name", "sku", "selling_price"]) {
      if (!parsed.headers.includes(required)) {
        throw new BadRequestException(`Missing required CSV column "${required}"`);
      }
    }

    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const defaultLoc = await tx.inventoryLocation.findFirst({
        where: { tenantId: auth.tenantId, isActive: true },
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      });

      let createdProducts = 0;
      let createdVariants = 0;
      let updatedVariants = 0;
      const errors: Array<{ row: number; sku?: string; message: string }> = [];

      for (let i = 0; i < parsed.rows.length; i++) {
        const rowNum = i + 2;
        const r = parsed.rows[i];
        const productName = (r.product_name ?? "").trim();
        const sku = (r.sku ?? "").trim().toUpperCase();
        const sellingPrice = Number(r.selling_price);
        const costPrice = r.cost_price ? Number(r.cost_price) : 0;
        const reorderPoint = r.reorder_point ? Number.parseInt(r.reorder_point, 10) : 5;
        const reorderQuantity = r.reorder_quantity ? Number.parseInt(r.reorder_quantity, 10) : 20;
        const openingStock = r.opening_stock ? Number.parseInt(r.opening_stock, 10) : 0;

        if (!productName || !sku) {
          errors.push({ row: rowNum, sku, message: "product_name and sku are required" });
          continue;
        }
        if (!Number.isFinite(sellingPrice) || sellingPrice < 0 || !Number.isFinite(costPrice) || costPrice < 0) {
          errors.push({ row: rowNum, sku, message: "cost_price and selling_price must be non-negative numbers" });
          continue;
        }
        if (Number.isNaN(openingStock) || openingStock < 0) {
          errors.push({ row: rowNum, sku, message: "opening_stock must be a non-negative integer" });
          continue;
        }

        // Resolve or create category if provided
        let categoryId: string | null = null;
        if (r.category?.trim()) {
          const catSlug = slugifyText(r.category, "category");
          const existingCat = await tx.productCategory.findUnique({
            where: { tenantId_slug: { tenantId: auth.tenantId, slug: catSlug } },
          });
          if (existingCat) {
            categoryId = existingCat.id;
          } else {
            const newCat = await tx.productCategory.create({
              data: { id: randomUUID(), tenantId: auth.tenantId, name: r.category.trim(), slug: catSlug },
            });
            categoryId = newCat.id;
          }
        }

        // Resolve supplier by code if provided
        let supplierId: string | null = null;
        if (r.supplier_code?.trim()) {
          const sup = await tx.supplier.findUnique({
            where: { tenantId_code: { tenantId: auth.tenantId, code: r.supplier_code.trim().toUpperCase() } },
          });
          supplierId = sup?.id ?? null;
        }

        const existingVariant = await tx.productVariant.findUnique({
          where: { tenantId_sku: { tenantId: auth.tenantId, sku } },
        });

        if (existingVariant) {
          await tx.productVariant.update({
            where: { id: existingVariant.id },
            data: {
              name: r.variant_name?.trim() || existingVariant.name,
              barcode: r.barcode?.trim() || existingVariant.barcode,
              costPrice,
              sellingPrice,
              reorderPoint: Number.isNaN(reorderPoint) ? existingVariant.reorderPoint : Math.max(0, reorderPoint),
              reorderQuantity: Number.isNaN(reorderQuantity)
                ? existingVariant.reorderQuantity
                : Math.max(0, reorderQuantity),
            },
          });
          updatedVariants++;
          continue;
        }

        const prodSlug = slugifyText(productName, "product");
        let product = await tx.product.findUnique({
          where: { tenantId_slug: { tenantId: auth.tenantId, slug: prodSlug } },
        });
        if (!product) {
          product = await tx.product.create({
            data: {
              id: randomUUID(),
              tenantId: auth.tenantId,
              categoryId,
              supplierId,
              name: productName,
              slug: prodSlug,
              brand: r.brand?.trim() || null,
              unit: r.unit?.trim() || "pcs",
              status: "ACTIVE",
              trackInventory: true,
            },
          });
          createdProducts++;
        }

        const variant = await tx.productVariant.create({
          data: {
            id: randomUUID(),
            tenantId: auth.tenantId,
            productId: product.id,
            sku,
            barcode: r.barcode?.trim() || null,
            name: r.variant_name?.trim() || "Standard",
            costPrice,
            sellingPrice,
            reorderPoint: Number.isNaN(reorderPoint) ? 5 : Math.max(0, reorderPoint),
            reorderQuantity: Number.isNaN(reorderQuantity) ? 20 : Math.max(0, reorderQuantity),
          },
        });
        createdVariants++;

        if (defaultLoc) {
          await tx.inventoryBalance.create({
            data: {
              id: randomUUID(),
              tenantId: auth.tenantId,
              variantId: variant.id,
              locationId: defaultLoc.id,
              onHand: openingStock,
              reserved: 0,
            },
          });
          if (openingStock > 0) {
            await tx.stockMovement.create({
              data: {
                id: randomUUID(),
                tenantId: auth.tenantId,
                variantId: variant.id,
                locationId: defaultLoc.id,
                supplierId,
                movementType: "OPENING_BALANCE",
                quantityDelta: openingStock,
                balanceAfter: openingStock,
                unitCost: costPrice,
                referenceType: "csv_import",
                reason: "Opening balance from CSV import",
                actorUserId: auth.userId,
              },
            });
          }
        }
      }

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "products.csv_imported",
        resourceType: "product",
        requestId,
        metadata: {
          totalRows: parsed.rows.length,
          createdProducts,
          createdVariants,
          updatedVariants,
          errorCount: errors.length,
        },
      });

      return {
        totalRows: parsed.rows.length,
        createdProducts,
        createdVariants,
        updatedVariants,
        errors,
      };
    });
  }
}
