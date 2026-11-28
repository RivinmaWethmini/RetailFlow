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

const APP_ROUTES = [
  "/app",
  "/app/pos",
  "/app/products",
  "/app/inventory",
  "/app/customers",
  "/app/orders",
  "/app/suppliers",
  "/app/purchases",
  "/app/invoices",
  "/app/payments",
  "/app/expenses",
  "/app/delivery",
  "/app/reports",
  "/app/ai",
  "/app/notifications",
  "/app/settings",
  "/display",
  "/offline",
];

const SCREENSHOT_DIR = path.join(process.cwd(), "docs", "screenshots");

test.beforeAll(() => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
});

test.describe("Responsive layout, branding & zero overflow across 7 viewports", () => {
  for (const vp of VIEWPORTS) {
    test(`key pages at ${vp.name} (${vp.width}x${vp.height}) have zero overflow and console errors`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (msg) => {
        if (msg.type() === "error") errors.push(msg.text());
      });

      const routesToCheck = vp.width === 1440 ? [...MARKETING_ROUTES, ...APP_ROUTES] : ["/", "/pricing", "/app", "/app/pos", "/app/orders", "/app/ai"];
      for (const route of routesToCheck) {
        const res = await page.goto(route, { waitUntil: "domcontentloaded" });
        expect(res?.status(), `HTTP status on ${route}`).toBeLessThan(400);
        await page.waitForTimeout(250);

        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
        expect(overflow, `Horizontal overflow on ${route} at ${vp.width}px`).toBe(false);

        const bodyText = await page.locator("body").innerText();
        expect(bodyText.toLowerCase(), `Obsolete RetailFlow branding found on ${route}`).not.toContain("retailflow");
      }

      // Capture verification screenshots at desktop 1440px and mobile 390px
      if (vp.width === 1440 || vp.width === 390) {
        await page.goto("/", { waitUntil: "networkidle" });
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, `home-${vp.name}.png`), fullPage: false });

        await page.goto("/app", { waitUntil: "networkidle" });
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, `dashboard-${vp.name}.png`), fullPage: false });

        await page.goto("/app/pos", { waitUntil: "networkidle" });
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, `pos-${vp.name}.png`), fullPage: false });

        await page.goto("/app/ai", { waitUntil: "networkidle" });
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, `intelligence-${vp.name}.png`), fullPage: false });
      }

      expect(errors, `Console/page errors at ${vp.name}`).toEqual([]);
    });
  }
});

