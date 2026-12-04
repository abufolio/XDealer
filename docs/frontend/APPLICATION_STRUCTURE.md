# Frontend Application Structure

One Next.js application serving store, dealer and admin experiences `[FROM_TZ §2]`.

## 1. Directory layout (proposed)

```
web/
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
│   ├── (admin)/
│   │   └── admin/
│   │       ├── page.tsx
│   │       ├── dealers/page.tsx
│   │       ├── dealers/[id]/page.tsx
│   │       ├── products/page.tsx
│   │       ├── categories/page.tsx
│   │       ├── brands/page.tsx
│   │       ├── match-requests/page.tsx
│   │       ├── ads/page.tsx
│   │       ├── plans/page.tsx
│   │       ├── complaints/page.tsx
│   │       └── settings/page.tsx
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
| `AppHeader` | Logo, search, language switch, account menu, Telegram-aware. |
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
| `TelegramProvider` | Detects Mini App, exposes WebApp. |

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
| `NEXT_PUBLIC_TELEGRAM_BOT_USERNAME` | Mini App deep links |
| `NEXT_PUBLIC_MAP_PROVIDER_KEY` | Map display |
| `NEXT_PUBLIC_DEFAULT_LOCALE` | `uz-Latn` |

No secrets in `NEXT_PUBLIC_*`.

## 6. What must not live in the frontend

- Price comparison rules.
- Freshness thresholds.
- Authorization decisions.
- Product matching.
- Any business rule that must be enforced.
