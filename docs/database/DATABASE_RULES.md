# Database Rules

Invariants and algorithms that must hold in the schema and services. These are business rules encoded in data.
Reviewed and corrected in [architecture-review](../architecture-review/REVIEW_REPORT.md); the decisions behind the
changes are D-01 … D-08 in [ARCHITECTURE_DECISIONS](../architecture-review/ARCHITECTURE_DECISIONS.md).

**Owner of truth:** this document is the single source for enums, uniqueness, units and deletion policy. Other
documents reference it instead of restating it.

## 1. Money

| Rule | Enforcement |
|---|---|
| Money is `DECIMAL(14,2)` | Column type; never `FLOAT`/`DOUBLE`. `[FROM_TZ §7.2]` |
| Currency stored separately | `currency char(3)` on every money-bearing row. `[FROM_TZ §7.2]` |
| Currency format | `CHECK (currency ~ '^[A-Z]{3}$')` |
| MVP currency | `CHECK (currency = 'UZS')` `[PROPOSED]` under D-10; removed only with an approved multi-currency requirement (RM-37) |
| Currency must match within a comparison | Service filters by currency; comparison never converts |
| FX | **Not implemented.** No exchange rate, no conversion, no cross-currency ordering. |
| Storage rounding | Values are stored as given, rounded half-up to 2 decimals at write time |
| Derived unit price | Computed, never stored: `ROUND(price / quantity_in_base_units, 6)` as `NUMERIC(20,6)` |
| Comparison precision | 6 decimals; ties broken by `last_price_updated_at DESC`, then `company_id` (deterministic) |
| Display rounding | Half-up to 2 decimals at serialization only |
| API transport | Decimal serialized as a JSON **string** (`"12000.00"`), never a JSON number |
| Percentages | `NUMERIC(5,2)`, `0 < value <= 100` |
| Negative money | Not used; refunds are represented by `subscription_payments.status='refunded'` |
| Totals | Sum raw decimals, round once at the end |

## 2. Measurement, packaging and price comparison

This is the rule that prevents wrong price comparison `[FROM_TZ §4.5, §5.4]`. Revised: see
[REVIEW_REPORT AR-04](../architecture-review/REVIEW_REPORT.md).

### 2.1 Dimensions and base units

| Dimension | Base unit | Other units (factor to base) |
|---|---|---|
| `count` | `piece` (1) | — |
| `mass` | `gram` (1) | `kilogram` (1000) |
| `volume` | `milliliter` (1) | `liter` (1000) |

- A **box is not a unit of measure.** It is packaging whose content is product-specific.
- `kg` and `liter` are **different dimensions** and are never comparable.
- There is no global "1 box = N pieces". Pack content belongs to the product.

### 2.2 Product quantity

`products.dimension`, `products.base_unit` and `products.base_quantity` describe what one sellable item contains in
base units:

| Product | dimension | base_unit | base_quantity |
|---|---|---|---|
| Coca-Cola 1.5 L bottle | volume | milliliter | 1500.000 |
| Sugar 1 kg pack | mass | gram | 1000.000 |
| Bread loaf | count | piece | 1.000 |
| 12 × 1.5 L multipack (if sold as one item) | volume | milliliter | 18000.000 |

### 2.3 Offer selling quantity

`dealer_offers.selling_unit` is the unit the dealer's `price` refers to. When it is `box`, `pack_quantity` is
**required** and states how many *product base units* one box contains:

| Case | selling_unit | pack_quantity | Meaning |
|---|---|---|---|
| Single bottle | `piece` | NULL | Price per 1.5 L bottle |
| Box of 12 bottles | `box` | 18000 | Price per 12 × 1.5 L |
| Sugar by kg | `kilogram` | NULL | Price per kg |
| Loose sugar by gram | `gram` | NULL | Price per gram |

Constraints:

- `selling_unit='box'` ⟹ `pack_quantity IS NOT NULL AND pack_quantity > 0`
- `selling_unit<>'box'` ⟹ `pack_quantity IS NULL`
- `pack_quantity` is a **snapshot** at publish time. Changing the product's packaging does not silently change an
  existing offer's effective price; the dealer is prompted to review.

