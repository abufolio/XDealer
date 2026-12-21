# Data Dictionary

Column-level reference. Naming: snake_case, UUID primary keys, `timestamptz` in UTC.

Conventions:

- `id` = uuid PK unless stated. UUIDv7 preferred for index locality `[PROPOSED]`.
- `created_at` / `updated_at` on mutable tables.
- `deleted_at` is **not** global: it exists only where a soft-deleted row must remain queryable (`users`, `companies`).
  Lifecycle tables use `status`; history tables are append-only. Policy: [DATABASE_RULES §8](DATABASE_RULES.md).
- Money is `DECIMAL(14,2)`; quantities with an established unit/precision contract are `NUMERIC(12,3)`, except
  `promotions.min_quantity`, whose precision and scale remain unresolved pending its quantity basis/unit. No floating point.
- Status values are defined once in [DATABASE_RULES §9](DATABASE_RULES.md).

## Identity

### users
| Column | Type | Null | Meaning |
|---|---|---|---|
| id | uuid | no | PK |
| phone | varchar(20) | no | Unique among active rows (`deleted_at IS NULL`), E.164. Partial unique specified, not implemented; see [DATABASE_RULES §13.1](DATABASE_RULES.md) |
| email | varchar(255) | yes | Optional |
| password_hash | text | yes | Argon2id; null for phone-only |
| full_name | varchar(150) | no | Display name |
| telegram_id | bigint | yes | Unique when present; multiple NULLs valid. Specified, not implemented; see [DATABASE_RULES §13.1](DATABASE_RULES.md) |
| preferred_language | varchar(8) | no | `uz-Latn` default, `ru` |
| status | enum | no | active, blocked, deleted |
| last_login_at | timestamptz | yes | |
| created_at / updated_at / deleted_at | timestamptz | | `status='deleted'` and `deleted_at` are set together; consistency CHECK specified, not implemented (02.44) |

### roles
| Column | Type | Null | Meaning |
|---|---|---|---|
| id | uuid | no | PK |
| code | varchar(40) | no | Unique role code |
| name | varchar(80) | no | Human name |
| scope | enum | no | platform, company |

### permissions
| Column | Type | Null | Meaning |
|---|---|---|---|
| id | uuid | no | PK |
| code | varchar(80) | no | Unique permission code (`offer:update`) |
| description | varchar(255) | yes | |

### role_permissions
`role_id uuid · permission_id uuid` — PK `(role_id, permission_id)`. Companion delta in 02.44; writer ownership remains open under TD-01.

### user_roles
| Column | Type | Null | Meaning |
|---|---|---|---|
| id | uuid | no | PK |
| user_id | uuid | no | FK users |
| role_id | uuid | no | FK roles (scope=platform) |
| granted_by | uuid | yes | FK users |
| revoked_at | timestamptz | yes | Revocation time; null = active row |
| revoked_by | uuid | yes | FK users; set together with `revoked_at` |
| created_at | timestamptz | no | |

Active-row unique scope is specified, not implemented: `UNIQUE (user_id, role_id) WHERE revoked_at IS NULL`; revoke-pair CHECK `(revoked_at IS NULL) = (revoked_by IS NULL)`. Rows are not hard-deleted; revocation keeps provenance and is audited. Re-grant revokes the old row and inserts a new row in one transaction. Writer: `AdminModule` (Q-Identity-06). Bootstrap guard uses the Q-Identity-02 durable marker, not the presence of an active `super_admin` row.

### user_permissions (per-user grant, AR-08)
| Column | Type | Null | Meaning |
|---|---|---|---|
| id | uuid | no | PK |
| user_id | uuid | no | FK users |
| permission_id | uuid | no | FK permissions |
| company_id | uuid | yes | FK companies; null = platform-wide grant |
| granted_by | uuid | no | FK users (admin) |
| reason | varchar(255) | no | Why the exception exists (audited) |
| expires_at | timestamptz | no | Mandatory expiry (Q-Identity-07) |
| revoked_at | timestamptz | yes | Revocation time; null = active row |
| revoked_by | uuid | yes | FK users; set together with `revoked_at` |
| created_at | timestamptz | no | |