test.describe("Functional flows verification", () => {
  test("POS checkout deducts stock, creates order, generates QR receipt, and persists across reload", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/app/pos", { waitUntil: "networkidle" });

    // Record stock text for Everyday Cotton Tee before checkout
    const teeCard = page.getByRole("button", { name: /Everyday Cotton Tee/i });
    const stockBeforeMatch = (await teeCard.innerText()).match(/(\d+)\s+in stock|Low · (\d+)/i);
    const stockBefore = Number(stockBeforeMatch?.[1] ?? stockBeforeMatch?.[2]);
    expect(stockBefore).toBeGreaterThan(0);

    await teeCard.click();
    await page.getByRole("button", { name: /Add to cart/i }).click();
    await page.getByRole("button", { name: /^Exact$/i }).click();
    await page.getByRole("button", { name: /Charge LKR/i }).click();

    await expect(page.getByText(/Payment complete/i)).toBeVisible();
    await expect(page.locator("svg").first()).toBeVisible();
    // Close receipt dialog
    await page.getByRole("button", { name: /Close dialog/i }).click();

    // Verify stock deducted by 1
    const stockAfterMatch = (await teeCard.innerText()).match(/(\d+)\s+in stock|Low · (\d+)/i);
    const stockAfter = Number(stockAfterMatch?.[1] ?? stockAfterMatch?.[2]);
    expect(stockAfter).toBe(stockBefore - 1);

    // Reload and confirm demo persistence in localStorage
    await page.reload({ waitUntil: "networkidle" });
    const stockReloadMatch = (await page.getByRole("button", { name: /Everyday Cotton Tee/i }).innerText()).match(/(\d+)\s+in stock|Low · (\d+)/i);
    expect(Number(stockReloadMatch?.[1] ?? stockReloadMatch?.[2])).toBe(stockBefore - 1);

    // Confirm order appears in Orders page
    await page.goto("/app/orders", { waitUntil: "networkidle" });
    await expect(page.getByRole("table").getByText(/VN-2001/)).toBeVisible();
  });

  test("Mobile navigation and mobile POS bottom-sheet checkout work cleanly at 390px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/", { waitUntil: "networkidle" });

    // Open mobile menu
    await page.getByRole("button", { name: /Open menu/i }).click();
    await expect(page.locator("#mobile-menu")).toBeVisible();
    await page.getByRole("button", { name: /Close menu/i }).click();

    // Mobile POS bottom-sheet cart
    await page.goto("/app/pos", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Dad Cap/i }).click();
    await page.getByRole("button", { name: /Add to cart/i }).click();
    await page.getByRole("button", { name: /View cart/i }).click();
    await expect(page.getByRole("heading", { name: /Your cart/i })).toBeVisible();
  });

  test("Intelligence modules, COD reconciliation, Offline sync, Customers, Suppliers & Display work", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    // Intelligence tabs
    await page.goto("/app/ai", { waitUntil: "networkidle" });
    await expect(page.getByText(/Business Health Score/i).first()).toBeVisible();

    await page.getByRole("tab", { name: /Profit Leaks/i }).click();
    await expect(page.getByText(/Estimated leakage across six patterns/i)).toBeVisible();

    await page.getByRole("tab", { name: /Predictive Stock/i }).click();
    await expect(page.getByText(/Phase 1 transparent baseline/i)).toBeVisible();

    await page.getByRole("tab", { name: /What-If Simulator/i }).click();
    await expect(page.getByText(/Scenario — not a guaranteed prediction/i)).toBeVisible();

    await page.getByRole("tab", { name: /COD Reconciliation/i }).click();
    await expect(page.getByText(/Missing/i).first()).toBeVisible();

    // Bilingual Velnora Intelligence
    await page.getByRole("tab", { name: /Velnora Intelligence/i }).click();
    await page.getByRole("button", { name: /What is my profit\?/i }).click();
    await expect(page.getByText(/30-day gross profit/i)).toBeVisible();
    await page.getByRole("button", { name: /සිංහල/i }).click();
    await page.getByRole("button", { name: /මගේ ලාභය කීයද\?/i }).click();
    await expect(page.getByText(/දින 30 ක දළ ලාභය/i)).toBeVisible();

    // Offline transaction simulation
    await page.getByRole("tab", { name: /Offline Sync/i }).click();
    await page.getByRole("switch", { name: /Simulated internet connection/i }).click();
    await page.getByRole("button", { name: /Linen Camp Shirt/i }).click();
    await page.getByRole("button", { name: /Save locally/i }).click();
    await expect(page.getByText(/saved locally in IndexedDB/i)).toBeVisible();
    await page.getByRole("switch", { name: /Simulated internet connection/i }).click();
    await page.getByRole("button", { name: /Sync now/i }).click();
    await expect(page.getByText(/Sync complete: 1 accepted/i)).toBeVisible();

    // Customers & Suppliers
    await page.goto("/app/customers", { waitUntil: "networkidle" });
    await expect(page.getByRole("button", { name: /Add customer/i })).toBeVisible();
    await page.goto("/app/suppliers", { waitUntil: "networkidle" });
    await expect(page.getByRole("table").getByText(/Kandy Weave Mills/i)).toBeVisible();

    // Customer-facing display
    await page.goto("/display", { waitUntil: "networkidle" });
    await expect(page.getByText(/Customer display/i)).toBeVisible();
  });
});
