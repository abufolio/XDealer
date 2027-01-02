# Telegram Bot + Mini App MVP — Implementation Readiness V1

- **Status:** Readiness review. Documentation and read-only repository inspection only. No implementation.
- **Date:** 2026-12-25
- **Branch:** `feat/telegram-bot-mvp`
- **HEAD:** `a8da1b4455c148aef164d163afdc597d66d7cbb0`
- **Architecture:** `docs/architecture/TELEGRAM_INTEGRATION_ARCHITECTURE_V1.md`
- **Roadmap:** `docs/planning/TELEGRAM_BOT_MVP_ROADMAP_V1.md`
- **Boundary:** Documentation only. No code, dependency, schema, migration, secret, webhook, production or PR change.
- **Canonical specification (2026-12-26):** `docs/planning/TELEGRAM_PHASE_1B_FINAL_SPECIFICATION_V1.md` controls Phase 1B contracts, schema, SQL, limits and owner decisions. This readiness document keeps the milestone and verdict view.

Labels: `[PROPOSED]` = recommendation requiring approval; `[UNRESOLVED]` = decision that must close before dependent work; `[BLOCKED]` = cannot proceed without an approval or external remediation.

## 1. Purpose

This document records the implementation readiness review for the Telegram Bot and Mini App MVP. It consolidates documentation consistency corrections, the repository implementation inventory, technology selection, owner decisions, the implementation sequence, and GO/NO-GO verdicts. It does not approve any owner decision and does not implement any code.

## 2. Documentation consistency corrections applied

The following corrections were applied to the existing Telegram documents before this readiness review:

- Removed the stale "no 200 before terminal" statement from the failure matrix. Webhook acknowledgement occurs after durable acceptance, independently of worker completion.
- Updated Journey 1 and Journey 2 sequence diagrams to distinguish webhook ingress, durable inbox acceptance, HTTP 200, poller claim, domain processing and external replies.
- Ensured the account-link worker receives only the stored challenge hash (`challenge_token_hash`); the raw token is hashed in transient ingress memory and is never persisted or logged.
- Worker attempt exhaustion is now described as poller-internal state. It does not generate a webhook HTTP response.
- Distinguished definite outbound rejection from ambiguous delivery failures. Definite pre-acceptance failures may retry with backoff; ambiguous transport failures (timeout, connection reset, 5xx) become terminal `unknown` and are not automatically retried.
- ODT-16 remains `[PROPOSED]` and `[UNRESOLVED]`.

No new architecture alternative was introduced.
## 3. Repository implementation inventory

Inspection target: `feat/telegram-bot-mvp` at `a8da1b4`. Production-readiness changes from PR #1 are not assumed to be present. The branch baseline includes the production remediation roadmap and OTP rate-limiting hardening, but `initData`-specific redaction is not present in `apps/api/src`.

### 3.1 Reusable services and extension points

| Area | Existing implementation | Reuse for Telegram |
|---|---|---|
| Application bootstrap | `apps/api/src/main.ts`, `app.factory.ts` | Add `TelegramModule` to `AppModule.register()` imports; keep `enableShutdownHooks()` and graceful shutdown. |
| Configuration | `apps/api/src/config/env.ts` (`validateConfig`, `loadConfig`) | Add Telegram keys with fail-closed validation when enabled; errors name keys only. |
| Database | `PrismaModule`, `PrismaService`, PostgreSQL, 3 migrations | Add proposed tables only after `DB-001` approval and migration review. |
| Authentication | `AuthModule` (global), `AuthGuard`, `PermissionsGuard`, `CredentialIssuanceService` | Reuse `issueForVerifiedIdentity({ authMethod: 'telegram' })`; add verifier, replay store, link service, revocation extension. |
| Sessions | `SessionRepository`, `SessionService`, refresh rotation, reuse detection | Add Telegram-only revocation method; keep existing session semantics. |
| Authorization | `PersistedAuthorizationProvider`, `PermissionsGuard` | No change. Telegram identity never grants permissions. |
| Audit | `AuditModule`, `AuditService.record(tx, input)` | Add Telegram audit event names only after owner approval (ODT-13). |
| Logging/redaction | `apps/api/src/logging/redaction.ts`, `logger.ts` | Port or add `initData`/`tgWebAppData` redaction and tests before Phase 2. |
| Trusted proxy | `trusted-proxy.ts`, `TRUSTED_PROXY_CIDRS` | Per-IP limits remain gated by `ODR-R06`. |
| Validation | `createValidationPipe()` (whitelist, unknown-field rejection) | Reuse for Telegram DTOs; body size caps at route/Nginx level. |
| Error handling | `AllExceptionsFilter`, approved error envelope | Reuse `TELEGRAM_INVALID_INIT_DATA`, `TELEGRAM_LINK_REQUIRED`; add `TELEGRAM_ALREADY_LINKED` only as proposal. |
| Rate limiting | Durable OTP limiter, in-memory contact limiter | Add Telegram limits as proposed; fail closed (`ODR-R03`). |
| CLI/cleanup | `apps/api/src/cli/cleanup-otp.ts` | Add bounded cleanup jobs for challenges, replays, updates, deliveries. |
| Health | `GET /api/v1/health`, `GET /health/ready` | Keep database-only readiness; Telegram is not a readiness dependency. |
| Testing | Vitest unit + PG integration (`test:pg`), disposable PostgreSQL | Add Telegram tests using existing harness and fake Bot API stub. |
| Web frontend | Next.js App Router, `SessionProvider`, `MemorySessionStore`, locale dictionaries | Add thin Telegram bootstrap layer only after Mini App activation. |
| Localization | `apps/web/src/messages/uz-Latn.ts`, `ru.ts` | Reuse dictionary shape for Mini App states. |
| Shared contracts | `packages/shared` (authorization catalog, health contracts) | Optional framework-free deep-link/start-param grammar if both web and API need it. |

