# Database Review

Review of the XDealer logical schema in [`database/`](../database/). Findings reference the IDs in
[REVIEW_REPORT.md](REVIEW_REPORT.md). SQL fragments are **specification**, not migrations: no migration was created.

- Engine: PostgreSQL `[FROM_TZ §8.3]`
- ORM: Prisma `[ARCHITECTURE_DECISION]`
- Baseline: UUID PKs, `timestamptz` UTC, `DECIMAL` money, controlled statuses, unique barcodes, price history
  `[FROM_TZ §7.2]`

## 1. Entity relationship review

### 1.1 Tenancy root

`companies` is the tenancy root. That is the correct choice: it is the only entity the TZ consistently scopes
permissions to (`[FROM_TZ §3.1]` "har bir kompaniyadagi huquqlari alohida belgilanadi").

The review found that the documented schema does **not** consistently express this. Four tables
(`dealer_offers`, `promotions`, `product_match_requests`, `import_jobs`) point at `companies` while the ER diagram
points them at `dealers`. `dealers` is a 1:1 profile table (`company_id unique`) and has no independent identity in
any flow. See AR-02.

**Resolution:** `companies(id)` is the FK target for all dealer-owned rows. `dealers(id)` is used only where the
profile itself is read. `dealers` has no `status`; verification is `companies.status`.

```
companies 1 ── 0..1 dealers          (profile)
companies 1 ── 0..1 stores           (profile)
companies 1 ── 1..* company_members  (users with a company role)
companies 1 ── 0..* company_branches
companies 1 ── 0..* dealer_offers    (company_id)
companies 1 ── 0..* promotions
companies 1 ── 0..* subscriptions
```

### 1.2 Catalog root

`products` is the catalog root and is correctly independent of offers. Three defects:

1. `products` carries four overlapping measurement fields (`unit`, `volume_value`, `volume_unit`, `units_per_box`).
   `volume_unit` mixes mass (`g`,`kg`) and volume (`ml`,`l`) in one field, so the dimension of a product is only
   recoverable by convention. AR-04.
2. `product_barcodes` allows many barcodes per product (correct) but the merge operation is not specified in a way
   that survives the unique index. AR-10.
3. `products.merged_into_id` is a self-FK; the documented behavior ("archive source") means `merged_into_id` is
   informational and `status='archived'` is authoritative. This is consistent but must be stated once; currently
   DATABASE_RULES and ADMIN_ENDPOINTS describe it slightly differently (re-point vs archive).

### 1.3 Offer root

`dealer_offers` is the comparison root. Its relationships are right (product, company, regions, price history,
contact events, promotions) but its key is wrong (AR-01) and its lifecycle is duplicated (AR-11).

### 1.4 Billing root

`plans` → `subscriptions` → `subscription_payments` is the right shape. It is missing: an activation state, a
one-live-subscription constraint, and a defined relationship between a payment intent and the period it purchases.
AR-03.

### 1.5 Polymorphic references

`favorites(target_type,target_id)`, `complaints(target_type,target_id)`, `notifications.payload` are polymorphic and
correctly documented as service-layer validated. Risk accepted; mitigation is a CHECK on `target_type` plus a
service-level existence check. No join integrity is possible without separate tables, which is not worth the cost at
MVP scale.

## 2. Table-by-table findings

