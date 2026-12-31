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
| Derived unit price | Computed, never stored: `ROUND_HALF_UP(price / quantity_in_comparison_units, 6)` as `NUMERIC(20,6)`; denominator is sold quantity converted to piece, kilogram, or liter under §2 |
| Comparison precision | 6 decimals; ties broken by `last_price_updated_at DESC`, then `company_id` (deterministic) |
| Display rounding | Half-up to 2 decimals at serialization only |
| API transport | Decimal serialized as a JSON **string** (`"12000.00"`), never a JSON number |
| Percentages | `NUMERIC(5,2)`, `0 < value <= 100` |
| Negative money | Not used; refunds are represented by `subscription_payments.status='refunded'` |
| Totals | Sum raw decimals, round once at the end |

## 2. Measurement, packaging and price comparison

This is the proposed technical contract for preventing wrong price comparison `[FROM_TZ §4.5, §5.4]`.
**Proposed pending the relevant owner decision; D-03 remains Proposed.**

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
| Box of 12 bottles | `box` | 12 | Count of canonical retail product packages inside one box; total content = 12 × 1500 ml |
| Sugar by kg | `kilogram` | NULL | Price per kg |
| Loose sugar by gram | `gram` | NULL | Price per gram |

Constraints:

- `selling_unit='box'` ⟹ `pack_quantity IS NOT NULL AND pack_quantity > 0`
- `selling_unit<>'box'` ⟹ `pack_quantity IS NULL`
- `pack_quantity` is a **snapshot** at publish time. Changing the product's packaging does not silently change an
  existing offer's effective price; the dealer is prompted to review.
- Valid combinations are dimension-bound: count products may use `piece` or `box`; mass products may use `piece`,
  `gram`, `kilogram`, or `box`; volume products may use `piece`, `milliliter`, `liter`, or `box`. Reject all other
  dimension/selling-unit combinations. `piece` for mass/volume products means one sellable product item, whose
  quantity is `products.base_quantity`. `box` uses `product.base_quantity * pack_quantity`; `pack_quantity` is the count of packages, not grams or milliliters.
- No integer-multiple rule is imposed on `pack_quantity` by this contract.

### 2.4 Normalized price

The denominator is the sold quantity expressed in the product's base unit, then converted to the dimension's
comparison unit. Let `q_base` be:

```
q_base = product.base_quantity * offer.pack_quantity   when selling_unit = box
       = product.base_quantity                       when selling_unit = piece
       = 1                                           when selling_unit = gram or milliliter
       = 1000                                        when selling_unit = kilogram or liter
```

The unit represented by `q_base` is respectively product base units, product base units, grams, grams, milliliters,
or milliliters. Convert `q_base` to the comparison unit (`piece`, `kilogram`, `liter`) using the product dimension:
count: base `piece` / 1; mass: base grams / 1000; volume: base milliliters / 1000. Then:

```
normalized_price = ROUND_HALF_UP(price / quantity_in_comparison_units, 6)
```

All operations use exact decimal arithmetic; floating-point arithmetic is prohibited. `offer_minor_quantity` is not a
field and must not appear in this formula. `pack_quantity` is the count of packages; total content = `product.base_quantity * pack_quantity`.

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

- A: 12 × 1.5 L box at 240 000 UZS: `pack_quantity=12`; total content = 12 × 1500 ml = 18 L; comparison quantity=18 L; **13 333.333333 UZS/L**.
- B: one 1.5 L bottle at 21 000 UZS: `base_quantity=1500 ml`; comparison quantity=1.5 L; **14 000.000000 UZS/L**.
- C: 20 × 0.5 kg box at 180 000 UZS: `pack_quantity=20`; total content = 20 × 500 g = 10 kg; comparison quantity=10 kg; **18 000.000000 UZS/kg**.
- D: one 500 g sugar pack at 8 000 UZS, sold as `piece`: comparison quantity=0.5 kg; **16 000.000000 UZS/kg**.

### 2.6 Precision

| Value | Type |
|---|---|
| Quantity (`base_quantity`, `pack_quantity`, `min_order_qty`) | `NUMERIC(12,3)` |
| Promotion minimum quantity | Precision and scale unresolved until its quantity basis and unit are decided |
| Money (`price`, amounts) | `DECIMAL(14,2)` |
| Derived normalized price | `NUMERIC(20,6)` at computation |
| Similarity / scores | `double precision` (non-financial only) |

