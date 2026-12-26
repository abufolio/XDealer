# Telegram Database Migration Plan V1

- **Status:** Documentation only. No migration is authorized or executed.
- **Branch:** `feat/telegram-bot-mvp`
- **Purpose:** Propose incremental schema evolution for Telegram features.
- **Canonical Phase 1B contract (2026-12-26):** Phase 1B tables, fields, constraints, indexes, lifecycle and cleanup are defined in `docs/planning/TELEGRAM_PHASE_1B_FINAL_SPECIFICATION_V1.md` Sections 3-7. This plan keeps the migration sequence.

## 1. Migration strategy

Use small, additive migrations. Do not combine Phase 1B, Phase 2 and Phase 5 tables into one migration. Each migration must be reviewed, applied to a clean database and tested before production use.

## 2. Milestone A — Phase 1B inbox and chat persistence

### Additive changes

- Create `telegram_chats`.
- Create `telegram_webhook_updates`.
- Add indexes and constraints listed in the schema proposal.

### Existing table modifications

- None.

### Compatibility

- Existing data remains valid.
- No existing query changes are required.
- New tables are unused until the Telegram module is registered.

### Prerequisites

- ODT-03 approved 2026-12-26 (decision A + F with corrections TG-R01 through TG-R08).
- DB-001 CLOSED (owner-accepted 2026-12-25); DB-002 CLOSED (owner-accepted 2026-12-26).
- Retention policy approved 2026-12-26 (decision C).
- Migration review.
- Clean migration drill.

### Constraint validation

- Verify `update_id` uniqueness and the bounded ignored reason allowlist.
- Verify all 15 CHECK constraints (3 on chats, 12 on updates) by name and validation status.
- Verify 4 unique indexes (3 chats, 1 updates) and 5 non-unique partial indexes by name and predicate.
- Verify the single foreign key to `users` has ON DELETE SET NULL.

### Locking risks

- Low. New tables do not lock existing application tables.

### Rollback or forward-fix

- Prefer forward-fix for constraint errors.
- Drop new tables only in development if migration fails before production use.
- Do not drop tables that contain production data without a reviewed plan.

### Clean database acceptance tests

- Apply migration to an empty database.
- Insert and query one inbox row.
- Insert a duplicate `update_id` and confirm rejection.
- Run `telegram_webhook_updates` status constraint tests.

### Disposable PostgreSQL concurrency tests

- Two workers claim distinct rows.
- No worker waits on another worker's row lock.
- Stale lease reclaim works after expiry.

### Production rollout prerequisites

- Backup.
- Maintenance window if required by policy.
- Monitoring for migration duration.
- Rollback or forward-fix decision documented.

## 3. Milestone B — Phase 2 linking and replay persistence

### Additive changes

- Create `telegram_link_challenges`.
- Create `telegram_init_replays`.

### Existing table modifications

- None. `users.telegram_id` already exists and remains the linked identity.

### Compatibility

- Existing users remain unlinked.
- No change to OTP or session behavior.

### Prerequisites

- Milestone A complete.
- ODT-14 redaction implementation.
- `initData` verification design approved.

### Constraint validation

- Verify challenge hash uniqueness.
- Verify partial unique active challenge per user.
- Verify replay marker uniqueness by purpose and key.
- Verify expiry and consumption checks.

### Locking risks

- Challenge consumption locks one row.
- Replay marker insertion can conflict under concurrency; conflict must be treated as replay.

### Rollback or forward-fix

- Forward-fix constraint or index errors.
- Keep challenge and replay tables empty until linking is enabled.

### Clean database acceptance tests

- Create and consume one challenge.
- Reject expired challenge.
- Reject already consumed challenge.
- Insert and reuse one replay marker.

### Disposable PostgreSQL concurrency tests

- Concurrent consumption of one challenge allows exactly one success.
- Concurrent replay insertion allows exactly one success.
- No duplicate session issuance.

### Production rollout prerequisites

- Milestone A stable.
- Redaction tests pass.
- Linking endpoints reviewed.

## 4. Milestone C — Phase 5 notification persistence

### Additive changes

- Create `telegram_notification_preferences`.
- Create `telegram_notification_intents`.
- Create `telegram_notification_deliveries`.

### Existing table modifications

- None.

### Compatibility

- Existing notification behavior is unchanged.
- New tables remain unused until notification features are enabled.

### Prerequisites

- Milestone A and B complete.
- ODT-04 approved recipients and content.
- ODT-16 approved delivery semantics.

### Constraint validation

- Verify intent idempotency key uniqueness.
- Verify one delivery per intent and channel.
- Verify status CHECK constraints.
- Verify cascade deletion behavior.

### Locking risks

- Delivery claim locks one row.
- Intent creation can conflict on idempotency key; conflict must return the existing intent.

### Rollback or forward-fix

- Forward-fix index or constraint errors.
- Keep notification tables empty until notification jobs are enabled.

### Clean database acceptance tests

- Create one preference, intent and delivery.
- Reject duplicate idempotency key.
- Reject duplicate delivery channel.
- Cancel intent and delivery.

### Disposable PostgreSQL concurrency tests

- Concurrent delivery claims select distinct rows.
- Stale lease reclaim works.
- Ambiguous delivery becomes terminal unknown.

### Production rollout prerequisites

- Notification templates reviewed.
- Retention values approved.
- Monitoring and alerting ready.

## 5. Existing table modification assessment

| Existing table | Proposed modification | Required? |
|---|---|---|
| `users` | None. `telegram_id` already exists. | No |
| `user_sessions` | None. `auth_method = telegram` already exists. | No |
| `dealers` | None. `telegram_username` already exists. | No |
| `contact_events` | None. `channel = telegram` already exists. | No |
| `audit_logs` | None for Phase 1B. Future audit event names require ODT-13. | No |

No existing table modification is required for the first Telegram migration.

## 6. Constraint and index validation plan

Before production use:

1. Apply migration to a clean database.
2. Inspect generated SQL.
3. Verify constraint names in PostgreSQL.
4. Verify partial index predicates.
5. Run constraint violation tests.
6. Run concurrency tests.
7. Record the drill result.

## 7. Production rollout prerequisites

- DB-001 closed or explicitly accepted.
- Migration review approved.
- Clean database drill passed.
- Disposable PostgreSQL concurrency tests passed.
- Backup completed.
- Rollback or forward-fix plan documented.
- Monitoring ready.
- ODT-03 and ODT-11 resolved where real Telegram operations are involved.

## 8. Authorization status

- Architecture approval does not authorize schema changes.
- Architecture approval does not authorize migrations.
- Architecture approval does not authorize database operations.
- DB-001 is CLOSED (owner-accepted 2026-12-25). DB-002 is CLOSED (owner-accepted 2026-12-26). DB-003 is COMPLETE.
- ODT-03, retention, poller defaults, ingress contract and schema were approved on 2026-12-26 (decisions A-F with TG-R01 through TG-R08). Phase 1B.1 fifth migration is implemented and verified; Phase 1B runtime remains not implemented.
- No migration execution is authorized by this document.