### 2.4 Normalized price

```
quantity_in_base_units(offer) =
    pack_quantity                                            if selling_unit = 'box'
    offer_minor_quantity * factor_to_base(selling_unit)      otherwise
```

For a simple offer, `offer_minor_quantity = 1`, so:

```
normalized_price = ROUND(price / (pack_quantity * factor_to_base(selling_unit)), 6)
```

Display unit per dimension:

| dimension | comparison unit | Displayed as |
|---|---|---|
| count | piece | so'm/dona |
| mass | kilogram | so'm/kg |
| volume | liter | so'm/l |

`normalized_price` is computed in the query/service and **never stored**, to avoid a second source of truth.

### 2.5 Comparison rules

1. Offers are comparable only if they belong to the **same product**. A product has exactly one dimension, so
   cross-dimension comparison is structurally impossible.
2. A store compares offers of one product via `normalized_price` in the product's comparison unit.
3. A box offer with a missing or invalid `pack_quantity` is rejected at write time (not shown uncomparable).
4. `min_order_qty` uses `min_order_unit` with the same unit vocabulary; it does not affect the normalized price, only
   eligibility for the store's order size.
5. Ranking never mixes products of different dimensions in one "lowest price" number.

Worked examples:

- A: 12 × 1.5 L box at 240 000 UZS → 240 000 / 18 000 ml = 13.333333 UZS/ml → **13 333.33 UZS/L**.
- B: single 1.5 L at 21 000 UZS → 21 000 / 1 500 = 14.0 UZS/ml → **14 000.00 UZS/L**. A is cheaper per litre.
- C: 20 × 0.5 kg box at 180 000 UZS → 180 000 / 10 000 g = **18 000.00 UZS/kg**.

### 2.6 Precision

| Value | Type |
|---|---|
| Quantity (`base_quantity`, `pack_quantity`, `min_order_qty`) | `NUMERIC(12,3)` |
| Money (`price`, amounts) | `DECIMAL(14,2)` |
| Derived normalized price | `NUMERIC(20,6)` at computation |
| Similarity / scores | `double precision` (non-financial only) |

No floating-point type is used on any path that produces a price.

## 3. Offer lifecycle and price freshness

Two independent fields. They were previously one enum and could disagree (see
[REVIEW_REPORT AR-11](../architecture-review/REVIEW_REPORT.md)).

- `dealer_offers.status ∈ {active, archived}` — **lifecycle**: published or withdrawn. Terminal for `archived`.
- `dealer_offers.freshness ∈ {fresh, update_recommended, stale, excluded}` — **derived price health**.

Thresholds are stored in `system_settings` and admin-editable `[FROM_TZ §5.4]`.

```mermaid
stateDiagram-v2
    [*] --> fresh: price created/updated
    fresh --> update_recommended: age > 3d
    update_recommended --> stale: age > 7d
    stale --> excluded: age > 14d
    excluded --> fresh: price updated
    stale --> fresh: price updated
    update_recommended --> fresh: price updated
```

| Age (days since `last_price_updated_at`) | Default freshness | Behavior |
|---|---|---|
| 0–3 | `fresh` | Ranked normally. |
| 4–7 | `update_recommended` | Shown with an update prompt to the dealer. |
| 8–14 | `stale` | Shown with a clear warning, or hidden per `freshness.hide_stale`. |
| 15+ | `excluded` | Removed from active search. |

Rules:

- `freshness` is derived from `last_price_updated_at`, cached in the row for query performance.
- The hourly cron recomputes it; updating a price resets it to `fresh` immediately.
- Hidden-vs-warned behavior for `stale` is a setting `[FROM_TZ §5.4]`.
- The platform never presents a stale price as current.
- The platform never automatically validates a dealer price as true `[FROM_TZ §14.3]`; freshness and verification are
  different signals.

### 3.1 Single visibility predicate