No floating-point type is used on any path that produces a price. The above promotion precision remains unresolved.

## 3. Offer lifecycle and price freshness

Two independent fields. They were previously one enum and could disagree (see
[REVIEW_REPORT AR-11](../architecture-review/REVIEW_REPORT.md)).

- `dealer_offers.status ∈ {active, archived}` — **lifecycle**: published or withdrawn. Terminal for `archived`.
- `dealer_offers.freshness` is **derived price health**, computed from `last_confirmed_at`; it is not a persisted column in the MVP baseline. Status is the only persisted lifecycle field (`active`/`archived`).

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

Merging source S into target T, in one transaction, using the product → offer → promotion → barcode lock order in §13:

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

- `user_roles` unique `(user_id, role_id)` where `revoked_at IS NULL` (active platform assignment only); revoked rows
  stay for history. Re-grant revokes the old row and inserts a new row in one transaction. Revocation sets
  `revoked_at`/`revoked_by` together and writes an audit row in the same transaction. Rows are not hard-deleted.
- `company_members` unique `(company_id, user_id)` with role scope = `company`.
- The service layer enforces that a platform role cannot be assigned as a company role and vice versa.
- Per-user exceptions (required by `[FROM_TZ §3.1]`: moderator may change plans **if explicitly granted**) are stored
  in `user_permissions`. Resolution order: **user grant → role permissions → deny**. Each grant requires a reason and
  an expiry (Q-Identity-07); expired grants give no access. Grant and revoke are audited, and self-grant is forbidden.
  A company-scoped grant can never contain a platform-reserved permission (`settings:manage`,
  `role:manage`, `user:manage`, `plan:manage`, `analytics:platform`, `audit:read`). **Approved target (`ODR-ADMIN-01`,
  2026-12-31):** `dealer:read` and `dealer:moderate` are also platform-only and must not be grantable through
  company-scoped grants; the current provisioning code does not yet include them in the reserved set. No schema change is
  required for this permission data change.
- `AdminModule` writes `user_roles` and `user_permissions` (Q-Identity-06). `CompaniesModule` reads them for
  permission resolution only. Role/permission catalog and `role_permissions` writer ownership remains TD-01 open.
- `CompanyMembersModule` owns membership lifecycle. On membership removal it calls the public
  `AdminMembershipGrantCleanup.revokeCompanyScopedGrants(userId, companyId, actorId, tx)` contract (exported by AdminModule) inside one transaction; it never
  writes `user_permissions` directly. Both membership removal and company-scoped grant revocation commit or roll
  back together.
- `user_roles` holds platform roles and is not hard-deleted; revocation keeps provenance and writes an audit row.

## 8. Soft delete, archival and history

`deleted_at` is **not** a global convention. Each table has exactly one policy
([REVIEW_REPORT AR-12](../architecture-review/REVIEW_REPORT.md)):

| Entity | Mechanism | Why |
|---|---|---|
| users | `status='deleted'` + `deleted_at` | Login must fail; row may stay queryable for support. Both fields are set in one transaction; the consistency CHECK is specified in `IDENTITY_SCHEMA_DELTA_PROPOSAL.md` (02.44), not implemented |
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
| `audit_logs.actor_type` | `user`, `system` |
| `user_sessions.auth_method` | `otp`, `password`, `telegram` |
| `products.dimension` | `count`, `mass`, `volume` |
| `products.base_unit` | `piece`, `gram`, `milliliter` |
| `products.status` | `active`, `archived`, `hidden` |
| `dealer_offers.selling_unit` | `piece`, `gram`, `kilogram`, `milliliter`, `liter`, `box` |
| `dealer_offers.availability_status` | `in_stock`, `out_of_stock` (MVP; `on_order` requires an approved decision) |
| `dealer_offers.freshness` | Derived from `last_confirmed_at`; not a persisted column in the MVP baseline |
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
- Limits are enforced inside the resource-creation transaction after locking company `FOR UPDATE` and then the
  applicable subscription row `FOR UPDATE`, so concurrent writes for one company cannot exceed the cap. This follows
  the company → subscription order in §13.
- Counting rule: `products` = distinct products with `status='active'` offers of the company; `staff` = active
  `company_members` excluding the owner.

## 13. Consistency and transactions