| Table | Finding | ID | Severity |
|---|---|---|---|
| `users` | `phone` unique — correct. `telegram_id` unique — correct. `deleted_at` + `status=deleted` duplicate the same fact; keep `status` authoritative. | AR-12 | LOW |
| `roles` / `permissions` / `role_permissions` | Correct. `scope` on `roles` is the guard that prevents a company role being assigned as a platform role — but nothing in the schema enforces it (no CHECK possible across tables; service guard documented). Acceptable. | — | — |
| `user_roles` | Correct for platform roles; unique `(user_id, role_id)` fine. | — | — |
| `user_permissions` | **Missing**, but referenced by the permission matrix. | AR-08 | HIGH |
| `otp_codes` | Correct. `attempts` and `expires_at` present. Missing `ip_hash` for abuse analysis (not required). | — | — |
| `user_sessions` | `telegram_init boolean` is ambiguous and is not needed: replace with `auth_method`. Missing `expires_at`/`revoked_at`, so a session cannot be expired independently of its refresh tokens. | AR-06 | HIGH |
| `refresh_tokens` | Correct rotation fields. `session_id` FK good. Unique on `token_hash` is implied but not stated — add it. | AR-19 | MEDIUM |
| `companies` | `stir` nullable + unique: two `NULL`s are allowed (dealer-only requirement, correct). `status` authoritative. Missing `suspended_reason`/`suspended_at` for moderation audit. | AR-19 | LOW |
| `company_members` | Correct. `status ∈ {active, removed}` fine. Missing `unique (company_id, user_id)` — present. Missing FK `role_id` scope check (service). | — | — |
| `company_branches` | Missing `company_id` composite unique `(id, company_id)` required for the composite FK from offers. Missing `is_active`. | AR-01 | HIGH |
| `stores` | `district_id` duplicates `companies.region_id/district_id`. Resolution: `companies` holds legal/activity geography; `stores` holds the delivery/physical address. Documented, no schema change. | AR-24 | LOW |
| `dealers` | Contains `status` in DATABASE_RULES §6 but the column does not exist. Remove the rule, not the column. | AR-02 | CRITICAL |
| `dealer_service_regions` | No relationship to `offer_regions`; unique with `district_id NULL` has the same NULL-distinct problem as offers (two rows with the same region and NULL district are both accepted). | AR-09 | HIGH |
| `regions`/`districts`/`cities` | `cities` is defined but no flow uses it; keep as `[DEFERRED]` or drop. `districts.code` unique globally is fine. | AR-22 | LOW |
| `categories` | Two-level tree enforced only by convention; a `depth` CHECK is not possible without a trigger. Acceptable; document "two levels, enforced in service". | — | — |
| `brands` | `merged_into_id` self-FK correct. | — | — |
| `products` | Measurement fields overlap and cannot express packaging content. `unit` includes `box` as a base unit. | AR-04 | CRITICAL |
| `product_translations` | Unique `(product_id, locale)` correct. No normalized column for search. | AR-07 | HIGH |
| `product_barcodes` | `barcode unique` correct. Missing normalization rule and merge algorithm. | AR-10 | HIGH |
| `product_images` | `url` and `storage_key` both stored — keep `storage_key` authoritative, `url` a cache. Document. | AR-24 | LOW |
| `product_match_requests` | `dealer_id` target ambiguity. `size jsonb` for a quantity is wrong (should be numeric + unit). | AR-02, AR-04 | HIGH |
| `dealer_offers` | Uniqueness, column identity, lifecycle duplication, duplicated `units_per_box`, no `pack_quantity`, no region invariant, no idempotency key for imports. | AR-01/02/04/11 | CRITICAL |
| `offer_regions` | Correct shape; unique with NULL `district_id` duplicated-row problem; no subset rule vs service regions. | AR-09 | HIGH |
| `offer_price_history` | Append-only, correct. `old_price` nullable for first row is right. Missing `reason`/`source_ref` (import job id) for traceability of bulk changes. | AR-13 | MEDIUM |
| `promotions` | Historical AR-18 finding: `offer_id` link, price revalidation and region cardinality were proposed, not accepted. Current offer-level/product-level alternatives and unresolved owner decisions are in `DATA_DICTIONARY.md`; no target or invalidation rule is selected. | AR-18 | MEDIUM |
| `favorites` | Polymorphic target accepted. `(user_id,target_type,target_id)` unique correct. | — | — |
| `recently_viewed` | No unique on `(user_id, product_id)`; "last N" undefined (N=20 proposed). | AR-23 | LOW |
| `contact_events` | `dealer_id` ambiguity; `is_repeat` is derived and stored — fine, but no index on the repeat-window query. No retention policy. | AR-02/16 | MEDIUM |
| `searches` | `query` and `normalized_query` both stored (fine, normalized is the searchable one). No retention, no partition strategy at volume. | AR-16 | MEDIUM |
| `plans` | `limits jsonb` untyped; `price_monthly` + `currency` correct. | AR-14 | MEDIUM |
| `subscriptions` | Enum lacks an activation state; `cancelled` overloaded; no one-live-per-company constraint; `auto_renew` + `cancelled` can contradict. | AR-03 | CRITICAL |
| `subscription_payments` | `subscription_id NOT NULL` is correct once the subscription exists at request time. `external_id` must be unique per provider, not globally. | AR-03/19 | HIGH |
| `advertisements` | `company_id` FK correct; `label_required` defaults true. `placement` enum is fine. No `impression`/`click` analytics in MVP — out of scope, correct. | — | — |
| `complaints` | Polymorphic target accepted. `handled_by` recorded; status transitions not guarded (service). | — | — |
| `notifications` | `type` free text; `payload` untyped; no preference table. | AR-17 | MEDIUM |
| `audit_logs` | Append-only correct. `before/after` need a documented redaction list; no `request_id` to correlate a multi-row action. | AR-16 | MEDIUM |
| `system_settings` | Correct key/value design. Keys are documented with defaults — good. Needs a typed validator per key. | AR-14 | MEDIUM |
| `import_jobs` | `dealer_id` ambiguity; no `file_checksum` for duplicate-upload detection; no idempotency on confirm. | AR-02/20 | MEDIUM |
| `export_jobs` | `company_id` nullable — correct for admin exports. Missing expiry for signed URLs. | AR-19 | LOW |
| `dealer_staff_invites` | Listed in the table groups but never defined. | AR-22 | LOW |

