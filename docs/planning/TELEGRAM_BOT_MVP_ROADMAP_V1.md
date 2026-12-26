# Telegram Bot + Mini App MVP Roadmap V1

- **Status:** Planning proposal. Not an approval, not a schedule commitment, not an implementation.
- **Date:** 2026-12-25
- **Baseline:** `origin/main` at `8896f83`.
- **Architecture:** `docs/architecture/TELEGRAM_INTEGRATION_ARCHITECTURE_V1.md`
- **Boundary:** Documentation only. No bot code, no dependency, no bot token, no webhook registration, no schema or migration, no secret or environment change, no deployment change, no authentication behavior change, no merge.
- **Canonical Phase 1B contract (2026-12-26):** `docs/planning/TELEGRAM_PHASE_1B_FINAL_SPECIFICATION_V1.md` controls Phase 1B contracts, schema, SQL, limits and owner decisions. This roadmap keeps phase boundaries and later-phase scope.

Labels: `[PROPOSED]` = recommendation requiring approval/decision; `[UNRESOLVED]` = decision that must close before the dependent work starts.

---

## 1. Purpose

This roadmap turns the Telegram integration architecture into a realistic, dependency-aware implementation sequence for the Namangan pilot. It respects the existing repository realities:

- XDealer authentication is already implemented (phone OTP, Ed25519 access tokens, rotating refresh tokens, persisted `UserSession`, fail-closed guards). It stays canonical.
- The API is a modular monolith; production runs three containers (`api`, `web`, `nginx`) with no queue or cache backend (`ODR-A01`), single API instance for pilot (`ODR-R01`), and production readiness has open P0 gates (`SEC-001`, `SEC-002`, `SEC-003`, `DB-001`, `INF-001`, `INF-003`, `INF-004`).
- The Mini App is currently **optional/deferred** in `ADR-004` and `docs/roadmap/MVP.md`. Activating it is an owner decision and is required before Phases 3–4/5-Mini-App work.
- Schema is not frozen; Prisma/schema changes and migrations are blocked by `DB-001`. All data objects are proposals.

---

## 2. Smallest useful pilot MVP

**Recommended smallest useful slice `[PROPOSED]`:** Phases 0, 1, 2, 3, 4 and a minimal part of Phase 5 (only the new-dealer-contact-request notification, explicit opt-in), using existing infrastructure and the existing Next.js app. No separate bot app, no queue/cache service, no marketing/broadcast, no bot-based business management.

What a real Namangan pilot user gets:

- A Telegram bot that responds to `/start`, `/help`, `/settings`, selects language, opens the Mini App, and links accounts.
- Secure account linking from web/Mini App and secure Mini App sign-in for the existing XDealer account, with the same OTP/authorization rules.
- Existing store search/offer comparison/contact and dealer offer management available inside Telegram via the existing Next.js pages.
- Optional contact-request notification to linked, opted-in dealer users who started the bot.

What is still required before any pilot traffic (existing project gates, not waived): trusted-proxy measurement, schema/migration approval, live SMS check, monitoring/backup/TLS readiness as applicable to the pilot. Phase 6 records the Telegram-specific readiness proof.

---

## 3. Phases

Each phase lists objective, deliverables, dependencies, security requirements, test requirements, acceptance criteria and explicit exclusions. No phase starts work on a dependency that is still `[UNRESOLVED]` without an explicit owner exception recorded.

### Phase 0 — Architecture and owner decisions

- **Objective:** Approve the Telegram design direction and close decisions that change data, security or scope before coding.
- **Deliverables:**
  - This roadmap and `TELEGRAM_INTEGRATION_ARCHITECTURE_V1.md`.
  - Owner decisions recorded in the owner decision register (separate task; this roadmap does not modify existing registers): Mini App activation vs deferral; ADR-1…7 outcomes; schema/retention approval; notification recipients/content; worker model; webhook rate-limit policy; session transport for Mini App reload; bot username/token custody; support contact; audit event catalog; bot library/dependency choice; external delivery trade-off (ODT-16).
  - Reconciliation note for old Telegram draft docs (`TELEGRAM_ARCHITECTURE.md`, `TELEGRAM.md`, `ADR-004`, `AUTH_ENDPOINTS.md`, `ENVIRONMENT_VARIABLES.md`, `.env.example`) — a separate documentation task, not this task.
- **Dependencies:** None technical. Baseline inspection done.
- **Security requirements:** Decisions must preserve existing AuthGuard/session/authorization contracts; no OTP bypass; no permission grant via Telegram; no secret in URLs; no raw `initData` persistence/logging.
- **Test requirements:** None; review checklist: every unresolved decision has an owner and target phase; no approved-as-fact unapproved claim.
- **Acceptance criteria:**
  - Owner decision for Mini App scope (activate or keep deferred).
  - Explicit approval of ADR-1…7 or recorded changes.
  - Explicit approval/denial of schema proposal and migration approach (`DB-001` dependency recognized).
  - Telegram bot username/token custody and environment ownership assigned.
  - List of Phase 1–2 blockers (schema, redaction, rate limiter, worker) with owners.
