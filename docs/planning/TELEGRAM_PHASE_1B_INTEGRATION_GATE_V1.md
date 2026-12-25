# Telegram Phase 1B Integration Gate V1

- **Status:** Gate document. Phase 1B is not implemented.
- **Branch:** `feat/telegram-bot-mvp`
- **Scope:** Define prerequisites for the durable normalized PostgreSQL inbox and related ingress components.

## Approved decisions recorded 2026-12-25

- ODT-02 is approved and supplies the architecture direction for Phase 1B planning.
- ODT-05 is approved and selects the in-process poller model.
- ODT-06 is approved and selects webhook secret authentication.
- ODT-12 is approved and selects the native fetch transport.
- ODT-13 is approved for safe structured logging.
- ODT-14 is approved as the redaction source requirement.
- ODT-16 is approved and defines ambiguous delivery as terminal unknown.

ODT-03 and ODT-11 remain unresolved. Architecture approval does not authorize schema changes, migrations, database operations, dependency installation, real Telegram requests, secrets or deployment.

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

## 1A. Phase 1B scope limit (proposed, not approved)

The first Telegram schema milestone is limited to two tables only:

- `telegram_chats`
- `telegram_webhook_updates`

No existing table modification is required for Phase 1B. The existing
`users.telegram_id`, `users.preferred_language`, `user_sessions.auth_method`,
`dealers.telegram_username`, `contact_events.channel` and `audit_logs` are
reused as-is. The migration is additive (new tables only) and does not lock
existing application tables.

Notification, link challenge and replay tables remain in later phases.

## 1B. Remaining owner decisions and dependencies

| Item | Status | Notes |
|---|---|---|
| ODT-03 | Unresolved | Schema and migration approval. |
| ODT-11 | Partially confirmed | Bot username `@X_DealerBot`, Project Owner ownership, one bot for dev/pilot and deferred test bot are confirmed. Token custody, rotation and operational connectivity remain open. |
| Retention approval | Open | 30-day terminal inbox, 24-hour challenges, 10-minute replay markers are proposed, not approved. |
| Technical prerequisites | Partially satisfied | DB-001 owner-accepted 2026-12-25 (closed). Migration review, clean migration drill and PostgreSQL concurrency tests remain open. DB-002, DB-004, DB-005, DB-006 are not blockers for Phase 1B. |
| Implementation dependencies | Open | ODT-02 architecture, ODT-05 poller model, ODT-06 webhook secret, ODT-12 native fetch, ODT-13 safe logging, ODT-14 redaction source. |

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
| Migration review | Review proposed Telegram tables and indexes. |
| Clean migration drill | Run a clean migration from baseline. |
| Retention approval | Approve retention values for inbox, replay and challenge data. |
| Concurrency tests | Add PostgreSQL concurrency tests for claim, reclaim, fencing and attempt cap. |

## 4. Component prerequisites

### 4.1 Durable normalized PostgreSQL inbox

Required before implementation:
- ODT-02.
- ODT-03.
- DB-001.
- Migration review.
- Retention approval.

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
- ODT-05 or worker topology decision.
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

## 6. Current status

- Phase 1A isolated foundation: implemented and hardened.
- Phase 1B: not started.
- No schema, migration, database operation, dependency installation, active module registration, real secret, Telegram API request, webhook registration, Mini App integration, notification implementation or production change was made.