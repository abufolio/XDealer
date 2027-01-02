# Admin and Moderation Endpoints

Base: `/api/v1`. Admin routes require a valid authenticated session and the listed **platform** permission. They never
resolve permission from a company membership. The canonical approved admin design is
[`ADMIN_PANEL_ARCHITECTURE_V1.md`](../architecture-review/ADMIN_PANEL_ARCHITECTURE_V1.md); approval records are in
[`OWNER_DECISION_REGISTER.md`](../architecture-review/OWNER_DECISION_REGISTER.md) (`ODR-ADMIN-01`…`ODR-ADMIN-13`).

**Status labels in this document:**

- **Implemented in code** — present in code (ADMIN-03A integrated baseline plus ADMIN-04 read API) and covered by
  repository tests.
- **Tested in disposable hosted CI** — unit/HTTP/PostgreSQL tests run only in the hosted GitHub Actions workflow; no
  local database.
- **Approved target** — decided by the Project Owner; runtime implementation is not done yet.
- **Not yet provisioned / not activated in production** — catalog code exists, but no database role or grant was
  changed and production activation is not authorized.
- **Planned / deferred** — not implemented and outside the Admin Panel MVP; do not treat as available.

All private admin responses use `Cache-Control: no-store`. Failures use the global error envelope with codes from
`ODR-E01`…`ODR-E08`; server exception text and raw Prisma entities are never returned.

## 1. Implemented and approved dealer endpoints

### `GET /admin/companies` — Implemented (ADMIN-04)

- Permission: `dealer:read`, scope `platform`.
- Controller: separate `AdminCompaniesReadController` (does not inherit the mutation controller's class-level
  `dealer:moderate`).
- Type: dealer only. Soft-deleted companies are excluded. Non-dealer companies never appear. Eligibility is part of the
  database query and the matching count query; rows are never fetched and filtered in memory.
- Query DTO: `page` (integer, min 1, default 1), `limit` (integer, min 1, max 100, default 20), `q`
  (optional trimmed and whitespace-normalized company name search, 1..100 characters), `status` (any canonical
  `CompanyStatus`: `pending|verified|rejected|suspended|inactive`), `regionId` (optional UUID, compared to the existing
  `companies.region_id` scalar), `sortBy` (`createdAt|updatedAt|name`, default `createdAt`), `sortOrder` (`asc|desc`,
  default `desc`). Unknown query parameters return 400 `VALIDATION_FAILED`. Pagination depth follows the existing project
  convention `page * limit <= 10,000`; deeper pages return 400 `PAGINATION_TOO_DEEP` (maximum offset 9,900 for limit 100).
- Sort tie-break: `id ASC` after the chosen sort key.
- Response: `{ data: DealerSummaryDto[], meta: { page, limit, total, totalPages } }`. Empty result is 200 with
  `data: []` and `totalPages: 0`.
- List allowlist: `id`, `name`, `type` (always `dealer`), `status`, `regionId`, `logoUrl` (valid approved logo URL or
  `null`; no HTML is generated), `createdAt`, `updatedAt`. Raw phone, full STIR, Telegram identifiers,
  moderation details, internal fields and audit metadata are not returned. `logoUrl` follows `ODR-ADMIN-13`: a
  missing, invalid or unapproved stored value is returned as `null`; a valid value must use an exact host from
  `COMPANY_LOGO_ALLOWED_HOSTS` and `https` in production. See
  [`COMPANY_LOGO_URL_POLICY.md`](../architecture/COMPANY_LOGO_URL_POLICY.md).
- Cache headers: `Cache-Control: no-store` and `Pragma: no-cache`.
- Example:

