# TG-AUTH-01 — Telegram Authentication Architecture Review

- **Milestone:** `TG-AUTH-01`
- **Type:** Read-only architecture, compatibility, security and privacy review plus documentation.
- **Status:** Architecture proposal only. No runtime, schema, migration, seed, permission, secret, live Telegram,
  CI workflow, deployment or production data change is authorized by this document.
- **Date:** 2027-01-02
- **Authoring branch:** `docs/tg-auth-01-architecture`
- **Verified source baseline:** `feat/admin-09-final-acceptance` at
  `9718921e7026296054907e2bb40c016d9c309d19`
- **Telegram implementation baseline:** `fix/telegram-phase-1b-audit-corrections` at
  `80e23fba77975c14bd24c671ae3fd760abf79c88`
- **Main baseline:** `bf443c7cbb3c356ab550da6819c530e53d8743ff`
- **Database Freeze:** **NO-GO** (unchanged)
- **Production readiness:** **NO-GO** (unchanged)

---

## 1. Executive summary

XDealer already has a working OTP-based authentication system: phone normalization, OTP request/verify,
short-lived verification grants, user creation/login, session and refresh-token issuance, and session revocation.
The Telegram module already provides durable webhook ingestion, a worker, a poller, chat persistence and
language UX, but it does **not** perform account linking or authentication. `command.start.link` is explicitly
ignored as `linking_disabled`.

The Owner has selected Telegram verification as the primary MVP registration and login approach
(`ODR-TGAUTH-01`). SMS provider integration is deferred, while the existing OTP system remains available.

The safest MVP design is a **short-lived, single-use, browser-bound challenge** completed through the official
bot using Telegram's `request_contact` keyboard. The browser never trusts a Telegram identity from the client.
The bot receives the contact through an official Telegram update, the backend verifies webhook authenticity and
challenge binding, and only then issues credentials through the existing `CredentialIssuanceService` with
`authMethod = 'telegram'`.

This document does not implement that flow. It defines the required architecture, contracts, risks, database
impact, tests and Owner decisions.

---

## 2. Verified baseline

| Item | Value |
|---|---|
| Current date | 2027-01-02 |
| Owner MVP target | 2027-01-10 |
| `origin/main` | `bf443c7cbb3c356ab550da6819c530e53d8743ff` |
| ADMIN-09 implementation | `feat/admin-09-final-acceptance` at `9718921e7026296054907e2bb40c016d9c309d19` |
| ADMIN-09 validation | `validation/admin-09-hosted-ci` at `9718921e7026296054907e2bb40c016d9c309d19` |
| Telegram audit branch | `fix/telegram-phase-1b-audit-corrections` at `80e23fba77975c14bd24c671ae3fd760abf79c88` |
| Verified test baseline | API 1632, Shared 10, Web 264, PostgreSQL 229, Mocked E2E 59, total 2194 |
| ADMIN-09 visual QA | 143 PNGs, 136 distinct hashes, reviewer score approximately 9.3/10 |

All three branches diverge from the same main commit. No branch contains all completed work. TG-AUTH
implementation must start from an integration of the authentication baseline and the Telegram Phase 1B baseline.

---

## 3. Existing implementation inventory

### 3.1 Authentication and OTP

- `OtpAuthService` implements `requestOtp`, `verifyOtp` and `complete`.
- `normalizePhone` validates E.164-like phone numbers.
- `OtpRepository` stores OTP codes, verification grants and rate-limit attempts.
- `OtpRateLimiter` provides phone and IP limiting with a backend-unavailable fallback.
- `CredentialIssuanceService.issueForVerifiedIdentity` creates or reuses a `UserSession`, issues a refresh token
  and signs an access token.
- `AuthMethod` already contains `otp`, `password` and `telegram`.
- `VerifiedIdentityInput.authMethod` already accepts `'telegram'`.
- `UserSession.authMethod` is persisted.
- Refresh-token rotation uses one-time tokens and whole-session reuse revocation.
- `SessionService` supports logout, logout-all and owned-session revocation.
- `AuditService` records auth events with redacted phone hashes.

### 3.2 Telegram Phase 1B

