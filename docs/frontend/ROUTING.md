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

| Route | Page | Auth |
|---|---|---|
| `/admin` | Dashboard | Admin/Moderator |
| `/admin/dealers` | Dealer list | Admin/Moderator |
| `/admin/dealers/[id]` | Dealer review | Admin/Moderator |
| `/admin/products` | Product catalog admin | Admin/Moderator |
| `/admin/categories` | Categories | Admin |
| `/admin/brands` | Brands | Admin |
| `/admin/match-requests` | Product requests | Moderator/Admin |
| `/admin/ads` | Advertisements | Admin |
| `/admin/plans` | Plans | Admin |
| `/admin/complaints` | Complaints | Moderator/Admin |
| `/admin/settings` | System settings | Admin/Super Admin |

## 6. Route protection

- `middleware.ts` does a **cheap** session check: presence and basic validity, redirect to `/login`.
- Real authorization is enforced by the API `[ARCHITECTURE_DECISION]`.
- Dealer routes require a dealer membership; admin routes require the relevant permission.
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
