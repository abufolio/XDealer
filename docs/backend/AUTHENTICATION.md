# Authentication

See also: `docs/backend/IDENTITY_KEY_MANAGEMENT_RUNBOOK.md` (access-token key management) and `docs/architecture-review/IDENTITY_OPERATIONAL_READINESS_REVIEW.md` (identity operational readiness).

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

### 3.1 Implemented authentication boundary (Production Security Integration)

- `AuthModule` registers the real global NestJS `AuthGuard` (`apps/api/src/auth/auth.guard.ts`). Only routes explicitly marked `@Public()` (the health probes) bypass it; all other routes fail closed by default.
- The guard accepts only a single `Authorization: Bearer <token>` header. Missing, malformed, duplicate/comma-joined, oversized or non-Bearer credentials return 401 `AUTH_INVALID_TOKEN`. It never authenticates from `X-User-Id`, `X-Company-Id`, role headers, body fields, query parameters or arbitrary headers.
- Cryptographic verification is isolated behind `ACCESS_TOKEN_VERIFIER` (`apps/api/src/auth/access-token-verifier.ts`). The production verifier is `Ed25519AccessTokenVerifier`: Ed25519 (JOSE algorithm `Ed25519`), `typ: application/vnd.xdealer.access-token+jwt`, 900 s TTL, 900 s maximum lifetime, 60 s clock skew, exact configured `iss`/`aud`/`client_id`, required claims `iss, exp, aud, sub, client_id, iat, jti, sid` plus optional `auth_time`, and a trusted local keyring selected by `kid`. Missing or invalid production configuration fails closed. Tests may still override the verifier through `AuthModule.register({ accessTokenVerifier })`.
- After verification, the guard validates the returned claims structurally (`sub`/`sid` canonical UUIDs, integer `iat`/`exp`, non-empty `iss`, `exp > now`, `iat <= now` and `exp > iat`) using the injected trusted clock. Malformed claims and accessor-backed values are rejected.
- The guard then loads the persisted `UserSession` by `(sid, sub)` and requires `revoked_at IS NULL`, an unexpired session (`expires_at > now`), an active user and no soft delete. Revoked/expired sessions and blocked/deleted users receive 401 even when the token is still cryptographically valid.
- Only after all checks pass is a frozen principal `{ userId, sessionId }` attached under the non-enumerable `AUTH_CONTEXT_KEY` symbol. `CurrentAuth` re-validates and returns a frozen copy; missing/malformed contexts also return 401. The guard never logs tokens or verifier errors, and all authentication failures use the same 401 envelope.
- Token issuance, OTP flows, refresh rotation and cookie transport (`[PROPOSED]` for web) remain unimplemented. Session revocation/logout is implemented with the existing schema (see §8). The guard and session operations are tested with controlled test doubles, not PostgreSQL-verified.

## 4. Refresh rotation

`POST /auth/refresh` accepts an opaque refresh token (32 random bytes, base64url, 43 characters) in the request body. It does **not** accept a phone number and does not key on phone identity. The caller has no access token yet, so authentication context comes from the token itself.

```
POST /auth/refresh (body: { refreshToken })
  find refresh_token by hash
  if revoked → revoke whole family, 401 (reuse detected)
  issue new access + new refresh
  mark old token revoked_at, replaced_by = new id
```

Reuse detection is mandatory.

Rate-limit note: because no phone number is available for `/auth/refresh`, the 5 per minute per phone limit does not apply to this route. Only the 20 per minute per IP limit for `/auth/*` can cover it, and that depends on trusted-proxy readiness (ODR-R06, NO-GO). See `docs/architecture-review/IDENTITY_OPERATIONAL_READINESS_REVIEW.md` §5.3 and §5.4.

## 5. Logout

- `POST /auth/logout` revokes the current `user_sessions` row and every active refresh token linked to that session.
- `POST /auth/logout-all` revokes every active session and refresh token owned by the authenticated user.
- Access tokens for a revoked session are rejected immediately by `AuthGuard` (`revoked_at` check), not only at token expiry.
- Cookie clearing awaits cookie transport approval.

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
- Implemented revocation routes (all require the global `AuthGuard`; `AuthController` is `@AuthenticatedOnly()`):
  - `POST /auth/logout` revokes the session identified by the trusted principal (`userId`, `sessionId`) only and returns 204.
  - `POST /auth/logout-all` revokes every active session owned by the authenticated user and returns 204.
  - `DELETE /auth/sessions/:id` revokes one session only when it belongs to the authenticated user; repeated revocation of an owned session returns 204 idempotently, while an unknown or foreign session returns 404. `GET /auth/sessions` is not implemented yet.
- Each revocation runs in a caller-owned READ COMMITTED transaction (`SessionService` -> `SessionRepository.transaction`): it marks active `user_sessions.revoked_at` and active `refresh_tokens.revoked_at` for the same user/session predicate. The repository never reads or writes token values or hashes, so revocation is independent of M1. Ownership predicates always include `userId`; a user cannot revoke another user's sessions.
- Revocation is immediately effective: the next request using that session is rejected by `AuthGuard` with 401. The first revocation timestamp is preserved on repeated calls.
- Refresh-token rotation/reuse detection, logout-all triggers on password change/Telegram unlink/user block/role removal, cleanup/retention jobs, and session-listing are not implemented. Session revocation writes no audit event because approved authentication/session audit names and payloads are still open. Transaction behavior is covered with controlled doubles, not PostgreSQL concurrency/locking verification.
- Planned revoke-all triggers remain: logout-all, password change, Telegram unlink, user block, role removal.
- Blocked/deleted users cannot refresh.
- **Approved target (`ODR-ADMIN-10`, 2026-12-31):** a future authenticated `GET /api/v1/auth/me` returns necessary
  current-user identity and effective platform permissions needed by the frontend. Roles and permissions are not embedded
  in JWTs; the existing Q-19 and M1 designs are preserved. The endpoint is not implemented. See
  [`ADMIN_PANEL_ARCHITECTURE_V1.md`](../architecture-review/ADMIN_PANEL_ARCHITECTURE_V1.md) §8 and
  [`AUTH_ENDPOINTS.md`](../api/AUTH_ENDPOINTS.md).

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

## PostgreSQL refresh-token integration suite

Run with a disposable PostgreSQL 16 database only:

```bash
export DATABASE_URL="postgresql://xdealer_test:<password>@127.0.0.1:<port>/xdealer_test?schema=public"
pnpm --filter @xdealer/shared build
pnpm --filter @xdealer/api exec prisma migrate deploy
pnpm --filter @xdealer/api exec prisma migrate status
pnpm --filter @xdealer/api test:pg
```

The suite uses `vitest.integration.config.ts` and is excluded from the default
`pnpm test` run. Build `@xdealer/shared` first because the tests import it from
`dist`. Apply the committed migrations to the disposable database first with
`prisma migrate deploy` (do not use `prisma db push`). No production database or
schema change is involved. CI runs the same build, migrate deploy, migrate
status, and `test:pg` steps in the `API PostgreSQL integration` job.

Guarantees verified by this suite: sequential rotation and successor linkage,
reuse detection with whole-session revocation, atomic CAS preventing duplicate
consumption, rollback of a failed rotation, expired/revoked/absolute-expiry
rejection, database-enforced cross-user ownership, multi-session independence,
and refresh-versus-logout / refresh-versus-logout-all final states.

Remaining operational risks: deadlock freedom is not proven by a finite test
run; connection-pool exhaustion and cleanup-job locking remain follow-up work.
