# Authentication

## 1. Registration flow (phone OTP) `[FROM_TZ §9.1]`

```mermaid
sequenceDiagram
    participant U as User
    participant W as Web/Mini App
    participant API as API
    participant SMS as SMS

    U->>W: phone number
    W->>API: POST /auth/register/start
    API->>API: validate E.164, rate limit
    API->>SMS: send OTP
    API-->>W: 202 otp_sent (expires_in)
    U->>W: OTP code
    W->>API: POST /auth/register/verify
    API->>API: check hash, TTL, attempts
    API-->>W: 200 registration_token (short-lived)
    W->>API: POST /auth/register/complete {name, user_type}
    API-->>W: 201 user + access token (cookie) + refresh token
```

Steps `[FROM_TZ §9.1]`: enter phone → receive SMS OTP → verify → name and surname → choose user type
(store or dealer) → complete profile.

Guest can browse; favorites and personal statistics require registration `[FROM_TZ §9.1]`.

## 2. Login

- Phone + OTP login is supported (preferred for Mini App/web).
- Password login is optional for users who set a password `[ASSUMPTION]`.
- On success: new `user_sessions` row, access token, refresh token (rotated family).

## 3. Token model

| Token | Lifetime | Storage | Notes |
|---|---|---|---|
| Access JWT | Short (e.g. 15 min `[PROPOSED]`) | httpOnly cookie | Carries `sub`, `sid`, `exp`, `iat`. |
| Refresh | Long (e.g. 30 days `[PROPOSED]`) | httpOnly cookie, hashed in DB | Rotated on every use. |
| Registration token | Very short (e.g. 10 min) | Returned once | Only to complete registration. |
| OTP | 5 min `[PROPOSED]` | Hashed in DB | Attempts and resend limited. |

Access token claims: `sub`, `sid`, `iat`, `exp`, `iss`. **No company list** — company context is resolved per request.

## 4. Refresh rotation

```
POST /auth/refresh (cookie)
  find refresh_token by hash
  if revoked → revoke whole family, 401 (reuse detected)
  issue new access + new refresh
  mark old token revoked_at, replaced_by = new id
```

Reuse detection is mandatory.

## 5. Logout

- Revoke the current refresh token and its family.
- Access token expires shortly; optional session revocation on logout-all.
- Clear cookies.

## 6. Telegram authentication `[FROM_TASK_BRIEF]`

```mermaid
sequenceDiagram
    participant TG as Telegram
    participant MA as Mini App
    participant API as API
    participant DB as DB

    TG->>MA: initData
    MA->>API: POST /telegram/session {initData}
    API->>API: HMAC verify + auth_date freshness
    API->>DB: find user by telegram_id
    alt linked user
        DB-->>API: user
        API-->>MA: session cookies
    else not linked
        API-->>MA: 409 link_required
        MA->>API: link flow (phone OTP or explicit)
    end
```

Verification algorithm (exact, see [SECURITY_REVIEW](../architecture-review/SECURITY_REVIEW.md) §5.1):

```
secret_key  = HMAC_SHA256(key = "WebAppData", message = bot_token)
data_check  = received fields except `hash`, sorted by key, "k=v", joined with "\n"
expected    = hex(HMAC_SHA256(secret_key, data_check))
valid       = timingSafeEqual(expected, received.hash)
```

Rules:

1. Verify `initData` on the backend. Parse `user` only **after** the signature is valid.
2. Reject when `auth_date` is older than `TELEGRAM_INITDATA_MAX_AGE_SECONDS` (300) or more than 60 s in the future.
3. Replay protection: atomic set-if-absent for 600 s on `sha256(initData)` (the store is not selected; ADR-001); a repeated payload is rejected with
   `TELEGRAM_INIT_DATA_REPLAY`. The Mini App sends `initData` exactly once at bootstrap.
4. Never trust the frontend's claimed identity, name or phone.
5. Linking: an existing `telegram_id` logs in; an unknown one requires phone OTP or an explicit link from an
   authenticated user; a `telegram_id` already linked to another user returns `409 TELEGRAM_ALREADY_LINKED`.
6. Unlinking or blocking revokes **all** sessions with `auth_method='telegram'`.
7. `initData` is never persisted and never logged. The session stores only `auth_method='telegram'`.
8. A Telegram user without an account may browse as guest.
9. `[OPEN_QUESTION]` Q-04: whether Telegram `requestContact` can replace SMS OTP for account creation.

## 7. Password handling (where used)

- Hash with Argon2id (or bcrypt cost ≥ 12) `[PROPOSED]`.
- No plaintext logging; no password in audit before/after.
- Password reset via OTP, not email links `[ASSUMPTION]`.

## 8. Session and device management

- Each login creates a `user_sessions` row with `auth_method`, user agent, hashed IP, `expires_at`.
- `user_sessions.telegram_init` was removed: it was ambiguous and implied a stored payload (AR-06).
- A request is rejected when its session is revoked or expired, even if the access token is still valid.
- Users can list and revoke sessions (`GET /auth/sessions`, `DELETE /auth/sessions/:id`).
- Revoke-all on: logout-all, password change, Telegram unlink, user block, role removal.
- Blocked/deleted users cannot refresh.

## 9. Failure responses

| Case | Status | Code |
|---|---|---|
| Bad OTP | 401 | `AUTH_INVALID_OTP` |
| OTP expired | 401 | `AUTH_OTP_EXPIRED` |
| Too many attempts | 429 | `AUTH_TOO_MANY_ATTEMPTS` |
| Invalid token | 401 | `AUTH_INVALID_TOKEN` |
| Refresh reuse | 401 | `AUTH_REFRESH_REUSE` |
| Invalid initData | 401 | `TELEGRAM_INVALID_INIT_DATA` |
| Link required | 409 | `TELEGRAM_LINK_REQUIRED` |

## 10. Testing

- OTP boundary tests (expiry, attempts, cooldown).
- Refresh rotation and reuse detection.
- Cookie flags (httpOnly, Secure, SameSite).
- Telegram signature and freshness tests.
- Cross-company code flow (dealer owner switching companies).
