# Telegram Phase 1B.1 Schema Implementation Report V1

- **Status:** Phase 1B.1 implementation and isolated PostgreSQL 16 verification technically complete. Project Owner accepted Phase 1B.1 technical completion on 2026-12-26 and authorized Phase 1B.2 repositories.
- **Date:** 2026-12-26
- **Branch:** `feat/telegram-phase-1b-schema`
- **Specification baseline:** `docs/telegram-phase-1b-final-spec` at `9bc48548789057cd76a7decd96624a5d5565b7dd`; main baseline `c7273f62d251a1cf2bc0b070b91992d0a23f082a`.
- **Canonical contract:** `docs/planning/TELEGRAM_PHASE_1B_FINAL_SPECIFICATION_V1.md`.
- **Scope completed:** approved owner decisions A-F, corrections TG-R01 through TG-R08, two Prisma models, one User back-relation field, one additive fifth migration, focused PostgreSQL integration tests, isolated PostgreSQL 16 verification and documentation.
- **Not completed or authorized:** webhook controller, poller, handlers, account linking, notifications, AppModule registration, Nginx changes, live Telegram connectivity, credential provisioning, webhook registration, deployment, Database Freeze, DB-004/005/006 status changes.

## 1. Recorded owner decisions (approved 2026-12-26)

- **A — ODT-03:** Exactly `telegram_chats` and `telegram_webhook_updates`, one additive fifth migration, required Prisma User back-relation and isolated PostgreSQL 16 verification authorized. No existing SQL table change. No Phase 2 or Phase 5 tables.
- **B — ODT-11 operational policy:** `@X_DealerBot`; Project Owner owns the bot; one bot for development and pilot; separate test bot deferred; backend-only secret custody; separate Bot API token and webhook secret; no credentials in Git, logs or AI conversations; documented rotation procedure; owner-only Telegram ID allowlist for initial live testing. Live connectivity, credential provisioning and operational verification remain pending separate explicit authorization.
- **C — Retention:** terminal webhook updates 30 days after `terminal_at`; explicitly unlinked chats 30 days after `unlinked_at`; soft-deleted user chats 30 days after `users.deleted_at`; never-linked guest chats 30 days after `last_interaction_at`; active linked chats while legitimately linked; link challenges 24 hours after expiry or consumption; replay markers 10 minutes after expiry; notification records 90 days after terminal state. Phase 2/5 implementation is not authorized.
- **D — Poller defaults:** single in-process poller; poll interval 1 s; lease 30 s; handler target below 2 s; max attempts 5; backoff 2/4/8/16 s; jitter 0–999 ms; cleanup batch 100; increment `attempt_count` once per claim/reclaim; terminal states never auto-reclaimed; never shorten a legitimate Telegram `retry_after` to 60 seconds; preserve ODT-16.
- **E — Webhook ingress:** `POST /api/v1/telegram/webhook`; header-only `X-Telegram-Bot-Api-Secret-Token`; 65,536-byte limit; strict UTF-8/JSON; duplicate JSON-key rejection at every depth; duplicate raw secret-header rejection; compression rejection; safe errors (401/400/415/413/503/200); no raw payload or credential logging; Nginx may return 413 before API authentication. Implementation is outside Phase 1B.1.
- **F — Final schema with corrections:** approved as specified in the canonical document with TG-R01 through TG-R08 applied before producing migration SQL.

## 2. TG-R01 through TG-R08 dispositions

| ID | Disposition | Implementation evidence |
|---|---|---|
| TG-R01 | Applied | `telegram_webhook_updates_lease_pair_check` requires both lease fields for `processing` and both NULL for every non-processing status. Partially populated lease fields are rejected on non-processing rows. Tests cover all status/x-field combinations. |
| TG-R02 | Applied | `telegram_webhook_updates_next_attempt_check`: `next_attempt_at IS NULL OR status = 'received'`. |
| TG-R03 | Applied | `telegram_webhook_updates_payload_object_check`: `jsonb_typeof(payload) = 'object'`; `payload` stays `NOT NULL`. Array/string/number/JSON null and SQL NULL tests pass. |
| TG-R04 | Applied | `telegram_webhook_updates_update_id_check`: `update_id > 0`; zero and negative values rejected with 23514. |
| TG-R05 | Applied | Claim SQL uses `COALESCE(next_attempt_at, received_at) <= clock_timestamp()` and `ORDER BY COALESCE(next_attempt_at, received_at), id`. Expression index `telegram_webhook_updates_received_claim_idx` is custom SQL; Prisma schema documents it rather than representing it. Plan uses the index. |
| TG-R06 | Applied | Canonical spec Section 5.5 documents `SHARE ROW EXCLUSIVE` lock on referenced `users` table and bounded `lock_timeout` recommendation. Migration sets `SET LOCAL lock_timeout = '5s'`. Previous inaccurate no-lock statement corrected in the gate document. |
| TG-R07 | Applied | User model gets only `telegramChats TelegramChat[]`. List relation is compatible with partial uniqueness; database partial unique index `telegram_chats_user_id_linked_unique` remains the enforcement point. No SQL change on `users`. |
| TG-R08 | Applied | Canonical acceptance SQL captures one `clock_timestamp()` in a CTE and uses it for `received_at` and direct ignored `terminal_at`. |