### 3.2 Current gaps

- No `TelegramModule`, bot API client, webhook controller, update inbox, chat record, link challenge, replay store or notification module.
- No Telegram environment keys in `apps/api/src/config/env.ts`.
- No `initData` redaction in the API on this branch.
- No background worker abstraction beyond in-process services; pollers must be added with graceful shutdown.
- No second frontend build; Mini App remains optional/deferred (`ADR-004`).

## 4. Telegram technology selection

No dependency is installed in this task. The recommendation is based on the actual MVP requirements: a thin adapter, a normalized durable inbox, webhook ingress, mocked transport for tests, and no new infrastructure.

| Criterion | Native fetch adapter | grammY | Telegraf |
|---|---|---|---|
| Dependency footprint | None; uses Node 24 `fetch` | New dependency and transitive packages | New dependency and transitive packages |
| TypeScript compatibility | Native, no wrapper types | Strong TypeScript support | TypeScript support, but older patterns in examples |
| Webhook support | Direct control over request parsing, secret header, body caps and idempotency | Good webhook support, but framework owns part of the request lifecycle | Webhook support available, but less aligned with NestJS controller boundaries |
| Security | Full control over secret validation, redaction, logging and raw payload handling | Framework conveniences can hide request handling; must verify no raw payload logging | Similar framework risks; less direct control |
| Testability | Easy to replace with a mock transport; no framework mocking | Testable, but requires mocking framework internals or transport | Testable, but more framework coupling |
| Fit with durable inbox | Best fit: controller validates and commits acceptance; poller processes rows; transport is a replaceable dependency | Can be used, but its middleware model encourages inline handling unless deliberately bypassed | Less natural fit for a normalized inbox and lease-based poller |
| Maintenance | Small adapter code, owned by XDealer | Maintained library, but adds upgrade and security review burden | Maintained, but heavier and less needed for MVP |

**Recommendation:** Use a native Node.js `fetch`-based Bot API adapter behind a small transport interface. It matches XDealer's no-new-dependency posture, keeps webhook validation and redaction under XDealer control, and fits the durable normalized inbox. grammY or Telegraf can be reconsidered later only if Bot API complexity exceeds the small adapter or if a measured need appears.

## 5. Owner decision register

No decision below is marked approved. Routine engineering choices are separated from decisions requiring explicit owner approval.