- `TelegramWebhookController` and `TelegramWebhookService` accept and normalize updates.
- `TelegramInboxRepository` provides durable, idempotent, leased inbox processing.
- `TelegramWorkerService` runs handlers inside fenced transactions.
- `TelegramPollerService` provides a single in-process poller with retries and maintenance.
- `TelegramChatRepository` persists private chat identity and language preferences.
- `TelegramChat.userId` is nullable and has a partial unique index for linked users.
- `TelegramChat` cleanup rules exist for unlinked, deleted-user and guest chats.
- `createTelegramCommandHandler` handles `start`, `help`, `settings` and language callbacks.
- `command.start.link` is explicitly ignored as `linking_disabled`.
- `TelegramOwnerPolicy` restricts live testing to an owner allowlist.
- Webhook authenticity uses secret path and secret-token header checks.

### 3.3 Frontend

- `LoginFlow` implements phone -> OTP -> verification grant -> account completion.
- The web API client exposes `requestOtp`, `verifyOtp`, `completeRegistration`, `refresh` and `logout`.
- There is no Telegram entry point, deep link, polling or contact-sharing UI.
- The session is memory-only and uses Bearer access tokens.

### 3.4 Schema and identity

- `User.phone` has active-row uniqueness.
- `User.telegramId` is nullable, unique and indexed.
- `User.status` supports `active`, `blocked`, `deleted`.
- `User.deletedAt` supports soft delete.
- `TelegramChat.userId` links a Telegram identity to at most one user.
- No challenge table for Telegram authentication exists.

---

## 4. Existing reusable modules

| Module | Reuse for Telegram auth |
|---|---|
| `CredentialIssuanceService` | Issue tokens after Telegram verification with `authMethod = 'telegram'` |
| `SessionService` / `SessionRepository` | Existing session lifecycle and revocation |
| `RefreshTokenRepository` | Rotation and reuse detection |
| `normalizePhone` | Challenge phone and contact phone comparison |
| `AuditService` | Auth and linking audit events |
| `OtpRateLimiter` pattern | Template for Telegram auth rate limiting |
| `TelegramWebhookService` | Trusted entry point for bot updates |
| `TelegramInboxRepository` | Durable processing and retries |
| `TelegramChatRepository` | Chat identity and retention |
| `TelegramOwnerPolicy` | Owner-only live testing |
| `LoginFlow` | Add a Telegram path beside OTP |

---

## 5. Missing components

1. Telegram authentication challenge lifecycle.
2. Browser-session binding for a challenge.
3. Bot command or callback that requests the user's own contact.
4. Backend verification of the shared Telegram contact.
5. Account lookup/linking rules for Telegram identity.
6. Challenge status endpoint for the browser.
7. Credential completion endpoint for Telegram verification.
8. Telegram-specific rate limits and abuse controls.
9. Audit event definitions and redaction rules.
10. Frontend Telegram verification UX.
11. Mocked and security-focused tests.
12. Database table and migration for challenges (protected action).

---

## 6. Recommended architecture

### 6.1 Core model

Use a new short-lived challenge object:

- `id` (UUID)
- `phone` (normalized E.164)
- `browserBindingHash` (hash of the browser binding secret)
- `telegramChatId` (nullable until contact is received)
- `telegramUserId` (nullable until contact is received)
- `status`: `pending`, `contact_received`, `verified`, `expired`, `failed`, `consumed`
- `expiresAt`
- `consumedAt`
- `ipHash`, `userAgent`
- `createdAt`, `updatedAt`

The challenge is single-use and expires quickly (recommended: 5 minutes). It is not an access token, refresh
token or Telegram credential.

### 6.2 Browser-session binding

The browser must prove that it created the challenge before credentials are issued.

Recommended mechanism:

1. Browser calls `POST /auth/telegram/challenges`.
2. Backend creates the challenge and returns a challenge ID.
3. Backend sets an HttpOnly, Secure, SameSite cookie containing a signed browser binding secret.
4. The browser deep link contains only the public challenge ID, for example
   `https://t.me/X_DealerBot?start=auth_<challengeId>`.
5. Credential issuance requires both the challenge ID and the browser binding cookie.

