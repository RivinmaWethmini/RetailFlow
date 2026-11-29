/// <reference lib="webworker" />
// @ts-check

/* Velnora PWA Service Worker.
 * Security rule: ONLY cache public static shell assets and the /offline fallback.
 * Never cache /api/, auth endpoints, cookies, receipts, or tenant business payloads.
 */
const sw = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));
const CACHE = "velnora-shell-v2";
const PRECACHE = [
  "/offline",
  "/manifest.webmanifest",
  "/icons/icon.svg",
  "/icons/icon-192.png",
  "/icons/icon-maskable-192.png",
];

sw.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => sw.skipWaiting()),
  );
});

sw.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => sw.clients.claim()),
  );
});

sw.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  // Never intercept cross-origin requests (including velnora-api on another port/origin)
  if (url.origin !== sw.location.origin) return;
  // Never intercept API, auth, or tokenized receipt paths
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/auth/") ||
    url.pathname.startsWith("/receipt/")
  ) {
    return;
  }

  // Network-first navigation with /offline fallback; never store authenticated HTML in Cache Storage
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(CACHE);
        const offline = await cache.match("/offline");
        return offline || new Response("Offline", { status: 503, statusText: "Offline" });
      }),
    );
    return;
  }

  // Cache-first strictly for immutable static assets & public icons
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const hit = await cache.match(request);
        if (hit) return hit;
        const res = await fetch(request);
        if (res.ok && res.type === "basic") {
          await cache.put(request, res.clone());
        }
        return res;
      }),
    );
  }
});
