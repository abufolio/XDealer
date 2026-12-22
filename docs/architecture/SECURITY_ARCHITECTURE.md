# Security Architecture

Security is not an add-on. This document defines the model, the threats and the required mitigations.
Cross-company data leakage and IDOR are the highest-priority risks for XDealer.

## 1. Threat model (STRIDE-oriented)

| Threat | Example against XDealer | Mitigation |
|---|---|---|
| Spoofing | Forged JWT or fake Telegram identity | Signed JWT, refresh rotation, initData HMAC verification |
| Tampering | Dealer changes another dealer's price | Object-level authorization + audit |
| Repudiation | Admin denies an action | Append-only `audit_logs` with actor/IP |
| Information disclosure | Store reads another company's offers | Company-scoped repositories, 404 for foreign IDs |
| Denial of service | OTP/resend/search flooding | Rate limits, WAF. The counter store is not selected; distributed limiting is required before multi-instance production. |
| Elevation of privilege | Store account calls dealer endpoints | Permission guard + role checks per company |
| Enumeration | Guessing dealer/product UUIDs | UUIDv4/v7, pagination limits, scoped queries |

## 2. Authentication

### JWT

- Access token: short-lived (e.g. 15 min) `[PROPOSED]`, signed with strong secret/keys.
- Refresh token: stored hashed in `refresh_tokens`, rotated on every use, reuse detection revokes the family.
- Tokens carry `sub` (user id) and `sid` (session id); **not** a trusted company list. Company context is
  resolved from `company_members` on each request `[ARCHITECTURE_DECISION]`.
- Access token delivered in an httpOnly, Secure, SameSite cookie for web/Mini App `[PROPOSED]`; mobile/API
  clients use `Authorization: Bearer` (API_CONVENTIONS). The implemented AuthGuard accepts only the Bearer
  header; cookie transport remains proposed and unimplemented.
- **Implemented foundation (Production Security Integration):** global fail-closed `AuthGuard`, frozen
  `{ userId, sessionId }` principal, session revocation/expiry and active-user checks, 401 `AUTH_INVALID_TOKEN`,
  and a pluggable `ACCESS_TOKEN_VERIFIER`. Cryptographic verification, token issuance, refresh, OTP and login
  endpoints remain blocked on the missing access-token contract (Q-19: algorithm, keys/rotation, `iss`/`aud`,
  final TTL). No production verifier is registered, so protected routes fail closed until that decision is made.

### OTP

- 6 digits, TTL 5 minutes `[PROPOSED]`.
- Resend cooldown and hourly cap per phone and per IP.
- Max wrong attempts (e.g. 5) → temporary block.
- OTP stored hashed, never in plaintext.
- SMS provider abstracted behind `SmsProvider` interface; provider choice `[OPEN_QUESTION]`.

### Telegram

- Verify `initData` HMAC-SHA256 with the bot token per Telegram docs:
  `secret = HMAC_SHA256("WebAppData", bot_token)`, then HMAC over the sorted data-check-string, compared in constant
  time.
- Require a fresh `auth_date` (≤ 300 s, not more than 60 s in the future).
- Reject a replayed payload within the freshness window with an atomic set-if-absent marker on `sha256(initData)` for 600 s. The store is not selected (ADR-001); Redis would be one option.
- Never trust frontend-provided user id; resolve from verified `initData`.
- Persist nothing from `initData`. `user_sessions.auth_method='telegram'` records how the session was created;
  the former `telegram_init` boolean was removed (AR-06).
- Unlink/block revokes all `auth_method='telegram'` sessions.
- See [TELEGRAM_ARCHITECTURE.md](TELEGRAM_ARCHITECTURE.md) and
  [SECURITY_REVIEW §5](../architecture-review/SECURITY_REVIEW.md).

### Admin

- Stronger session policy; Q-Identity-09 (owner-approved 2026-12-14) makes 2FA mandatory for production
  Super Admin accounts with server-side enforcement and audited recovery. The method, enrollment and recovery
  technical design and schema field remain open; 2FA is not implemented, so production Super Admin privileges
  remain a blocker.
- Admin actions audited through `AuditService.record(tx, input)`; final audit event names/payload contracts remain open.
- The production `PersistedAuthorizationProvider` resolves permissions from persisted platform roles/grants for
  platform scope and active company membership/company roles/grants for company scope; it fails closed.

## 3. Authorization

Two layers, always together:

```
RBAC (role → permission)  AND  object-level (company ownership / membership)
```

Hard rules `[FROM_TZ §3.1]`:

