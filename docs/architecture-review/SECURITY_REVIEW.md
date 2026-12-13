# Security Review

Scope: authentication, authorization, tenant isolation, IDOR, Telegram authentication, session management, rate
limiting, input validation, file uploads, secrets, logging and audit of the XDealer documentation. Findings reference
[REVIEW_REPORT.md](REVIEW_REPORT.md).

Threat context `[FROM_TZ §9.2, §14.6, §17.3]`: a B2B catalog in which dealer prices and contact data are the
commercially sensitive assets, and in which any store account must never see another company's private data.

## 1. Assessment summary

| Control area | Documentation state | Verdict |
|---|---|---|
| Authentication (OTP, JWT, refresh rotation) | Correct model, concrete lifetimes | Pass |
| Authorization (RBAC + object scope) | Correct two-layer model | Pass with one wording contradiction (AR-05) |
| Company isolation | Enforced by design; needs one composite FK + tests | Pass after AR-01 AR-02 |
| IDOR | UUIDs + 404 + scoped repositories | Pass, but the `X-Company-Id` contradiction must be removed |
| Telegram authentication | Verification described; replay, linking, revocation incomplete | Fail → remediated (AR-06) |
| Session management | Rotation and reuse detection present; session expiry absent | Fail → remediated |
| Rate limiting | Documented per endpoint group | Pass with undefined storage semantics |
| Input validation | DTO validation, bounds, enum checks | Pass |
| File upload security | MIME/size, random keys; AV scan "proposed" | Pass with explicit residual risk |
| Secrets management | Env/secret store, no `.env` commits | Pass |
| Logging policy | No secrets/PII/tokens/initData | Pass; needs an enforcement artifact |
| Audit logging | Append-only, actor + entity + before/after | Pass; redaction list missing (AR-16) |
| Privacy / legal | Explicitly open | Open (owner/legal) |

## 2. Authentication

### 2.1 Phone OTP `[FROM_TZ §9.1]`

Documented and sound:

- 6-digit code, hashed at rest, TTL 5 min `[PROPOSED]`; attempt cap; resend cooldown and hourly cap per phone **and**
  per IP (`[FROM_TZ §9.2]` requires protection against SMS abuse).
- Registration is a three-step flow with a short-lived registration token, which prevents "verify OTP then sit on an
  unauthenticated session".

Gaps found and remediated:

1. **No constant-time comparison statement** for OTP hash verification. A hash lookup by `(phone, code_hash)` is
   constant-time by construction; comparing a hash string with `==` is not. Added: compare using
   `crypto.timingSafeEqual` after hashing both sides.
2. **No explicit single-use rule.** `consumed_at` exists in the schema but no document says the code is invalidated
   atomically on success. Added: `UPDATE otp_codes SET consumed_at=now() WHERE id=$1 AND consumed_at IS NULL`
   returning 1 row is the success condition — this makes replay within the TTL impossible.
3. **Account enumeration** on `POST /auth/login/start`: the documentation offers two contradictory options
   (404 for unknown phone, or opaque success). Resolved: **always 202, identical body and timing**, and an SMS is
   sent only for existing users. Marked `[PROPOSED]` because it changes the documented contract.
4. **No OTP binding to purpose.** `otp_codes.purpose` exists; a login OTP must not be usable to complete
   registration for another phone. Added as an explicit predicate in verification.

### 2.2 Password (optional) `[ASSUMPTION]`

- Argon2id, no plaintext logging, reset via OTP. Correct.
- Added: password login must be rate-limited per account (not only per IP) and must not reveal whether the account
  exists; failed attempts feed the same lockout counter as OTP.

### 2.3 JWT

| Property | Value | Review |
|---|---|---|
| Access token | 15 min `[PROPOSED]`, httpOnly + Secure + SameSite=Lax cookie | Correct |
| Claims | `sub`, `sid`, `iat`, `exp`, `iss` — no company list | Correct, and important: a stale company list in a token is a privilege-retention bug |
| Refresh | 30 days, hashed in DB, rotated per use, reuse revokes the family | Correct |
| Revocation | `revoked_at` + `replaced_by` | Correct |
| Algorithm | Not stated | **Gap**: pin `alg` (HS256 with a ≥256-bit secret, or RS256/EdDSA), reject `none`, validate `iss`/`aud` |

### 2.4 Session model (AR-06)