| ID | Decision required | Options | Recommended option | Technical rationale | Security implications | MVP implications | Blocks implementation? | Required authorization |
|---|---|---|---|---|---|---|---|---|
| ODT-01 | Activate Mini App or keep deferred | Activate for pilot; keep bot-only; defer | Activate after Phase 2, with bot-only fallback | Reuses existing Next.js app and auth | Adds WebView attack surface and session/reload limits | Blocks Phases 3-4 if deferred | Yes for Phases 3-4 | Owner product decision |
| ODT-02 | Approve ADR-1 to ADR-7 | Approve as proposed; revise selected ADRs | Approve as proposed | Defines module placement, auth, webhook, notifications, launch | Affects trust boundaries and scope | Blocks all implementation phases | Yes | Owner + principal architect |
| ODT-03 | Approve proposed schema and migration path | Approve minimal tables; defer; reject | Approve minimal tables after `DB-001` | Needed for durable inbox, linking, replay, notifications | Affects retention, PII and integrity | Blocks Phases 1-2 and 5 | Yes | Owner + database owner |
| ODT-04 | Notification recipients and content | Contact requests to dealer members with `analytics:dealer`; moderation to primary user/dealer_owner; no store PII | As proposed | Limits notifications to existing product events | Prevents PII disclosure | Blocks Phase 5 | Yes | Owner + product/legal |
| ODT-05 | Notification worker model | In-process poller; separate worker | In-process DB poller, single instance | Matches `ODR-A01` and current topology | Shared process failure domain | Blocks Phases 1 and 5 | Yes | Owner + operations |
| ODT-06 | Webhook rate-limit policy and edge exception | Secret-only; generic per-IP block; edge IP guard | Authenticate by secret; no generic per-IP block on webhook | Telegram retries must not be blocked | Prevents spoofing and abuse | Blocks Phases 1 and 6 | Yes | Owner + infrastructure |
| ODT-07 | Mini App session transport for reload | Memory-only + reopen UX; same-origin BFF cookies | Memory-only for MVP | Avoids changing auth transport inside Telegram work | Cookie transport would need CSRF review | Affects Phase 3 UX only | No for API; yes for UX sign-off | Owner + security |
| ODT-08 | `requestContact` / shared phone | Keep SMS OTP only; allow Telegram phone sharing | Keep SMS OTP only | Preserves existing OTP flow | Avoids Telegram phone as identity shortcut | No current block | No | Owner |
| ODT-09 | Telegram ID already linked to another user | Refuse with generic conflict; manual support; no transfer | As proposed | Prevents account takeover and enumeration | Conflict handling and support policy | Blocks Phase 2 tests | Yes for Phase 2 | Owner + support policy |
| ODT-10 | Bot block revokes Telegram sessions | No session revocation; revoke on block | No automatic session revocation | Blocking is not proof of compromise | Limits blast radius but leaves sessions | No hard block | No | Owner |
| ODT-11 | Bot username, BotFather ownership, token custody, rotation, support contact | Owner/operator owns BotFather; backend secret store; rotation runbook; static support link | As proposed | Operational prerequisite | Token custody and rotation safety | Blocks Phases 1 and 6 | Yes | Owner + operations |
| ODT-12 | Bot library choice | Minimal HTTP client; grammY; Telegraf | Minimal HTTP client with Node 24 fetch | Lowest dependency and control | Easier redaction and request control | Blocks Phase 1 implementation start | Yes | Owner + engineering |
| ODT-13 | Audit event names and payloads | Approve minimal catalog; safe logs only | Safe logs only until approved | Audit names are not yet defined | Avoids unapproved audit schema | Blocks audit integration only | No | Owner |
| ODT-14 | `initData` redaction source | Port unmerged rules; reimplement | Port/merge existing redaction rules and tests | Baseline lacks dedicated `initData` redaction | Prevents secret/PII leakage | Blocks Phase 2 | Yes | Owner + engineering |
| ODT-15 | Dealer journey in Mini App | Include existing dealer offer management; exclude | Include existing dealer flows | Reuses existing permissions | No new privilege path | Blocks Phase 4 scope | Yes | Owner + product |
| ODT-16 | External Telegram delivery trade-off | Accept at-most-once notifications; switch to at-least-once | Accept as proposed | Defines ambiguous send outcome and `unknown` terminal state | Avoids duplicate spam; may lose one notification | Blocks Phase 5 and 6 | Yes | Owner |
| SEC-001/002/003, DB-001, INF-001/003/004 | Existing production readiness gates | Close or explicitly accept for pilot | Recognize as unchanged gates | Telegram work does not waive them | Production safety | Blocks production deployment only | Yes for production | Owner + operations |
| ODR-R06 | Trusted proxy measurement | Measure before per-IP limits; accept pilot limitation | Do not deploy per-IP assumptions | `req.ip` may be proxy IP | IP limits unreliable | Blocks production-grade per-IP limits | Yes for production | Owner + infrastructure |

## 6. Implementation sequence

No code is implemented in this task. The sequence below is a readiness plan with small, independently testable milestones. Items marked "no DB change" can proceed without schema or migration approval.

### Milestone 0 — Documentation and owner decisions (no code)
- Confirm ADR-1 to ADR-7 and ODT-01 to ODT-16.
- Reconcile old Telegram draft docs in a separate documentation task.
- Exit: owner decision register updated with approvals or explicit deferrals.

### Milestone 1 — Pure TypeScript foundation (no DB, no secrets, no Telegram)
- Add `packages/shared` or API-local types for the typed event envelope, deep-link grammar and safe error codes.
- Add pure normalizers and validators for Telegram updates.
- Add constant-time secret comparison helper and body size rules.
- Add redaction rules for `initData` and `tgWebAppData` (port existing unmerged work).
- Tests: unit tests for normalization, validation, redaction and secret comparison.

### Milestone 2 — Mock Bot API transport (no DB, no secrets, no Telegram)
- Define a `BotApiTransport` interface with `sendMessage`, `answerCallbackQuery`, `getWebhookInfo` and related methods.
- Implement a mock transport for tests.
- Implement message templates for `uz-Latn` and `ru`.
- Tests: transport contract tests and template completeness.

