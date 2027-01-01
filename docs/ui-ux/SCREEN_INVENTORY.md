# Screen Inventory

Every screen with route, purpose, roles, components, data, API dependencies and required states.
This inventory answers the TZ's request for a UI/UX screen list `[FROM_TZ §22]`.

Legend: L=loading, E=empty, R=error, M=mobile behavior.

## A. Public store interface

### S-01 Home — `/`
- Purpose: entry point; search and discovery `[FROM_TZ §4.1]`.
- Roles: guest, store, dealer, admin.
- Components: search bar, category grid, most searched, new promotions, nearby dealers,
  recommended products, recently viewed, popular brands.
- Data: categories, promotions, popular products, nearby dealers.
- API: `GET /categories`, `/products`, `/promotions`, `/dealers`.
- States: L skeletons per section; E hidden section if no data; R section-level retry.
- M: search on the first screen; horizontal category chips; 2-column product grid.

### S-02 Search results — `/search`
- Purpose: search and filter products.
- Components: search bar, filter sheet, sort select, product grid, pagination.
- API: `GET /search`.
- States: L list skeleton; E "no results" + clear filters; R retry.
- M: filters in a bottom sheet; sticky search.

### S-03 Product detail — `/products/[id]`
- Purpose: product info and dealer offers `[FROM_TZ §4.5]`.
- Components: gallery, product meta, freshness notice, offer groups, dealer rows, contact bar,
  promotions, price update time.
- API: `GET /products/:id`, `/products/:id/offers`, `/promotions`.
- States: L detail skeleton; E "no active offers"; R retry; stale banner.
- M: sticky Call/Telegram bar.

### S-04 Dealer profile — `/dealers/[id]`
- Purpose: dealer info and contact.
- Components: logo, company name, description, service regions, phone, Telegram, offers, map link.
- API: `GET /dealers/:id`, `/dealers/:id/offers`.
- States: L skeleton; E no offers; R not found/unverified.
- M: sticky contact bar.

### S-05 Category — `/categories/[slug]`
- Purpose: category browsing with subcategories.
- API: `GET /categories/:id/products`.
- States: L/E/R; M: chips + grid.

### S-06 Promotions — `/promotions`
- Purpose: active and scheduled promotions.
- API: `GET /promotions`.
- States: L/E/R.

### S-07 Map — `/map`
- Purpose: dealer locations and service areas `[FROM_TZ §12]`.
- Components: map, region/district filter, dealer list, dealer card link.
- API: `GET /dealers`, `/regions`.
- States: L map skeleton; E no dealers in area; R map provider error.
- M: list-first with map toggle.

## B. Authentication

### S-08 Login — `/login`
- Components: phone input, OTP step, language switch.
- API: `POST /auth/login/start`, `/verify`.
- States: L submit; R invalid OTP/expired/rate-limited.
- M: numeric keypad, one-time code input.

### S-09 Store registration — `/register`
- Components: phone, OTP, name, user type, store profile.
- API: `/auth/register/*`, `POST /companies`.
- States: L/E/R.

### S-10 Dealer registration — `/register/dealer`
- Purpose: company registration `[FROM_TZ §5.1]`.
- Fields: company name, STIR, legal address, activity region, responsible person, phone, Telegram,
  logo, description, categories.
- API: `/auth/register/*`, `POST /companies` (type=dealer).
- States: L (upload), R validation per field.
- After submit: "pending verification" screen.

### S-11 Verification pending — `/register/dealer/pending`
- Purpose: explain verification status and next steps.

## C. Store account

### S-12 Store profile — `/account`
- Components: name, phone, region/district/address, language, notification settings.
- API: `GET/PATCH /users/me`, `/companies/me`.
- States: L/R.

### S-13 Favorites — `/account/favorites`
- Tabs: products, dealers.
- API: `GET /favorites`.
- States: L/E/R; M: card list.

### S-14 Recently viewed — `/account/recently-viewed`
- API: `GET /recently-viewed`.
- States: L/E/R.

### S-15 Contact history — `/account/contacts`
- Purpose: dealers contacted `[FROM_TZ §4.8]`.
- API: not implemented (planned contact history endpoint).
- States: L/E/R.

### S-16 Notification settings — `/account/settings`
- Channels and consent.
- API: `GET/PUT /notifications/settings`.

## D. Dealer dashboard

### S-17 Dealer dashboard — `/dealer`
- Metrics: total products, active offers, stale prices, views, contact presses, top products,
  promotion stats, plan status `[FROM_TZ §5.2]`.
- API: `GET /dealer/dashboard`.
- States: L metric skeletons; E onboarding; R retry.
- M: stacked metric cards.

### S-18 Products & offers — `/dealer/products`
- Table of products with offers, freshness, price, actions.
- API: `GET /dealer/offers`, `/dealer/products`.
- States: L/E (add first offer)/R.
- M: cards.

### S-19 Add product — `/dealer/products/new`
- Step 1: search canonical catalog. Step 2: choose product. Step 3: create offer.
- If not found: submit product request.
- API: `GET /products?q=`, `POST /dealer/offers`, `POST /dealer/product-requests`.
- States: L search; E not found → request; R.

