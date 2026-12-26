# Telegram Phase 1B.2 Repository Implementation Report V1

- **Status:** Phase 1B.2 durable inbox/chat repositories and local verification technically complete pending final owner acceptance of the 2026-12-26 independent-audit corrections REP-R01 through REP-R05. See `docs/database/TELEGRAM_PHASE_1B_INGRESS_FOUNDATION_IMPLEMENTATION_REPORT_V1.md` for corrected evidence. This report does not mark all of Phase 1B complete.
- **Date:** 2026-12-26
- **Branch:** `feat/telegram-phase-1b-repositories`
- **Baseline:** `origin/feat/telegram-phase-1b-schema` at `08facbadc67073479a90e7bf2c9d90cf3296a180` (verified). Main baseline remains `c7273f62d251a1cf2bc0b070b91992d0a23f082a`.
- **Owner authorization:** 2026-12-26. Phase 1B.1 technical completion accepted and Phase 1B.2 repository implementation authorized within the stated scope.
- **Canonical contract:** `docs/planning/TELEGRAM_PHASE_1B_FINAL_SPECIFICATION_V1.md`.
- **Verification type:** local disposable PostgreSQL 16 verification only. No GitHub CI run was executed or claimed for this branch.

## 1. Owner acceptance and scope

Owner acceptance covers the two Telegram tables, fifth additive migration, Prisma models, schema tests and isolated PostgreSQL 16 verification from Phase 1B.1.

Phase 1B.2 authorizes `TelegramInboxRepository`, `TelegramChatRepository`, minimal repository-specific types/mappers, focused unit tests, PostgreSQL integration/concurrency tests, Vitest registration, relevant documentation and this report.

Not authorized or implemented: production deployment, Database Freeze, live Telegram connectivity, webhook controller, global body parsing/Nginx changes, TelegramModule registration in AppModule, poller/timers/background schedulers, bot handlers, external API delivery, account linking, notifications, Phase 2/5, sixth migration, schema changes, dependency changes or CI workflow changes.

## 2. Repository API and transaction design

Files:
- `apps/api/src/telegram/telegram-repository.shared.ts`: validation, safe error types, BIGINT/date/JSON mappers, constants.
- `apps/api/src/telegram/telegram-inbox.repository.ts`: `TelegramInboxRepository`.
- `apps/api/src/telegram/telegram-chat.repository.ts`: `TelegramChatRepository`.
- `apps/api/src/telegram/index.ts`: exports repository modules (module remains unregistered).

### Inbox repository methods

`acceptUpdate`, `acceptIgnoredUpdate`, `claimNext`, `reclaimExpired`, `renewLease`, `complete`, `scheduleRetry`, `fail`, `ignore`, `completeWithDomain`, `finalizeExhausted`, `cleanupTerminal`, plus `transaction`.

All methods that write or read state accept an optional `Prisma.TransactionClient`. The repository uses the single existing `PrismaService` connection infrastructure; no second production pool is created. Read Committed transactions are used.

`completeWithDomain(fence, domainMutation)` opens one Read Committed transaction, runs the caller's domain mutation with the transaction client, then runs fenced `complete`. If completion updates zero rows, it throws `TelegramLeaseLostError`, which rolls back both the domain mutation and inbox finalization. Callers must not perform network calls inside the transaction.

### Inbox behavior

- Acceptance validates supported normalized internal event shapes at runtime and rejects raw Telegram update objects and invalid values before any SQL.
- `INSERT ... ON CONFLICT (update_id) DO NOTHING RETURNING ...`; duplicates never update existing rows.
- On conflict, a separate read under READ COMMITTED obtains the committed existing row; concurrent insertion waits for the conflicting transaction outcome.
- Accepted events persist only explicitly projected allowlisted fields. No raw message, text/name/phone/token/provider error body or arbitrary object spread is persisted.
- Direct ignored acceptance uses one CTE-captured `clock_timestamp()` for both `received_at` and `terminal_at`; identity fields are null and payload is `{}`.
- Claim/reclaim increment `attempt_count` and `fencing_token` exactly once per successful claim/reclaim. Renewal, retry and finalization never increment them.
- Claim uses effective ready time `COALESCE(next_attempt_at, received_at)`, ordered by that value and `id`, with `FOR UPDATE SKIP LOCKED`; attempt cap is 5 and lease is 30 seconds.
- Completion, retry, failure, ignore and renewal enforce exact `id`, `status = 'processing'`, exact `lease_owner`, exact `fencing_token`, and `lease_expires_at > clock_timestamp()`.
- Retry delay accepts legitimate long provider delays; validation rejects non-positive/invalid or over-365-day values without shortening valid delays under 60 seconds. No ambiguous external delivery retry is implemented; external delivery belongs to later milestones and Phase 5 keeps ODT-16 semantics.
- Exhaustion sweep refinement: bounded to at most 100 rows per batch with deterministic `ORDER BY COALESCE(next_attempt_at, received_at), id` and `FOR UPDATE SKIP LOCKED`, inside a locked CTE. This refinement is documented in the canonical specification Section 3.4.

