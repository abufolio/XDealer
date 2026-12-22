# Identity Operational Readiness Review

- **Status:** Architecture review. Documentation only. No source code, schema, migration, SQL, Docker or dependency change.
- **Subject:** Operational readiness of XDealer identity: access-token keys, refresh-token rotation and reuse detection, rate limiting, PostgreSQL follow-ups, and integration-test evidence.
- **Source of truth:** `docs/architecture-review/OWNER_DECISION_REGISTER.md` (ODR-R01..R07, Q-Identity-01..09), `docs/architecture-review/RATE_LIMITING_OWNER_DECISION_PROPOSAL.md`, `docs/architecture-review/TRUSTED_PROXY_DEPLOYMENT_PREREQUISITES.md`, `docs/architecture-review/IDENTITY_PLATFORM_ARCHITECTURE.md`, `docs/backend/AUTHENTICATION.md`, `docs/backend/SECURITY_ARCHITECTURE.md`, `docs/backend/IDENTITY_KEY_MANAGEMENT_RUNBOOK.md`, `apps/api/src/auth/refresh-token.pg.test.ts`.
- **Database Freeze:** NO-GO. Initial Migrations: NO-GO. These statuses do not change.

## 1. Purpose and scope

This document records what is approved, what is implemented, what is verified by tests, and what still blocks production for identity. It separates approved policy from recommendations that need owner approval. It does not implement anything.

## 2. Approved policy versus recommendations

| Item | Status | Value or note |
|---|---|---|
| Access-token algorithm | Approved | Ed25519 |
| Access-token maximum lifetime | Approved | 900 s |
| Clock skew | Approved | 60 s |
| Mandatory `kid` | Approved | Every token |
| Trusted keyring only | Approved | Verifier uses `jose` |
| Refresh-token format | Approved | Opaque, 32 random bytes, base64url, 43 chars |
| Refresh-token rotation | Approved | Single-use, successor issued on refresh |
| Reuse detection | Approved | Strict: revoke session family on reuse |
| Refresh-token idle expiry | Approved | 30 days |
| Session absolute expiry | Approved | 90 days |
| Concurrency control | Approved | Atomic compare-and-swap |
| Rate limiting general policy | Approved | ODR-R01..R07 |
| Trusted-proxy readiness | Approved status | NO-GO (ODR-R06) |
| Old public-key retention window | Recommendation | 24 h margin over the 960 s minimum |
| Connection-pool sizing | Open | No approved formula |
| Cleanup-job schedule | Open | Not implemented |
| Distributed rate limiter | Open | Before multi-instance production (ODR-R02) |
| Alert channel | Open | Sentry not selected (O-2) |

## 3. Access-token key management

See `docs/backend/IDENTITY_KEY_MANAGEMENT_RUNBOOK.md` for the full procedure. Summary:

- Minimum old-public-key retention is `900 + 60 = 960 s`.
- Recommended operational margin: 24 h for deployment propagation and safety. This is a recommendation, not approved policy.
- Normal rotation keeps the old public key trusted until the retention window passes.
- Emergency rotation removes the compromised public key immediately and forces re-authentication.
- Access tokens are stateless; there is no per-token revocation.

## 4. Refresh-token operational behavior

### 4.1 Rotation and reuse detection

- Each refresh token is single-use. A successful refresh issues a new refresh token and invalidates the presented one.
- Reuse detection is strict. If a revoked or already-consumed token is presented again, the system revokes the session and all active refresh tokens in that family.
- The family covers the original session. Revocation is not limited to one token.
- Reuse detection is not weakened by this milestone. The approved M1 policy stands.

### 4.2 Consequence of concurrent duplicate refresh requests

- Two requests that present the same refresh token race on the database row.
- Atomic compare-and-swap ensures only one request succeeds.
- The losing request receives an authentication failure.
- The winning request receives a new refresh token. That successor is then revoked when reuse detection triggers on the duplicate presentation.
- After the race, the session is revoked and no active refresh tokens remain for it. The client must re-authenticate.

### 4.3 Why clients need single-flight refresh

- A client that fires two refresh calls at once (for example from two tabs or a retry) causes one to fail and then revokes the session.
- Clients must serialize refresh attempts: one in-flight refresh per session, with other callers awaiting its result.
- Retries must not replay a consumed token. A retry must use the latest issued token or restart authentication.

