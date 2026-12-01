# Velnora — Product Photography Licensing & Attribution

## 1. Demo Storefront & Interactive Sandbox Photography

All 10 studio product photographs located in [`retailflow/public/products/`](../public/products/) are **original, AI-generated neutral-backdrop studio assets** created specifically for Velnora's public marketing preview and interactive demo sandbox (`/`, `/demo`, `/demo/app/*`). No third-party copyrighted store photography was scraped or hotlinked.

| Asset | Dimensions / Size | Product Categories Covered | Source & License |
|---|---|---|---|
| `linen-shirt.jpg` | 720px max, ~27 KB | Shirts, Linen & Resort Wear | Original Velnora studio asset (commercially permitted) |
| `cotton-tee.jpg` | 720px max, ~18 KB | T-Shirts, Knit Polo, Basics | Original Velnora studio asset (commercially permitted) |
| `hoodie.jpg` | 720px max, ~27 KB | Hoodies & Sweatshirts | Original Velnora studio asset (commercially permitted) |
| `midi-dress.jpg` | 720px max, ~29 KB | Dresses, Resort Wear | Original Velnora studio asset (commercially permitted) |
| `trousers.jpg` | 720px max, ~21 KB | Trousers, Chinos, Shorts | Original Velnora studio asset (commercially permitted) |
| `denim-jacket.jpg` | 720px max, ~52 KB | Outerwear & Jackets | Original Velnora studio asset (commercially permitted) |
| `canvas-tote.jpg` | 720px max, ~32 KB | Handbags & Totes | Original Velnora studio asset (commercially permitted) |
| `dad-cap.jpg` | 720px max, ~37 KB | Caps & Headwear | Original Velnora studio asset (commercially permitted) |
| `leather-sneaker.jpg` | 720px max, ~27 KB | Footwear | Original Velnora studio asset (commercially permitted) |
| `cosmetics-set.jpg` | 720px max, ~25 KB | Cosmetics, Skincare & General Retail | Original Velnora studio asset (commercially permitted) |

## 2. Authenticated Customer Product Photographs

- Real business workspaces (`/app/*`) **never** auto-populate with demo photographs.
- Business owners upload their own product photographs (JPEG, PNG, WebP up to 8 MB, max 5 photos per product) via desktop drag-and-drop, file browser, or mobile device camera (`capture="environment"`).
- Uploaded images are validated via magic bytes and image-header dimensions (blocking decompression bombs and non-image payloads), stripped of EXIF/GPS metadata, stored under tenant-scoped randomized UUID paths on local persistent storage (`velnora-api/storage/uploads/<tenantId>/`, excluded from Git), and streamed only to authenticated members of the owning tenant.
- The optional fictional **Lanka Linen Co.** LinkedIn showcase script (`npm run showcase:populate` / `npm run showcase:reset`) uploads copies of these same 10 original studio photographs through the real media security pipeline for demonstration purposes only.

## 3. Locally Hosted Typography Assets (`retailflow/src/app/fonts/`)

To prevent external font downloads from blocking offline or CI production builds, Velnora self-hosts three compact variable `.woff2` font files via `next/font/local`:

| Font File | Size | Typeface | License |
|---|---|---|---|
| `inter-latin.woff2` | 47.1 KB | Inter (Variable 400–700) | SIL Open Font License 1.1 |
| `fraunces-latin.woff2` | 65.7 KB | Fraunces (Variable 400–700) | SIL Open Font License 1.1 |
| `noto-sans-sinhala.woff2` | 126.9 KB | Noto Sans Sinhala (Variable 400–700) | SIL Open Font License 1.1 |
