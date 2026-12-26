# Telegram Schema Proposal V1

> **Canonical Phase 1B implementation (2026-12-26):** Decisions A-F were approved with corrections TG-R01 through TG-R08. The canonical Phase 1B schema is implemented by migration `20261226130000_add_telegram_chat_and_webhook_inbox`; evidence is in `docs/database/TELEGRAM_PHASE_1B_SCHEMA_IMPLEMENTATION_REPORT_V1.md`. `docs/planning/TELEGRAM_PHASE_1B_FINAL_SPECIFICATION_V1.md` Section 5 remains the canonical contract. The original Phase 1B sections below had nullable-identity, status, timestamp, redundant-index and CHECK-consistency gaps. Sections 3 and 4 are replaced by a pointer summary; Phase 2 and Phase 5 proposals below remain draft planning only.

- **Status:** Documentation only. No schema, migration or database change is authorized.
- **Branch:** `feat/telegram-bot-mvp`
- **Purpose:** Propose the minimum durable PostgreSQL model required by the approved Telegram architecture.
- **Approval boundary:** ODT-02 is approved. ODT-03 and migration authorization remain unresolved. DB-001 is owner-accepted (closed 2026-12-25); Database Freeze remains NO-GO.

## 1. Actual database inventory

### 1.1 Existing migrations

| Migration | Tables and objects |
|---|---|
| `20261221102741_add_mvp_business_models` | Identity, tenancy, authorization, audit, product, dealer offer and contact event tables, enums, indexes, foreign keys and custom CHECK constraints. |
| `20261221115625_add_otp_auth` | `otp_codes` and `verification_grants`, including indexes. |
| `20261223120000_add_otp_rate_limit_attempts` | `otp_rate_limit_attempts`, including CHECK constraints and indexes. |

### 1.2 Existing tables that can be reused

| Table | Reusable Telegram relationship |
|---|---|
| `users` | `telegram_id BIGINT NULL UNIQUE` can store the linked Telegram user ID. `preferred_language` can seed bot language. `status` blocks login for blocked/deleted users. |
| `user_sessions` | `auth_method` already supports `telegram`. Telegram sessions can use the existing session, refresh token and revocation model. |
| `refresh_tokens` | Existing refresh rotation and reuse detection can remain unchanged. |
| `companies` | Existing company ownership and status support dealer Mini App authorization. |
| `company_members` | Existing membership and role resolution support dealer journeys. |
| `dealers` | `telegram_username` can support dealer display and support links. |
| `contact_events` | `channel = telegram` already exists for contact intent analytics. |
| `audit_logs` | Existing append-only audit model can record Telegram events after ODT-13. |

### 1.3 Existing constraints and indexes relevant to Telegram

| Object | Relevance |
|---|---|
| `users_telegram_id_key` | Supports one Telegram ID per user. |
| `user_sessions_user_id_idx` | Supports session listing and revocation by user. |
| `user_sessions_id_user_id_key` | Supports the composite refresh-token foreign key. |
| Partial unique indexes on roles and permissions | Show the repository pattern for active-row uniqueness. |
| `audit_logs_created_at_brin` | Shows timestamp indexing convention. |

### 1.4 Database integration test infrastructure

| Item | Evidence |
|---|---|
| Integration command | `pnpm test:pg` |
| Integration config | `apps/api/vitest.integration.config.ts` |
| Test database | Disposable PostgreSQL, with `xdealer` and `xdealer_shadow` in development. |
| Existing PG tests | Auth, OTP, rate limits, products, offers, companies, search and constraints. |

### 1.5 DB-001 status

DB-001 is owner-accepted (closed 2026-12-25): migration replay verified in an isolated disposable PostgreSQL 16 database. No Telegram table may be treated as approved until ODT-03 and migration authorization are resolved. Database Freeze remains NO-GO.

### 1.6 Discrepancies with Telegram architecture proposals

| Discrepancy | Resolution in this proposal |
|---|---|
| `docs/architecture/TELEGRAM_ARCHITECTURE.md` names grammY, while ODT-12 approves native fetch. | Use the native fetch transport. No framework dependency is proposed. |
| The architecture mentions a shared idempotency store without selecting it. | Use the durable `telegram_webhook_updates` table as the idempotency store. |
| No notification persistence exists in `schema.prisma`, although database design mentions notifications. | Add notification tables only in Phase 5. |
| `users.telegram_id` is unique, but chat preferences and bot state are not stored. | Add `telegram_chats` for chat-level state. |
| `users.status` has no documented default and must not be assumed. | Telegram code must not assume a default user status. |
| Partial unique index behavior is unverified. | Reuse the pattern, but verify names and predicates in PostgreSQL. |

