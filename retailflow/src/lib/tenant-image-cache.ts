import { apiFetchAuthorizedBlob } from "./api-client";

/**
 * Tenant-scoped, byte-bounded & count-bounded LRU cache for authorized product image object URLs.
 * Kept in a standalone dependency-free module (no auth-context import) to avoid circular imports.
 * - Cache keys include `tenantId` so tenants can never read each other's cached blobs.
 * - An incrementing `cacheEpoch` discards & revokes any in-flight fetch that resolves after
 *   a tenant switch or sign-out.
 * - Bounded by BOTH entry count (48) and total bytes (12 MB) to keep browser RAM flat.
 */
export const MAX_CACHED_IMAGES = 48;
export const MAX_CACHED_BYTES = 12 * 1024 * 1024;

interface CacheEntry {
  url: string;
  sizeBytes: number;
}

const urlCache = new Map<string, CacheEntry>();
const inflightCache = new Map<string, Promise<string | null>>();
let totalCachedBytes = 0;
let cacheEpoch = 0;

function makeCacheKey(tenantId: string, src: string): string {
  return `${tenantId}:${src}`;
}

function evictOldestIfNeeded() {
  while ((urlCache.size > MAX_CACHED_IMAGES || totalCachedBytes > MAX_CACHED_BYTES) && urlCache.size > 0) {
    const oldestKey = urlCache.keys().next().value;
    if (!oldestKey) break;
    const entry = urlCache.get(oldestKey);
    urlCache.delete(oldestKey);
    if (entry) {
      totalCachedBytes = Math.max(0, totalCachedBytes - entry.sizeBytes);
      URL.revokeObjectURL(entry.url);
    }
  }
}

export function getTenantImageCacheStats() {
  return { count: urlCache.size, totalBytes: totalCachedBytes, epoch: cacheEpoch };
}

export function getCachedTenantImage(tenantId: string, src: string): string | null {
  const key = makeCacheKey(tenantId, src);
  const cached = urlCache.get(key);
  if (!cached) return null;
  urlCache.delete(key);
  urlCache.set(key, cached);
  return cached.url;
}

/** Clears every cached private image and invalidates any in-flight fetches (call on logout / tenant switch). */
export function clearTenantImageCache() {
  cacheEpoch += 1;
  for (const entry of urlCache.values()) {
    URL.revokeObjectURL(entry.url);
  }
  urlCache.clear();
  inflightCache.clear();
  totalCachedBytes = 0;
}

/** Invalidates a specific product image URL (or all entries) after photo mutations. */
export function invalidateTenantImage(src?: string) {
  if (!src) {
    clearTenantImageCache();
    return;
  }
  for (const [key, entry] of urlCache.entries()) {
    if (key.endsWith(`:${src}`)) {
      urlCache.delete(key);
      totalCachedBytes = Math.max(0, totalCachedBytes - entry.sizeBytes);
      URL.revokeObjectURL(entry.url);
    }
  }
  for (const key of inflightCache.keys()) {
    if (key.endsWith(`:${src}`)) {
      inflightCache.delete(key);
    }
  }
}

export function loadCachedTenantImage(
  tenantId: string,
  src: string,
  fetcher: (path: string) => Promise<{ url: string; sizeBytes: number } | null> = apiFetchAuthorizedBlob,
): Promise<string | null> {
  const existing = getCachedTenantImage(tenantId, src);
  if (existing) return Promise.resolve(existing);

  const key = makeCacheKey(tenantId, src);
  const inflight = inflightCache.get(key);
  if (inflight) return inflight;

  const requestEpoch = cacheEpoch;
  const promise = fetcher(src)
    .then((result) => {
      inflightCache.delete(key);
      if (!result) return null;
      if (requestEpoch !== cacheEpoch) {
        URL.revokeObjectURL(result.url);
        return null;
      }
      urlCache.set(key, result);
      totalCachedBytes += result.sizeBytes;
      evictOldestIfNeeded();
      return result.url;
    })
    .catch(() => {
      inflightCache.delete(key);
      return null;
    });

  inflightCache.set(key, promise);
  return promise;
}
