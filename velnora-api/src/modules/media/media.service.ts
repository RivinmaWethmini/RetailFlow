import { randomUUID } from "node:crypto";
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { TenantDbService } from "../../database/tenant-db.service";
import { AuditService } from "../auth/services/audit.service";
import type { AuthContext } from "../auth/auth.types";
import { validateAndSanitizeImage } from "./image-security.util";
import { LocalStorageAdapter } from "./storage.adapter";

export interface UploadedImageFile {
  buffer: Buffer;
  originalname?: string;
  mimetype?: string;
  size?: number;
}

interface CachedMediaMeta {
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  expiresAt: number;
}

const META_CACHE_MAX = 256;
const META_CACHE_TTL_MS = 60_000;

@Injectable()
export class MediaService {
  private readonly metaCache = new Map<string, CachedMediaMeta>();

  constructor(
    private readonly tenantDb: TenantDbService,
    private readonly storage: LocalStorageAdapter,
    private readonly audit: AuditService,
  ) {}

  private metaKey(tenantId: string, imageId: string): string {
    return `${tenantId}:${imageId}`;
  }

  private evictMeta(tenantId: string, imageId: string) {
    this.metaCache.delete(this.metaKey(tenantId, imageId));
  }

  async uploadProductImage(
    auth: AuthContext,
    productId: string,
    file: UploadedImageFile | undefined,
    opts: { variantId?: string; altText?: string; isPrimary?: boolean },
    requestId?: string,
  ) {
    if (!file?.buffer) {
      throw new BadRequestException("Please select a product photograph to upload.");
    }
    const validated = validateAndSanitizeImage(file.buffer);
    const imageId = randomUUID();
    const storageKey = `${auth.tenantId}/${imageId}.${validated.extension}`;

    // Write sanitized binary first, then commit DB record — clean up file automatically if DB write fails
    await this.storage.putObject(storageKey, validated.sanitizedBuffer);
    try {
      return await this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
        const [tenant, product] = await Promise.all([
          tx.tenant.findUnique({ where: { id: auth.tenantId }, select: { maxImagesPerProduct: true } }),
          tx.product.findFirst({ where: { id: productId, tenantId: auth.tenantId } }),
        ]);
        if (!product) throw new NotFoundException("Product not found.");

        if (opts.variantId) {
          const variant = await tx.productVariant.findFirst({
            where: { id: opts.variantId, productId, tenantId: auth.tenantId },
          });
          if (!variant) throw new NotFoundException("Product variant not found.");
        }

        const existingImages = await tx.productImage.findMany({
          where: { tenantId: auth.tenantId, productId },
          orderBy: { sortOrder: "asc" },
        });
        const maxAllowed = tenant?.maxImagesPerProduct ?? 5;
        if (existingImages.length >= maxAllowed) {
          throw new BadRequestException(`You can upload up to ${maxAllowed} photographs per product.`);
        }

        const makePrimary = opts.isPrimary === true || existingImages.length === 0;
        if (makePrimary) {
          await tx.productImage.updateMany({
            where: { tenantId: auth.tenantId, productId, isPrimary: true },
            data: { isPrimary: false },
          });
        }

        const created = await tx.productImage.create({
          data: {
            id: imageId,
            tenantId: auth.tenantId,
            productId,
            variantId: opts.variantId ?? null,
            storageKey,
            mimeType: validated.mimeType,
            sizeBytes: validated.sanitizedBuffer.length,
            width: validated.width,
            height: validated.height,
            altText: opts.altText?.trim() || `${product.name} photograph`,
            isPrimary: makePrimary,
            sortOrder: existingImages.length,
          },
        });

        await this.audit.recordInTx(tx, {
          tenantId: auth.tenantId,
          actorUserId: auth.userId,
          action: "product.image_uploaded",
          resourceType: "product_image",
          resourceId: created.id,
          requestId,
          metadata: { productId, mimeType: created.mimeType, sizeBytes: created.sizeBytes },
        });

        return {
          id: created.id,
          productId: created.productId,
          variantId: created.variantId,
          url: `/api/v1/media/products/${created.id}`,
          mimeType: created.mimeType,
          sizeBytes: created.sizeBytes,
          width: created.width,
          height: created.height,
          altText: created.altText,
          isPrimary: created.isPrimary,
          sortOrder: created.sortOrder,
        };
      });
    } catch (err) {
      await this.storage.deleteObject(storageKey);
      throw err;
    }
  }

  async updateProductImage(
    auth: AuthContext,
    productId: string,
    imageId: string,
    body: { isPrimary?: boolean; sortOrder?: number; altText?: string; variantId?: string | null },
    requestId?: string,
  ) {
    return this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const img = await tx.productImage.findFirst({
        where: { id: imageId, productId, tenantId: auth.tenantId },
      });
      if (!img) throw new NotFoundException("Product photograph not found.");

      if (body.variantId) {
        const variant = await tx.productVariant.findFirst({
          where: { id: body.variantId, productId, tenantId: auth.tenantId },
        });
        if (!variant) throw new NotFoundException("Product variant not found.");
      }

      if (body.isPrimary) {
        await tx.productImage.updateMany({
          where: { tenantId: auth.tenantId, productId, id: { not: imageId } },
          data: { isPrimary: false },
        });
      }

      const updated = await tx.productImage.update({
        where: { id: imageId },
        data: {
          ...(body.isPrimary !== undefined ? { isPrimary: body.isPrimary } : {}),
          ...(body.sortOrder !== undefined ? { sortOrder: Math.max(0, Math.floor(body.sortOrder)) } : {}),
          ...(body.altText !== undefined ? { altText: body.altText.trim() || null } : {}),
          ...(body.variantId !== undefined ? { variantId: body.variantId } : {}),
        },
      });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "product.image_updated",
        resourceType: "product_image",
        resourceId: imageId,
        requestId,
      });

      return {
        ...updated,
        url: `/api/v1/media/products/${updated.id}`,
      };
    });
  }

  async deleteProductImage(auth: AuthContext, productId: string, imageId: string, requestId?: string) {
    const deletedKey = await this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
      const img = await tx.productImage.findFirst({
        where: { id: imageId, productId, tenantId: auth.tenantId },
      });
      if (!img) throw new NotFoundException("Product photograph not found.");

      await tx.productImage.delete({ where: { id: imageId } });

      // Promote next image to primary if primary was removed
      if (img.isPrimary) {
        const nextImg = await tx.productImage.findFirst({
          where: { tenantId: auth.tenantId, productId },
          orderBy: { sortOrder: "asc" },
        });
        if (nextImg) {
          await tx.productImage.update({ where: { id: nextImg.id }, data: { isPrimary: true } });
        }
      }

      // Check if any other record still references this storage key before deleting blob
      const remainingRefs = await tx.productImage.count({ where: { storageKey: img.storageKey } });

      await this.audit.recordInTx(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "product.image_deleted",
        resourceType: "product_image",
        resourceId: imageId,
        requestId,
      });

      return remainingRefs === 0 ? img.storageKey : null;
    });

    if (deletedKey) {
      await this.storage.deleteObject(deletedKey);
    }
    this.evictMeta(auth.tenantId, imageId);
    return { id: imageId, deleted: true };
  }

  async getAuthorizedImageBinary(
    auth: AuthContext,
    imageId: string,
  ): Promise<{ buffer: Buffer; mimeType: string; sizeBytes: number; etag: string }> {
    const key = this.metaKey(auth.tenantId, imageId);
    const now = Date.now();
    let meta = this.metaCache.get(key);
    if (meta && meta.expiresAt <= now) {
      this.metaCache.delete(key);
      meta = undefined;
    }

    if (!meta) {
      const record = await this.tenantDb.runInTenantTransaction(auth.tenantId, async (tx) => {
        return tx.productImage.findFirst({
          where: { id: imageId, tenantId: auth.tenantId },
          select: { storageKey: true, mimeType: true, sizeBytes: true },
        });
      });
      if (!record) throw new NotFoundException("Photograph not found.");
      meta = {
        storageKey: record.storageKey,
        mimeType: record.mimeType,
        sizeBytes: record.sizeBytes,
        expiresAt: now + META_CACHE_TTL_MS,
      };
      if (this.metaCache.size >= META_CACHE_MAX) {
        const oldest = this.metaCache.keys().next().value;
        if (oldest) this.metaCache.delete(oldest);
      }
      this.metaCache.set(key, meta);
    }

    const buffer = await this.storage.getObject(meta.storageKey);
    if (!buffer) {
      this.evictMeta(auth.tenantId, imageId);
      throw new NotFoundException("Photograph file is unavailable.");
    }
    return {
      buffer,
      mimeType: meta.mimeType,
      sizeBytes: buffer.length,
      etag: `W/"${imageId}-${buffer.length}"`,
    };
  }
}
