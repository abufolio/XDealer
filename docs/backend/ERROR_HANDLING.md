# Error Handling

A single error format for every endpoint `[FROM_TZ §8.2]`.

## 1. Error envelope

```json
{
  "error": {
    "code": "OFFER_PRICE_INVALID",
    "message": "Price must be greater than zero.",
    "details": [{ "field": "price", "issue": "min" }],
    "requestId": "req_01H...",
    "timestamp": "2026-12-03T10:15:30Z"
  }
}
```

Rules:

- `code` is a stable machine-readable string.
- `message` is safe for users (localizable). The text comes from the server-managed catalog in §2.2; an arbitrary
  exception message is never sent (`ODR-E03`, `ODR-E04`, 2026-12-13).
- `details` is optional and field-oriented for validation.
- `requestId` correlates with logs and Sentry.
- No stack traces or internal paths in production responses.
- The envelope shape, including `requestId`, stays the same under the owner-approved error contract (§2.1–§2.4).

## 2. HTTP status mapping

| Status | When | Default code | Feature-specific code |
|---|---|---|---|
| 400 | DTO validation, or another bad request | `VALIDATION_FAILED` (DTO), `BAD_REQUEST` (other) | allowed; §2.1 |
| 401 | Missing/invalid token | `AUTH_INVALID_TOKEN` | `AUTH_INVALID_OTP`, `AUTH_OTP_EXPIRED`, `AUTH_REFRESH_REUSE` |
| 403 | Permission denied | `AUTH_FORBIDDEN` | allowed |
| 404 | Not found / foreign resource | `RESOURCE_NOT_FOUND` | allowed |
| 409 | Conflict/state | `CONFLICT` | `OFFER_DUPLICATE`, `TELEGRAM_LINK_REQUIRED`, `PRODUCT_BARCODE_EXISTS`, `PRODUCT_MERGE_CONFLICT`, `SUBSCRIPTION_ALREADY_ACTIVE` |
| 422 | Business rule | `UNPROCESSABLE_ENTITY` | `OFFER_PRICE_INVALID`, `OFFER_UNIT_NOT_COMPARABLE`, `PROMOTION_PRICE_NOT_LOWER`, `PLAN_LIMIT_REACHED`, … |
| 429 | Rate limited | `RATE_LIMITED` | `AUTH_TOO_MANY_ATTEMPTS` |
| 500 | Unexpected | `INTERNAL_ERROR` | none |
| 503 | Dependency down | `DEPENDENCY_UNAVAILABLE` | none |

## 2.1 Code precedence

Owner decisions `ODR-E01` (409), `ODR-E02` (422) and `ODR-E05` (400), approved 2026-12-13, set one rule for these
statuses. The order is fixed:

1. **Feature-specific code** — used when the feature defines one. It replaces the generic code and is listed in §3.
2. **Default code** — used when no feature-specific code applies: `CONFLICT` (409), `UNPROCESSABLE_ENTITY` (422),
   `VALIDATION_FAILED` (400 DTO validation), `BAD_REQUEST` (other 400).
3. No other value. A status-only fallback such as `HTTP_409` or `HTTP_422` is not part of the approved contract.

Classification rules:

- **400** — `VALIDATION_FAILED` is used only for DTO validation errors. Any other plain 400 uses `BAD_REQUEST`. A
  feature-specific code is allowed for both, and it replaces the default.
- **422** — used for a business-rule failure. DTO validation stays `400`; a malformed or missing field is never a 422.
- **409** — used for a conflict with the current state.

## 2.2 Message policy (server-managed catalog)

Owner decisions `ODR-E03` and `ODR-E04`, approved 2026-12-13:

- The client receives only text from a server-managed, pre-approved message catalog. Each `code` maps to one catalog
  entry; the catalog is the only source of client-visible text.
- Messages must be localizable. `Accept-Language` resolves the text server-side, or the client maps `code` to its locale
  (§5).