`user_sessions` is the session record; `refresh_tokens.session_id` ties tokens to it. Two defects:

1. `user_sessions` had **no `expires_at` and no `revoked_at`**, so a "session" could not be expired or terminated
   independently of its refresh tokens. A logout-all therefore had to guess.
2. `telegram_init boolean` recorded *that* a session came from Telegram but could not express the authentication
   method, and its name implied that Telegram authentication data was stored.

Remediation:

```
user_sessions(
  id uuid PK,
  user_id uuid FK,
  auth_method enum(otp, password, telegram),
  user_agent varchar(255),
  ip_hash varchar(64),
  created_at timestamptz,
  last_seen_at timestamptz,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz NULL
)
```

- Access token carries `sid`; a request is rejected if the session is revoked or expired, even if the access token is
  still cryptographically valid. This makes logout immediate for the API surface that checks it.
- `expires_at` = refresh lifetime (30 days), extended on rotation.
- Sessions are listed/revocable per user (`GET /auth/sessions`, `DELETE /auth/sessions/:id`), which the API already
  documented but the schema could not support.
- Never store the raw refresh token, the raw access token, or any Telegram payload in this table.

## 3. Authorization

### 3.1 Model

Two layers, correctly described: RBAC permission check, then object-level scope check, then a scoped query. The
critical property — **the query itself cannot return foreign rows** — is stated in AUTHORIZATION §4 and must be
enforced in repositories, not in controllers.

### 3.2 The `X-Company-Id` contradiction (AR-05)

Three documents, three rules. This is the kind of ambiguity that produces a vulnerability, because the "convenient"
reading is the insecure one.

Resolved normative rule (now in `backend/AUTHORIZATION.md`, referenced from the other two):

> `X-Company-Id` is a **membership selector**, not an authorization source.
> 1. The user must have an active `company_members` row for the requested company. If not → `404` for a
>    company-owned resource, `403` when the route itself is company-scoped and the user has no membership at all.
> 2. If the header is absent and the user has exactly one active membership, that membership is used.
> 3. If the header is absent and the user has several memberships, company-scoped routes return
>    `400 COMPANY_CONTEXT_REQUIRED`; they never guess.
> 4. `company_id` is never read from a request body or a query string for a scoped write.
> 5. The resolved `companyId` is what repositories receive; no raw header value ever reaches a query.

### 3.3 Role and permission storage (AR-08)

- Platform roles in `user_roles`; company roles in `company_members.role_id`. The split resolves TZ §7 vs §3.1
  correctly and should be kept.