This prevents an unrelated browser from completing another user's verification. The cookie must not contain
tokens, phone numbers or Telegram identifiers.

Alternative: keep the binding secret in memory and send it in a POST body. This is simpler but weaker across
tabs and reloads. The cookie approach is recommended.

### 6.3 Bot interaction

The bot must not ask the user to type a phone number. After `/start auth_<challengeId>`, the bot sends a
message with a Telegram reply keyboard using `request_contact: true`. This makes the Telegram client share the
user's own contact.

The backend must reject:

- forwarded contacts
- contacts where `contact.user_id` is missing or differs from `message.from.id`
- contacts whose normalized phone number differs from the challenge phone
- updates without a valid webhook secret
- challenges that are expired, consumed, failed or already bound to another Telegram identity

### 6.4 Verification and issuance

1. Browser requests a challenge with a normalized phone number.
2. Browser opens the bot deep link.
3. User taps "Share phone number".
4. Telegram sends the contact update to the webhook.
5. Worker processes the update in a fenced transaction.
6. Backend validates challenge, contact and binding state.
7. Challenge becomes `verified`.
8. Browser polls challenge status.
9. Browser calls `POST /auth/telegram/complete`.
10. Backend validates browser binding and challenge state.
11. Backend looks up or creates the user by phone.
12. Backend links `User.telegramId` if it is empty or already matches.
13. Backend calls `CredentialIssuanceService.issueForVerifiedIdentity` with `authMethod = 'telegram'`.
14. Backend consumes the challenge.
15. Browser establishes the session in memory.

### 6.5 Account linking rules

- A Telegram identity may link to at most one user.
- A user may have at most one Telegram identity.
- If `User.telegramId` is null, link it.
- If `User.telegramId` equals the Telegram user ID, allow login.
- If they differ, refuse automatic linking and require support or an explicit recovery flow.
- If a Telegram identity is already linked to another user, refuse and return a generic conflict.
- Deleted or blocked users cannot receive credentials.
- Phone-number changes and recycled numbers must not silently transfer a Telegram identity.

---

## 7. Registration flow

1. Store/dealer opens the web login page.
2. User enters a phone number.
3. User chooses "Continue with Telegram".
4. Browser creates a challenge.
5. Browser opens `t.me/X_DealerBot?start=auth_<challengeId>`.
6. Bot asks the user to share their phone number.
7. User shares contact.
8. Backend verifies and marks the challenge verified.
9. Browser polls and detects verification.
10. Browser asks for full name if the user is new.
11. Browser completes registration.
12. Backend issues tokens and creates the user if needed.

If the user is an existing user, steps 10 and 11 are skipped and login completes directly.

---

## 8. Existing-user login flow

1. User enters a phone number that already exists.
2. Browser creates a challenge.
3. User completes Telegram contact sharing.
4. Backend verifies the contact and challenge.
5. Backend confirms the phone belongs to an active user.
6. Backend issues credentials with `authMethod = 'telegram'`.
7. Browser establishes the session.

No OTP is required in the normal path. If Telegram is unavailable, the existing OTP path remains available where
configured.

---

## 9. Telegram identity binding

- Use the existing `User.telegramId` field.
- Add challenge state through a new table; do not overload `VerificationGrant` with Telegram-specific state.
- Linking happens only after successful contact verification.
- The bot's `/start auth_<challengeId>` payload is a challenge reference, not a credential.
- The backend must record the Telegram user ID and chat ID in the challenge and audit logs.
- Audit logs must store hashes or redacted identifiers, not raw phone numbers or Telegram IDs where avoidable.

---

## 10. Browser-session binding

Recommended binding secret:

- Generated by the backend using a cryptographically secure random value.
- Stored only as a hash in the challenge row.
- Delivered to the browser in an HttpOnly, Secure, SameSite cookie.
- Required for challenge status polling and completion.
- Rotated or invalidated when the challenge is consumed, expired or failed.

This prevents cross-device and cross-browser completion. It also reduces login CSRF risk because the cookie is
not readable by JavaScript and is scoped to the API origin.

---

## 11. Account recovery implications