## 2. Proposed table inventory by phase

| Table | Phase | Required? |
|---|---|---|
| `telegram_chats` | Phase 1B | Yes |
| `telegram_webhook_updates` | Phase 1B | Yes |
| `telegram_link_challenges` | Phase 2 | Yes |
| `telegram_init_replays` | Phase 2 | Yes |
| `telegram_notification_preferences` | Phase 5 | Yes |
| `telegram_notification_intents` | Phase 5 | Yes |
| `telegram_notification_deliveries` | Phase 5 | Yes |

Notification tables must stay outside the first Phase 1B migration unless a concrete dependency proves otherwise.

## 2A. Phase 1B scope confirmation

The first Telegram schema milestone is limited to `telegram_chats` and
`telegram_webhook_updates` (section 2). No existing table modification is
required. `users.telegram_id`, `users.preferred_language`,
`user_sessions.auth_method`, `dealers.telegram_username`,
`contact_events.channel` and `audit_logs` are reused as-is.

## 3. `telegram_chats` — superseded summary

The canonical Phase 1B `telegram_chats` table has 11 fields, 3 CHECK constraints, 1 FK (`user_id -> users.id ON DELETE SET NULL`) and 3 unique/partial unique indexes plus 2 partial cleanup indexes. It adds `last_interaction_at` and `unlinked_at` and drops `updated_at` to avoid duplicate activity timestamps. Ordinary indexes on `telegram_user_id` and `user_id` are removed because unique indexes already serve those lookups. Full field, constraint, index and retention rules: `docs/planning/TELEGRAM_PHASE_1B_FINAL_SPECIFICATION_V1.md` Section 5.1 and Section 4.

## 4. `telegram_webhook_updates` — superseded summary

The canonical Phase 1B `telegram_webhook_updates` table has 20 fields and 12 CHECK constraints (15 CHECK constraints across both new tables after TG-R01 through TG-R04). Changes from the draft above: `event_type` and `reason_code` are nullable with a bounded ignored reason allowlist and identity/status/lease/terminal consistency CHECKs; `telegram_user_id` and `telegram_chat_id` are nullable only for ignored rows; `processed_at`/`failed_at` are replaced by one `terminal_at`; UUID PK plus unique `update_id` is retained; speculative user/event/received-at indexes are removed; claim, lease and cleanup partial indexes replace the single status index. Full contract: `docs/planning/TELEGRAM_PHASE_1B_FINAL_SPECIFICATION_V1.md` Section 5.2 and Section 7.

Original draft defect record: the old draft allowed `ignored` rows with no usable Telegram identity to fail NOT NULL identity columns; the old claim query could select terminal `failed` rows; retry logic incremented `attempt_count` twice; cleanup SQL was invalid PostgreSQL; and terminal timestamp handling was split across three columns.

## 5. `telegram_link_challenges`

### 5.1 Purpose and owning module

- Purpose: short-lived, single-use, hash-only account-link challenges.
- Owning module: AuthModule, invoked by Telegram module.
- Phase: Phase 2.

### 5.2 Fields

| Field | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | `UUID` | no | application-generated | Primary key. |
| `user_id` | `UUID` | no | none | User who created the challenge. |
| `challenge_token_hash` | `CHAR(64)` | no | none | SHA-256 hex of the canonical 43-character token. |
| `status` | `VARCHAR(20)` | no | `active` | `active`, `consumed`, `expired`, `superseded`. |
| `expires_at` | `TIMESTAMPTZ` | no | none | Short lifetime. |
| `consumed_at` | `TIMESTAMPTZ` | yes | none | Consumption time. |
| `consumed_by_telegram_user_id` | `BIGINT` | yes | none | Telegram user that consumed it. |
| `superseded_at` | `TIMESTAMPTZ` | yes | none | Supersession time. |
| `created_at` | `TIMESTAMPTZ` | no | `now()` | Creation time. |

### 5.3 Constraints and indexes