These are proposed enforcement protocols for the modular monolith, not implemented or runtime-verified behavior.
Use `READ COMMITTED` by default. Apply listed row locks in a shared order in every competing write path; constraints
remain the final defense against races. Every listed multi-record operation is atomic: failure rolls back all writes.

| Invariant / operation | Owning module | Transaction and lock protocol | Isolation / retry / idempotency |
|---|---|---|---|
| Company eligibility vs offer create | OffersModule validates; CompaniesModule owns company type/status | In one transaction, `SELECT ... FOR SHARE` the company row before validating type/status; continue company → product → offer lock order. Company type/status changes take the conflicting `FOR UPDATE` row lock before changing eligibility. | READ COMMITTED; no duplicate offer due to unique indexes. Company type/status writers must not lock product/offer rows before the company row. |
| Membership/permission revocation vs protected write | CompanyMembersModule owns membership; AdminModule is sole writer of `user_permissions` | Protected transaction locks the active membership row `FOR SHARE`, then the relevant `user_permissions` grant row `FOR SHARE`, before authorization and mutation. Revocation/status/role change locks the membership row `FOR UPDATE`. Both paths use the same membership → grants lock order. | READ COMMITTED; mutation denied if revocation commits first; otherwise it commits before revocation. Revocation and audit commit together. |
| Company membership removal vs company-scoped permission grants | CompanyMembersModule owns membership; AdminModule owns `user_permissions` | `CompanyMembersModule.remove` locks membership `FOR UPDATE`, marks it removed, then calls the narrow `AdminMembershipGrantCleanup.revokeCompanyScopedGrants(userId, companyId, actorId, tx)` contract in the same transaction. `AdminModule` locks active company-scoped grant rows `FOR UPDATE` in ascending id order, sets `revoked_at`/`revoked_by`, and writes audit rows. `CompanyMembersModule` never writes `user_permissions`; `AdminModule` opens no nested transaction and does not commit or roll back with `tx`. | READ COMMITTED; one commit or rollback for both changes. Admin/audit failure rolls back membership and grants. Revoke is idempotent when no active row exists. Tests cover atomic success, rollback, audit rows and module boundary. If one transaction context cannot cross module services, stop and report; do not use a direct write. |
| Platform role/user permission grant vs re-grant | AdminModule | Lock order is membership → grants. For a company-scoped grant, first lock the active `company_members` row `FOR SHARE`, re-check status, and reject if removed/inactive; then lock any existing active grant row `FOR UPDATE` and re-read state: valid active → return; expired active → revoke old row and insert new row; no active row → insert. Partial unique index on active rows is the final defense. Retry `23505` only when the violated constraint/index name matches an expected active partial unique index (`user_permissions_global_unique`, `user_permissions_company_unique`, `user_roles_active_unique`). On an expected conflict, roll back, start a fresh transaction, re-read current state, and retry at most once; a persistent conflict returns a deterministic conflict result. Never retry a primary-key, foreign-key, other unique, validation or CHECK violation. Verify how Prisma 7 exposes the constraint name during implementation; if it cannot be read, do not retry. | READ COMMITTED; membership → grants lock order on grant and removal paths; no duplicate active grants. Grant/revoke audit writes are in the same transaction. |
| Refresh token retention cleanup | AuthModule | Chain-atomic deletion: a rotation chain (predecessor/successor set in one `user_session`) is eligible only when every row has `expires_at < now() - interval '30 days'`. Select eligible chain heads ordered by `expires_at, id` with `LIMIT N`; in one transaction, lock all chain rows `FOR UPDATE` in ascending `(created_at, id)` order (same order as rotation), re-check eligibility and no active token, then delete oldest-first (predecessor before successor). Use `FOR UPDATE NOWAIT` or a bounded lock timeout; skip a locked chain and retry later with a bounded retry count. Never delete a row from a partially retained chain. Never delete active tokens. | READ COMMITTED; each batch is atomic and idempotent; a failed batch rolls back. `ON DELETE SET NULL` is not a no-block guarantee: deleting a successor updates and locks the predecessor and can wait on another transaction. Chain-atomic oldest-first deletion avoids clearing a retained predecessor's `replaced_by` and preserves reuse history for the full window. Composite FK preserves session ownership; `UserSession` is never deleted. If chain-wide locking cannot be established, mark cleanup as an implementation blocker. |
| Product dimension/base-unit change vs offer write | ProductsModule owns product; OffersModule owns offer | Offer write locks product `FOR SHARE`, validates dimension/unit and writes offer. Product dimension/base-unit update locks product `FOR UPDATE`, then dependent offers `FOR UPDATE` in ascending id order before validation/update. | READ COMMITTED; if dependent offers prohibit the change, reject and roll back; exact product-change policy remains unresolved. |
| Dealer service regions vs offer regions | DealersModule owns `dealer_service_regions` assignments; GeographyModule owns `regions`/`districts`; OffersModule owns `offer_regions` | Dealer envelope replacement: company `FOR UPDATE` → affected offers `FOR UPDATE` by ascending id → assignment rows in stable `(region_id,district_id,id)` order; re-evaluate and flag affected offers in that transaction. Offer-region replacement: company `FOR UPDATE` → target offer `FOR UPDATE` → assignment rows in stable `(region_id,district_id,id)` order; validate the subset after locks, then replace rows. Both paths take company first. | READ COMMITTED; same-company changes serialize and a shrink cannot race a new offer-region assignment. Roll back the whole replacement if validation or a constraint fails. Retry deadlock victim only after rollback; FK/unique/validation failures are not blind-retried. |
| Offer price vs price history/promotions | OffersModule owns `dealer_offers`; PricingModule owns `offer_price_history`; PromotionsModule owns promotions | Offer price write: company `FOR SHARE` → product `FOR SHARE` → offer `FOR UPDATE` → related promotions `FOR UPDATE` by ascending id; append history through PricingModule in the same transaction. Promotion create: company `FOR SHARE` → product `FOR UPDATE` → target offer row(s) `FOR UPDATE` by ascending id → existing related promotion row(s) `FOR UPDATE` by ascending id; only then validate/insert. Promotion update: nonlocking read of old/new target anchors; lock company anchors `FOR SHARE` by ascending id, product anchors `FOR UPDATE` by ascending id, offer rows `FOR UPDATE` by ascending id, then promotion rows `FOR UPDATE` by ascending id; recheck target after locks and restart the whole transaction if it changed. A derived promotion-state change follows the same company → product → offer → promotion order and updates the OffersModule-owned projection through its public service in the same transaction. Exact target/eligible row set depends on the unapproved model. | READ COMMITTED is valid only if every competing path, including create/update/state projection, follows these locks. Promotion creation's product `FOR UPDATE` conflicts with price writes' product `FOR SHARE`, preventing stale price validation. Roll back promotion, offer projection, offer price and history together. Business validation/invalidation remains unresolved. |
| Subscription creation and plan limit | SubscriptionsModule | Lock company `FOR UPDATE` first (even if no subscription exists), then subscription row(s) `FOR UPDATE` by id; create pending subscription/payment and enforce the partial unique live-subscription index in the same transaction. | READ COMMITTED; company lock serializes same-company plan checks and the unique index arbitrates duplicate live creates. After a uniqueness race, roll back and read the winner; do not replay creates blindly. |
| Manual payment confirmation | PaymentsModule owns payment; SubscriptionsModule owns entitlement | Read payment ownership without locking to resolve company/subscription ids; then lock company `FOR UPDATE` → subscription `FOR UPDATE` → payment `FOR UPDATE`; recheck references/state and write payment/subscription/audit in one transaction. | READ COMMITTED; `paymentId` is the command resource identity. If already paid, return the existing outcome without another transition/audit; incompatible terminal state is a conflict. The current endpoint has no body, so there is no distinct client payload to compare. |
| Provider payment webhook | PaymentsModule owns provider payment and event processing; SubscriptionsModule owns entitlement | Verify signature and resolve payment/event ownership without locking; then lock company `FOR UPDATE` → subscription `FOR UPDATE` → payment `FOR UPDATE` → insert/read receipt keyed `(provider,event_id)`, storing payload fingerprint and result in the same transaction. All webhook paths must use this order; receipt conflict is resolved after the payment lock and rechecked before state transition. | Provider event identity and receipt storage remain unresolved. `external_id` identifies a transaction, not every event. Same event id/same payload replays the stored result; same id/different payload conflicts. No webhook idempotency claim until event identity and atomic receipt storage are specified. |
| Product merge vs offer mutation | ProductsModule owns merge; OffersModule owns offer | Merge locks source/target products `FOR UPDATE` in ascending UUID order → affected offers `FOR UPDATE` in ascending id order → promotions `FOR UPDATE` in ascending id order → barcodes/translations/images/match requests in table order and ascending id. Offer writes take company `FOR SHARE` → product `FOR SHARE` → offer `FOR UPDATE`. | READ COMMITTED; merge and offer writes serialize at the product lock. Unique conflicts abort merge for moderator resolution; no blind retry. Serializable is not the default. |
| Import confirmation vs repeated/concurrent confirmation | ImportsModule owns import job; OffersModule owns offer writes | Lock import job `FOR UPDATE`; require confirmable state; process deterministic product/offer key order and use normal product/offer locks; update counters/status in same transaction. | READ COMMITTED; confirmation request idempotent by job/state; concurrent second confirmer sees terminal/in-progress state and does not duplicate. |
| Subscription cancellation/plan change/expiry | SubscriptionsModule | Lock company `FOR UPDATE` → subscription `FOR UPDATE`; write state, audit and outbox/event record (if selected) in one transaction. Do not lock payment rows unless the transition also confirms a payment; then use the payment-confirmation order above. | READ COMMITTED; repeated same terminal command is a no-op; incompatible state transition conflicts. Notification delivery is outside the DB transaction as already documented. |
| Company suspension | CompaniesModule owns company; OffersModule owns offers | Lock company `FOR UPDATE`, update status and audit in one transaction. Offer writes take company `FOR SHARE` first, so they serialize; do not mass-update offers as stated in §3. | READ COMMITTED; no offer rows are changed. Retry only a deadlock victim after rollback. |

