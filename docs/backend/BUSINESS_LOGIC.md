# Business Logic

> Quantity-normalization contract below is a **proposed technical specification pending the relevant owner decision**;
> D-03 remains Proposed. It is not implemented or runtime-verified.

The algorithms that must be correct. Each is a service-level responsibility, tested explicitly.

## 1. Product matching and dedupe

Goal: one canonical product; never create a duplicate `[FROM_TZ §14.1]`.

```text
normalize(name):
  Unicode NFKC → lowercase
  replace ё→е, й→и (Cyrillic normalize)
  Cyrillic → Latin transliteration (table in search review)
  remove diacritics, punctuation except letters/digits
  normalize decimal comma and unit spellings
  collapse spaces
```

This is **one shared function** used for stored values, aliases and queries. Full specification and the
Cyrillic→Latin table: [SEARCH_ARCHITECTURE_REVIEW](../architecture-review/SEARCH_ARCHITECTURE_REVIEW.md) §3.

Candidate search:
1. Exact `barcode_normalized` match → high confidence (never fuzzy).
2. Exact normalized name + brand + quantity + dimension.
3. `pg_trgm` similarity ≥ threshold on `normalized_name` (e.g. 0.45 `[ASSUMPTION]`).
4. Combine score: barcode match = 1.0; else weighted name/brand/quantity/packaging.
5. Aliases in `product_search_terms` participate in matching but not in dedupe scoring.

Decision:

| Score | Action |
|---|---|
| ≥ 0.90 (or barcode match) | Attach offer to the product. |
| 0.60–0.89 | Create `product_match_requests` for moderator. |
| < 0.60 | Treat as a new product request for moderator. |

Rule: the system **never** auto-merges on an uncertain match. Merges are moderator actions.

## 2. Unit normalization and comparison

The authoritative model is [DATABASE_RULES §2](../database/DATABASE_RULES.md) and
[MVP_DOMAIN_BASELINE.md §2](../architecture-review/MVP_DOMAIN_BASELINE.md). Implementation contract:

`pack_quantity` is the **integer count of canonical retail product packages inside one box**. It is not the total base
quantity in grams or milliliters.

```text
total_base_quantity(offer, product):
  if offer.selling_unit == piece: return product.base_quantity
  if offer.selling_unit == box:
    require offer.pack_quantity > 0 (positive integer count of packages)
    return product.base_quantity * offer.pack_quantity

quantity_in_comparison_units(offer, product):
  q = total_base_quantity(offer, product)
  count  -> q pieces
  mass   -> q grams / 1000 kilograms
  volume -> q milliliters / 1000 liters

normalized_price(offer, product):
  return ROUND_HALF_UP(offer.price / quantity_in_comparison_units(offer, product), 6)

comparison_unit(dimension):
  count -> piece | mass -> kilogram | volume -> liter
```

`ROUND_HALF_UP` is the explicit rounding mode. Use exact decimal arithmetic; never use floating point.

Rules:

- Comparison happens **only within one product**. A product has one dimension, so mass and volume offers can never
  meet in one comparison list.
- `box` is packaging, not a unit: it requires `pack_quantity` (count of packages per box); total content is
  `product.base_quantity * pack_quantity`. Do not treat `pack_quantity` as grams or milliliters.
- Reject selling units incompatible with the product dimension. For mass/volume products, `piece` means one product
  item and uses `product.base_quantity`.
- For count products, enforce `base_quantity = 1` and `base_unit = piece`.
- A box offer without a valid `pack_quantity` is rejected at write time, never stored uncomparable.
- MOQ is a positive integer in `selling_unit`. It is not used in normalized price.
- Ranking and price filters use `normalized_price`, not the raw `price`.
- No floating point anywhere on this path.

Worked examples:

- Example 1 (volume): Coca-Cola 1.5 L bottle, `base_quantity = 1500 ml`; box `pack_quantity = 12`; total content =
  12 × 1500 ml = 18000 ml = 18 L; box price 240000 UZS; normalized price = 240000 / 18 = 13333.333333 UZS/L.