### Chat repository methods

`findByTelegramChatId`, `ensurePrivateChat`, `recordInteraction`, `recordBotStart`, `setBotBlocked`, `applyLanguagePreference`, `cleanupExpiredChats`, plus `transaction`.

- Private identity requires positive safe integer IDs and `telegram_chat_id === telegram_user_id`.
- Safe upsert uses `ON CONFLICT DO NOTHING`, then verifies existing identity; conflicting identities raise `TelegramIdentityConflictError` without reassigning ownership.
- `recordBotStart` sets `bot_started_at` only once and preserves constraint consistency with `bot_blocked_at`.
- `recordInteraction` uses `GREATEST(last_interaction_at, clock_timestamp())`, so time never moves backwards; language is not changed.
- `setBotBlocked` records/clears `bot_blocked_at` while keeping `bot_blocked_at >= bot_started_at` when both exist.
- `user_id`, `unlinked_at`, `notifications_enabled` are not overwritten by unrelated chat operations; notifications stay disabled by default on insert.
- Account linking, unlink handlers, session issuance, notifications and user deletion are not implemented.

## 3. Normalized payload and BIGINT mapping

- Command events persist `{ kind: 'command', command }`.
- `command.start.link` persists `{ kind: 'start_link', challenge_token_hash }`; the challenge hash is validated as 64 lowercase hex characters. Plaintext link tokens are never persisted and linking stays disabled.
- Corrected by REP-R04: `callback_query_id` is the single authoritative persisted callback identifier. `callback.language` payload is minimal `{ "kind": "language_callback", "language": "uz-Latn" | "ru" }`; it no longer duplicates the callback identifier.
- BIGINT columns are returned as JavaScript `bigint` using string-safe parsing, never through `Number` conversion. A raw row with `update_id = 9007199254740993` round-tripped exactly as `9007199254740993n`.

## 4. Duplicate acceptance evidence

PostgreSQL tests verify:
- First acceptance persists one `received` row with zero attempts/fencing.
- Sequential duplicate returns the original row and does not change event type, status, counters, terminal fields or timestamps.
- Three concurrent parallel acceptances produce one row and all return the same row ID; exactly one reports `accepted: true`.
- Duplicates during `processing`, `processed`, `ignored` and `failed` never reset state or counters.
- Invalid raw update, invalid update ID, invalid identity/reason inputs cause rejection and no row write.

## 5. Claim and reclaim concurrency evidence

- Two independent Prisma clients concurrently calling `claimNext` on one row produce exactly one winner and one null result.
- A row locked by an open transaction is skipped; a second eligible row is claimed instead, and the locked row is claimable after the lock is released (deterministic lock gate, no sleep).
- Due retry with older effective ready time wins over fresh traffic; future retry is not claimed; active processing lease is not reclaimed; expired processing lease is reclaimed with incremented attempts/fencing and new owner.
- Attempts 1 through 5 were verified; after attempt 5, leases expire and reclaim returns null. Exhaustion sweep finalizes to failed with `lease_expired`; stranded `received` at attempt 5 becomes failed with `attempts_exhausted`. Terminal rows are not claimed or reclaimed.

## 6. Fencing and stale-worker evidence

- After another worker reclaims an expired row, the original worker's `complete`, `scheduleRetry`, `fail`, `ignore` and `renewLease` all return false and change nothing.
- A worker whose current lease has expired is rejected for all five operations even before another worker reclaims.
- `completeWithDomain` commits chat start/language changes and inbox `processed` together.
- When fenced finalization fails inside `completeWithDomain`, `TelegramLeaseLostError` is thrown and the chat mutation rolls back; the reclaimed inbox row remains `processing` owned by the new worker.

## 7. Retry and exhaustion evidence

- Lease renewal changes expiry only; attempt and fencing stay at 1.
- Retry scheduling moves the row to `received` with no counter increment. A 3600-second provider delay was retained (scheduled more than 3500 seconds ahead), not shortened to 60 seconds.
- Attempt cap of five is enforced by claim/reclaim predicates; expired final attempt becomes terminal `failed` via bounded sweep. Batch size validation rejects values above 100.

## 8. Chat ordering and identity findings

- Concurrent `ensurePrivateChat` for the same private identity returns one row ID across three clients.
- Repeated `recordBotStart` preserves first `bot_started_at`; language survives ordinary interaction; `last_interaction_at` never moves backwards even when a future timestamp is already stored.
- Linked rows keep `user_id`, notification preference and unlinked state; unlinked rows keep `unlinked_at`; deleted-user and re-linked states are covered by synthetic fixtures and cleanup tests.
- Identity conflicts (legacy/synthetic rows with mismatched chat/user IDs) raise a conflict error without moving ownership.

