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
- `message` is safe for users (localizable).
- `details` is optional and field-oriented for validation.
- `requestId` correlates with logs and Sentry.
- No stack traces or internal paths in production responses.

## 2. HTTP status mapping

| Status | When | Example code |
|---|---|---|
| 400 | Validation | `VALIDATION_FAILED` |
| 401 | Missing/invalid token | `AUTH_INVALID_TOKEN` |
| 403 | Permission denied | `AUTH_FORBIDDEN` |
| 404 | Not found / foreign resource | `RESOURCE_NOT_FOUND` |
| 409 | Conflict/state | `OFFER_DUPLICATE`, `TELEGRAM_LINK_REQUIRED` |
| 422 | Business rule | `PROMOTION_PRICE_NOT_LOWER` |
| 429 | Rate limited | `RATE_LIMITED` |
| 500 | Unexpected | `INTERNAL_ERROR` |
| 503 | Dependency down | `DEPENDENCY_UNAVAILABLE` |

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