```json
{
  "data": [
    {
      "id": "44444444-4444-4444-8444-444444444444",
      "name": "Example Dealer",
      "type": "dealer",
      "status": "pending",
      "regionId": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      "logoUrl": null,
      "createdAt": "2026-12-31T12:00:00.000Z",
      "updatedAt": "2026-12-31T12:00:00.000Z"
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

### `GET /admin/companies/:companyId` — Implemented (ADMIN-04)

- Permission: `dealer:read`, scope `platform`.
- Returns `{ data: DealerDetailDto }` for an active non-deleted company with `type = dealer`; otherwise generic 404
  `RESOURCE_NOT_FOUND`. Missing, soft-deleted and non-dealer companies return the same response; the reason is not
  disclosed.
- Detail allowlist: the list fields plus `maskedPhone` and `maskedStir`. `logoUrl` uses the same safe value as the
  list response. Conditional fields (responsible person, legal
  address) remain excluded until exact disclosure rules are approved. Sensitive rejection/suspension details, internal
  moderation notes, `primaryUserId`, `verifiedBy`, auth/session data and audit metadata stay excluded.
- Masking implementation detail (`apps/api/src/common/data-masking.ts`): a valid phone is normalized by trimming and
  removing common separators, then only the last two digits are kept and all earlier digits are replaced with `*`
  (a leading `+` is kept); valid phones have 8..15 digits. A valid STIR is exactly 9 digits, with only the last two
  digits kept (`*******01`). Null, empty, short or malformed values return `null`; original values are never echoed and
  stored data is not changed.
- Cache headers: `Cache-Control: no-store` and `Pragma: no-cache`.

### Moderation actions — Implemented

All five routes are implemented in `AdminController` under `/admin/companies` with class-level platform
`dealer:moderate`. `dealer:read` is not required for mutations; `dealer:moderate` does not grant read access.

| Method and path | Approved transition | Authorization |
|---|---|---|
| `POST /admin/companies/:companyId/approve` | `pending → verified` | platform `dealer:moderate` |
| `POST /admin/companies/:companyId/reject` | `pending → rejected`; reason required | platform `dealer:moderate` |
| `POST /admin/companies/:companyId/suspend` | `verified → suspended`; reason required | platform `dealer:moderate` |
| `POST /admin/companies/:companyId/restore` | `suspended → verified` | platform `dealer:moderate` |
| `POST /admin/companies/:companyId/reconsider` | `rejected → pending` | platform `dealer:moderate` |

Current verified behavior: self-moderation (primary user or active member) returns 403; invalid source status returns
409; soft-deleted/missing company returns 404; each success writes an audit row in the same transaction.

Implemented moderation corrections (ADMIN-02A, `ODR-ADMIN-04`, `ODR-ADMIN-06`, `ODR-ADMIN-11`; covered by unit, HTTP
and disposable PostgreSQL tests):

- Non-dealer companies, missing companies and soft-deleted companies return generic 404 `RESOURCE_NOT_FOUND` for
  authorized callers on all five actions. `AdminRepository.lockCompanyById` locks the row `FOR UPDATE` and includes
  `company.type`; no mutation or audit row is written for rejected targets.
- All five mutation endpoints return the minimal allowlisted DTO `{ "data": { "id": "<uuid>", "status": "<resulting status>" } }`.
  No raw `Company` fields leave HTTP. The read list/detail DTOs are implemented above (ADMIN-04).

**Outdated planned routes.** Earlier versions of this document listed `GET /admin/dealers`, `GET /admin/dealers/:id`,
`PATCH /admin/dealers/:id/status`, `PATCH /admin/dealers/:id/plan`. Those routes are **not implemented** and are
superseded for the MVP by the dealer routes above. `PATCH status` is not part of the approved moderation contract.
`PATCH /admin/dealers/:id/plan` remains a deferred future capability, not an MVP route.

## 2. Dashboard and analytics — Planned / deferred

### `GET /admin/dashboard`
- Planned, not implemented, outside Admin Panel MVP.
- Permission: `analytics:platform`.
- Response: total users, stores, dealers, verified dealers, active products, active offers, stale offers, total contacts,
  daily/weekly/monthly activity, revenue by plan.

### `GET /admin/analytics`
- Planned, not implemented, outside Admin Panel MVP.
- Permission: `analytics:platform`.
- Query: `from`, `to`, `granularity`.
- Response: DAU/WAU/MAU, new stores/dealers, users by region, searches by category, contacts, paid plans, revenue,
  retention, the seven KPIs.

## 3. Catalog — Planned / deferred

- `GET /admin/products` — `product:moderate`.
- `POST /admin/products` — `product:moderate`; request `{ canonicalName, categoryId, brandId, dimension, baseUnit,
  baseQuantity, packagingType, barcode, description }`. `baseUnit` is `piece`, `gram`, or `milliliter`; `baseQuantity`
  is a decimal string in that base unit. Box content belongs to an offer's `packQuantity`.
- `PATCH /admin/products/:id` — update canonical fields.
- `POST /admin/products/:id/merge` — `product:moderate`; request `{ sourceProductId }`; re-points offers, history,
  barcodes, images and translations, archives source in a transaction; error `PRODUCT_MERGE_CONFLICT`.
- `POST /admin/products/:id/archive` — archive; preserve offers/history.
- `POST /admin/products/:id/hide` — hide an incorrect product.
- `GET /admin/products/match-requests` — query `status`.
- `PATCH /admin/products/match-requests/:id` — `{ decision: "approve" | "merge" | "reject", targetProductId?, note? }`;
  writes audit; notifies dealer.

None of the catalog endpoints in this section is implemented. Permission codes listed are conceptual and are not all
present in the current shared authorization catalog.

## 4. Categories and brands — Planned / deferred

| Method and path | Permission |
|---|---|
| `GET/POST/PATCH /admin/categories` | `product:moderate` |
| `POST /admin/categories/:id/archive` | `product:moderate` |
| `GET/POST/PATCH /admin/brands` | `product:moderate` |
| `POST /admin/brands/:id/merge` | `product:moderate` |

Rules: cannot archive a category with active products without reassignment; brand merge re-points products. Not
implemented.

## 5. Plans — Planned / deferred

| Method and path | Permission |
|---|---|
| `GET /admin/plans` | `plan:manage` |
| `POST /admin/plans` | `plan:manage` |
| `PATCH /admin/plans/:id` | `plan:manage` |

Fields: `code`, `name`, `priceMonthly`, `currency`, `features`, `limits`, `isActive`. Not implemented.

## 6. Advertisements — Planned / deferred

| Method and path | Permission |
|---|---|
| `GET /admin/ads` | `advertisement:manage` |
| `POST /admin/ads` | `advertisement:manage` |
| `PATCH /admin/ads/:id` | `advertisement:manage` |
| `POST /admin/ads/:id/end` | `advertisement:manage` |

Request: `{ placement, companyId, imageUrl, targetUrl, startsAt, endsAt, isPaid }`. Every ad is labeled
"Advertisement"/"Sponsored". Not implemented.

## 7. Complaints — Planned / deferred

- `GET /admin/complaints` — `complaint:moderate`; query `status`, `reason`, `page`.
- `PATCH /admin/complaints/:id` — `{ status: "in_review" | "resolved" | "rejected", resolutionNote }`; notifies reporter;
  writes audit. Not implemented.

## 8. Subscriptions and payments — Planned / deferred

- `GET /admin/subscriptions` — `plan:manage`.
- `POST /admin/payments/:id/confirm` — `plan:manage`; no request body. Confirms a manual payment, activates the
  subscription and writes audit. Proposed retry behavior returns the existing outcome for an already paid payment without
  a second transition or audit append; incompatible terminal state returns a conflict. This uses `paymentId` as resource
  identity; it is not provider webhook event deduplication. Not implemented.

## 9. Settings — Planned / deferred

- `GET /admin/settings` — `settings:manage` (earlier `audit:read` mention is not an approved combined permission).
- `PATCH /admin/settings` — `{ key, value }`; validated, cached, audited. Not implemented.

## 10. Audit — Deferred; separate future capability

`GET /admin/audit-logs` is **not implemented and not part of the Admin Panel MVP**. `dealer:read` and `dealer:moderate`
do not grant audit history. `audit:read` is not present in the shared catalog and is not created by the ADMIN-02
decisions; it requires a separate future catalog and implementation milestone. This endpoint remains only a planned
contract (`actorId`, `entityType`, `entityId`, `from`, `to`, `page`; read-only append-only store).

## 11. Users — Planned / deferred

| Method and path | Permission |
|---|---|
| `GET /admin/users` | `user:manage` |
| `PATCH /admin/users/:id/status` | `user:manage` |

Rules: do not expose passwords or tokens; sensitive actions audited. Not implemented.

## 12. Permission map (approved Admin Panel MVP)

| Group | Permission | Scope | Status |
|---|---|---|---|
| Dealer list/detail | `dealer:read` | platform | Implemented in code for `GET /admin/companies` and `GET /admin/companies/:companyId` with allowlisted read DTOs (ADMIN-04); catalog mappings not yet provisioned in existing databases |
| Dealer moderation actions | `dealer:moderate` | platform | Implemented in code for five POST actions; dealer-only 404 and minimal `{data:{id,status}}` DTO implemented (ADMIN-02A) |
| Audit history | `audit:read` (future, not created) | platform | Deferred and not in shared catalog |
| Other groups above | as listed per endpoint | platform | Planned/deferred; catalog coverage varies |

Shared catalog rules for the admin MVP (`ODR-ADMIN-01`, `ODR-ADMIN-02`): approved mapping is `dealer_moderator` with
`dealer:read` + `dealer:moderate`; `super_admin` with `role:manage`, `settings:manage`, `dealer:read`,
`dealer:moderate`; `catalog_moderator`, `dealer_owner` and `store` receive no additional dealer permissions. Both dealer
permissions are platform-only and must not be grantable through company-scoped grants. No wildcard exists. The shared
runtime catalog now implements these mappings and exports `PLATFORM_ONLY_PERMISSION_CODES`; company-scope resolution
filters platform-only codes. Existing database roles are **not yet provisioned** and production activation is **not
authorized**.