- An arbitrary exception message is never sent to the client. This rule holds for every 4xx status, not only for 500.
- Redaction stays an extra protection layer. It is not the only protection: the ban above is the primary rule.
- Canonical messages fixed by owner decision:
  - 404 — `Resource not found.` A framework path or an internal route detail is never returned (`ODR-E06`).
  - 503 — `Service unavailable.` (`ODR-E07`). This value applies to `DEPENDENCY_UNAVAILABLE`.

## 2.3 Safe `details` policy

- `details` carries field-oriented validation data only: `field` and a stable `issue` name.
- `details` must not carry secrets, tokens, passwords, OTP values, `initData` or any other secret value (`ODR-E04`).
- `details` must not echo the submitted value. No raw validator message, no stack frame, no SQL text, no file path.
- When a safe value list does not exist, omit `details`. The envelope stays valid without it.

## 2.4 Contract transition

These decisions change contract values. They are a contract transition, not an additive change:

| Status | Before | Approved value |
|---|---|---|
| 409 | `HTTP_409` fallback | `CONFLICT`, or a feature-specific code |
| 422 | `HTTP_422` fallback | `UNPROCESSABLE_ENTITY`, or a feature-specific code |
| 400 | `VALIDATION_FAILED` for every 400 | `VALIDATION_FAILED` (DTO), `BAD_REQUEST` (other) |
| 404 message | Framework text (`Cannot GET /path`) | `Resource not found.` |
| 503 message | `Internal server error.` | `Service unavailable.` |
| 4xx message | Thrown exception text | Server-managed catalog text |

- The migration cost is low today, because no frontend API integration exists yet.
- A client that reads `code` or `message` values still sees changed values, so the change is a transition and not a
  hidden no-op.
**Runtime status.**

- `ODR-E01`…`ODR-E07` are implemented (Task 02.18, 2026-12-13). The API sends the approved default codes —
  `CONFLICT`, `UNPROCESSABLE_ENTITY`, and `BAD_REQUEST` for a plain 400 (`VALIDATION_FAILED` stays reserved for
  DTO validation).
- Client-visible text comes from the server-managed catalog in `apps/api/src/common/api-error.ts`. A thrown
  exception message reaches neither a 4xx nor a 5xx client response.
- 404 answers `Resource not found.` and 503 answers `Service unavailable.` (`ODR-E06`, `ODR-E07`).
- `ODR-E08` is demonstrated for a nested object and a nested array through test-only DTO fixtures (Task 02.19).
  No production DTO with a nested property exists yet, so production DTO integration remains pending: a new
  feature DTO must apply `@ValidateNested()` with `@Type(() => NestedDto)` when it is added.

## 2.5 Rate-limit responses (429)

Owner decision `ODR-R07`, approved 2026-12-13:

- `Retry-After` is a **mandatory response header**, in seconds. It is a header, not a body field; the wait time is not
  written into `details`.
- `RATE_LIMITED` is the default code for every rate-limit case.
- `AUTH_TOO_MANY_ATTEMPTS` is used only when the OTP attempt limit for one code is exceeded. It is not the code for an
  HTTP request-rate limit.
- `X-RateLimit-*` headers are not required for MVP.
- The envelope in §1 does not change.

**Implementation status (2026-12-13).** The envelope and both codes exist in the runtime. The `429` response does not
carry `Retry-After` yet, CORS does not expose it, and no limiter is implemented. This contract is documented policy,
not current behavior. Fixing it is a separate runtime task.

## 3. Error codes (initial set)

