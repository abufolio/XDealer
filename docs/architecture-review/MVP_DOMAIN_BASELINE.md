# MVP Domain Baseline (Delegated Working Baseline)

Status: **delegated working baseline**, not a set of formally owner-approved ODR decisions.
Database Freeze and Initial Migrations remain **NO-GO**. No Prisma schema, migration, SQL or database change occurs in this document.

Cross-reference: `docs/architecture-review/OWNER_DECISION_REGISTER.md` (unresolved entries preserved; this baseline is the delegated MVP working reference, not formal owner approval).

## 1. Locked MVP baseline

- Currency: UZS only (server-assigned; client never sends currency).
- Offers: company-wide only; one active offer per dealer company and product.
- Selling units: `piece` and `box` only for the MVP offer contract.
- MOQ: positive integer in the offer's `selling_unit`; no `min_order_unit`; no automatic conversion.
- Freshness: derived from `last_confirmed_at` (0–3 days fresh, 4–7 update_recommended, 8–14 stale with warning, 15+ excluded from public search).
- Out-of-stock offers: eligible and visible with a label.
- Contact initiation: authenticated store users only.
- No contact deduplication window and no raw personal/network metadata.
- Catalog: platform-managed.
- Provisioning: controlled for the first pilot.

ODR-B01 is treated here as approved for the delegated baseline: `min_order_qty` is expressed in the offer's `selling_unit`.

## 2. Corrected normalized price formula

`pack_quantity` is the **integer count of canonical retail product packages inside one box**. It is not the total base quantity in grams or milliliters.

Total base quantity:
- `piece`: `product.base_quantity`
- `box`: `product.base_quantity × pack_quantity`

Then convert to the comparison unit:
- count: pieces
- mass: grams / 1000 = kilograms
- volume: milliliters / 1000 = liters

```
normalized_price = ROUND_HALF_UP(price / quantity_in_comparison_units, 6)
```

Use exact decimal arithmetic. Never use JavaScript floating-point arithmetic. Round HALF_UP to six decimal places. Compare offers only within the same product. Do not globally sort different products by normalized price because their comparison dimensions/units differ. Return the normalized price and an explicit basis (`per_piece`, `per_kg`, `per_liter`).

MOQ is a positive integer in `selling_unit`. It is not used in normalized price.

For count products, enforce `base_quantity = 1` and `base_unit = piece`.

Worked examples:

Example 1 (volume):
- Product: Coca-Cola 1.5 L bottle; `base_quantity = 1500`; `base_unit = ml`; dimension = volume.
- Box: `selling_unit = box`; `pack_quantity = 12`; total content = 12 × 1500 ml = 18000 ml = 18 L.
- Box price = 240000 UZS.
- normalized price = 240000 / 18 = 13333.333333 UZS/L.

Example 2 (mass):
- Product: chocolate bar, 100 g; `base_quantity = 100`; `base_unit = gram`; dimension = mass.
- Box: `pack_quantity = 24`; total content = 24 × 100 g = 2400 g = 2.4 kg.
- Box price = 100000 UZS.
- normalized price = 100000 / 2.4 = 41666.666667 UZS/kg.

Additional worked examples:
- A: 12 × 1.5 L box at 240000 UZS: `pack_quantity = 12`; comparison quantity = 18 L; 13333.333333 UZS/L.
- B: one 1.5 L bottle at 21000 UZS: `base_quantity = 1500 ml`; comparison quantity = 1.5 L; 14000.000000 UZS/L.
- C: 20 × 0.5 kg box at 180000 UZS: `pack_quantity = 20`; comparison quantity = 10 kg; 18000.000000 UZS/kg.
- D: one 500 g sugar pack at 8000 UZS, sold as `piece`: comparison quantity = 0.5 kg; 16000.000000 UZS/kg.

Rename ambiguous `lowestPrice` to `lowestNormalizedPrice` and include the comparison basis.

## 3. Final Product field definition (MVP canonical baseline)

- `id` uuid PK
- `name_uz` varchar(200) not null
- `name_ru` varchar(200) nullable
- `brand` varchar(120) nullable (text; no separate brands table in MVP)
- `category` varchar(120) nullable (text; no separate categories table in MVP)
- `dimension` enum (count, mass, volume) not null
- `base_unit` enum (piece, gram, milliliter) not null
- `base_quantity` numeric(12,3) not null, > 0
- `barcode` varchar(64) nullable (optional single barcode; no separate barcode table in MVP)
- `packaging_type` varchar(50) nullable
- `description` text nullable
- `status` enum (active, archived) not null
- `created_at` / `updated_at` timestamptz

Rules:
- count products: `base_quantity = 1`, `base_unit = piece`.
- dimension consistent with base_unit (count↔piece, mass↔gram, volume↔milliliter).
- Platform-managed catalog; dealers cannot create canonical products.
- No Brand, Category or ProductRequest tables in MVP.
- No `brand_id` or `category_id` relations in MVP.