### 4.4 Session revocation consequences

- Revoking a session invalidates all refresh tokens bound to it.
- Active access tokens remain valid until expiry, because they are stateless. Key removal is the only way to shorten their life.
- `logout` revokes the current session.
- `logout-all` revokes every session for the user.

### 4.5 Safe handling of refresh-token responses

- Treat the refresh token as a secret. Store it in secure, non-extractable storage on the client.
- Never log the token value. Redact it in all logs, traces and error reports.
- Transmit only over TLS.
- Do not put the token in URLs, query strings or analytics payloads.
- Clear the token on logout, logout-all and on any authentication failure.

### 4.6 Logging and redaction requirements

- Log event type, user identifier, session identifier, client identifier, timestamp and outcome.
- Never log token values, private keys, passwords or file paths that contain secrets.
- Log reuse-detection events at warning level with enough context to investigate, but without token material.
- Failed refresh operations must be observable (Section 6.6).

### 4.7 Expected behavior after logout and logout-all

- After `logout`: the current session and its refresh tokens are revoked. Other sessions remain valid.
- After `logout-all`: every session for the user is revoked. All refresh tokens for the user are revoked.
- Access tokens already issued remain valid until expiry.
- A revoked refresh token presented later triggers reuse detection and confirms revocation.

## 5. Rate-limiting readiness

### 5.1 Approved policy (ODR-R01..R07)

- ODR-R01: pilot uses in-process limiter plus Nginx edge limits, single instance.
- ODR-R02: distributed limiting is required before multi-instance production. PostgreSQL or edge. Redis only through a separate decision.
- ODR-R03: failure policy is fail-closed for auth and import, fail-open for catalog, edge for contact events.
- ODR-R04: approved limits listed below.
- ODR-R05: Nginx handles general per-IP limits; the application handles identity-aware limits. No duplicate limits at both layers.
- ODR-R06: trusted-proxy readiness is NO-GO.
- ODR-R07: 429 responses include `Retry-After` in seconds and error code `RATE_LIMITED`. No `X-RateLimit-*` headers in MVP.

### 5.2 Approved limits (ODR-R04)

| Route | Limit | Key |
|---|---|---|
| `/auth/*` | 5 per minute | phone |
| `/auth/*` | 20 per minute | IP |
| `/search` | 60 per minute | IP |
| `POST /companies/:companyId/offers/:offerId/contact` | 30 per minute | Authenticated user (current); anonymous/IP fallback is not applicable because the route requires authentication |
| `/dealer/import/excel` | 5 per hour | company |
| `/telegram/session` | 20 per minute | IP |
| `/admin/*` | 300 per minute | user |

Note: the 5 per minute per phone limit applies only where a phone number is available before authentication (login and registration). It does not apply to `/auth/refresh`, which accepts an opaque refresh token rather than a phone number (see §5.3 and §5.4).

### 5.3 Which limits apply to authentication routes

- All `/auth/*` routes share the `/auth/*` limits: 5 per minute per phone and 20 per minute per IP.
- Login and registration have a phone number available before authentication, so both limits can apply.
- `/auth/refresh` is different: it accepts an opaque refresh token in the request body (see `docs/backend/AUTHENTICATION.md` §4), not a phone number. The caller has no access token yet, and no phone number is available to key on. Therefore the 5 per minute per phone limit cannot be applied to `/auth/refresh` by phone key; it is not applicable to this route in its current form.
- The 20 per minute per IP limit for `/auth/*` is the only approved limit that can cover `/auth/refresh` by key (IP), subject to trusted-proxy readiness (ODR-R06).
- There is no separate approved limit for any single auth route.
- Route-matcher behavior (whether an implemented limiter matches `/auth/refresh` under the `/auth/*` pattern) is unverified: no limiter is implemented yet, and no matcher has been tested against the actual routes.

### 5.4 Does `/auth/refresh` have an explicitly approved limit?