- Example 2 (mass): chocolate bar 100 g, `base_quantity = 100 g`; box `pack_quantity = 24`; total content =
  24 × 100 g = 2400 g = 2.4 kg; box price 100000 UZS; normalized price = 100000 / 2.4 = 41666.666667 UZS/kg.

## 3. Lowest price and dealer count on product card

```text
offers = publicly_visible offers of this product, region filter optional
lowest = min(normalized_price(offer))              # same product => same dimension
basis  = comparison_unit(product.dimension)        # piece | kilogram | liter
dealer_count = count(distinct offer.company_id)     # company-wide vs branch offers collapse
last_updated = max(offer.last_confirmed_at)
```

- A dealer counts once even if it publishes a company-wide offer and branch offers for the same product. Only the
  **resolved** offer enters the result (D-11):

```text
candidates = eligible offers of the company for this product covering the store region
branch     = branch-scoped candidates
resolved   = lowest normalized branch candidate            if branch is not empty
           = the company-wide candidate                    otherwise, if eligible
           = none                                          otherwise
```

- **Eligible** means `status='active'`, `freshness<>'excluded'`, not past `price_valid_until`, region covered by
  `offer_regions`, and the company `verified` and of type dealer/distributor. A `stale` offer is eligible but shown
  with a warning (or hidden when `freshness.hide_stale` is on). `availability_status` is **not** an eligibility
  gate — an out-of-stock branch offer keeps its scope and is labelled instead of falling back.
- Fallback is **scope-limited**: when a branch offer is ineligible, the company-wide offer is shown only if it is
  itself eligible, and it is attributed to the company, never to the branch the store filtered by.
- Two branches covering one region: lowest normalized price wins, then latest `last_price_updated_at`, then offer
  `id` — Q-15 `[PROPOSED]`.
- The API returns `lowestNormalizedPrice` together with `basis`; a price without a basis is meaningless.

## 4. Freshness computation

```text
age_days = floor((now() - last_confirmed_at) / 1 day)
state = fresh            if age_days <= fresh_days(3)
        update_recommended if age_days <= update_days(7)
        stale            if age_days <= stale_days(14)
        excluded         otherwise
```

- Recompute on write (price update) and hourly via cron.
- `stale` display behavior is a `system_settings` decision (`freshness.hide_stale`).
- Never show `excluded` in public search.
- `freshness` is derived; it is **not** the offer lifecycle. `status` is only `active` or `archived`.
- Public visibility is the single predicate in [DATABASE_RULES §3.1](../database/DATABASE_RULES.md); do not
  re-implement it per module.

## 5. Recommendation ranking

Rule `[FROM_TZ §4.6]`: advertising must not be the only factor.

```text
score = w1 * freshness_score
      + w2 * verification_score
      + w3 * region_fit
      + w4 * engagement_score
      + w5 * sponsored_boost   // bounded, labeled
```

- `sponsored_boost` is capped and any sponsored item is labeled.
- `freshness_score` ≥ for fresh offers; stale offers penalized.
- Ranking is deterministic and testable for a fixed input.

## 6. Search recording

- Insert a `searches` row for every query (auth user or guest hash), including normalized query,
  filters, result count, timestamp.
- No raw PII in `query`.

## 7. Contact event logic

- Record every press (call/Telegram) with authenticated store user, store company, offer, channel, timestamp.
- Every contact event refers to a real offer.
- No guest hash, IP hash, raw IP, User-Agent, dealer_id, dealer_company_id, product_id or is_repeat is stored.
- Do not record a contact event when the chosen channel is unavailable.
- Press ≠ sale: analytics must not report a contact as a completed sale.
- Retention policy for ContactEvent is an unresolved dependency, separate from audit-log retention.

## 8. Excel import pipeline

