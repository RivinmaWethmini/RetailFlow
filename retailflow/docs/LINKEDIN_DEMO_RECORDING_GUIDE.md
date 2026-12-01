# Velnora — LinkedIn Product Showcase & Recording Guide

> **Disclosure:** The **Lanka Linen Co.** showcase workspace and all products, stock levels, sales, invoices, and customer names populated by `populate-showcase-data.ts` are **fictional demonstration records** created strictly to showcase Velnora's commercial workflows. Do not claim these metrics as live customer revenue or real testimonials.

---

## 1. Pre-Recording Setup (Repeatable & Safe)

1. **Start the local production stack:**
   ```powershell
   cd velnora-api
   npx tsx scripts/start-local-stack.ts
   ```
   Wait until both `http://localhost:4000/api/v1/health/ready` and `http://localhost:3000` are ready.

2. **Reset ONLY the fictional showcase store to a fresh, camera-ready state:**
   ```powershell
   cd velnora-api
   npm run showcase:reset
   ```
   - Affects **only** the fictional `Lanka Linen Co.` showcase tenant (`11111111-1111-4111-8111-111111111111`).
   - Never modifies other workspaces or registered businesses.
   - Populates 10 boutique products with real studio photography, 10 retail categories, 4 suppliers, 8 completed sales across multiple days (with a 7-day sales trend), 1 partial return, 1 active cashier shift, 1 held cart, 1 supplier stock receipt, and low-stock alerts.

3. **Sign in BEFORE hitting Record (never expose credentials or terminals on video):**
   - Open `http://localhost:3000/login` in a clean browser profile (bookmarks bar hidden, browser zoom at 100%, DevTools closed).
   - Sign in as the showcase owner before starting the recording, then open a second tab or side-by-side window at `http://localhost:3000/display` for the customer-facing display shot.

---

## 2. Recommended Recording Settings (OBS Studio / Built-in Recorder)

- **Resolution:** `1920 × 1080` (16:9 widescreen — crisp on LinkedIn desktop & mobile feeds).
- **Frame rate:** `60 fps` (or `30 fps` for smaller uploads).
- **Capture source:** Browser **Window Capture** (crops out Windows taskbar, IDE, terminal windows, and notifications automatically).
- **Audio:** Clean voiceover or subtle ambient music track with concise on-screen captions highlighting each capability.

---

## 3. 60–90 Second Showcase Shot List

| Timestamp | Route | What to Show |
| --- | --- | --- |
| **0:00 – 0:08** | `/` | **Marketing Homepage:** Smooth scroll across the Velnora hero, typography, and interactive retail preview. |
| **0:08 – 0:18** | `/app` | **Live Business Dashboard:** Highlight Today's Sales, Net Sales, Cash vs. Card/Bank collection, Estimated Gross Profit, Recent Sales Trend chart, Top-Selling Products, and Recent Transactions. |
| **0:18 – 0:28** | `/app/products` | **Product Catalogue with Real Photography:** Show the clean Grid view with studio product photos, category filter, and toggle briefly to Table view. |
| **0:28 – 0:40** | `/app/products` | **Add Product & Variant Matrix:** Click **Add product**, drag in a real photo, switch to **Size & colour matrix**, select `S / M / L` and a colour swatch, click **Generate variants** to show instant SKU matrix creation and live margin preview. |
| **0:40 – 0:48** | `/app/inventory` | **Inventory & Stock Receiving:** Show Stock Balances across locations, Low-stock Alerts & Reorder Suggestions, and Stock Movement History (clean labels, zero technical jargon). |
| **0:48 – 1:02** | `/app/pos` | **Production POS with Split Payment:** Click a multi-variant item (*Galle Breeze Linen Midi Dress*), pick a size, show **Held carts (1)**, add a **Split payment** (Card + Cash) showing automatic change calculation, and click **Complete sale**. |
| **1:02 – 1:08** | `/display` | **Customer-Facing Display:** Show the live customer screen updating with items, total due, and payment confirmation. |
| **1:08 – 1:16** | `/app/pos` → `/receipt/live/[token]` | **Thermal Receipt, A4 Invoice & QR Digital Receipt:** Toggle between Thermal Receipt and A4 Invoice, then click **Digital receipt** to open the clean PII-free public QR receipt link. |
| **1:16 – 1:24** | `/app/orders` | **Order History & Partial Return:** Open an order -> click **Process return** -> return 1 resellable item -> show the instant refund confirmation and status update. |
| **1:24 – 1:30** | `/app` & `/app/payments` | **Updated Metrics & Shift Reconciliation:** Return to Overview and Payments to show updated net sales, stock restock reflected automatically, and active cashier drawer balance. |

---

## 4. Visual Hygiene Checklist Before Posting

- [ ] No passwords, email addresses, terminal windows, or browser DevTools visible in any frame.
- [ ] Zero raw technical terms or underscore tokens (`STOCK_RECEIPT`, `PostgreSQL`, `Phase 3.x`) visible.
- [ ] Mention briefly in the LinkedIn caption that sample store data is fictional demonstration data.
