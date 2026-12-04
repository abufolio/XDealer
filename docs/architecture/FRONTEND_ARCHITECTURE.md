# Frontend Architecture

## 1. Stack

| Concern | Choice | Status |
|---|---|---|
| Framework | Next.js (App Router) | `[FROM_TZ §8.3]` |
| Language | TypeScript | `[FROM_TZ §8.3]` |
| Styling | Tailwind CSS | `[FROM_TZ §8.3]` |
| Components | shadcn/ui | `[PROPOSED]` |
| Icons | Lucide React | `[PROPOSED]` |
| Data fetching | Server Components + server actions/route handlers calling the API | `[ARCHITECTURE_DECISION]` |
| Forms | react-hook-form + zod | `[PROPOSED]` |
| i18n | next-intl | `[PROPOSED]` |
| Charts | Recharts | `[PROPOSED]` |

## 2. Experience split

Three primary experiences, one Next.js application `[FROM_TZ §2]`:

| Experience | Base path | Auth |
|---|---|---|
| XDealer Store | `/` (public), `/account` | Optional (guest allowed) |
| XDealer Dealer | `/dealer` | Required, dealer company |
| XDealer Admin | `/admin` | Required, moderator/admin |
| Telegram Mini App | Reuses `/` inside Telegram WebView | Telegram initData |

The Mini App **must** reuse the store experience — not a separate implementation (ADR-004).

## 3. Feature-based structure (proposed)

```
web/
├── app/
│   ├── (public)/            # home, search, product, dealer profile
│   ├── (store)/account/     # favorites, recently viewed, contacts, settings
│   ├── (dealer)/dealer/     # dashboard, products, offers, promotions, import, analytics, plan
│   ├── (admin)/admin/       # dashboard, dealers, catalog, brands, ads, plans, complaints
│   ├── api/                 # thin BFF route handlers if needed
│   └── layout.tsx
├── src/
│   ├── components/ui/       # shadcn primitives
│   ├── components/shared/   # header, footer, search box, cards, empty states
│   ├── features/
│   │   ├── catalog/
│   │   ├── search/
│   │   ├── offers/
│   │   ├── dealer/
│   │   ├── admin/
│   │   ├── auth/
│   │   └── telegram/
│   ├── lib/                 # api client, formatting, unit conversion, freshness labels
│   ├── hooks/
│   ├── messages/            # uz-Latn.json, ru.json
│   └── styles/
└── middleware.ts            # route protection hints (not authorization)
```

Details: [frontend/APPLICATION_STRUCTURE.md](../frontend/APPLICATION_STRUCTURE.md).

## 4. Server vs client components

- **Server Components** for catalog pages, product detail, dealer profile, initial data fetching.
- **Client Components** for interactive search filters, comparison tables, forms, charts, mini-app detection.
- Business logic lives in the API. The frontend does **not** enforce business rules; it renders them.

## 5. Data access

```mermaid
flowchart LR
    Page["Server Component"] --> Client["API client (fetch)"]
    Client -->|"HTTPS + JWT (cookie)"| API["NestJS /api/v1"]
    API --> JSON
    JSON --> Page
    Interactive["Client Component"] -->|"fetch /api/v1"| API
```

- Access token in an httpOnly cookie; the browser never stores it in `localStorage`.
- Refresh handled by the auth route/edge middleware.
- Errors mapped to localized UI states.

## 6. Rendering and caching

| Page | Strategy |
|---|---|
| Home page | Dynamic with cached catalog blocks (short TTL). |
| Search results | Dynamic, server-side pagination. |
| Product detail | Revalidated periodically; prices always fresh. |
| Dealer dashboard | Dynamic, private. |
| Admin | Dynamic, private. |

Rule: price data is never cached longer than the freshness rules allow; stale prices must not be shown as current.

## 7. Localization

- Locales: `uz-Latn` (default), `ru`.
- Locale stored in user profile; overridable by URL segment or cookie.
- All strings in message catalogs; no hard-coded UI text.
- Product names may have translations per locale; search across locales.

## 8. Permission-aware UI

- The UI hides actions the user cannot perform, but this is **cosmetic only**.
- Every action is re-checked on the API.
- See [AUTHORIZATION](../backend/AUTHORIZATION.md).

## 9. Telegram environment detection

- Detect Telegram WebApp via `window.Telegram.WebApp.initData`.
- Send `initData` to the API for verification at session bootstrap.
- Never trust the frontend's claimed identity.
- See [TELEGRAM_ARCHITECTURE.md](TELEGRAM_ARCHITECTURE.md).

## 10. Accessibility and responsive

- Mobile-first layouts; search on the first screen.
- Touch targets ≥ 44px for Call/Telegram.
- Keyboard navigation and focus states in forms.
- See [RESPONSIVE_DESIGN.md](../frontend/RESPONSIVE_DESIGN.md).