| Code | Status | Meaning |
|---|---|---|
| `VALIDATION_FAILED` | 400 | DTO/field validation failed |
| `AUTH_INVALID_OTP` | 401 | OTP wrong |
| `AUTH_OTP_EXPIRED` | 401 | OTP expired |
| `AUTH_TOO_MANY_ATTEMPTS` | 429 | OTP attempts exceeded |
| `AUTH_INVALID_TOKEN` | 401 | Invalid access token |
| `AUTH_REFRESH_REUSE` | 401 | Refresh token reuse detected |
| `AUTH_FORBIDDEN` | 403 | Permission missing |
| `TELEGRAM_INVALID_INIT_DATA` | 401 | initData verification failed |
| `TELEGRAM_LINK_REQUIRED` | 409 | Account link required |
| `RESOURCE_NOT_FOUND` | 404 | Not found or outside company |
| `PRODUCT_BARCODE_EXISTS` | 409 | Barcode already used |
| `PRODUCT_MERGE_CONFLICT` | 409 | Merge source/target invalid |
| `OFFER_DUPLICATE` | 409 | Duplicate offer in the same scope (company-wide or branch) |
| `OFFER_PRICE_INVALID` | 422 | Price ≤ 0 |
| `OFFER_UNIT_NOT_COMPARABLE` | 422 | Unit conversion impossible |
| `PROMOTION_PRICE_NOT_LOWER` | 422 | Promotion price ≥ offer price |
| `PROMOTION_DATE_INVALID` | 422 | End before start |
| `IMPORT_ROW_INVALID` | 422 | Row error reported separately |
| `PLAN_LIMIT_REACHED` | 422 | Plan limit exceeded |
| `SUBSCRIPTION_INACTIVE` | 422 | Action requires active plan |
| `SUBSCRIPTION_ALREADY_ACTIVE` | 409 | Duplicate active subscription |
| `RATE_LIMITED` | 429 | Too many requests |
| `DEPENDENCY_UNAVAILABLE` | 503 | SMS/storage/payment down |
| `INTERNAL_ERROR` | 500 | Unexpected |

## 4. Validation errors

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Request validation failed.",
    "details": [
      { "field": "phone", "issue": "pattern" },
      { "field": "price", "issue": "min" }
    ]
  }
}
```

- Field names match the DTO.
- Do not return the raw validator message in production; map to a localized message.
- Nested DTO validation uses `@ValidateNested()` with `@Type(() => NestedDto)` (`ODR-E08`); see
  [API_CONVENTIONS §7](../api/API_CONVENTIONS.md).
- A nested failure reports the full field path, for example `address.city`.

## 5. Localization

- `message` is resolved server-side by `Accept-Language`, or the client maps `code` to its locale.
- Data (product names, categories) is translated from the DB.

## 6. Logging and correlation

- Global exception filter logs `code`, `requestId`, route, actor id, company id, and latency.
- Never log secrets, tokens, OTP, or PII.
- 5xx errors are sent to Sentry with the request id.

## 7. Third-party failures

| Dependency | Behavior |
|---|---|
| SMS provider | Retry with backoff; return `DEPENDENCY_UNAVAILABLE` if all fail. |
| S3 | Retry; import job marked failed. |
| Telegram | Notification retried; not lost. |
| Payment provider | Webhook returns 5xx so the provider retries. Safe duplicate processing requires a persisted `(provider,event_id)` receipt and payload fingerprint committed atomically with payment/subscription changes; provider event identity and receipt storage remain unresolved, so idempotency is not yet established. |

## 8. Idempotency

- A client `Idempotency-Key` contract is proposed for retried commands whose side effects are not naturally idempotent,
  including offer price-update PATCH commands; an offer id alone does not identify a replay versus a new price change.
  Endpoint coverage and header name remain unresolved.
  It must be scoped by tenant/company, command type and caller key, with payload fingerprint and result stored atomically
  under a unique scope constraint. Same key/same payload replays the committed result; same key/different payload
  conflicts without writing. Header name, actor scope, receipt schema and retention remain unresolved and unimplemented.
- Manual payment confirmation currently uses `paymentId` as resource/command identity and has no payload; repeated
  confirmation of an already-paid payment returns the prior outcome. Import confirmation uses immutable `import_jobs.id`
  plus locked job state. These are distinct from provider event identity and do not establish webhook idempotency.

## 9. Client behavior

- 401 → attempt refresh once, then log out.
- 403/404 → show localized "not available".
- 422 → field-level messages.
- 429 → backoff and show retry message.
- 5xx → generic error with request id.
