import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const VIEWPORTS = [
  { name: "mobile-360", width: 360, height: 800 },
  { name: "mobile-390", width: 390, height: 844 },
  { name: "mobile-430", width: 430, height: 932 },
  { name: "tablet-768", width: 768, height: 1024 },
  { name: "laptop-1024", width: 1024, height: 768 },
  { name: "desktop-1440", width: 1440, height: 900 },
  { name: "wide-1920", width: 1920, height: 1080 },
] as const;

const MARKETING_ROUTES = [
  "/",
  "/features",
  "/solutions/retail",
  "/solutions/online-sellers",
  "/solutions/clothing-stores",
  "/pricing",
  "/demo",
  "/about",
  "/contact",
  "/login",
  "/register",
];

const DEMO_APP_ROUTES = [
  "/demo/app",
  "/demo/app/pos",
  "/demo/app/products",
  "/demo/app/inventory",
  "/demo/app/customers",
  "/demo/app/orders",
  "/demo/app/suppliers",
  "/demo/app/purchases",
  "/demo/app/invoices",
  "/demo/app/payments",
  "/demo/app/expenses",
  "/demo/app/delivery",
  "/demo/app/reports",
  "/demo/app/ai",
  "/demo/app/notifications",
  "/demo/app/settings",
  "/display",
  "/offline",
];

const SCREENSHOT_DIR = path.join(process.cwd(), "docs", "screenshots");

test.beforeAll(() => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
});

test.describe("Responsive layout, branding & zero overflow across 7 viewports", () => {
  for (const vp of VIEWPORTS) {
    test(`public & demo routes at ${vp.name} (${vp.width}x${vp.height}) have zero overflow and console errors`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (msg) => {
        if (msg.type() === "error") errors.push(msg.text());
      });

      const routesToCheck =
        vp.width === 1440
          ? [...MARKETING_ROUTES, ...DEMO_APP_ROUTES]
          : ["/", "/login", "/register", "/demo/app", "/demo/app/pos", "/demo/app/ai"];

      for (const route of routesToCheck) {
        const res = await page.goto(route, { waitUntil: "domcontentloaded" });
        expect(res?.status(), `HTTP status on ${route}`).toBeLessThan(400);
        await page.waitForTimeout(200);

        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
        expect(overflow, `Horizontal overflow on ${route} at ${vp.width}px`).toBe(false);

        const bodyText = await page.locator("body").innerText();
        expect(bodyText.toLowerCase(), `Obsolete branding on ${route}`).not.toContain("retailflow");
      }

      if (vp.width === 1440 || vp.width === 390) {
        await page.goto("/login", { waitUntil: "networkidle" });
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, `login-${vp.name}.png`), fullPage: false });

        await page.goto("/register", { waitUntil: "networkidle" });
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, `register-${vp.name}.png`), fullPage: true });
      }

      expect(errors, `Console/page errors at ${vp.name}`).toEqual([]);
    });
  }

  test("renders 404 page cleanly for unknown routes", async ({ page }) => {
    const res = await page.goto("/non-existent-velnora-route", { waitUntil: "domcontentloaded" });
    expect(res?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: /Page not found/i })).toBeVisible();
  });
});