Active-row unique scope is specified, not implemented: `UNIQUE (user_id, permission_id) WHERE company_id IS NULL AND revoked_at IS NULL` and `UNIQUE (user_id, permission_id, company_id) WHERE company_id IS NOT NULL AND revoked_at IS NULL`; see [DATABASE_RULES §13.1](DATABASE_RULES.md). Self-grant CHECK `user_id <> granted_by` and revoke-pair CHECK are specified, not implemented (02.44).
Resolution order: user grant → role permissions → deny. Expired grant gives no access and must be revoked in the same transaction before re-grant inserts a new row. Concurrent grant/re-grant uses the partial unique index as final defense; `23505` is retried only when the violated index name matches `user_permissions_global_unique` or `user_permissions_company_unique`, after rollback and fresh re-read, at most once. A company-scoped grant first locks the active `company_members` row `FOR SHARE` and re-checks active status; grant and removal paths use membership → grants lock order. Writer: `AdminModule` (Q-Identity-06). Membership removal calls `AdminModule.revokeCompanyScopedGrants` in the same transaction; `CompanyMembersModule` never writes this table.

### otp_codes
| Column | Type | Null | Meaning |
|---|---|---|---|
| id | uuid | no | PK |
| phone | varchar(20) | no | Destination |
| code_hash | text | no | Hashed OTP |
| purpose | enum | no | register, login, verify_phone |
| attempts | smallint | no | Wrong attempts |
| expires_at | timestamptz | no | TTL |
| consumed_at | timestamptz | yes | Single-use marker (atomic check) |
| created_at | timestamptz | no | |

### user_sessions (AR-06)
| Column | Type | Null | Meaning |
|---|---|---|---|
| id | uuid | no | PK |
| user_id | uuid | no | FK users |
| auth_method | enum | no | otp, password, telegram |
| user_agent | varchar(255) | yes | |
| ip_hash | varchar(64) | yes | Salted hash, never the raw IP |
| created_at | timestamptz | no | |
| last_seen_at | timestamptz | no | |
| expires_at | timestamptz | no | = refresh lifetime |
| revoked_at | timestamptz | yes | Logout / logout-all / block / unlink |

No Telegram payload, no `initData`, and no token is stored here. `auth_method` replaces the former
`telegram_init boolean` (removed: ambiguous and unnecessary — see AR-06).

### refresh_tokens
`id uuid PK · user_id uuid · session_id uuid · token_hash varchar(64) UNIQUE · expires_at timestamptz · revoked_at timestamptz null · replaced_by uuid null UNIQUE · created_at timestamptz`
Unique on `token_hash` and `replaced_by` is specified, not implemented. `varchar(64)` assumes a SHA-256 hex digest; confirm hash encoding before Database Freeze. Family = `UserSession`; retention per Q-Identity-04. Composite FK keeps session ownership. `replaced_by` `SetNull` is not a no-block guarantee: deleting a successor updates and locks the predecessor. Cleanup is chain-atomic in bounded transactions: all rows in a rotation chain must be past the 30-day window, all chain rows are locked `FOR UPDATE` oldest-first, and predecessor rows are deleted before successors. Never delete a row from a partially retained chain. Active tokens are never deleted. If chain-wide locking cannot be established, cleanup is an implementation blocker.

## Tenancy

### companies
| Column | Type | Null | Meaning |
|---|---|---|---|
| id | uuid | no | PK — the tenancy root |
| type | enum | no | store, dealer, distributor |
| name | varchar(200) | no | Company name |
| stir | varchar(20) | yes | Unique when present; multiple NULLs valid where business permits. Required for dealers `[FROM_TZ §5.1]`; specified, not implemented in [DATABASE_RULES §13.1](DATABASE_RULES.md) |
| legal_address | text | yes | |
| region_id / district_id | uuid | yes | Activity/legal region |
| logo_url | text | yes | S3 key/URL |
| description | text | yes | |
| status | enum | no | pending, verified, rejected, suspended, inactive — **single source of verification** |
| verified_at / verified_by | timestamptz / uuid | yes | Admin verification |
| suspended_at / suspended_reason | timestamptz / text | yes | Moderation record |
| primary_user_id | uuid | no | Owner |
| created_at / updated_at / deleted_at | timestamptz | | |

