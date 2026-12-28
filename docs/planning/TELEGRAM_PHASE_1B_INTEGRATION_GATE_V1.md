# Telegram Phase 1B Integration Gate V1

- **Status:** Gate document. Phase 1B.1 schema, fifth migration and PostgreSQL verification were owner-accepted on 2026-12-26. Phase 1B.2 inbox/chat repositories, audit corrections REP-R01 through REP-R05 and Phase 1B.3A strict ingress foundations are owner-accepted. Phase 1B.3B webhook controller/route/Nginx wiring is implemented and verified; owner technical acceptance recorded 2026-12-26. Phase 1B.4A worker engine, Phase 1B.4B poller lifecycle, Phase 1B.5A bot UX/localization and Phase 1B.5B command handlers are implemented, locally verified and CI verified in remote run 52284799950 on branch fix/telegram-phase-1b-audit-corrections at dd6390ed9f9644cb465c3051017e9b6a422006ff. They were ACCEPTED on 2026-12-28 through Akbarshox under delegated authority from the Project Owner (not a direct personal approval statement by Abdulaziz). Phase 1B.6 integration testing was AUTHORIZED FOR TESTING the same day, and Phase 1B.6.1 log-redaction regression tests were AUTHORIZED TO IMPLEMENT. Phase 1B.7 CI acceptance and Phase 1B.8 live connectivity remain pending separate authorization. See docs/database/TELEGRAM_PHASE_1B_VERIFICATION_REPORT_V1.md. Production activation, real Telegram connectivity and deployment remain not authorized; Database Freeze remains NO-GO.
- **Branch:** `feat/telegram-bot-mvp`
- **Scope:** Define prerequisites for the durable normalized PostgreSQL inbox and related ingress components.
- **Canonical specification (2026-12-26):** `docs/planning/TELEGRAM_PHASE_1B_FINAL_SPECIFICATION_V1.md` controls webhook, lifecycle, retry, retention, schema, body limit, fencing and owner decision contracts. This gate document keeps prerequisite status only.

## Approved decisions recorded 2026-12-25

- ODT-02 is approved and supplies the architecture direction for Phase 1B planning.
- ODT-05 is approved and selects the in-process poller model.
- ODT-06 is approved and selects webhook secret authentication.
- ODT-12 is approved and selects the native fetch transport.
- ODT-13 is approved for safe structured logging.
- ODT-14 is approved as the redaction source requirement.
- ODT-16 is approved and defines ambiguous delivery as terminal unknown.

ODT-03 and ODT-11 operational policy were approved on 2026-12-26 (Phase 1B decisions A-F with corrections TG-R01 through TG-R08). Live Telegram connectivity, credential provisioning and operational verification remain pending separate authorization. Architecture approval does not authorize real Telegram requests, secrets or deployment.

## 1. Gate rule

Phase 1B may not start until all blocking prerequisites are closed or explicitly accepted.

Phase 1B is limited to:
- Durable normalized PostgreSQL inbox.
- Webhook controller.
- Application environment configuration.
- Ingress body limits and duplicate-header validation.
- Poller claim, lease, fencing and retry behavior.
- Safe logging.
- Graceful shutdown.
- Mock-based integration testing.

## 1A. Phase 1B scope limit (approved 2026-12-26, decision A)

The first Telegram schema milestone is limited to two tables only:

- `telegram_chats`
- `telegram_webhook_updates`

No existing table modification is required for Phase 1B. The existing
`users.telegram_id`, `users.preferred_language`, `user_sessions.auth_method`,
`dealers.telegram_username`, `contact_events.channel` and `audit_logs` are
reused as-is. The migration is additive (new tables only). It modifies no
existing SQL table, but adding the foreign key on `telegram_chats.user_id`
takes a PostgreSQL `SHARE ROW EXCLUSIVE` lock on the referenced `users` table.
Use a low-traffic window and bounded `lock_timeout` (TG-R06).

Notification, link challenge and replay tables remain in later phases.

## 1B. Remaining owner decisions and dependencies

| Item | Status | Notes |
|---|---|---|
| ODT-03 | Approved 2026-12-26 | Two tables, one additive fifth migration, User back-relation and isolated PostgreSQL 16 verification authorized. |
| ODT-11 | Operational policy approved 2026-12-26 | `@X_DealerBot`, Project Owner ownership, one bot, backend-only custody, separate token and webhook secret, rotation procedure and owner-only Telegram ID allowlist approved. Live connectivity, credential provisioning and webhook registration remain pending separate authorization. |
| Retention approval | Approved 2026-12-26 | 30-day terminal updates, 30-day unlinked/deleted/guest chats, 24-hour link challenges, 10-minute replay markers, 90-day notifications. Phase 2/5 implementation not authorized. |
| Technical prerequisites | Phase 1B.1 schema verified | DB-001 CLOSED — owner-accepted 2026-12-25. DB-002 CLOSED — owner-accepted 2026-12-26. Fifth migration, clean replay, populated upgrade, atomicity rollback and schema tests completed. Phase 1B.2 inbox/chat repositories and audit corrections, unit tests and 31 PostgreSQL integration/concurrency tests are completed. Phase 1B.3A strict ingress components and environment configuration are independently tested. Later milestones (controller/route registration, Nginx duplicate-header verification, worker engine, poller lifecycle, bot UX/localization and command handlers) are recorded in the current status below. DB-004, DB-005, DB-006 are not blockers for Phase 1B. |
| Implementation dependencies | Open | ODT-02 architecture, ODT-05 poller model, ODT-06 webhook secret, ODT-12 native fetch, ODT-13 safe logging, ODT-14 redaction source. |