- Changing a phone number is not supported by Telegram verification alone.
- A recycled phone number must not inherit another user's Telegram identity.
- If a phone exists but the Telegram identity differs, the flow must fail with a generic conflict.
- Support or OTP-based recovery remains the path for account recovery.
- Deleted users must not be recreated or re-linked automatically.
- Blocked users must not receive credentials.

---

## 12. Threat model and security requirements

| Threat | Required control |
|---|---|
| Malicious user completes another browser's login | Browser binding cookie plus single-use challenge |
| Forwarded or arbitrary contact | Bot `request_contact` keyboard and `contact.user_id` validation |
| Replay of a Telegram update | Inbox idempotency by `update_id` and challenge status checks |
| Replay of a challenge | Single-use consumption and short expiry |
| Cross-device confusion | Challenge status does not issue tokens; completion requires browser binding |
| Account takeover via recycled phone | Conflict handling and no automatic Telegram identity transfer |
| Token leakage in deep links | Deep link contains only a challenge ID |
| Webhook spoofing | Secret path and secret-token header verification |
| Brute force | Rate limits per phone, IP and Telegram user |
| Enumeration | Generic conflict and invalid-challenge errors |
| Session fixation | New session creation through `CredentialIssuanceService` |
| Telegram outage | Polling timeout, retry and OTP fallback where configured |

Additional requirements:

- No access token, refresh token, bot token or personal data in deep-link parameters.
- No raw `initData`, contact payload or token in logs.
- Challenge expiry must be enforced by the database timestamp.
- All state transitions must be transactional.
- Rate-limit backend unavailability must fail closed for authentication.

---

## 13. Proposed API contracts

All routes are under `/api/v1`.

### `POST /auth/telegram/challenges`

Request:

```json
{ "phone": "+998901234567" }
```

Response:

```json
{ "data": { "challengeId": "uuid", "expiresIn": 300, "botDeepLink": "https://t.me/X_DealerBot?start=auth_uuid" } }
```

Side effect: sets the browser binding cookie.

### `GET /auth/telegram/challenges/:id/status`

Response:

```json
{ "data": { "status": "pending | contact_received | verified | expired | failed | consumed", "expiresIn": 120 } }
```

No tokens are returned.

### `POST /auth/telegram/complete`

Request:

```json
{ "challengeId": "uuid", "fullName": "optional for new users" }
```

Response:

```json
{ "data": { "accessToken": "...", "refreshToken": "...", "tokenType": "Bearer", "expiresIn": 900 } }
```

The browser binding cookie is required.

### Internal webhook path

The existing webhook route remains the only Telegram entry point. No separate auth webhook is proposed.

---

## 14. Proposed frontend routes

No new top-level route is required. The Telegram path is integrated into the existing login flow:

- `/login?returnTo=...`
- Optional query flag: `/login?method=telegram`

The login card gains:

- phone input
- "Continue with Telegram" button
- bot deep-link and waiting state
- contact-sharing instructions
- polling indicator
- full-name step for new users
- retry and change-phone actions

All user-facing strings must exist in `uz-Latn` and `ru`.

---

## 15. Proposed data lifecycle

### Challenge lifecycle

1. Created as `pending`.
2. Bot contact update moves it to `contact_received`.
3. Successful validation moves it to `verified`.
4. Completion moves it to `consumed`.
5. Expiry moves it to `expired`.
6. Validation failure moves it to `failed`.

### Retention

- Challenges: delete or archive 24 hours after expiry or consumption.
- Linked Telegram chats: retain while linked.
- Unlinked chats: retain 30 days.
- Deleted-user chats: retain 30 days after deletion.
- Guest chats: retain 30 days after last interaction.
- Link challenges: retain 24 hours after expiry or consumption.

These align with the approved Phase 1B retention policy.

---

## 16. Required database changes

This is a protected action and requires explicit Owner authorization before implementation.

Proposed new table: `telegram_auth_challenges`

| Column | Type | Notes |
|---|---|---|
| `id` | UUID | Primary key |
| `phone` | varchar(20) | Normalized E.164 |
| `browser_binding_hash` | varchar(64) | Hash of browser binding secret |
| `telegram_chat_id` | bigint | Nullable until contact received |
| `telegram_user_id` | bigint | Nullable until contact received |
| `status` | varchar(20) | Challenge state |
| `expires_at` | timestamptz | Short expiry |
| `consumed_at` | timestamptz | Nullable |
| `ip_hash` | varchar(64) | Nullable |
| `user_agent` | varchar(255) | Nullable |
| `created_at` | timestamptz | |
| `updated_at` | timestamptz | |

