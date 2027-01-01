# Dealer Cabinet Endpoints

Base: `/api/v1/dealer`. All require authentication and a dealer membership; data is always scoped to the
caller's company. Company context is resolved from membership, never from the body.

## 1. Company profile

### `GET /dealer/company`
- Permission: dealer membership.
- Response: company, dealer profile, status, service regions, plan.
### `PATCH /dealer/company`
- Permission: `dealer:update`.
- Request: `{ "name", "legalAddress", "telegramUsername", "description", "responsiblePerson" }`.
- NOTE: changing legal fields (name, STIR) may require re-verification `[OPEN_QUESTION]`.
### `POST /dealer/company/logo`
- Permission: `dealer:update`.
- Multipart; returns storage URL.
- Errors: `VALIDATION_FAILED` (size/type).

## 2. Dashboard

### `GET /dealer/dashboard`
- Permission: `analytics:dealer`.
- Response:
```json
{
  "data": {
    "totalProducts": 42,
    "activeOffers": 120,
    "staleOffers": 7,
    "views": 1800,
    "contactPresses": 63,
    "mostViewedProducts": [],
    "mostContactedProducts": [],
    "promotions": { "active": 2, "scheduled": 1 },
    "plan": { "code": "standard", "status": "active", "expiresAt": "2027-01-03T00:00:00Z" }
  }
}
```

## 3. Offers

### `GET /dealer/offers`
- Query: `page`, `limit`, `status`, `freshness`, `productId`.
### `POST /dealer/offers`

The delegated MVP baseline (MVP_DOMAIN_BASELINE.md) interprets `packQuantity` as the count of canonical retail
product packages inside one box. Total content = `product.base_quantity * packQuantity`. For `sellingUnit: "piece"`,
one item quantity comes from the canonical product's `baseQuantity`. The API rejects dimension/selling-unit
combinations that cannot be converted. `normalizedPrice` is a decimal string rounded to six places in the product
comparison unit. Minimum-order quantity is a positive integer in `sellingUnit` and is independent of normalized price.
- Permission: `offer:create`.
- Request:
```json
{
  "productId": "uuid",
  "price": "240000.00",
  "sellingUnit": "box",
  "packQuantity": "12",
  "minOrderQty": "3",
  "availabilityStatus": "in_stock",
  "priceValidUntil": "2026-12-31"
}
```
- Response 201: offer.
- Errors: `OFFER_DUPLICATE`, `OFFER_PRICE_INVALID`, `OFFER_PACK_QUANTITY_REQUIRED`, `VALIDATION_FAILED`.
- Rules:
  - Creates a company-wide offer; one active company-wide offer per company and product.
  - `packQuantity` is required exactly when `sellingUnit` is `box` (count of packages per box) and is rejected for
    any other unit.
  - Currency is assigned by the server as UZS; the client must not send currency.
  - No `branchId`, `deliveryTerms`, `regionIds`, or `minOrderUnit` in the MVP.
- The product must exist in the canonical catalog (otherwise use `productRequests`).
### `GET /dealer/offers/:id`
- Permission: `offer:read`; own dealer only.
### `PATCH /dealer/offers/:id`
- Permission: `offer:update`.
- Updates price/min/regions; appends history; recomputes freshness.
- For a retried price change, an application idempotency key with payload fingerprint is proposed because repeating
  the same price payload can otherwise append duplicate history. Header, scope, receipt schema and retention remain
  unresolved; no idempotency behavior is implemented or claimed.
- Errors: `RESOURCE_NOT_FOUND` (foreign offer), `OFFER_PRICE_INVALID`.
### `DELETE /dealer/offers/:id`
- Permission: `offer:archive`; archives (soft), keeps history.

## 4. Products (canonical selection)

### `GET /dealer/products`
- Own products with offers.
### `GET /products?q=` (public)
- Used to pick a canonical product before creating an offer.
### `POST /dealer/product-requests`
- Permission: `product:create`.
- Request: `{ "proposedName", "brandId", "barcode", "quantityValue", "quantityUnit", "packagingType" }`.
- This is a product-match request, not an offer. `quantityValue` maps to `product_match_requests.quantity_value`;
  `quantityUnit` is a base unit (`piece`, `gram`, `milliliter`) mapping to `quantity_unit`. Moderation uses that
  evidence to create canonical `dimension`, `base_unit`, and `base_quantity`. `packagingType` is descriptive.
  `unitsPerBox`/`packQuantity` belongs to an offer and is not accepted here.
- Response 202: request queued for moderator.
- Errors: `PRODUCT_BARCODE_EXISTS`, `VALIDATION_FAILED`.

## 5. Promotions

### `GET /dealer/promotions`
### `POST /dealer/promotions`
- Permission: `promotion:create`.
- Target (`offerId` versus `productId`), `minQuantity` basis/unit, region scope/cardinality, and behavior when the
  related offer price or state changes remain unresolved owner decisions. Do not treat this endpoint shape as a final
  schema/eligibility contract. `new_product` may not imply a discounted offer unless the owner confirms that meaning.
- The current illustrative body below contains `productId` and therefore resembles Model B only; Model A would require
  an offer target. The request schema must be finalized after the owner chooses the target model. `regionId` cardinality
  and `minQuantity` unit are also not settled.
