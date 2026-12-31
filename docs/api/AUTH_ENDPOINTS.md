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

### `GET /auth/me` — approved target, not implemented
- Decision: `ODR-ADMIN-10` (2026-12-31); design detail in
  [`ADMIN_PANEL_ARCHITECTURE_V1.md`](../architecture-review/ADMIN_PANEL_ARCHITECTURE_V1.md) §8.
- Auth: valid bearer session; invalid, revoked or expired session returns 401. Authorization state is resolved from
  persisted state on every request, including role changes, revocations and expired grants. Roles and permissions are not
  embedded in JWTs (preserves Q-19 and M1).
- Purpose: frontend permission discovery for UX only. The backend remains authoritative on every protected request.
- Response 200: `{ "data": { "user": { "id": "<uuid>", "name": "<display name>", "preferredLanguage": "uz-Latn" }, "platformPermissions": ["dealer:read", "dealer:moderate"] } }` (synthetic shape; exact minimal field set is a technical contract to finalize in ADMIN-04).
- Exposes only the current user's necessary identity information and effective platform permissions needed by the
  frontend. Excludes protected internal data, auth/session secrets and unnecessary company permissions. No cross-user or
  shared caching: `Cache-Control: no-store`.
- Frontend handles session expiration, permission revocation, HTTP 401 (clear session, redirect to login) and HTTP 403
  (access denied, refresh permission discovery). The existing `GET /users/me` contract remains separate and is not
  overloaded with platform permissions.

## 4. Users

### `GET /users/me`
- Auth: bearer. (This existing contract is separate from the approved future `GET /auth/me` permission discovery endpoint.)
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
| `/auth/me` | authenticated (self; future, approved target `ODR-ADMIN-10`) |
| `/users/me/telegram/link` | authenticated |
| `/telegram/session` | public (initData) |
| `/notifications/*` | authenticated, self |

All endpoints are rate-limited; see [API_CONVENTIONS §9](API_CONVENTIONS.md).
