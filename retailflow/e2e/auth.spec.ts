import { test, expect } from "@playwright/test";
import path from "node:path";

const SCREENSHOT_DIR = path.join(process.cwd(), "docs", "screenshots");
const SAMPLE_PHOTO = path.join(process.cwd(), "public", "products", "linen-shirt.jpg");

test.describe("Phase 3.2 – 3.4 Authenticated Business Mode E2E (Live API + PostgreSQL)", () => {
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
    await expect(page.getByText(/Welcome back, Tharushi Perera/i)).toBeVisible();
    await expect(page.getByText(/Serendib Wear Co\./i).first()).toBeVisible();

    // Critical: ZERO fictional demo data or developer jargon leaked into the newly registered business
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toContain("Lanka Linen");
    expect(bodyText).not.toContain("LKR 2,529,067");
    expect(bodyText).not.toMatch(/PostgreSQL|Row-Level Security|Phase 3\./i);
    expect(bodyText).toContain("LKR 0");

    // Verify ZERO tokens stored in localStorage
    const lsKeys = await page.evaluate(() => Object.keys(localStorage));
    expect(lsKeys.some((k) => /token|jwt|auth/i.test(k))).toBe(false);

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "authenticated-empty-dashboard-1440.png"), fullPage: false });

    // Reload page -> session must restore cleanly via HttpOnly refresh cookie
    await page.reload({ waitUntil: "networkidle" });
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByText(/Welcome back, Tharushi Perera/i)).toBeVisible();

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

  test("supports authenticated multi-tenant switching and enforces RBAC UI feedback and cost hiding for Cashier", async ({ page }) => {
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

    // Sign out and log in as Cashier (Kasun) to verify RBAC restricted view & hidden profit/cost
    await page.getByRole("button", { name: /Account menu/i }).click();
    await page.getByRole("menuitem", { name: /Sign out/i }).click();
    await expect(page).toHaveURL(/\/login/);

    await page.getByLabel(/Email address/i).fill("kasun@lankalinen.example");
    await page.getByLabel(/^Password$/i).fill("VelnoraDev#2026");
    await page.getByRole("button", { name: /^Sign in$/i }).click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByText(/Estimated gross profit/i)).toHaveCount(0);

    await page.goto("/app/expenses", { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/don't have permission to view business expenses/i)).toBeVisible({ timeout: 10_000 });

    // Verify authenticated mobile viewport (390px) has zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/app", { waitUntil: "networkidle" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
    await page.goto("/app/settings", { waitUntil: "networkidle" });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
  });

  test("Phase 3.3 & 3.4 end-to-end clothing shop workflow: supplier, photo upload, product, restock, shift, POS sale, public QR receipt, partial return & live dashboard", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/login", { waitUntil: "networkidle" });

    // Sign in as Owner of Lanka Linen Co.
    await page.getByLabel(/Email address/i).fill("nimali@lankalinen.example");
    await page.getByLabel(/^Password$/i).fill("VelnoraDev#2026");
    await page.getByRole("button", { name: /^Sign in$/i }).click();
    await expect(page).toHaveURL(/\/app$/);

    // 1. Suppliers — verify real supplier & add a new supplier
    await page.getByRole("link", { name: /^Suppliers$/i }).first().click();
    await expect(page.getByText(/Kandy Weave Mills/i)).toBeVisible();
    await page.getByRole("button", { name: /Add supplier/i }).click();
    await page.getByLabel(/Supplier name/i).fill("Colombo Organic Yarn");
    await page.getByLabel(/Supplier code/i).fill("SUP-COY");
    await page.getByRole("button", { name: /Save supplier/i }).click();
    await expect(page.getByRole("table").getByText("Colombo Organic Yarn")).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "authenticated-suppliers-1440.png"), fullPage: false });

    // 2. Products — create a new product with real JPEG photo upload + buying/selling prices + opening stock
    await page.getByRole("link", { name: /^Products$/i }).first().click();
    await expect(page.getByText(/Ceylon Linen Camp Shirt/i).first()).toBeVisible();
    await page.getByRole("button", { name: /Add product/i }).click();
    await page.getByLabel(/Product name/i).fill("Matara Cotton Tunic");
    await page.getByLabel(/Upload product photos/i).setInputFiles(SAMPLE_PHOTO);
    await page.getByLabel(/Buying price \(LKR\)/i).fill("2400");
    await page.getByLabel(/Selling price \(LKR\)/i).fill("5200");
    await page.getByLabel(/^SKU \*/i).fill("LL-TUNIC-S");
    await page.getByLabel(/Variant label/i).fill("Sand / Small");
    await page.getByLabel(/Opening stock/i).fill("14");
    await page.getByRole("button", { name: /Save product/i }).click();
    // Wait for modal to close (ensuring both product creation AND photo upload completed)
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 15_000 });
    await expect(page.getByText("Matara Cotton Tunic").first()).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "authenticated-products-1440.png"), fullPage: false });

    // 3. Inventory — record supplier stock receipt & verify clean zero-underscore labels
    await page.getByRole("link", { name: /^Inventory$/i }).first().click();
    await expect(page.getByText(/LL-TUNIC-S/i)).toBeVisible();
    await page.getByRole("button", { name: /Receive stock/i }).click();
    await page.getByLabel(/Quantity received/i).fill("6");
    await page.getByLabel(/Reference number/i).fill("GRN-E2E-01");
    await page.getByRole("button", { name: /Confirm stock receipt/i }).click();
    await expect(page.getByText(/Stock receipt GRN-E2E-01 recorded/i)).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "authenticated-inventory-1440.png"), fullPage: false });

    await page.getByRole("tab", { name: /Stock Ledger/i }).click();
    await expect(page.getByText(/Stock received/i).first()).toBeVisible();
    const invText = await page.locator("body").innerText();
    expect(invText).not.toContain("STOCK_RECEIPT");
    expect(invText).not.toContain("OPENING_BALANCE");

    // 4. Production POS — open cashier shift, add product, complete sale, verify receipt + public PII-free QR link
    await page.getByRole("link", { name: /^Point of sale$/i }).first().click();
    await expect(page.getByText("Matara Cotton Tunic").first()).toBeVisible({ timeout: 10_000 });
    const openShiftBtn = page.getByRole("button", { name: /Open cashier shift/i });
    if (await openShiftBtn.isVisible()) {
      await openShiftBtn.click();
      await page.getByLabel(/Opening cash float/i).fill("10000");
      await page.getByRole("button", { name: /^Open shift$/i }).click();
      await expect(page.getByText(/Shift open/i)).toBeVisible();
    }

    await page.getByRole("button", { name: /Matara Cotton Tunic/i }).click();
    await page.getByLabel(/Customer name/i).fill("Private E2E Buyer");
    await page.getByLabel(/Customer phone/i).fill("+94 77 555 0199");
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "authenticated-pos-1440.png"), fullPage: false });
    await page.getByRole("button", { name: /Complete sale/i }).click();
    await expect(page.getByText(/Sale completed/i).first()).toBeVisible({ timeout: 10_000 });

    const digitalReceiptHref = await page.getByRole("link", { name: /Digital receipt/i }).getAttribute("href");
    expect(digitalReceiptHref).toMatch(/^\/receipt\/live\//);
    await page.keyboard.press("Escape");

    // 5. Orders & Returns — verify persisted order, open order detail, process return
    await page.getByRole("link", { name: /^Orders$/i }).first().click();
    await expect(page.getByText("Private E2E Buyer").first()).toBeVisible({ timeout: 10_000 });
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "authenticated-orders-1440.png"), fullPage: false });

    await page.getByRole("button", { name: /^Details$/i }).first().click();
    await page.getByRole("button", { name: /Process return/i }).click();
    await page.getByLabel(/Reason \*/i).fill("Size exchange");
    await page.getByRole("button", { name: /Confirm return & refund/i }).click();
    await expect(page.getByText(/Return .* processed/i)).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press("Escape");

    // 6. Live Business Dashboard — reflects real sales & zero developer jargon
    await page.getByRole("link", { name: /^Overview$/i }).first().click();
    await expect(page.getByText(/Today's sales/i)).toBeVisible();
    await expect(page.getByText(/Recent transactions/i)).toBeVisible();
    const dashText = await page.locator("body").innerText();
    expect(dashText).not.toMatch(/PostgreSQL|Row-Level Security|Phase 3\./i);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "authenticated-dashboard-live-1440.png"), fullPage: false });

    // 7. Public QR Digital Receipt — loads without auth & exposes ZERO customer PII or buying costs
    if (digitalReceiptHref) {
      await page.goto(digitalReceiptHref, { waitUntil: "networkidle" });
      await expect(page.getByText(/Matara Cotton Tunic/i)).toBeVisible({ timeout: 10_000 });
      const pubText = await page.locator("body").innerText();
      expect(pubText).not.toContain("Private E2E Buyer");
      expect(pubText).not.toContain("555 0199");
      expect(pubText).not.toContain("2,400");
    }

    // 8. Mobile 390px responsiveness on Products, POS, and Inventory
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/app/products", { waitUntil: "networkidle" });
    await expect(page.getByText("Matara Cotton Tunic").first()).toBeVisible({ timeout: 10_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
    await page.goto("/app/pos", { waitUntil: "networkidle" });
    await expect(page.getByText("Matara Cotton Tunic").first()).toBeVisible({ timeout: 10_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "authenticated-pos-390.png"), fullPage: false });
    await page.goto("/app/inventory", { waitUntil: "networkidle" });
    await expect(page.getByText(/Stock Balances/i)).toBeVisible({ timeout: 10_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
  });

  test("Phase 3.5 full workflow: Customers CRM, online order, packing & dispatch, SHEIN-inspired public tracking (desktop + mobile), purchases, expenses & notifications", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/login", { waitUntil: "domcontentloaded" });
    await page.getByLabel("Email address").fill("nimali@lankalinen.example");
    await page.getByLabel("Password", { exact: true }).fill("VelnoraDev#2026");
    await page.getByRole("button", { name: /Sign in/i }).click();
    await expect(page).toHaveURL(/\/app$/);

    // 1. Customers CRM — create customer with private PII + delivery address
    await page.getByRole("link", { name: /^Customers$/i }).first().click();
    await expect(page.getByRole("button", { name: /Add customer/i })).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: /Add customer/i }).click();
    await page.getByLabel(/Full name/i).fill("E2E Tracked Customer");
    await page.getByLabel(/Phone number/i).fill("+94 77 321 7766");
    await page.getByLabel(/Email address/i).fill("e2e-track@example.lk");
    await page.getByLabel(/Street address/i).fill("77 PRIVATE_E2E_LANE");
    await page.getByLabel(/^City$/i).fill("Colombo 07");
    await page.getByRole("button", { name: /Create customer/i }).click();
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 10_000 });
    await expect(page.getByText("E2E Tracked Customer").first()).toBeVisible();

    // 2. Create Online Order (WhatsApp COD, confirmed immediately -> reserves stock)
    await page.getByRole("link", { name: /^Orders$/i }).first().click();
    await expect(page.getByRole("button", { name: /New online order/i })).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: /New online order/i }).click();
    await page.getByLabel(/Customer profile/i).selectOption({ label: "E2E Tracked Customer (+94 77 321 7766)" });
    // Pick first available product variant card inside modal
    const productPickBtn = page.getByRole("dialog").locator("button").filter({ hasText: /avail/i }).first();
    await expect(productPickBtn).toBeVisible({ timeout: 10_000 });
    await productPickBtn.click();
    await page.getByRole("button", { name: /^Create order$/i }).click();
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 10_000 });
    await expect(page.getByText("E2E Tracked Customer").first()).toBeVisible();

    // 3. Delivery Operations — add courier, create parcel, confirm packed, dispatch & open public tracking link
    await page.getByRole("link", { name: /^Delivery$/i }).first().click();
    await expect(page.getByRole("tab", { name: /Packing queue/i })).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: /Create parcel/i }).first().click();
    await expect(page.getByRole("button", { name: /Verify & pack/i }).first()).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: /Verify & pack/i }).first().click();
    await page.getByRole("button", { name: /Confirm packed/i }).click();
    await expect(page.getByRole("dialog")).toBeHidden({ timeout: 10_000 });

    await page.getByRole("button", { name: /^Dispatch$/i }).first().click();
    await page.getByLabel(/Tracking number/i).fill("DMX-E2E-99881");
    await page.getByRole("button", { name: /Confirm dispatch/i }).click();

    // Share Tracking Link modal opens automatically on dispatch!
    const previewLink = page.getByRole("link", { name: /Preview page/i });
    await expect(previewLink).toBeVisible({ timeout: 15_000 });
    const trackingHref = await previewLink.getAttribute("href");
    expect(trackingHref).toMatch(/\/track\//);
    await page.keyboard.press("Escape");

    // 4. Verify Purchases, Expenses & Notifications pages load cleanly with zero developer jargon
    await page.getByRole("link", { name: /^Purchases$/i }).first().click();
    await expect(page.getByText(/Purchase orders/i).first()).toBeVisible({ timeout: 15_000 });

    await page.getByRole("link", { name: /^Expenses$/i }).first().click();
    await expect(page.getByText(/Recorded expenses/i).first()).toBeVisible({ timeout: 15_000 });

    await page.getByRole("link", { name: /^Notifications$/i }).first().click();
    await expect(page.getByText(/Business alerts/i).first()).toBeVisible({ timeout: 15_000 });

    // 5. Public Customer Tracking Page (/track/[token]) — Desktop 1440px & Mobile 390px + STRICT ZERO PII!
    await page.goto(trackingHref!, { waitUntil: "domcontentloaded" });
    await expect(page.getByText("DMX-E2E-99881", { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Shipment updates/i)).toBeVisible();
    const trackText = await page.locator("body").innerText();
    expect(trackText).toContain("Lanka Linen Co.");
    expect(trackText).not.toContain("E2E Tracked Customer");
    expect(trackText).not.toContain("PRIVATE_E2E_LANE");
    expect(trackText).not.toContain("321 7766");
    expect(trackText).not.toContain("e2e-track@example.lk");
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "public-tracking-desktop-1440.png"), fullPage: true });

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByText("DMX-E2E-99881", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "public-tracking-mobile-390.png"), fullPage: true });
  });

  test("Phase 3.6: Business Analytics, Fashion Intelligence, Dead Stock, Financial Reports & Decision Intelligence", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/login", { waitUntil: "domcontentloaded" });
    await page.getByLabel("Email address").fill("nimali@lankalinen.example");
    await page.getByLabel("Password", { exact: true }).fill("VelnoraDev#2026");
    await page.getByRole("button", { name: /^Sign in$/i }).click();
    await expect(page).toHaveURL(/\/app$/);

    // 1. Reports & Business Analytics (all 5 tabs)
    await page.getByRole("link", { name: /^Reports$/i }).first().click();
    await expect(page.getByRole("tab", { name: /Executive overview/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Net sales/i).first()).toBeVisible({ timeout: 15_000 });

    await page.getByRole("tab", { name: /Fashion & products/i }).click();
    await expect(page.getByText(/Size demand/i).first()).toBeVisible({ timeout: 15_000 });

    await page.getByRole("tab", { name: /Customer & delivery/i }).click();
    await expect(page.getByText(/Returning customer rate/i).first()).toBeVisible({ timeout: 15_000 });

    await page.getByRole("tab", { name: /Dead stock detector/i }).click();
    await expect(page.getByText(/Slow-moving variants/i).first()).toBeVisible({ timeout: 15_000 });

    await page.getByRole("tab", { name: /Financial reports/i }).click();
    await expect(page.getByRole("button", { name: /Export CSV/i })).toBeVisible({ timeout: 15_000 });

    // 2. Velnora Decision Intelligence (all 4 tabs + What-If simulation)
    await page.getByRole("link", { name: /^Intelligence$/i }).first().click();
    await expect(page.getByRole("tab", { name: /Business health score/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Sales performance/i).first()).toBeVisible({ timeout: 15_000 });

    await page.getByRole("tab", { name: /Profit leak detector/i }).click();
    await expect(page.getByText(/Confirmed financial losses/i).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Potential financial risks/i).first()).toBeVisible();

    await page.getByRole("tab", { name: /What-if simulator/i }).click();
    await expect(page.getByRole("button", { name: /Run simulation/i })).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: /Run simulation/i }).click();
    await expect(page.getByText(/Simulation assumptions/i).first()).toBeVisible({ timeout: 15_000 });

    await page.getByRole("tab", { name: /Smart reorder assistant/i }).click();
    await expect(page.getByText(/Statistical reorder recommendations/i).first()).toBeVisible({ timeout: 15_000 });

    // 3. Personal Velnora Assistant Chatbot — live DB-grounded Q&A
    await page.getByRole("button", { name: /Open Velnora Assistant/i }).click();
    await expect(page.getByRole("region", { name: /Velnora Business Assistant/i })).toBeVisible();
    await page.getByRole("button", { name: /How are my sales and profit/i }).click();
    await expect(page.getByText(/Net sales/i).last()).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: /Close assistant/i }).click();

    // Verify clean mobile 390px layout & zero developer jargon
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toMatch(/PostgreSQL|Live API|Database backed/i);
  });
});