## 4. Final DealerOffer field definition

MVP creates company-wide offers only.

- `id` uuid PK
- `company_id` uuid FK companies (dealer/distributor) owner, not null
- `product_id` uuid FK products, not null
- `price` decimal(14,2) not null, > 0
- `currency` char(3) not null, UZS only (server-assigned)
- `selling_unit` enum (piece, box) for MVP
- `pack_quantity` numeric(12,3) nullable; NULL when selling_unit is piece; required positive integer when selling_unit is box
- `min_order_qty` numeric(12,3) not null, > 0 (positive integer in selling_unit)
- `availability_status` enum (in_stock, out_of_stock) not null
- `price_valid_until` date nullable (inclusive calendar date in Asia/Tashkent)
- `last_confirmed_at` timestamptz not null (drives freshness; freshness is derived, not persisted)
- No `freshness` column; freshness is derived from `last_confirmed_at`
- `status` enum (active, archived) not null
- `created_by` / `updated_by` uuid nullable
- `created_at` / `updated_at` timestamptz

Constraints:
- `price > 0`; `min_order_qty > 0`; `pack_quantity > 0` when present.
- `(selling_unit = 'box') = (pack_quantity IS NOT NULL)`.
- One active company-wide offer per company and product (partial unique index).
- No `branch_id`, `delivery_terms`, `min_order_unit`, `freshness` column, or `on_order` availability in MVP.
- No `delivery_terms`, no `regionIds`, no plan/billing fields, no `min_order_unit` in MVP.

## 5. Final ContactEvent field definition

Every contact event refers to a real offer.

- `id` uuid PK
- `store_user_id` uuid FK users, ON DELETE RESTRICT
- `store_company_id` uuid FK companies, ON DELETE RESTRICT
- `offer_id` uuid FK dealer_offers, ON DELETE RESTRICT
- `channel` enum (phone, telegram) not null
- `occurred_at` timestamptz not null

Do not store: dealer_id, dealer_company_id, product_id, guest hash, IP hash, raw IP, User-Agent, is_repeat.

The offer must not be physically deleted while contact events reference it; archive it instead.

## 6. Company-scoped API contract matrix

Routes:

- `GET /products`
- `GET /products/:productId`
- `GET /companies/:companyId/search`
- `GET /companies/:companyId/products/:productId/offers`
- `GET /companies/:companyId/offers`
- `POST /companies/:companyId/offers`
- `GET /companies/:companyId/offers/:offerId`
- `PATCH /companies/:companyId/offers/:offerId`
- `POST /companies/:companyId/offers/:offerId/archive`
- `POST /companies/:companyId/offers/:offerId/confirm`
- `POST /companies/:companyId/offers/:offerId/contact`
- `GET /companies/:companyId/contact-events` (not implemented; planned dealer-side read)

Permissions:
- `offer:create`, `offer:read`, `offer:update`, `offer:archive` (offer management)
- `search:read` (search context)
- `contact:create` (contact creation)
- `analytics:dealer` (contact-event reads)

Company type and membership:
- Dealer company for offer management.
- Store company for search context and contact creation.
- Dealer company for contact-event reads.

Authorization rules:
- Resolve company scope from the canonical named route parameter `companyId`.
- Verify active membership server-side.
- Do not let a user access another company's data by changing body or query values.
- Public canonical product reads may remain public.

## 7. Region and contact authorization behavior

Store company context:
- Require authenticated store company context.
- Use canonical `companyId` route parameter.
- Resolve and verify active store membership server-side.
- Derive store region from the persisted company record (`Company.regionId`).
- Never treat caller-supplied regionId/districtId as proof of store region.
- No region/district tables or OfferRegion in this MVP.

Company-wide offer eligibility:
- Active offer.
- Not archived.
- Not expired (`price_valid_until` inclusive in Asia/Tashkent).
- Active product.
- Dealer company status = verified.
- Dealer profile exists.
- Dealer company `regionId` equals authenticated store company's `regionId`.
- Out-of-stock offers remain eligible and visible with a label.

Contact flow (`POST /companies/:companyId/offers/:offerId/contact`):
1. Resolve store company from the route `companyId` and active membership.
2. Revalidate the store company, active membership, and non-null region in the transaction.
3. Lock and load the offer, product, dealer company, and dealer profile.
4. Validate public offer eligibility for the store company's region.
5. Verify the requested channel has a valid dealer contact destination.
6. Insert the `ContactEvent`.
7. Commit and return only the selected destination with the event id, offer id, channel, and timestamp.

Request:
```
{ "channel": "phone" }
```