- No distinct approved limit exists for `/auth/refresh`. Only the 20 per minute per IP limit can apply (see §5.3). The 5 per minute per phone limit does not apply, because `/auth/refresh` accepts an opaque refresh token, not a phone number.
- The IP-based coverage depends on trusted-proxy readiness (ODR-R06), which is NO-GO. Until ODR-R06 is satisfied, the client IP cannot be trusted.
- There is no distinct approved limit for refresh. Adding one would require owner approval.
- Note: the refresh endpoint is especially sensitive to duplicate limits. Any future limit must avoid duplicating the `/auth/*` IP limit.

### 5.5 Which limits depend on trusted client IP

- `/auth/*` 20 per minute per IP.
- `/search` 60 per minute per IP.
- `/telegram/session` 20 per minute per IP.
- Contact initiation requires authentication, so it has no active anonymous IP fallback. Per-IP application enforcement would still depend on ODR-R06 and is not implemented.
- Nginx edge general per-IP limits.

These depend on a trustworthy client IP. Under ODR-R06, trusted-proxy readiness is NO-GO, so IP-based limits cannot be trusted when the API sits behind an unverified proxy.

### 5.6 Which application-level limits apply after identity resolution

- `/auth/*` 5 per minute per phone (after phone is known).
- `POST /companies/:companyId/offers/:offerId/contact` 30 per minute per user (after authentication).
- `/dealer/import/excel` 5 per hour per company (after company resolution).
- `/admin/*` 300 per minute per user (after authentication).

These keys are derived from resolved identity, not from the client IP. They do not depend on trusted-proxy readiness.

### 5.7 Infrastructure and owner decisions still needed

- Deployment topology: single instance versus multi-instance. Determines whether distributed limiting is needed (ODR-R02).
- Trusted-proxy CIDR list and verification (ODR-R06). Currently NO-GO.
- Nginx configuration and Compose or host-level wiring. Not present in the repository.
- Alert channel selection. Sentry is open (O-2).
- Multi-instance distributed limiter selection and storage (PostgreSQL or edge).
- `@nestjs/throttler` compatibility with the approved 429 contract and `Retry-After` in seconds.
- Health endpoint protection and monitoring.
- IPv6 prefix handling for IP-based limits.
- HMAC phone key management for phone-based rate-limit keys.
- Multi-instance session and refresh-token consistency.

### 5.8 Gaps and risks

- No rate limiter is implemented in application code today.
- IP-based limits are unsafe behind an untrusted proxy. Do not trust arbitrary `X-Forwarded-For` headers.
- `/auth/refresh` has no dedicated approved limit; it shares the general auth limit. This may be too coarse or too tight and needs owner review.
- Duplicate limits must be avoided: if Nginx applies a per-IP limit and the application also applies one for the same key, only one should remain.

## 6. PostgreSQL operational follow-ups

### 6.1 Connection-pool sizing

- The pg integration tests use three independent Prisma clients, each configured with `Pool max: 4`. That is a configured capacity of up to 12 connections (3 clients x 4). This is a configured maximum, not a measurement of connections actually opened; the suite does not report observed connection usage.
- Production pool size must account for API instances, background jobs, and the cleanup job.
- No approved formula exists. Size from measured concurrency and database capacity, then document the chosen value.
- Keep headroom for cleanup jobs and monitoring queries.

### 6.2 Refresh-token cleanup and retention

- Q-Identity-04 defines retention of 30 days after the original `expiresAt`.
- Cleanup must remove expired refresh tokens and revoked tokens past retention.
- Chain-atomic cleanup is required: clean a whole token family consistently.
- Not implemented. No cleanup job exists yet.

### 6.3 Cleanup-job transaction and lock ordering

- Follow the same lock ordering as rotation: session row first, then refresh-token rows.
- Use short transactions. Avoid holding locks across external calls.
- Document lock order in the cleanup job before implementation.

### 6.4 Deadlock detection and monitoring

- PostgreSQL detects deadlocks and aborts one transaction. The application must handle the error.
- Monitor `pg_locks`, lock wait time, and deadlock counts.
- Set `lock_timeout` and `statement_timeout` to prevent indefinite waits.
- Deadlock freedom is not claimed. The integration tests do not prove it.

### 6.5 Retry policy for transient PostgreSQL failures