Indexes:

- primary key on `id`
- index on `expires_at`
- index on `phone, status`
- partial unique index on active pending challenges per phone if abuse control requires it

No existing table is modified. `User.telegramId` already exists.

---

## 17. Migration requirements

- Additive migration only.
- No data backfill.
- No changes to existing identity tables.
- Migration review, clean migration drill and Database Freeze remain separate approvals.
- The migration must be tested in an isolated PostgreSQL instance.
- Rollback must drop the new table only.

---

## 18. Rate limiting

Recommended initial limits:

- 5 challenge requests per phone per 15 minutes
- 20 challenge requests per IP per hour
- 10 contact completions per Telegram user per day
- 30 status polls per challenge
- 10 completion attempts per challenge

These values are technical recommendations. Final values can be adjusted without changing the architecture.

Abuse controls:

- Fail closed when the rate-limit backend is unavailable.
- Use keyed HMAC identifiers, not raw phone or IP.
- Record attempt timestamps.
- Apply cooldowns after repeated contact mismatches.

---

## 19. Audit requirements

New audit actions:

- `auth.telegram.challenge.requested`
- `auth.telegram.contact.received`
- `auth.telegram.contact.rejected`
- `auth.telegram.verified`
- `auth.telegram.completed`
- `auth.telegram.expired`
- `auth.telegram.failed`
- `auth.telegram.conflict`

Audit rules:

- Store phone hashes, not raw phone numbers.
- Store Telegram identifiers as hashes where possible.
- Never store bot tokens, browser binding secrets or OTP codes.
- Record IP hash and user agent when available.
- Link audit rows to the user when the user is known.

---

## 20. Error scenarios

| Scenario | Expected behavior |
|---|---|
| Invalid phone | `400 VALIDATION_ERROR` |
| Challenge not found | `404` or generic `401` |
| Challenge expired | `401 AUTH_INVALID_TOKEN` |
| Challenge already consumed | `401 AUTH_INVALID_TOKEN` |
| Browser binding missing or invalid | `401 AUTH_INVALID_TOKEN` |
| Telegram contact missing | Challenge remains pending until expiry |
| Contact user ID mismatch | Challenge becomes failed; generic error |
| Phone mismatch | Challenge becomes failed; generic error |
| Forwarded contact | Challenge becomes failed; generic error |
| Telegram identity conflict | Generic conflict; no automatic transfer |
| Deleted or blocked user | `401 AUTH_INVALID_TOKEN` |
| Rate limited | `429` with retry-after |
| Telegram unavailable | Retry guidance and OTP fallback where configured |
| Bot blocked by user | Challenge expires; user can retry or use OTP |

---

## 21. Privacy considerations

- Store only the Telegram user ID and chat ID needed for linking and notifications.
- Do not store Telegram profile photos or usernames unless a later feature requires them.
- Hash identifiers in audit logs where feasible.
- Delete expired challenges quickly.
- Delete unlinked chats after 30 days.
- Obtain explicit user consent through the `request_contact` action.
- Explain in the privacy policy that Telegram is used for verification and notifications.
- Do not expose whether a phone number or Telegram identity exists in error messages.

---

## 22. Testing strategy

### Unit tests

- Phone normalization and comparison.
- Challenge state transitions.
- Browser binding validation.
- Contact validation rules.
- Deep-link generation.
- Rate-limit calculations.

### Integration tests

- Challenge creation and expiry.
- Webhook contact processing.
- Duplicate update handling.
- Challenge consumption.
- User creation and linking.
- Conflict handling.
- Deleted and blocked user handling.

### Security tests

- Replay of challenge completion.
- Missing browser binding.
- Cross-browser completion attempt.
- Forwarded contact rejection.
- Phone mismatch.
- Telegram identity conflict.
- Rate-limit enforcement.
- Webhook secret verification.

### Frontend tests