```
publicly_visible(offer) =
      offer.status = 'active'
  AND offer.freshness <> 'excluded'
  AND (offer.price_valid_until IS NULL OR offer.price_valid_until >= current_date)
  AND dealer_company.status = 'verified'
  AND dealer_company.type IN ('dealer','distributor')
```

An expired `price_valid_until` is not a fourth freshness value; it makes the offer ineligible at read time, the same
way `excluded` does. Any query that exposes an offer publicly uses this predicate; no other document defines its own
variant. Plan limits count offers with `status='active'` (archived offers are not consumption).

Region coverage is an additional, offer-scoped condition (`offer_regions`, §10), not part of this company/product
predicate. The full offer-precedence rule when a company-wide and a branch offer both apply is D-11 in
[ARCHITECTURE_DECISIONS](../architecture-review/ARCHITECTURE_DECISIONS.md); the resolver uses both conditions.

## 4. Price history

- Every change to `dealer_offers.price` appends a row to `offer_price_history` **in the same transaction**.
- `old_price` = previous price, `new_price` = new price, `changed_by` = actor, `source` recorded.
- `reason ∈ {price_change, import, merge, expiry}` and an optional `source_ref` (e.g. `import_jobs.id`) record why.
- History is append-only; no update/delete of history rows. `ON DELETE RESTRICT` from offers.
- Import-induced changes also append history with `source=import`.
- Retention: none by default; see Q-10. Deleting history is forbidden until a retention decision exists.

## 5. Canonical catalog, duplicate prevention and merge

- A product is created once; offers reference it `[FROM_TZ §14.1]`.
- Dedupe keys (in order): `product_barcodes.barcode_normalized` unique → brand + normalized name + quantity + unit +
  packaging similarity (`pg_trgm`).
- If similarity is below the confidence threshold, the system **must not** auto-merge; it creates a
  `product_match_requests` row for the moderator `[FROM_TZ §14.1]`.
- A dealer's Excel import never creates a product directly; it either matches an existing product or queues a match
  request.
- A product with offers is archived, never hard-deleted `[FROM_TZ §6.3]`.

### 5.1 Merge algorithm (AR-10)

Merging source S into target T, in one transaction, with an advisory lock on the union of both barcode sets:

1. Reject if `S = T`, or if S is referenced as a merge target.
2. Barcodes: let `shared = barcodes(S) ∩ barcodes(T)`, `uniqueS = barcodes(S) − barcodes(T)`.
   - `uniqueS` → re-point to T.
   - `shared` → re-point to T and delete the duplicate source row (the barcode continues to resolve to T; no data
     loss).
   - A barcode of S that already exists on a **third** product → abort with `PRODUCT_MERGE_CONFLICT` and return the
     conflicting barcodes.
3. Offers: re-point `product_id` to T. If the same company already has an active offer for T, abort with
   `PRODUCT_MERGE_CONFLICT` (do not silently pick one price).
4. Translations, images, promotions, match requests → re-point to T, de-duplicating by their natural keys.
5. Set `S.status='archived'`, `S.merged_into_id=T.id`.
6. Append an `audit_logs` row with the counts moved.
7. `offer_price_history` is **not** rewritten — historical rows keep their `offer_id`, and the offer now points at T.

The merge is idempotent: re-running it after success is a no-op because S is archived.

## 6. Verification lifecycle

```mermaid
stateDiagram-v2
    [*] --> pending: dealer registers
    pending --> verified: admin approves
    pending --> rejected: admin rejects
    verified --> suspended: admin suspends
    suspended --> verified: admin restores
    rejected --> pending: dealer resubmits
    verified --> inactive: company closed
```

- Verification status lives **only** on `companies.status`. `dealers` is a 1:1 profile and has no status column.
- Public visibility requires `companies.status = verified` **and** `companies.type IN ('dealer','distributor')`;
  the offer predicate in §3.1 is the implementation.
- On rejection/suspension, offers become invisible in public search but their data is retained.
- Verification changes are audited. `suspended_reason`/`suspended_at` are recorded.