Application/client retry keys are a proposed protocol, not currently represented by a documented receipt table or key column:
for commands whose side effects are not naturally idempotent (including an offer price-update PATCH), scope a key by
tenant/company, command type and caller-supplied key; store a payload fingerprint and committed result atomically
with the command, under a unique constraint on that scope. Same key plus same payload replays the stored result; same key with
a different payload returns a conflict and performs no write. A key cannot be reused for another payload during the receipt's
retention window; the retention window is unresolved. The exact API header, receipt schema and actor scope remain unresolved
architecture/API decisions; current offer price writes therefore cannot claim database-enforced request idempotency.
Offer identity alone does not distinguish a safe replay from a new price command and duplicate price-history append.
Import confirmation is keyed by immutable `import_jobs.id` and locked job state. Manual payment confirmation uses
`paymentId` with no request body and an already-paid no-op contract.

Provider-side event identity is distinct from both provider transaction identity (`external_id`) and application/client
retry keys. Whether each provider supplies a stable event id, its mapping to `external_id`, and the schema/table that
records `(provider,event_id,payload_fingerprint,result)` remain unresolved integration/schema questions. The existing
`(provider,external_id)` uniqueness rule cannot alone deduplicate multiple distinct webhook events for one transaction.

There is no globally proven lock order across every module operation. The orders above cover documented competing paths only;
unlisted multi-row operations must be reviewed before implementation. Retry PostgreSQL deadlock victims only after complete
rollback. Retry serialization failures only if a particular transaction deliberately uses SERIALIZABLE (READ COMMITTED is
the baseline). An ambiguous connection failure after commit is retried only with a persisted application/provider identity;
the application receipt and provider event receipt mechanisms are currently unresolved and absent. Unique, FK, check,
authorization, validation, and conflicting-payload errors are not automatically retried. Retried requests reuse the same key.
These are proposals, not implementation or runtime verification.