## 3. Migration identity and baseline checksums

New migration: `apps/api/prisma/migrations/20261226130000_add_telegram_chat_and_webhook_inbox/migration.sql`

- SHA-256: `08b115af11635cc159189b0aa1f576dd1dcbf47da6aa7fd21631285da4886af1`
- Records: 5 successful migrations in clean replay; 0 failed/rolled-back in clean replay.
- Migration uses explicit `BEGIN; ... COMMIT;`, bounded `SET LOCAL lock_timeout = '5s'`, no `IF NOT EXISTS`, no destructive statements, no existing table changes, no backfill.
- Existing migration SHA-256 values before and after implementation are identical:
  - `20261221102741_add_mvp_business_models`: `67483976f046f4ba25626f66ea1ee5d0212a0605293c27b055e6341269a3b388`
  - `20261221115625_add_otp_auth`: `ade81207016152654df6a3374cd8e0c684c8a907feeb6c616cab3e2dbefad682`
  - `20261223120000_add_otp_rate_limit_attempts`: `edbf168cc33ac5149c4a950f1e23cebafac65accbe093f31c7f0edd1785c654b`
  - `20261226120000_add_identity_company_audit_check_constraints`: `3bda4663fe819e05f746ac01f079b250ec0929834b15c6aa75be4ed4c474238b`
- `_prisma_migrations` checksums in the clean replay match the SHA-256 values above for all five files.

## 4. Prisma model and relation changes

- Added `TelegramChat` mapped to `telegram_chats` with 11 fields, `@unique` maps for `telegram_chat_id` and `telegram_user_id`, partial unique `telegram_chats_user_id_linked_unique`, two partial cleanup indexes, FK relation with `onDelete: SetNull`, `onUpdate: Cascade`, timestamp defaults using `dbgenerated("clock_timestamp()")`.
- Added `TelegramWebhookUpdate` mapped to `telegram_webhook_updates` with 20 fields, `payload` default `"{}"`, status default `"received"`, counters default `0`, timestamp default `dbgenerated("clock_timestamp()")`, two partial indexes representable in Prisma.
- Added `telegramChats TelegramChat[]` to the existing `User` model only. No other model changed.
- Custom SQL-only objects are documented at the end of `schema.prisma`: all 15 CHECK constraints and the TG-R05 expression index. They are verified through PostgreSQL catalogs, not assumed from Prisma schema.

## 5. Final schema inventory

Expected and actual after clean replay:

| Item | Expected | Actual |
|---|---:|---:|
| Application tables (excludes `_prisma_migrations`) | 22 | 22 |
| Application columns (excludes `_prisma_migrations`) | 210 | 210 |
| Enums | 15 | 15 |
| Application primary keys | 22 | 22 |
| Foreign keys | 32 | 32 |
| Explicit non-PK unique indexes | 21 | 21 |
| Non-unique indexes | 29 | 29 |
| Named valid CHECK constraints | 32 | 32 |
| Successful migration records | 5 | 5 |

The unfiltered primary-key catalog count is 23 because `_prisma_migrations` has its own primary key; the application inventory is 22.

### 5.1 New constraint names

`telegram_chats` (3):
- `telegram_chats_language_check`
- `telegram_chats_block_timestamp_check`
- `telegram_chats_unlinked_pair_check`
- `telegram_chats_user_id_fkey` (single foreign key, ON DELETE SET NULL ON UPDATE CASCADE)

`telegram_webhook_updates` (12):
- `telegram_webhook_updates_status_check`
- `telegram_webhook_updates_schema_version_check`
- `telegram_webhook_updates_attempt_count_check`
- `telegram_webhook_updates_fencing_token_check`
- `telegram_webhook_updates_identity_check`
- `telegram_webhook_updates_reason_code_check`
- `telegram_webhook_updates_reason_pair_check`
- `telegram_webhook_updates_terminal_pair_check`
- `telegram_webhook_updates_lease_pair_check`
- `telegram_webhook_updates_next_attempt_check`
- `telegram_webhook_updates_payload_object_check`
- `telegram_webhook_updates_update_id_check`