- `roles.scope` prevents cross-scope assignment, enforced in the service (a DB CHECK cannot span tables).
- **Missing:** per-user grants, required by TZ §3.1 ("moderator cannot change tariff/payment settings **unless
  separately permitted**"). Resolution: `user_permissions` table, resolution order *user grant → role permissions →
  deny*, grant actions audited, and a hard rule that a company-scoped grant can never contain a `:`-permission
  reserved for platform roles (`settings:manage`, `role:manage`, `user:manage`, `plan:manage`,
  `analytics:platform`, `audit:read`).

### 3.4 Privilege boundaries

| Boundary | Rule | Test |
|---|---|---|
| Store → dealer data | Store has no dealer permissions; dealer routes require a dealer company membership | 403 |
| Dealer A → Dealer B | Any foreign offer/company id returns 404 | IDOR suite |
| Operator → owner actions | `dealer:update`, `dealer:staff_manage`, `subscription:manage` are owner-only | 403 |
| Moderator → plans/payments | Denied unless explicitly granted `plan:manage` | 403, then 200 after grant (audited) |
| Admin → super admin | `settings:manage`, `role:manage` reserved | 403 |
| Any role → another tenant's branch | Composite FK + membership check | DB error / 404 |

Gap found: the permission matrix grants `store:update` to Admin and Super Admin but not to Moderator, while
`ADMIN_ENDPOINTS` has no store-management route. Not a vulnerability, but an unused permission; noted as LOW.

## 4. Company isolation and IDOR

### 4.1 Isolation invariants

1. Every company-owned row has a `company_id` (directly, or via its parent). Reviewed: after AR-02, every such table
   has one.
2. No public endpoint returns rows whose company is not `verified` (dealer) — the predicate is on `companies`.
3. Foreign identifiers return `404`, not `403`, for **resource** routes (`/dealer/offers/:id`), because 403 confirms
   existence. For **route-class** violations (a store calling `/dealer/*`), `403` is correct and leaks nothing.
   The two documents previously mixed these; now separated.
4. IDs are UUIDv7 (time-ordered for index locality, non-enumerable in practice) `[PROPOSED]`. UUIDv4 was the
   documented option; both are acceptable, v7 is preferred for insert locality. This is a storage decision, not a
   security control — never rely on unguessability alone.

### 4.2 IDOR test protocol

For every route with a path parameter, the suite must:

1. Create two tenants A and B with separate users and at least one offer each.
2. Authenticate as A, call the route with B's id.
3. Expect `404` (resource route) or `403` (route-class violation), and assert **no body fields** of B's object appear
   in the response.
4. Repeat with `X-Company-Id: B` while authenticated as A → `403/404`, never data.
5. Repeat with a body `companyId: B` on create → ignored, and the row is created under A.

This is cheap to automate and is the single highest-value security test for this product.

## 5. Telegram authentication

### 5.1 Verification algorithm (exact)

```
secret_key   = HMAC_SHA256(key = "WebAppData", message = bot_token)
data_check   = all received fields except `hash`, sorted by key, formatted "k=v", joined with "\n"
expected     = hex(HMAC_SHA256(key = secret_key, message = data_check))
valid        = timingSafeEqual(expected, received_hash)
```

Rules:

- Compare in constant time.
- Parse `user` as JSON **after** the signature is valid; never trust a frontend-supplied `user.id`.
- Require `auth_date`; reject if `now - auth_date > TELEGRAM_INITDATA_MAX_AGE_SECONDS` (300) or if
  `auth_date > now + 60` (clock skew / forged future timestamp).
- Reject if `hash` is absent or the payload is not `application/x-www-form-urlencoded`-shaped.
- `[OPEN_QUESTION]` Whether `signature` (Ed25519, third-party validation) should also be checked — not needed for
  first-party bot validation, documented as such.

### 5.2 Replay (AR-06)

`auth_date` freshness alone permits replay **inside** the 5-minute window, and an attacker who obtains the string
(e.g. from a compromised device, a shared log, a support screenshot) can reuse it.

Mitigation:

- A short-lived set-if-absent marker on `sha256(initData)`, e.g. key `tg:init:<hash>` with a 600 s TTL; a second use within the window is rejected with
  `TELEGRAM_INIT_DATA_REPLAY`. This is safe because the Mini App sends `initData` exactly once at bootstrap.
- Bind the issued session to the verified `telegram_id`; a session created by `telegram` auth is invalid if the
  user's `telegram_id` changes (unlink + relink).
- Do not include the `initData` in any URL, referrer or error message.

### 5.3 Account linking

| Case | Behavior |
|---|---|
| `telegram_id` already linked to a user | Log in, issue session |
| Not linked, user has no XDealer account | Guest browsing; registration requires phone OTP (or the `requestContact` decision) |
| Not linked, but an authenticated phone-verified user requests link | Link, audit, notify |
| `telegram_id` already linked to **another** user | `409 TELEGRAM_ALREADY_LINKED` — never re-link silently |
| Unlink | Revoke all `auth_method='telegram'` sessions for that user, clear `telegram_id`, audit |

The probability of a Telegram account takeover through the bot is the main residual risk if the bot token leaks; the
token is therefore backend-only and rotatable (BotFather `/revoke`), with a documented rotation procedure.

### 5.4 Webhook

- Secret path segment **and** `X-Telegram-Bot-Api-Secret-Token` header, both compared in constant time.
- Idempotent by `update_id` (unique insert or a short-lived marker; store not selected); a duplicate update is acknowledged and skipped.
- Unknown path → `404`, no processing, no body.
- `[PROPOSED]` Max body size limit (Telegram updates are small); reject larger.

## 6. Session management

| Requirement | State |
|---|---|
| Session record per login | Yes |
| Hashed IP, user agent | Yes; IP hashed with a rotating salt `[PROPOSED]` to reduce linkability |
| Absolute lifetime | Added (`expires_at`) |
| Idle timeout | `[PROPOSED]` 30 days for refresh, 15 min access; admin 8 hours idle |
| Revoke one session | `DELETE /auth/sessions/:id`, self-only |
| Revoke all | On password change, unlink Telegram, user block, role removal |
| Session fixation | New session id on privilege change (login, company switch is not a privilege change) |
| Concurrent sessions | Allowed; listed; limit `[PROPOSED]` 10, oldest evicted |
| Cookie scope | `httpOnly`, `Secure`, `SameSite=Lax`, `Path=/`; `Domain` not set (host-only) |
| CSRF | SameSite + same-origin API + `Origin` check; double-submit token for state-changing admin forms `[PROPOSED]` |

## 7. Rate limiting

| Surface | Documented | Review note |
|---|---|---|
Values and failure policy are now owner-approved (`ODR-R01`…`ODR-R07`, 2026-12-13). The table below records that
status. No value in it is enforced yet: no limiter, guard or edge rule exists.

| Surface | Approved limit | Review note |
|---|---|---|
| `/auth/*` | 5/min per phone + 20/min per IP (`ODR-R04`) | Approved value. A global per-IP ceiling and per-phone backoff stay open |
| `/search` | 60/min per IP (`ODR-R04`) | Approved value. Caps on expensive queries stay a separate requirement |
| `/contact-events` | 30/min (`ODR-R04`) | Approved value. Dedupe of identical (actor, dealer, channel) within 60 s stays separate |
| `/dealer/import/excel` | 5/hour (`ODR-R04`) | Approved value. One concurrent import per company stays separate |
| `/telegram/session` | 20/min (`ODR-R04`) | Approved value. The replay cache stays separate |
| `/admin/*` | 300/min (`ODR-R04`) | Approved value. Earlier gap closed by decision, not by implementation |
| Webhook | not approved | Telegram webhook limit policy stays open (`ODR-R04` open items) |

Storage and topology: no counter store is selected (`ODR-A01` is preserved). The MVP pilot runs one API instance with
in-process counters, which are lost on restart — an accepted pilot limit (`ODR-R01`). Distributed limiting is mandatory
before multi-instance production; the technology is chosen later and **Redis is not mandatory** (`ODR-R02`).

Failure policy (`ODR-R03`): **closed** for auth/OTP and Excel import, **open** for catalog and search, and
contact-events relies on the edge limit in the pilot. "Fail open with an alert" is not stated, because no alert channel
is selected. The window and algorithm are not approved: fixed window, sliding window and token bucket all stay open.

Enforcement: not implemented. The `429` envelope and `RATE_LIMITED` code exist; `Retry-After` is not sent and CORS does
not expose it (`ODR-R07`). The gaps in this section stay open until runtime work and tests exist.

## 8. Input validation

- `class-validator` DTOs, unknown fields rejected (whitelist + forbidNonWhitelisted), which also blocks mass
  assignment of `companyId`, `status`, `role`.
- Server-side computed fields are never accepted from the client: `price` is accepted, `normalized_price` is not;
  `status` is not a client field on create.
- Numeric bounds: `price > 0`, `min_order_qty > 0`, `pack_quantity > 0`, `limit ≤ 100`, string lengths bounded.
- Enum fields validated against the DB enum, not against a duplicated literal list.
- Barcode validated as digits with a length whitelist (8, 12, 13, 14); check-digit validation `[PROPOSED]` because
  internally printed codes exist in FMCG and strict check digits would reject valid business data.
- Excel import is untrusted input: formula injection is a real risk when the platform later exports dealer data.
  Rule: prefix cells starting with `= + - @` on export, and never evaluate formulas on import (parse values only).
  This was missing from the documentation.

## 9. File upload security

| Control | State |
|---|---|
| Type allowlist | Images: `image/jpeg`, `image/png`, `image/webp`; import: `.xlsx` only |
| Size limit | 5 MB image, 10 MB import `[PROPOSED]` |
| Magic-byte verification | Not documented → added (MIME from the client is not trusted) |
| Storage key | Random UUID + extension; never the user's filename |
| Serving | Images via signed/public CDN path; imports never publicly readable |
| Path traversal | Not possible with generated keys; original filename stored only as metadata |
| AV scan | `[PROPOSED]` hook; residual risk accepted for MVP with size/type limits and no execution path |
| XLSX parsing | Streaming parser, no macros, no external links, row/column caps (10 000 rows) |
| Image re-encoding | `[PROPOSED]` strip EXIF (GPS) on upload — privacy |

## 10. Secrets management

| Secret | Rule |
|---|---|
| JWT signing key | ≥ 256-bit random, env/secret store, rotation procedure with overlapping `kid` |
| Bot token | Backend only; never in the frontend bundle, never in a Mini App URL |
| DB / S3 / (cache if selected) | Env or instance role; least privilege |
| SMS / payment keys | Env; separate per environment |
| `.env` | Never committed; `.env.example` with placeholders; CI secret scanning |
| Logs / errors | No secret may appear in Sentry breadcrumbs; `beforeSend` scrubber |

Implementation status (2026-12-13, Task 02.18): the review-time finding that an arbitrary exception message could reach
an error response is closed in the current runtime. 4xx text comes from the server-managed message catalog; a thrown
exception message and a secret are not returned to the client (`ODR-E03`, `ODR-E04`). Response `details` carry only a
field path and a stable rule name. The policy above is unchanged.

## 11. Logging policy

Must never be logged: passwords, OTP codes, access/refresh tokens, `initData` (raw or URL-encoded), bot token,
payment provider keys, full phone numbers in application logs, full `Authorization` headers.

May be logged: request id, route, status, latency, user id (UUID), company id, hashed IP, error code.

Enforcement artifact (missing before this review): a shared `redact()` used by the logger and by Sentry
`beforeSend`, with a unit test that feeds a payload containing each forbidden key and asserts the output contains
none of them. Documentation alone does not enforce this.

Implementation status (2026-12-13, verified in the repository): `apps/api/src/logging/redaction.ts` provides the shared
`redact()` helper, and `apps/api/src/logging/redaction.test.ts` covers it; the logger also applies a pino `redact` layer
(`apps/api/src/logging/logger.ts`). The helper removes structured fields by key name and applies string patterns.
Limitation: a secret that appears in an unexpected free-text form outside these keys and patterns is not guaranteed to
be removed. The requirement above is unchanged; this note records what exists today, not full coverage of every secret
pattern.

## 12. Audit logging

Coverage is defined in [DATABASE_REVIEW.md](DATABASE_REVIEW.md) §11.2. Security-relevant points:

- Audit rows are written in the same transaction as the mutation, so an action cannot exist without its record.
- `actor_user_id` is nullable only for system actions, which must carry `actor_type='system'` (added).
- `before`/`after` are redacted (list in §11).
- Audit read access requires `audit:read`; reading is itself audited at a coarse level `[PROPOSED]` (volume
  trade-off).
- No update/delete path is exposed; the application role has `INSERT` only on `audit_logs` `[PROPOSED]` — a real
  database-level guarantee rather than a convention.

## 13. Residual risks

| Risk | Severity | Status |
|---|---|---|
| Bot token leak → impersonation of any Telegram user | High | Mitigated by backend-only storage, rotation procedure; cannot be eliminated |
| SMS provider compromise / SIM swap | Medium | OTP only, no OTP-only account recovery for admins; monitoring |
| Price scraping by competitors | Medium | Rate limits are approved policy but not enforced yet, no bulk export for guests, contact data behind auth; partial mitigation at best |
| Malicious dealer uploads (XLSX) | Medium | Streaming parser, caps, no formula execution, AV hook proposed |
| Insider moderator abuse | Medium | Audit + permission separation; conflict-of-interest policy `[OPEN_QUESTION]` |
| Counter-store outage disabling rate limits (if a shared store is selected) | Medium | Fail-closed for auth, fail-open for catalog (`ODR-R03`, 2026-12-13); no limiter and no alert channel exist yet |
| Legal non-compliance (data retention, ads) | High | `[OPEN_QUESTION]`, requires legal review, not an engineering decision |

## 14. Verdict

The security architecture is **fundamentally sound**: correct token model, correct two-layer authorization, correct
insistence that the backend owns identity. The review found one contradiction that could become an IDOR (AR-05), one
incomplete authentication path (AR-06), one missing authorization primitive (AR-08), and several enforcement gaps that
were described as policy but had no artifact.

All of them are now documented with a testable criterion. None requires a new service or a change to the TZ.

Rate limiting is the one policy area that moved past documentation: the owner approved `ODR-R01`…`ODR-R07` on
2026-12-13. That approval does not close any finding above. The limiter, the `Retry-After` header and the trusted-proxy
controls are not implemented, so every rate-limit statement here stays approved policy, not verified behavior.
The remaining security work before implementation is: accept the `X-Company-Id` rule, add `user_permissions`, and
write the IDOR + Telegram test suites described here.
