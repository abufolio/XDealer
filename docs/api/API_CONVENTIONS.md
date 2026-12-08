# API Conventions

## 1. Versioning

- Base path `/api/v1` `[FROM_TZ §8.2]`.
- Breaking changes → `/api/v2`; additive changes stay in v1.
- Deprecations are announced in Swagger with a sunset date `[PROPOSED]`.

## 2. Methods and status codes

| Method | Use | Success |
|---|---|---|
| GET | Read | 200 |
| POST | Create/action | 201 (created) or 200 (action) |
| PATCH | Partial update | 200 |
| PUT | Full replace (e.g. service regions) | 200 |
| DELETE | Soft delete/archive | 200/204 |

Statuses: `202` for background jobs, `400/422` validation, `401` auth, `403` permission, `404` not found,
`409` conflict, `429` rate limit, `500`, `503`.

## 3. Authentication

- `Authorization: Bearer <access_token>` for mobile/API clients; httpOnly cookies for web `[PROPOSED]`.
- Refresh via `POST /auth/refresh`; the access token carries `sid`, and a revoked/expired session is rejected even
  if the token has not expired.
- Company context via `X-Company-Id`. It is a **membership selector**, validated on every request against
  `company_members`; it is never an authorization source. Absent header + one membership → that membership;
  absent header + several memberships → `400 COMPANY_CONTEXT_REQUIRED`. The normative rule lives in
  [AUTHORIZATION §3](../backend/AUTHORIZATION.md) and is not restated here.

## 4. Pagination

```
GET /products?page=2&limit=20
```

- Default `limit=20`, max `100`.
- Response `meta` includes `page`, `limit`, `total`, `totalPages`.
- Invalid `page/limit` → `400 VALIDATION_FAILED`.

## 5. Filtering and sorting

- Filters as query params: `regionId`, `districtId`, `brandId`, `categoryId`, `minPrice`, `maxPrice`,
  `minOrder`, `hasDelivery`, `verifiedOnly`, `hasPromotion`, `updatedWithin`.
- Sort: `sort=price_asc|price_desc|newest|most_contacted|recommended`.
- Unknown params are ignored or rejected per endpoint `[PROPOSED]`; be consistent.

## 6. Request/response naming

- JSON `camelCase` on the wire; `snake_case` in the DB `[PROPOSED]`.
- Money: `{ "amount": "240000.00", "currency": "UZS" }` — always a string, never a JSON number.
- Unit prices: `{ "amount": "13333.333333", "currency": "UZS", "basis": "per_liter" }`; `basis` is always present
  and is one of `per_piece`, `per_kilogram`, `per_liter`.
- Quantities: decimal strings (`"18000.000"`), 3 decimals for stored quantities, 6 for derived unit prices.
- Dates: ISO-8601 UTC (`2026-12-03T10:15:30Z`); date-only fields are `YYYY-MM-DD`.
- IDs: UUID strings.
- Enums: serialized exactly as documented in [DATABASE_RULES §9](../database/DATABASE_RULES.md); no aliases.

## 7. Validation

- `class-validator` DTOs; reject unknown fields.
- Length, range and enum checks.
- Barcode: digits only, allowed lengths 8/12/13/14, spaces and dashes stripped.
- `packQuantity` is required when `sellingUnit='box'` and forbidden otherwise.
- `companyId`, `status`, `freshness`, `normalizedPrice` are never accepted from the client.

## 8. Idempotency

- An application `Idempotency-Key` header is a proposal for retried commands whose effects are not naturally idempotent,
  including offer price-update PATCH commands; an offer id alone cannot distinguish a replay from a new price update.
  Endpoint coverage, header name, actor scope and retention require API/owner closure. A proposed key scope is
  tenant/company + command type + caller key, with a payload fingerprint and committed response stored atomically
  under a unique constraint. Same scope/key and same payload replays the original response; a different payload
  conflicts without a write. This contract is specified, not implemented.
- Resource identity is separate: manual payment confirmation is keyed by `paymentId`, and import confirmation by
  immutable `importJobId` plus locked job state. Provider webhook deduplication uses provider event identity, not an
  application key or payment `external_id`; event-id availability and receipt storage remain unresolved.

## 9. Rate limits

| Group | Limit `[PROPOSED]` |
|---|---|
| `/auth/*` | 5/min per phone + 20/min per IP |
| `/search` | 60/min per IP |
| `/contact-events` | 30/min per user/IP |
| `/dealer/import/excel` | 5/hour per dealer |
| `/telegram/session` | 20/min per IP |

Responses include `Retry-After` on `429`.

## 10. Caching headers

- Public catalog: `Cache-Control: public, max-age=60, stale-while-revalidate=300` for immutable-ish data.
- Offers/prices: `Cache-Control: no-store` (freshness matters).
- Private (dealer/admin): `no-store`.

## 11. Localization

- `Accept-Language: uz-Latn|ru` selects error/UI messages.
- Product/category/brand names returned per requested locale with fallback `[PROPOSED]`.

## 12. OpenAPI

- Every endpoint documented with request/response schemas, permissions and errors.
- Generated from decorators; CI fails on drift.
- Examples included for critical endpoints.

## 13. Backward compatibility

- Additive fields are non-breaking.
- Removing/renaming fields is breaking.
- Enum additions are reviewed for client compatibility.

## 14. Security

- No secrets in URLs.
- No PII in logs.
- Authorization is always checked server-side (see [AUTHORIZATION](../backend/AUTHORIZATION.md)).
