# Auth and User Endpoints

Base: `/api/v1`. See conventions in [API_CONVENTIONS.md](API_CONVENTIONS.md).

## 1. Registration

### `POST /auth/register/start`
- Purpose: send an OTP to a phone to begin registration.
- Auth: public, rate-limited.
- Request: `{ "phone": "+998901234567" }`
- Response 202: `{ "data": { "expiresIn": 300, "resendAfter": 60 } }`
- Errors: `VALIDATION_FAILED`, `RATE_LIMITED`, `DEPENDENCY_UNAVAILABLE`.

### `POST /auth/register/verify`
- Purpose: verify the OTP and issue a short registration token.
- Request: `{ "phone": "+998901234567", "code": "123456" }`
- Response 200: `{ "data": { "registrationToken": "...", "expiresIn": 600 } }`
- Errors: `AUTH_INVALID_OTP`, `AUTH_OTP_EXPIRED`, `AUTH_TOO_MANY_ATTEMPTS`.

### `POST /auth/register/complete`
- Purpose: finish registration with name and user type.
- Request:
```json
{
  "registrationToken": "...",
  "fullName": "Ali Valiyev",
  "userType": "store",
  "preferredLanguage": "uz-Latn"
}
```
- `userType` ∈ `store`, `dealer`.
- Response 201: user + cookies (access/refresh) or tokens.
- Errors: `VALIDATION_FAILED`, `AUTH_INVALID_TOKEN`.

## 2. Login

### `POST /auth/login/start`
Same as register start; sends OTP for an existing user.
- Errors: `RESOURCE_NOT_FOUND` if the phone is unknown `[PROPOSED]` (or opaque success to avoid enumeration).

### `POST /auth/login/verify`
- Request: `{ "phone": "...", "code": "..." }`
- Response 200: `{ "data": { "user": { ... } } }` with session cookies.
- Errors: `AUTH_INVALID_OTP`, `AUTH_OTP_EXPIRED`, `AUTH_TOO_MANY_ATTEMPTS`.

## 3. Tokens

### `POST /auth/refresh`
- Auth: refresh cookie/token.
- Response 200: new access + rotated refresh.
- Errors: `AUTH_INVALID_TOKEN`, `AUTH_REFRESH_REUSE`.

### `POST /auth/logout` (implemented)
- Auth: bearer via global `AuthGuard`; the route has no permission contract (`@AuthenticatedOnly`).
- Response: 204 with no body, including no token values.
- Revokes only the current session identified by the trusted principal and every active refresh token linked to that session. Repeated requests with that session return 401 because the revoked session is rejected immediately.
- Errors: `AUTH_INVALID_TOKEN`.

### `POST /auth/logout-all` (implemented)
- Auth: bearer via global `AuthGuard`; `@AuthenticatedOnly`.
- Response: 204 with no body. Revokes every active session and refresh token owned by the authenticated user; other users' sessions are untouched.
- Errors: `AUTH_INVALID_TOKEN`.

### `DELETE /auth/sessions/:id` (implemented)
- Auth: bearer via global `AuthGuard`; `@AuthenticatedOnly`.
- Response: 204 with no body. Revokes the named session and its refresh tokens only when it belongs to the authenticated user. Repeating revocation of an owned, already revoked session is idempotent (204).
- Errors: `AUTH_INVALID_TOKEN`, `VALIDATION_FAILED` for a non-UUID id, `RESOURCE_NOT_FOUND` for an unknown or another user's session.

### `GET /auth/sessions`
- Planned; not implemented yet. Lists active sessions; `DELETE /auth/sessions/:id` is implemented above.

## 4. Users

### `GET /users/me`
- Auth: bearer.
- Response: `{ id, phone, fullName, preferredLanguage, telegramId, memberships: [{ companyId, companyType, roleId }] }`.
- Errors: `AUTH_INVALID_TOKEN`.

### `PATCH /users/me`
- Request: `{ "fullName": "...", "preferredLanguage": "ru" }`
- Response 200: updated user.

### `POST /users/me/telegram/link`
- Purpose: link Telegram account to a verified user.
- Request: `{ "initData": "..." }` (verified server-side).
- Response 200: linked.
- Errors: `TELEGRAM_INVALID_INIT_DATA`, `VALIDATION_FAILED`.

### `DELETE /users/me/telegram/link`
- Unlink Telegram; sessions from Mini App remain valid until expiry `[PROPOSED]`.

## 5. Telegram session

### `POST /telegram/session`
- Purpose: exchange Mini App `initData` for a session.
- Auth: public, rate-limited.
- Request: `{ "initData": "query_id=...&user=...&auth_date=...&hash=..." }`
- Response 200: session cookies + `{ user, memberships }`.
- Response 409: `{ "error": { "code": "TELEGRAM_LINK_REQUIRED" } }`.
- Errors: `TELEGRAM_INVALID_INIT_DATA`, `RATE_LIMITED`.

### `POST /telegram/webhook/:secret`
- Purpose: receive Telegram updates.
- Auth: secret path + optional `X-Telegram-Bot-Api-Secret-Token`.
- Response 200 always after processing (idempotent by `update_id`).
- Not for public documentation consumption beyond this description.

## 6. Notifications

### `GET /notifications`
- Auth: bearer. Query: `status`, `page`, `limit`.
- Response: paginated notifications.

### `POST /notifications/:id/read`
- Auth: owner. Response 204.
- Errors: `RESOURCE_NOT_FOUND` for another user's notification.

### `GET /notifications/settings` / `PUT /notifications/settings`
- Auth: bearer. Channels and consent per event type.

## 7. Permissions summary

| Endpoint | Permission |
|---|---|
| `/auth/logout`, `/auth/logout-all`, `/auth/sessions/:id` | authenticated (self-only session revocation) |
| `/auth/register/*`, `/auth/login/*`, `/auth/refresh` | planned public/credential flows |
| `/users/me` | authenticated |
| `/users/me/telegram/link` | authenticated |
| `/telegram/session` | public (initData) |
| `/notifications/*` | authenticated, self |

All endpoints are rate-limited; see [API_CONVENTIONS §9](API_CONVENTIONS.md).
