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

Approved Admin Panel decisions are recorded in `OWNER_DECISION_REGISTER.md` (`ODR-ADMIN-01`…`ODR-ADMIN-12`)
and `ADMIN_PANEL_ARCHITECTURE_V1.md` (PR #9).

### Implemented moderation actions — `/api/v1/admin/companies`

All five routes require platform `dealer:moderate` and operate only on `type = dealer` companies. `dealer:read` is not
required for mutations and `dealer:moderate` does not grant read access.

| Method and path | Transition | Reason |
|---|---|---|
| `POST /admin/companies/:companyId/approve` | `pending → verified` | Optional |
| `POST /admin/companies/:companyId/reject` | `pending → rejected` | Required |
| `POST /admin/companies/:companyId/suspend` | `verified → suspended` | Required |
| `POST /admin/companies/:companyId/restore` | `suspended → verified` | Optional |
| `POST /admin/companies/:companyId/reconsider` | `rejected → pending` | Optional |

- Success (201) returns the minimal allowlisted DTO `{ "data": { "id": "<uuid>", "status": "<resulting status>" } }`.
  No other company fields are returned (`ODR-ADMIN-04`, `ODR-ADMIN-11`).
- Authorized requests for a non-dealer, missing or soft-deleted company return generic 404 `RESOURCE_NOT_FOUND` with no
  mutation and no audit row (`ODR-ADMIN-06`).
- Self-moderation by the primary user or an active member returns 403. An invalid source status returns 409
  `CONFLICT`. Invalid UUID or missing mandatory reason returns 400.
- Each success writes an audit row in the same transaction with actor, company id, action, before/after status and the
  reason where applicable.

### Approved target — not implemented

- `GET /admin/companies` — platform `dealer:read`, dealer type only; planned `AdminCompaniesReadController`.
- `GET /admin/companies/:companyId` — platform `dealer:read`, dealer type only; generic 404 for non-dealer, missing or
  soft-deleted companies.

The earlier planned `GET /admin/dealers`, `GET /admin/dealers/:id`, `PATCH /admin/dealers/:id/status` and
`PATCH /admin/dealers/:id/plan` routes are not implemented; `ODR-ADMIN-03` supersedes `/admin/dealers` and `PATCH status`
for the Admin Panel MVP. Plan changes remain a deferred capability.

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
| dealers | `dealer:moderate` |
| dealer plan | `plan:manage` |
| catalog | `product:moderate` |
| plans | `plan:manage` |
| ads | `advertisement:manage` |
| complaints | `complaint:moderate` |
| settings | `settings:manage` |
| audit | `audit:read` |
| users | `user:manage` |

Moderator cannot change plans or payment settings unless explicitly granted `[FROM_TZ §3.1]`.