### S-20 Edit offer — `/dealer/offers/[id]`
- Fields: price, unit type, min order, units per box, delivery, availability, validity, regions.
- Preview: normalized price (per piece) for transparency.
- API: `PATCH /dealer/offers/:id`.
- States: L/E/R validation.

### S-21 Promotions — `/dealer/promotions`
- List + create/edit.
- API: `/dealer/promotions`.
- States: L/E/R.

### S-22 Import wizard — `/dealer/import`
- Steps: download template → upload → validation preview → errors → confirm `[FROM_TZ §5.5]`.
- API: `/dealer/import/template`, `/excel`, `/jobs/:id`, `/confirm`.
- States: L progress; R row errors; E.
- M: file picker.

### S-23 Analytics — `/dealer/analytics`
- Views, contacts, conversion, top products, region interest.
- API: `GET /dealer/analytics`.
- States: L charts; E no data; R.

### S-24 Staff — `/dealer/staff`
- Member list, invite dialog, role change.
- API: `/dealer/staff`.
- States: L/E/R; plan-limit warning.

### S-25 Service regions — `/dealer/regions`
- Region/district multi-select.
- API: `GET/PUT /dealer/regions`.

### S-26 Plan and subscription — `/dealer/plan`
- Current plan, usage, limits, payment history, upgrade.
- API: `/dealer/plan`, `/plans`, `/dealer/subscription`.
- States: L/E/R; "payment pending" state.

### S-27 Dealer settings — `/dealer/settings`
- Company profile, logo, contact, language.

## E. Admin dashboard

**Status (2027-01-01 / ADMIN-06):** S-28 `/admin` shell/landing is implemented as the permission-aware frontend foundation
(no dashboard metrics, no dealer workflows). S-29 dealer queue and S-30 dealer review remain not implemented (ADMIN-07/08).
Other admin screens are deferred. Approved Admin Panel MVP scope (`ODR-ADMIN-12`): S-29 and S-30 under `/admin/companies`;
canonical design: [`ADMIN_PANEL_ARCHITECTURE_V1.md`](../architecture-review/ADMIN_PANEL_ARCHITECTURE_V1.md); implementation:
[`ADMIN_06_FRONTEND_FOUNDATION.md`](../architecture-review/ADMIN_06_FRONTEND_FOUNDATION.md).

### S-28 Admin shell — `/admin` (implemented foundation, ADMIN-06)
- Admin shell/landing; no platform metrics dashboard in MVP (may redirect to `/admin/companies`).
- Deferred platform metrics `[FROM_TZ §6.1]` belong to the future `GET /admin/dashboard`.
- States: loading/error/access denied.

### S-29 Dealer queue — `/admin/companies` (MVP target; not implemented)
- Dealer-only list with search, status filter, pagination; read requires platform `dealer:read`.
- API: planned `GET /admin/companies`.
- States: loading/empty/error/access denied.

### S-30 Dealer review — `/admin/companies/[companyId]` (MVP target; not implemented)
- Allowlisted dealer detail; approve/reject/suspend/restore/reconsider with confirmation or mandatory reason dialog.
- Read requires platform `dealer:read`; actions require platform `dealer:moderate` and do not require `dealer:read`.
- API: planned `GET /admin/companies/:companyId`; implemented `POST /admin/companies/:companyId/{approve,reject,suspend,restore,reconsider}`.
- States: loading/error/access denied; confirmation dialogs.

The earlier `/admin/dealers` and `/admin/dealers/[id]` paths and `PATCH .../status` are superseded by `ODR-ADMIN-03`.
Change-plan (`.../plan`) remains deferred, not MVP.

### S-31 Catalog admin — `/admin/products` (deferred)
- Search, create, merge, archive, hide, barcodes.
- API: `/admin/products`.
- States: L/E/R; merge warning "this affects N offers".

### S-32 Match requests — `/admin/products/match-requests` (deferred)
- Approve/merge/reject; show similarity signals.
- API: `/admin/products/match-requests`.

### S-33 Categories — `/admin/categories` (deferred)
### S-34 Brands — `/admin/brands` (deferred)
### S-35 Advertisements — `/admin/ads` (deferred)
### S-36 Plans — `/admin/plans` (deferred)
### S-37 Complaints — `/admin/complaints` (deferred)
### S-38 System settings — `/admin/settings` (deferred)
- Freshness thresholds, feature flags.
### S-39 Audit log — `/admin/audit-logs` (deferred; `audit:read` not in catalog, not in MVP)
### S-40 Subscriptions — `/admin/subscriptions` (deferred)

## F. Telegram Mini App

### S-41 Mini App store
- Reuses S-01–S-07 inside Telegram `[FROM_TASK_BRIEF]`.
- Telegram header/back button; auth via initData; no duplicate implementation.

## State coverage matrix

| Screen group | L | E | R | Mobile |
|---|---|---|---|---|
| Public catalog | ✅ | ✅ | ✅ | ✅ |
| Auth | ✅ | n/a | ✅ | ✅ |
| Store account | ✅ | ✅ | ✅ | ✅ |
| Dealer | ✅ | ✅ | ✅ | ✅ |
| Admin | ✅ | ✅ | ✅ | ✅ |
| Mini App | ✅ | ✅ | ✅ | ✅ |