### Delayed language update limitation

Corrected by REP-R01/R02/R05: the repository locks the chat row `FOR UPDATE`, verifies the exact processing inbox row and transaction fence binding in PostgreSQL, derives the language from that verified row, and compares native TIMESTAMPTZ values with `(newer.received_at, newer.update_id) > (source.received_at, source.update_id)` inside PostgreSQL. No JavaScript Date conversion is used. The deterministic tests cover microsecond timestamps within one millisecond (`.123456` vs `.123457`), older received_at with larger `update_id`, identical received_at with update_id tie-break, newer update not classified stale, and delayed older retry blocked. No standalone language mutation path remains outside `completeWithDomain`.

Residual limitation: the guard depends on the newer processed inbox row still existing within 30-day retention. If retention cleanup removes the newer row, ordering cannot be proven from the approved schema. Receipt order is not the same as original user action order. Unusually delayed callbacks whose order cannot be proven should fail closed rather than overwrite chat state. Recommendation: if a strict guarantee independent of inbox retention is required later, add a durable per-chat ordering marker (for example `language_source_received_at TIMESTAMPTZ` or `language_source_update_id BIGINT`) through an authorized future migration. No sixth migration was created.

## 9. Retention and cleanup evidence

- Inbox cleanup deletes only `processed`/`ignored`/`failed` rows with `terminal_at` strictly older than 30 days; recent terminal, `received` and `processing` rows remain.
- 105 old terminal rows were deleted in batches of 100 then 5; repeated call returns empty.
- Chat cleanup deletes old guests, old unlinked chats, and chats of soft-deleted users; active linked chats and recent unlinked/deleted rows remain.
- Locked chat row is skipped during cleanup; a concurrent interaction update inside the lock makes it retain after commit. Locked terminal inbox row is skipped and removed on the next cleanup.
- Repeated cleanup is idempotent.

## 10. Test totals and failures

Local checks:
- `git diff --check`: pass.
- `pnpm check:boundaries`: pass, 0 violations (361 modules, 1500 dependencies).
- `pnpm test:boundaries`: pass (14 boundary cases, 11 manifest cases).
- `pnpm --filter @xdealer/api typecheck`: pass.
- `pnpm --filter @xdealer/api build`: pass.
- Targeted ESLint on changed TypeScript files: pass.
- API unit tests: **1173 passed in 75 files** (baseline 1170 + 3 new repository unit tests). 0 failed, 0 skipped.
- At original Phase 1B.2 delivery: PostgreSQL integration tests **192 passed in 15 files** (144 baseline + 23 schema + 25 repository tests). After the 2026-12-26 audit corrections, the repository file has **31 tests** and full PostgreSQL totals are **198 passed in 15 files**; full API unit totals from the combined correction and Phase 1B.3A task are **1254 passed in 78 files**. Final counts and command results are recorded in the ingress foundation report.

## 11. Migration and schema preservation

- `schema.prisma` is unchanged from baseline `08facba` (diff empty).
- All five committed migration checksums are unchanged:
  - `67483976f046f4ba25626f66ea1ee5d0212a0605293c27b055e6341269a3b388`
  - `ade81207016152654df6a3374cd8e0c684c8a907feeb6c616cab3e2dbefad682`
  - `edbf168cc33ac5149c4a950f1e23cebafac65accbe093f31c7f0edd1785c654b`
  - `3bda4663fe819e05f746ac01f079b250ec0929834b15c6aa75be4ed4c474238b`
  - `08b115af11635cc159189b0aa1f576dd1dcbf47da6aa7fd21631285da4886af1`
- No sixth migration was created.

## 12. Disposable environment and cleanup

Used one fresh disposable PostgreSQL 16 container with tmpfs data directory, unique temporary credentials, loopback-only port and explicit URL; inherited `SHADOW_DATABASE_URL` and `DIRECT_URL` were unset. All five committed migrations applied with `prisma migrate deploy`; `prisma migrate status` reported up to date. `prisma db push` was not used. Temporary environment and log files were removed; the dedicated container was removed. No existing database, stack, volume or secret file was accessed.

## 13. Remaining limitations and blockers

- Phase 1B.2 owner acceptance is pending.
- Webhook controller, strict JSON decoder, 64 KiB ingress, poller, handlers, linking, notifications, Nginx configuration and AppModule registration are not implemented.
- Delayed language ordering residual limitation above; recommended future chat ordering field is not implemented.
- Database Freeze remains NO-GO; DB-004/DB-005/DB-006 status unchanged.
- Live Telegram connectivity, credentials and webhook registration remain pending separate authorization.
- This is local verification only; no GitHub CI run evidence exists for this branch.
