# Database Design

PostgreSQL `[FROM_TZ §2.1, §8.3]`. This document defines the intended schema, its rationale and the rules. The TZ
§7 table list is a starting point; this document resolves it into a coherent design.

> Reviewed 2026-12-04. Identity, offer uniqueness, units and billing were corrected after
> [architecture review](../architecture-review/REVIEW_REPORT.md). Enums, uniqueness, units and deletion policy are
> owned by [DATABASE_RULES.md](DATABASE_RULES.md); this document does not restate them.

## 1. Design rules (mandatory)

| Rule | Source |
|---|---|
| UUID primary keys (v7 preferred) | `[FROM_TZ §7.2]` |
| Timestamps stored in UTC (`timestamptz`) | `[FROM_TZ §7.2]` |
| Money as `DECIMAL(14,2)`, never `FLOAT` | `[FROM_TZ §7.2]` |
| Currency stored separately (`char(3)`) | `[FROM_TZ §7.2]` |
| Controlled enum/status values | `[FROM_TZ §7.2]` |
| Soft delete only where a hidden row must stay queryable | `[FROM_TZ §7.2]` + [RULES §8](DATABASE_RULES.md) |
| Unique barcodes | `[FROM_TZ §7.2]` |
| Indexes for search/filter | `[FROM_TZ §7.2]` |
| Price change history preserved | `[FROM_TZ §7.2]` |
| Never hard-delete products with offers | `[FROM_TZ §6.3]` |
| `companies` is the tenancy root; `dealers`/`stores` are 1:1 profiles | `[ARCHITECTURE_DECISION]` |

## 2. Table groups

```
Identity:      users, roles, permissions, role_permissions, user_roles, user_permissions,
               refresh_tokens, otp_codes, user_sessions
Tenancy:       companies, company_members, company_branches, stores, dealers
Geography:     regions, districts, cities
Catalog:       categories, category_translations, brands, brand_translations,
               products, product_translations, product_barcodes, product_images,
               product_match_requests
Search:        product_search_terms, search_synonyms
Commerce:      dealer_offers, offer_regions, offer_price_history, promotions, favorites,
               recently_viewed
Engagement:    contact_events, searches
Billing:       plans, subscriptions, subscription_payments
Governance:    advertisements, complaints, notifications, audit_logs, system_settings
Ops:           import_jobs, import_job_errors, export_jobs
```

`dealer_service_regions` is a dealer assignment owned by DealersModule; GeographyModule owns only the geographic
reference rows (`regions`, `districts`, `cities`).

`dealer_staff_invites` (previously listed) was removed: staff invitations are an OTP + `company_members`
flow, not a separate entity. `cities` is kept as `[DEFERRED]`.

## 3. Key tables

### `users`
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| phone | varchar(20) UNIQUE | Normalized E.164. |
| email | varchar(255) NULL | Optional. |
| password_hash | text NULL | Null when phone-only. |
| full_name | varchar(150) | |
| telegram_id | bigint NULL | Linked Telegram account; ordinary UNIQUE permits multiple NULLs. Unique rule specified, not implemented; see [RULES §13.1](DATABASE_RULES.md). |
| preferred_language | varchar(8) | `uz-Latn`, `ru`. |
| status | enum | `active`, `blocked`, `deleted`. |
| last_login_at | timestamptz NULL | |
| created_at / updated_at / deleted_at | timestamptz | |

### `roles`, `permissions`, `role_permissions`
- `roles(id, code UNIQUE, name, scope enum[platform,company])`
- `permissions(id, code UNIQUE, description)`
- `role_permissions(role_id, permission_id)` PK `(role_id, permission_id)`

Seed roles: `store, dealer_owner, dealer_manager, dealer_operator, moderator, admin, super_admin`. `guest` is not a
row — it is the absence of authentication.