- Every FK defaults to `ON DELETE RESTRICT`. `CASCADE` is allowed only for children with no historical value
  (`import_job_errors`, `role_permissions`, `product_search_terms`).
- `offer_price_history`, `audit_logs`, `searches` and `contact_events` are never referenced by a cascading delete.

## 13.1 Nullable uniqueness catalog — specified, not implemented

PostgreSQL ordinary unique constraints treat NULL values as distinct. The following is the documented intended catalog;
no index is claimed implemented. For nullable scoped keys, null is treated as a distinct logical scope and at most one
row is intended per non-null scope plus the NULL scope unless stated otherwise. Prisma 7 representation and generated
migration behavior must be verified against the selected stable version; partial/expression definitions may require
custom SQL migrations and replay/shadow-database verification.

| Table / nullable key | NULL meaning and multiplicity | Intended rule / PostgreSQL definition | Status |
|---|---|---|---|
| `users.phone` | Soft-deleted row (`deleted_at IS NOT NULL`); phone may be reused only by an active user | `UNIQUE (phone) WHERE deleted_at IS NULL`; soft-delete consistency `CHECK ((status = 'deleted') = (deleted_at IS NOT NULL))` | Specified, not implemented; partial index + CHECK |
| `users.telegram_id` | Not linked; many NULLs valid | `UNIQUE (telegram_id)`; PostgreSQL ordinary NULL-distinct behavior is intended | Specified, not implemented; ordinary unique constraint |
| `user_roles(user_id, role_id)` | Revoked row (`revoked_at IS NOT NULL`) is kept for history; active row has `revoked_at IS NULL` | `UNIQUE (user_id, role_id) WHERE revoked_at IS NULL`; revoke-pair `CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))` | Specified, not implemented; partial index + CHECK |
| `companies.stir` | Not supplied; many NULLs valid where business permits | `UNIQUE (stir)`; PostgreSQL ordinary NULL-distinct behavior is intended | Specified, not implemented; ordinary unique constraint |
| `subscription_payments(provider, external_id)` | No provider transaction id; many NULLs valid | `UNIQUE (provider, external_id) WHERE external_id IS NOT NULL` | Specified, not implemented; partial index |
| `user_permissions(user_id, permission_id, company_id)` | NULL = global permission; one active row per pair intended; revoked row (`revoked_at IS NOT NULL`) frees the key for re-grant; an expired row (`expires_at <= now()`) with `revoked_at IS NULL` gives no access and is revoked before re-grant | `UNIQUE (user_id, permission_id) WHERE company_id IS NULL AND revoked_at IS NULL`; `UNIQUE (user_id, permission_id, company_id) WHERE company_id IS NOT NULL AND revoked_at IS NULL` | Specified, not implemented; partial indexes. Grant retries `23505` only for these named indexes after rollback and fresh re-read (§13) |
| `offer_regions(offer_id, region_id, district_id)` | NULL district = whole region; one whole-region row per offer/region; district rows unique per offer/region/district | `UNIQUE (offer_id, region_id) WHERE district_id IS NULL`; `UNIQUE (offer_id, region_id, district_id) WHERE district_id IS NOT NULL` | Specified, not implemented; partial indexes |
| `dealer_service_regions(company_id, region_id, district_id)` | NULL district = whole region; one whole-region row per company/region; district rows unique per company/region/district | `UNIQUE (company_id, region_id) WHERE district_id IS NULL`; `UNIQUE (company_id, region_id, district_id) WHERE district_id IS NOT NULL` | Specified, not implemented; partial indexes |
| `dealer_offers(company_id, product_id, branch_id)` | NULL branch = company-wide offer | `UNIQUE (company_id, product_id) WHERE branch_id IS NULL AND status <> 'archived'`; `UNIQUE (branch_id, product_id) WHERE branch_id IS NOT NULL AND status <> 'archived'` | Specified, not implemented; partial indexes |
| `product_search_terms(product_id, term_normalized, locale)` | NULL locale = any locale; one such alias intended per product/term | `UNIQUE (product_id, term_normalized) WHERE locale IS NULL`; `UNIQUE (product_id, term_normalized, locale) WHERE locale IS NOT NULL` | Specified, not implemented; partial indexes |
| `search_synonyms(term_from, locale)` | NULL locale = any locale; one such source term intended | `UNIQUE (term_from) WHERE locale IS NULL`; `UNIQUE (term_from, locale) WHERE locale IS NOT NULL` | Specified, not implemented; partial indexes |
| `import_job_errors(job_id, row_number, column_name)` | NULL meaning and allowed multiplicity unresolved | Existing logical key is `(job_id, row_number, column_name)`; ordinary NULL-distinct, NULLS NOT DISTINCT, and an alternate key are alternatives only; no strategy selected | Unresolved; no index specified |

Ordinary PostgreSQL unique constraints allow multiple NULL values; the partial predicates above make the intended NULL
scope explicit. `NULLS NOT DISTINCT` remains a possible PostgreSQL alternative for `import_job_errors`, not a decision.
Prisma 7 representation, generated migration behavior, custom SQL requirements, migration replay and shadow-database
behavior are unverified. This catalog describes specifications only, not implemented database constraints.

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
