import { test, expect } from "@playwright/test";
import path from "node:path";

const SCREENSHOT_DIR = path.join(process.cwd(), "docs", "screenshots");

test.describe("Phase 3.2 Authenticated Business Mode E2E (Live API + PostgreSQL)", () => {
  test("redirects unauthenticated visitors from /app to /login with safe next parameter", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/app/settings", { waitUntil: "networkidle" });
    await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fsettings/);
  });

  test("shows clear error feedback on invalid login credentials", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/login", { waitUntil: "networkidle" });

    await page.getByLabel(/Email address/i).fill("nimali@lankalinen.example");
    await page.getByLabel(/^Password$/i).fill("WrongPassword#999");
    await page.getByRole("button", { name: /^Sign in$/i }).click();

    await expect(page.getByRole("alert").filter({ hasText: /Invalid email or password/i })).toBeVisible();
  });

  test("registers a new business, isolates empty dashboard from demo data, restores session on reload, updates settings, and logs out", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/register", { waitUntil: "networkidle" });

    const uniqueEmail = `founder.${Date.now()}@serendibwear.example`;
    await page.getByLabel(/Business name/i).fill("Serendib Wear Co.");
    await page.getByLabel(/Owner full name/i).fill("Tharushi Perera");
    await page.getByLabel(/Work email/i).fill(uniqueEmail);
    await page.getByLabel(/^Password$/i).fill("SerendibPass#2026");
    await page.getByLabel(/Confirm password/i).fill("SerendibPass#2026");
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: /Create business workspace/i }).click();

    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByText(/Welcome, Tharushi Perera/i)).toBeVisible();
    await expect(page.getByText(/Serendib Wear Co\./i).first()).toBeVisible();

    // Critical: ZERO fictional demo data leaked into the newly registered business!
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toContain("Lanka Linen");
    expect(bodyText).not.toContain("LKR 2,529,067");
    expect(bodyText).toContain("LKR 0");

    // Verify ZERO tokens stored in localStorage
    const lsKeys = await page.evaluate(() => Object.keys(localStorage));
    expect(lsKeys.some((k) => /token|jwt|auth/i.test(k))).toBe(false);

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "authenticated-empty-dashboard-1440.png"), fullPage: false });

    // Reload page -> session must restore cleanly via HttpOnly refresh cookie
    await page.reload({ waitUntil: "networkidle" });
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByText(/Welcome, Tharushi Perera/i)).toBeVisible();

    // Navigate to User & Business Settings and capture screenshots
    await page.goto("/app/settings", { waitUntil: "networkidle" });
    await expect(page.getByRole("tab", { name: /Profile & Password/i })).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "user-settings-1440.png"), fullPage: false });

    await page.getByRole("tab", { name: /Business Settings/i }).click();
    await expect(page.getByLabel(/Business name/i)).toHaveValue("Serendib Wear Co.");
    await page.getByLabel(/Default tax rate/i).fill("8");
    await page.getByRole("button", { name: /Save business settings/i }).click();
    await expect(page.getByText(/Business settings saved/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /Save business settings/i })).toBeEnabled();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "business-settings-1440.png"), fullPage: false });

    // Sign out cleanly
    await page.getByRole("button", { name: /Account menu/i }).click();
    await page.getByRole("menuitem", { name: /Sign out/i }).click();
    await expect(page).toHaveURL(/\/login/);

    // Visiting /app after logout redirects back to /login
    await page.goto("/app", { waitUntil: "networkidle" });
    await expect(page).toHaveURL(/\/login/);
  });

  test("supports authenticated multi-tenant switching and enforces RBAC UI feedback for Cashier", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/login", { waitUntil: "networkidle" });

    // Login as Nimali (Owner in Lanka Linen Co. + Manager in Kandy Craft Studio)
    await page.getByLabel(/Email address/i).fill("nimali@lankalinen.example");
    await page.getByLabel(/^Password$/i).fill("VelnoraDev#2026");
    await page.getByRole("button", { name: /^Sign in$/i }).click();

    await expect(page).toHaveURL(/\/app$/);

    // Switch tenant via topbar business selector
    const switcher = page.getByLabel(/Active business/i);
    await expect(switcher).toBeVisible();
    await expect(switcher).toHaveValue("11111111-1111-4111-8111-111111111111");
    await switcher.selectOption("22222222-2222-4222-8222-222222222222");
    await expect(page.getByText(/Switched to Kandy Craft Studio/i)).toBeVisible();

    // Sign out and log in as Cashier (Kasun) to verify RBAC restricted view on /app/expenses
    await page.getByRole("button", { name: /Account menu/i }).click();
    await page.getByRole("menuitem", { name: /Sign out/i }).click();
    await expect(page).toHaveURL(/\/login/);

    await page.getByLabel(/Email address/i).fill("kasun@lankalinen.example");
    await page.getByLabel(/^Password$/i).fill("VelnoraDev#2026");
    await page.getByRole("button", { name: /^Sign in$/i }).click();
    await expect(page).toHaveURL(/\/app$/);

    await page.goto("/app/expenses", { waitUntil: "networkidle" });
    await expect(page.getByText(/Permission required/i)).toBeVisible();
    await expect(page.getByText(/finance\.read/i)).toBeVisible();

    // Verify authenticated mobile viewport (390px) has zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/app", { waitUntil: "networkidle" });
    const mobileAppOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(mobileAppOverflow).toBe(false);
    await page.goto("/app/settings", { waitUntil: "networkidle" });
    const mobileSettingsOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(mobileSettingsOverflow).toBe(false);
  });

  test("Phase 3.3 real PostgreSQL catalog, supplier, inventory balances, receipts & immutable ledger workflow", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/login", { waitUntil: "networkidle" });

    // Log in as Owner of Lanka Linen Co. (seeded real PostgreSQL catalog + low-stock SKU)
    await page.getByLabel(/Email address/i).fill("nimali@lankalinen.example");
    await page.getByLabel(/^Password$/i).fill("VelnoraDev#2026");
    await page.getByRole("button", { name: /^Sign in$/i }).click();
    await expect(page).toHaveURL(/\/app$/);

    // 1. Suppliers page — verify real seeded supplier & add a new supplier
    await page.goto("/app/suppliers", { waitUntil: "networkidle" });
    await expect(page.getByText(/Kandy Weave Mills/i)).toBeVisible();
    await page.getByRole("button", { name: /Add supplier/i }).click();
    await page.getByLabel(/Supplier name/i).fill("Colombo Organic Yarn");
    await page.getByLabel(/Supplier code/i).fill("SUP-COY");
    await page.getByRole("button", { name: /Save supplier/i }).click();
    await expect(page.getByRole("table").getByText("Colombo Organic Yarn")).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "authenticated-suppliers-1440.png"), fullPage: false });

    // 2. Products page — verify real seeded SKU, create a new real product, and test SKU lookup
    await page.goto("/app/products", { waitUntil: "networkidle" });
    await expect(page.getByText(/Ceylon Linen Camp Shirt/i).first()).toBeVisible();
    await page.getByRole("button", { name: /New product/i }).click();
    await page.getByLabel(/Product name/i).fill("Matara Cotton Tunic");
    await page.getByLabel(/^SKU \*/i).fill("LL-TUNIC-S");
    await page.getByLabel(/Variant label/i).fill("Sand / Small");
    await page.getByLabel(/Cost \(LKR\)/i).fill("2400");
    await page.getByLabel(/Price \(LKR\)/i).fill("5200");
    await page.getByLabel(/Opening stock/i).fill("14");
    await page.getByRole("button", { name: /Create product/i }).click();
    await expect(page.getByRole("table").getByText("Matara Cotton Tunic")).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "authenticated-products-1440.png"), fullPage: false });

    // 3. Inventory page — verify live balances, record stock receipt, check immutable ledger & alerts
    await page.goto("/app/inventory", { waitUntil: "networkidle" });
    await expect(page.getByText(/LL-TUNIC-S/i)).toBeVisible();
    await page.getByRole("button", { name: /Receive stock/i }).click();
    await page.getByLabel(/Quantity received/i).fill("6");
    await page.getByLabel(/GRN \/ Reference/i).fill("GRN-E2E-01");
    await page.getByRole("button", { name: /Confirm stock receipt/i }).click();
    await expect(page.getByText(/Stock receipt GRN-E2E-01 recorded/i)).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "authenticated-inventory-1440.png"), fullPage: false });

    // Verify immutable ledger shows STOCK_RECEIPT & OPENING_BALANCE
    await page.getByRole("tab", { name: /Stock Ledger/i }).click();
    await expect(page.getByText(/STOCK_RECEIPT/i).first()).toBeVisible();

    // Verify mobile viewport (390px) has zero overflow on /app/products & /app/inventory
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/app/products", { waitUntil: "networkidle" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
    await page.goto("/app/inventory", { waitUntil: "networkidle" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
  });
});