### `user_roles` and `user_permissions`
- `user_roles(id, user_id, role_id, granted_by, revoked_at NULL, revoked_by NULL, created_at)` — **platform** roles
  only. Active-row partial unique `(user_id, role_id) WHERE revoked_at IS NULL`; revoke-pair CHECK
  `(revoked_at IS NULL) = (revoked_by IS NULL)`. Rows are not hard-deleted; revocation sets `revoked_at`/`revoked_by`
  and writes an audit row in the same transaction. A re-grant revokes the old row and inserts a new row in one
  transaction. Specified, not implemented, in [RULES §13.1](DATABASE_RULES.md).
- Company roles are stored on `company_members.role_id` `[ARCHITECTURE_DECISION]`; the TZ table name is preserved but
  its responsibility is split, see [RULES §7](DATABASE_RULES.md).
- `user_permissions(id, user_id, permission_id, company_id NULL, granted_by, reason, expires_at, revoked_at NULL,
  revoked_by NULL, created_at)` — per-user exception, required by `[FROM_TZ §3.1]`. Expiry is mandatory; expired
  grants give no access. Rows are revoked with `revoked_at`/`revoked_by` (not hard-deleted) and are audited in the
  same transaction; self-grant is forbidden by CHECK `user_id <> granted_by`. Two active-row partial unique indexes:
  `(user_id, permission_id) WHERE company_id IS NULL AND revoked_at IS NULL` and
  `(user_id, permission_id, company_id) WHERE company_id IS NOT NULL AND revoked_at IS NULL`. A revoked or expired
  row frees the key, so a re-grant inserts a new active row; a company-scoped grant locks the active
  `company_members` row and re-checks membership before granting. Writer: `AdminModule` (Q-Identity-06). Exact
  partial-index keys and predicates are specified, not implemented, in [RULES §13.1](DATABASE_RULES.md).
  Resolution: user grant → role permissions → deny.

### `otp_codes`, `refresh_tokens`, `user_sessions`
- `otp_codes(id, phone, code_hash, purpose, attempts, expires_at, consumed_at, created_at)`
- `refresh_tokens(id, user_id, session_id, token_hash varchar(64) UNIQUE, expires_at, revoked_at, replaced_by uuid
  NULL UNIQUE, created_at)` — composite FK `(session_id, user_id) → user_sessions(id, user_id)` keeps session
  ownership. Family = `UserSession`. Retention cleanup is chain-atomic and bounded; active tokens are never deleted;
  `replaced_by` `SetNull` can lock and update a predecessor, so cleanup deletes a whole rotation chain only when
  every row is past the retention window. Unique constraints and cleanup behavior are specified, not implemented.
- `user_sessions(id, user_id, auth_method enum[otp,password,telegram], user_agent, ip_hash, created_at,
  last_seen_at, expires_at, revoked_at)`

`telegram_init boolean` was **removed** (AR-06). No Telegram payload is persisted; `auth_method` records how the
session was created. Sessions are revocable and expire independently of access tokens.

### `companies`
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | Tenancy root. |
| type | enum | `store`, `dealer`, `distributor`. |
| name | varchar(200) | |
| stir | varchar(20) NULL | Required for dealers `[FROM_TZ §5.1]`; ordinary UNIQUE permits multiple NULLs. Unique rule specified, not implemented; see [RULES §13.1](DATABASE_RULES.md). |
| legal_address | text NULL | |
| region_id / district_id | uuid NULL | Activity region. |
| logo_url | text NULL | |
| description | text NULL | |
| status | enum | `pending`, `verified`, `rejected`, `suspended`, `inactive`. |
| verified_at / verified_by | | Admin verification. |
| suspended_at / suspended_reason | | Moderation record. |
| primary_user_id | uuid | Owner. |
| created_at / updated_at / deleted_at | timestamptz | |

`stores` and `dealers` are 1:1 profile tables referencing `companies(id)`, holding type-specific fields (store
phone/address; dealer responsible person, Telegram, description). **Verification status exists only on `companies`**;
`dealers` has no `status` column (AR-02).