Do not record a contact event when the chosen channel is unavailable. Contact does not mean a sale. The endpoint
requires company-scoped `contact:create` and returns `403` for a missing/inactive membership or wrong company type,
`404` for a missing or ineligible offer, `422` for a null store region or unavailable channel, and `429` with
`Retry-After` when the per-user limit is exceeded.

Dealer-side read (`GET /companies/:companyId/contact-events`) is not implemented; it is planned for the owning dealer
company with route `companyId` as the authorization scope and query filter.

## 8. Freshness, expiration and confirmation

Freshness (from `last_confirmed_at`):
- 0–3 days: fresh
- 4–7 days: update_recommended
- 8–14 days: stale, visible with warning
- 15+ days: excluded from public search

Elapsed-time boundaries use `last_confirmed_at` and current timestamp.

`last_confirmed_at`:
- Set on offer creation.
- Updated by explicit dealer confirmation.
- Updated when price or availability is deliberately changed and thereby reconfirmed.
- Not changed for unrelated reads.

Expiration:
- `price_valid_until` is an inclusive calendar date in `Asia/Tashkent`.
- Offer is expired starting the following local calendar date.
- Expiration, archival and freshness are distinct.

Confirmation (`POST /companies/:companyId/offers/:offerId/confirm`):
- Only authorized members of owning dealer company.
- Requires active offer and verified company.
- Updates `last_confirmed_at`.
- Archived offers cannot be reconfirmed.
- Response includes newly derived freshness state.

## 9. Product search and normalized price

Search:
- Barcode exact match first.
- Case-insensitive Uzbek/Russian product-name search.
- Prefix and substring matching.
- Deterministic ordering.
- Pagination max 100.
- Maximum page depth 10000.
- No Elasticsearch or Redis.
- No unverified PostgreSQL extensions.

Index behavior:
- B-tree indexes help certain exact/prefix lookup patterns.
- Ordinary B-tree indexes do not accelerate leading-wildcard substring `ILIKE '%term%'`.
- For the limited Namangan pilot catalog, sequential scan is acceptable.
- Reconsider `pg_trgm` only when availability and operational support are verified.

Normalized price:
- Exact decimal arithmetic; no JavaScript floating-point.
- Round HALF_UP to six decimal places.
- Compare offers only within the same product.
- Do not globally sort different products by normalized price.
- Return normalized price and explicit basis (`per_piece`, `per_kg`, `per_liter`).

## 10. Authentication readiness and pilot limitation

Controlled provisioning creates users and memberships but does not give users a way to authenticate. State this clearly.

Development:
- Use disposable test identities and test-only signing keys.
- Never expose test token issuance in production.
- Continue developing authenticated business routes against test fixtures.

Pilot users:
- A secure session bootstrap or invitation flow must be implemented, or phone OTP must be implemented with a selected provider.
- Do not claim controlled provisioning alone makes an external pilot usable.
- No password-based login is to be invented.
- Preserve approved authentication policies and rate limits.

## 11. Retention policy

Do not assume Q-06 applies to ContactEvent unless its exact scope is verified in the owner decision register. Keep ContactEvent collection minimal. Record retention as an unresolved policy dependency, separate from audit-log retention unless the existing decision explicitly combines them.

## 11a. Proposed permission matrix (not yet seeded)

Permission definitions:
- `catalog:read` — view products, offers, prices.
- `search:read` — use search and filters.
- `offer:create` — create own offers.
- `offer:read` — read own offers.
- `offer:update` — update own offers.
- `offer:archive` — archive own offers.
- `contact:create` — record contact events.
- `analytics:dealer` — read own dealer analytics and contact events.

Role-to-permission mappings (proposed, not seeded):
- Platform moderator/admin: `catalog:read`, `search:read` (and platform permissions).
- Dealer owner/manager: `offer:create`, `offer:read`, `offer:update`, `offer:archive`, `analytics:dealer`.
- Store user: `catalog:read`, `search:read`, `contact:create`.

User-specific grants: granted through `UserPermission` with reason and expiry; AdminModule is sole writer.
Ownership/write authority: AdminModule writes `user_roles` and `user_permissions`; CompaniesModule reads; no seed exists yet.

## 12. Remaining blockers

- Database Freeze and Initial Migrations remain NO-GO.
- Owner/delegated decisions remain unresolved where noted (ODR-B03, Q-16, and others in the register).
- Product, DealerOffer and ContactEvent schema models do not exist.
- Production trusted proxy CIDR, TLS files, CORS origins, database connectivity and access-token key material remain unresolved.
- Login/OTP and real external-user onboarding are not implemented.
- Retention policy for ContactEvent unresolved.

## 13. Documentation references

- `docs/backend/BUSINESS_LOGIC.md`
- `docs/database/DATA_DICTIONARY.md`
- `docs/api/PRODUCT_ENDPOINTS.md`
- `docs/api/DEALER_ENDPOINTS.md`
- `docs/backend/MODULES.md`
- `docs/database/DATABASE_RULES.md`