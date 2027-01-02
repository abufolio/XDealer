# Telegram Owner Decisions V1

- **Status:** Decision register. Decisions A-F for Phase 1B were approved by the Project Owner on 2026-12-26 (ODT-03 and ODT-11 operational policy included). Live Telegram connectivity remains not authorized.
- **Branch:** `feat/telegram-bot-mvp`
- **Purpose:** Prepare owner decisions required for Phase 1B and later phases.
- **Rule:** Architecture approval is not authorization for schema changes, migrations, database operations, real Telegram calls or deployment.

## Phase 1B canonical decision package

The consolidated Phase 1B owner decision package (ODT-03 scope, ODT-11 operational policy, retention, poller defaults, ingress contract, final two-table schema with corrections TG-R01 through TG-R08) is in `docs/planning/TELEGRAM_PHASE_1B_FINAL_SPECIFICATION_V1.md` Section 11. The Project Owner approved A-F on 2026-12-26. Actual live connectivity, credential provisioning and operational verification remain pending separate explicit authorization.

## Approval status recorded 2026-12-25 and 2026-12-26

Approved on 2026-12-25:

- ODT-01, ODT-02, ODT-04, ODT-05, ODT-06, ODT-07, ODT-08, ODT-09, ODT-10, ODT-12, ODT-13, ODT-14, ODT-15, ODT-16.

Approved on 2026-12-26 (Phase 1B decisions A-F):

- A / ODT-03: exactly `telegram_chats`, `telegram_webhook_updates`, one additive fifth migration, User back-relation and isolated PostgreSQL 16 verification. No existing SQL table modification. No Phase 2 or Phase 5 tables.
- B / ODT-11 operational policy: `@X_DealerBot`, Project Owner owns the bot, one bot for development and pilot, test bot deferred, backend-only secret custody, separate Bot API token and webhook secret, no credentials in Git/logs/AI conversations, documented rotation procedure, owner-only Telegram ID allowlist for initial live testing. Live connectivity, credential provisioning and real webhook registration remain pending separate explicit authorization.
- C / Retention: 30 days after `terminal_at` for terminal updates; 30 days after `unlinked_at` for unlinked chats; 30 days after `users.deleted_at` for soft-deleted user chats; 30 days after `last_interaction_at` for never-linked guest chats; active linked chats while legitimately linked; 24 hours after expiry/consumption for link challenges; 10 minutes after expiry for replay markers; 90 days after terminal state for notification records. Phase 2/5 implementation is not authorized.
- D / Poller defaults: single in-process poller, 1 s poll, 30 s lease, handler target below 2 s, max 5 attempts, backoff 2/4/8/16 s, jitter 0–999 ms, cleanup batch 100; increment `attempt_count` once per claim/reclaim; terminal states never auto-reclaimed; never shorten a legitimate Telegram `retry_after` to 60 seconds; preserve ODT-16.
- E / Webhook ingress: exact path, header-only secret auth, 65,536-byte limit, strict UTF-8/JSON with duplicate-key rejection at every depth, raw duplicate secret-header rejection, compression rejection, safe error codes, no raw payload or credential logging. Nginx may return 413 before API authentication. Implementation is a later milestone.
- F / Final schema approved with TG-R01 through TG-R08 corrections. Phase 1B.1 implementation is covered by `docs/database/TELEGRAM_PHASE_1B_SCHEMA_IMPLEMENTATION_REPORT_V1.md`.

## Phase 1B.1 acceptance and Phase 1B.2 authorization (2026-12-26)

The Project Owner accepted Phase 1B.1 technical completion on 2026-12-26 for the two Telegram tables, fifth additive migration, Prisma models, schema tests and isolated verification. The same authorization covers Phase 1B.2 implementation of `TelegramInboxRepository`, `TelegramChatRepository`, their minimal types/mappers, unit tests, PostgreSQL integration/concurrency tests, documentation and verification report. It does not authorize production deployment, Database Freeze, live Telegram connectivity or later milestones. Local verification is recorded in `docs/database/TELEGRAM_PHASE_1B_REPOSITORY_IMPLEMENTATION_REPORT_V1.md`; no GitHub CI run is claimed by this task.

## Phase 1B.3B authorization (2026-12-26)

The Project Owner accepted Phase 1B.2 and Phase 1B.3A technical completion on 2026-12-26 and authorized Phase 1B.3B NestJS webhook integration, explicit parser ordering, controller/service, conditional TelegramModule registration, durable inbox acceptance, exact Nginx location, HTTP/PostgreSQL/proxy verification, documentation, focused commits and push. Live Telegram connectivity, real credentials, deployment, poller implementation and later phases remain unauthorized. Database Freeze remains NO-GO.

## Phase 1B.3B final owner acceptance (2026-12-26)

The Project Owner accepted the technical completion of Telegram Phase 1B.1, Phase 1B.2, Phase 1B.3A and Phase 1B.3B on 2026-12-26. Phase 1B.3B acceptance is subject to final successful validation and merge conditions in the authorized final regression task. PR #4 on branch feat/telegram-phase-1b-webhook-integration contains the implementation. Live Telegram connectivity, real credentials, deployment, poller implementation, Phase 1B.4 and later phases remain unauthorized. Database Freeze remains NO-GO.