## 7. Role storage decision `[ARCHITECTURE_DECISION]`

The TZ table `user_roles` is retained for **platform** roles. Company roles live on `company_members.role_id`,
because permissions are per company membership `[FROM_TZ §3.1]`.

- `user_roles` unique `(user_id, role_id)` where role scope = `platform`.
- `company_members` unique `(company_id, user_id)` with role scope = `company`.
- The service layer enforces that a platform role cannot be assigned as a company role and vice versa.
- Per-user exceptions (required by `[FROM_TZ §3.1]`: moderator may change plans **if explicitly granted**) are stored
  in `user_permissions`. Resolution order: **user grant → role permissions → deny**. Grants are audited and expire
  optionally. A company-scoped grant can never contain a platform-reserved permission (`settings:manage`,
  `role:manage`, `user:manage`, `plan:manage`, `analytics:platform`, `audit:read`).

## 8. Soft delete, archival and history

`deleted_at` is **not** a global convention. Each table has exactly one policy
([REVIEW_REPORT AR-12](../architecture-review/REVIEW_REPORT.md)):

| Entity | Mechanism | Why |
|---|---|---|
| users | `status='deleted'` + `deleted_at` | Login must fail; row may stay queryable for support |
| companies | `status='inactive'` + `deleted_at` | Offers hidden by predicate; data retained |
| products | `status='archived'` (no `deleted_at`) | Referenced by offers and history |
| dealer_offers | `status='archived'` | Referenced by history and contact events |
| company_branches | `is_active=false` | Offers may reference the branch |
| promotions | `status='cancelled'` | Campaign history |
| complaints | never deleted | Moderation record |
| notifications | hard delete after retention | No historical value |
| favorites, recently_viewed | hard delete | User-owned preference |
| offer_price_history | append-only, never deleted | `[FROM_TZ §14.2]` |
| audit_logs | append-only, never deleted | `[FROM_TZ §3.1]` |
| searches, contact_events | retention-based hard delete | Analytics, not records |
| import_jobs / import_job_errors | delete with the file after retention | Operational data |

Never hard-delete a row referenced by `offer_price_history` or `audit_logs`.

## 9. Status enums (single source of truth)

| Table | Values |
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
| `dealer_offers.status` | `active`, `archived` |
| `offer_price_history.source` | `manual`, `import`, `promotion` |
| `offer_price_history.reason` | `price_change`, `import`, `merge`, `expiry` |
| `promotions.status` | `scheduled`, `active`, `expired`, `cancelled` |
| `subscriptions.status` | `pending_activation`, `trial`, `active`, `past_due`, `cancelled`, `expired` |
| `subscription_payments.status` | `pending`, `paid`, `failed`, `refunded` |
| `promotions.type` | `percent`, `special`, `qty_discount`, `limited`, `new_product` |
| `complaints.status` | `open`, `in_review`, `resolved`, `rejected` |
| `import_jobs.status` | `queued`, `processing`, `needs_confirmation`, `completed`, `failed` |
| `notifications.channel` | `sms`, `telegram`, `push`, `in_app` |
| `notifications.status` | `queued`, `sent`, `failed`, `read` |

`pending_payment` is **not** a subscription status; "awaiting payment" is
`subscriptions.status='pending_activation'` plus `subscription_payments.status='pending'`. `stale` is **not** a
lifecycle status.

## 10. Service regions and offer regions (AR-09)

Two tables, two distinct meanings:

| Table | Meaning |
|---|---|
| `dealer_service_regions` | The **envelope**: regions/districts the dealer serves at all `[FROM_TZ §5.7]` |
| `offer_regions` | The **effective set** for one offer `[FROM_TZ §5.4]` |

Invariants:

1. `offer_regions` must be a subset of `dealer_service_regions` at write time. Violation →
   `OFFER_REGION_NOT_SERVED`.
2. When the dealer shrinks its envelope, affected offers are **not** silently hidden. They are flagged
   `update_recommended` with reason `region_outside_service_area` and the dealer is notified.