- Telegram path rendering.
- Polling and timeout behavior.
- New-user full-name step.
- Retry and change-phone behavior.
- Uzbek and Russian strings.

### E2E tests

- Mocked Telegram webhook flow.
- No live Telegram calls in CI.

---

## 23. Branch dependency strategy

- TG-AUTH-02 should branch from an integration that contains both the authentication baseline and
  `fix/telegram-phase-1b-audit-corrections`.
- TG-AUTH-03 depends on TG-AUTH-02.
- TG-AUTH-04 depends on TG-AUTH-02.
- TG-AUTH-05 depends on TG-AUTH-02, TG-AUTH-03 and TG-AUTH-04.
- Validation-only branches must remain separate from implementation branches.
- No branch may be merged into `main` without explicit Owner authorization.

---

## 24. Implementation milestones

| Milestone | Scope | Depends on |
|---|---|---|
| TG-AUTH-02 | Backend challenge, contact verification, completion | ODR-TGAUTH-02..05, protected schema approval |
| TG-AUTH-03 | Bot `request_contact` flow and auth command handling | TG-AUTH-02 |
| TG-AUTH-04 | Frontend Telegram verification UX | TG-AUTH-02 |
| TG-AUTH-05 | Security, integration and acceptance review | TG-AUTH-02, TG-AUTH-03, TG-AUTH-04 |

---

## 25. Estimated effort ranges

| Area | Estimate |
|---|---|
| Backend challenge and verification | 5-8 days |
| Bot contact flow | 3-5 days |
| Frontend Telegram UX | 4-6 days |
| Tests and documentation | 3-5 days |
| Total | 15-24 days |

These are planning ranges, not commitments.

---

## 26. Previously approved decisions

- `ODR-TGAUTH-01`: Telegram verification is the primary MVP registration and login approach.
- SMS provider integration is deferred.
- Existing OTP system is preserved.
- Existing authentication safeguards remain in force.
- Database Freeze remains NO-GO.
- Production readiness remains NO-GO.
- Telegram Phase 1B decisions A-F remain approved for the chat and inbox foundation.
- Live Telegram connectivity remains unauthorized.

---

## 27. Technical recommendations

These are engineering recommendations and do not require a separate Owner decision unless the Owner wishes to
override them:

1. Use an HttpOnly, Secure, SameSite browser binding cookie.
2. Use bot `request_contact` instead of manual phone entry.
3. Use short polling for MVP status updates.
4. Keep the challenge TTL at 5 minutes.
5. Store only hashes of binding secrets and audit identifiers.
6. Reuse the existing credential issuance service.
7. Keep OTP as a fallback where it is configured.
8. Use generic errors for conflicts and invalid challenges.

---

## 28. New decisions requiring approval

Owner approval was received on 2027-01-02 for ODR-TGAUTH-02…ODR-TGAUTH-06; see
`OWNER_DECISION_REGISTER.md` section 13. The original approval request is retained below for traceability.

The following are grouped into one approval request in section 30:

1. `ODR-TGAUTH-02` — Use Telegram `request_contact` as the consent and contact-sharing mechanism.
2. `ODR-TGAUTH-03` — Allow existing OTP as a fallback when Telegram is unavailable or declined.
3. `ODR-TGAUTH-04` — Refuse automatic linking or transfer on Telegram identity conflicts.
4. `ODR-TGAUTH-05` — Approve the `telegram_auth_challenges` table and its migration.
5. `ODR-TGAUTH-06` — Use short polling for browser result delivery.

---

## 29. Mandatory security prerequisites

Before implementation:

1. Keep all protected actions protected.
2. Do not activate live Telegram.
3. Do not configure or print real bot tokens.
4. Do not modify the Prisma schema or create migrations without explicit authorization.
5. Do not weaken existing auth tests or CI checks.
6. Verify webhook authenticity in every Telegram auth path.
7. Enforce challenge expiry and single-use consumption.
8. Enforce browser-session binding.
9. Preserve OTP and existing safeguards.
10. Keep Database Freeze and production readiness NO-GO.

---

## 30. Owner approval request

The following decisions require explicit Owner approval before TG-AUTH-02 begins. Routine engineering details
are intentionally not included.