### Milestone 3 — Webhook ingress and durable acceptance (requires DB approval)
- Add `TelegramModule` as an adapter in `apps/api`.
- Add `POST /api/v1/telegram/webhook` with secret header validation, body size and type checks.
- Implement idempotent acceptance by `update_id`.
- Return 200 after durable acceptance; do not couple the response to worker state.
- Tests: secret rejection, malformed body, unsupported type, duplicate acceptance, acceptance failure handling.

### Milestone 4 — Inbox poller and lease lifecycle (requires DB approval)
- Add `telegram_webhook_updates` table and indexes.
- Implement claim, reclaim, finalize with fencing.
- Implement bounded retries and terminal `failed`.
- Add graceful shutdown for pollers.
- Tests: PG concurrency tests for claim, reclaim, fencing and attempt cap.

### Milestone 5 — Account linking (requires DB approval)
- Add `telegram_link_challenges` and `telegram_init_replays`.
- Implement challenge creation, bot `/start link_<token>` consumption by hash, and Mini App link endpoint.
- Implement unlink and Telegram-only session revocation.
- Tests: challenge single-use, conflict, replay, unlink, concurrency.

### Milestone 6 — Telegram session exchange (requires DB approval)
- Implement `initData` verifier and replay markers.
- Implement `/telegram/session` with unlinked 409 behavior.
- Issue sessions through `CredentialIssuanceService`.
- Tests: valid, tampered, expired, replayed and reordered `initData`.

### Milestone 7 — Mini App integration (requires ODT-01)
- Add Telegram bootstrap provider and `start_param` parser.
- Theme, viewport and BackButton integration.
- Reload handling with reopen state.
- Tests: component tests and Playwright mocked launch.

### Milestone 8 — Store and dealer journeys (requires Mini App activation)
- Wire existing store search, offer comparison, contact and dealer offer flows.
- Deep-link targets and fallback.
- Tests: authorization and IDOR after Telegram session.

### Milestone 9 — Notifications (requires ODT-04, ODT-16)
- Add notification tables and preferences.
- Add transactional intent creation for contact requests and moderation events.
- Implement poller, retry, `retry_after`, permanent failures and terminal `unknown`.
- Tests: dedupe, eligibility, templates, ambiguous send handling.

### Milestone 10 — Security, integration and operations (requires staging access)
- Full security matrix, E2E with fake Bot API, staging smoke, monitoring, rotation drill.
- Exit: pilot go/no-go decision.

### Module boundaries and proposed file structure

- `apps/api/src/telegram/`: `telegram.module.ts`, `telegram.controller.ts`, `telegram-webhook.service.ts`, `telegram-bot-api.client.ts`, `telegram-update-dispatcher.ts`, `telegram-commands/*`, `telegram-chat.repository.ts`, `telegram-templates.ts`.
- `apps/api/src/auth/`: `telegram-init-data.verifier.ts`, `telegram-link.service.ts`, `telegram-link.repository.ts`, `telegram-replay.store.ts`, Telegram-only revocation extension.
- `apps/api/src/notifications/`: `notifications.module.ts`, preference, intent, delivery and repository files.
- `apps/web/src/features/telegram/`: bootstrap provider, `start_param` parser, theme/viewport adapter.

### Typed event envelope

The normalized envelope contains `update_id`, `update_type`, `schema_version`, `event_type`, `telegram_user_id`, `chat_id`, and a validated minimal `payload`. For `/start link_<token>`, the payload stores only `challenge_token_hash`. State fields include `status`, `attempt_count`, `lease_owner`, `lease_expires_at`, `next_attempt_at`, `received_at`, `processed_at` and `last_error_code`. Raw Update JSON and unrestricted message text are never persisted.

### Strict event normalization

- Accept only approved update types.
- Process only private chats.
- Reject malformed JSON, duplicate keys, oversized bodies and unknown shapes.
- Normalize into approved command/callback schemas.
- Hash link tokens before persistence.

### Webhook secret validation contract

- Endpoint: `POST /api/v1/telegram/webhook`.
- Require one raw `X-Telegram-Bot-Api-Secret-Token` header occurrence; inspect `req.rawHeaders`.
- Compare in constant time with the Phase 1A validator.
- Missing, malformed, duplicate or wrong secret returns 401 with no processing.
- Ingress body limit is 65,536 bytes at Nginx and API; strict JSON with duplicate-key rejection; error precedence and safe bodies are in the canonical specification Sections 2 and 6.
- No secret in URL, query, path or logs.

### Hash-only account-link handoff

- The bot receives `/start link_<token>`.
- It hashes the raw token in transient ingress memory.
- It persists or forwards only `challenge_token_hash`.
- The worker calls `AuthModule.consumeLinkChallengeByHash(tokenHash, telegramUserId)`.
- The raw token is never stored or logged.

### Bot API transport abstraction

- Define a small transport interface.
- Implement a native fetch adapter.
- Implement a mock transport for tests.
- Keep transport replaceable without changing domain handlers.

### Localized command handlers