### `company_members`
`(id, company_id, user_id, role_id, status, invited_by, created_at)` unique `(company_id, user_id)`.
Gives per-company permissions `[FROM_TZ §3.1]`.

### `company_branches`
`(id, company_id, name, address, region_id, district_id, is_main, is_active, created_at, updated_at)` — one distributor
may have several branches `[FROM_TZ §14.4]`.
Unique `(id, company_id)` is required for the composite FK used by `dealer_offers`; a partial unique index to keep at
most one `is_main` per company is specified, not implemented.

### `regions`, `districts`, `cities`
- `regions(id, code UNIQUE, name_uz, name_ru, is_active)`
- `districts(id, region_id, code UNIQUE, name_uz, name_ru, is_active)`
- `cities(id, district_id, name_uz, name_ru, is_active)` `[DEFERRED]`

Namangan is seeded first; the table supports all regions later.

### `categories` / `category_translations`
`categories(id, parent_id NULL, slug UNIQUE, sort_order, is_active)` with translations `(category_id, locale, name)`.
Two-level tree: main → subcategory `[FROM_TZ §4.3]`.

### `brands` / `brand_translations`
`brands(id, slug UNIQUE, canonical_name, is_active, merged_into_id NULL)` + translations. `merged_into_id` supports
merging duplicate brands `[FROM_TZ §6.3]`.

### `products` (MVP canonical baseline)
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| name_uz | varchar(200) | Required display name. |
| name_ru | varchar(200) NULL | Optional display name. |
| brand | varchar(120) NULL | Text field; no separate brands table in MVP. |
| category | varchar(120) NULL | Text field; no separate categories table in MVP. |
| dimension | enum | `count`, `mass`, `volume`. |
| base_unit | enum | `piece`, `gram`, `milliliter`. |
| base_quantity | numeric(12,3) | Base units per item: 1500.000 ml, 500.000 g, 1.000 piece. |
| barcode | varchar(64) NULL | Optional single barcode; no separate barcode table in MVP. |
| packaging_type | varchar(50) NULL | PET, glass, sachet (descriptive). |
| description | text NULL | |
| status | enum | `active`, `archived`. |
| created_at / updated_at | | |

Broader catalog tables are deferred beyond the MVP baseline unless an approved decision requires them.

`unit`, `volume_value`, `volume_unit` and `units_per_box` were removed (AR-04): they overlapped, mixed mass and
volume in one field, and could not express the content of a multipack.

### `product_translations`
`(id, product_id, locale, name, normalized_name)` unique `(product_id, locale)`. `normalized_name` is written by the
shared normalization function and is the search index target.

### `product_barcodes`
`(id, product_id, barcode varchar(64) UNIQUE, barcode_normalized varchar(64), is_primary)`. Unique barcode is
specified by `[FROM_TZ §7.2]`; many barcodes per product are allowed; a partial unique index for one primary per
product is specified, not implemented.

### `product_images`
`(id, product_id, storage_key, url, is_primary, sort_order, width, height, created_at)`.

### `product_match_requests`
`(id, company_id, proposed_name, brand_id NULL, barcode NULL, quantity_value numeric NULL, quantity_unit NULL,
status enum[pending,approved,merged,rejected], matched_product_id NULL, reviewed_by, review_note, created_at)`.
Dealer requests a new product; moderator decides `[FROM_TZ §5.3]`. `company_id` replaces the ambiguous `dealer_id`
(AR-02).