### company_members
| Column | Type | Null | Meaning |
|---|---|---|---|
| id | uuid | no | PK |
| company_id | uuid | no | FK companies |
| user_id | uuid | no | FK users |
| role_id | uuid | no | FK roles (scope=company) |
| status | enum | no | active, removed |
| invited_by | uuid | yes | |
| created_at | timestamptz | no | |

Unique `(company_id, user_id)`.

`[DEFERRED]` `branch_id` (null = all branches) is not added; see Q-11.

### company_branches
| Column | Type | Null | Meaning |
|---|---|---|---|
| id | uuid | no | PK |
| company_id | uuid | no | FK companies |
| name | varchar(150) | no | |
| address | text | yes | |
| region_id / district_id | uuid | no | Branch service area |
| is_main | boolean | no | At most one per company; partial unique index specified, not implemented |
| is_active | boolean | no | Archive instead of delete |
| created_at / updated_at | timestamptz | | |

Unique `(id, company_id)` — required so `dealer_offers` can declare the composite FK that prevents a branch of
another company being attached to an offer.

### stores
`id uuid PK · company_id uuid UNIQUE · phone varchar(20) · district_id uuid · address text · created_at · updated_at`

### dealers
Profile only. Identity and verification live on `companies`.
`id uuid PK · company_id uuid UNIQUE · responsible_person varchar(150) · telegram_username varchar(64) · phone varchar(20) · created_at · updated_at`

There is deliberately **no** `dealers.status`: public visibility is decided by `companies.status` (AR-02).

## Geography

GeographyModule owns geographic reference data. `dealer_service_regions` is an assignment owned by DealersModule.

### regions
| Column | Type | Null | Meaning |
|---|---|---|---|
| id | uuid | no | PK |
| code | varchar(12) | no | Unique (e.g. `namangan`) |
| name_uz / name_ru | varchar(80) | no | |
| is_active | boolean | no | |

### districts
`id uuid PK · region_id uuid · code varchar(16) UNIQUE · name_uz varchar(80) · name_ru varchar(80) · is_active boolean`

### cities
`id uuid PK · district_id uuid · name_uz varchar(80) · name_ru varchar(80) · is_active boolean`
`[DEFERRED]` No MVP flow uses `cities`; kept for address precision later.

### dealer_service_regions
`id uuid PK · company_id uuid · region_id uuid · district_id uuid null`
Unique per scope is specified, not implemented: `(company_id, region_id) WHERE district_id IS NULL` and
`(company_id, region_id, district_id) WHERE district_id IS NOT NULL`. Ordinary PostgreSQL UNIQUE permits multiple
NULLs; see [DATABASE_RULES §10 and §13.1](DATABASE_RULES.md).

## Catalog

### categories
`id uuid PK · parent_id uuid null · slug varchar(80) UNIQUE · sort_order int · is_active boolean`
Two levels (main → subcategory), enforced in the service `[FROM_TZ §4.3]`.

### category_translations
`id uuid PK · category_id uuid · locale varchar(8) · name varchar(120)` UNIQUE `(category_id, locale)`.

### brands
`id uuid PK · slug varchar(80) UNIQUE · canonical_name varchar(120) · merged_into_id uuid null · is_active boolean`

### brand_translations
`id uuid PK · brand_id uuid · locale varchar(8) · name varchar(120)` UNIQUE `(brand_id, locale)`.

### products (MVP canonical baseline)
| Column | Type | Null | Meaning |
|---|---|---|---|
| id | uuid | no | PK |
| name_uz | varchar(200) | no | Required display name |
| name_ru | varchar(200) | yes | Optional display name |
| brand | varchar(120) | yes | Text field (no separate brands table in MVP) |
| category | varchar(120) | yes | Text field (no separate categories table in MVP) |
| dimension | enum | no | count, mass, volume |
| base_unit | enum | no | piece, gram, milliliter |
| base_quantity | numeric(12,3) | no | Base units in one item (1500.000 ml, 500.000 g, 1.000 piece) |
| barcode | varchar(64) | yes | Optional single barcode (no separate barcode table in MVP) |
| packaging_type | varchar(50) | yes | PET, glass, sachet (descriptive only) |
| description | text | yes | |
| status | enum | no | active, archived |
| created_at / updated_at | timestamptz | | |