## 3. Foreign key rules

| Rule | Required behavior | Enforcement |
|---|---|---|
| `dealer_offers.company_id → companies.id` | Company must exist; must be `type IN ('dealer','distributor')` | FK + service check (SQL cannot join in a CHECK) |
| `dealer_offers.branch_id → company_branches.id` | Branch must belong to the **same** company | Composite FK `(branch_id, company_id) → company_branches(id, company_id)` |
| `dealer_offers.product_id → products.id` | `ON DELETE RESTRICT` | FK |
| `offer_price_history.offer_id → dealer_offers.id` | `ON DELETE RESTRICT` (never lose history) | FK; do **not** use CASCADE (previous doc left this as an open question — resolved here) |
| `subscriptions.company_id → companies.id` | One live subscription per company | Partial unique index |
| `subscription_payments.subscription_id → subscriptions.id` | `ON DELETE RESTRICT` | FK |
| `company_members.role_id → roles.id` | role scope must be `company` | Service guard (documented, tested) |
| `user_roles.role_id → roles.id` | role scope must be `platform` | Service guard |
| `product_barcodes.product_id → products.id` | Moving barcodes between products happens only via merge | Service, `RESTRICT` FK |

Rules adopted for this review:

- `ON DELETE RESTRICT` is the default for every business FK. `CASCADE` is allowed only for children that are
  meaningless without their parent and have no historical value (`import_job_errors`, `role_permissions`).
- No table is hard-deleted if it is referenced by `offer_price_history` or `audit_logs`.

## 4. Unique constraints

The DDL examples and index recommendations in this section are **specified, not implemented**. Prisma 7 representation
and migration behavior are unverified.

### 4.1 Offers (the central fix, AR-01)

```sql
-- One company-wide offer per product
CREATE UNIQUE INDEX dealer_offers_company_product_uq
  ON dealer_offers (company_id, product_id)
  WHERE branch_id IS NULL AND status <> 'archived';

-- One offer per branch per product
CREATE UNIQUE INDEX dealer_offers_branch_product_uq
  ON dealer_offers (branch_id, product_id)
  WHERE branch_id IS NOT NULL AND status <> 'archived';
```

Why partial indexes and not `UNIQUE (company_id, branch_id, product_id)`:

- PostgreSQL treats `NULL` as distinct, so a plain unique constraint with a nullable `branch_id` would allow
  unlimited company-wide duplicates.
- Two different rules are being enforced (one per company scope, one per branch scope). Partial indexes express both
  explicitly; a single constraint cannot.
- Archived offers are excluded so a dealer can publish a new offer after archiving the old one. This is a deliberate
  exception to "no duplicate rows": the archived row is history.

Why `price_type` was removed from the key (see D-01):

