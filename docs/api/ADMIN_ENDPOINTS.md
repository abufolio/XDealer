# Admin and Moderation Endpoints

Base: `/api/v1/admin`. All require an admin/moderator role with the listed permission. Every significant
mutation writes an `audit_logs` row.

## 1. Dashboard and analytics

### `GET /admin/dashboard`
- Permission: `analytics:platform`.
- Response: total users, stores, dealers, verified dealers, active products, active offers, stale offers,
  total contacts, daily/weekly/monthly activity, revenue by plan.

### `GET /admin/analytics`
- Permission: `analytics:platform`.
- Query: `from`, `to`, `granularity`.
- Response: DAU/WAU/MAU, new stores/dealers, users by region, searches by category, contacts, paid plans,
  revenue, retention, the seven KPIs.

## 2. Dealers

### `GET /admin/dealers`
- Permission: `dealer:moderate`.
- Query: `status`, `regionId`, `q`, `page`, `limit`.
### `GET /admin/dealers/:id`
- Full dealer data, documents, offers, statistics.
### `PATCH /admin/dealers/:id/status`
- Permission: `dealer:moderate`.
- Request: `{ "status": "verified" | "rejected" | "suspended" | "inactive", "reason": "..." }`.
- Rules: valid transitions only; writes audit; notifies dealer; updates public visibility.
- Errors: `VALIDATION_FAILED`, `RESOURCE_NOT_FOUND`.
### `PATCH /admin/dealers/:id/plan`
- Permission: `plan:manage`.
- Request: `{ "planId" }`.
- Writes audit; applies limits.

## 3. Catalog

### `GET /admin/products` — `product:moderate`.
### `POST /admin/products`
- Permission: `product:moderate`.
- Request: `{ "canonicalName", "categoryId", "brandId", "dimension", "baseUnit", "baseQuantity", "packagingType", "barcode", "description" }`.
- `baseUnit` is `piece`, `gram`, or `milliliter`; `baseQuantity` is a decimal string in that base unit.
  `packagingType` is descriptive. Box content belongs to an offer's `packQuantity`, not the product DTO.
- Errors: `PRODUCT_BARCODE_EXISTS`.
### `PATCH /admin/products/:id` — update canonical fields.
### `POST /admin/products/:id/merge`
- Permission: `product:moderate`.
- Request: `{ "sourceProductId": "uuid" }` (target = `:id`).
- Effect: re-point offers, history, barcodes, images, translations; archive source (transaction).
- Errors: `PRODUCT_MERGE_CONFLICT`.
### `POST /admin/products/:id/archive`
- Archive; preserve offers/history `[FROM_TZ §6.3]`.
### `POST /admin/products/:id/hide`
- Hide incorrect product.
### `GET /admin/products/match-requests`
- Query: `status`.
### `PATCH /admin/products/match-requests/:id`
- Request: `{ "decision": "approve" | "merge" | "reject", "targetProductId": "uuid", "note": "..." }`.
- Writes audit; notifies dealer.

## 4. Categories and brands

| Method | Path | Permission |
|---|---|---|
| GET/POST/PATCH | `/admin/categories` | `product:moderate` |
| POST | `/admin/categories/:id/archive` | `product:moderate` |
| GET/POST/PATCH | `/admin/brands` | `product:moderate` |
| POST | `/admin/brands/:id/merge` | `product:moderate` |

Rules: cannot archive a category with active products without reassignment; brand merge re-points products.

## 5. Plans

| Method | Path | Permission |
|---|---|---|
| GET | `/admin/plans` | `plan:manage` |
| POST | `/admin/plans` | `plan:manage` |
| PATCH | `/admin/plans/:id` | `plan:manage` |

Request fields: `code`, `name`, `priceMonthly`, `currency`, `features`, `limits` (products, staff, import,
analytics, promotions, ads, priority, durationDays), `isActive`.

## 6. Advertisements

| Method | Path | Permission |
|---|---|---|
| GET | `/admin/ads` | `advertisement:manage` |
| POST | `/admin/ads` | `advertisement:manage` |
| PATCH | `/admin/ads/:id` | `advertisement:manage` |
| POST | `/admin/ads/:id/end` | `advertisement:manage` |

Request: `{ placement, companyId, imageUrl, targetUrl, startsAt, endsAt, isPaid }`.
Rule: every ad is labeled "Advertisement"/"Sponsored" on display.

## 7. Complaints

### `GET /admin/complaints`
- Permission: `complaint:moderate`.
- Query: `status`, `reason`, `page`.
### `PATCH /admin/complaints/:id`
- Request: `{ "status": "in_review"|"resolved"|"rejected", "resolutionNote": "..." }`.
- Notifies the reporter; writes audit.

## 8. Subscriptions and payments

### `GET /admin/subscriptions` — `plan:manage`.
### `POST /admin/payments/:id/confirm`
- Permission: `plan:manage`.
- No request body in the current contract. Confirms a manual payment; activates the subscription; writes audit.
- Proposed retry behavior: if the payment is already paid, return the existing outcome without a second transition or
  audit append; incompatible terminal state returns a conflict. This uses `paymentId` as resource identity and is
  distinct from provider webhook event deduplication. No runtime behavior is implemented or verified.

## 9. Settings

### `GET /admin/settings` — `settings:manage` / `audit:read`.
### `PATCH /admin/settings`
- Request: `{ "key": "freshness.stale_days", "value": 14 }`.
- Validated; cached; audited.

## 10. Audit

### `GET /admin/audit-logs`
- Permission: `audit:read`.
- Query: `actorId`, `entityType`, `entityId`, `from`, `to`, `page`.
- Read-only; append-only store.

## 11. Users

| Method | Path | Permission |
|---|---|---|
| GET | `/admin/users` | `user:manage` |
| PATCH | `/admin/users/:id/status` | `user:manage` |

Rules: do not expose passwords or tokens; sensitive actions audited.

## 12. Permission map

| Group | Permission |
|---|---|
| dashboard/analytics | `analytics:platform` |
| dealers | `dealer:moderate` (moderation catalog implemented); `dealer:read` (catalog implemented, read endpoints not implemented) |
| dealer plan | `plan:manage` |
| catalog | `product:moderate` |
| plans | `plan:manage` |
| ads | `advertisement:manage` |
| complaints | `complaint:moderate` |
| settings | `settings:manage` |
| audit | `audit:read` |
| users | `user:manage` |

Moderator cannot change plans or payment settings unless explicitly granted `[FROM_TZ §3.1]`.