Broader catalog tables (brands, categories, product_barcodes, translations, images, match requests) are deferred
beyond the MVP baseline unless an approved decision requires them.

Removed (AR-04): `unit`, `volume_value`, `volume_unit`, `units_per_box`. They encoded overlapping and
non-normalizable facts; `dimension` + `base_unit` + `base_quantity` replace them. Packaging content lives on the
offer (`pack_quantity`), because it is the dealer's selling configuration.

CHECK: `base_quantity > 0`; `dimension` consistent with `base_unit` (count↔piece, mass↔gram, volume↔milliliter).

### product_translations
`id uuid PK · product_id uuid · locale varchar(8) · name varchar(200) · normalized_name text`
UNIQUE `(product_id, locale)`. `normalized_name` is written by the shared `normalize()` function and is what search
indexes (AR-07).

### product_barcodes
| Column | Type | Null | Meaning |
|---|---|---|---|
| id | uuid | no | PK |
| product_id | uuid | no | FK products |
| barcode | varchar(64) | no | As printed; **UNIQUE** `[FROM_TZ §7.2]` |
| barcode_normalized | varchar(64) | no | Digits only, leading zero stripped for GTIN lengths |
| is_primary | boolean | no | At most one primary per product; partial unique index specified, not implemented |

Many barcodes per product are allowed (multipacks, regional codes). Matching uses `barcode_normalized`; uniqueness
uses `barcode`.

### product_images
`id uuid PK · product_id uuid · storage_key text · url text · is_primary boolean · sort_order int · width int · height int · created_at timestamptz`
`storage_key` is authoritative; `url` is a cache/CDN value and may be rebuilt.

### product_match_requests
| Column | Type | Null | Meaning |
|---|---|---|---|
| id | uuid | no | PK |
| company_id | uuid | no | FK companies (requesting dealer) |
| proposed_name | varchar(200) | no | |
| brand_id | uuid | yes | |
| barcode | varchar(64) | yes | |
| quantity_value | numeric(12,3) | yes | Replaces the untyped `size jsonb` |
| quantity_unit | enum | yes | Base-unit vocabulary |
| status | enum | no | pending, approved, merged, rejected |
| matched_product_id | uuid | yes | After approval |
| reviewed_by / review_note | uuid / text | yes | |
| created_at | timestamptz | no | |

## Offers

### dealer_offers (MVP canonical baseline)
| Column | Type | Null | Meaning |
|---|---|---|---|
| id | uuid | no | PK |
| company_id | uuid | no | FK companies (dealer/distributor) — **owner** |
| product_id | uuid | no | FK products |
| price | decimal(14,2) | no | Price of one `selling_unit` |
| currency | char(3) | no | `UZS` (server-assigned) |
| selling_unit | enum | no | `piece`, `box` (MVP) |
| pack_quantity | numeric(12,3) | yes | Count of canonical retail product packages inside one box (positive integer); NULL when selling_unit is piece; required when selling_unit is box |
| min_order_qty | numeric(12,3) | no | Positive integer in selling_unit |
| availability_status | enum | no | `in_stock`, `out_of_stock` |
| price_valid_until | date | yes | Inclusive calendar date in Asia/Tashkent |
| last_confirmed_at | timestamptz | no | Drives freshness (derived, not persisted) |
| status | enum | no | `active`, `archived` |
| created_by / updated_by | uuid | yes | |
| created_at / updated_at | timestamptz | | |

Uniqueness (MVP baseline) — one partial unique index specified, not implemented:

```sql
UNIQUE (company_id, product_id) WHERE status = 'active'
```

Broader fields (branch_id, delivery_terms, min_order_unit, freshness enum, on_order, promotion_state) are deferred
beyond the MVP baseline unless an approved decision requires them.