- **Exclusions:** No code, no BotFather bot, no token, no webhook, no schema change, no migration, no dependency, no deployment.

### Phase 1 — Bot foundation and secure webhook

- **Objective:** Establish a safe, minimal bot adapter in `apps/api` that can receive webhook updates and answer `/start`, `/help`, `/settings` with language selection, without linking or Mini App auth yet.
- **Deliverables (all proposed):**
  - `TelegramModule` in `apps/api` as adapter; dependency boundaries documented and checked.
  - Environment config keys (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET_TOKEN`, `TELEGRAM_BOT_USERNAME`, initData age/skew constants) with startup validation (fail closed when enabled, errors name keys only).
  - Bot API HTTP client (minimal `fetch`-based or approved library) with timeout, safe error mapping, no token logging.
  - `POST /api/v1/telegram/webhook` with constant-time `X-Telegram-Bot-Api-Secret-Token` validation, body size/type checks, strict JSON parsing, `@Public()` route with own secret check.
  - `telegram_webhook_updates` inbox with lease and bounded retry (migration proposal): states `received`/`processing`/`processed`/`ignored`/`failed`, `lease_owner`, `lease_expires_at` (30 s proposal), `attempt_count`, `next_attempt_at`, max 5 attempts proposal, atomic claim/reclaim/finalize, stale lease recovery; allowed update types (`message`, `callback_query`; optional `my_chat_member`).
  - Durable normalized inbox (Model B, architecture §9.3): validate and normalize the request, commit durable acceptance before returning `200`; no raw Update JSON or unrestricted message text persisted; only approved command/callback schemas; `/start link_<token>` hashed in transient ingress memory and stored only as `challenge_token_hash`. An authenticated duplicate `update_id` for any durably accepted row returns `200`, including `received`, `processing`, `processed`, `ignored` and `failed`. Processing claims, leases, backoff and terminal failures belong to the poller and do not determine the webhook response after durable acceptance; acceptance failures remain distinct from worker failures. Application retry scheduling (`next_attempt_at`, lease) is internal; Telegram's retry timing is unspecified and `Retry-After` is not relied upon.
  - `telegram_chats` upsert for `/start` and language selection; localized welcome/help/settings templates in `uz-Latn` and `ru`.
  - Logging/redaction: port or add `initData`-aware redaction and tests from the unmerged production-readiness work; ensure secrets/headers/update payloads are never logged; fail-closed logger.
  - Bot command registration plan for operator (BotFather `/setcommands`, menu button) — documented, not executed.
- **Dependencies:** Phase 0 decisions on ADR-2 (module placement), ADR-4 (webhook strategy), ADR-7 (entry points), bot token/username ownership; DB-001 migration approval for inbox/chat tables; existing `AuthModule`/`AppModule` wiring points.
- **Security requirements:**
  - Secret header validation in constant time; missing/wrong → `401` no processing; no secret in URL/query/path/logs.
  - Bounded body size, strict update parsing, only allowed updates processed, only private chats.
  - Durable `update_id` inbox with processing lease, stale-lease recovery, atomic state transitions and bounded attempts; bounded handler time; no raw update/payload persistence or logging.
  - Atomic database state transitions (at most once per idempotency key); never claim exactly-once Telegram bot replies. Interactive replies use bounded retry attempts with possible duplicates, so crash-after-send can duplicate one reply without duplicating DB state; no guaranteed delivery is promised (architecture §9.4).
  - No business logic in bot handlers; no account creation; no permissions.
  - Logging redaction verified; no raw `initData`/token/secret in logs even though this phase does not accept `initData` yet (prepare for Phase 2).
- **Test requirements:** Unit tests for secret validation (correct/wrong/missing/constant-time behavior), malformed JSON/shape, allowed-update filtering, authenticated duplicate `update_id` returning `200` for every durably accepted status, expired lease reclaim, stale-worker finalize fenced out, attempt cap terminal `failed`, private vs group chat, command handlers, language switch, template completeness for both locales, token/update leakage in logs, documented crash-after-send duplicate-reply risk. PostgreSQL tests for unique `update_id` claim, lease claim/reclaim with `FOR UPDATE SKIP LOCKED` or equivalent, attempt count, chat upsert. Mock Bot API (no real Telegram calls).
- **Acceptance criteria:**
  - Webhook rejects invalid secret with no side effects; accepts valid updates; authenticated duplicate updates for any durably accepted row return `200` without a second side effect; acceptance failures remain distinct from worker failures; stale leases recover; DB state transitions happen at most once per idempotency key; external duplicate replies after crash-after-send are acknowledged as a residual risk, not hidden.
  - `/start`, `/help`, `/settings` reply in `uz-Latn` and `ru`; language selection persists per Telegram chat.
  - No raw token/secret/update content in logs; tests prove it.
  - Telegram module contains no domain logic and no schema other than approved proposals.
  - Unit + PG tests pass; no changes to existing auth behavior.
- **Exclusions:** Account linking, Mini App session exchange, `initData` handling, notifications, Mini App frontend changes, BotFather setup/token creation, webhook registration in production, queue/worker service.

### Phase 2 — Account linking and authentication integration

- **Objective:** Implement the two canonical flows: an existing XDealer user links Telegram; a linked Telegram user gets an XDealer session from a verified Mini App launch. Preserve OTP and existing session/token semantics.
- **Deliverables (all proposed):**
  - `initData` verifier in `AuthModule`: strict parsing with duplicate-key/malformed rejection, canonical `data_check_string`, HMAC first, then `user` parse and `auth_date` freshness with trusted clock, size cap, uniform errors. Replay fingerprint is SHA-256 of purpose-prefixed verified canonical content, never `sha256(raw initData)`.
  - `telegram_init_replays` replay store keyed by `(purpose, fingerprint)` (`session`/`link`) with atomic claim, TTL at least 600 s, bounded cleanup, and raw `initData` never stored.
  - `telegram_link_challenges` table/service: challenge creation endpoint `POST /users/me/telegram/link/challenge`, bot `/start link_<token>` consumption using webhook `from.id`, Mini App `POST /users/me/telegram/link` using verified `initData` and purpose `link`.
  - `POST /telegram/session`: verify canonical HMAC/freshness, look up active linked user; unlinked returns `409 TELEGRAM_LINK_REQUIRED` without claiming any marker; linked atomically claims purpose `session` before issuing via existing `CredentialIssuanceService.issueForVerifiedIdentity({ authMethod: 'telegram' })` and returning existing token envelope.
  - Deterministic unlinked flow (architecture §6.4.1): after OTP, authenticated link with same fresh `initData` claims `link` and returns no tokens; Mini App then calls `/telegram/session` once more with same data to claim `session`; if expired/replayed, show reopen or offer challenge link. Fresh launch is required when data is no longer fresh or session marker is consumed.
  - Unlink `DELETE /users/me/telegram/link` with transactional `users.telegram_id = NULL` and revocation of `auth_method='telegram'` sessions + refresh tokens (new AuthModule repository/service method).
  - Rate limits for session exchange (approved 20/min IP where technically enforceable), challenge creation and link attempts; fail-closed auth policy.
  - Audit events for link/unlink/session/replay decisions via `AuditService` once names/payloads are approved; otherwise safe structured logs only.
  - Redaction tests merged/ported before accepting `initData`.
- **Dependencies:** Phase 1; schema/migration approval (DB-001); `initData` redaction; trusted-proxy readiness for per-IP limits (`ODR-R06`) or an explicitly accepted pilot limitation; audit event catalog decision.
- **Security requirements:**
  - Raw `initData` only in POST body; never in URL/log/storage; `initDataUnsafe` never trusted; reject duplicate keys/malformed input; verify HMAC over sorted canonical `data_check_string` before parsing user; hash only purpose-prefixed verified canonical content.
  - Replay purposes are separate: unlinked `409` claims nothing; successful `/telegram/session` must atomically claim `session` before issuance (never weakened); authenticated link claims `link` inside its transaction. One successful claim per purpose; raw input order never affects the fingerprint.
  - Phone OTP not bypassed; no auto account creation; no role/membership/grant changes; link endpoint issues no tokens; existing OTP session stays valid after link.
  - Numeric Telegram ID sole identity; unique conflict `TELEGRAM_ALREADY_LINKED` (new code proposal); generic client errors for invalid/expired/replayed `initData`.
  - Challenge short-lived (10 min), 256-bit random, hashed storage, atomic single-use, one active per user; replacement requires unlink first.
  - Unlink revokes Telegram sessions immediately; old Telegram cannot re-authenticate; OTP sessions remain.
  - Uniform error behavior; safe logging; rate limits; fail-closed auth.
- **Test requirements:** Verifier unit tests (valid/tampered/wrong token/missing or duplicate `hash`/duplicate keys/malformed encoding/large input/expired/future/malformed user); canonical fingerprint tests proving reordered query parameters and alternate raw encodings of the same signed field set map to one replay key; purpose separation tests; raw input never persisted/logged; replay unit + PG concurrency on `(purpose, fingerprint)`; unlinked `409` claims no marker; link claims `link`; post-link `/telegram/session` claims `session` once and a second attempt is rejected; issuance failure leaves `session` marker consumed (fail closed); link response issues no tokens and OTP session stays valid; expired data after OTP yields 401 and documented reopen/challenge fallback; challenge expiry/atomic consume/conflict/replacement/blocked-user; session issuance uses normal `UserSession` with `auth_method='telegram'`; unlink transaction revokes only Telegram sessions and their refresh tokens; no token in response logs; rate-limit 429 + `Retry-After`; security tests for cross-company access after Telegram login and no privilege escalation; end-to-end with fake Bot API + disposable PostgreSQL.
- **Acceptance criteria:**
  - Flow A works from web/Mini App challenge through bot `/start link_...`, and via authenticated Mini App link endpoint.
  - Flow B: linked user opens Mini App concept flow (API-level) and receives normal access/refresh tokens; unlinked gets `409 TELEGRAM_LINK_REQUIRED` with no replay marker consumed.
  - Unlinked OTP link path matches architecture §6.4.1: link succeeds with purpose `link`, post-link `/telegram/session` succeeds once with purpose `session` if `initData` is still fresh, otherwise reopen/challenge fallback; no token issuance from link endpoint.
  - Reordered-parameter, re-encoded, expired, tampered or replayed `initData` rejected; raw-string hash is not used; challenge single-use enforced under concurrency.
  - Telegram ID already linked to another user refused with no transfer; unlink revokes Telegram sessions and clears mapping.
  - All existing auth/authorization tests remain green; no changes to JWT claims or UserSession semantics.
- **Exclusions:** Mini App UI/theme/deep-link routing (Phase 3), notifications, account merge/support tooling, `requestContact`/phone sharing, admin bot features.

### Phase 3 — Mini App integration with existing Next.js frontend

- **Objective:** Open the existing Next.js XDealer app inside Telegram with safe session exchange, theme/viewport adaptation and launch routing, without a second frontend.
- **Deliverables (proposed):**
  - Telegram WebApp script loading and bootstrap provider (only when `window.Telegram.WebApp.initData` exists).
  - `initData` exchange to `POST /telegram/session` (once for linked launch; unlinked 409 → OTP → explicit link → one post-link `/session` as in §6.4.1), integrated with existing `MemorySessionStore`/`SessionProvider`; single-flight guard; missing/empty `initData` falls back to normal phone OTP; 401/409/reopen states.
  - `start_param` parser and router integration for allowlisted payloads; fallback `/select-company`.
  - Theme bridge (Telegram `themeParams` CSS variables + brand fallback), viewport/safe-area handling, `BackButton` integration, optional `MainButton` for a single primary action.
  - Locale behavior aligned with `User.preferredLanguage` for linked users and existing dictionaries; unlinked login path.
  - Launch-entry UI compatibility: menu button, inline keyboard `web_app` buttons, main Mini App and direct links are authenticated entry points; reply keyboard `web_app` and inline-mode launches with empty `initData` stay unauthenticated and use OTP fallback.
  - Mini App reload behavior: explicit user-facing "reopen from Telegram" state under current replay rules; no weakening of replay protection.
  - Tests and docs updates (separate documentation task for existing docs; code/tests in implementation task).
- **Dependencies:** Phase 2; owner approval to activate the Mini App (ADR-1/ADR-004); owner decision on session transport/reload (memory-only limitation vs BFF/cookie, `SEC-007`/`FE-001`); existing web routes stable.
- **Security requirements:** Never send/read `initDataUnsafe` for identity; send raw `initData` only in JSON body and only when non-empty (linked: once to `/session`; unlinked: `/session` 409 without marker, authenticated `/link` claims `link`, post-link `/session` claims `session` once); missing/empty `initData` never authenticates and falls back to phone OTP; no token in localStorage/sessionStorage/URL; existing Bearer transport and API authorization unchanged; strict `start_param` validation (UUIDs); no route injection; safe external links; theme params treated as untrusted display values only.
- **Test requirements:** Component tests for bootstrap states (no Telegram / empty or missing `initData` including reply keyboard/inline mode / linked / unlinked / invalid), single exchange, unlinked OTP → link → post-link exchange and 401 reopen fallback, no `initDataUnsafe` usage, memory session establishment; launch-entry compatibility cases; `start_param` parser tests; theme/footer/back-button tests; existing web unit tests; Playwright mocked Mini App launch with fake WebApp object and mocked API; no real Telegram in tests.
- **Acceptance criteria:**
  - Normal web behavior unchanged when Telegram script/initData absent.
  - Inside Telegram (test WebView or controlled staging), linked user gets a session and lands on the correct route from `start_param`; unlinked user completes OTP then link, gets a post-link session if data is fresh, or sees reopen/challenge fallback; missing/empty `initData` shows normal OTP login; invalid initData shows reopen message; reply keyboard launch is not treated as authenticated.
  - Theme/safe-area/back button behave acceptably on Android/iOS/desktop Telegram WebViews (manual verification required before pilot).
  - No second frontend build; no tokens in persistent browser storage; existing tests green.
- **Exclusions:** New business screens, admin dashboard in Mini App, cookies/BFF implementation unless separately approved, native apps, notifications.

### Phase 4 — Store and dealer journeys

- **Objective:** Confirm the existing store and dealer journeys work inside the Mini App with correct permissions, deep links and localization.
- **Deliverables (proposed):**
  - End-to-end wiring for existing journeys: company selection, store search, offer comparison, contact initiation and destination reveal, dealer offer list/create/edit/confirm/archive.
  - Deep-link targets for store/dealer/offer routes from bot buttons and (when Phase 5 lands) notifications.
  - Preserve existing permission behavior: store needs active membership + `search:read`/`contact:create`; dealer needs `offer:*` (and `dealer:staff_manage` for staff); region/eligibility/public offer checks unchanged.
  - Localized labels/errors in `uz-Latn` and `ru` for Mini App-specific states (reopen, link required, Telegram theme fallback).
  - No new business capability: no orders, payments, delivery, chat, or new offer rules.
- **Dependencies:** Phase 3; existing store/dealer web journeys stable; owner confirmation that dealer journey is in Mini App MVP scope.
- **Security requirements:** All access checks server-side via existing guards/provider; deep link is navigation only; safe destination links (`tel:`, `https://t.me/...` existing validation); no PII in URLs/logs; rate limits unchanged; no hidden bypass of store region validation or dealer company verification.
- **Test requirements:** API authorization tests for store/dealer routes after Telegram session (403/404 for foreign company, missing permission, pending/unverified dealer); existing web component tests; Playwright mocked journeys in Mini App mode (store search → offers → contact reveal; dealer offers); integration journey with disposable API/DB and fake Bot API; deep-link fallback tests.
- **Acceptance criteria:**
  - Store user can search, compare offers and initiate contact inside Mini App; destination reveal works; contact event recorded; rate limit behavior shown.
  - Dealer user can view/manage offers according to existing permissions; unauthorized users get existing access-denied states; unverified dealer cannot publish public offers (existing rules).
  - Deep links land correctly or fall back safely; all text localized uz-Latn/ru; existing tests green.
- **Exclusions:** Notifications (Phase 5), dealer price management via bot chat, admin moderation UI in Mini App, new product capabilities.

### Phase 5 — Notifications

- **Objective:** Deliver approved, privacy-safe Telegram notifications for existing product events with opt-in, dedupe, retries and delivery state.
- **Deliverables (proposed):**
  - `NotificationsModule` with `notifications`, `notification_deliveries`, `notification_preferences` tables/services (migration proposal).
  - Notification intents in the same transaction as existing business writes: new dealer contact request (`ContactEventsService`), dealer account moderation events (`AdminService` approve/reject/suspend/restore/reconsider). No price/promotion/subscription/payment notifications until those features/jobs exist.
  - Recipient resolution per approved policy (proposal: contact request → active dealer company members with `analytics:dealer`; moderation events → company primary user and `dealer_owner` members).
  - Delivery eligibility: linked `users.telegram_id`, `telegram_chats.bot_started_at`, not blocked, preference enabled. Never look up by `Dealer.telegramUsername`.
  - Bot `/settings` and Mini App settings API for explicit opt-in/opt-out per category; unlink cancels pending Telegram deliveries.
  - In-process DB poller/worker (single-instance pilot) with claim/locking and leased `sending` state, exponential backoff, Telegram `retry_after` handling, max attempts, permanent failure states (403/400), terminal `unknown` for ambiguous send after crash/timeout, pacing for Telegram limits (conservative <=1 msg/s per chat design rule, <=30 msg/s default free tier), no paid broadcasts.
  - Localized templates in `uz-Latn` and `ru` (welcome/help/settings/link/notification/unlink) with safe mini-app inline keyboard buttons/main Mini App/direct links (not reply keyboard for authenticated launch); no store PII unless owner approves.
  - Cleanup jobs for expired/old records.
- **Dependencies:** Phases 1, 2, 4; schema/migration approval (DB-001); owner decisions on notification recipients, content/privacy, opt-in defaults, retention, worker model; approved audit events if logged to audit.
- **Security requirements:**
  - No message sent before user started the bot and explicitly opted in to the category.
  - No duplicate notifications from retries of definite pre-acceptance failures: unique dedupe key (e.g., `contact_request:<contactEventId>` + recipient + channel); atomic leased delivery claim; DB transitions at most once per idempotency key. External send is not exactly-once: ambiguous crash, timeout or expired sending lease becomes terminal `unknown` and is not reclaimed for automatic resend under the proposed policy (at-most-once chosen, ODT-16).
  - No secrets/raw initData/full PII in templates, payloads, logs; safe failure codes only; chat/telegram IDs protected.
  - Permanent failures stop retries; blocked chats marked unreachable; rate limits respected; no marketing/broadcast.
  - Transactional intent: rolled-back business action cannot create a notification; committed action's intent survives process crash.
- **Test requirements:** Unit tests for intent creation in transaction, dedupe, eligibility (unlinked/not started/opted out/blocked), templates both locales, retry/backoff/`retry_after`/permanent failure, ambiguous timeout/crash or expired sending lease → terminal `unknown` with no automatic resend, cancellation on unlink, no PII in message/log; PG tests for unique constraints and polling lease claim under concurrency; integration test with fake Bot API verifying success/429/403/5xx/timeout; E2E contact → notification → deep link.
- **Acceptance criteria:**
  - Contact event creates one notification per eligible recipient; unlinked/not-started/opted-out/blocked recipients receive nothing; definite pre-acceptance failures retry without duplicates; ambiguous crash, timeout or expired sending lease becomes `unknown` and is not reclaimed for automatic resend.
  - Moderation events notify eligible dealer users with localized message and safe deep link; failures recorded and retried per policy; ambiguous sends may be lost without duplicate spam; no store personal data in messages.
  - Opt-out stops future deliveries immediately; unlink cancels pending deliveries.
  - Cleanup bounded; tests pass; no new infrastructure service.
- **Exclusions:** SMS fallback, marketing/broadcasts, price freshness reminders (no freshness job exists), subscription/payment notifications (not implemented), in-app notification UI beyond minimal API if not approved, paid broadcasts.

### Phase 6 — Security, integration E2E, operational readiness

- **Objective:** Prove the Telegram integration is secure, operable and ready for pilot, without waiving existing production gates.
- **Deliverables (proposed):**
  - Security validation report: `initData` abuse tests (canonical fingerprint, reordered/re-encoded replay, duplicate keys, purpose separation, unlinked 409 marker behavior), webhook spoof/replay/flood tests (lease recovery, in-flight duplicate, attempt cap), link conflict/replay/concurrency tests, unlink revocation proof, authorization/IDOR tests after Telegram login, launch compatibility/empty-`initData` fallback tests, log redaction scans, rate-limit tests.
  - Integration E2E suite: disposable PostgreSQL + API + web + fake Bot API stub; journeys 1–8 plus 3a; deterministic cleanup; no real Telegram/DevSMS/production access.
  - Staging verification runbook (operator): BotFather bot exists, token stored in protected environment, webhook registered with `secret_token`, `getWebhookInfo` checked, `/start` works, Mini App opens, link/unlink works, notification opt-in/delivery tested, secret/token rotation drill.
  - Monitoring/alerting additions aligned with approved channel (currently `INF-004` OPEN): webhook auth failures, update retries/failures, notification failures, Telegram 429/403, poller lag; no sensitive labels.
  - Deployment/rollback update (separate task): env keys, Nginx header/size/rate-limit notes, graceful shutdown of pollers, backup/restore coverage, incident runbook entries.
  - Retention/cleanup validation and operational owner sign-off.
- **Dependencies:** Phases 1–5 complete; existing infrastructure/ops gates (`SEC-001`, `SEC-002`, `SEC-003`, `DB-001`, `INF-001`, `INF-003`, `INF-004`) closed or explicitly accepted for pilot; approved monitoring/alert channel; production/staging access by operator.
- **Security requirements:** All Phase 1–5 security invariants verified with negative tests; no secret in logs/repo; webhook path excluded from blocking edge rate limits; trusted proxy measured before per-IP limits; rollback cannot leave live Telegram sessions after token rotation; audit and notification records retained per approved policy.
- **Test requirements:** Full CI (existing `verify`, `api-postgres`, `web-e2e` plus new Telegram tests); real staging smoke checklist executed by operator; alert delivery test; secret rotation drill; grace shutdown/container stop test; scan for raw initData/token/secret leakage.
- **Acceptance criteria:**
  - All automated tests pass in CI; security test matrix has evidence; no secret leakage found.
  - Staging end-to-end verification signed by operator and owner.
  - Monitoring/alerting for Telegram flows active; incident/rotation runbooks documented and drilled.
  - Pilot go/no-go decision recorded; existing production gates state unchanged unless separately closed.
- **Exclusions:** Deploying/merging in this task, production bot creation/token generation in this task, PR #1 changes, waiving existing security decisions, scope expansion to admin/broadcast/ordering features.

---

## 4. Dependencies and order

```mermaid
flowchart LR
    P0["Phase 0<br/>Architecture + owner decisions"] --> P1["Phase 1<br/>Bot foundation + webhook"]
    P0 --> DB["Schema/migration approval<br/>DB-001"]
    DB --> P1
    RED["initData redaction<br/>(port unmerged work)"] --> P2["Phase 2<br/>Linking + auth"]
    P1 --> P2
    P2 --> P3["Phase 3<br/>Mini App shell"]
    P3 --> P4["Phase 4<br/>Store/dealer journeys"]
    P2 --> P5["Phase 5<br/>Notifications"]
    P4 --> P5
    P1 --> P6["Phase 6<br/>Security + ops readiness"]
    P2 --> P6
    P3 --> P6
    P4 --> P6
    P5 --> P6
    TP["Trusted proxy ODR-R06"] -.-> LIM["Rate limits"]
    LIM --> P2
    LIM --> P6
```

- Phase 0 must close scope and decisions before Phase 1 starts; schema proposals need owner approval and migration-stage permission (`DB-001`).
- Phase 2 cannot start before `initData` redaction exists and is tested on the implementation baseline.
- Phase 2 per-IP rate limiting depends on trusted-proxy measurement (`ODR-R06`); until then, do not deploy per-IP assumptions to production; document the pilot limitation.
- Phase 3 needs explicit owner activation of the Mini App (`ADR-004` currently deferred).
- Phase 5 notification events are limited to existing product events; it depends on the approved recipient/privacy policy.
- Phase 6 does not waive any existing production readiness gate.

---

## 5. Risks

| Risk | Impact | Likelihood | Mitigation |
|---|---|---|---|
| Mini App stays deferred or scope is ambiguous | Phases 3–4 blocked | Medium | Phase 0 owner decision; architecture supports bot-only first slice if Mini App stays deferred |
| Schema freeze/migration not approved (`DB-001`) | New tables cannot land; phases stalled | High | Phase 0 data proposal review; keep data minimal; do not bypass schema governance |
| `initData`/token leaks in logs on current baseline (no dedicated initData redaction on `origin/main`) | Sensitive data exposure | Medium | Port/merge redaction and tests before Phase 2; log review and leak tests in Phase 6 |
| Bot token compromise | Forged `initData`, bot control | Low–Medium | Backend-only secret, rotation/revocation runbook, revoke Telegram sessions after rotation, monitoring |
| Webhook secret leak or spoofing | Fake updates, abuse | Low | Header-only secret, constant-time check, fail-closed, rotation procedure, edge protection |
| Replay/duplicate updates or race on challenges | Duplicate side effects, wrong link | Medium | Unique DB constraints, canonical `(purpose, fingerprint)` replay key, atomic claim/consume, leased inbox with owner-fenced finalize; PG concurrency tests |
| Raw-string replay fingerprint bypass | Reordered/re-encoded valid `initData` accepted again | Medium without fix | Verify HMAC over canonical sorted data-check-string; fingerprint only canonical content with purpose; reject duplicate keys; never store raw input |
| Webhook crash-after-reply | Rare duplicate bot reply | Low–Medium | DB transitions at most once per idempotency key; at-least-once replies documented; idempotent state handlers; no exactly-once message claim |
| Account linking abuse/confusion | Account takeover or denial | Medium | Authenticated challenge, server-verified Telegram ID, no client IDs, conflict refusal, no auto-transfer, unlink revocation |
| Mini App reload session loss | Poor UX for pilot users | High | Documented "reopen from Telegram" state; separately decide BFF/cookie transport (`SEC-007`/`FE-001`) |
| Notification spam or privacy leak | User trust, legal | Medium | Explicit opt-in, started-bot prerequisite, minimal content, recipient policy, opt-out, no marketing |
| Telegram rate limits / 429 / blocked bot | Missed notifications | Medium | Pacing, respect `retry_after`, retry/backoff, permanent failure state, eligibility re-check |
| Lost notification after ambiguous send, crash or expired sending lease | Dealer misses one Telegram notification | Low | Chosen at-most-once policy: terminal `unknown`, no automatic resend; notification intent remains; owner confirms ODT-16 or switches to at-least-once with duplicate risk |
| Single-instance in-process poller/limiter | Reliability/scale limits | Medium | Accepted for pilot (`ODR-R01`); documented; extraction/queue decision later |
| Trusted proxy unresolved (`ODR-R06`) | IP rate limits unreliable | High for production | Do not deploy per-IP assumptions; pilot scope and ops gates; identity limits where possible |
| Bot library choice / dependency policy | Rework or unnecessary dependency | Low | Phase 0 decision; minimal HTTP client is viable with Node 24 fetch |
| Scope creep into bot business management/admin/broadcast | Delay, security risk | Medium | Explicit exclusions in every phase; owner gate |
| WebView/theme differences on Android/iOS/desktop | UI issues | Medium | Theme fallback, safe-area handling, manual Telegram testing in Phase 3/6 |
| Existing production P0 gates still open | Pilot cannot start | High | Keep gates visible; Telegram work does not declare readiness |
| Old doc contradictions (grammY, secret path, broad notifications) | Confusion | Medium | Reconciled in docs/planning/TELEGRAM_PHASE_1B_FINAL_SPECIFICATION_V1.md, which is the canonical Phase 1B contract |

---

## 6. Owner decisions (all open unless already recorded elsewhere)

| ID | Decision | Recommendation | Blocks |
|---|---|---|---|
| ODT-01 | Is the Mini App activated for pilot/phase 1, or kept optional/deferred? | Activate for pilot scope after Phase 2; keep bot-only as fallback if deferred | Phases 3–4/5-Mini-App |
| ODT-02 | Accept ADR-1…ADR-7 or change specific decisions? | Approve as proposed | All implementation phases |
| ODT-03 | Approve proposed schema objects, migration path and retention (`Q-06`)? | Approve minimal tables; set bounded retention; wait for `DB-001` | Phases 1–2, 5 |
| ODT-04 | Notification events, recipients and content/privacy rules? | Contact requests to dealer members with `analytics:dealer`; moderation events to company primary user/dealer_owner; no store PII in messages; no events without implemented source | Phase 5 |
| ODT-05 | Notification worker model: in-process poller for pilot vs separate worker? | In-process DB poller, single instance, with row claiming for future multi-instance | Phases 1, 5 |
| ODT-06 | Webhook rate-limit policy and edge exception? | Authenticate by secret; no generic per-IP block on webhook; edge IP guard excludes path; internal limits on bot/update processing | Phase 1, 6 |
| ODT-07 | Mini App session transport for reload (`SEC-007`/`FE-001`)? | Accept memory-only + reopen UX for MVP, or approve same-origin BFF cookies separately before pilot | Phase 3 UX |
| ODT-08 | Telegram `requestContact`/shared phone usage? | Keep SMS OTP only (Q-04 default) | Phase 2, future |
| ODT-09 | Conflict policy for Telegram ID already linked to another XDealer user? | Refuse with generic conflict; manual support verification only; no auto-transfer/merge | Phase 2 |
| ODT-10 | Does blocking the bot revoke Telegram sessions? | No automatic session revocation (stops notifications only); stricter behavior optional | Phase 2/5 |
| ODT-11 | Bot username, BotFather ownership, token custody, secret rotation procedure, support contact destination? | Owner/operator owns BotFather; backend secret store; rotation runbook; static support link | Phases 1, 6 |
| ODT-12 | Bot library/dependency: grammY vs minimal HTTP client? | Minimal adapter with existing fetch for MVP unless a dependency is approved | Phase 1 |
| ODT-13 | Audit event names/payloads for Telegram link/link-reject/unlink/session/replay? | Approve minimal event catalog; otherwise safe logs only | Phase 2 |
| ODT-14 | Activate `initData` redaction work from unmerged branch or reimplement? | Port/merge the existing redaction rules and tests into the implementation baseline before Phase 2 | Phase 1/2 |
| ODT-15 | Dealer journey included in Mini App MVP? | Include existing dealer offer management using existing permissions; no new dealer features | Phases 4 |
| ODT-16 | External Telegram delivery trade-off: interactive replies at-least-once (rare duplicate), notifications at-most-once with terminal `unknown` (rare missed message) on ambiguous crash/timeout? | Accept as proposed; DB transitions happen at most once per idempotency key; no exactly-once message claim | Phases 1, 5, 6 |

---

## 7. Explicit non-goals

- Implementing the bot, Mini App bootstrap, webhook, notification module, schema or migrations in this planning task.
- Creating a Telegram bot through BotFather, obtaining a bot token, configuring `setWebhook`/menu buttons, or accessing real secrets.
- A second authentication system, a new JWT/session format, changing `AuthGuard`/token claims/refresh rotation, or bypassing phone OTP.
- Auto-creating XDealer users from Telegram, auto-linking by username/phone, auto-granting roles/memberships/permissions, or account merging/transfer.
- A separate Mini App frontend or Telegram-only business logic.
- Dealer price/offer management through bot chat, an admin/moderator bot console, support ticket system, broadcasts/marketing, Telegram payments/Stars, or paid broadcast limits.
- Notifications for features that do not exist (price freshness job, promotions, subscriptions, payments), SMS fallback, or notification content containing store PII without approval.
- In-platform ordering, checkout, payments, delivery, or dealer-to-dealer trading.
- Changing production Compose/Nginx/TLS/CI/Pull Request #1, merging this branch, modifying `chore/production-readiness-remediation`, or marking production readiness pass.
- Distributed rate limiting, multi-instance worker deployment or Redis/queue introduction without a separate approved decision.
- Editing existing docs/registers as part of implementation phases without a separate documentation task.

---

## 8. Roadmap acceptance (planning gate)

This roadmap is ready for owner review when:

- Every phase has objective, deliverables, dependencies, security requirements, test requirements, acceptance criteria and exclusions (done in this document).
- The smallest useful pilot slice is explicitly identified (done).
- All owner decisions affecting scope/security/data are listed with recommended options (done; none are approved by this document).
- No implementation, schema, environment, BotFather, webhook, secret, deployment or merge action is claimed or performed.