### `dealer_offers` (dealer offer — central)
| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| company_id | uuid FK | companies(type ∈ dealer, distributor) — offer owner |
| product_id | uuid FK | Canonical product. |
| price | decimal(14,2) | Never FLOAT. Price is per selling_unit. |
| currency | char(3) | `UZS` (server-assigned). |
| selling_unit | enum | `piece`, `box` (MVP). |
| pack_quantity | numeric(12,3) NULL | Count of canonical retail product packages inside one box (positive integer); NULL when selling_unit is piece; required when selling_unit is box. |
| min_order_qty | numeric(12,3) | Positive integer in selling_unit. No min_order_unit. |
| availability_status | enum | `in_stock`, `out_of_stock`. |
| price_valid_until | date NULL | Inclusive calendar date in Asia/Tashkent. |
| last_confirmed_at | timestamptz | Drives freshness (derived, not persisted). |
| status | enum | `active`, `archived`. |
| created_by / updated_by | uuid | |
| created_at / updated_at | | |

**Uniqueness** (MVP baseline) — one partial unique index specified, not implemented:

```sql
UNIQUE (company_id, product_id) WHERE status = 'active'  -- one active company-wide offer per company/product
```

Plus composite FK `(branch_id, company_id) → company_branches(id, company_id)`.

`price_type` is now `selling_unit` and is **not** part of the key: a dealer has one price per product per scope.
Normalized price is computed at read time ([RULES §2](DATABASE_RULES.md)), never stored.

### `offer_regions`
`(id, offer_id, region_id, district_id NULL)` — an offer serves one/many regions `[FROM_TZ §5.4]`.
Unique scope is specified, not implemented: `(offer_id, region_id) WHERE district_id IS NULL` and
`(offer_id, region_id, district_id) WHERE district_id IS NOT NULL`. The set must be a subset of `dealer_service_regions`
([RULES §10](DATABASE_RULES.md)).

### `dealer_service_regions`
`(id, company_id, region_id, district_id NULL)` — the dealer's service **envelope** `[FROM_TZ §5.7]`. Unique scope is
specified, not implemented: `(company_id, region_id) WHERE district_id IS NULL` and
`(company_id, region_id, district_id) WHERE district_id IS NOT NULL`.

### `offer_price_history`
`(id, offer_id, old_price, new_price, currency, changed_by, source enum[manual,import,promotion],
reason enum[price_change,import,merge,expiry], source_ref NULL, changed_at)`.
Append-only, `ON DELETE RESTRICT` `[FROM_TZ §14.2]`; PricingModule owns this table and OffersModule calls its append
operation in the offer transaction.

### `promotions`
`(id, company_id, offer_id NULL, product_id NULL, type enum[percent,special,qty_discount,limited,new_product], title,
description, old_price, new_price, discount_percent, min_quantity, starts_at, ends_at,
status enum[scheduled,active,expired,cancelled], created_at)`.
Target, quantity basis/unit, regional cardinality and behavior on offer-price changes are unresolved owner decisions.
Model A (offer-level target) is the recommended MVP proposal; Model B (product-level target) remains an alternative;
see [DATA_DICTIONARY.md promotions](DATA_DICTIONARY.md). No unconditional offer reference or invalidation rule is selected.

### `favorites` / `recently_viewed`
- `favorites(id, user_id, target_type enum[product,dealer,offer], target_id, created_at)` unique
  `(user_id,target_type,target_id)`.
- `recently_viewed(id, user_id, product_id, viewed_at)` unique `(user_id, product_id)` specified, not implemented;
  pruned to 20 per user.

### `contact_events`
`(id, store_user_id NULL, guest_hash NULL, dealer_company_id, offer_id NULL, product_id NULL,
channel enum[phone,telegram], occurred_at, ip_hash, user_agent, is_repeat)`. Records a press, not a sale
`[FROM_TZ §4.7]`.

### `searches`
`(id, user_id NULL, guest_hash NULL, query, normalized_query, filters jsonb, results_count, created_at)`.

### `plans`
`(id, code UNIQUE, name, price_monthly decimal(14,2), currency, features jsonb, limits jsonb, is_active, sort_order)`.
`limits` has a fixed validated shape (product count, staff count, import, analytics level, promotions, ads, priority,
duration). Validation rules: [RULES §12](DATABASE_RULES.md).