## 1C. Precise gate matrix (independent review correction)

Each prerequisite is placed in exactly one primary gate. Later gates may repeat an item only when a stronger condition is needed. DB-002, DB-004, DB-005 and DB-006 are independent from the basic Telegram inbox unless a specific technical dependency is identified; none is identified.

### A. Required before schema authorization (satisfied for Phase 1B.1 on 2026-12-26)
- ODT-03 approved 2026-12-26 with corrections TG-R01 through TG-R08.
- DB-001 closed, owner-accepted 2026-12-25.
- DB-002 closed, owner-accepted 2026-12-26.
- Migration review of `telegram_chats` and `telegram_webhook_updates` and their indexes completed.
- Retention approved 2026-12-26 (values in canonical specification Section 4.1).

### B. Required before implementation
- ODT-02 (architecture approval for ADR-1 to ADR-7).
- ODT-05 (in-process poller model) or a worker topology decision.
- ODT-06 (webhook secret authentication) for production-grade limits.
- ODT-11 (token custody, rotation, connectivity) for any token use.
- ODT-12 (native fetch transport).
- ODT-13 or explicit deferral (safe structured logging).
- ODT-14 (`initData` redaction source).
- Ingress body limit rules and duplicate-header detection before framework normalization.
- Safe error envelope and 401 behavior for missing or wrong secret.
- Fail-closed validation when Telegram is enabled (key names only in errors).

### C. Required during implementation
- Poller claim, lease, fencing and retry behavior.
- Graceful shutdown support (poller stop and lease handling; no partial side effects).
- Redaction rules for `initData`, update JSON, message text, names, phone numbers, tokens and secrets.
- Logging of `update_id`, update type, status, attempt count, duration and safe error codes only.
- Transport interface and mock implementation; deterministic result queue; fake Bot API transport (no real Telegram API requests).
- PostgreSQL concurrency tests for claim, reclaim, fencing and attempt cap.

### D. Required before integration acceptance
- Mock-based integration tests pass (no real Telegram API requests).
- `pnpm check:boundaries` and `pnpm test:boundaries` pass.
- Clean migration replay in a disposable PostgreSQL 16 container (already done for DB-001; repeat for the Telegram migration).
- Review of the additive migration (new tables only; no existing table modification).

### E. Required before live Telegram connectivity
- ODT-11 fully closed (token custody, rotation, operational connectivity).
- Webhook registration and secret verification (no real registration in this task).
- Operational connectivity evidence.

### F. Required before production deployment
- All production readiness gates (SEC-001, SEC-002, SEC-003, INF-001, INF-003, INF-004) closed.
- Database Freeze decision (separate; currently NO-GO).
- ODT-04 and ODT-16 before notification delivery (not before the basic inbox).
- Retention values approved 2026-12-26.

### Notes
- DB-002 (closed 2026-12-26), DB-004, DB-005 and DB-006 do not block the basic Telegram inbox. They are independent work streams.
- Circular prerequisites avoided: DB-001 is closed and no longer blocks schema authorization; only ODT-03 blocks schema authorization.
- Decisions A-F are approved in the canonical specification and owner decision register on 2026-12-26. This gate document records status only.

## 2. Required owner decisions

| ID | Requirement |
|---|---|
| ODT-02 | Architecture approval for ADR-1 to ADR-7. |
| ODT-03 | Schema and migration approval. |
| ODT-11 | Bot username, BotFather ownership, token custody and rotation readiness. |
| ODT-12 | Bot library choice. |
| ODT-14 | `initData` redaction source and implementation. |

ODT-04 and ODT-16 are required before notification delivery, but not before the basic inbox.

## 3. Required database prerequisites

| ID | Requirement |
|---|---|
| DB-001 | Closed (owner-accepted 2026-12-25). Migration replay verified; Database Freeze remains NO-GO. |
| DB-002 | Closed (owner-accepted 2026-12-26). Six CHECK constraints added (17 total); CI migration replay Variant B accepted. Not a Telegram prerequisite. |
| Migration review | Review proposed Telegram tables and indexes. |
| Clean migration drill | Run a clean migration from baseline. |
| Retention approval | Approve retention values for inbox, replay and challenge data. |
| Concurrency tests | Add PostgreSQL concurrency tests for claim, reclaim, fencing and attempt cap. |