test.describe("Public Demo Sandbox functional flows (/demo/app)", () => {
  test("Demo POS checkout deducts stock, creates order, generates QR receipt, and persists across reload", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/demo/app/pos", { waitUntil: "networkidle" });

    const teeCard = page.getByRole("button", { name: /Everyday Cotton Tee/i });
    const stockBeforeMatch = (await teeCard.innerText()).match(/(\d+)\s+in stock|Low · (\d+)/i);
    const stockBefore = Number(stockBeforeMatch?.[1] ?? stockBeforeMatch?.[2]);
    expect(stockBefore).toBeGreaterThan(0);

    await teeCard.click();
    await page.getByRole("button", { name: /Add to cart/i }).click();
    await page.getByRole("button", { name: /^Exact$/i }).click();
    await page.getByRole("button", { name: /Charge LKR/i }).click();

    await expect(page.getByText(/Payment complete/i)).toBeVisible();
    await page.getByRole("button", { name: /Close dialog/i }).click();

    await page.reload({ waitUntil: "networkidle" });
    const stockReloadMatch = (await page.getByRole("button", { name: /Everyday Cotton Tee/i }).innerText()).match(/(\d+)\s+in stock|Low · (\d+)/i);
    expect(Number(stockReloadMatch?.[1] ?? stockReloadMatch?.[2])).toBe(stockBefore - 1);

    await page.goto("/demo/app/orders", { waitUntil: "networkidle" });
    await expect(page.getByRole("table").getByText(/VN-2001/)).toBeVisible();
  });

  test("Demo Intelligence modules, Offline sync, Customers, Suppliers & Display remain operational", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/demo/app/ai", { waitUntil: "networkidle" });
    await expect(page.getByText(/Business Health Score/i).first()).toBeVisible();

    await page.getByRole("tab", { name: /Velnora Intelligence/i }).click();
    await page.getByRole("button", { name: /What is my profit\?/i }).click();
    await expect(page.getByText(/30-day gross profit/i)).toBeVisible();

    await page.getByRole("tab", { name: /Offline Sync/i }).click();
    await page.getByRole("switch", { name: /Simulated internet connection/i }).click();
    await page.getByRole("button", { name: /Linen Camp Shirt/i }).click();
    await page.getByRole("button", { name: /Save locally/i }).click();
    await expect(page.getByText(/saved locally in IndexedDB/i)).toBeVisible();

    await page.goto("/demo/app/suppliers", { waitUntil: "networkidle" });
    await expect(page.getByRole("table").getByText(/Kandy Weave Mills/i)).toBeVisible();

    await page.goto("/display", { waitUntil: "networkidle" });
    await expect(page.getByText(/Customer display/i)).toBeVisible();
  });

  test("registers Service Worker, validates PWA manifest & icons, serves /offline, and never caches /api/ responses", async ({ page, context }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "networkidle" });

    // Validate PWA manifest & every declared icon returns HTTP 200
    const manifestRes = await page.request.get("/manifest.webmanifest");
    expect(manifestRes.status()).toBe(200);
    const manifest = (await manifestRes.json()) as { name: string; icons: Array<{ src: string; purpose?: string }> };
    expect(manifest.name).toContain("Velnora");
    expect(manifest.icons.some((i) => i.purpose === "maskable")).toBe(true);
    for (const icon of manifest.icons) {
      const iconRes = await page.request.get(icon.src);
      expect(iconRes.status(), `Manifest icon ${icon.src}`).toBe(200);
    }

    // Verify SW registers & activates cleanly on production build
    const swInfo = await page.evaluate(async () => {
      if (!("serviceWorker" in navigator)) return { supported: false, state: null, caches: [] as string[], cachedUrls: [] as string[] };
      const reg = await navigator.serviceWorker.ready;
      const keys = await caches.keys();
      const cachedUrls: string[] = [];
      for (const key of keys) {
        const cache = await caches.open(key);
        const reqs = await cache.keys();
        for (const r of reqs) cachedUrls.push(r.url);
      }
      return { supported: true, state: reg.active?.state ?? null, caches: keys, cachedUrls };
    });

    expect(swInfo.supported).toBe(true);
    expect(swInfo.state).toBe("activated");
    expect(swInfo.caches).toContain("velnora-shell-v2");
    expect(swInfo.cachedUrls.some((u) => u.includes("/api/") || u.includes("/auth/") || u.includes("/receipt/"))).toBe(false);

    // Offline navigation serves /offline fallback cleanly
    await context.setOffline(true);
    await page.goto("/offline", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/offline/i).first()).toBeVisible();
    await context.setOffline(false);
  });
});