## Delegated Phase 1B.4A–1B.5B acceptance and Phase 1B.6 testing authorization (2026-12-28)

Technical coordination for this decision package was delegated by the Project Owner to Akbarshox. Akbarshox explicitly confirmed the decisions below under that delegated authority on 2026-12-28. These are delegated confirmations recorded through Akbarshox; they are not a direct personal approval statement by Abdulaziz. Earlier authorization history in this register and in the implementation reports is preserved unchanged. This record does not retroactively add or rewrite earlier approvals.

Confirmed under delegated authority on 2026-12-28:

- Phase 1B.4A — Worker engine: ACCEPTED.
- Phase 1B.4B — Poller lifecycle: ACCEPTED.
- Phase 1B.5A — Bot UX and localization: ACCEPTED.
- Phase 1B.5B — Command handlers: ACCEPTED.
- Phase 1B.6 — Integration testing: AUTHORIZED FOR TESTING.
- Phase 1B.6.1 — Telegram log-redaction regression tests: AUTHORIZED TO IMPLEMENT.

Supporting evidence reviewed:

- Local offline verification (typecheck, ESLint, architecture boundaries, 1407 API unit tests, 276 Telegram unit tests).
- Isolated PostgreSQL 18.7 verification (5 migrations applied, 19 integration files / 241 tests passed).
- Isolated PostgreSQL 16 verification (5 migrations applied, 19 integration files / 241 tests passed; required SIGTERM 1 passed, 0 skipped).
- GitHub Actions run 52284799950 on PR #6.
- Verified implementation commit `dd6390ed9f9644cb465c3051017e9b6a422006ff`.
- 241 PostgreSQL integration tests passed.
- Required SIGTERM subprocess test: 1 passed, 0 skipped.

Still unchanged and not authorized by this record:

- Phase 1B.7 CI acceptance authorization and acceptance remain pending and require a separate owner decision record.
- Phase 1B.8 controlled live connectivity remains pending and blocked on explicit separate authorization.
- Phase 2 linking and authentication remain deferred; account linking remains intentionally disabled (`linking_disabled`).
- Production Telegram transport remains disabled; real Telegram connectivity remains disabled.
- Database Freeze remains NO-GO; production deployment is prohibited.
- Authorization for Phase 1B.6 covers testing only. Phase 1B.6.1 authorizes implementation of the log-redaction regression test file only; production runtime code changes are not authorized.

## Phase 1B.4A authorization (2026-12-26)

The Project Owner accepted Phase 1B.3B final technical completion on 2026-12-26 following PR #4 merge and post-merge main CI, and authorized Phase 1B.4A implementation of the independently callable single-update worker engine and retry policy. This does not authorize automatic background polling, real Telegram connectivity, production activation, Phase 1B.4B, Phase 1B.5 or later phases. Database Freeze remains NO-GO.

## Phase 1B.2 audit corrections and Phase 1B.3A authorization (2026-12-26)

The Project Owner authorized a bounded Phase 1B.2 correction (REP-R01 through REP-R05) and Phase 1B.3A strict webhook ingress foundations on 2026-12-26. Phase 1B.2 final owner acceptance was granted on 2026-12-26 after review of the correction evidence, and Phase 1B.3B was authorized separately. Phase 1B.3A covers independently testable strict JSON decoding, raw secret-header occurrence validation, content-type/encoding validation, bounded raw body reading, ingress validation orchestration, safe response contracts and Telegram environment configuration. The actual webhook endpoint stays inactive; webhook controller/repository integration, Nginx changes, poller, handlers, live connectivity, deployment and Database Freeze remain outside this authorization. Evidence is recorded in `docs/database/TELEGRAM_PHASE_1B_INGRESS_FOUNDATION_IMPLEMENTATION_REPORT_V1.md`.

Still not authorized: real Telegram API connectivity, webhook registration, credential provisioning, webhook/poller/handler implementation, deployment, Database Freeze and any existing database access outside isolated disposable verification.

Architecture approval does not authorize schema changes, migrations, database operations, dependency installation, real Telegram requests, secrets or deployment.

DB-001 is CLOSED — owner-accepted 2026-12-25; Database Freeze remains NO-GO.
DB-002 is CLOSED — owner-accepted 2026-12-26 (six CHECK constraints added; 17 total; CI migration replay Variant B accepted).
DB-003 is COMPLETE — migration replay confirmed.
DB-004, DB-005 and DB-006 remain OPEN.
No production-readiness gate is waived.

## Confirmed operational decisions (ODT-11 operational policy approved 2026-12-26; live connectivity pending)

Recorded on 2026-12-25 by the Project Owner. These confirm only the bot
identity and topology. They do not approve token custody, rotation or
operational connectivity.

Confirmed:

- Bot username: `@X_DealerBot`.
- Bot ownership: Project Owner.
- One Telegram bot for the current development and initial pilot period.
- A separate test bot is deferred.