- Commands: `/start`, `/help`, `/settings`.
- Callbacks: language selection, notification opt-in/opt-out.
- Languages: `uz-Latn` and `ru`.
- No business logic in handlers; handlers call module services.

### Logging and privacy controls

- Never log raw `initData`, update JSON, message text, names, phone numbers, tokens or secrets.
- Log `update_id`, update type, status, attempt count, duration and safe error codes.
- Add `initData` redaction before accepting `initData`.
- Redaction failure remains fail-closed.

### Unit test strategy

- Pure normalizer and validator tests.
- Secret comparison tests.
- Template completeness tests for both locales.
- Redaction tests.
- Transport contract tests with the mock.
- Handler tests with mocked services.

### Database integration prerequisites

- `DB-001` is owner-accepted (closed 2026-12-25).
- `DB-002` is owner-accepted (closed 2026-12-26); not a Telegram prerequisite.
- Migration review and clean migration drill.
- PG concurrency tests for inbox, replay and challenge claims.
- Retention values approved (`Q-06`).

### Mini App integration prerequisites

- ODT-01 activates or defers the Mini App.
- ODT-07 selects session transport.
- Existing web routes and auth transport remain unchanged.
- Manual WebView testing on Android, iOS and desktop.

### Acceptance and rollback criteria

- All automated tests pass in CI.
- No secret or raw `initData` leakage in logs.
- Webhook invalid secret returns 401 with no side effects.
- Authenticated duplicate updates return 200 without duplicate side effects.
- Poller recovery and fencing are verified.
- Rollback removes Telegram module wiring without affecting existing auth, search, offers or contact flows.

## 7. Readiness verdicts

| Capability | Verdict | Blockers and required approvals |
|---|---|---|
| Pure TypeScript foundation | GO | None. Can proceed without DB, secrets or Telegram connectivity. |
| Mock Bot API integration | GO | None. Requires the transport interface and mock implementation only. |
| Durable PostgreSQL inbox | PARTIAL / OWNER-ACCEPTED THROUGH 1B.5B (1B.4A–1B.5B VIA DELEGATED ACCEPTANCE 2026-12-28); 1B.6 TESTING AUTHORIZED | Phase 1B.1 schema, Phase 1B.2 repositories and audit corrections, Phase 1B.3A ingress foundations and Phase 1B.3B webhook integration are owner-accepted. Phase 1B.3B controller/route/Nginx wiring is implemented and verified. Phase 1B.4A worker engine, Phase 1B.4B poller lifecycle, Phase 1B.5A bot UX/localization and Phase 1B.5B command handlers are implemented, locally verified and CI verified in remote run 52284799950 on branch fix/telegram-phase-1b-audit-corrections at dd6390ed9f9644cb465c3051017e9b6a422006ff. They were accepted on 2026-12-28 through Akbarshox under delegated authority from the Project Owner; Phase 1B.6 testing was authorized and Phase 1B.6.1 was authorized to implement. Phase 1B.7–1B.8, live connectivity, deployment and Database Freeze remain pending or NO-GO. Evidence: `docs/database/TELEGRAM_PHASE_1B_VERIFICATION_REPORT_V1.md`. |
| Account linking | NO-GO | Database approval plus ODT-02, ODT-03, ODT-09 and ODT-14. |
| Telegram session exchange | NO-GO | Database approval plus ODT-02, ODT-03 and ODT-14. |
| Mini App integration | NO-GO | ODT-01 and ODT-07; no Mini App activation without owner approval. |
| Notifications | NO-GO | ODT-04 and ODT-16, plus database approval. |
| Real Telegram connectivity | NO-GO | ODT-11, BotFather setup, token custody, webhook registration and staging access. |
| Production deployment | NO-GO | Existing gates SEC-001, SEC-002, SEC-003, INF-001, INF-003, INF-004, ODR-R06, Database Freeze NO-GO and Telegram-specific security validation. DB-001/DB-002 are closed. |

### 7.1 Verdict summary

- The pure TypeScript foundation and mock transport can start now.
- Any durable database work requires owner and database approval.
- Account linking and session exchange require schema approval and `initData` redaction.
- Mini App work requires explicit owner activation.
- Notifications require recipient/content approval and the delivery trade-off decision.
- Real Telegram connectivity and production deployment remain blocked by operational prerequisites.

## 8. Phase 1A isolated implementation status

Phase 1A adds isolated TypeScript components and mock-based tests only. It does not register an active Telegram module, add schema, install dependencies, register webhooks, issue sessions or connect to Telegram.

### 8.1 Exact files added