## 4. Component prerequisites

### 4.1 Durable normalized PostgreSQL inbox

Required before runtime implementation:
- ODT-03 approved 2026-12-26; Phase 1B.1 schema, fifth migration and verification completed.
- Ownership decisions retained: ODT-02.
- DB-001 is CLOSED (owner-accepted 2026-12-25); DB-002 is CLOSED (owner-accepted 2026-12-26).
- Migration review and clean migration drill completed for Phase 1B.1.
- Retention approved 2026-12-26 (canonical specification Section 4.1).

### 4.2 Webhook controller

Required before implementation:
- ODT-02.
- ODT-06 for production-grade webhook limits.
- Ingress body limit rules.
- Duplicate-header detection before framework normalization.
- Safe error envelope and 401 behavior for missing or wrong secret.

### 4.3 Application environment configuration

Required before implementation:
- ODT-02.
- ODT-11 for token custody.
- Fail-closed validation when Telegram is enabled.
- Key names only in error messages.

### 4.4 Ingress body limits and duplicate-header validation

Required before implementation:
- ODT-06.
- Raw header occurrence inspection before normalization.
- Body size caps at route or edge level.
- Malformed JSON and duplicate key rejection.

### 4.5 Poller claim, lease, fencing and retry behavior

Required before implementation:
- ODT-03.
- DB-001.
- Approved retry and terminal failure policy.
- Graceful shutdown support.

### 4.6 Safe logging

Required before implementation:
- ODT-13 or explicit deferral.
- Redaction rules for `initData`, update JSON, message text, names, phone numbers, tokens and secrets.
- Logging of `update_id`, update type, status, attempt count, duration and safe error codes only.

### 4.7 Graceful shutdown

Required before implementation:
- ODT-05 approved (in-process poller).
- Poller defaults approval (proposed: canonical specification Section 11D).
- Poller stop and lease handling.
- No partial side effects after shutdown.

### 4.8 Mock-based integration testing

Required before implementation:
- Transport interface and mock implementation.
- Deterministic result queue.
- Fake Bot API transport for integration tests.
- No real Telegram API requests.

## 5. Authorization boundary

- Architecture approval does not authorize schema changes.
- Architecture approval does not authorize migrations.
- Architecture approval does not authorize database operations.
- Architecture approval does not authorize real Telegram calls.
- Architecture approval does not authorize deployment.
- Phase 1B.1 schema is owner-accepted. Phase 1B.2 audit correction evidence and Phase 1B.3A ingress foundations are owner-accepted; Phase 1B.3B webhook integration is authorized. Phase 1B.3B controller/route/Nginx wiring is implemented and verified; Phase 1B.4A worker engine, Phase 1B.4B poller lifecycle, Phase 1B.5A bot UX/localization and Phase 1B.5B command handlers are implemented, locally verified and CI verified (run 52284799950 at dd6390ed9f9644cb465c3051017e9b6a422006ff). They were accepted on 2026-12-28 through Akbarshox under delegated authority from the Project Owner; Phase 1B.6 testing was authorized and Phase 1B.6.1 was authorized to implement. Phase 1B.7 and Phase 1B.8 remain pending separate authorization. Live connectivity, production activation and deployment remain not authorized.

## 6. Current status

- Phase 1A isolated foundation: implemented and hardened.
- Phase 1B.1, Phase 1B.2, Phase 1B.3A and Phase 1B.3B: owner-accepted on 2026-12-26.
- Phase 1B.4A worker engine, Phase 1B.4B poller lifecycle, Phase 1B.5A bot UX/localization and Phase 1B.5B command handlers: implemented, locally verified and CI verified on branch fix/telegram-phase-1b-audit-corrections at dd6390ed9f9644cb465c3051017e9b6a422006ff. ACCEPTED on 2026-12-28 through Akbarshox under delegated authority from the Project Owner (not a direct personal approval statement by Abdulaziz).
- Remote CI run 52284799950 on dd6390ed9f9644cb465c3051017e9b6a422006ff completed with all three jobs green; PostgreSQL 16 migrations and 241 integration tests passed, and the required SIGTERM step reported 1 passed, 0 skipped. CI execution does not grant Phase 1B.7 owner acceptance.
- Phase 1B.6 integration testing: AUTHORIZED FOR TESTING on 2026-12-28 through Akbarshox under delegated authority from the Project Owner. Phase 1B.6.1 Telegram log-redaction regression tests: AUTHORIZED TO IMPLEMENT on 2026-12-28. Other Phase 1B.6 integration work remains to be scheduled.
- Phase 1B.7 CI acceptance and Phase 1B.8 live connectivity: not started and not authorized; both require a separate owner decision record.
- Evidence is recorded in docs/database/TELEGRAM_PHASE_1B_VERIFICATION_REPORT_V1.md.
- Telegram production transport remains intentionally disabled. No real secret, Telegram API request, webhook registration, production deployment or Database Freeze change is authorized. Database Freeze remains NO-GO.