```text
1. Dealer uploads file → storage → import_jobs(status=queued)
2. Worker: read rows (stream)
3. For each row:
   a. validate required columns/types
   b. normalize product identity
   c. match canonical product (barcode / brand+size+name)
   d. match rules → product id | match request | error
   e. validate price/units/min order
   f. build offer candidate (never create product)
4. Set job status=needs_confirmation with summary
5. Dealer confirms → transaction creates offers + price history
6. job status=completed
```

Rules: no duplicate products; errors listed with row/column; large files async; only confirmed data is saved.

## 9. Plan limits

```text
canPublishOffer(company):
  activeOffers(company) < plan.limits.products        # counts status='active' only
canInviteStaff(company):
  activeMembers(company) < plan.limits.staff          # owner excluded
canUseImport(company):
  plan.limits.excel_import == true
canAccessAnalytics(company, level):
  plan.limits.analytics >= level                      # none < basic < full
```

- `plans.limits` has a fixed validated shape ([DATABASE_RULES §12](../database/DATABASE_RULES.md)); unknown keys are
  rejected.
- Limits are enforced inside the write transaction by locking company `FOR UPDATE` and then the applicable
  subscription row `FOR UPDATE`, following the company → subscription order in [DATABASE_RULES §13](../database/DATABASE_RULES.md).
- On expiry, restrictions apply but data is retained `[FROM_TZ §11.2]`.

## 10. Subscription lifecycle

Two state machines; transition table in
[ARCHITECTURE_DECISIONS D-02](../architecture-review/ARCHITECTURE_DECISIONS.md).

```text
request    → subscription.status=pending_activation + payment.status=pending   (one transaction)
manual/webhook confirm → payment.status=paid → subscription.status=active, period set
renewal fails          → subscription.status=past_due (grace period, entitlements kept)
grace ends             → subscription.status=expired → apply plan limits, notify
no renewal wanted      → auto_renew=false, cancel_at_period_end=true (status stays active)
terminate now          → subscription.status=cancelled
```

- `pending_payment` is **not** a subscription status. It was a documentation error (AR-03).
- Only a verified payment (manual confirmation or signature-checked webhook) may activate.
- One live subscription per company (partial unique index).

## 11. Promotion lifecycle

- Preserve the documented date invariant `ends_at > starts_at` and automatic end-of-period deactivation.
- FR-069 requires a promotion price lower than an offer price where applicable. Promotion target, type applicability,
  region cardinality, and offer-price-change behavior remain unresolved; do not implement a blanket price check,
  revalidation, or invalidation until those decisions are made.
- A cron marks `active` when `starts_at` passes and `expired` when `ends_at` passes.
- Expired promotions are no longer returned as active. Whether a promotion changes `dealer_offers.price` is unresolved;
  no price-mutation behavior is specified here.

## 12. Verification logic

- Dealer `pending` → admin `approved` sets `companies.status='verified'`, records `verified_by/at`, audits, notifies.
- Rejection records reason, audits, notifies.
- Suspension sets `suspended_at/suspended_reason`, hides offers from public search but retains data.
- Public visibility requires `companies.status='verified'` only; `dealers` has no status column (AR-02).
- Shrinking `dealer_service_regions` flags affected offers `update_recommended` with reason
  `region_outside_service_area`; it never hides them silently ([DATABASE_RULES §10](../database/DATABASE_RULES.md)).

## 13. Analytics aggregation

Daily:
- `active_stores`, `active_dealers` (activity in last 30 days).
- `fresh_offers` share = fresh/total active offers.
- `contact_conversion` = users contacting / users viewing.
- `repeat_stores`, `paid_dealer_conversion`, `dealer_retention`.
- Aggregations are per company for dealer analytics and global for admin.

## 14. What the business logic must never do

- Never merge products automatically on uncertainty.
- Never treat a stale price as current.
- Never compare prices without normalizing to base units; never compare across dimensions.
- Never compare a raw `price` when a filter or sort is meant to be unit-based.
- Never let a store modify dealer data.
- Never let a dealer modify another dealer's offer or another company's branch.
- Never compare across currencies (no FX exists).
- Never create orders, payments for goods, or delivery flows in the MVP.