- With `price_type` in the key a dealer may hold a piece offer and a box offer for the same product at
  non-proportional prices. The comparison service would then have to choose one, "lowest price" becomes
  non-deterministic, and `distinct(dealer_id)` counts the same dealer twice.
- The TZ requires a price *type* per offer `[FROM_TZ §5.4]`, not multiple simultaneous price types per product.
- If the business later needs per-unit tiers, the correct model is `offer_price_tiers(offer_id, selling_unit, price)`
  with the offer as the container. Documented as `[DEFERRED]`, not built now.

### 4.2 Subscriptions (AR-03)

```sql
CREATE UNIQUE INDEX subscriptions_one_live_per_company_uq
  ON subscriptions (company_id)
  WHERE status IN ('pending_activation', 'trial', 'active', 'past_due');
```

### 4.3 Other uniqueness

**Status correction:** the recommendations in this review and in [DATABASE_RULES §13.1](../database/DATABASE_RULES.md)
are specifications only. No nullable-scope or partial unique index is claimed implemented. PostgreSQL ordinary UNIQUE
allows multiple rows with NULL in a key. `import_job_errors.column_name` remains unresolved pending owner choice.

| Constraint | Table | Note |
|---|---|---|
| `(telegram_id)` | `users` | Ordinary UNIQUE; many NULLs valid; specified, not implemented (see `DATABASE_RULES` §13.1) |
| `(stir)` | `companies` | Ordinary UNIQUE; many NULLs valid where business permits; specified, not implemented (see `DATABASE_RULES` §13.1) |
| `(company_id, user_id)` | `company_members` | Existing, correct |
| `(user_id, role_id)` | `user_roles` | Existing, correct |
| Nullable company scope | `user_permissions` | Specified, not implemented: `(user_id, permission_id) WHERE company_id IS NULL`; `(user_id, permission_id, company_id) WHERE company_id IS NOT NULL` |
| Nullable branch scope | `dealer_offers` | Specified, not implemented: `(company_id, product_id) WHERE branch_id IS NULL AND status <> 'archived'`; `(branch_id, product_id) WHERE branch_id IS NOT NULL AND status <> 'archived'` |
| `barcode` | `product_barcodes` | Existing, correct |
| `(product_id, locale)` | `product_translations` | Existing, correct |
| Nullable district scope | `offer_regions` | Specified, not implemented: `(offer_id, region_id) WHERE district_id IS NULL`; `(offer_id, region_id, district_id) WHERE district_id IS NOT NULL` |
| Nullable district scope | `dealer_service_regions` | Specified, not implemented: `(company_id, region_id) WHERE district_id IS NULL`; `(company_id, region_id, district_id) WHERE district_id IS NOT NULL` |
| `token_hash` | `refresh_tokens` | Unique constraint specified, not implemented |
| `(provider, external_id)` | `subscription_payments` | Partial unique where external_id IS NOT NULL; specified, not implemented (see `DATABASE_RULES` §13.1) |
| Nullable locale scope | `product_search_terms` | Specified, not implemented: `(product_id, term_normalized) WHERE locale IS NULL`; `(product_id, term_normalized, locale) WHERE locale IS NOT NULL` |
| Nullable locale scope | `search_synonyms` | Specified, not implemented: `(term_from) WHERE locale IS NULL`; `(term_from, locale) WHERE locale IS NOT NULL` |
| `(user_id, product_id)` | `recently_viewed` | Unique constraint specified, not implemented; upsert on view |
| `(job_id, row_number, column_name)` | `import_job_errors` | Nullable `column_name` multiplicity is unresolved; owner decision required (see `DATABASE_RULES` §13.1) |

## 5. Check constraints