- No approved retry policy exists.
- Recommended: retry only clearly transient errors (connection loss, serialization failure, deadlock) with bounded backoff and a small attempt count.
- Do not retry non-transient errors such as constraint violations or authentication failures.
- Idempotency of refresh is limited; retries must not replay a consumed token.

### 6.6 Observability for failed refresh operations

- Emit structured logs for failed refresh: reason, session id, client id, timestamp. No token values.
- Track metrics: refresh success and failure counts, reuse-detection events, latency, database errors.
- Alert on spikes in reuse detection and on database error rates.
- Alert channel selection is open (O-2).

## 7. Integration-test evidence review

Source: `apps/api/src/auth/refresh-token.pg.test.ts`.

### 7.1 Test setup facts

- Three independent Prisma clients: `prisma`, `prismaA`, `prismaB`.
- Each client is configured with a connection pool maximum of 4 connections. Configured capacity is up to 12 connections in total (3 clients x 4). This is a configured maximum; the suite does not measure or claim that 12 connections were actually opened.
- Transaction isolation level: READ COMMITTED, as configured by Prisma transactions.
- Synchronization uses `Promise.allSettled` barriers for competing operations.
- Repetition counts:
  - 20 iterations for concurrent refresh races.
  - 10 iterations for refresh versus logout races.
  - 5 iterations for refresh versus logout-all races.
- `TRUNCATE` resets state between test cases. No production database is used.

### 7.2 What the tests verify

- Only one of two concurrent refreshes succeeds; the other fails.
- After the race, the session is revoked and active refresh tokens count is 0.
- The successor issued by the winning refresh is also revoked once reuse detection triggers. In other words, the winning concurrent refresh response is invalidated after reuse detection.
- Reuse of a revoked token revokes the session family.
- Rollback on failure leaves token state unchanged.
- Expired tokens and expired sessions are rejected.
- Ownership and session binding are enforced.
- Multi-session independence: revoking one session does not affect another.
- Races between refresh and logout, and between refresh and logout-all, resolve safely.

### 7.3 What remains unverified

- Deadlock freedom under heavier contention or larger pools.
- Connection-pool exhaustion behavior.
- Multi-instance or network-partition scenarios.
- Cleanup job correctness, because no cleanup job exists.
- Performance and latency under production load.
- True simultaneous database contention beyond two clients sharing one database.

## 8. Outstanding production blockers and dependencies

1. Database Freeze and Initial Migrations remain NO-GO. No schema or migration work may proceed.
2. Trusted-proxy readiness NO-GO (ODR-R06). IP-based rate limits cannot be trusted.
3. Distributed rate limiter not implemented (ODR-R02). Required before multi-instance production.
4. Alert channel not selected (O-2, Sentry open).
5. Nginx configuration and deployment wiring not present.
6. Refresh-token cleanup job not implemented (Q-Identity-04).
7. Connection-pool sizing not approved.
8. Deadlock and retry policy not approved.
9. Old public-key retention window is a recommendation, not approved policy.
10. Access-token key storage and rotation procedure needs operational rehearsal.
11. Multi-instance session and refresh consistency not verified.

## 9. Separation of approved policy and recommendations

Approved policy (do not change without owner approval):

- Ed25519, 900 s maximum lifetime, 60 s skew, mandatory `kid`, trusted keyring only.
- Opaque rotating refresh tokens, strict reuse detection, 30-day idle, 90-day absolute, atomic compare-and-swap.
- ODR-R01..R07 rate-limiting policy.
- ODR-R06 trusted-proxy NO-GO.
- Q-Identity retention and cleanup semantics as approved.

Recommendations requiring future owner approval:

- 24-hour old public-key retention margin.
- Connection-pool size and formula.
- Cleanup-job schedule and locking details.
- Retry policy for transient PostgreSQL failures.
- Distributed limiter technology choice.
- Trusted-proxy topology and CIDR.
- Alert channel.
- Any new rate limit for `/auth/refresh` beyond the general `/auth/*` limit.

## 10. Confirmation

This milestone is documentation only. No source code, Prisma schema, migration, SQL, database resource, Docker operation, dependency or lockfile was changed. No OTP, Telegram, BFF, cookies, 2FA, audit events, rate limiting or schema change was implemented. Database Freeze and Initial Migrations remain NO-GO.