### ODR-TGAUTH-02 — Contact sharing mechanism

- **Problem:** Telegram contact sharing can be secure only if the client is forced to share the user's own
  contact.
- **Recommended option:** Use the bot `request_contact` keyboard.
- **Alternatives:** Manual contact sharing or forwarded contacts.
- **Security implications:** `request_contact` is the only option that reliably binds the shared contact to the
  Telegram user. Manual or forwarded contacts can be spoofed or misattributed.
- **Cost implications:** None.
- **MVP schedule impact:** Low. Adds one bot interaction to the flow.

### ODR-TGAUTH-03 — Telegram unavailability fallback

- **Problem:** Telegram may be unavailable or the user may decline contact sharing.
- **Recommended option:** Allow the existing OTP flow as a fallback where it is configured; otherwise show retry
  and support guidance.
- **Alternatives:** Block registration until Telegram succeeds, or make SMS mandatory.
- **Security implications:** Fallback must use the same verification and rate-limit standards.
- **Cost implications:** SMS costs apply only when the fallback is used.
- **MVP schedule impact:** Low.

### ODR-TGAUTH-04 — Telegram identity conflict handling

- **Problem:** A phone number or Telegram identity may already belong to another account.
- **Recommended option:** Refuse automatic linking or transfer and require an explicit recovery path.
- **Alternatives:** Automatic transfer, or support-only manual resolution.
- **Security implications:** Automatic transfer creates an account-takeover risk. Refusal is safer.
- **Cost implications:** Support workload may increase.
- **MVP schedule impact:** Low.

### ODR-TGAUTH-05 — Challenge storage

- **Problem:** Telegram authentication needs short-lived challenge state that does not fit existing grant or
  session tables.
- **Recommended option:** Add a `telegram_auth_challenges` table through a reviewed additive migration.
- **Alternatives:** Reuse `verification_grants` with extra columns, or store state in memory.
- **Security implications:** A dedicated table gives clear lifecycle, expiry and audit semantics. In-memory state
  is lost on restart and is unsafe for a multi-instance future.
- **Cost implications:** One migration and one table.
- **MVP schedule impact:** Medium. Requires migration authorization and review.

### ODR-TGAUTH-06 — Browser result delivery

- **Problem:** The browser must learn that verification succeeded without receiving tokens through Telegram.
- **Recommended option:** Short polling every 2 seconds with a 5-minute timeout.
- **Alternatives:** WebSocket or server-sent events.
- **Security implications:** Polling avoids a long-lived connection and keeps tokens in the normal API response.
- **Cost implications:** Low.
- **MVP schedule impact:** Low.

---

## 31. Optional future enhancements

- WebSocket or server-sent events for verification status.
- Telegram Mini App integration.
- Multi-device session management.
- Automated account recovery with OTP.
- Telegram-based notifications for auth events.
- Device and session list in the user profile.

---

## 32. January 10 schedule assessment

- **Current date:** 2027-01-02
- **Completed:** TG-AUTH-01 architecture review and documentation.
- **Remaining mandatory work:** Owner decisions, backend implementation, bot integration, frontend, security
  acceptance, branch integration, admin backend rate limiting, permission provisioning.
- **Estimated remaining effort:** 15-24 days for Telegram authentication alone, plus existing blockers.
- **Critical dependencies:** ODR-TGAUTH-02..06, protected schema/migration authorization, live Telegram
  credential authorization, branch integration.
- **Potential delays:** Owner decision turnaround, migration review, live Telegram authorization, integration of
  sibling branches.
- **Recommended next task:** Obtain the grouped Owner decisions, then start TG-AUTH-02 from an integrated branch.
- **Schedule risk:** RED for a full functional MVP by 2027-01-10. A Telegram-first authentication flow cannot be
  safely implemented, tested and accepted by that date if decisions and authorization remain pending.
- **Recommendation:** Preserve 2027-01-10 as a documentation and architecture checkpoint. Set a realistic
  functional MVP target after Owner decisions are received, likely 2027-01-17 to 2027-01-24, without changing
  security requirements. Distinguish functional MVP acceptance from production deployment approval.
EOF
echo done