### `subscriptions`
`(id, company_id, plan_id, status enum[pending_activation,trial,active,past_due,cancelled,expired], started_at,
current_period_start, current_period_end, auto_renew, cancel_at_period_end, cancelled_at, created_at)`.

`pending_activation` is the "requested, awaiting payment" state. One live subscription per company (partial unique
index). Lifecycle: [RULES §11](DATABASE_RULES.md).

### `subscription_payments`
`(id, subscription_id, amount decimal(14,2), currency, provider enum[manual,payme,click,uzum],
status enum[pending,paid,failed,refunded], external_id NULL, confirmed_by NULL, failure_reason NULL, paid_at,
created_at)`. `(provider, external_id) WHERE external_id IS NOT NULL` is specified, not implemented, in
[DATABASE_RULES §13.1](DATABASE_RULES.md).

### `advertisements`
`(id, placement enum[home_banner,category,search_sponsored,recommended_dealer,promotion_page], company_id, image_url,
target_url, starts_at, ends_at, is_paid, status enum[draft,active,ended], label_required bool)`.

### `complaints`
`(id, reporter_user_id, target_type enum[dealer,product,offer,price], target_id, reason enum[wrong_price,fake_product,
bad_dealer_data,promotion_terms,phone,other], description, status enum[open,in_review,resolved,rejected],
resolution_note, handled_by, created_at)`.

### `notifications`
`(id, user_id, type varchar(60), channel enum[sms,telegram,push,in_app], payload jsonb,
status enum[queued,sent,failed,read], sent_at, read_at, created_at)`.

### `audit_logs`
`(id, actor_user_id NULL, actor_type enum[user,system], company_id NULL, action, entity_type, entity_id,
before jsonb NULL, after jsonb NULL, ip_hash, user_agent, request_id, created_at)`.
Append-only; redacted.

### `system_settings`
`(key PK, value jsonb, description, updated_by, updated_at)` — freshness thresholds, billing grace/ttl, feature flags,
search limits, plan defaults. Each key has a typed validator.

### `import_jobs` / `import_job_errors` / `export_jobs`
- `import_jobs(id, company_id, storage_key, file_checksum, status enum[queued,processing,needs_confirmation,completed,failed], total_rows, valid_rows, error_rows, summary jsonb, created_by, created_at, completed_at)`
- `import_job_errors(id, job_id, row_number, column_name, message, raw_value)` — intended logical key
  `(job_id,row_number,column_name)`; NULL multiplicity and enforcement strategy unresolved. See [RULES §13.1](DATABASE_RULES.md).
- `export_jobs(id, requester_id, company_id NULL, type, status, storage_key, created_at, completed_at, expires_at)`

### `product_search_terms` / `search_synonyms`
- `product_search_terms(id, product_id, term, term_normalized, locale NULL, weight, source enum[moderator,dealer,system], created_at)` — nullable uniqueness keys specified, not implemented, in [RULES §13.1](DATABASE_RULES.md)
- `search_synonyms(id, term_from, term_to, locale NULL, is_active)` — nullable uniqueness keys specified, not implemented, in [RULES §13.1](DATABASE_RULES.md)

Search architecture: [SEARCH_ARCHITECTURE_REVIEW](../architecture-review/SEARCH_ARCHITECTURE_REVIEW.md).

## 4. Indexes