```sql
UNIQUE (company_id, product_id) WHERE branch_id IS NULL     AND status <> 'archived'
UNIQUE (branch_id,  product_id) WHERE branch_id IS NOT NULL AND status <> 'archived'
```

Composite FK: `(branch_id, company_id) → company_branches(id, company_id)` so a branch cannot belong to another
company.

CHECKs: `price > 0`; `min_order_qty > 0`; `pack_quantity > 0` when present;
`(selling_unit='box') = (pack_quantity IS NOT NULL)`.

`price_type` was renamed `selling_unit` and removed from the uniqueness key: a dealer has **one** price per product
per scope, not one per unit type (D-01).

### offer_regions
`id uuid PK · offer_id uuid · region_id uuid · district_id uuid null`
Unique scope is specified, not implemented: `(offer_id, region_id) WHERE district_id IS NULL` and
`(offer_id, region_id, district_id) WHERE district_id IS NOT NULL`. Must be a subset of `dealer_service_regions`
(AR-09); see [DATABASE_RULES §13.1](DATABASE_RULES.md).

### offer_price_history
Owned by PricingModule; OffersModule invokes its append operation in the price transaction.
| Column | Type | Null | Meaning |
|---|---|---|---|
| id | uuid | no | PK |
| offer_id | uuid | no | FK dealer_offers `ON DELETE RESTRICT` |
| old_price | decimal(14,2) | yes | Null on first price |
| new_price | decimal(14,2) | no | |
| currency | char(3) | no | |
| changed_by | uuid | yes | Actor |
| source | enum | no | manual, import, promotion |
| reason | enum | no | price_change, import, merge, expiry |
| source_ref | uuid | yes | e.g. `import_jobs.id` |
| changed_at | timestamptz | no | |

Append-only; never updated or deleted.

### promotions

**Target model remains unresolved.** Keep these as alternatives pending owner approval; no target, quantity basis,
region cardinality, or invalidation rule is selected here:

- **Model A (recommended MVP proposal): offer-level target.** One promotion references one offer; applicability can
  inherit the offer's region/branch scope, subject to an owner decision on whether narrower/wider promotion regions
  are allowed. `min_quantity` must name a unit/basis before eligibility can be computed.
- **Model B (alternative): product-level target.** Promotion references a product and the eligible offer set is
  selected at read time. This requires an explicit rule for which dealer/company offers qualify and how regions
  intersect. It cannot safely infer that every offer for the product participates.

The current `type='new_product'` creates a compatibility question: a product-level announcement may have no offer or
price, while the documented promotion requirements include price validation. Preserve both concepts only if the owner
confirms whether `new_product` is a price promotion or a catalog announcement; do not apply `new_price < offer.price`
to it by assumption. Current request/response shapes are provisional until target and quantity semantics are approved.

| Column | Type | Null | Meaning |
|---|---|---|---|
| id | uuid | no | PK |
| company_id | uuid | no | FK companies (dealer) |
| offer_id | uuid | yes | Model A alternative target; cardinality and requiredness unresolved |
| product_id | uuid | yes | Model B alternative target; cardinality and requiredness unresolved |
| type | enum | no | percent, special, qty_discount, limited, new_product |
| title | varchar(150) | no | |
| description | text | yes | |
| old_price / new_price | decimal(14,2) | yes / unresolved by promotion type | FR-069 price comparison applies where the selected promotion semantics include a price; requiredness of `new_price` for `new_product` and the selected target remain unresolved |
| discount_percent | numeric(5,2) | yes | 0 < p ≤ 100 |
| min_quantity | numeric (precision/scale unresolved) | yes | Quantity basis/unit unresolved; no eligibility semantics selected |
| starts_at / ends_at | timestamptz | no | CHECK `ends_at > starts_at` |
| status | enum | no | scheduled, active, expired, cancelled |
| created_at | timestamptz | no | |

FR-069 requires a promotion price to be lower than an offer price where that rule applies. Which promotion types carry
such a price, how the target offer is selected under either model, and what happens after an offer-price/state change
remain unresolved. No automatic revalidation, invalidation, or lifetime coupling to offer archival is specified here.

## Engagement