- `apps/api/src/telegram/telegram.types.ts`
- `apps/api/src/telegram/telegram-update-normalizer.ts`
- `apps/api/src/telegram/telegram-webhook-secret.ts`
- `apps/api/src/telegram/telegram-bot-api.transport.ts`
- `apps/api/src/telegram/telegram-responses.ts`
- `apps/api/src/telegram/telegram.module.ts`
- `apps/api/src/telegram/index.ts`
- `apps/api/src/telegram/telegram-update-normalizer.test.ts`
- `apps/api/src/telegram/telegram-webhook-secret.test.ts`
- `apps/api/src/telegram/telegram-transport.test.ts`
- `apps/api/src/telegram/telegram-responses.test.ts`

### 8.2 Component contracts

- `normalizeTelegramUpdate(input: unknown)` returns `accepted`, `ignored` or `rejected`. It never retains the original update, never returns unrestricted message text, and stores only `challengeTokenHash` for `/start link_<token>`.
- `validateTelegramWebhookSecret(configuredSecret, providedHeader)` performs constant-time comparison for equal-length inputs and returns safe failure codes only.
- `TelegramBotApiTransport` exposes `sendMessage` and `answerCallbackQuery`. `MockTelegramBotApiTransport` deterministically simulates `sent`, `rate_limited`, `rejected`, `failed` and `ambiguous`.
- `buildTelegramResponse` and `telegramResponseBuilders` provide `uz-Latn` and `ru` responses for `/start`, `/help`, `/settings`, language selection and link success/conflict/expired outcomes.
- `TelegramModule` is an inactive boundary and is not registered in `AppModule`.

### 8.3 Validation results

- Telegram foundation unit tests: 4 files, 47 tests, all passed (current after closure corrections).
- API unit tests: 1120 tests passed, 0 failed.
- API typecheck: passed.
- API build: passed.
- Targeted lint for `apps/api/src/telegram`: passed, 0 errors.
- `git diff --check`: passed.
- Dependency boundary negative tests: passed. `pnpm check:boundaries` still reports pre-existing unresolvable web module imports caused by missing hoisted web dependencies in this environment; no new Telegram module boundary violation was introduced.
- Reconciliation (2026-12-25, merged main `60d1ebfdc680052efd575a363c730053004f7a72`): `apps/web/node_modules` now contains `react` and `next`; `pnpm check:boundaries` passes with 0 violations (354 modules, 1471 dependencies). The earlier 48 `[no-unresolvable]` web imports do not reproduce on merged main and were worktree-specific (missing `apps/web/node_modules`), not a Telegram code defect.

### 8.4 Remaining blockers and owner decisions

Owner approvals recorded on 2026-12-25:

- ODT-01, ODT-02, ODT-04, ODT-05, ODT-06, ODT-07, ODT-08, ODT-09, ODT-10, ODT-12, ODT-13, ODT-14, ODT-15 and ODT-16 are approved.
- ODT-03, ODT-11 operational policy, retention, poller defaults, ingress contract and final schema were approved on 2026-12-26 (decisions A-F with corrections TG-R01 through TG-R08). Phase 1B.1 schema was owner-accepted on 2026-12-26. Phase 1B.2 correction evidence and Phase 1B.3A ingress foundations are owner-accepted; Phase 1B.3B webhook integration is owner-accepted. Phase 1B.4A worker engine, Phase 1B.4B poller lifecycle, Phase 1B.5A bot UX/localization and Phase 1B.5B command handlers are implemented, locally verified and CI verified (run 52284799950 at dd6390ed9f9644cb465c3051017e9b6a422006ff). They were accepted on 2026-12-28 through Akbarshox under delegated authority from the Project Owner; Phase 1B.6 testing was authorized and Phase 1B.6.1 was authorized to implement. Phase 1B.7–1B.8 and live connectivity remain pending separate authorization; production activation and deployment remain unauthorized. Evidence: `docs/database/TELEGRAM_PHASE_1B_VERIFICATION_REPORT_V1.md`.
- Actual live Telegram connectivity, credential provisioning, webhook registration and operational verification remain pending separate authorization.
- `initData` redaction and verification remain required before account linking or session exchange.
- Real Telegram connectivity, webhook registration, production deployment and Mini App activation remain blocked.
- Architecture approval does not authorize schema changes, migrations, database operations, dependency installation, real Telegram requests, secrets or deployment.
- DB-001 is owner-accepted (closed 2026-12-25) and DB-002 is owner-accepted (closed 2026-12-26); Database Freeze remains NO-GO. No production-readiness gate is waived.

Phase 1 is not complete. Phase 1A foundation in this section is implemented and hardened; later Phase 1B status is recorded in `docs/database/TELEGRAM_PHASE_1B_VERIFICATION_REPORT_V1.md`.

## 9. Phase 1A foundation hardening dispositions

### 9.1 TG-001 and TG-002 — callback normalization

Disposition: fixed in the isolated foundation.

- Callback query identifiers are validated as non-empty strings with a maximum length of 256.
- The normalized language callback payload now includes `callbackQueryId`.
- Supported callbacks require an explicit validated private chat context.
- A private chat ID is never inferred from the sender ID when message context is absent.
- Inline-mode callbacks without message context are ignored.
- Malformed supported callbacks are rejected.
- Sender and chat identity consistency checks are preserved.