- Primary key: `id`.
- Unique: `challenge_token_hash`.
- Partial unique index: `user_id WHERE status = 'active'`.
- Foreign key: `user_id -> users.id` with `ON DELETE CASCADE`.
- Check: `status IN ('active', 'consumed', 'expired', 'superseded')`.
- Check: `consumed_at IS NULL OR consumed_by_telegram_user_id IS NOT NULL`.
- Index: `user_id, status`.
- Index: `expires_at`.
- Index: `status, expires_at`.

### 5.4 Data classification and retention

- Classification: sensitive authentication data. Only the hash is stored.
- Retention: delete 24 hours after expiry or consumption.

## 6. `telegram_init_replays`

### 6.1 Purpose and owning module

- Purpose: purpose-separated replay protection for `initData` and similar one-time payloads.
- Owning module: AuthModule.
- Phase: Phase 2.

### 6.2 Fields

| Field | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | `UUID` | no | application-generated | Primary key. |
| `purpose` | `VARCHAR(40)` | no | none | `session_exchange` or `link_confirmation`. |
| `replay_key` | `CHAR(64)` | no | none | Hash of the protected payload. |
| `telegram_user_id` | `BIGINT` | no | none | Telegram user. |
| `expires_at` | `TIMESTAMPTZ` | no | none | Short lifetime. |
| `claimed_at` | `TIMESTAMPTZ` | yes | none | Claim time. |
| `consumed_at` | `TIMESTAMPTZ` | yes | none | Successful issuance time. |
| `created_at` | `TIMESTAMPTZ` | no | `now()` | Creation time. |

### 6.3 Constraints and indexes

- Primary key: `id`.
- Unique: `purpose, replay_key`.
- Foreign key: none required; `telegram_user_id` is a numeric external identifier.
- Check: `claimed_at IS NULL OR claimed_at <= expires_at`.
- Check: `consumed_at IS NULL OR claimed_at IS NOT NULL`.
- Index: `purpose, replay_key`.
- Index: `expires_at`.
- Index: `telegram_user_id, expires_at`.

### 6.4 Data classification and retention

- Classification: sensitive authentication replay marker.
- Retention: delete 10 minutes after expiry.

## 7. Notification persistence

### 7.1 `telegram_notification_preferences`

- Purpose: explicit recipient opt-in and bot eligibility.
- Owning module: Notifications module.
- Phase: Phase 5.

| Field | Type | Null | Default | Notes |
|---|---|---|---|---|
| `user_id` | `UUID` | no | none | Primary key and foreign key to `users.id`. |
| `channel` | `VARCHAR(20)` | no | `telegram` | Notification channel. |
| `opted_in` | `BOOLEAN` | no | `false` | Explicit opt-in only. |
| `bot_started_at` | `TIMESTAMPTZ` | yes | none | Bot start eligibility. |
| `bot_blocked_at` | `TIMESTAMPTZ` | yes | none | Block state. |
| `created_at` | `TIMESTAMPTZ` | no | `now()` | Creation time. |
| `updated_at` | `TIMESTAMPTZ` | no | none | Prisma-managed. |

Constraints:

- Primary key: `user_id, channel`.
- Foreign key: `user_id -> users.id` with `ON DELETE CASCADE`.
- Check: `channel = 'telegram'` for Phase 5.
- Check: `bot_blocked_at IS NULL OR bot_started_at IS NULL OR bot_blocked_at >= bot_started_at`.

### 7.2 `telegram_notification_intents`

- Purpose: transactional notification intent.
- Owning module: Notifications module.
- Phase: Phase 5.

| Field | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | `UUID` | no | application-generated | Primary key. |
| `recipient_user_id` | `UUID` | no | none | Foreign key to `users.id`. |
| `event_type` | `VARCHAR(80)` | no | none | Business event. |
| `source_entity_type` | `VARCHAR(60)` | no | none | Source entity. |
| `source_entity_id` | `UUID` | no | none | Source entity ID. |
| `template_inputs` | `JSONB` | no | none | Minimal localized inputs. |
| `idempotency_key` | `VARCHAR(128)` | no | none | Scoped idempotency key. |
| `status` | `VARCHAR(20)` | no | `pending` | Intent state. |
| `cancelled_at` | `TIMESTAMPTZ` | yes | none | Cancellation time. |
| `created_at` | `TIMESTAMPTZ` | no | `now()` | Creation time. |
| `updated_at` | `TIMESTAMPTZ` | no | none | Prisma-managed. |

Constraints:

