# Test Cases

Test cases `TC-xx` map to the 15 TZ acceptance scenarios `[FROM_TZ §18]` and to
[ACCEPTANCE_CRITERIA](../requirements/ACCEPTANCE_CRITERIA.md).

## 1. Acceptance test cases

### TC-01 — Store registration
- Given: an unregistered phone.
- When: the user registers as a store and fills the profile.
- Then: a store profile exists; the user is authenticated.
- Level: integration + E2E.

### TC-02 — Dealer registration
- Given: an unregistered dealer company.
- When: the dealer registers with company data.
- Then: the company is `pending`; it appears in the admin queue; it is not publicly visible.
- Level: integration.

### TC-03 — Admin approves dealer
- Given: a pending dealer.
- When: an admin approves it.
- Then: status `verified`; offers appear in public search; an audit row exists; the dealer is notified.
- Level: integration.

### TC-04 — Dealer adds a product
- Given: a verified dealer and a canonical product.
- When: the dealer creates an offer.
- Then: an offer exists; price history has an initial entry; freshness is `fresh`.
- Level: integration.

### TC-05 — Second dealer adds the same product
- Given: an existing canonical product.
- When: a second dealer creates an offer.
- Then: **no** new product is created; a second offer exists; both offers reference one product ID.
- Level: integration (critical).

### TC-06 — Store searches a product
- Given: a product with verified offers.
- When: a store searches by name with a typo.
- Then: relevant results appear within the latency target; a `searches` row is recorded.
- Level: integration + E2E.

### TC-07 — Store compares prices
- Given: offers in piece and box units.
- When: a store opens the product detail.
- Then: prices are shown in compatible units; normalization is correct; incompatible units are not ranked
  against each other.
- Level: unit + integration.

### TC-08 — Store calls a dealer
- Given: a verified offer.
- When: a store presses Call.
- Then: a contact event is recorded with store, dealer, offer, product, channel, timestamp; no sale is claimed.
- Level: integration.

### TC-09 — Dealer updates a price
- Given: an existing offer with a history row.
- When: the dealer changes the price.
- Then: new price is stored; history has a new row; `last_price_updated_at` updates; freshness is `fresh`.
- Level: integration.

### TC-10 — Price expires
- Given: an offer last updated 8 days ago (clock frozen).
- When: the freshness job runs.
- Then: the offer is `stale`; it is warned or hidden per settings; offers 15+ days are `excluded`.
- Level: unit + integration.

### TC-11 — Dealer uploads Excel
- Given: a template with 3 valid rows and 1 invalid row.
- When: the dealer uploads and confirms.
- Then: valid rows create offers; no duplicate products; the error row is listed with row/column; data is
  saved only after confirmation.
- Level: integration (background job).

### TC-12 — Dealer creates a promotion
- Given: a verified dealer and an offer.
- When: the dealer creates a promotion within a valid period.
- Then: the promotion is active during the period; it is auto-expired after the end date; invalid price/date
  is rejected.
- Level: integration.

### TC-13 — Plan expires
- Given: an active subscription that reaches its period end.
- When: the expiry job runs without payment.
- Then: the subscription is `expired`; plan restrictions apply; data is retained.
- Level: integration.

### TC-14 — Foreign dealer data access
- Given: Dealer A and Dealer B.
- When: Dealer A requests Dealer B's offer by ID.
- Then: `404`; no data leaks; an authorization failure is logged.
- Level: integration (security).

### TC-15 — Admin archives a product
- Given: a product with offers and price history.
- When: an admin archives it.
- Then: the product is not publicly searchable; offers and history are preserved; an audit row exists.
- Level: integration.

## 2. Security test cases

| ID | Test | Expected |
|---|---|---|
| TC-S1 | Dealer A updates Dealer B offer | 404 |
| TC-S2 | Store calls dealer offer update | 403 |
| TC-S3 | Moderator changes plan without grant | 403 |
| TC-S4 | Forged JWT | 401 |
| TC-S5 | Refresh token reuse | 401 + family revoked |
| TC-S6 | Invalid Telegram initData | 401 |
| TC-S7 | Replayed initData (old auth_date) | 401 |
| TC-S8 | Cross-company search filter leak | no foreign offers |
| TC-S9 | Rate limit on OTP | 429 |
| TC-S10 | Unverified dealer data in public search | absent |

## 3. Business logic test cases

| ID | Test | Expected |
|---|---|---|
| TC-B1 | box offer `pack_quantity` 12,000 g containing 20 pieces | 600 g per piece |
| TC-B2 | box offer without `pack_quantity` | rejected at write time (`OFFER_PACK_QUANTITY_REQUIRED`) |
| TC-B3 | mass vs volume offers | not mixed in one lowest price |
| TC-B4 | freshness at day 3/4 | fresh → update_recommended |
| TC-B5 | freshness at day 14/15 | stale → excluded |
| TC-B6 | duplicate barcode insert | 409 `PRODUCT_BARCODE_EXISTS` |
| TC-B7 | import row matching an existing product | offer, not new product |
| TC-B8 | plan limit reached | 422 `PLAN_LIMIT_REACHED` |
| TC-B9 | promotion price equal to offer price | 422 |
| TC-B10 | promotion end before start | 422 |

## 4. Non-functional test cases

| ID | Test | Expected |
|---|---|---|
| TC-N1 | Search load test | p95 ≤ 500 ms |
| TC-N2 | List endpoints pagination | meta present; max limit 100 |
| TC-N3 | Import 5,000 rows | 202 + background completion |
| TC-N4 | Home page load | LCP target met in staging |
| TC-N5 | Images responsive | `srcset` + WebP |
| TC-N6 | DB restore drill | data and app verified |
| TC-N7 | Error envelope | every error has `code` and `requestId` |

## 5. Traceability

Every acceptance scenario `AC-01…AC-15` has a matching `TC-01…TC-15`. Every MVP capability in
[MVP_SCOPE](../requirements/MVP_SCOPE.md) has at least one test case.