1. Dealer cannot modify another dealer's offer/price.
2. Store cannot modify dealer products/offers.
3. Moderator cannot change plans/payment settings without explicit permission.
4. A user's permissions are per company membership.

Enforcement points:

- The implemented `PersistedAuthorizationProvider` (registered under `AUTHORIZATION_PROVIDER` by `AuthModule`)
  resolves the required permission from persisted role permissions and individual grants. `AuthModule` registers
  the real global `AuthGuard` followed by the global `PermissionsGuard` (`APP_GUARD` order is tested):
  `PermissionsGuard` enforces declarative `@RequirePermission` / `@AuthenticatedOnly` route metadata through the
  same fail-closed `requireAuthorization` gate, so missing/malformed/conflicting metadata and provider failures
  return 403 `AUTH_FORBIDDEN`; missing/invalid principals return 401. Service-level `requireAuthorization` gates
  remain in place for internal/direct callers (membership mutations enforce the same permission at both layers).
- Company scope for route permissions is read only from a validated, canonicalized server-side route parameter;
  `X-Company-Id`, query fields and body fields are never used by the route guard. The provider requires an active
  `company_members` row for that company and never falls back to platform permissions; membership is never trusted
  from a request body/header. Existing company routes with no established permission contract are explicitly
  `@AuthenticatedOnly()` and scope repository queries by owner/active membership, returning 404 for foreign
  resources. A separate `CompanyScopeGuard`/`@CurrentCompany` layer is not implemented yet.
- Repositories require `companyId` in their query signature.
- Foreign resources return `404`, not `403`, to reduce enumeration `[PROPOSED]`.

## 4. IDOR and tenant isolation

```mermaid
flowchart TD
    R["Request /dealer/offers/:id"] --> A["AuthGuard: valid JWT"]
    A --> P["PermissionGuard: offer:update"]
    P --> M["Resolve membership (companyId)"]
    M --> Q["SELECT offer WHERE id=:id AND dealer.company_id=:companyId"]
    Q -->|"found"| OK["200"]
    Q -->|"not found"| NF["404"]
```

- All IDs are UUID (non-sequential) `[FROM_TZ §7.2]`.
- `companyId` is **never** taken from a body or query string. The optional `X-Company-Id` header is a membership
  *selector* validated against `company_members` on every request; it is never an authorization source and never
  reaches a query unchecked. Full rule: [AUTHORIZATION §3](../backend/AUTHORIZATION.md).
- Foreign resources return `404`; foreign route classes return `403` ([AUTHORIZATION §3.1](../backend/AUTHORIZATION.md)).
- Automated IDOR tests for every company-scoped endpoint (see [testing/TEST_CASES.md](../testing/TEST_CASES.md)).

## 5. Input validation

- DTO validation on every endpoint; reject unknown fields (also blocks mass assignment of `companyId`, `status`,
  `role`).
- Numbers bounded (`price > 0`, `min_order_qty > 0`, `pack_quantity > 0`, page size ≤ 100).
- Strings trimmed and length-limited; no raw SQL from input.
- Enum fields validated against controlled statuses.
- Server-computed fields (`normalizedPrice`, `freshness`, `status`) are never accepted from the client.
- File uploads: magic-byte verification (never trust the client MIME type), allowlist (JPEG/PNG/WebP; `.xlsx` for
  imports), size limits (5 MB image, 10 MB import), random storage keys, no public read for imports, virus-scan hook
  `[PROPOSED]`.
- XLSX import is untrusted: streaming parser, no formula evaluation, 10 000-row cap. On **export**, cell values that
  start with `=`, `+`, `-` or `@` are prefixed to prevent spreadsheet formula injection.

## 6. Secrets management

| Secret | Storage |
|---|---|
| JWT signing key | Environment/secret store, rotated |
| DB credentials | Environment/secret store |
| Telegram bot token | Environment/secret store (backend only) |
| SMS provider key | Environment/secret store |
| Payment provider keys | Environment/secret store |
| S3 credentials | IAM role or environment |

Rules: `.env` never committed; `.env.example` lists keys with fake values; staging and production secrets differ.

## 7. Transport and headers

- HTTPS only; HSTS; secure cookies.
- CORS allowlist (web app + Mini App origins) `[PROPOSED]`.
- CSRF: mitigated by SameSite cookies + same-origin API or CSRF token `[PROPOSED]`.
- Security headers: CSP, X-Content-Type-Options, Referrer-Policy, frame-ancestors for Telegram `[PROPOSED]`.

## 8. Rate limiting

Owner decisions `ODR-R01`…`ODR-R07`, approved 2026-12-13, set this policy.

**Layers (`ODR-R05`).** Nginx edge and the API application share the work. The same limit is not enforced twice. A
company identifier is used as a key only after the membership check.

