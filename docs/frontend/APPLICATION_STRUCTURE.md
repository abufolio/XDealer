# Frontend Application Structure

One main Next.js application at `apps/web` serving store, dealer and admin experiences `[FROM_TZ §2]`. Admin may
use separate routes, layouts, guards and feature boundaries, but is not a separate MVP web application. Telegram
Mini App support is optional/deferred, not required for MVP.

## 1. Directory layout (proposed)

```
apps/web/
├── app/
│   ├── layout.tsx                 # root layout, locale, theme
│   ├── globals.css
│   ├── (public)/
│   │   ├── page.tsx               # home
│   │   ├── search/page.tsx
│   │   ├── products/[id]/page.tsx
│   │   ├── dealers/[id]/page.tsx
│   │   └── promotions/page.tsx
│   ├── (auth)/
│   │   ├── login/page.tsx
│   │   ├── register/page.tsx
│   │   └── register/dealer/page.tsx
│   ├── (store)/
│   │   └── account/
│   │       ├── page.tsx
│   │       ├── favorites/page.tsx
│   │       ├── recently-viewed/page.tsx
│   │       ├── contacts/page.tsx
│   │       └── settings/page.tsx
│   ├── (dealer)/
│   │   └── dealer/
│   │       ├── page.tsx           # dashboard
│   │       ├── products/page.tsx
│   │       ├── offers/page.tsx
│   │       ├── offers/[id]/page.tsx
│   │       ├── promotions/page.tsx
│   │       ├── import/page.tsx
│   │       ├── analytics/page.tsx
│   │       ├── staff/page.tsx
│   │       ├── regions/page.tsx
│   │       ├── plan/page.tsx
│   │       └── settings/page.tsx
│   ├── (admin)/                  # approved MVP target; not implemented yet
│   │   └── admin/
│   │       ├── layout.tsx        # AdminShell, session/permission discovery
│   │       ├── page.tsx          # shell/landing; no dashboard stats in MVP
│   │       ├── companies/page.tsx
│   │       └── companies/[companyId]/page.tsx
│   │       # Deferred admin modules: products, categories, brands,
│   │       # match-requests, ads, plans, complaints, settings, audit
│   └── api/                       # thin BFF routes if needed
├── src/
│   ├── components/
│   │   ├── ui/                    # shadcn primitives
│   │   └── shared/                # header, footer, cards, states
│   ├── features/
│   │   ├── auth/
│   │   ├── catalog/
│   │   ├── search/
│   │   ├── offers/
│   │   ├── favorites/
│   │   ├── dealer/
│   │   ├── admin/
│   │   ├── promotions/
│   │   └── telegram/
│   ├── lib/
│   │   ├── api/                   # typed client, endpoints
│   │   ├── format/                # money, date, units
│   │   ├── units/                 # conversion helpers (display only)
│   │   └── freshness/             # labels and badges
│   ├── hooks/
│   ├── messages/
│   │   ├── uz-Latn.json
│   │   └── ru.json
│   └── styles/
├── middleware.ts
└── public/
```

`[PROPOSED]` structure; module boundaries are the important part, not the exact folders.

> **Admin Panel status (2027-01-01 / ADMIN-06):** The approved MVP route/component target is documented in
> [`ADMIN_PANEL_ARCHITECTURE_V1.md`](../architecture-review/ADMIN_PANEL_ARCHITECTURE_V1.md). ADMIN-06 implements the `/admin`
> shell/landing, `features/admin`, permission-aware navigation and loading/denied/error states using `GET /api/v1/auth/me`,
> the existing UI primitives, memory-only session store and Uzbek/Russian dictionaries. Dealer list/detail routes
> (`/admin/companies`, `/admin/companies/[companyId]`) remain ADMIN-07/08 scope and are not implemented. See
> [`ADMIN_06_FRONTEND_FOUNDATION.md`](../architecture-review/ADMIN_06_FRONTEND_FOUNDATION.md).

## 2. Feature module shape

```
features/catalog/
├── components/       # ProductCard, ProductGrid, PriceTable, FreshnessBadge
├── api/              # query functions calling /api/v1
├── types/            # DTO types
├── hooks/            # useProduct, useSearch
└── index.ts          # public surface
```

- A feature never imports another feature's internals; only its `index.ts` exports.
- Shared visual primitives live in `components/ui`.

## 3. Shared components

| Component | Responsibility |
|---|---|
| `AppHeader` | Logo, search, language switch and account menu; Telegram-aware only if Mini App support is approved. |
| `SearchBar` | Query input, barcode mode, suggestions. |
| `ProductCard` | Image, name, brand, size, dealer count, lowest price, freshness. |
| `DealerOfferCard` | Price, unit, min order, regions, contact buttons. |
| `FreshnessBadge` | Fresh / update / stale / excluded state. |
| `PriceWithUnit` | Money formatting + unit label. |
| `EmptyState` | Empty results / no favorites. |
| `ErrorState` | Localized error + retry. |
| `LoadingSkeleton` | Page/card loading. |
| `AdSlot` | Labeled advertisement. |
| `Pagination` | Server-side pages. |
| `PermissionGate` | Hides UI actions (cosmetic only). |
| `TelegramProvider` | Optional integration; used only if Mini App support is approved. |

## 4. API client

- Typed `fetch` wrapper with base URL from env.
- Attaches credentials (cookies), not tokens in headers.
- Handles 401 → refresh once.
- Maps error envelope to a typed `ApiError`.
- Server components call the API directly; client components use the same client module.

## 5. Configuration

| Var | Purpose |
|---|---|
| `NEXT_PUBLIC_API_BASE_URL` | API base (`/api/v1`) |
| `NEXT_PUBLIC_TELEGRAM_BOT_USERNAME` | Optional Mini App deep links; not required for MVP |
| `NEXT_PUBLIC_MAP_PROVIDER_KEY` | Map display |
| `NEXT_PUBLIC_DEFAULT_LOCALE` | `uz-Latn` |

No secrets in `NEXT_PUBLIC_*`.

The target repository workspace also contains `apps/api`, `packages/shared` and `packages/config`. The Web
application may depend on framework-independent exports from `packages/shared` and tooling configuration from
`packages/config`; it must not import API application internals. These paths describe the target only and do not
create or move repository directories.

## 6. What must not live in the frontend

- Price comparison rules.
- Freshness thresholds.
- Authorization decisions.
- Product matching.
- Any business rule that must be enforced.