3. Public region filtering uses `offer_regions` only; the envelope is a dealer-side constraint.
4. A district-level `offer_regions` row is valid only if the district belongs to a served region.

## 11. Subscription and payment lifecycle (AR-03)

Two independent state machines. Full transition table: [ARCHITECTURE_DECISIONS D-02](../architecture-review/ARCHITECTURE_DECISIONS.md).

```
subscription: pending_activation ─┬─> active ──> past_due ──> expired
                                 ├─> trial  ──> active | expired
                                 └─> cancelled
payment:      pending ──> paid | failed      (paid ──> refunded)
```

Rules:

- A subscription is created **together with** a `pending` payment intent, in one transaction.
- Only a verified payment (manual confirmation by an admin, or a signature-verified webhook) may move a subscription
  to `active`; the amount must be at least the plan price and the currency must match.
- Trigger before a manual confirmation: audit row in the same transaction.
- One live subscription per company: partial unique index over
  `('pending_activation','trial','active','past_due')`.
- `active` + `auto_renew=false` + `cancel_at_period_end=true` means "do not renew"; it is **not** `cancelled`.
- `past_due` grants a grace period (`billing.grace_days`, default 7) with entitlements retained.
- `expired`/`cancelled` apply plan limits; data is never deleted `[FROM_TZ §11.2]`.
- Abandoned `pending_activation` older than 72 h is cancelled by a cleanup job; its payment intent becomes `failed`.

## 12. Plan limits

`plans.limits` is a JSON object with a fixed, validated shape:

```json
{
  "products": 50,
  "staff": 1,
  "excel_import": true,
  "analytics": "basic",
  "promotions": true,
  "ads": false,
  "priority": false,
  "duration_days": 30
}
```

- `products` (int ≥ 0), `staff` (int ≥ 0), `excel_import` (bool), `analytics` ∈ `none|basic|full`,
  `promotions` (bool), `ads` (bool), `priority` (bool), `duration_days` (int > 0).
- Unknown keys are rejected on write (a typo must not silently disable a limit).
- Limits are enforced **inside the transaction** that creates the resource, with the subscription row locked, so
  concurrent writes cannot exceed the cap.
- Counting rule: `products` = distinct products with `status='active'` offers of the company; `staff` = active
  `company_members` excluding the owner.

## 13. Consistency and transactions

- Any multi-table write runs in one transaction (offer + history + regions + freshness; merge; import batch; payment).
- Isolation level default `READ COMMITTED`; `SERIALIZABLE` or an advisory lock for merges, barcode changes and
  plan-limit enforcement.
- Unique indexes are the last line of defense against duplicates under concurrency.
- Every FK defaults to `ON DELETE RESTRICT`. `CASCADE` is allowed only for children with no historical value
  (`import_job_errors`, `role_permissions`, `product_search_terms`).
- `offer_price_history`, `audit_logs`, `searches` and `contact_events` are never referenced by a cascading delete.

## 14. Search data rules (AR-07)

- Product search text is stored normalized and indexed; normalization is one shared function, never duplicated in
  SQL and in the app.
- Aliases and synonyms are data (`product_search_terms`, `search_synonyms`), editable by a moderator.
- Barcode matching is exact on `barcode_normalized`, never fuzzy.
- Ranking is deterministic; ties break on `product_id`.
- Every search is recorded in `searches`, without PII.

Details: [SEARCH_ARCHITECTURE_REVIEW](../architecture-review/SEARCH_ARCHITECTURE_REVIEW.md).

## 15. Migration rules

- Migrations are forward-only and reviewed.
- Destructive migrations require a backup and a plan.
- Every schema change updates [DATA_DICTIONARY.md](DATA_DICTIONARY.md), [ER_DIAGRAM.md](ER_DIAGRAM.md) and
  [CHANGELOG.md](../CHANGELOG.md).
- Enum additions are additive; removing or renaming an enum value requires a data migration and an API review.
- Constraints are added `NOT VALID` and validated in a second step on large tables `[PROPOSED]`.