- Primary key: `id`.
- Unique: `idempotency_key`.
- Foreign key: `recipient_user_id -> users.id` with `ON DELETE CASCADE`.
- Check: `status IN ('pending', 'processing', 'sent', 'failed', 'cancelled', 'unknown')`.
- Index: `recipient_user_id, created_at`.
- Index: `status, created_at`.

### 7.3 `telegram_notification_deliveries`

- Purpose: per-channel delivery state.
- Owning module: Notifications module.
- Phase: Phase 5.

| Field | Type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | `UUID` | no | application-generated | Primary key. |
| `intent_id` | `UUID` | no | none | Foreign key to intent. |
| `channel` | `VARCHAR(20)` | no | `telegram` | Delivery channel. |
| `provider_message_id` | `BIGINT` | yes | none | Telegram message ID. |
| `status` | `VARCHAR(20)` | no | `pending` | Delivery state. |
| `attempt_count` | `INTEGER` | no | `0` | Delivery attempts. |
| `next_attempt_at` | `TIMESTAMPTZ` | yes | none | Retry time. |
| `lease_owner` | `VARCHAR(128)` | yes | none | Worker instance. |
| `lease_expires_at` | `TIMESTAMPTZ` | yes | none | Lease expiry. |
| `fencing_token` | `BIGINT` | no | `0` | Finalization guard. |
| `retry_after_seconds` | `INTEGER` | yes | none | Provider retry hint. |
| `last_error_code` | `VARCHAR(80)` | yes | none | Safe error code. |
| `sent_at` | `TIMESTAMPTZ` | yes | none | Successful send time. |
| `terminal_at` | `TIMESTAMPTZ` | yes | none | Terminal state time. |
| `created_at` | `TIMESTAMPTZ` | no | `now()` | Creation time. |
| `updated_at` | `TIMESTAMPTZ` | no | none | Prisma-managed. |

Constraints:

- Primary key: `id`.
- Unique: `intent_id, channel`.
- Foreign key: `intent_id -> telegram_notification_intents.id` with `ON DELETE CASCADE`.
- Check: `status IN ('pending', 'sending', 'sent', 'rejected', 'ambiguous', 'cancelled', 'unknown')`.
- Check: `attempt_count >= 0`.
- Index: `status, next_attempt_at`.
- Partial index: `lease_expires_at WHERE status = 'sending'`.
- Index: `intent_id`.

## 8. Draft Prisma models

The Phase 1B draft models below are superseded by `docs/planning/TELEGRAM_PHASE_1B_FINAL_SPECIFICATION_V1.md` Section 5 (nullable identity/reason fields, terminal_at, last_interaction_at, unlinked_at, corrected indexes and CHECKs). Do not implement the old TelegramChat and TelegramWebhookUpdate drafts below. Phase 2 and Phase 5 drafts keep planning value only. The following is documentation only and is not added to `schema.prisma`.

```prisma
model TelegramChat {
  id                    String    @id @db.Uuid
  userId                String?   @map("user_id") @db.Uuid
  telegramChatId        BigInt    @map("telegram_chat_id") @db.BigInt
  telegramUserId        BigInt    @map("telegram_user_id") @db.BigInt
  language              String?   @db.VarChar(8)
  botStartedAt          DateTime? @map("bot_started_at") @db.Timestamptz
  botBlockedAt          DateTime? @map("bot_blocked_at") @db.Timestamptz
  notificationsEnabled  Boolean   @default(false) @map("notifications_enabled")
  createdAt             DateTime  @default(now()) @map("created_at") @db.Timestamptz
  updatedAt             DateTime  @updatedAt @map("updated_at") @db.Timestamptz

  user User? @relation(fields: [userId], references: [id], onDelete: SetNull)

  @@unique([telegramChatId])
  @@unique([telegramUserId])
  @@unique([userId], where: raw("user_id IS NOT NULL"))
  @@index([telegramUserId])
  @@index([userId], where: raw("user_id IS NOT NULL"))
  @@map("telegram_chats")
}
```