### favorites
`id uuid PK · user_id uuid · target_type enum(product, dealer, offer) · target_id uuid · created_at`
UNIQUE `(user_id, target_type, target_id)`. Polymorphic target validated in the service.

### recently_viewed
`id uuid PK · user_id uuid · product_id uuid · viewed_at timestamptz`
UNIQUE `(user_id, product_id)` is specified, not implemented; proposed upsert on view; pruned to the last **20** per
user (`recently_viewed.max`, settings).

### contact_events
| Column | Type | Null | Meaning |
|---|---|---|---|
| id | uuid | no | PK |
| store_user_id | uuid | no | FK users, ON DELETE RESTRICT (authenticated store user) |
| store_company_id | uuid | no | FK companies, ON DELETE RESTRICT (store company context at contact time) |
| offer_id | uuid | no | FK dealer_offers, ON DELETE RESTRICT (every event refers to a real offer) |
| channel | enum | no | phone, telegram |
| occurred_at | timestamptz | no | |

Do not store: dealer_id, dealer_company_id, product_id, guest hash, IP hash, raw IP, User-Agent, is_repeat.
Retention policy for ContactEvent is an unresolved dependency, separate from audit-log retention.

### searches
`id uuid PK · user_id uuid null · guest_hash varchar(64) null · query varchar(200) · normalized_query varchar(200) · filters jsonb · results_count int · created_at timestamptz`
Index BRIN on `created_at`. No PII in `query`.

## Billing

### plans
`id uuid PK · code varchar(20) UNIQUE · name varchar(80) · price_monthly decimal(14,2) · currency char(3) · features jsonb · limits jsonb · is_active boolean · sort_order int`

`limits` shape and validation: [DATABASE_RULES §12](DATABASE_RULES.md).

### subscriptions
| Column | Type | Null | Meaning |
|---|---|---|---|
| id | uuid | no | PK |
| company_id | uuid | no | FK companies |
| plan_id | uuid | no | FK plans |
| status | enum | no | pending_activation, trial, active, past_due, cancelled, expired |
| started_at | timestamptz | no | |
| current_period_start / current_period_end | timestamptz | no | `end > start` |
| auto_renew | boolean | no | Renewal intent |
| cancel_at_period_end | boolean | no | "Do not renew" without terminating |
| cancelled_at | timestamptz | yes | Only when terminated |
| created_at | timestamptz | no | |

Partial unique: one live subscription per company over
`('pending_activation','trial','active','past_due')`.

### subscription_payments
| Column | Type | Null | Meaning |
|---|---|---|---|
| id | uuid | no | PK |
| subscription_id | uuid | no | FK subscriptions |
| amount | decimal(14,2) | no | ≥ plan price at confirmation |
| currency | char(3) | no | Must equal the plan currency |
| provider | enum | no | manual, payme, click, uzum |
| status | enum | no | pending, paid, failed, refunded |
| external_id | varchar(120) | yes | Provider transaction id |
| confirmed_by | uuid | yes | Admin for manual confirmation |
| failure_reason | varchar(120) | yes | |
| paid_at | timestamptz | yes | |
| created_at | timestamptz | no | |

`UNIQUE (provider, external_id) WHERE external_id IS NOT NULL` is specified, not implemented; see
[DATABASE_RULES §13.1](DATABASE_RULES.md).

## Governance

### advertisements
`id uuid PK · placement enum(home_banner, category, search_sponsored, recommended_dealer, promotion_page) · company_id uuid · image_url text · target_url text · starts_at timestamptz · ends_at timestamptz · is_paid boolean · status enum(draft, active, ended) · label_required boolean DEFAULT true`

### complaints
`id uuid PK · reporter_user_id uuid · target_type enum(dealer, product, offer, price) · target_id uuid · reason enum(wrong_price, fake_product, bad_dealer_data, promotion_terms, phone, other) · description text · status enum(open, in_review, resolved, rejected) · resolution_note text null · handled_by uuid null · created_at`

### notifications
`id uuid PK · user_id uuid · type varchar(60) · channel enum(sms, telegram, push, in_app) · payload jsonb · status enum(queued, sent, failed, read) · sent_at timestamptz null · read_at timestamptz null · created_at`

