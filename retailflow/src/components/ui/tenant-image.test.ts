import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearTenantImageCache,
  getCachedTenantImage,
  getTenantImageCacheStats,
  invalidateTenantImage,
  loadCachedTenantImage,
  MAX_CACHED_BYTES,
} from "@/lib/tenant-image-cache";

describe("Tenant image LRU cache", () => {
  const revokeSpy = vi.fn();

  beforeEach(() => {
    revokeSpy.mockReset();
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: vi.fn(() => "blob:mock-url"),
      revokeObjectURL: revokeSpy,
    });
    clearTenantImageCache();
  });

  afterEach(() => {
    clearTenantImageCache();
    vi.unstubAllGlobals();
  });

  it("isolates cache entries by tenantId and deduplicates concurrent requests", async () => {
    let calls = 0;
    const fetcher = vi.fn(async (src: string) => {
      calls += 1;
      return { url: `blob:${calls}:${src}`, sizeBytes: 1024 };
    });

    const [a1, a2] = await Promise.all([
      loadCachedTenantImage("tenant-a", "/api/v1/media/products/img-1", fetcher),
      loadCachedTenantImage("tenant-a", "/api/v1/media/products/img-1", fetcher),
    ]);
    expect(a1).toBe("blob:1:/api/v1/media/products/img-1");
    expect(a2).toBe(a1);
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Different tenant cannot read Tenant A's cached blob
    expect(getCachedTenantImage("tenant-b", "/api/v1/media/products/img-1")).toBeNull();
  });

  it("enforces byte budget eviction and revokes evicted object URLs", async () => {
    const bigSize = Math.floor(MAX_CACHED_BYTES * 0.6);
    await loadCachedTenantImage("tenant-a", "/img/1", async () => ({ url: "blob:1", sizeBytes: bigSize }));
    await loadCachedTenantImage("tenant-a", "/img/2", async () => ({ url: "blob:2", sizeBytes: bigSize }));

    expect(getCachedTenantImage("tenant-a", "/img/1")).toBeNull();
    expect(getCachedTenantImage("tenant-a", "/img/2")).toBe("blob:2");
    expect(revokeSpy).toHaveBeenCalledWith("blob:1");
    expect(getTenantImageCacheStats().totalBytes).toBeLessThanOrEqual(MAX_CACHED_BYTES);
  });

  it("discards and revokes in-flight image fetches when tenant switches or user signs out", async () => {
    let resolveFetch!: (val: { url: string; sizeBytes: number }) => void;
    const inflight = loadCachedTenantImage(
      "tenant-a",
      "/img/slow",
      () => new Promise((resolve) => { resolveFetch = resolve; }),
    );

    // Tenant switches / user logs out before fetch finishes
    clearTenantImageCache();
    resolveFetch({ url: "blob:stale-tenant-a", sizeBytes: 2048 });

    expect(await inflight).toBeNull();
    expect(revokeSpy).toHaveBeenCalledWith("blob:stale-tenant-a");
    expect(getTenantImageCacheStats().count).toBe(0);

    // Explicit invalidation clears targeted image
    await loadCachedTenantImage("tenant-b", "/img/keep", async () => ({ url: "blob:keep", sizeBytes: 512 }));
    await loadCachedTenantImage("tenant-b", "/img/drop", async () => ({ url: "blob:drop", sizeBytes: 512 }));
    invalidateTenantImage("/img/drop");
    expect(getCachedTenantImage("tenant-b", "/img/drop")).toBeNull();
    expect(getCachedTenantImage("tenant-b", "/img/keep")).toBe("blob:keep");
  });
});