### 5.2 New index names

`telegram_chats`:
- `telegram_chats_telegram_chat_id_key` (unique)
- `telegram_chats_telegram_user_id_key` (unique)
- `telegram_chats_user_id_linked_unique` (partial unique, `WHERE user_id IS NOT NULL`)
- `telegram_chats_unlinked_at_idx` (partial non-unique, `WHERE unlinked_at IS NOT NULL`)
- `telegram_chats_guest_activity_idx` (partial non-unique, `WHERE user_id IS NULL AND unlinked_at IS NULL`)

`telegram_webhook_updates`:
- `telegram_webhook_updates_update_id_key` (unique)
- `telegram_webhook_updates_received_claim_idx` (partial expression index on `(COALESCE(next_attempt_at, received_at), id) WHERE status = 'received'`)
- `telegram_webhook_updates_processing_lease_idx` (partial on `(lease_expires_at, received_at, id) WHERE status = 'processing'`)
- `telegram_webhook_updates_terminal_cleanup_idx` (partial on `(terminal_at, id) WHERE status IN ('processed','ignored','failed')`)

All 17 previous CHECK constraints and existing partial unique indexes are preserved. All 15 new CHECK constraints are validated (`convalidated = true`).

## 6. Scenario A — clean migration replay

Executed on a fresh disposable PostgreSQL 16.16 container (`postgres:16`, random loopback port, tmpfs data directory, unique temporary credentials). No existing volume, stack, database, `.env` or credential file was used; `DATABASE_URL` was explicitly set and inherited `SHADOW_DATABASE_URL`/`DIRECT_URL` were unset.

- Fresh database had zero application tables and no `_prisma_migrations`.
- `prisma migrate deploy` applied all five migrations successfully.
- `prisma migrate status`: database schema is up to date; 5 migrations found.
- Second `prisma migrate deploy`: no pending migrations to apply; no duplicate records; no schema changes.
- No `prisma db push` used.
- Exact catalog inventory matched expected values in Section 5.
- `telegram_chats` 11 columns and `telegram_webhook_updates` 20 columns matched names, native types, nullability and defaults.

## 7. Scenario B — populated database upgrade

Separate fresh disposable PostgreSQL 16 container. Baseline four migrations applied from an isolated temporary copy (no tracked migration history changed). Representative synthetic records inserted into `users`, `user_sessions`, `roles`, `permissions`, `user_roles`, `companies`, `company_members`, `dealers`, `stores`, `products`, `dealer_offers` and `audit_logs`.

- Before-state row counts recorded for all 20 existing application tables.
- Fifth migration applied successfully on the populated database.
- Existing 20 application table row counts unchanged.
- Existing relationships and constraints unchanged.
- Both existing users still have `telegram_id IS NULL` (2 of 2); no Telegram identity silently assigned.
- Both new tables empty after upgrade.
- Five successful migration records present; `prisma migrate status` up to date.

## 8. Scenario C — migration atomicity rollback

Separate fresh disposable PostgreSQL 16 container. Baseline four migrations applied from temporary copy, one synthetic user inserted, before-state users hash recorded. An untracked temporary copy of the fifth migration was modified to inject `SELECT 1 / 0;` after all new DDL and before `COMMIT;`. The tracked authoritative migration file was never modified.

Result of `prisma migrate deploy` on the injected copy: failed with exit code 1 (PostgreSQL aborted the transaction; the deploy log reports the aborted transaction error).

Post-failure verification:
- Telegram tables present: 0.
- Telegram constraints present: 0.
- Telegram relations/indexes (`telegram_*` relations) present: 0.
- Existing user data hash unchanged.
- Four migrations recorded as successful; the fifth failed migration row has `finished_at IS NULL` and `rolled_back_at IS NULL`, reported separately from the rolled-back application schema.
- No automatic migration history repair was attempted.

## 9. PostgreSQL integration test evidence

New file: `apps/api/src/telegram/telegram-schema.pg.test.ts`, registered in `apps/api/vitest.integration.config.ts`. PostgreSQL-only tests remain excluded from normal API unit tests by `vitest.config.ts`.

