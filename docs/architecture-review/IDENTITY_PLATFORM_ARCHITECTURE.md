# Identity Platform — Architecture & Contract Readiness

- **Status:** Architecture proposal. No code, schema, migration, SQL, dependency or configuration is changed.
- **Date:** 2026-12-21.
- **Scope:** Access-token contract (Q-19), refresh-token lifecycle (M1), browser and Telegram authentication, phone OTP, schema compatibility, security operations and the owner decision register.
- **Gate status preserved:** Database Freeze **NO-GO**; Initial Migrations **NO-GO**; production token verifier is **not implemented**; all uncommitted working-tree changes are preserved.

---

## 1. Current architecture assessment

### 1.1 Repository facts

| Area | Actual state |
|---|---|
| Workspace | pnpm 12 monorepo: `apps/api`, `apps/web`, `packages/shared`, `packages/config`. Node 24. |
| API | NestJS 12 + Express adapter, Prisma 7.10.1 (`@prisma/adapter-pg`, `pg`), Helmet 8, Pino 10. No JOSE, JWT, Passport, Argon2/bcrypt, cookie or rate-limit dependency. |
| Web | Next.js 16.5.1 App Router. Only the public landing page (`apps/web/app/page.tsx`, `src/components/landing/*`, `src/features/landing/*`, `src/messages/*`). **No auth UI, no API client, no route handlers, no middleware, no BFF and no environment read.** |
| Telegram | **No bot process, no grammY dependency, no Telegram module and no bot token in the runtime schema.** Telegram exists only in documentation. |
| OTP / SMS | **No `otp_codes` table, no OTP service and no SMS client.** SMS provider is unselected (Q-04). |
| Database | Prisma schema has 14 models + 1 enum: `User`, `UserSession`, `RefreshToken`, `Role`, `Permission`, `Company`, `CompanyMember`, `CompanyBranch`, `Store`, `Dealer`, `UserRole`, `RolePermission`, `UserPermission`, `AuditLog`, `AuditActorType`. No generated migration and no DB connection. |
| Auth guard | Global `AuthGuard` (`apps/api/src/auth/auth.guard.ts`), then global `PermissionsGuard`. `AuthGuard` reads only `Authorization: Bearer`, structurally checks `sub`, `sid`, `iat`, `exp`, `iss`, then loads the persisted session/user and rejects revoked or expired sessions, blocked or deleted users. It fails closed through `UNCONFIGURED_ACCESS_TOKEN_VERIFIER`. It does **not** validate `aud`, `client_id`, `jti` or header `typ`; it has no clock-skew leeway (`exp <= now` and `iat > now` both reject). |
| Session control | Implemented: `POST /auth/logout`, `POST /auth/logout-all`, `DELETE /auth/sessions/:id`. READ COMMITTED transaction, ownership predicates, updates only `user_sessions.revoked_at` and `refresh_tokens.revoked_at`, no audit event. |
| Authorization | `PersistedAuthorizationProvider` → `AuthorizationResolutionService` (read-only). `PermissionsGuard` enforces `@RequirePermission` / `@AuthenticatedOnly`; company scope comes only from a canonicalized route parameter. |
| Audit | `AuditService.record(tx, input)` exists with strong payload redaction and caller-owned transaction. AuthModule does not import AuditModule. No auth audit event names or payloads are approved. |
| Rate limiting | Approved policy `ODR-R01`…`ODR-R07`; **no limiter, no trusted-proxy setting and no `Retry-After` emission exist**. Single-instance pilot accepted; multi-instance production requires distributed limiting. |
| Transport | API CORS allowlist, **`credentials: false`**. API accepts Bearer only. Cookie transport is proposed and unimplemented. Dev topology: web `http://localhost:3000`, API `http://localhost:4000`. Production docs: `https://xdealer.uz` and `https://api.xdealer.uz` (different origins) behind Nginx; PostgreSQL is the only local Docker service. |
| Config | 10 validated keys only (`NODE_ENV`, `HOST`, `PORT`, `API_BASE_URL`, `WEB_BASE_URL`, `CORS_ORIGINS`, `DATABASE_URL`, `SHADOW_DATABASE_URL`, `DATABASE_POOL_SIZE`, `LOG_LEVEL`). Reserved auth keys (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ACCESS_TTL`, …) are HS256-era placeholders and are not read. `JWT_REFRESH_SECRET` does not fit an opaque random refresh token. |

### 1.2 Schema facts that decide the design

| Model / field | What exists | What is missing for the target design |
|---|---|---|
| `User` | UUID id, phone `varchar(20)` with active partial unique (`deleted_at IS NULL`), email, nullable `passwordHash`, `fullName`, nullable unique `telegramId` (bigint), `preferredLanguage`, `status` with **no default**, `lastLoginAt`, timestamps, `deletedAt`. | 2FA fields/tables; password hashing dependency (Argon2id) not installed; `status` must be supplied by code. |
| `UserSession` | id, `userId`, `authMethod` enum (`otp`, `password`, `telegram`), userAgent, ipHash, `createdAt`, `lastSeenAt` (no default), `expiresAt`, `revokedAt`, unique `(id, userId)`, index `(userId)`. | No separate absolute-expiry column. 90-day absolute can be derived from `createdAt` + configured policy, but changing policy later would change existing sessions; a stored `absoluteExpiresAt` is recommended. No MFA/assurance field. |
| `RefreshToken` | id, `userId`, `sessionId`, unique `tokenHash varchar(64)`, `expiresAt`, `revokedAt`, nullable unique `replacedBy`, `createdAt`; composite FK `(sessionId, userId) → UserSession(id, userId)`; indexes on `sessionId`, `userId`, `expiresAt`. | `tokenHash` encoding/algorithm is M1 open. No `consumedAt`, but `replacedBy IS NOT NULL` plus `revokedAt` can distinguish rotation consumption from family/logout revocation. |
| `AuditLog` | actor, actorType, company, action, entityType/Id, before/after JSON, ipHash, userAgent, requestId, createdAt (BRIN). | Approved auth event catalog. |
| OTP / verification | Nothing. | `otp_codes`, verification/registration token storage, replay protection storage. |

### 1.3 Result

The API security foundation is real and tested with doubles. Everything that issues identity is absent: no verifier implementation, no signing key contract, no issuance service, no refresh rotation, no OTP, no Telegram verification, no browser cookie/BFF layer, no rate limiter, no 2FA. This document defines the contracts and the one coherent implementation milestone.

---

## 2. Recommended end-to-end Identity Platform architecture

```
Browser (Store/Dealer/Admin)            Telegram Mini App (same web origin)        Non-browser API client
        │ first-party cookies                     │ same first-party cookies               │ Bearer access token
        ▼                                         ▼                                        │
Next.js BFF (apps/web route handlers) ◄── Telegram initData ──┘                          │
  - sets HttpOnly/Secure/SameSite cookies                                                 │
  - CSRF + Origin checks                                                                  │
  - calls Nest API server-to-server with Bearer                                           │
        │ HTTPS + Bearer                                                                  │
        ▼                                                                                 ▼
NestJS API (AuthModule + future modules)
  AuthGuard (verifier + persisted session check) → PermissionsGuard → handlers
  Auth issuance service: OTP login/register, refresh rotation, Telegram session, logout
  Telegram verifier (TelegramModule → AuthModule public service, one direction)
  AuditService (same transaction)   AuthorizationResolutionService (read-only)
        │
PostgreSQL: users, user_sessions, refresh_tokens, otp_codes*, verification tokens*, replay*, audit_logs
Signing keys: external secret store / mounted files, never in Git
```

Rules kept from the current architecture:

- `AuthModule` stays the single owner of sessions, refresh tokens and (when approved) issuance. `CompaniesModule` stays read-only for grants (Q-Identity-06). `AdminModule` writes platform grants. `CompanyMembersModule` writes membership.
- One permission resolver only (`PersistedAuthorizationProvider`). Access tokens carry no roles or permissions. `PermissionsGuard` stays unchanged in contract.
- `TelegramModule` depends on `AuthModule` public service; `AuthModule` never imports `TelegramModule` (avoids the documented Auth ↔ Telegram cycle).
- `AuthModule` imports `AuditModule` when auth audit names are approved; `AuditModule` has no auth dependency.
- The future `SmsProvider` is an interface owned by AuthModule (or Notifications); provider adapter is chosen by owner, never hard-coded.
- Refresh tokens are opaque random strings, not JWTs. Only access tokens are JWTs.

---

## 3. Access-token contract (evaluation and exact recommendation)

### 3.1 Review of the proposed baseline

| Requirement | Verdict | Notes |
|---|---|---|
| JWT, EdDSA (Ed25519), `typ: at+jwt` | Correct | RFC 8037 defines EdDSA with Ed25519 (`OKP`, `crv: Ed25519`). RFC 9068 requires `typ` `at+jwt` (or `application/at+jwt`). Ed25519 avoids HMAC secret sharing between issuer and verifiers and enables a public verification keyring. |
| 15-minute TTL | Acceptable product choice | Short enough to bound compromise; persisted session check makes logout immediate. Enforce a maximum lifetime, not only `exp > now`. |
| `kid` header | Correct | Must select a key from a trusted local keyring; never fetch by `jku`/`x5u`. Recommend `kid` = base64url SHA-256 JWK thumbprint (RFC 7638) or an operator-assigned opaque id; missing/unknown `kid` rejects. |
| RFC 9068 claims `iss, exp, aud, sub, client_id, iat, jti` + `sid` | Correct and **incomplete in current code** | Current `VerifiedAccessTokenClaims` lacks `aud`, `client_id`, `jti`, `auth_time`. Current guard does not check `iss` against a configured value, `aud`, or the header `typ`. |
| Exact issuer/audience | Required | `iss` must equal one configured string; `aud` must be the configured API audience (single string recommended; arrays rejected to avoid multi-audience confusion). Define concrete values before coding, e.g. `iss = https://api.xdealer.uz`, `aud = xdealer-api`. Do not derive `iss` from the request Host header. |
| Strict algorithm allowlist and key-to-algorithm binding | Required | Allow exactly `EdDSA`; bind each keyring entry to `alg: EdDSA` and `crv: Ed25519`. Never use token `alg` to choose a key. Reject `none`, `HS*`, `RS*`, `ES*`, embedded `jwk`, `jku`, `x5u`, `x5c`, `crit`, `b64:false` (RFC 7797), two-part or five-part (JWE) tokens. |
| No role/permission claims | Correct | Company and permission data are resolved per request. Do not add `company_id`, `roles`, `permissions` or `scope` lists. |
| Private keys not in Git, trusted configured keyring | Correct | Production keys come from a secret store or mounted read-only files. Public verification keyring is configured with `kid`, key, `alg`, validity window. |
| Rotation and retention | Correct | Keep old verification keys for TTL + clock skew (900 s + 60 s = 960 s minimum; use a margin, e.g. 24 h for rollback safety). Signing uses exactly one active `kid`. |

Missing security requirements found:

1. **Header/claim validation is not enforced today.** Add `aud`, `client_id`, `jti`, header `typ` = `at+jwt`, exact `iss`, single-string `aud`, and `kid` presence to the verifier and guard.
2. **Maximum token lifetime.** Reject `exp - iat > TTL + small tolerance` (e.g. 960 s). This stops a mis-configured or attacker-influenced issuer setting a one-year token.
3. **Clock-skew policy.** Current guard rejects `iat > now` and `exp <= now` with zero leeway. Define one bounded leeway (recommend 60 s) used consistently by verifier, guard, rotation retention and key retirement. Do not exceed 60 s.
4. **Strict JSON duplicate-member and type handling.** Use a maintained JOSE library configured for EdDSA that rejects duplicate header/claim members, non-object payloads, non-integer numeric dates, and unsupported `crit`. Do not write a parser.
5. **`jti` handling.** Require a canonical UUID `jti` (or unique string) for audit correlation. Do not build a per-request JTI denylist: immediate revocation is already provided by the persisted session check, and a denylist adds shared state (Redis is deferred by `ODR-A01`). `jti` must not appear in logs or error bodies.
6. **`client_id` registry.** Use stable registered values such as `xdealer-web` (via BFF), `xdealer-telegram` (via BFF) and, if direct API clients are admitted, a named client id per client. The verifier should accept an allowlist; do not accept arbitrary strings. `client_id` is attribution, not authorization.
7. **Payload disclosure.** Access token payload is readable by anyone holding it. Keep it to the claims above. Do not put phone, email, name, Telegram id or company data in it.
8. **Token type confusion.** Reject an ID token, refresh token or any JWT with `typ != at+jwt`. Refresh tokens are opaque and never parse as JWT.
9. **`auth_time` (recommended for 2FA).** RFC 9068 permits it; include integer `auth_time` now so Q-Identity-09 step-up can later check recent authentication without a token format change. This is a recommendation, not part of the current baseline.
10. **Error normalization.** Verifier throws nothing useful to the client; `AuthGuard` returns the single 401 `AUTH_INVALID_TOKEN` envelope. No reason codes that distinguish expired vs forged vs unknown `kid`.
11. **Key validation at startup.** Fail startup in production if the keyring is empty, duplicate `kid`, wrong curve, malformed PEM, active key absent, or issuer/audience empty. In development, an ephemeral key may be generated per process (tokens die on restart) or loaded from a git-ignored local file; production must never fall back to generated or dev keys.

### 3.2 Recommended exact contract

| Item | Recommendation |
|---|---|
| Token | Compact JWS (3 parts) |
| Header | `alg: "EdDSA"`, `typ: "at+jwt"`, `kid: "<registered id>"` only |
| Claims | `iss`, `aud` (single string), `sub` (user UUID), `sid` (session UUID), `client_id`, `iat`, `exp`, `jti`, `auth_time` (optional but recommended) |
| TTL | 900 s (`exp - iat` ≤ 960 s hard cap) |
| Clock skew | 60 s maximum, single shared constant |
| Signature | Ed25519 per RFC 8037; verify with local keyring entry selected by `kid`, algorithm pinned to EdDSA |
| Issuer / audience | Configured exact strings; recommend `https://api.xdealer.uz` and `xdealer-api` (owner confirmation) |
| Rotation | One active signing `kid`; old public keys retained ≥ 960 s, recommended 24 h; retired keys removed; key generation offline or in secret store |
| Key files | Dev: ignored local file or ephemeral. Prod: mounted secret/PEM (PKCS#8 private, SPKI public), mode 0400, never in env values, Git, logs or backups of the repo |
| Library | Add **`jose`** (maintained, supports EdDSA, strict JOSE parsing, no automatic remote key fetch) **only when implementation is approved**; pin exact version then. No custom JWT/crypto parser. |
| Guard change | Extend `VerifiedAccessTokenClaims` and `validateClaims` to require the full claim set and validate `iat/exp` with the skew policy; pass the configured `iss`/`aud`/client allowlist through verifier construction. Keep the persisted `(sid, sub)` session/user check unchanged. |

Configuration keys to add at implementation time (replacing the reserved HS256 keys; **not added now**): `ACCESS_TOKEN_ISSUER`, `ACCESS_TOKEN_AUDIENCE`, `ACCESS_TOKEN_TTL_SECONDS` (900), `ACCESS_TOKEN_CLOCK_SKEW_SECONDS` (60), `ACCESS_TOKEN_SIGNING_KID`, `ACCESS_TOKEN_SIGNING_KEY_FILE`, `ACCESS_TOKEN_KEYRING_FILE` (public keys JSON array). Do not implement `JWT_ACCESS_SECRET` or `JWT_REFRESH_SECRET`.

---

## 4. Refresh-token lifecycle

### 4.1 Security requirements vs product policy

| Type | Requirement / policy |
|---|---|
| Security requirement | 32 bytes from a CSPRNG, base64url (unpadded, 43 chars, 256-bit entropy). No plaintext persistence or logging. SHA-256 digest storage. One-time rotation. Family = `UserSession` (approved Q-Identity-01). Reuse revokes the whole session and all its tokens. Atomic consumption. Concurrent refresh protection. Session revocation invalidates all associated credentials. Retention 30 days after original `expiresAt` (approved Q-Identity-04). |
| Product policy (proposed, needs owner approval) | 30-day inactivity lifetime. 90-day absolute session lifetime. No sliding absolute limit. Strict single-use rotation (no grace window). |

### 4.2 Exact refresh-token rules

1. **Format:** `crypto.randomBytes(32).toString('base64url')`. Reject any presented token that is not exactly 43 base64url characters that decode to 32 bytes and re-encode identically. This avoids alternate encodings of the same bytes.
2. **Hash (M1 recommendation):** `SHA-256` over the ASCII bytes of the base64url string, lowercase hex (64 chars). This fits `tokenHash varchar(64)` and supports exact unique-index lookup. A 256-bit random token is not brute-forceable; a slow password hash (Argon2/bcrypt) is unnecessary and cannot support indexed lookup. Do not invent salt/HMAC without approval; if the owner wants a pepper, it must be a separate decision with key rotation. Never store the plaintext, never log it, never return it outside the issuance response.
3. **Issuance:** on login/register/Telegram session, create `UserSession` (`id`, `userId`, `authMethod`, `userAgent`, `ipHash`, `createdAt`, `lastSeenAt`, `expiresAt`, `absolute` boundary) and one `RefreshToken` (`id`, `userId`, `sessionId`, `tokenHash`, `expiresAt`, `createdAt`). `expiresAt` on both = `min(now + 30 d, session absolute)`. Return plaintext once, with `Cache-Control: no-store`.
4. **Rotation (atomic):** in one READ COMMITTED transaction:
   - Lock the `UserSession` row first (`FOR UPDATE` via reviewed parameterized SQL; Prisma query API cannot express it), then lock the presented `RefreshToken` row `FOR UPDATE` by `tokenHash`. This matches the existing logout lock order (session → tokens) and prevents deadlocks.
   - Verify session belongs to the token user, `revokedAt IS NULL`, `expiresAt > now`, and absolute boundary not reached.
   - If token is active (`revokedAt IS NULL`): create successor row (new 32-byte token, new `tokenHash`, same `sessionId`/`userId`, `expiresAt = min(now+30d, absolute)`), mark predecessor `revokedAt = now`, `replacedBy = successor.id`; update session `lastSeenAt = now`, `expiresAt = min(now+30d, absolute)`. Commit. Return new access + refresh pair.
   - If token is revoked **with `replacedBy IS NOT NULL`**: this is reuse of a rotated token. Revoke the session (`user_sessions.revoked_at = now`) and every active token for that session, commit, return 401 `AUTH_REFRESH_REUSE` (code already exists in the catalog).
   - If token is revoked **with `replacedBy IS NULL`** (logout/family revocation) or session is already revoked/expired: do not issue; ensure token revoked; return 401 `AUTH_INVALID_TOKEN` (or `AUTH_REFRESH_REUSE` only if policy treats every revoked-token replay as reuse; recommend the distinction above).
   - Unknown token hash: 401 `AUTH_INVALID_TOKEN`, no write, constant response shape.
   - Unique `tokenHash` prevents duplicate rows; unique `replacedBy` prevents a fork from the same predecessor.
5. **Concurrent refresh race:** the row lock plus conditional claim means exactly one request rotates. A genuinely concurrent second request with the same old token sees `replacedBy IS NOT NULL` and triggers reuse revocation of the session, including the just-issued successor. This is the safe strict behavior. Browsers must single-flight refresh in the BFF; non-browser clients must not issue parallel refreshes. A short grace window is a possible alternative but weakens replay detection and is not recommended.
6. **Session revocation:** the implemented `SessionService`/`SessionRepository` already marks `user_sessions.revoked_at` and active `refresh_tokens.revoked_at` in one transaction with ownership predicates. The rotation path must use the same lock order. A revoked session rejects refresh and access immediately.
7. **Absolute vs idle lifetime:** 30 days inactivity, 90 days absolute. Two implementation options:
   - **Without schema change:** use `UserSession.expiresAt` as the inactivity deadline (extended only on refresh, never on ordinary access) and derive absolute expiry as `createdAt + 90 d`. AuthGuard checks both. Downside: a later policy change alters existing sessions.
   - **Recommended:** add `UserSession.absoluteExpiresAt timestamptz NOT NULL` set at creation, with `expiresAt <= absoluteExpiresAt`; refresh sets `expiresAt = min(now + idle, absoluteExpiresAt)`. This pins the policy at session creation and makes AuthGuard checks explicit. Requires a future schema delta and migration when allowed.
8. **Cleanup:** approved Q-Identity-04 retention (30 days after original `expiresAt`) and the documented chain-atomic cleanup protocol. Not needed for the first issuance milestone beyond a design note; active tokens and active sessions are never deleted.

Open schema points for this flow: M1 hash/encoding confirmation; optional `absoluteExpiresAt`; the reviewed row-lock SQL; PostgreSQL concurrency verification is a required test before production (current session tests use controlled doubles only).

## 5. Browser authentication model

### 5.1 Actual topology and consequence

The documented deployment puts web at `https://xdealer.uz` and API at `https://api.xdealer.uz` — **different origins**. The API sets `credentials: false` in CORS and `AuthGuard` accepts only a Bearer header. The web app currently has no auth or API code. Today a browser could hold a Bearer token only in JS memory/localStorage, which the security requirements prohibit.

If the browser talks directly to the cross-site API with cookies, the consequences are concrete:
- Cookies must be `SameSite=None; Secure`, which forces `Access-Control-Allow-Credentials: true` and makes CORS origin allowlist correctness security-critical.
- Third-party cookie blocking (Safari ITP, Firefox, Telegram WebView variants) can silently break login/refresh.
- CSRF protection must be fully app-level (token + Origin) because the cookie is sent cross-site.
- Any XSS on the web origin is not needed to trigger credentialed requests; only CSRF controls apply.

### 5.2 Recommendation: same-origin BFF in `apps/web`

Put a thin Backend-for-Frontend in Next.js route handlers (App Router) on the web origin. The browser sees only `https://xdealer.uz`; the BFF calls the Nest API server-to-server over HTTPS with `Authorization: Bearer <access token>`.

| Concern | Decision |
|---|---|
| Token storage | Access and refresh tokens are held in **HttpOnly, Secure (production), `SameSite=Lax`, host-only** cookies set by the BFF. No tokens in `localStorage`, `sessionStorage`, JS-readable cookies, URL query, fragment or referrer. `Domain` is not set. |
| Cookie paths | Access cookie `Path=/`; refresh cookie `Path=/api/auth` (narrow path so it is sent only to BFF auth endpoints). Consider a BFF session cookie that is opaque to JS but still maps to server-held tokens; no new session store is selected (`ODR-A01`), so cookie-stored tokens are the pragmatic option. |
| Token exposure | API token responses are consumed only by the BFF. BFF responses to the browser contain user/profile data, never tokens. All auth responses use `Cache-Control: no-store`. |
| Refresh | BFF single-flight refresh on API 401; one in-flight refresh promise per process (and per user where practical). On refresh failure, clear cookies and return 401. Refresh cookie is never accepted from a cross-origin request. |
| CSRF | `SameSite=Lax` plus a strict `Origin`/`Referer` allowlist check on every state-changing BFF request AND a double-submit CSRF token: random per-browser value in a readable cookie plus `X-CSRF-Token` header (constant-time compare). Protect login, register, OTP verify, refresh, logout, logout-all, Telegram session and link. Reject missing/mismatched `Origin` for any POST/PATCH/PUT/DELETE. Fetch Metadata (`Sec-Fetch-Site`) is a secondary signal, not the only control. |
| Origin validation | BFF compares `Origin` to an explicit allowlist (`WEB_BASE_URL`, Mini App uses the same web origin). No wildcard. API CORS stays `credentials: false` because the browser never calls the API cross-origin. |
| Access check | Next middleware may use a non-authoritative cookie-presence hint only. Authorization remains in the Nest API. Server Components call the BFF/server-side API with the cookie; Client Components call BFF relative paths. |
| Logout | BFF clears both cookies and calls `POST /auth/logout` (or `/auth/logout-all`) through the API. If the access token is already expired, BFF tries one refresh first; if refresh fails, cookies are cleared locally. API revocation remains the source of truth. |
| Expiration | Access token 15 min; idle 30 days; absolute 90 days. When the API returns 401 or the session is revoked, BFF clears cookies and returns 401; UI redirects to login. |
| Security headers | API Helmet stays. Web needs CSP, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`. If Telegram embedding requires framing, add explicit `frame-ancestors` for Telegram origins; otherwise deny framing. |
| Non-browser clients | Continue to use `Authorization: Bearer` directly; CORS changes are not needed. The API login/refresh endpoints return tokens only over TLS to the caller; server-side BFF or API clients. |

If the owner rejects a BFF and requires direct API cookies, the design must switch to `SameSite=None; Secure`, enable CORS credentials with exact origins, add CSRF tokens and accept third-party-cookie breakage. That is documented as an alternative, not the recommendation.

---

## 6. Telegram authentication model

### 6.1 Current state

No Telegram bot or Mini App code exists. Planned components: a Telegram bot (grammY, separate process or module, notifications and webhook), the Mini App reusing the Next.js web app, and API verification. Q-04 (`requestContact` replacing SMS OTP) remains open. ADR-004 is Proposed and the Mini App is optional/deferred, but the verification design below removes the current security ambiguity and is ready when approved.

### 6.2 Trust-establishment flow

1. Mini App obtains `window.Telegram.WebApp.initData` (raw query-string payload) and sends it **once** in a JSON body to the same-origin BFF (`POST /api/telegram/session`), never in a URL query, never via `initDataUnsafe`.
2. BFF forwards it over HTTPS to `POST /telegram/session` on the API. The bot token stays in the backend; it is never sent to the browser.
3. API verifies the HMAC per Telegram's Mini App spec: `secret = HMAC_SHA256("WebAppData", bot_token)`; sorted `key=value` lines excluding `hash`; `expected = hex(HMAC_SHA256(secret, data_check))`; constant-time compare with `hash`. Parse the payload as `application/x-www-form-urlencoded` with duplicate-key rejection and a size cap; parse the `user` JSON **only after** hash verification. Reject missing/duplicate `hash`, malformed fields and non-JSON `user`.
4. Validate `auth_date` as an integer within `TELEGRAM_INITDATA_MAX_AGE_SECONDS` (300 proposed) and not more than 60 s in the future. Reject otherwise with 401 `TELEGRAM_INVALID_INIT_DATA`.
5. Replay: compute `sha256(initData)`. Insert an atomic marker with TTL 600 s; a second insert/seen hash is rejected (`TELEGRAM_INIT_DATA_REPLAY`; the code is documented but must be added to the catalog when approved). **Store choice:** Redis is not selected (`ODR-A01`). Recommended: PostgreSQL table `telegram_init_replay(payload_hash char(64) primary key, expires_at timestamptz not null)` with periodic bounded cleanup. An in-memory map is acceptable only for single-instance development/pilot and must be stated as a risk; production multi-instance requires the durable store. `initData` itself is never persisted or logged.
6. Resolve the verified numeric Telegram user id from `user.id` to `User.telegramId` where `deletedAt IS NULL`. Ignore frontend-supplied ids, names and phone numbers. Blocked/deleted users are rejected.
7. Linking policy (documented, not new): existing `telegramId` → log in. No linked user → return 409 `TELEGRAM_LINK_REQUIRED`; guest browsing remains possible. A signed-in phone-verified user links through `POST /users/me/telegram/link` with verified `initData`; `telegramId` already bound to another user → 409 `TELEGRAM_ALREADY_LINKED`. **Do not auto-create an account from Telegram and do not invent other linking rules.** Creation requires phone OTP (or the separate Q-04 decision).
8. Only after all checks: create `UserSession` with `authMethod: 'telegram'` and issue access/refresh credentials through the same AuthModule issuance service used by OTP login. The BFF sets the same HttpOnly cookies as web login.
9. Unlink or block: clear `telegramId` as appropriate, revoke all `auth_method='telegram'` sessions for the user and their refresh tokens in one transaction, write audit events when the catalog is approved. A changed `telegramId` must never leave an old Telegram session usable.
10. Rate-limit `/telegram/session` at the approved 20/min (`ODR-R04`), with the auth fail-closed policy (`ODR-R03`). Webhook endpoints use secret path + `X-Telegram-Bot-Api-Secret-Token` in constant time, are idempotent by `update_id` (durable store decision same as replay), reject unknown paths with 404, and cap body size.

Residual risk: a leaked bot token allows forged `initData`. Controls: backend-only storage, startup validation, BotFather `/revoke` + credential rotation runbook, revoking Telegram sessions after rotation, and monitoring rejects. Optionally verify Telegram's third-party Ed25519 `signature` field later; first-party HMAC is the required minimum.

---

## 7. Phone OTP and account lifecycle

No OTP table, service or SMS provider exists. The flow below is future work and requires the owner decisions in §11.

### 7.1 Phone normalization and ownership

- At API boundaries, accept only canonical E.164 `+998XXXXXXXXX` (or a single explicit rule such as `998XXXXXXXXX` → `+998...`; do not guess between `8`, `0` and `+998` prefixes). Reject everything else with 400. Trim, strip separators only if the owner approves, and store E.164 in `User.phone varchar(20)`. The active partial unique index (`deleted_at IS NULL`) enforces one active account per phone; blocked users remain unique. Q-Identity-03 already approves phone reuse after deletion with fresh OTP proof and no inheritance of memberships, roles, grants or sessions.

### 7.2 Request OTP (`POST /auth/register/start`, `/auth/login/start`, password-reset start)

1. Validate/normalize phone and purpose.
2. Apply rate limits per approved policy (`ODR-R04`: 5/min per phone, 20/min per IP; fail closed on limiter/storage failure per `ODR-R03`) plus the documented resend cooldown (60 s proposed) and hourly per-phone cap (5 proposed). These exact OTP policy values need owner confirmation.
3. Login/start is **always 202 with the same body and timing** whether or not the phone exists (no enumeration); SMS is sent only for existing active accounts. Registration start behaves consistently.
4. Generate a 6-digit CSPRNG code, store `code_hash` in `otp_codes`, return `202 {expiresIn, resendAfter}`. Do not return or log the code.
5. OTP hash: because a 6-digit code is low entropy, a plain SHA-256 of the database row is brute-forceable after a DB leak. Recommend keyed `HMAC-SHA256` with a server-side pepper (key id stored for rotation) over the OTP id, normalized phone, purpose and code, or Argon2id if performance allows offline attack resistance; verification must be constant-time. This is a technical recommendation, separate from M1 (refresh tokens have 256-bit entropy and use plain SHA-256).
6. Commit the OTP row, then call `SmsProvider`. Provider failure returns `DEPENDENCY_UNAVAILABLE`/503 without exposing internals; the stored OTP can be retried or invalidated by policy. Message text is localized, contains no account existence hint beyond the SMS itself, and no secrets in logs.

### 7.3 Verify OTP (`/auth/register/verify`, `/auth/login/verify`, password-reset verify)

- Look up the latest unconsumed row by normalized phone + purpose, verify `expires_at > now`, `attempts < max_attempts`, and hash in constant time. Count a failed attempt atomically before responding. Invalid/expired/too-many-attempts map to `AUTH_INVALID_OTP`, `AUTH_OTP_EXPIRED`, `AUTH_TOO_MANY_ATTEMPTS` (all already in the error catalog; the last is only for OTP attempt limits, not HTTP rate limits).
- Success consumes the OTP atomically (`UPDATE ... SET consumed_at = now() WHERE id = ? AND consumed_at IS NULL` returning one row is the success condition), preventing replay within the TTL. The OTP is bound to purpose and phone: a login OTP cannot complete registration for another phone.
- Login: resolve active user (not blocked/deleted), create a new `UserSession` with `authMethod: 'otp'`, issue access + refresh pair, update `lastLoginAt`. Return profile + memberships (no secrets).
- Registration: create a short-lived one-time registration credential (recommended opaque 32-byte random, SHA-256 hash stored in a future `auth_verification_tokens` table with purpose, phone, expiry; atomic consume; no session yet) and return it once. `/auth/register/complete` requires it plus `fullName`, `userType`, `preferredLanguage`; in one transaction consume the credential, create `User` (`status` supplied explicitly; the schema has no default) and issue a session + tokens. Company creation remains a separate onboarding step; do not create memberships here.
- Password reset (only if optional password login is kept): verify OTP, set new Argon2id `passwordHash`, revoke all sessions for the user, audit. Password login must be rate-limited per account and must not reveal account existence. Argon2id dependency is not installed and would need approval.

### 7.4 Account linking and limits

- Phone linking/change, Telegram linking and password setup are separate authenticated flows; do not infer linking from matching names or Telegram data.
- Abuse controls: per-phone and per-IP limits, resend cooldown, hourly cap, wrong-attempt lockout (15 min proposed), constant-time comparison, atomic single-use, no OTP in logs/errors/audit, no SMS to blocked users, no enumeration on request/verify endpoints beyond the documented error codes. Multi-instance production requires the approved distributed limiter and shared OTP/counter storage.
- A temporary lockout counter can be derived from `otp_codes` rows; a separate lockout table may be needed if a new OTP resets attempts. Decide at schema task.

### 7.5 Required storage and audit events

Future schema: `otp_codes` (phone, purpose, code_hash, key_id, attempts, expires_at, consumed_at, created_at; partial unique on active phone+purpose; index expiry), `auth_verification_tokens` (or equivalent single-use registration/reset token store), optional lockout state and Telegram replay table. Audit events to approve: OTP requested (phone masked by existing redaction), OTP verified, OTP failed/rate-limited, registration completed, login success/failure, logout, logout-all, session revoked, refresh reuse detected, Telegram link/unlink/replay rejected, password changed/reset, 2FA enrolled/verified/recovery used, user blocked/deleted. `AuditService` can write these in the same transaction for state-changing events; failed-login records need a separate non-transactional write or system actor. **No event name or payload is invented as approved; the catalog needs owner sign-off.**

---

## 8. Prisma schema compatibility analysis

### 8.1 Implementable with the current schema (no schema change)

| Capability | Support and caveat |
|---|---|
| Access-token verification + session check | `UserSession`, `User`, `revokedAt`, `expiresAt` suffice. Add claim validation in code (no schema). |
| Logout / logout-all / revoke owned session | Already implemented; no change needed. |
| Issuance of session + refresh token pair | `UserSession` and `RefreshToken` suffice; must supply `lastSeenAt` explicitly (no default) and `authMethod`. |
| Refresh rotation, reuse revocation, family=session | `RefreshToken.revokedAt`, nullable unique `replacedBy`, unique `tokenHash`, composite FK `(sessionId, userId)` and indexes support the protocol. `tokenHash varchar(64)` fits SHA-256 hex once M1 is approved; `replacedBy` distinguishes consumed vs revoked-only tokens without a new column. |
| 30-day idle / 90-day absolute product policy | Workable by treating `UserSession.expiresAt` as idle expiry and deriving absolute from `createdAt + 90 d`, checked in AuthGuard. A stored `absoluteExpiresAt` is recommended so policy changes do not retroactively alter sessions. |
| Phone uniqueness / reuse after deletion | Active partial unique index and soft-delete fields exist; application must set `status='deleted'` and `deletedAt` together and reject deleted rows. |
| Telegram identity lookup/linking | `User.telegramId` unique nullable supports one-to-one binding. Session origin recorded by `authMethod='telegram'`. Revoke-on-unlink is supported by existing session revocation query (may need an authMethod filter extension). |
| Audit writes | `AuditLog` supports the fields; needs approved action names, entity types and payloads. |
| Authorization and two guards | Already implemented; token claim additions are code-only. |
| Refresh-token retention cleanup | `expiresAt` index exists; cleanup job is future code and needs the approved chain-atomic locking protocol (raw SQL). |

### 8.2 Not implementable without schema/service additions

| Gap | Consequence |
|---|---|
| No `otp_codes` table | OTP request/verify cannot be implemented. |
| No single-use verification/registration token store | Three-step registration (start → verify → complete) cannot be made atomic and replay-safe. A signed JWT alone would need a `jti` store or short TTL acceptance; recommend a DB table. |
| No durable replay store for `initData` | Replay protection cannot work across restarts/instances (Redis deferred). Recommend a PostgreSQL replay table; in-memory only for single-instance dev/pilot with explicit risk. |
| No per-session absolute expiry | Workaround above exists; stored column is cleaner and recommended. |
| No 2FA storage or session assurance | Q-Identity-09 cannot be enforced server-side. Needs method decision (TOTP recommended) plus schema for credentials/recovery codes and token/session assurance (`auth_time`, `amr`/`acr` if needed). |
| No password-hashing dependency | `passwordHash` exists but Argon2id is not installed; password login/reset blocked until dependency approval. |
| No distributed rate-limit or OTP counter store | Approved multi-instance requirement; limiter implementation and storage selection are unresolved. |
| No refresh-token row-lock helper | Prisma query API lacks `FOR UPDATE`; reviewed parameterized SQL (or an equivalent atomic update pattern) is required and must be allowed by the implementation task. |
| `UserSession.lastSeenAt` no default | Inserts must set it explicitly; no schema change needed. |
| `User.status` no default | Registration/login code must write `active` explicitly; schema default remains an open gate item. |

### 8.3 Required future schema change proposal (do not implement)

1. **Confirm M1:** `refresh_tokens.token_hash varchar(64)` = SHA-256 lowercase hex of canonical base64url token; no schema change if approved, otherwise adjust column type/length in the same migration decision.
2. **`UserSession.absoluteExpiresAt timestamptz NOT NULL`** with `CHECK (expiresAt <= absoluteExpiresAt)`; backfill `createdAt + 90 days` for existing rows if any (none in production yet). Recommended. Update AuthGuard and rotation to check both values.
3. **`otp_codes` model:** `id uuid pk`, `phone varchar(20)`, `purpose varchar(32)`, `code_hash varchar(64)`, `key_id varchar(32)`, `attempts smallint not null default 0`, `expires_at timestamptz`, `consumed_at timestamptz?`, `created_at timestamptz default now()`, partial unique active row per `(phone, purpose)` where `consumed_at IS NULL`, index on `expires_at`. Written only by AuthModule; retention cleanup after consumption/expiry (owner Q-06/legal retention still open). Requires owner schema-scope approval; `otp_codes` was explicitly outside the 14-model scope.
4. **`auth_verification_tokens` model:** `id`, `phone`, `purpose`, `token_hash varchar(64) unique`, `expires_at`, `consumed_at?`, `created_at`; atomic single-use. Alternative: reuse `otp_codes` with a token hash column, but a dedicated table is cleaner. Needs owner approval.
5. **`telegram_init_replay` model:** `payload_hash char(64) pk`, `expires_at timestamptz not null`, index on `expires_at`; cleanup job. Needs owner approval.
6. **2FA delta (Q-Identity-09):** deferred until method choice; likely `User` MFA flag, hashed TOTP secret, hashed single-use recovery codes, enrollment state, audit events, and access-token/session assurance. Do not design columns before the method decision; only record the gap.
7. **Rate-limit/counter storage:** if PostgreSQL is chosen instead of a future shared store, a counters table with expiry becomes a schema proposal; selection is an open technical/owner decision (`ODR-R02`).
8. Existing custom SQL items (CHECKs, partial indexes, privileges for `audit_logs`, chain cleanup protocol) remain required at migration stage; DB Freeze and Initial Migrations remain NO-GO.

## 9. Security threat analysis

| Threat | Attack path | Controls in this design | Residual / open |
|---|---|---|---|
| Forged access token / algorithm confusion | `alg: none`, HS256 signed with public key, RS/ES confusion, embedded `jwk`, `jku`/`x5u` SSRF | Pinned EdDSA; keyring selected by `kid` with alg binding; maintained JOSE library; reject embedded key headers, `crit`, wrong `typ`; local keys only | Verifier must be implemented and tested; production stays fail-closed until Q-19 approval. |
| Token theft / replay | Stolen access token used within 15 min | Short TTL, TLS, HttpOnly cookies, session DB check per request, immediate revocation | Access token remains bearer for its short life; no per-request JTI denylist (accepted). |
| Key compromise | Signing key leaked | Short TTL, old-key retention window, `kid` rotation, revoke affected sessions, runbook, secret store with access control | Cannot revoke stateless tokens individually beyond session revocation; monitoring/alert channel (O-2) open. |
| Issuer/audience confusion | Token from another service or for another audience accepted | Exact configured `iss`, single-string `aud`, client allowlist, `typ: at+jwt`; no Host-derived issuer | Values must be fixed by owner and added to config. |
| Refresh theft and reuse | Stolen refresh token replayed after legitimate rotation | Hash storage, one-time rotation, `replacedBy` reuse detection, whole-session revocation, atomic session→token locking, single-flight BFF refresh | Strict rotation can log out on legitimate parallel refresh; client/BFF discipline required. PostgreSQL concurrency tests needed. |
| Concurrent refresh race | Two requests consume one token; fork session family | Row locks in fixed order, unique `tokenHash`/`replacedBy`, conditional updates | Needs reviewed SQL and real PostgreSQL tests (currently doubles only). |
| Logout/revocation race | Rotation commits after logout; new token belongs to revoked session | Same session-token lock order; rotation verifies active session inside tx; AuthGuard rejects revoked session | Verified only with doubles until PostgreSQL test phase. |
| CSRF | Cross-site page makes state-changing request with cookies | Same-origin BFF, SameSite=Lax, Origin allowlist, double-submit token for all mutations and auth actions | If direct API cookies chosen: SameSite=None requires full token+Origin protection. |
| XSS / token exfiltration | Script reads tokens | HttpOnly cookies; no tokens in JS storage, URLs or responses to browser; CSP | XSS on web origin can still perform actions through BFF; CSP/header work required in web. |
| Cookie misconfiguration | Missing Secure/HttpOnly/SameSite/Domain/Prefix | Host-only cookies, Secure in production, explicit paths, `Cache-Control: no-store` | Cross-site deployment breaks third-party cookies; BFF avoids it. |
| Telegram forged identity / client-provided user id | Frontend sends `initDataUnsafe` or a chosen Telegram id | Server HMAC over raw `initData` only; parse `user` after verification; reject unsupported fields; never trust `initDataUnsafe` | Bot token compromise remains highest-impact Telegram risk. |
| Telegram replay | Captured `initData` reused in 300 s window | `auth_date` freshness ± skew, atomic hash marker TTL 600 s | Durable store not selected; in-memory fails multi-instance. Replay error code not yet in catalog. |
| Bot token leak | Token in frontend/log/commit | Backend-only secret, never in JS/logs/Git, rotation runbook, revoke Telegram sessions on rotation | Monitoring alert channel open. |
| OTP brute force | Guess 6-digit code within TTL | Max attempts, constant-time compare, short TTL, rate limits, lockout | Exact TTL/attempt/lockout policy needs approval; multi-instance counter store open. |
| SMS bombing / enumeration | Repeated start calls; response timing reveals account existence | Per-phone and per-IP limits, resend cooldown, hourly cap, identical 202 for login/start, fail-closed auth limiter | Limiter not implemented; SMS provider unselected (Q-04); trusted proxy config missing. |
| OTP database leak | Read `otp_codes` and brute-force 6 digits offline | Keyed HMAC/Argon2id recommendation instead of bare SHA-256; key rotation | Key management not designed yet; depends on approval. |
| Phone reuse account takeover | Deleted phone re-registered; inherit old data | Active partial unique index, fresh OTP proof, revoke old sessions/credentials, no membership/grant inheritance (Q-Identity-03) | Deletion flow to be implemented. |
| Password storage | Leaked password hashes | Argon2id (proposed), no plaintext logging, reset via OTP, revoke all sessions on change | Dependency and password scope not yet approved. |
| Insider / grant abuse | Grant escalation, self-grant | Existing provider and guard; Q-Identity-07, Q-Identity-08 and Q-17/Q-18 open items | Moderator conflict guard and platform-role self-grant rule not implemented. |
| Audit tampering / leakage | Editing logs or storing secrets in before/after | Append-only rules, redaction service, transaction coupling | Approved event names/payloads missing; DB INSERT-only role pending migration; auth events not written today. |
| Secret leakage in logs/errors | Token, OTP, `initData`, bot token, key material | Single 401 envelope, no secret logging, existing redaction, no token in URLs | Verifier/issuer must never log inputs; review logging config when adding. |
| Clock skew / expiry errors | Wrong node time accepts expired or rejects fresh tokens | Single bounded skew constant, injected trusted clock, max lifetime check | Guard currently has zero skew and no clock injection into verifier; implement consistently. |
| DoS / rate-limit bypass | Flood auth endpoints, spoof `X-Forwarded-For` | Approved rate limits, trusted-proxy conditions (ODR-R06), single-instance pilot | No limiter, no trust proxy, no `Retry-After`; distributed limiter mandatory before multi-instance. |
| Session fixation / stale privilege | Reuse old session after privilege change | New session on login; current guard rejects revoked/expired session; revoke-all triggers for role change/password/Telegram unlink | Triggers not yet wired into services beyond logout/session revocation. |
| 2FA bypass | Super Admin without second factor | Q-Identity-09 requires server-side mandatory 2FA in production | No method, schema or enforcement; production Super Admin remains blocked. |
| Misconfiguration | Dev key in production, empty keyring, wrong issuer | Startup validation, fail-closed when verifier/keyring missing, separate environment secrets | Config keys and validation not implemented yet. |
| Malformed persistence data | Corrupt rows from older/parallel code | Provider and guard fail closed; ownership predicates; composite FK | Existing tests use controlled doubles; PostgreSQL constraints unverified. |

---

## 10. Owner decision register

Statuses: **Recommended** means proposal only; **Approved** items are cited from the existing register. Nothing in this section is an approval.

| Decision | Recommended option | Security rationale | Alternatives / trade-offs | Affected code / schema / modules | Can implementation proceed without approval? |
|---|---|---|---|---|---|
| **Q-19 access-token contract** | EdDSA/Ed25519, `typ: at+jwt`, strict allowlist, exact `iss`/`aud`, required claims `iss, aud, sub, sid, client_id, iat, exp, jti` (+ optional `auth_time`), `kid` local keyring, 15-min TTL, 60 s skew, max lifetime check, `jose` dependency, key rotation/retention. Concrete issuer/audience/client ids and key storage mechanism need sign-off. | Asymmetric short-lived tokens with pinned algorithm and local keyring avoid shared HMAC secrets and algorithm confusion; session DB check makes revocation immediate. | HS256 shared secret is simpler but every verifier holds signing ability; RS256 is viable but larger keys; longer TTL increases exposure; JTI denylist requires shared state (`ODR-A01`). | `apps/api/src/auth/access-token-verifier.ts`, `auth.guard.ts`, new keyring/verifier and issuance service, `AuthModule`, config schema, docs, tests; new `jose` dependency. | **No** for verifier/issuance; current fail-closed behavior stays. Guard claim-shape hardening can be prepared but must ship with the approved contract. |
| **M1 refresh-token hash and encoding** | SHA-256 lowercase hex over canonical 32-byte base64url token; `varchar(64)`; no salt/pepper. | 256-bit random token needs no slow KDF; deterministic digest supports indexed lookup; hex fits existing column. | HMAC-SHA256 adds key management; base64url digest is shorter (43 chars) but changes assumed encoding; Argon2 makes lookup impractical. | `apps/api/src/auth` refresh service/repository, `RefreshToken.tokenHash`, docs, tests. | **No** for token storage/issuance; existing revocation is independent and can remain. |
| **Browser cookie and CSRF policy** | Same-origin Next.js BFF; HttpOnly/Secure/SameSite=Lax host-only cookies; access `Path=/`, refresh `Path=/api/auth`; double-submit CSRF token plus Origin allowlist; no tokens in JS/localStorage/URL; CORS stays `credentials:false`; Bearer for non-browser clients. | Avoids third-party cookie blocking and cross-site CSRF surface; tokens stay out of JS. | Direct API cookies need `SameSite=None`, CORS credentials, strict origin/CSRF and accept ITP breakage; BFF adds a Next deployment component and refresh single-flight complexity. | `apps/web` route handlers/middleware/components, `apps/api` auth endpoints response/CORS docs, `ENVIRONMENT_VARIABLES.md`, `SECURITY_ARCHITECTURE.md`. | **No** for cookie transport/BFF contract; API Bearer flow can continue. |
| **OTP provider and delivery** | Keep `SmsProvider` interface; owner selects Uzbek aggregator (Q-04 open). No provider chosen here. Login/start opaque 202; no `requestContact` substitution until Q-04 decided. | Provider abstraction avoids lock-in; opaque responses prevent enumeration. | Eskiz/Playmobile/other differ in price/delivery/API; Telegram `requestContact` reduces cost but needs verified live testing and breaks web parity. | Future AuthModule/SMS adapter, config keys `SMS_*`, `docs/integrations/SMS.md`, tests with mock provider. | **No** for real delivery; interface and test double can be prepared only after OTP policy approval. |
| **OTP TTL and attempt policy** | 6-digit code, 5-min TTL, 5 wrong attempts, 60 s resend cooldown, 5 sends/hour per phone, 15-min lockout, single-use, purpose-bound, max 20/min IP + 5/min phone (approved `ODR-R04`), fail-closed auth limiting. | Bounds brute force and SMS abuse; documented defaults exist as `[PROPOSED]`. | Shorter TTL hurts UX; more attempts increase guessing window; longer cooldown reduces abuse but frustrates resend. Exact hourly cap/lockout duration need confirmation. | `otp_codes`, AuthService/controller, rate limiter, config keys, audit catalog, tests. | **No** for OTP implementation until TTL/attempt/lockout values are accepted (current values are proposals). |
| **Session inactivity and absolute lifetime** | 30-day inactivity, 90-day absolute; strict single-use rotation, no grace window; idle extends only on refresh; recommend stored `UserSession.absoluteExpiresAt`. | Bounds stolen-refresh lifetime; strict rotation catches reuse. | Shorter limits increase re-login; grace window reduces false reuse logouts but weakens detection; deriving absolute from `createdAt` avoids a column but changes existing sessions if policy changes. | `UserSession`, `RefreshToken` rotation service, AuthGuard, config, tests. | **No** for the policy values; current session revocation remains. |
| **Telegram identity linking** | Verify raw `initData` server-side; linked `telegramId` logs in; unlinked returns `TELEGRAM_LINK_REQUIRED`; explicit link by signed-in phone-verified user; conflict `TELEGRAM_ALREADY_LINKED`; no auto-creation; `requestContact` open (Q-04); revoke Telegram sessions on unlink/block; durable PostgreSQL replay table recommended. | Prevents forged/replayed identity and silent account takeover/linking. | In-memory replay store is simpler but fails multi-instance/restart; auto-creating accounts lowers friction but invents identity policy and bypasses phone ownership; Q-04 could add Mini App contact proof later. | Future TelegramModule, AuthModule issuance/public service, `User.telegramId`, replay table, config `TELEGRAM_*`, audit names, tests. | **No** for linking/session creation contract; verifier design can be reviewed now. |
| **Audit event catalog** | Approve names, actor types, entity types and payload fields for the events listed in §7.5; write via `AuditService.record(tx, …)` in the same transaction; redact phone/OTP/tokens/initData; failed-login records need a defined non-transactional path. | Makes security events reviewable and prevents secret leakage. | Reusing generic action names avoids approvals but loses queryability; broad payloads increase leakage risk. | `apps/api/src/audit/*`, AuthModule, future Telegram/OTP modules, docs, tests. | **No** for auth audit writes; existing AuditService behavior stays unchanged. |
| **Q-Identity-09 2FA method and recovery** | TOTP (RFC 6238) with hashed secret, single-use hashed recovery codes, server-side enforcement, step-up/login flow, audit; production Super Admin without enrolled 2FA cannot use privileges. | TOTP is offline-capable, widely supported and avoids SMS costs; recovery codes need single-use handling. | WebAuthn/passkeys are stronger phishing resistance but need product/device decisions; SMS 2FA inherits SIM-swap/SMS risks; email not available as primary identity. Exact method is a technical/product decision under the approved requirement. | `User`/new MFA tables, AuthGuard/issuance claims (`auth_time`/assurance), login flow, audit, admin UI, tests. | **No** for 2FA implementation; production Super Admin remains blocked. |
| **New: key management and issuer/audience values** | Production Ed25519 signing key in secret store/mounted file, separate per environment; active `kid`; public keyring configured; recommended `iss https://api.xdealer.uz`, `aud xdealer-api`, client ids `xdealer-web`/`xdealer-telegram`. | Prevents key leakage in Git/env and cross-service token confusion. | Env-embedded private key is simpler but leaks in process inspection/CI; file mount is standard; external KMS option is stronger but adds infrastructure. | Config schema, deployment/secrets runbook, verifier/issuer, `ENVIRONMENT_VARIABLES.md`. | **No** for production verification; values can be confirmed in this decision. |
| **New: phone normalization input rule** | Accept canonical E.164 `+998XXXXXXXXX` only (optionally accept `998XXXXXXXXX` with one explicit conversion); reject other prefixes; store E.164. | Prevents duplicate accounts and ambiguous local-number mapping. | Accepting `8`/`0` local prefixes is friendlier but ambiguous and can create duplicate identities. | DTO validation, OTP/User services, docs, tests. | **No** for OTP/registration; recommend approval with OTP policy. |
| **New: durable replay and rate-limit storage** | PostgreSQL-backed replay table; rate limiter shared store choice still open per `ODR-R02` (PostgreSQL counters or other) before multi-instance production; single-instance pilot in-memory accepted only for pilot. | Prevents replay bypass and inconsistent limits across instances. | Redis was deferred by `ODR-A01`; in-memory fails restarts/multi-instance; PostgreSQL counters add DB load. | Telegram replay table, limiter module, deployment/infra, config, tests. | **No** for production multi-instance; pilot scope can use documented single-instance behavior. |
| **New: refresh concurrency policy** | Strict rotation with no grace window; BFF single-flight refresh; concurrent reuse revokes session. | Strongest reuse detection; simplifies threat model. | Small grace window improves flaky-network UX but allows brief replay; requires additional state. | Refresh service, BFF, tests, docs. | **No** for rotation implementation; confirm with owner. |

---

## 11. Consolidated implementation plan

Execute as **one coherent milestone** in phases after the listed decisions. Each phase ends with tests and gate checks; no phase re-opens DB Freeze or invents audit/permission names.

| Phase | Scope | Deliverables | Entry / exit conditions |
|---|---|---|---|
| **0. Decisions and gates** | Approve Q-19, M1, browser/CSRF, OTP policy/provider, session lifetimes, Telegram linking/replay, audit catalog, key management values, phone normalization, Q-Identity-09 method if in scope. | Updated owner register entries; no code. | Entry: owner review of §10. Exit: named approvals; DB migration permission still separately required. |
| **1. Identity schema and config foundation** | Apply only approved schema delta (M1 confirm, `absoluteExpiresAt` recommended, `otp_codes`, verification tokens, Telegram replay, indexes/checks) via approved migration process; add validated env keys for issuer/audience/TTL/skew/kid/key files; dependency approval for `jose` (and `argon2` only if password flow included). | Migration + custom SQL reviewed; config module updates; `.env.example` reserved→implemented updates; fail-fast keyring validation. | Entry: Database Freeze/Initial Migration permission + schema approvals. Exit: migration replay/shadow verified; startup fails closed on missing/invalid keys. |
| **2. Access-token verifier and issuance service** | Implement EdDSA verifier (keyring, strict headers/claims, skew, max lifetime), extend claims/guard checks, issuance service creating sessions and token pairs, keyloader with dev/prod separation, startup checks. | Verifier/keyring/issuance code, updated `AccessTokenVerifier` contract and `AuthGuard`, unit and HTTP tests (forged, none/alg confusion, unknown kid, wrong typ/iss/aud, expired/future, max TTL, revoked session, blocked user), no secrets in logs. | Entry: Q-19 + key config. Exit: verifier tests and module wiring pass; protected routes work only with valid keys; existing security tests preserved. |
| **3. Refresh rotation, reuse detection and session lifetimes** | Implement refresh endpoint/service with canonical token validation, SHA-256 hash, session→token row locks, rotation, strict reuse revocation, idle/absolute enforcement in AuthGuard, logout integration, cleanup job skeleton per Q-Identity-04. | Refresh service/repository, endpoints `POST /auth/refresh`, revised session logic, tests including concurrency/reuse/rollback with real PostgreSQL when permitted. | Entry: M1 + session policy + lock SQL approval. Exit: PostgreSQL integration tests prove atomic rotation, reuse revokes family, logout races, expiry boundaries; no plaintext token in DB/logs/responses. |
| **4. OTP and account lifecycle** | `SmsProvider` interface + selected adapter, OTP request/verify with hashing, atomic consume, purpose binding, rate limits/resend/attempt lockout, registration complete with single-use token, login, optional password reset; audit events in transactions. | OTP tables/repos/service/controller, limiter integration, error codes already in catalog, tests for expiry, attempts, resend, single-use, enumeration parity, provider failure, concurrency. | Entry: OTP decisions/provider, limiter/trusted-proxy implementation. Exit: full OTP flow tests; no OTP in logs/audit; provider mock and sandbox tests pass. |
| **5. Browser BFF and admin/security controls for web** | Implement Next route handlers for auth/refresh/logout/CSRF, cookie flags/paths, server-side API client, 401 refresh single-flight and clear-cookie behavior, CSP/security headers, login/registration UI per product scope, mini-app bootstrap detection. | BFF routes, cookie/CSRF utilities, web tests/build, updated frontend/architecture docs, E2E-lite checks for cookie flags and CSRF rejection. | Entry: browser policy approval, API issuance endpoints complete. Exit: browser receives only HttpOnly cookies; mutations reject bad Origin/CSRF; tokens absent from JS storage/URLs; logout/expiry works. |
| **6. Telegram authentication** | `TelegramModule` independent verifier (`initData` HMAC, format, freshness, replay store), `POST /telegram/session` (BFF-proxied), linking endpoints, bot process/grammY and webhook only when Telegram MVP scope proceeds, revoke Telegram sessions on unlink/block, rate limit, audit. | Telegram verifier/service/controller, replay table/cleanup, bot process skeleton, tests for signature/tamper/stale/replay/conflict/linking/revocation, secret redaction. | Entry: Telegram linking policy and replay store approval; optional Mini App scope decision (ADR-004). Exit: valid linked user gets session; malformed/stale/replayed/unknown rejected; token never in frontend; session revoke on unlink tested. |
| **7. Hardening, observability and production gates** | Implement rate limiter per `ODR-R01`…`R07` (pilot in-process then shared before multi-instance), trusted proxy conditions, `Retry-After`, monitoring/alerts, key rotation/compromise runbooks, audit/catalog verification, IDOR/security regression suite, backup/restore, load tests. | Limiter/guard, proxy config, monitoring, runbooks, security tests, gate report. | Entry: all prior phases + O-2 alert channel decided. Exit: production readiness checklist §13 fully true; no critical security findings. |
| **8. Super Admin 2FA (Q-Identity-09)** | If included in this milestone or a named follow-up: TOTP/recovery enrollment, server-side enforcement for Super Admin, step-up/`auth_time`/assurance, recovery audit, admin UI. | MFA schema/services, login enforcement, recovery, tests. | Entry: method/enrollment/recovery design approval. Exit: production Super Admin without MFA cannot use privileges; recovery audited. Must complete before production Super Admin use. |

---

## 12. Definition of production readiness

Production identity is ready only when **all** of the following are true and evidenced:

1. **Decisions approved:** Q-19, M1, browser cookie/CSRF, OTP provider and policy, session lifetimes, Telegram linking/replay, audit event catalog, key management values, phone normalization, and Q-Identity-09 2FA method are recorded as approved. No production secret or policy remains a default/proposal.
2. **Schema and migrations:** approved Identity schema and migrations are applied through the reviewed Prisma/custom-SQL process; Database Freeze and Initial Migrations gates are formally cleared; partial indexes, CHECKs, audit privileges and refresh cleanup locking are verified on real PostgreSQL; Prisma production safety gate is closed.
3. **Access tokens:** production Ed25519 signing key is in a secret store/mounted file, separate per environment, with active `kid` and retained verification keys; keyring/issuer/audience come from validated config; production fails closed if missing or malformed; verifier enforces alg/typ/kid/iss/aud/claims/TTL/skew; keys never appear in Git, logs, responses or client bundles.
4. **Sessions and refresh:** session creation, 15-min access TTL, 30-day idle/90-day absolute policy, one-time refresh rotation, reuse detection → whole-session revocation, session revocation on logout/unlink/block/password change, and refresh retention cleanup are implemented and proven with real PostgreSQL concurrency/race tests; no plaintext refresh tokens or OTP/initData in storage or logs; revoked/expired sessions rejected immediately.
5. **Browser security:** web uses the approved BFF model (or approved cross-site alternative); cookies are HttpOnly, Secure in production, explicit SameSite/paths/host-only; CSRF token + Origin allowlist enforced on all state-changing/auth endpoints; no tokens in localStorage/sessionStorage/JS-readable cookies/URLs; CSP and security headers set; access/refresh expiration and logout behavior verified in a browser; CORS remains least-privilege.
6. **OTP and Telegram:** selected SMS provider delivers reliably with fallback/outage handling; OTP TTL, attempts, resend, lockout, single-use, purpose binding, phone normalization and enumeration-safe responses verified; Telegram `initData` HMAC, freshness, replay store, linking policy, conflict handling and unlink/block revocation verified; bot token only in backend secret store with rotation runbook; Telegram endpoints rate-limited and logged without `initData`.
7. **Abuse controls:** approved rate limits are enforced at edge/API with failure policy, trusted-proxy conditions satisfied on the real topology, `Retry-After` sent, distributed limiting in place before multi-instance production, and monitoring/alerts active for auth failures, rate-limit spikes, reuse detection, key/config errors and provider outages.
8. **Audit and privacy:** approved auth/security audit events are written in the correct transaction with redaction; audit immutability/privileges are enforced at DB; no secrets/PII/OTP/tokens/initData appear in logs, errors, details, metrics or audit; error envelope stays normalized (401 `AUTH_INVALID_TOKEN`, 403 `AUTH_FORBIDDEN`, 429 `RATE_LIMITED`, etc.).
9. **Authorization invariants preserved:** `AuthGuard` before `PermissionsGuard`; fail-closed default; no trusted client roles/permissions/company headers; company scope only from validated server-side context; cross-company, inactive membership, revoked/expired grants denied; self-only session revocation; no token/permission claims in access tokens.
10. **2FA:** Q-Identity-09 enforced server-side for production Super Admin accounts; no Super Admin can use privileges without enrolled 2FA; recovery is safe and audited.
11. **Operational readiness:** documented key rotation and compromise runbook; secret rotation procedure; backup/restore and incident response; dependency and security scans; full quality gates (typecheck, lint, unit/integration/contract tests, boundary checks, migrations replay); no known critical/high security findings.

Current state against this definition: items 1–10 are **not met**; only the fail-closed guard/authorization foundation and self-only revocation exist (tested with doubles). Production readiness is **NO-GO**.

---

## 13. Remaining infrastructure requirements

| Requirement | Why / where | Status |
|---|---|---|
| Secret store or mounted secret files for Ed25519 private keys (per environment) | Signing/verification, rotation, compromise response | Not selected; files/secret store recommendation in §3 |
| PostgreSQL migration workflow permission, shadow DB, reviewed custom SQL | `otp_codes`, verification tokens, replay table, `absoluteExpiresAt`, existing CHECKs/indexes, audit privileges | **NO-GO** currently |
| Shared/durable storage for replay markers and rate limits | Telegram replay, OTP/API rate limiting, multi-instance production | Redis deferred (`ODR-A01`); PostgreSQL/other choice open (`ODR-R02`) |
| SMS provider account, credentials and delivery monitoring | OTP registration/login/password reset | Provider unselected (Q-04) |
| Nginx/edge configuration and trusted-proxy topology | Rate limiting layers, `X-Forwarded-For` safety, HTTPS/HSTS | No limiter/trust-proxy config exists |
| Alert channel / monitoring backend | Security alerts, key/rotation errors, provider outages, reuse spikes | O-2 open; no Sentry/metrics implementation |
| Telegram bot process hosting and webhook registration | Notifications and future Mini App session endpoint | Bot not implemented; grammY not installed |
| Web BFF deployment/routing and CSP configuration | Cookie/CSRF model, Next.js route handlers | Web has no auth code or BFF |
| Dependency approvals | `jose` for JOSE; `argon2` only if password flow approved; possibly a limiter library or in-house limiter | No new dependency added |
| Clock synchronization (NTP) and bounded skew monitoring | Token/session expiry correctness | Deployment requirement; not configured in repo |
| CI security gates | Secret scanning, dependency audit, key/config validation tests, integration tests with PostgreSQL | Existing CI workflow preserved; test DB setup not approved |
| Backup/restore and incident response for identity tables and keys | Recovery after compromise/outage | Docs only; no operational setup |
| 2FA/method infrastructure | Q-Identity-09 | Not designed/implemented |

---

## 14. Bottom line

The current repository has a solid fail-closed authorization and session-revocation foundation, but no identity issuance. Adopt EdDSA access tokens with strict JOSE validation and a local keyring, SHA-256-hashed opaque refresh tokens bound to `UserSession` with atomic rotation and reuse revocation, a same-origin Next.js BFF with HttpOnly cookies and double-submit CSRF, server-verified Telegram `initData` with durable replay protection and explicit linking, and a future OTP lifecycle with hashed, single-use, rate-limited codes. Keep one permission resolver, no role/permission claims in tokens, and preserve the existing ownership and database rules. Implementation must wait for the decisions in §10 and the schema/migration permissions; until then, the production verifier stays fail-closed.