### 9.2 TG-003 — webhook secret validation

Disposition: fixed in the isolated foundation.

- Configured and incoming secrets are checked against the official 1 to 256 character alphabet `A-Z`, `a-z`, `0-9`, `_`, `-`.
- Empty, invalid, oversized, whitespace-containing and prohibited-character values are rejected.
- Multiple header values and comma-joined duplicate values are rejected.
- Constant-time comparison remains used for equal-length valid inputs.
- The validator cannot detect duplicate raw header occurrences after normalization; the future HTTP ingress must detect them before calling the validator.

### 9.3 TG-004 — canonical link token validation

Disposition: fixed in the isolated foundation.

- The token must be unpadded Base64URL, exactly 43 characters, and decode to exactly 32 bytes.
- Decoded bytes are re-encoded and compared for canonical equality.
- Padding and noncanonical encodings are rejected.
- SHA-256 hashes the canonical encoded 43-character token text, not the decoded bytes.
- This keeps hashing compatible with the proposed challenge creation contract.
- Only `challengeTokenHash` is returned.

### 9.4 TG-005 — command grammar

Disposition: fixed in the isolated foundation.

- Supported commands are accepted only in exact private-chat form.
- Arbitrary `@username` suffixes are not silently stripped.
- Suffixed commands are rejected as unsupported.
- Leading or trailing whitespace, repeated internal whitespace, extra arguments and unsupported payloads are rejected.

### 9.5 TG-006 and TG-008 — transport contracts

Disposition: fixed in the isolated foundation.

- `TelegramTransportResult` is a discriminated union.
- Outcomes are `message_sent`, `callback_answered`, `rate_limited`, `rejected`, `permanent_failure` and `ambiguous`.
- Each outcome permits only its appropriate fields.
- Rate limiting requires a positive safe-integer retry delay.
- Rejection and permanent failure use safe enumerated codes.
- Ambiguous delivery uses a safe reason code.
- Generic network errors, timeouts and 5xx responses are not automatically classified.
- Unrestricted provider descriptions are not exposed.

### 9.6 TG-007 — normalized event contracts

Disposition: fixed in the isolated foundation.

- `TelegramNormalizedEvent` is a discriminated union.
- `updateType`, `eventType`, payload kind, command and schema version correspond.
- A language callback cannot be constructed with a start-link payload.
- `TELEGRAM_SCHEMA_VERSION` is used consistently.
- Ambiguous top-level update combinations are rejected instead of selecting one arbitrarily.
- Unnecessary aliases were removed; the public surface remains small.

### 9.7 TG-009 — boundary validation blocker

Disposition: documented environmental blocker; no code change.

Command run:

`pnpm check:boundaries`

Result: failed with 48 `[no-unresolvable]` violations, all for web imports of `react` and `next`.

Evidence:

- `node_modules/react` and `node_modules/next` are absent at the repository root.
- React and Next.js exist only under `node_modules/.pnpm`.
- `apps/web/node_modules` is absent.
- Manifest policy passed with 0 violations.
- The failure reproduces on the unmodified branch and is not caused by Telegram files.
- This is an incomplete or non-hoisted workspace installation layout in the current worktree, not an actual dependency violation or Telegram code defect.

The full boundary check is not reported as PASS.

Reconciliation (2026-12-25, merged main `60d1ebfdc680052efd575a363c730053004f7a72`): on merged main `apps/web/node_modules` contains `react` and `next`; `pnpm check:boundaries` passes with 0 violations. The 48 web imports do not reproduce. The earlier failure was worktree-specific.

### 9.8 Validation results

- Telegram foundation unit tests: 4 files, 47 tests, all passed.
- API unit tests: 1120 tests passed, 0 failed.
- API typecheck: passed.
- API build: passed.
- Targeted lint for `apps/api/src/telegram`: passed, 0 errors.
- `git diff --check`: passed.
- Boundary negative tests: passed.
- Manifest checks: passed.
- `pnpm check:boundaries`: failed due to the pre-existing environmental blocker described above (reconciled on merged main: passes with 0 violations).

### 9.9 Phase 1A completion status

Phase 1A isolated foundation hardening is complete.

- No active Telegram module is registered.
- No database, schema, migration or production change was made.
- No dependency was installed.
- No real secret or Telegram API request was used.
- Full Phase 1 integration remains blocked by unresolved owner decisions and environmental prerequisites.

## 10. Phase 1A closure corrections

### 10.1 Secret validation closure

- The permitted alphabet is now enforced character by character.
- The validator no longer relies on `$` semantics for a final line terminator.
- Trailing LF, CRLF, Unicode line separators, tabs, whitespace and control characters are rejected for both configured secrets and incoming headers.
- Configured invalid values return `TELEGRAM_WEBHOOK_SECRET_EMPTY`.
- Incoming invalid values return `TELEGRAM_WEBHOOK_SECRET_MALFORMED`.