| Constraint | Table | Rationale |
|---|---|---|
| `price > 0` | `dealer_offers`; promotion price positivity only where a selected promotion type carries a price | Promotion type/`new_product` price requirement unresolved; no unconditional `promotions.new_price` constraint selected |
| `min_order_qty > 0` | `dealer_offers` | Existing |
| `pack_quantity > 0 OR pack_quantity IS NULL` | `dealer_offers` | AR-04 |
| `selling_unit = 'box' → pack_quantity IS NOT NULL` | `dealer_offers` | A box without content cannot be normalized |
| `selling_unit <> 'box' → pack_quantity IS NULL` | `dealer_offers` | Keeps one interpretation |
| `freshness <> 'excluded' → last_price_updated_at IS NOT NULL` | `dealer_offers` | Freshness must be computable |
| `currency ~ '^[A-Z]{3}$'` | money tables | Prevent `uzs`, `UZS ` |
| `currency = 'UZS'` | offers/payments/plans | MVP policy `[PROPOSED]`; drop when multi-currency is approved |
| `ends_at > starts_at` | promotions, advertisements | Existing |
| `current_period_end > current_period_start` | subscriptions | Prevent zero-length periods |
| `amount >= 0` | subscription_payments | Refunds represented by `status`, not negative amounts |
| `base_quantity > 0` | products | AR-04 |
| `dimension` matches `base_unit` | products | Enforced by the `units` lookup + service; a generated column can enforce it |
| `deleted_at IS NULL OR status IN ('deleted','inactive','archived')` | users/companies/products/offers | Prevents "soft-deleted but active" |

## 6. Index recommendations (AR-19)

| Index | Table | Purpose |
|---|---|---|
| `(product_id, status, freshness)` partial `WHERE status='active'` | `dealer_offers` | Offer list per product — the hottest query |
| `(company_id, status, freshness)` | `dealer_offers` | Dealer cabinet and plan-limit counts |
| `(freshness)` partial `WHERE freshness IN ('stale','excluded')` | `dealer_offers` | Freshness cron touches only rows that can change |
| `(status, category_id)` partial `WHERE status='active'` | `products` | Catalog listing |
| GIN `(normalized_name gin_trgm_ops)` | `products` | Trigram search on normalized text |
| GIN `(to_tsvector('simple', search_text))` | `products` | FTS ranking |
| GIN `(term gin_trgm_ops)` | `product_search_terms` | Alias/typo search |
| `(barcode)` unique + `(barcode_normalized)` | `product_barcodes` | Exact barcode lookup by normalized value |
| `(company_id, occurred_at DESC)` | `contact_events` | Repeat detection + dealer analytics |
| `(dealer_company_id, occurred_at DESC)` | `contact_events` | Dealer contacts list |
| `(created_at)` BRIN | `searches`, `audit_logs` | Large append-only tables; BRIN is far cheaper than btree |
| `(company_id, status)` | `subscriptions` | Expiry job and admin list |
| `(user_id, status)` partial `WHERE status <> 'read'` | `notifications` | Unread badge |
| `(company_id, status)` | `import_jobs` | Job history |

Not recommended: an index on `dealer_offers.region_id` — regions live in `offer_regions`. An index on
`products.description` — never searched in the MVP.

## 7. Enum consistency

Single source of truth after remediation: [`database/DATABASE_RULES.md` §9](../database/DATABASE_RULES.md).
The table below lists the final vocabulary; any document using another value is inconsistent.

| Enum | Values |
|---|---|
| `companies.type` | `store`, `dealer`, `distributor` |
| `companies.status` | `pending`, `verified`, `rejected`, `suspended`, `inactive` |
| `company_members.status` | `active`, `removed` |
| `users.status` | `active`, `blocked`, `deleted` |
| `user_sessions.auth_method` | `otp`, `password`, `telegram` |
| `products.dimension` | `count`, `mass`, `volume` |
| `products.base_unit` | `piece`, `gram`, `milliliter` |
| `products.status` | `active`, `archived`, `hidden` |
| `dealer_offers.selling_unit` | `piece`, `gram`, `kilogram`, `milliliter`, `liter`, `box` |
| `dealer_offers.availability_status` | `in_stock`, `out_of_stock`, `on_order` |
| `dealer_offers.freshness` | `fresh`, `update_recommended`, `stale`, `excluded` |
| `dealer_offers.status` | `active`, `archived` *(no `stale` — see AR-11)* |
| `offer_price_history.source` | `manual`, `import`, `promotion` |
| `offer_price_history.reason` | `price_change`, `import`, `merge`, `expiry` |
| `promotions.type` | `percent`, `special`, `qty_discount`, `limited`, `new_product` |
| `promotions.status` | `scheduled`, `active`, `expired`, `cancelled` |
| `subscriptions.status` | `pending_activation`, `trial`, `active`, `past_due`, `cancelled`, `expired` |
| `subscription_payments.status` | `pending`, `paid`, `failed`, `refunded` |
| `subscription_payments.provider` | `manual`, `payme`, `click`, `uzum` |
| `import_jobs.status` | `queued`, `processing`, `needs_confirmation`, `completed`, `failed` |
| `complaints.status` | `open`, `in_review`, `resolved`, `rejected` |
| `notifications.channel` | `sms`, `telegram`, `push`, `in_app` |
| `notifications.status` | `queued`, `sent`, `failed`, `read` |
| `favorites.target_type` | `product`, `dealer`, `offer` |
| `advertisements.status` | `draft`, `active`, `ended` |

