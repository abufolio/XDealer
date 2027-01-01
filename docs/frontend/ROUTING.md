# Routing

App Router routes grouped by experience. All routes are listed in
[ui-ux/NAVIGATION_MAP.md](../ui-ux/NAVIGATION_MAP.md).

## 1. Public (store) routes

| Route | Page | Auth | Notes |
|---|---|---|---|
| `/` | Home | Guest | Search, categories, deals, nearby dealers. |
| `/search?q=&region=&brand=&category=&sort=&page=` | Search results | Guest | URL-driven filters. |
| `/products/[id]` | Product detail | Guest | Offers by dealers. |
| `/dealers/[id]` | Dealer profile | Guest | Contact buttons. |
| `/promotions` | Promotions | Guest | Active promotions. |
| `/categories/[slug]` | Category listing | Guest | Subcategories + products. |
| `/map` | Dealer map | Guest | Region/district filter. |

## 2. Auth routes

| Route | Page |
|---|---|
| `/login` | Phone OTP login |
| `/register` | Store registration |
| `/register/dealer` | Dealer registration |
| `/verify` | OTP verification step |

## 3. Store account routes

| Route | Page | Auth |
|---|---|---|
| `/account` | Store profile | Store |
| `/account/favorites` | Favorite products/dealers | Store |
| `/account/recently-viewed` | Recently viewed | Store |
| `/account/contacts` | Contact history | Store |
| `/account/settings` | Notification/language | Store |

## 4. Dealer routes

| Route | Page | Auth |
|---|---|---|
| `/dealer` | Dashboard | Dealer |
| `/dealer/products` | Product list/offers | Dealer |
| `/dealer/products/new` | Add product (catalog pick) | Dealer |
| `/dealer/offers` | Offers list | Dealer |
| `/dealer/offers/[id]` | Edit offer/price | Dealer |
| `/dealer/promotions` | Promotions | Dealer |
| `/dealer/promotions/new` | Create promotion | Dealer |
| `/dealer/import` | Excel import | Dealer |
| `/dealer/analytics` | Statistics | Dealer |
| `/dealer/staff` | Staff | Dealer owner |
| `/dealer/regions` | Service regions | Dealer |
| `/dealer/plan` | Subscription | Dealer owner |
| `/dealer/settings` | Company profile | Dealer |

## 5. Admin routes

**Status (2027-01-01 / ADMIN-06):** `/admin` is implemented as the permission-aware admin shell/landing (foundation only,
no statistics and no dealer workflows). `/admin/companies` and `/admin/companies/[companyId]` remain not implemented and are
ADMIN-07/08 scope. The approved Admin Panel MVP target and canonical mapping are in
[`ADMIN_PANEL_ARCHITECTURE_V1.md`](../architecture-review/ADMIN_PANEL_ARCHITECTURE_V1.md) and `ODR-ADMIN-03`/`ODR-ADMIN-12`;
implementation evidence is in [`ADMIN_06_FRONTEND_FOUNDATION.md`](../architecture-review/ADMIN_06_FRONTEND_FOUNDATION.md).

Approved Admin Panel MVP target routes (`/admin` implemented in ADMIN-06; dealer routes not implemented):

| Route | Page | Auth |
|---|---|---|
| `/admin` | Admin shell/landing (no dashboard statistics in MVP; may redirect to `/admin/companies`) | Any authenticated platform admin permission; backend authoritative |
| `/admin/companies` | Dealer moderation queue/list with search, status filter, pagination | Platform `dealer:read` |
| `/admin/companies/[companyId]` | Dealer detail and moderation actions | Read: platform `dealer:read`; actions: platform `dealer:moderate` |

Deferred/planned admin routes (not implemented, outside current MVP):

| Route | Page | Auth |
|---|---|---|
| `/admin/products` | Product catalog admin | Deferred |
| `/admin/categories` | Categories | Deferred |
| `/admin/brands` | Brands | Deferred |
| `/admin/match-requests` | Product requests | Deferred |
| `/admin/ads` | Advertisements | Deferred |
| `/admin/plans` | Plans | Deferred |
| `/admin/complaints` | Complaints | Deferred |
| `/admin/settings` | System settings | Deferred |

The earlier `/admin/dealers` and `/admin/dealers/[id]` paths are superseded by `/admin/companies` and
`/admin/companies/[companyId]` (`ODR-ADMIN-03`). `GET /api/v1/admin/companies` requires platform `dealer:read`; the
five existing moderation POST actions require platform `dealer:moderate` and do not require `dealer:read`. Frontend
permission checks are UX only.

## 6. Route protection

- `[PROPOSED]` `middleware.ts` does a **cheap** session check: presence and basic validity, redirect to `/login`.
  Current web implementation keeps session memory-only and uses client-side `useRequireSession` for presentation
  redirect; do not claim a server middleware guard exists until implemented.
- Real authorization is enforced by the API `[ARCHITECTURE_DECISION]`.
- Dealer routes require a dealer membership; admin routes require the relevant platform permission. The approved
  future `GET /api/v1/auth/me` supports frontend permission discovery; roles/permissions are not read from JWTs.
- Unverified dealers see a "pending verification" banner, not the dashboard data.

## 7. URL and i18n

- Locale is a cookie/profile setting, not a URL prefix `[PROPOSED]` (simpler URLs; switch is in the header).
- `[ASSUMPTION]` If SEO requires locale prefixes, `/uz/` and `/ru/` can be added with a redirect.
- All filter/sort state lives in the URL (`?region=...&sort=price_asc&page=2`) so it is shareable.

## 8. Deep links

| Link | Target |
|---|---|
| `t.me/<bot>?startapp=product_<id>` | Open product in Mini App |
| `t.me/<bot>?startapp=dealer_<id>` | Open dealer profile in Mini App |
| `t.me/<bot>?startapp=search_<query>` | Open search in Mini App |
| `https://xdealer.uz/products/<id>` | Public web product |

Deep-link payloads are validated against the user's access.

## 9. Redirects

| Condition | To |
|---|---|
| Dealer logging in | `/dealer` |
| Store logging in | `/` |
| Admin logging in | `/admin` |
| Guest opening `/account` | `/login?next=...` |
| Dealer opening store-only page | allowed (store experience is public) |
| Store opening `/dealer` | 403 page |

## 10. 404 and error routes

- `not-found.tsx` for unknown routes.
- `error.tsx` for runtime errors.
- `forbidden.tsx` for authorization failures.