| Index | Purpose |
|---|---|
| `products(status, category_id)` partial `WHERE status='active'` | Catalog listing |
| `products(normalized_name) gin_trgm_ops` | Typo-tolerant search |
| `products USING gin (search_vector)` | FTS ranking |
| `product_search_terms(term_normalized) gin_trgm_ops` | Alias/typo search |
| `product_barcodes(barcode)` UNIQUE, `(barcode_normalized)` | Barcode lookup |
| `dealer_offers(product_id, status, freshness)` partial `WHERE status='active'` | Comparison / offer list |
| `dealer_offers(company_id, status, freshness)` | Dealer cabinet, plan limits |
| `dealer_offers(freshness)` partial `WHERE freshness IN ('stale','excluded')` | Freshness cron |
| `offer_regions(region_id, district_id)` | Regional search |
| `dealer_service_regions(company_id, region_id)` | Envelope validation |
| `contact_events(dealer_company_id, occurred_at DESC)` | Dealer analytics |
| `contact_events(store_user_id, dealer_company_id, occurred_at DESC)` | Repeat detection |
| `searches USING brin (created_at)`, `searches(normalized_query)` | Search stats |
| `audit_logs USING brin (created_at)`, `audit_logs(entity_type, entity_id)` | Audit queries |
| `companies(status, type)` | Admin queues |
| `subscriptions(company_id, status)` | Expiry job, admin list |
| `notifications(user_id, status)` partial `WHERE status <> 'read'` | Unread notifications |
| `import_jobs(company_id, status)` | Job history |

## 5. Constraints

- `CHECK (price > 0)`, `CHECK (min_order_qty > 0)`, `CHECK (base_quantity > 0)`.
- `CHECK ((selling_unit = 'box') = (pack_quantity IS NOT NULL))` and `CHECK (pack_quantity > 0)`.
- `CHECK (currency ~ '^[A-Z]{3}$')`; MVP `CHECK (currency='UZS')` `[PROPOSED]`.
- `CHECK (ends_at > starts_at)` on promotions and advertisements.
- `CHECK (current_period_end > current_period_start)` on subscriptions.
- Partial unique indexes for offers, subscriptions, regions, primary barcode/image and `is_main` branch are
  specified, not implemented; nullable unique scopes are catalogued in [RULES §13.1](DATABASE_RULES.md).
- Unique barcode across `product_barcodes`; payment external-id uniqueness is specified, not implemented, in
  [RULES §13.1](DATABASE_RULES.md).
- Role-scope matching and branch ownership are enforced in services / composite FK (documented in RULES).

Full constraint catalog: [architecture-review/DATABASE_REVIEW.md](../architecture-review/DATABASE_REVIEW.md) §4–§5.

## 6. Deliberate omissions

- No `orders`, `order_items`, `shipments`, `warehouse_stock`, `credits` tables — excluded from the MVP.
  Adding them later is a business decision; see [MVP_SCOPE](../requirements/MVP_SCOPE.md).
- No `dealer_trades` between dealers.
- No payment method/token tables for goods; only subscription payments.
- No `dealer_staff_invites` table (removed as a phantom entity).
- No exchange-rate table (no FX in the MVP).

## 7. Unresolved database questions

- `[OPEN_QUESTION]` Q-01: is branch-level pricing mandatory at launch? Schema supports optional branch scope;
  recommendation **D-09** (hybrid, optional branch) is `[PROPOSED]`, awaiting owner approval.
- `[OPEN_QUESTION]` Q-02: is the MVP UZS-only? Currency column exists; `CHECK (currency='UZS')` is `[PROPOSED]`
  under **D-10**, awaiting owner approval.
- `[OPEN_QUESTION]` Q-03: precedence when a company-wide and a branch offer both apply. Recommendation **D-11**:
  most specific *eligible* offer wins, with a scope-limited company-wide fallback; `[PROPOSED]`, not Accepted.
- `[OPEN_QUESTION]` Q-11: branch-scoped staff permissions (`company_members.branch_id`) — not in the TZ.
- `[DEFERRED]` `offer_price_tiers` if a dealer ever needs multiple price units for one product.
- `[ASSUMPTION]` A product has exactly one dimension; a "product" that mixes dimensions (e.g. a gift set) is modelled
  as separate products.

See [OPEN_QUESTIONS.md](../architecture-review/OPEN_QUESTIONS.md) for the full list with impact.