`trialing` is **not** a value; the existing `trial` is kept to avoid churn.

## 8. Multi-tenancy review

| Question | Answer | Enforcement |
|---|---|---|
| Can a user see another company's offers? | No | Company-scoped repository + IDOR tests |
| Can a user create data in a company they do not belong to? | No | Membership resolved server-side; `company_id` never from the body |
| Can a branch be attached to a foreign company's offer? | No | Composite FK |
| Can a company role be granted a platform permission? | No | Role `scope` check in the service |
| Can a platform admin read any company's data? | Yes, with `analytics:platform` / `user:manage`, audited | Permission + audit |
| Is `companies.id` exposed publicly? | Only as the public dealer id; no internal ids in public payloads | Contract |

Tenancy gap found: **`company_branches` had no unique `(id, company_id)`**, so the composite FK in AR-01 could not be
declared. Fixed in the data dictionary.

Second gap: **branch-level permissions are not modelled.** `company_members` grants company-wide permissions.
A dealer operator therefore sees every branch. The review recommends `company_members.branch_id NULL` (null = all
branches) as `[PROPOSED]`; it is not required by the TZ and must not be added without an owner decision
(`[OPEN_QUESTION]` Q-11).

## 9. Financial precision

| Concern | Rule |
|---|---|
| Storage | `DECIMAL(14,2)` for money `[FROM_TZ §7.2]`; never `FLOAT`/`DOUBLE` |
| Quantity | `NUMERIC(12,3)` (3 decimals: grams, milliliters, 0.001 units) |
| Derived unit price | Proposed D-03 contract in [DATABASE_RULES §2](../database/DATABASE_RULES.md): divide price by sold quantity converted to product comparison units; `pack_quantity` is total base units per box. `NUMERIC(20,6)` is conceptual result precision, not a numeric-bound decision. |
| Ordering | Compare at 6 decimals; ties broken by `last_price_updated_at DESC`, then `company_id` for determinism |
| Display | Round half-up to 2 decimals at serialization only |
| API transport | Decimal as a JSON **string**, never a JSON number (`"12000.00"`) |
| Currency | `char(3)` ISO-4217; `CHECK` format; MVP: UZS only |
| FX | Not implemented and not assumed. Comparison groups are filtered by currency; cross-currency comparison is disabled until a policy exists |
| Percentages | `NUMERIC(5,2)`, 0 < value ≤ 100 |
| Rounding of totals | Sum raw decimals, round once at the end, never per row |
| Negative values | Not used to represent refunds; `status='refunded'` is authoritative |

Statutory note: Uzbekistan uses sums with no practical subunit for consumer prices. `DECIMAL(14,2)` is retained for
correctness and future-proofing; display may omit the fraction. This is a presentation rule, not a storage change.

## 10. Measurement units

The model is defined fully in [DATABASE_RULES.md](../database/DATABASE_RULES.md) §3. Summary of the review's
decision (D-03):

```
dimension ∈ {count, mass, volume}
base unit:  count → piece,  mass → gram,  volume → milliliter
factor to base: piece 1, gram 1, kilogram 1000, milliliter 1, liter 1000
packaging: box is NOT a unit of measure; it is a pack with product-specific content
product.base_quantity : the amount of base units in one sellable item (1500 ml, 500 g, 1 piece)
offer.pack_quantity   : base units contained in one selling unit of 'box'
```