```prisma
model TelegramWebhookUpdate {
  id                    String    @id @db.Uuid
  updateId              BigInt    @map("update_id") @db.BigInt
  updateType            String    @map("update_type") @db.VarChar(40)
  schemaVersion         Int       @map("schema_version")
  eventType             String    @map("event_type") @db.VarChar(80)
  telegramUserId        BigInt    @map("telegram_user_id") @db.BigInt
  telegramChatId        BigInt    @map("telegram_chat_id") @db.BigInt
  callbackQueryId       String?   @map("callback_query_id") @db.VarChar(256)
  payload               Json      @db.JsonB
  status                String    @db.VarChar(20)
  attemptCount          Int       @default(0) @map("attempt_count")
  nextAttemptAt         DateTime? @map("next_attempt_at") @db.Timestamptz
  leaseOwner            String?   @map("lease_owner") @db.VarChar(128)
  leaseExpiresAt        DateTime? @map("lease_expires_at") @db.Timestamptz
  fencingToken          BigInt    @default(0) @map("fencing_token") @db.BigInt
  receivedAt            DateTime  @default(now()) @map("received_at") @db.Timestamptz
  processingStartedAt   DateTime? @map("processing_started_at") @db.Timestamptz
  processedAt           DateTime? @map("processed_at") @db.Timestamptz
  failedAt              DateTime? @map("failed_at") @db.Timestamptz
  lastErrorCode         String?   @map("last_error_code") @db.VarChar(80)

  @@unique([updateId])
  @@index([status, nextAttemptAt])
  @@index([leaseExpiresAt], where: raw("status = 'processing'"))
  @@index([telegramUserId, receivedAt])
  @@index([eventType, receivedAt])
  @@index([receivedAt])
  @@map("telegram_webhook_updates")
}
```

Draft models for link challenges, replay markers and notification tables follow the field and constraint tables above. They use application-generated UUID primary keys, matching the existing repository convention.

## 9. Existing schema reuse summary

| Existing object | Reuse |
|---|---|
| `users.telegram_id` | Linked Telegram identity. |
| `users.preferred_language` | Initial bot language. |
| `user_sessions.auth_method = telegram` | Telegram sessions. |
| `refresh_tokens` | Existing refresh lifecycle. |
| `dealers.telegram_username` | Dealer support and display. |
| `contact_events.channel = telegram` | Contact analytics. |
| `audit_logs` | Future Telegram audit events. |

## 10. Proposed constraints and indexes summary

| Requirement | Proposed mechanism |
|---|---|
| Unique update | `UNIQUE (update_id)`. |
| One active challenge per user | Partial unique index on `user_id WHERE status = 'active'`. |
| One replay marker per purpose and payload | Unique `purpose, replay_key`. |
| One delivery per intent and channel | Unique `intent_id, channel`. |
| Idempotent notification intent | Unique `idempotency_key`. |
| Poller claim support | Partial index on `(next_attempt_at, received_at, id) WHERE status = 'received'` (canonical Section 5.2). |
| Lease recovery | Partial index on `(lease_expires_at, received_at, id) WHERE status = 'processing'` or sending. |
| Terminal inbox cleanup | Partial index on `(terminal_at, id) WHERE status IN ('processed', 'ignored', 'failed')`. |
| Safe query by user | No Phase 1B query requires a user inbox index; speculative index removed. |

## 11. Retention and cleanup summary

| Data | Proposed retention |
|---|---|
| Terminal webhook inbox events | 30 days after terminal time. |
| Active or failed inbox rows | Reclaimed by lease expiry; terminal failed rows follow the 30-day rule. |
| Link challenges | 24 hours after expiry or consumption. |
| Replay markers | 10 minutes after expiry. |
| Chat preferences | 30 days after unlink or user deletion. |
| Notification intents | 90 days after terminal state. |
| Notification deliveries | 90 days after terminal state, cascading with intent. |

TTL, eligibility expiry and physical deletion are separate concepts. Eligibility expiry controls whether a row can be used. TTL controls when it becomes eligible for cleanup. Physical deletion happens in bounded cleanup jobs.

## 12. Blockers after Phase 1B.1

- ODT-03 approved 2026-12-26 for Phase 1B.1; Phase 1B.1 technical completion is recorded separately from final owner acceptance.
- DB-001 closed 2026-12-25; DB-002 closed 2026-12-26.
- Fifth migration reviewed, replayed cleanly and upgraded from populated baseline; retained as evidence in the Phase 1B.1 implementation report.
- Retention values approved 2026-12-26 (Phase 2/5 implementation not authorized).
- Prisma partial unique/index behavior verified; the claim expression index and CHECK constraints remain documented custom SQL verified through PostgreSQL catalogs.
- Phase 1B runtime implementation, live Telegram connectivity, deployment and Database Freeze remain not authorized.