### 10.2 Mock transport closure

- `sendMessage` defaults to `message_sent`.
- `answerCallbackQuery` defaults to `callback_answered`.
- A method cannot return the other method's successful result.
- Invalid queued results still fail construction.
- Regression tests cover both defaults and incompatible queued results.

### 10.3 Exact command grammar closure

- Link commands require an ASCII space separator.
- Tabs, newlines and other Unicode whitespace separators are rejected.
- Ordinary unsupported messages remain `ignored` with `unsupported_command` or `unsupported_message`.
- Malformed supported commands remain `rejected` with `TELEGRAM_MALFORMED_MESSAGE`.
- Extra arguments and non-link payloads to supported commands are rejected.

### 10.4 Boundary validation closure

Disposition: TG-009 remains open.

- `pnpm check:boundaries`: failed with 48 `[no-unresolvable]` violations.
- All 48 violations are web imports of `react` and `next`.
- Manifest policy: 0 violations.
- `apps/web/node_modules`: absent.
- Root `node_modules/react` and `node_modules/next`: absent.
- React 19.3.1 and Next.js 16.5.1 exist under `node_modules/.pnpm`.
- No Telegram file is involved in any boundary violation.
- No dependency, manifest, lockfile, boundary rule or web code was changed.

### 10.5 Phase 1A closure validation

- Telegram foundation unit tests: 4 files, 47 tests, all passed.
- API unit tests: 1120 tests passed, 0 failed.
- API typecheck: passed.
- API build: passed.
- Targeted lint for `apps/api/src/telegram`: passed, 0 errors.
- Boundary negative tests: passed.
- Manifest checks: passed.
- `git diff --check`: passed.
- `pnpm check:boundaries`: failed due to the pre-existing environmental blocker documented in section 9.7 and 10.4.

### 10.6 Phase 1B gate conditions

Phase 1B is not implemented. It may start only after:

- ODT-02 architecture approval.
- ODT-03 schema and migration approval.
- DB-001 closure or explicit acceptance.
- Migration review and clean migration drill.
- Approved retention values.
- ODT-14 `initData` redaction source decision and implementation.
- ODT-11 BotFather and token custody readiness for any real Telegram operation.

No schema, migration, database operation, dependency installation, active module registration, real secret, Telegram API request, webhook registration, Mini App integration, notification implementation or production change was made.

## 11. Owner approvals recorded 2026-12-25

Approved decisions:

- ODT-01: Activate Telegram Mini App for the pilot after Phase 2, with bot-only fallback.
- ODT-02: Approve ADR-1 through ADR-7 as the current Telegram architecture direction.
- ODT-04: Approved proposed notification recipients and minimal content without store personal information.
- ODT-05: PostgreSQL-backed in-process poller for the single-instance MVP.
- ODT-06: Webhook secret authentication, dedicated ingress protection and no inappropriate generic per-IP blocking of Telegram deliveries.
- ODT-07: Memory-only session transport for the MVP, with explicit reload/reopen UX.
- ODT-08: Preserve existing SMS OTP as the canonical phone verification mechanism.
- ODT-09: Refuse conflicting Telegram account links; no automatic account transfer or merge.
- ODT-10: Blocking the bot does not automatically revoke Telegram-authenticated sessions.
- ODT-12: Native Node.js fetch-based Bot API transport without a new bot framework.
- ODT-13: Safe structured logging; defer new audit event catalog approval.
- ODT-14: Port or adapt existing initData-aware redaction and associated tests.
- ODT-15: Include existing authorized dealer journeys in the Mini App.
- ODT-16: At-most-once notification delivery after potentially accepted sends; ambiguous delivery and expired sending leases become terminal unknown without automatic resend. Interactive replies retain bounded retry attempts with possible duplicates.

Unresolved decisions:

- ODT-03: approved 2026-12-26 for exactly two tables, one additive fifth migration and isolated verification; Phase 1B.1 technically complete pending final owner acceptance.
- ODT-11: operational policy approved 2026-12-26; actual credential provisioning, live connectivity and operational verification remain pending separate authorization.

Approval boundary:

- Architecture approval does not authorize schema changes.
- Architecture approval does not authorize migrations.
- Architecture approval does not authorize database operations.
- Architecture approval does not authorize dependency installation.
- Architecture approval does not authorize real Telegram requests.
- Architecture approval does not authorize secrets or deployment.
- DB-001 is CLOSED (owner-accepted 2026-12-25); DB-002 is CLOSED (owner-accepted 2026-12-26); DB-003 is COMPLETE. Database Freeze remains NO-GO.

## 12. Mock transport cleanup note

The mock transport `setDefaultResult` method currently always throws. It is unused and may be removed in the next authorized code change. No application code was modified in this database review.
