# Velnora — Design Reference Analysis & Implementation Plan

> **Status of the reference analysis.** Live browser inspection of `https://www.onfixsuite.com/` remained unavailable due to Chrome remote-debugging permissions, and by product owner decision this does not block development. Design tokens and layout rhythm translate the brief's stated qualities of the reference (editorial typography, generous spacing, interactive product storytelling, offline simulation) into an original **Velnora** visual identity.

## 1. Brand & Visual Identity (Phase 3.0 Rebrand)

- **Product name**: Velnora
- **Display wordmark**: `velnora` (lowercase, paired with an original minimalist geometric **V** monogram)
- **Product category**: Intelligent Business Suite
- **Primary tagline**: Clarity in every business decision.
- **Secondary tagline**: Every sale, every customer, every decision — connected.
- **Intelligence assistant**: Velnora Intelligence
- **Colour palette**: Deep Forest `#143D32`, Emerald `#287D61`, Warm Ivory `#F8F7F2`, Soft Sage `#DCE9DF`, Charcoal `#172620`, Champagne `#D4BB91`, White `#FFFFFF`.

## 2. Typography (Open-Licence Google Fonts)

- **Editorial Display**: `Fraunces` (optical-size variable serif)
- **UI & Body**: `Inter` with tabular numerals (`tnum`) for all LKR and metric values
- **Sinhala Support**: `Noto Sans Sinhala` with system fallbacks (`Nirmala UI`, `Iskoola Pota`)
- Fluid `clamp()` headings, restrained Motion animations respecting `prefers-reduced-motion`, minimum 44px touch targets on mobile.

## 3. Workspace Layout (Phases 1–3.1)

```
Retail Project/
  retailflow/        Next.js 15 frontend web & PWA app (package: velnora-web; directory preserved)
  velnora-api/       NestJS modular monolith backend + Prisma + PostgreSQL 16 RLS (Phase 3.1)
  docker-compose.yml Local PostgreSQL 16 database infrastructure
  .env.example       Safe environment template without real secrets
```