- Request: `{ "type", "title", "productId", "oldPrice", "newPrice", "discountPercent", "minQuantity", "regionId", "startsAt", "endsAt" }`.
- Errors: `PROMOTION_PRICE_NOT_LOWER` where FR-069 applies to a promotion price, `PROMOTION_DATE_INVALID`, `VALIDATION_FAILED`.
### `PATCH /dealer/promotions/:id` — `promotion:update`.
### `DELETE /dealer/promotions/:id` — cancel.

## 6. Excel import

### `GET /dealer/import/template`
- Permission: `import:excel`.
- Response: xlsx file (or signed URL).
### `POST /dealer/import/excel`
- Permission: `import:excel`.
- Multipart upload → S3; creates `import_jobs` (queued).
- Response 202: `{ "data": { "jobId": "uuid" } }`.
### `GET /dealer/import/jobs/:id`
- Response: status, counts, summary, preview (first N rows), errors page.
### `POST /dealer/import/jobs/:id/confirm`
- Confirms and creates offers in a transaction.
- Errors: `IMPORT_ROW_INVALID`, `PLAN_LIMIT_REACHED`.
### `GET /dealer/import/jobs`
- Paginated job list.

## 7. Exports

### `POST /dealer/export`
- Permission: `export:data`.
- Request: `{ "type": "products" | "statistics" | "contacts", "format": "xlsx" | "csv" }`.
- Response 202: `{ jobId }`.
### `GET /dealer/export/:jobId`
- Status + signed download URL when ready.

## 8. Analytics

### `GET /dealer/analytics`
- Permission: `analytics:dealer`.
- Query: `from`, `to`, `granularity`.
- Response: views, contacts, conversion, top products, region interest.
### `GET /dealer/analytics/contacts`
- Not implemented. Planned: contact events (paged) with repeat flags.

## 9. Staff

### Company profile logo field

`POST /api/v1/companies` and `PATCH /api/v1/companies/:id` accept an optional `logoUrl` (`string | null`, max 2048
characters). `null` or an omitted field on create stores `null`; omitted field on update preserves the stored value;
explicit `null` clears it. A new value must pass the `ODR-ADMIN-13` logo URL policy: absolute `https` URL (plain
`http` only outside production) on an exact host from `COMPANY_LOGO_ALLOWED_HOSTS`, with no credentials, non-default
port or backslash. Invalid or unapproved new values return `400 VALIDATION_FAILED` before any write. Company read
responses return a valid approved URL normalized, and any missing, invalid or unapproved stored value as `null`. See
[`COMPANY_LOGO_URL_POLICY.md`](../architecture/COMPANY_LOGO_URL_POLICY.md).

### `GET /dealer/staff` — `dealer:staff_manage`.
### `POST /dealer/staff`
- Request: `{ "phone", "role": "dealer_manager" | "dealer_operator" }`.
- Errors: `PLAN_LIMIT_REACHED`, `VALIDATION_FAILED`.
### `PATCH /dealer/staff/:id` — change role.
### `DELETE /dealer/staff/:id` — remove; cannot remove the Owner.

## 10. Service regions

### `GET /dealer/regions`
### `PUT /dealer/regions`
- Request: `{ "regions": [{ "regionId", "districtIds": [] }] }`.
- Replaces the full set in a transaction.
- Rule: a dealer may serve several regions `[FROM_TZ §5.7]`.
- Shrinking the set does **not** delete offers: offers whose `offer_regions` fall outside the new envelope are
  flagged `update_recommended` with reason `region_outside_service_area` and the dealer is notified. Response
  includes `affectedOffers`.
- This table is the envelope; public filtering uses `offer_regions`
  ([DATABASE_RULES §10](../database/DATABASE_RULES.md)).

## 11. Plan and subscription

### `GET /dealer/plan`
- Current plan, limits, usage, expiry.
### `GET /plans` (public)
- Available plans and limits.
### `POST /dealer/subscription`
- Request: `{ "planId" }`.
- Effect: creates `subscription(status=pending_activation)` **and** `subscription_payment(status=pending)` in one
  transaction. This is a request for an entitlement, not an entitlement.
- Response 202: `{ "data": { "subscriptionId", "status": "pending_activation", "paymentId" } }`.
- Errors: `SUBSCRIPTION_ALREADY_ACTIVE` (a live subscription exists), `PLAN_NOT_AVAILABLE`, `VALIDATION_FAILED`.
- Activation happens only through admin confirmation or a verified provider webhook.
### `POST /dealer/subscription/cancel`
- Cancels auto-renew.
### `GET /dealer/subscription/payments`
- Payment history.

## 12. Contacts (received)

### `GET /dealer/contact-events`
- Not implemented.
- Planned permission: `analytics:dealer`; own only.
- Planned query: `from`, `to`, `channel`, `productId`.

## 13. Permission map

| Endpoint group | Permission |
|---|---|
| company profile | `dealer:update` (owner) |
| dashboard/analytics | `analytics:dealer` |
| offers read/create/update | `offer:read/create/update` |
| offers archive | `offer:archive` |
| product requests | `product:create` |
| promotions | `promotion:create/update` |
| import | `import:excel` |
| export | `export:data` |
| staff | `dealer:staff_manage` |
| regions | `dealer:update` |
| subscription | `subscription:manage` |
