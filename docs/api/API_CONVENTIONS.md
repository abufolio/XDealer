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

Statuses: `202` for background jobs, `400` for DTO validation and other bad requests, `401` auth, `403` permission,
`404` not found, `409` conflict, `422` business-rule failure, `429` rate limit, `500`, `503`.

### 2.1 Error code and message contract

Owner decisions `ODR-E01`…`ODR-E08`, approved 2026-12-13, fix these rules. The envelope is in
[ERROR_HANDLING](../backend/ERROR_HANDLING.md) §1; the code and message details are in its §2.1–§2.4.

| Status | Meaning | Default code |
|---|---|---|
| 400 | DTO validation failed | `VALIDATION_FAILED` |
| 400 | Another bad request (not DTO validation) | `BAD_REQUEST` |
| 409 | Conflict with the current state | `CONFLICT` |
| 422 | Business-rule failure | `UNPROCESSABLE_ENTITY` |

- **400** — a malformed, missing, unknown or ill-typed field is `400`. `VALIDATION_FAILED` is reserved for DTO
  validation. Every other plain 400 uses `BAD_REQUEST`.
- **422** — a request that is well formed but breaks a business rule. Price at or below zero, a promotion price that
  is not lower than the offer price, and a plan limit are 422 cases. DTO validation never becomes 422.
- **Feature-specific code precedence** — a feature-specific code replaces the default code for its status. One code
  per response; no second code in `details` and no `HTTP_<status>` value. The initial code set is in
  [ERROR_HANDLING](../backend/ERROR_HANDLING.md) §3.
- **Client-visible messages are server-controlled** — `message` comes from a server-managed, pre-approved catalog and
  is localizable. An arbitrary exception message is never sent to the client, and `details` never carries a secret,
  token, password, OTP value or `initData`.
- **404** always answers `Resource not found.`; a framework path or an internal route is never echoed.
- **503** answers `Service unavailable.` with code `DEPENDENCY_UNAVAILABLE`.
- **Contract transition** — the 400 classification and the 409/422 values change the current contract. Values a client
  reads today (`HTTP_409`, `HTTP_422`, one `VALIDATION_FAILED` for every 400) will differ, so this is not an additive
  change. The migration cost was low because no frontend API integration existed at decision time.
- **Runtime status (Task 02.18, 2026-12-13)** — `ODR-E01`…`ODR-E07` are implemented. The API sends the approved
  default codes, and its client-visible text comes from the server-managed catalog. Localization (`Accept-Language`)
  and code-to-status consistency enforcement are not implemented yet. `ODR-E08` production DTO integration is
  pending: the nested rule is proven only with test-only DTO fixtures (Task 02.19).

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
- Quantities: decimal strings (e.g. `"12.000"` for a package count), 3 decimals for stored quantities, 6 for derived unit prices.
- Dates: ISO-8601 UTC (`2026-12-03T10:15:30Z`); date-only fields are `YYYY-MM-DD`.
- IDs: UUID strings.
- Enums: serialized exactly as documented in [DATABASE_RULES §9](../database/DATABASE_RULES.md); no aliases.

## 7. Validation

- `class-validator` DTOs; reject unknown fields. This includes unknown fields inside a nested DTO.
- Nested DTOs are mandatory in this form (`ODR-E08`):

```ts
class AddressDto {
  @IsString()
  city!: string;
}

class CreateDealerDto {
  @ValidateNested()
  @Type(() => AddressDto)
  address!: AddressDto;

  @ValidateNested({ each: true })
  @Type(() => AddressDto)
  branches!: AddressDto[];
}
```

- `@ValidateNested()` alone does not convert a plain object into the DTO class. `@Type(() => NestedDto)` supplies the
  class, so the nested rules can run. Both decorators are required together.
- Nested arrays need `@ValidateNested({ each: true })` with `@Type(() => NestedDto)`.
- A nested object case and a nested array case each need a validation test: a valid payload is accepted, and an
  invalid nested field is rejected with `400 VALIDATION_FAILED` and a `details` entry that names the full path.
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

Owner decisions `ODR-R01`…`ODR-R07`, approved 2026-12-13, fix the values below. They are the **initial limits of the
Namangan MVP pilot** and can be reviewed with pilot metrics.

| Operation | Approved limit (`ODR-R04`) |
|---|---|
| Auth — phone | 5/min |
| Auth — IP | 20/min |
| Search | 60/min |
| Contact-events | 30/min |
| Excel import | 5/hour |
| Telegram session | 20/min |
| Admin | 300/min |

Layers (`ODR-R05`): Nginx edge does general per-IP protection; the API application does identity-aware limits. The same
limit is not enforced twice. A company identifier is used only after the membership check.

429 contract (`ODR-R07`): `Retry-After` is a mandatory response header, in seconds. `RATE_LIMITED` is the general code;
`AUTH_TOO_MANY_ATTEMPTS` is used only for the OTP attempt limit. `X-RateLimit-*` headers are not required for MVP. The
error envelope does not change.

Still unresolved — not approved values:

- Window and algorithm: fixed window, sliding window or token bucket.
- IPv6 prefix selection, HMAC rotation policy and alert channel.
- Telegram webhook limit policy and extra global limits.
- Exact trusted proxy CIDR and hop count.

Implementation status (contact initiation only):

- `POST /companies/:companyId/offers/:offerId/contact` enforces 30 requests per rolling 60 seconds per authenticated
  user. The limiter is in process memory, is single-instance, and resets on process restart. The `429` response sends
  `Retry-After` in seconds and CORS exposes it.
- Client IP is not used for contact initiation. Per-IP application enforcement is blocked by unresolved trusted-proxy
  readiness (ODR-R06); no trusted CIDR or hop count is configured. The limiter never reads `X-Forwarded-For`, and
  blanket `trust proxy = true` remains forbidden.
- General per-IP protection belongs to the Nginx edge (ODR-R05). No Nginx rule for contact initiation is configured or
  verified, and the same limit is not applied independently at both layers.
- Other operation limits remain unimplemented, and distributed limiting is not implemented (ODR-R02).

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