ODT-11 operational policy (backend-only custody, rotation procedure, owner Telegram ID allowlist, separate Bot API token and webhook secret) is approved on 2026-12-26. Actual credential provisioning, live connectivity, webhook registration and operational verification remain pending separate explicit authorization and block real Telegram use.

## Approved operational safeguards (2026-12-26)

Approved as operational policy; actual provisioning and live connectivity remain pending.

- Backend-only secret storage.
- No credentials in source control.
- No credentials in AI conversations.
- Token rotation procedure.
- Owner-only Telegram ID allowlist during initial live testing.
- No public activation before readiness review.

## Decision categories

- Product and architecture decisions.
- Security decisions.
- Database and migration decisions.
- Operational decisions.
- Routine engineering choices.

## ODT-01 through ODT-16

| ID | Category | Decision | Current proposal | Dependencies | Consequences | Blocks Phase 1B? |
|---|---|---|---|---|---|---|
| ODT-01 | Product and architecture | Activate Mini App or keep deferred | Activate after Phase 2, with bot-only fallback | ODT-02, ODT-07 | Determines Mini App scope and fallback UX | No for API Phase 1B; yes for Phase 3+ |
| ODT-02 | Product and architecture | Approve ADR-1 to ADR-7 | Approve as proposed | None | Defines module placement, auth, webhook, notifications and launch | Yes |
| ODT-03 | Database and migration | Approve proposed schema and migration path | Approve minimal tables after DB-001 | DB-001, migration review | Enables durable inbox, linking, replay and notifications | Yes |
| ODT-04 | Product and architecture | Notification recipients and content | Contact requests to dealer members with `analytics:dealer`; moderation to primary user/dealer_owner; no store PII | ODT-02, ODT-16 | Limits notification scope and data exposure | No for Phase 1B; yes for Phase 5 |
| ODT-05 | Operational | Notification worker model | In-process DB poller, single instance | ODT-02 | Keeps topology simple; shared failure domain | No for Phase 1B; yes for Phase 5 |
| ODT-06 | Security and operational | Webhook rate-limit policy and edge exception | Authenticate by secret; no generic per-IP block on webhook | ODT-02, INF-001 | Prevents Telegram retry blocking and spoofing | No for Phase 1B implementation; yes for production |
| ODT-07 | Security | Mini App session transport for reload | Memory-only for MVP | ODT-01 | Avoids auth transport change; limits reload UX | No for API; yes for Mini App UX |
| ODT-08 | Product | `requestContact` / shared phone | Keep SMS OTP only | None | Preserves existing OTP flow | No |
| ODT-09 | Security | Telegram ID already linked to another user | Refuse with generic conflict; no transfer | ODT-02, ODT-03 | Prevents account takeover and enumeration | Yes for Phase 2 tests |
| ODT-10 | Security | Bot block revokes Telegram sessions | No automatic session revocation | ODT-02 | Limits blast radius; leaves sessions active | No hard block |
| ODT-11 | Operational | Bot username, BotFather ownership, token custody, rotation and support contact | Owner/operator owns BotFather; backend secret store; rotation runbook; static support link | ODT-02 | Operational prerequisite for real Telegram use | Yes for real Telegram connectivity |
| ODT-12 | Routine engineering | Bot library choice | Minimal HTTP client with Node 24 fetch | ODT-02 | Lowest dependency and control | Yes for Phase 1 implementation start |
| ODT-13 | Routine engineering | Audit event names and payloads | Safe logs only until approved | ODT-02 | Avoids unapproved audit schema | No |
| ODT-14 | Security | `initData` redaction source | Port or merge existing redaction rules and tests | ODT-02 | Prevents secret and PII leakage | Yes |
| ODT-15 | Product and architecture | Dealer journey in Mini App | Include existing dealer flows | ODT-01, ODT-02 | Reuses existing permissions | Yes for Phase 4 scope |
| ODT-16 | Product and architecture | External Telegram delivery trade-off | Accept at-most-once notifications; terminal `unknown` for ambiguous sends | ODT-02, ODT-04 | Avoids duplicate spam; may lose one notification | Yes for Phase 5 and 6 |

## Security decisions

- ODT-06, ODT-07, ODT-09, ODT-10 and ODT-14 are security decisions.
- They control spoofing, session transport, account conflicts, revocation and redaction.
- None is approved.

## Database and migration decisions

- ODT-03 is the database and migration decision.
- DB-001 must close or be explicitly accepted before durable inbox work.
- Schema approval, migration review, clean migration drill and retention approval are separate from architecture approval.

## Operational decisions

- ODT-05, ODT-06, ODT-11 and ODT-16 are operational decisions.
- They control worker topology, webhook limits, token custody and delivery semantics.
- Real Telegram connectivity and production deployment remain blocked until these close.

## Routine engineering choices

- ODT-12 and ODT-13 are routine engineering choices.
- They do not by themselves authorize schema or production changes.

## Authorization boundary

- Approving an architecture decision does not authorize schema changes.
- Approving an architecture decision does not authorize migrations.
- Approving an architecture decision does not authorize database operations.
- Approving an architecture decision does not authorize real Telegram API calls.
- Approving an architecture decision does not authorize deployment.
- DB-001, migration review and operational approvals remain separate.