`type` catalogue and payload shapes are defined per event (e.g. `dealer.verified`, `offer.stale`,
`subscription.expiring`, `payment.paid`). Payloads never contain secrets or raw `initData`.

### audit_logs
| Column | Type | Null | Meaning |
|---|---|---|---|
| id | uuid | no | PK |
| actor_user_id | uuid | yes | Acting user; null only for system |
| actor_type | enum | no | user, system |
| company_id | uuid | yes | Scope |
| action | varchar(80) | no | e.g. `dealer.approved` |
| entity_type | varchar(60) | no | Table/entity name |
| entity_id | uuid | yes | Target |
| before / after | jsonb | yes | Prior/new state, **redacted** |
| ip_hash | varchar(64) | yes | |
| user_agent | varchar(255) | yes | |
| request_id | varchar(64) | yes | Correlates a multi-row action |
| created_at | timestamptz | no | |

Append-only. Redaction list: [SECURITY_ARCHITECTURE §9](../architecture/SECURITY_ARCHITECTURE.md). Writer: `AuditModule.record`; `AuditModule.list` reads through a `SELECT`-only role while the write role is `INSERT` only (02.44, R-04). Actor invariant CHECK (`actor_type='user'` ↔ `actor_user_id IS NOT NULL`) and BRIN index are specified, not implemented. Retention stays open under Q-06.

### system_settings
`key varchar(80) PK · value jsonb · description varchar(255) · updated_by uuid · updated_at timestamptz`

Keys with defaults: `freshness.fresh_days=3`, `freshness.update_days=7`, `freshness.stale_days=14`,
`freshness.excluded_days=15`, `freshness.hide_stale=false`, `billing.grace_days=7`, `billing.intent_ttl_hours=72`,
`search.max_page_size=100`, `search.short_query_max=2`, `otp.ttl_minutes=5`, `trial.days=14`,
`recently_viewed.max=20`. Each key has a typed validator.

## Search support (AR-07)

### product_search_terms
| Column | Type | Null | Meaning |
|---|---|---|---|
| id | uuid | no | PK |
| product_id | uuid | no | FK products ON DELETE CASCADE |
| term | text | no | Alias as entered |
| term_normalized | text | no | `normalize(term)` |
| locale | varchar(8) | yes | `uz-Latn`, `ru`, null = any |
| weight | smallint | no | 100 exact brand, 50 alias, 10 derived |
| source | enum | no | moderator, dealer, system |
| created_at | timestamptz | no | |

Nullable uniqueness is specified, not implemented: `UNIQUE (product_id, term_normalized) WHERE locale IS NULL` and
`UNIQUE (product_id, term_normalized, locale) WHERE locale IS NOT NULL`; see [DATABASE_RULES §13.1](DATABASE_RULES.md).

### search_synonyms
`id uuid PK · term_from text · term_to text · locale varchar(8) null · is_active boolean`
Both sides normalized. Curated by a moderator. Nullable uniqueness is specified, not implemented:
`UNIQUE (term_from) WHERE locale IS NULL` and `UNIQUE (term_from, locale) WHERE locale IS NOT NULL`; see
[DATABASE_RULES §13.1](DATABASE_RULES.md).

## Ops

### import_jobs
`id uuid PK · company_id uuid · storage_key text · file_checksum varchar(64) · status enum(queued, processing, needs_confirmation, completed, failed) · total_rows int · valid_rows int · error_rows int · summary jsonb · created_by uuid · created_at · completed_at`

### import_job_errors
`id uuid PK · job_id uuid · row_number int · column_name varchar(60) null · message text · raw_value text null`
Intended uniqueness involving nullable `column_name` is unresolved; see [DATABASE_RULES §13.1](DATABASE_RULES.md).
PostgreSQL ordinary UNIQUE permits multiple NULLs. No implementation is claimed.

### export_jobs
`id uuid PK · requester_id uuid · company_id uuid null · type varchar(40) · status enum(queued, processing, completed, failed) · storage_key text null · created_at · completed_at · expires_at timestamptz null`