The new file covers all required groups:
- A. Schema inventory: exact tables/columns/types/defaults, 15 new and 17 preserved CHECK constraints, 9 new indexes, partial predicates, expression index, FK actions.
- B. Chat identity: multiple guests, duplicate chat/user ID rejection, partial linked-user uniqueness, language allowlist, block timestamp order, unlinked pair, required identity, ON DELETE SET NULL behavior.
- C. Inbox idempotency: first accept, duplicate `update_id`, ON CONFLICT DO NOTHING preservation, parallel duplicate acceptance produces one row, terminal state not reset, inbox before chat creation.
- D. Lifecycle consistency: all five valid statuses, invalid status, negative attempt/fencing, invalid schema version, non-positive `update_id`, invalid terminal and retry timestamp combinations.
- E. Lease consistency: all combinations of lease fields for processing and non-processing states, including rejection of partial lease on non-processing rows.
- F. Ignored updates: minimal ignored rows with nullable identity, all six reason codes, required reason, unknown reason rejection, reason forbidden on non-ignored rows, accepted identity requirement, `linking_disabled` handling.
- G. Payload: object accepted; array/string/number/JSON null rejected with 23514; SQL NULL rejected with 23502.
- H. Scheduling/index behavior: due retry wins over fresh traffic under effective ready time, deterministic tie ordering, lease recovery ordering, terminal-only retention selection, claim expression index selected in plan.
- Exact PostgreSQL SQLSTATE and constraint names checked for negative tests (23514/23505/23502; FK deletion behavior checked separately).

New tests: 23 passing. Existing PostgreSQL suite: 144 passing in 13 files. Total PostgreSQL integration tests: 167 passing in 14 files.

## 10. Prisma validation and drift

- `prisma validate`: schema valid.
- `prisma generate`: generated successfully.
- Read-only `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` after final schema alignment: empty migration (no drift).
- Initial drift review found two representation issues, corrected in the Prisma schema without changing the migration SQL: Json default representation (`@default("{}")`) and cast-aware partial index predicates needed to match PostgreSQL's normalized catalog expression for the pre-existing partial predicates.
- Custom objects not visible to Prisma diff: all CHECK constraints (Prisma has no CHECK syntax) and the TG-R05 expression index. They are verified separately through PostgreSQL catalogs and tests.
- User back-relation and partial unique behavior verified by the PostgreSQL test suite.

## 11. Query-plan observations

Synthetic distribution on disposable PostgreSQL 16, after `ANALYZE`: 4,000 `received` rows (1,000 due retries and 3,000 fresh), 500 `processing` rows (400 expired and 100 active), 5,000 processed terminal rows (2,500 older than 30 days and 2,500 recent). `EXPLAIN` used the expected index for each query:

- Claim: `Index Scan using telegram_webhook_updates_received_claim_idx` with `Filter` for `attempt_count < 5`, `status = 'received'` and effective ready time, ordered by effective ready time and id; join to candidate by primary key.
- Lease recovery: `Index Scan using telegram_webhook_updates_processing_lease_idx` with filter on `attempt_count < 5`, `status = 'processing'` and `lease_expires_at <= clock_timestamp()`.
- Terminal cleanup: `Index Scan using telegram_webhook_updates_terminal_cleanup_idx` with filter for terminal statuses and `terminal_at < clock_timestamp() - interval '30 days'`.

No claim is made about performance on tiny tables; the observations use realistic synthetic row distributions. No forcing of index usage was left enabled.

## 12. Regression validation

All checks passed on the implementation branch:

- `git diff --check`: pass.
- `pnpm check:boundaries`: pass, 0 violations (356 modules, 1475 dependencies).
- `pnpm test:boundaries`: pass (14 boundary cases across 12 rules, 11 manifest cases).
- `pnpm --filter @xdealer/api typecheck`: pass.
- `pnpm --filter @xdealer/api test`: 1170 passed in 74 files (baseline preserved).
- `pnpm --filter @xdealer/api build`: pass.
- Targeted ESLint on changed TypeScript files: pass, 0 errors.
- `pnpm --filter @xdealer/api test:pg`: 167 passed in 14 files (144 existing + 23 new).

The existing `partial-unique-indexes.pg.test.ts` inventory assertion was updated to include the six new partial indexes so it still asserts the complete catalog. No prior test was weakened or skipped. The existing CI workflow already runs `migrate deploy`, `migrate status` and `test:pg`; it is unchanged.

## 13. Remaining production requirements

- Phase 1B.2 inbox/chat repositories using the canonical SQL.
- Phase 1B.3 webhook controller, strict JSON decoder, raw duplicate-header detection and 64 KiB ingress at API/Nginx.
- Phase 1B.4 poller, lease renewal, retry/exhaustion, graceful shutdown and mock transport wiring.
- Phase 1B.5 chat state and command handlers.
- Phase 1B.6 mock integration and concurrency/redaction suite.
- Phase 1B.7 CI integration acceptance.
- Phase 1B.8 separately authorized live connectivity: ODT-11 credential provisioning, rotation drill, owner ID allowlist and webhook registration.
- Database Freeze remains NO-GO; DB-004, DB-005 and DB-006 status unchanged.
- Final owner acceptance of Phase 1B.1 is separate from this technical completion report.