Consequences:

- A box of 12 × 1.5 L = 18 000 ml, so a 240 000 UZS box is 13 333.33 UZS/L.
- A box of 20 × 0.5 kg = 10 000 g, so a 180 000 UZS box is 18 000 UZS/kg.
- `1 kg` and `1 L` are never comparable; they are different dimensions of different products. Because comparison
  happens within one product, and a product has exactly one dimension, the cross-dimension case cannot arise.
- Pack content is product-specific and must never be assumed (no global "box = 12").

## 11. Soft delete and audit history

### 11.1 Deletion policy (AR-12)

| Entity | Mechanism | Why |
|---|---|---|
| `users` | `status='deleted'` + `deleted_at` | Login must fail; PII retention is a legal question |
| `companies` | `status='inactive'` + `deleted_at` | Offers hidden, data retained |
| `products` | `status='archived'` (no `deleted_at` needed) | Referenced by offers and history |
| `dealer_offers` | `status='archived'` | Referenced by price history and contact events |
| `company_branches` | `is_active=false` | Offers may reference the branch |
| `promotions` | `status='cancelled'` | Campaign history |
| `complaints` | never deleted | Moderation record |
| `notifications` | hard delete after retention | No historical value |
| `favorites`, `recently_viewed` | hard delete | User-owned preferences |
| `offer_price_history` | never deleted, never updated | `[FROM_TZ §14.2]` |
| `audit_logs` | never deleted, never updated | `[FROM_TZ §3.1]` |
| `searches`, `contact_events` | retention-based hard delete | Analytics, not records |
| `import_jobs` / `import_job_errors` | delete with the file after retention | Operational data |

Rule: `deleted_at` is **not** a global convention. A table either has a lifecycle `status`, an `is_active` flag, an
append-only rule, or (only where a hidden row must stay queryable) `deleted_at`.

### 11.2 Audit coverage

Required `audit_logs` writes: dealer verification/suspension, product create/merge/archive/hide, plan create/update,
manual payment confirmation, subscription change, user block/unblock, permission/role change, settings change,
advertisement create/end, complaint resolution.

Not audited (volume, no value): ordinary offer price updates — they are covered by `offer_price_history`, which is
the correct audit trail for prices. This distinction was missing and is now explicit.

Redaction list for `before`/`after`: password hashes, OTP codes, tokens, `initData`, full phone numbers (mask to last
4), email, STIR in non-admin contexts, any provider secret.

## 12. Referential and transactional integrity

| Operation | Transaction requirement |
|---|---|
| Offer create/update | Offer + `offer_price_history` + region rows + freshness in one transaction |
| Product merge | Lock products and dependent offers in deterministic order; re-point dependent catalog rows, promotions and offers; archive source; all-or-nothing. See proposed row-lock protocol in `DATABASE_RULES` §13; no advisory lock is claimed implemented. |
| Import confirm | Create N offers + N history rows + counters in one transaction, or fail entirely |
| Payment confirm | Payment `paid` + subscription activation + period + audit in one transaction |
| Plan change | Subscription update + audit + notification event in one transaction (notification sent async) |
| Company suspension | Company status + audit; offers hidden by predicate, not by mass update |

Isolation and concurrency protocol: see [DATABASE_RULES §13](../database/DATABASE_RULES.md). This review's earlier
general suggestion to use SERIALIZABLE/advisory locks is superseded by explicit READ COMMITTED row-lock and unique-key
protocol proposals; no runtime implementation is claimed.

## 13. Verdict

The schema documentation is **not damaged**; it is incomplete at exactly the three points where a database
implementation makes irreversible choices: entity identity, uniqueness scope, and units. Those are now specified.
Remaining database work before Prisma schema authoring:

1. Accept D-01, D-02, D-03 ([ARCHITECTURE_DECISIONS.md](ARCHITECTURE_DECISIONS.md)).
2. Answer Q-01, Q-02, Q-03 in [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md).
3. Write the Prisma schema from [`DATA_DICTIONARY.md`](../database/DATA_DICTIONARY.md) §1–§12, which is now
   consistent with the ER diagram and the rules document.