| Layer | Job |
|---|---|
| Nginx edge | General per-IP protection; coarse IP-based traffic limit |
| API application | Per-phone auth/OTP limits; per-user admin and contact-events limits; per-dealer Excel import limit; IP and identity limits together where needed |

| Operation | Approved limit (`ODR-R04`) |
|---|---|
| Auth — phone | 5/min |
| Auth — IP | 20/min |
| Search | 60/min |
| Contact-events | 30/min |
| Excel import | 5/hour |
| Telegram session | 20/min |
| Admin | 300/min |

These are the initial Namangan MVP pilot limits. Dedupe of identical contact events, the session replay cache and
request caps on expensive queries stay separate requirements, not rate-limit decisions.

**Topology (`ODR-R01`).** The MVP pilot runs one API instance. In-process counters are lost on a process restart; this
limit is accepted for the pilot. The decision does not permit multi-instance production.

**Failure policy (`ODR-R03`).** Auth/OTP and Excel import **fail closed**. Catalog and search **fail open**.
Contact-events relies on the Nginx edge limit in the pilot. "Fail open with an alert" is not stated, because no alert
channel is selected (`O-2` open).

**Distributed limiting (`ODR-R02`).** Distributed rate limiting is mandatory before multi-instance production. The
technology is chosen in a later technical evaluation. Redis is not mandatory: PostgreSQL counters, edge plus DB, or
another solution are evaluated then, with evidence. No counter store is selected now (`ODR-A01` is preserved).

**Trusted proxy preconditions (`ODR-R06`), mandatory:**

1. Only a named trusted proxy IP/CIDR is trusted.
2. A global `trust proxy = true` is forbidden.
3. Nginx rewrites `X-Forwarded-For` safely.
4. The API origin is not reachable directly from an external network.
5. `req.ip` is integration-tested on the real deployment topology.
6. IPv4-mapped IPv6 addresses are normalized.
7. The proxy hop count is not assumed; it comes from the real topology.

Exact CIDR, Docker network address and hop count are not set yet. They are found from the real topology, not chosen here.

**Implementation status (contact initiation only).** `POST /companies/:companyId/offers/:offerId/contact`
enforces 30 requests per rolling 60 seconds per authenticated user in process memory (single instance; state resets on
restart). It sends `Retry-After` in seconds on `429`. It does not read client IP or `X-Forwarded-For`, and blanket
`trust proxy = true` remains forbidden. Application per-IP enforcement for contact initiation is blocked by unresolved
ODR-R06 (trusted proxy CIDR, hop count and real chain not verified). General per-IP protection belongs to the Nginx
edge (ODR-R05); no Nginx rule for contact initiation is configured or verified, and the same limit is not applied
twice. Other limits remain unimplemented. Distributed limiting (ODR-R02), IPv6 prefix, HMAC rotation, alert channel
and Telegram webhook policy remain open.

## 9. Audit logging

- Every significant admin/moderation action writes `audit_logs` with actor, company, entity type/id, before/after,
  IP, user agent, `request_id`, timestamp `[FROM_TZ §3.1]`.
- Audit log is append-only; admins cannot edit it. The application role has `INSERT` only on `audit_logs`
  `[PROPOSED]`, so immutability is a database guarantee, not a convention.
- Staff actions in dealer companies are recorded `[FROM_TZ §5.8]`.
- **Redaction list** for `before`/`after`: password hashes, OTP codes, access/refresh tokens, `initData`, full phone
  numbers (mask to last 4), email, provider secrets, and STIR outside admin contexts.
- Price changes are **not** written to `audit_logs`; `offer_price_history` is their audit trail.

## 10. Privacy

- Collect only needed data; obtain consent `[FROM_TZ §17.3]`.
- Keep privacy policy and terms of use; show data-purpose notices.
- PII in logs minimized/redacted.
- Data deletion/anonymization policy `[OPEN_QUESTION]` — requested by law, not fully specified in the TZ.
- `[OPEN_QUESTION]` Exact retention periods and lawful basis per Uzbek law require legal review.

## 11. Backup security

- Encrypted backups; separate credentials.
- Restore tested regularly.
- Access to backups limited and audited.

## 12. Residual risks

| Risk | Status |
|---|---|
| SMS provider outage blocking registration | Mitigation by fallback provider `[OPEN_QUESTION]` |
| Telegram initData replay | Mitigated by freshness window + session binding |
| Price scraping by competitors | Rate limits; no bulk export API for guests `[PROPOSED]` |
| Moderator conflict of interest | `[OPEN_QUESTION]` policy needed |
