# Telegram Phase 1B Final Implementation Specification V1

- **Status:** Canonical implementation specification. Decisions A-F were approved by the Project Owner on 2026-12-26 with technical corrections TG-R01 through TG-R08. Phase 1B.1 technical completion was accepted by the Project Owner on 2026-12-26. Phase 1B.2 durable inbox/chat repositories were authorized on 2026-12-26; final Phase 1B.2 acceptance remains pending review of the independent-audit corrections. Phase 1B.3A strict ingress foundations and environment configuration were authorized on 2026-12-26.
- **Date:** 2026-12-26 (approval and correction update)
- **Branch:** `docs/telegram-phase-1b-final-spec`; implementation branch `feat/telegram-phase-1b-schema`
- **Baseline:** `origin/main` at `c7273f62d251a1cf2bc0b070b91992d0a23f082a` (4 migrations, 20 tables, 17 CHECK constraints, 144 PostgreSQL tests, 1471 total CI tests).
- **Authority:** This document is the canonical Phase 1B contract. Where earlier Telegram documents conflict, this document controls. Earlier documents keep historical context and point here.
- **Approval boundary:** Decisions A-F are approved as recorded in Section 11. Phase 1B.1 acceptance covers the two tables, fifth additive migration, Prisma models and schema tests. Phase 1B.2 authorizes the inbox/chat repositories, their tests and bounded audit corrections REP-R01 through REP-R05. Phase 1B.3A authorizes independently testable strict ingress components, secret-header validation, body limits and Telegram environment configuration only; the webhook route stays inactive. Phase 1B.3B controller/repository integration and Nginx changes remain later work. Poller, handlers, real Telegram connectivity, credential provisioning, webhook registration, deployment and Database Freeze remain not authorized. Database Freeze remains NO-GO.
- **Scope:** Resolves TG-01 through TG-08 and the lease/fencing finding. Phase 1B is limited to two new tables: `telegram_chats` and `telegram_webhook_updates`.

## 0. Authoritative documents after this reconciliation

| Document | Role after reconciliation |
|---|---|
| This document | Canonical Phase 1B contracts, schema, SQL, tests, sequence, owner decision package |
| `docs/planning/TELEGRAM_BOT_MVP_ROADMAP_V1.md` | Roadmap and phase boundaries; Phase 1B details point here |
| `docs/planning/TELEGRAM_PHASE_1B_INTEGRATION_GATE_V1.md` | Gate matrix and owner prerequisites; contracts point here |
| `docs/planning/TELEGRAM_IMPLEMENTATION_READINESS_V1.md` | Readiness verdicts; Phase 1B contracts point here |
| `docs/database/TELEGRAM_SCHEMA_PROPOSAL_V1.md` | Historical proposal; Phase 1B sections superseded by Section 5 here |
| `docs/database/TELEGRAM_TRANSACTION_AND_CONCURRENCY_DESIGN_V1.md` | Historical concurrency design; corrected by Section 7 and 8 here |
| `docs/planning/TELEGRAM_DATABASE_MIGRATION_PLAN_V1.md` | Migration sequence; Phase 1B details point here |
| `docs/architecture/TELEGRAM_ARCHITECTURE.md` | Early proposal; webhook secret-path design is obsolete |
| `docs/architecture/TELEGRAM_INTEGRATION_ARCHITECTURE_V1.md` | Architecture rationale; Phase 1B contracts point here |
| `docs/planning/TELEGRAM_OWNER_DECISIONS_V1.md` | ODT register; open items remain open |

## 1. Existing Phase 1A code reused

Reuse as-is (no behavior change required):

- `apps/api/src/telegram/telegram.types.ts`: `TELEGRAM_SCHEMA_VERSION = 1`, `TelegramNormalizedEvent`, `TelegramIgnoredUpdate`, `TelegramRejectedUpdate`, `TelegramIgnoredReason`, `TelegramTransportResult`, `TelegramBotApiTransport`.
- `apps/api/src/telegram/telegram-update-normalizer.ts`: `normalizeTelegramUpdate(input)`. It requires a safe positive integer `update_id`; returns ignored reasons `unsupported_update_type`, `unsupported_chat_type`, `unsupported_message`, `unsupported_command`, `unsupported_callback`; accepted event types `command.start`, `command.help`, `command.settings`, `command.start.link`, `callback.language`.
- `apps/api/src/telegram/telegram-webhook-secret.ts`: `validateTelegramWebhookSecret(configured, provided)`. Secret length 1–256, characters `A-Z a-z 0-9 _ -`, constant-time comparison. It receives a normalized value, so raw duplicate detection must run before it.
- `apps/api/src/telegram/telegram-bot-api.transport.ts`: `MockTelegramBotApiTransport` for tests.
- `apps/api/src/telegram/telegram-responses.ts`: localized templates.
- `apps/api/src/telegram/telegram.module.ts`: inactive module boundary. Phase 1B registers it in `AppModule`.
- Logging redaction in `apps/api/src/logging/`: fail-closed key-based and free-text redaction.

Phase 1A values used below: callback data max 64 bytes (`MAX_CALLBACK_DATA_BYTES`), callback query ID max 256 chars, command text max 256 chars, link token 43-char canonical Base64URL, challenge token hash SHA-256 hex of the canonical token string.

## 2. TG-01 — Webhook authentication contract

### 2.1 Endpoint and credential

- Method and path: `POST /api/v1/telegram/webhook`.
- Authentication header: `X-Telegram-Bot-Api-Secret-Token`.
- No secret in URL, path, query string, response body or logs. The old `/:secret` path and `404` responses are obsolete.
- The webhook authentication secret (`TELEGRAM_WEBHOOK_SECRET`) is **not** the Bot API token (`TELEGRAM_BOT_TOKEN`).
  - Bot token: used for Bot API calls and later `initData` HMAC. Never sent to Telegram inside a request header.
  - Webhook secret: set with `setWebhook` `secret_token`; Telegram sends it on every webhook request. It is not used for Bot API auth or `initData`.
- Both values are required only when Telegram is enabled. Config validation fails closed with key names only. Mock tests use test values and need no real credential.

### 2.2 Raw duplicate-header detection

Node joins duplicate custom headers or keeps the last singleton value in `req.headers`. The ingress must inspect `req.rawHeaders` (ordered pairs) before any normalization:

1. Iterate raw header name/value pairs with a case-insensitive name check.
2. Count occurrences of `x-telegram-bot-api-secret-token`.
3. Count must be exactly 1. Count 0 → missing (401). Count > 1 → duplicate (401), even if values are equal.
4. Pass the single value to `validateTelegramWebhookSecret(configured, value)`.
5. Return 401 for missing, empty, malformed or wrong value with the same safe body.

Nginx forwards duplicate client headers by default. Future tests must send duplicate headers through the real Nginx → API path, because a direct Express test does not prove proxy behavior.

### 2.3 Error precedence and safe bodies

API precedence order (first match wins):

1. Duplicate, missing, malformed or incorrect secret → **401**.
2. Unsupported or missing `Content-Type` (not `application/json`, optional `charset=utf-8` allowed) or any `Content-Encoding` other than identity → **415**.
3. Body exceeds 65,536 bytes (from `Content-Length` or while streaming) → **413**.
4. Invalid UTF-8, malformed JSON, trailing data, duplicate JSON key at any nesting level, or excessive depth → **400**.
5. Normalizer result `rejected` (including missing or invalid `update_id`) → **400**.
6. Database acceptance unavailable (pool/connection/query failure) → **503**.
7. New durable acceptance, authenticated duplicate, or durable ignored record → **200**.

At the Nginx edge, `client_max_body_size 64k` can reject an oversized request with 413 before the API authenticates the secret. Document this behavior. The status code stays 413. Use an explicit JSON 413 body at the edge to match the API shape.

Safe response bodies (no echo of header, body, IDs or errors):

| Status | Body |
|---|---|
| 200 | `{"ok":true}` |
| 400 | `{"error":{"code":"TELEGRAM_UPDATE_INVALID","message":"Invalid update."}}` |
| 401 | `{"error":{"code":"TELEGRAM_WEBHOOK_UNAUTHORIZED","message":"Unauthorized."}}` |
| 413 | `{"error":{"code":"TELEGRAM_PAYLOAD_TOO_LARGE","message":"Payload too large."}}` |
| 415 | `{"error":{"code":"TELEGRAM_UNSUPPORTED_MEDIA_TYPE","message":"Unsupported media type."}}` |
| 503 | `{"error":{"code":"TELEGRAM_ACCEPTANCE_UNAVAILABLE","message":"Service unavailable."}}` |

API error bodies use the existing API envelope fields where the global filter applies (`requestId`, `timestamp`). The Nginx 413 body uses `$request_id` and `$time_iso8601` like the auth limiter body. No raw body or secret is ever logged.

## 3. TG-02 and TG-03 — Inbox lifecycle, claim, attempt and retry

### 3.1 Canonical lifecycle

| Status | Meaning | Terminal? | Eligible for claim? |
|---|---|---|---|
| `received` | Durable accepted, not currently leased. | No | Yes, when `next_attempt_at IS NULL OR next_attempt_at <= clock_timestamp()` |
| `processing` | Actively leased by one worker. | No | Only via expired-lease reclaim when `lease_expires_at <= clock_timestamp()` |
| `processed` | Successful terminal state. | Yes | Never |
| `ignored` | Unsupported or intentionally ignored terminal state. | Yes | Never |
| `failed` | Terminal failure or exhausted attempts. | Yes | Never |

Rules:

- The claim query must **not** select `failed`. The earlier `status IN ('received', 'failed')` query is invalid and is removed.
- `failed`, `processed` and `ignored` are never automatically reclaimed.
- A duplicate webhook `update_id` never changes status, `attempt_count`, `fencing_token`, `next_attempt_at` or terminal fields.
- Exhausted rows may not stay in `received` or `processing`. A recovery sweep (section 3.6) finalizes them to `failed`.
- The inbox is durable internal processing state. Outbound Telegram delivery is separate. Exactly-once external delivery is not claimed.

### 3.2 Attempt count rules

- Initial `attempt_count = 0`.
- Increment exactly once in the claim or reclaim statement (per successful claim).
- Never increment when scheduling a retry.
- Never increment on lease renewal.
- Never increment on duplicate acceptance.
- Never exceed the configured cap (MVP default 5): claim and reclaim require `attempt_count < 5`.

MVP operational defaults (approved as decision D on 2026-12-26):

- Single in-process poller (ODT-05).
- Poll interval: 1 second.
- Lease duration: 30 seconds.
- Target handler budget: below 2 seconds.
- Maximum attempts: 5.
- Exponential backoff after attempts 1–4: 2, 4, 8, 16 seconds, plus bounded jitter 0–999 ms (injectable for deterministic tests).
- Cleanup batch size: 100.
- Safe `retry_after` correction: never shorten a legitimate Telegram `retry_after` to 60 seconds. Schedule `max(backoff, retry_after)` when the delay is bounded. For unusually long provider-directed delays, use safe bounded scheduling (for example a stored future `next_attempt_at` or explicit deferred review) and never retry earlier than Telegram allows. Invalid or negative values fall back to normal bounded backoff. Preserve ODT-16.

Crash during the final allowed attempt:

1. Worker claimed attempt 5 (`attempt_count = 5`).
2. Worker crashes. Lease expires.
3. Reclaim candidate check `attempt_count < 5` fails, so the row is not claimed again.
4. Exhaustion sweep sets `status = 'failed'`, `terminal_at = clock_timestamp()`, clears the lease and sets `last_error_code = 'lease_expired'`.

### 3.3 Failure classification

| Case | Inbox behavior |
|---|---|
| Transient definite failure (DB contention, retryable internal error) before attempt 5 | Conditional retry: `status = 'received'`, `next_attempt_at = now + backoff`, lease cleared. No attempt increment. |
| Transient definite failure at attempt 5 | Conditional terminal failure `failed`, `terminal_at` set. |
| Definite permanent rejection | Conditional terminal `failed` (or `ignored` for intentionally ignored non-error cases). |
| Expired lease | Reclaim with incremented fencing token and attempt; if the expired worker had attempt 5, exhaustion sweep fails the row. |
| Ambiguous external delivery | Not part of the inbox lifecycle. Phase 5 deliveries use ODT-16 terminal `unknown`; no automatic resend. |
| Interactive bot reply failure after inbox commit | Log safe code only. The inbox row stays `processed`. A reply may be lost or duplicated. No automatic inbox retry and no delivery guarantee. |
| Future notification delivery | Phase 5 only; keeps ODT-16 `unknown` semantics. |

### 3.4 Reference SQL — PostgreSQL 16

All timestamps use `clock_timestamp()` for lease and finalization checks. Transaction-start `now()` can stay stale during a long transaction and accept an expired lease.

**Durable idempotent acceptance** (one statement, autocommit or inside caller transaction). TG-R08: capture one timestamp and use it for both `received_at` and a directly ignored row's `terminal_at`; do not call `clock_timestamp()` twice:

```sql
WITH accepted AS (
  SELECT clock_timestamp() AS at
)
INSERT INTO telegram_webhook_updates (
  id, update_id, update_type, schema_version, event_type, reason_code,
  telegram_user_id, telegram_chat_id, callback_query_id, payload,
  status, attempt_count, fencing_token, received_at, terminal_at
)
SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb,
       $11, 0, 0, accepted.at,
       CASE WHEN $11 = 'ignored' THEN accepted.at ELSE NULL END
FROM accepted
ON CONFLICT (update_id) DO NOTHING
RETURNING id, status;
```

- Row returned: newly accepted (200).
- Zero rows: duplicate. Read the existing row without writing; return 200.
- Never use `ON CONFLICT DO UPDATE`.

**Initial claim** (single statement; transaction committed before handler work). TG-R05 corrects fairness: order by effective ready time, so due retries cannot be postponed indefinitely by new updates:

```sql
WITH candidate AS (
  SELECT id
  FROM telegram_webhook_updates
  WHERE status = 'received'
    AND attempt_count < 5
    AND COALESCE(next_attempt_at, received_at) <= clock_timestamp()
  ORDER BY COALESCE(next_attempt_at, received_at), id
  FOR UPDATE SKIP LOCKED
  LIMIT 1
)
UPDATE telegram_webhook_updates u
SET status = 'processing',
    attempt_count = u.attempt_count + 1,
    fencing_token = u.fencing_token + 1,
    lease_owner = $1,
    lease_expires_at = clock_timestamp() + interval '30 seconds',
    processing_started_at = COALESCE(u.processing_started_at, clock_timestamp()),
    next_attempt_at = NULL,
    last_error_code = NULL
FROM candidate
WHERE u.id = candidate.id
  AND u.status = 'received'
  AND u.attempt_count < 5
RETURNING u.*;
```

**Expired lease reclaim** (same shape, only expired `processing`):

```sql
WITH candidate AS (
  SELECT id
  FROM telegram_webhook_updates
  WHERE status = 'processing'
    AND lease_expires_at <= clock_timestamp()
    AND attempt_count < 5
  ORDER BY lease_expires_at, received_at, id
  FOR UPDATE SKIP LOCKED
  LIMIT 1
)
UPDATE telegram_webhook_updates u
SET status = 'processing',
    attempt_count = u.attempt_count + 1,
    fencing_token = u.fencing_token + 1,
    lease_owner = $1,
    lease_expires_at = clock_timestamp() + interval '30 seconds',
    next_attempt_at = NULL,
    last_error_code = COALESCE(u.last_error_code, 'lease_expired')
FROM candidate
WHERE u.id = candidate.id
  AND u.status = 'processing'
  AND u.lease_expires_at <= clock_timestamp()
  AND u.attempt_count < 5
RETURNING u.*;
```

**Attempt exhaustion and stranded-row recovery** (Phase 1B.2 refinement; run each poll cycle before claim). The sweep is bounded to at most 100 rows per batch, deterministically ordered, and locks candidates with `FOR UPDATE SKIP LOCKED` so concurrent workers do not block each other:

```sql
WITH doomed AS (
  SELECT id
  FROM telegram_webhook_updates
  WHERE (status = 'processing' AND lease_expires_at <= clock_timestamp() AND attempt_count >= 5)
     OR (status = 'received' AND attempt_count >= 5)
  ORDER BY COALESCE(next_attempt_at, received_at), id
  FOR UPDATE SKIP LOCKED
  LIMIT 100
)
UPDATE telegram_webhook_updates u
SET status = 'failed',
    terminal_at = clock_timestamp(),
    lease_owner = NULL,
    lease_expires_at = NULL,
    next_attempt_at = NULL,
    last_error_code = COALESCE(
      u.last_error_code,
      CASE WHEN u.status = 'processing' THEN 'lease_expired' ELSE 'attempts_exhausted' END
    )
FROM doomed d
WHERE u.id = d.id
RETURNING u.id;
```

**Conditional successful completion** (same transaction as domain mutations):

```sql
UPDATE telegram_webhook_updates
SET status = 'processed',
    terminal_at = clock_timestamp(),
    lease_owner = NULL,
    lease_expires_at = NULL,
    next_attempt_at = NULL,
    last_error_code = NULL
WHERE id = $1
  AND status = 'processing'
  AND lease_owner = $2
  AND fencing_token = $3
  AND lease_expires_at > clock_timestamp()
RETURNING id;
```

**Conditional retry scheduling**:

```sql
UPDATE telegram_webhook_updates
SET status = 'received',
    next_attempt_at = clock_timestamp() + make_interval(secs => $4),
    lease_owner = NULL,
    lease_expires_at = NULL,
    last_error_code = $5
WHERE id = $1
  AND status = 'processing'
  AND lease_owner = $2
  AND fencing_token = $3
  AND lease_expires_at > clock_timestamp()
  AND attempt_count < 5
RETURNING id;
```

`$4` is the bounded backoff seconds (2, 4, 8, 16 plus jitter). Do not increment `attempt_count` here.

**Conditional terminal failure**:

```sql
UPDATE telegram_webhook_updates
SET status = 'failed',
    terminal_at = clock_timestamp(),
    lease_owner = NULL,
    lease_expires_at = NULL,
    next_attempt_at = NULL,
    last_error_code = $4
WHERE id = $1
  AND status = 'processing'
  AND lease_owner = $2
  AND fencing_token = $3
  AND lease_expires_at > clock_timestamp()
RETURNING id;
```

**Conditional ignored finalization** (worker-declared intentional ignore):

```sql
UPDATE telegram_webhook_updates
SET status = 'ignored',
    reason_code = $4,
    terminal_at = clock_timestamp(),
    lease_owner = NULL,
    lease_expires_at = NULL,
    next_attempt_at = NULL,
    last_error_code = NULL
WHERE id = $1
  AND status = 'processing'
  AND lease_owner = $2
  AND fencing_token = $3
  AND lease_expires_at > clock_timestamp()
RETURNING id;
```

**Fenced lease renewal** (does not increment attempts):

```sql
UPDATE telegram_webhook_updates
SET lease_expires_at = clock_timestamp() + interval '30 seconds'
WHERE id = $1
  AND status = 'processing'
  AND lease_owner = $2
  AND fencing_token = $3
  AND lease_expires_at > clock_timestamp()
RETURNING id;
```

Zero rows on any conditional finalization, retry, failure, ignored or renewal means the worker lost the lease. Stop work. If a domain mutation shared the transaction, roll back the whole transaction.

### 3.5 Phase 1B.2 chat language ordering, provenance and retention limitation

`telegram_chats` has no per-field language version column. Audit corrections REP-R01 through REP-R05 refine the original repository implementation:

- **Native PostgreSQL ordering (REP-R01):** `TelegramChatRepository.applyLanguagePreference` compares `(newer.received_at, newer.update_id) > (source.received_at, source.update_id)` entirely inside PostgreSQL. No source timestamp is converted to a JavaScript `Date`, so microsecond TIMESTAMPTZ precision is preserved. `received_at` is primary; `update_id` is only a deterministic tie-breaker and is not assumed to be permanently monotonic.
- **Source provenance and completion binding (REP-R02):** `completeWithDomain` locks and verifies the inbox row against the exact fence before the domain mutation, passes an immutable source snapshot to the callback and registers a per-transaction completion binding. `applyLanguagePreference` requires that transaction and snapshot, accepts no caller-supplied language, derives the language from the verified `callback.language` row, checks event type, schema version, private chat/user identity, processing status, lease/fence, callback_query_id and payload kind/language, and rejects any standalone call outside `completeWithDomain`.
- **Private identity and storage minimisation (REP-R03, REP-R04):** inbox acceptance enforces `chatId === telegramUserId` before SQL; `callback_query_id` is stored only in its dedicated column, and language callback payload is exactly `{"kind":"language_callback","language":"uz-Latn"|"ru"}`.
- **Guarantee:** a delayed retry of an older callback does not overwrite a newer processed language choice while the newer inbox row is retained and language mutations run through the fenced completion transaction. Rollback is atomic: a lost lease or provenance error rolls back both the chat mutation and inbox finalization.

**Retention-dependent limitation (REP-R05) and receipt-order distinction:** the guard reads retained processed `callback.language` history. Terminal inbox rows are deleted after 30 days by retention cleanup. Receipt order is not always the same as original user action order: a callback received later can represent an earlier tap that Telegram delivered late, and a callback received earlier can be delayed in processing. The schema has no durable per-chat ordering marker. If the newer processed inbox row has already been removed after 30 days, ordering cannot be proven from the approved schema.

Safe handling within the existing schema: do not apply a language callback whose ordering cannot be proven against retained history; fail closed for such unusually delayed callbacks (for example, terminalize/fail a language callback older than the retention horizon instead of applying it) and keep language updates exclusively inside `completeWithDomain`. A stronger guarantee independent of inbox retention requires a future authorized migration adding a durable per-chat ordering marker (for example `language_source_received_at TIMESTAMPTZ` or `language_source_update_id BIGINT`). No sixth migration is created, and no owner decision is invented by Phase 1B.2 corrections or Phase 1B.3A.

## 4. TG-05 and TG-04 — Retention and cleanup

### 4.1 Approved retention policy (owner approved C, 2026-12-26)

| Data | Anchor timestamp | Retention | Phase |
|---|---|---|---|
| Terminal webhook updates (`processed`, `ignored`, `failed`) | `terminal_at` | 30 days | 1B |
| Active, `received`, `processing` updates | none | never deleted | 1B |
| Chats unlinked | `unlinked_at` | 30 days after unlink | 1B |
| Chats of soft-deleted users | `users.deleted_at` | 30 days after deletion | 1B |
| Never-linked guest chats | `last_interaction_at` | 30 days of inactivity | 1B |
| Active linked chats | not applicable | while user is linked and not deleted | 1B |
| Link challenges | expiry or consumption time | 24 hours | 2 |
| Replay markers | `expires_at` | 10 minutes after expiry | 2 |
| Notification intents and deliveries | terminal time | 90 days | 5 |

These values are approved as decision C on 2026-12-26. Approval of future-phase retention does not authorize implementation of Phase 2 or Phase 5 now.

### 4.2 Timestamp design rules

`telegram_webhook_updates`:

- `received_at`: written once by ingress on insert.
- `processing_started_at`: first claim only (`COALESCE(existing, clock_timestamp())`).
- `terminal_at`: set once when the row first enters `processed`, `ignored` or `failed`. Never cleared or changed afterward. Directly ignored ingress rows set it at insert.
- No separate `processed_at`, `failed_at` or `ignored_at` columns.

`telegram_chats`:

- `last_interaction_at`: updated to `clock_timestamp()` on each accepted authenticated interaction for this chat (private message or callback). It is the guest inactivity anchor.
- `unlinked_at`: set only by an explicit unlink transaction that also sets `user_id = NULL`. It is cleared on a successful re-link. It is never set automatically by foreign-key `ON DELETE SET NULL`.
- `created_at`: insert time. `updated_at` is omitted because `last_interaction_at` already carries activity time; another row-change timestamp adds no retention semantics.

User deletion:

- User deletion is currently soft deletion (`users.deleted_at`). Deleted-user chat cleanup joins `users` on `user_id` and compares `users.deleted_at`. No existing table change is needed; this reads `users.deleted_at` only.
- If a hard user deletion path is ever added, `ON DELETE SET NULL` clears `user_id` but does **not** set `unlinked_at`. To prevent indefinite retention, the guest fallback rule (`user_id IS NULL AND unlinked_at IS NULL AND last_interaction_at < cutoff`) deletes the row after 30 days of inactivity. Any future hard-delete module must also set `unlinked_at` in the same transaction for clean semantics. This is an explicit future dependency, not implemented here.

Re-link: a chat row has unique `telegram_chat_id`, unique `telegram_user_id`, and at most one linked row per `user_id`. Re-link clears `unlinked_at` and sets `user_id`.

Future unlink and deletion requirement (not implemented in Phase 1B.1): an explicit unlink transaction must set `user_id = NULL`, set `unlinked_at = clock_timestamp()`, and set `notifications_enabled = false` before or with the unlink. Account deletion handling must do the same for affected chats or rely on soft-deletion cleanup, and must not keep notifications enabled for deleted users. No notification CHECK constraint is added that would break `ON DELETE SET NULL`. Account linking, unlink and deletion handlers are later milestones.

### 4.3 Reference cleanup SQL (PostgreSQL 16, batch 100)

Webhook updates:

```sql
WITH doomed AS (
  SELECT id
  FROM telegram_webhook_updates
  WHERE status IN ('processed', 'ignored', 'failed')
    AND terminal_at < clock_timestamp() - interval '30 days'
  ORDER BY terminal_at, id
  FOR UPDATE SKIP LOCKED
  LIMIT 100
)
DELETE FROM telegram_webhook_updates u
USING doomed d
WHERE u.id = d.id
RETURNING u.id;
```

Chats:

```sql
WITH doomed AS (
  SELECT c.id
  FROM telegram_chats c
  LEFT JOIN users u ON u.id = c.user_id
  WHERE (c.unlinked_at IS NOT NULL
         AND c.unlinked_at < clock_timestamp() - interval '30 days')
     OR (c.user_id IS NOT NULL
         AND u.deleted_at IS NOT NULL
         AND u.deleted_at < clock_timestamp() - interval '30 days')
     OR (c.user_id IS NULL
         AND c.unlinked_at IS NULL
         AND c.last_interaction_at < clock_timestamp() - interval '30 days')
  ORDER BY c.id
  FOR UPDATE OF c SKIP LOCKED
  LIMIT 100
)
DELETE FROM telegram_chats c
USING doomed d
WHERE c.id = d.id
RETURNING c.id;
```

Rules: one bounded batch per short transaction; repeat until zero rows; safe under concurrent cleanup because of `SKIP LOCKED`; never deletes non-terminal or retryable rows; newly finalized rows cannot match until the retention interval passes. PostgreSQL does not support `DELETE ... ORDER BY ... LIMIT` directly; the CTE forms above are required.

## 5. TG-07 and TG-06 — Canonical Phase 1B schema

Exactly two tables. No existing table modification. No Phase 2 or Phase 5 table. `users` is referenced read-only.

### 5.1 `telegram_chats` (11 fields)

| Field | PostgreSQL type | Null | Default | Written by |
|---|---|---|---|---|
| `id` | `UUID` | no | application | ingress/worker |
| `user_id` | `UUID` | yes | none | unlink/re-link |
| `telegram_chat_id` | `BIGINT` | no | none | ingress/worker |
| `telegram_user_id` | `BIGINT` | no | none | ingress/worker |
| `language` | `VARCHAR(8)` | yes | none | `/settings` callback or seeded from `users.preferred_language` |
| `bot_started_at` | `TIMESTAMPTZ` | yes | none | first `/start` |
| `bot_blocked_at` | `TIMESTAMPTZ` | yes | none | future block/member signal; nullable |
| `notifications_enabled` | `BOOLEAN` | no | `false` | explicit opt-in only |
| `last_interaction_at` | `TIMESTAMPTZ` | no | `clock_timestamp()` | ingress/worker per accepted interaction |
| `unlinked_at` | `TIMESTAMPTZ` | yes | none | explicit unlink only; cleared on re-link |
| `created_at` | `TIMESTAMPTZ` | no | `clock_timestamp()` | insert |

Constraints:

- PK `id`.
- `UNIQUE (telegram_chat_id)` — name `telegram_chats_telegram_chat_id_key`.
- `UNIQUE (telegram_user_id)` — name `telegram_chats_telegram_user_id_key`.
- FK `user_id -> users(id) ON DELETE SET NULL ON UPDATE CASCADE` — `telegram_chats_user_id_fkey`.
- Partial unique index `telegram_chats_user_id_linked_unique ON (user_id) WHERE user_id IS NOT NULL` — one linked chat per user.
- Partial index `telegram_chats_unlinked_at_idx ON (unlinked_at) WHERE unlinked_at IS NOT NULL` — unlinked cleanup.
- Partial index `telegram_chats_guest_activity_idx ON (last_interaction_at) WHERE user_id IS NULL AND unlinked_at IS NULL` — guest cleanup.
- CHECK `telegram_chats_language_check`: `language IS NULL OR language IN ('uz-Latn', 'ru')`.
- CHECK `telegram_chats_block_timestamp_check`: `bot_blocked_at IS NULL OR bot_started_at IS NULL OR bot_blocked_at >= bot_started_at`.
- CHECK `telegram_chats_unlinked_pair_check`: `user_id IS NULL OR unlinked_at IS NULL`.

Index decision: the ordinary indexes on `telegram_user_id` and on `user_id WHERE user_id IS NOT NULL` from the old draft are removed because the unique constraint and partial unique index already serve those lookups.

### 5.2 `telegram_webhook_updates` (20 fields)

| Field | PostgreSQL type | Null | Default | Notes |
|---|---|---|---|---|
| `id` | `UUID` | no | application | PK; stable internal ID for domain idempotency |
| `update_id` | `BIGINT` | no | none | Telegram update ID; unique |
| `update_type` | `VARCHAR(40)` | no | none | Phase 1A update type or `unknown` for ignored |
| `schema_version` | `INTEGER` | no | none | `TELEGRAM_SCHEMA_VERSION` (1) |
| `event_type` | `VARCHAR(80)` | yes | none | Accepted event type; NULL for directly ignored rows |
| `reason_code` | `VARCHAR(40)` | yes | none | Bounded ignored allowlist; NULL otherwise |
| `telegram_user_id` | `BIGINT` | yes | none | Required for accepted events; nullable for ignored |
| `telegram_chat_id` | `BIGINT` | yes | none | Required for accepted events; nullable for ignored |
| `callback_query_id` | `VARCHAR(256)` | yes | none | Accepted callback only; matches Phase 1A limit |
| `payload` | `JSONB` | no | `'{}'::jsonb` | Minimal validated normalized payload only |
| `status` | `VARCHAR(20)` | no | `'received'` | Lifecycle state |
| `attempt_count` | `INTEGER` | no | `0` | Integer per repository convention |
| `next_attempt_at` | `TIMESTAMPTZ` | yes | none | Retry time |
| `lease_owner` | `VARCHAR(128)` | yes | none | Worker instance ID |
| `lease_expires_at` | `TIMESTAMPTZ` | yes | none | Lease expiry |
| `fencing_token` | `BIGINT` | no | `0` | Incremented on claim and reclaim |
| `received_at` | `TIMESTAMPTZ` | no | `clock_timestamp()` | Durable acceptance time |
| `processing_started_at` | `TIMESTAMPTZ` | yes | none | First claim time |
| `terminal_at` | `TIMESTAMPTZ` | yes | none | Single terminal timestamp |
| `last_error_code` | `VARCHAR(80)` | yes | none | Bounded safe code only |

Constraints:

- PK `id`.
- `UNIQUE (update_id)` — `telegram_webhook_updates_update_id_key`.
- CHECK `telegram_webhook_updates_status_check`: `status IN ('received', 'processing', 'processed', 'ignored', 'failed')`.
- CHECK `telegram_webhook_updates_schema_version_check`: `schema_version > 0`.
- CHECK `telegram_webhook_updates_attempt_count_check`: `attempt_count >= 0`.
- CHECK `telegram_webhook_updates_fencing_token_check`: `fencing_token >= 0`.
- CHECK `telegram_webhook_updates_identity_check`: `status = 'ignored' OR (event_type IS NOT NULL AND telegram_user_id IS NOT NULL AND telegram_chat_id IS NOT NULL)`.
- CHECK `telegram_webhook_updates_reason_code_check`: `reason_code IS NULL OR reason_code IN ('unsupported_update_type', 'unsupported_chat_type', 'unsupported_message', 'unsupported_command', 'unsupported_callback', 'linking_disabled')`.
- CHECK `telegram_webhook_updates_reason_pair_check`: `(status = 'ignored') = (reason_code IS NOT NULL)`.
- CHECK `telegram_webhook_updates_terminal_pair_check`: `(status IN ('processed', 'ignored', 'failed')) = (terminal_at IS NOT NULL)`.
- CHECK `telegram_webhook_updates_lease_pair_check` (TG-R01): `((status = 'processing' AND lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL) OR (status <> 'processing' AND lease_owner IS NULL AND lease_expires_at IS NULL))`.
- CHECK `telegram_webhook_updates_next_attempt_check` (TG-R02): `next_attempt_at IS NULL OR status = 'received'`.
- CHECK `telegram_webhook_updates_payload_object_check` (TG-R03): `jsonb_typeof(payload) = 'object'` (payload stays NOT NULL).
- CHECK `telegram_webhook_updates_update_id_check` (TG-R04): `update_id > 0`.

Indexes:

- PK `id`.
- Unique constraint `update_id`.
- Partial expression index (TG-R05) `telegram_webhook_updates_received_claim_idx ON ((COALESCE(next_attempt_at, received_at)), id) WHERE status = 'received'`. This expression index is custom SQL; Prisma schema does not safely represent it, so it is verified through PostgreSQL catalogs.
- Partial index `telegram_webhook_updates_processing_lease_idx ON (lease_expires_at, received_at, id) WHERE status = 'processing'`.
- Partial index `telegram_webhook_updates_terminal_cleanup_idx ON (terminal_at, id) WHERE status IN ('processed', 'ignored', 'failed')`.

Removed speculative indexes: `telegram_user_id, received_at`, `event_type, received_at`, and bare `received_at`. No Phase 1B query requires them.

### 5.3 TG-06 ignored record structure

Ignored record fields:

- `update_type = 'unknown'`, `schema_version = 1`, `event_type = NULL`, `status = 'ignored'`.
- `reason_code` from the bounded allowlist above.
- `telegram_user_id = NULL`, `telegram_chat_id = NULL`, `callback_query_id = NULL` for direct ignored ingress rows, because Phase 1A ignored results carry only `update_id` and reason and do not expose identity. Never invent placeholder Telegram IDs.
- `payload = '{}'::jsonb`. No raw Telegram JSON, message text, user names, phone numbers, plaintext tokens or provider error payloads.
- `attempt_count = 0`, `fencing_token = 0`, `terminal_at = received_at`, lease fields NULL, `last_error_code = NULL`.

Treatment:

- Valid positive integer `update_id` + normalizer result `ignored` → durable row status `ignored`, HTTP 200.
- Missing or invalid `update_id` (normalizer rejected with `TELEGRAM_UPDATE_INVALID` / `TELEGRAM_UPDATE_ID_INVALID`) → HTTP 400, no row.
- Valid `update_id` + normalizer result `rejected` (for example malformed message, invalid identity, overlong command) → HTTP 400 with safe body, no row. Authenticated malformed updates are not stored.
- Phase 2 linking events (`command.start.link`) in Phase 1B: ingress durably accepts the normalized event (payload has only `challenge_token_hash`), the worker does not touch link challenges and finalizes the row as `ignored` with `reason_code = 'linking_disabled'`. The bot does not confirm a link. Account linking stays inactive until Phase 2 authorization.

## 6. TG-08 — Webhook ingress and body limits

### 6.1 Limits

- Webhook body limit: **65,536 bytes** (64 KiB). 65,535 and 65,536 bytes are accepted if valid; 65,537 bytes is rejected with 413.
- Existing global API parsing and trusted-proxy behavior must stay unchanged.

### 6.2 Nginx

Add an exact location before the `/api/` prefix:

```nginx
location = /api/v1/telegram/webhook {
    client_max_body_size 64k;
    proxy_pass http://api:4000;
    proxy_http_version 1.1;
    error_page 413 = @telegram_too_large;
}

location @telegram_too_large {
    default_type application/json;
    add_header Access-Control-Expose-Headers "Retry-After, X-Request-ID" always;
    return 413 '{"error":{"code":"TELEGRAM_PAYLOAD_TOO_LARGE","message":"Payload too large.","requestId":"$request_id","timestamp":"$time_iso8601"}}';
}
```

Do not add a per-IP rate-limit location for the webhook (ODT-06). Nginx keeps forwarding `X-Telegram-Bot-Api-Secret-Token` including duplicate occurrences.

### 6.3 API ingress strategy

Current bootstrap (`apps/api/src/app.factory.ts`): `NestFactory.create` default body parser; no custom parser or limit is registered; trusted proxy function is configured from `TRUSTED_PROXY_CIDRS`.

Required implementation strategy:

1. Create the app with `bodyParser: false`, then register parsers explicitly in a fixed order so the webhook route is not parsed by the global JSON parser.
2. Register a webhook-only raw handler on `POST /api/v1/telegram/webhook` before the global parser (Phase 1B.3B; not registered by Phase 1B.3A):
   - Read raw bytes while counting; abort with 413 above 65,536 bytes. Do not trust `Content-Length` alone; handle missing length and chunked bodies.
   - Reject any `Content-Encoding` other than identity with 415.
   - Check content type with 415 before parsing.
   - Run raw duplicate-secret detection and secret validation before reading or logging the body where headers are available; return 401 on failure.
3. Register the global JSON parser with the **same effective limit and options the app has today**. Nest's default is Express `json()` with default `100kb` limit. Capture that as an explicit constant and keep all global API behavior and tests unchanged.
4. Strictly parse the raw bytes with an in-repo strict JSON decoder:
   - Strict UTF-8 decode (fatal; no replacement characters).
   - Full JSON grammar; reject trailing data.
   - Decode string escapes; compare decoded object keys so `"a"` and `"\u0061"` are detected as duplicates.
   - Reject duplicate keys at every object nesting level.
   - Depth cap 32 and node cap proportional to 65,536 bytes (4,096 nodes).
   - Documented Phase 1B.3A details: a leading UTF-8 BOM is rejected as malformed; unpaired UTF-16 surrogate escapes are rejected while valid surrogate pairs are accepted; parsed objects use a null prototype so inherited properties and `__proto__` are never interpreted.
   - No raw body stored in error logs or thrown error messages.
5. Pass the parsed value to `normalizeTelegramUpdate`.
6. No new dependency is required. A small in-repo strict decoder with unit tests is preferred over adding a parser dependency. If a dependency becomes necessary, propose it separately with justification and alternatives; do not install it here.

Logging/rejection rules: never log the body, headers, update JSON, message text, tokens or secrets. Log route, outcome code, request ID, duration and safe error code only. All rejection paths use the safe bodies in Section 2.3.

### 5.4 Prisma back-relation (TG-R07)

The existing `User` model gets only the back-relation `telegramChats TelegramChat[]`. A list relation is used because PostgreSQL enforces at most one linked chat per user with the partial unique index `telegram_chats_user_id_linked_unique`; Prisma one-to-one syntax requires full uniqueness on the foreign key and cannot represent the partial predicate. No SQL column, index or constraint is added to `users`. The database partial index remains the enforcement point.

### 5.5 Foreign-key locking and deployment (TG-R06)

Adding the FK `telegram_chats.user_id -> users(id)` requires a lock on the referenced `users` table. Adding the two new Telegram tables does not modify existing tables, but it is not lock-free on `users`. PostgreSQL takes a `SHARE ROW EXCLUSIVE` lock on the referenced table while it adds the foreign-key constraint. This lock blocks concurrent writes to `users` for the duration of the constraint creation.

Deployment rules:

- Run the migration in a low-traffic maintenance window for environments with active writes.
- Set a bounded `lock_timeout` (for example `SET LOCAL lock_timeout = '5s'`) inside the migration transaction so lock contention fails fast instead of queueing all later queries behind the lock.
- Keep the migration transaction short. Do not mix it with data backfill or runtime work.
- After a timeout failure, retry during a quieter window; do not use `db push` or edit migration history.
- The two tables start empty and no existing rows are touched.

## 7. Additional finding — Lease and fencing corrections

- Every conditional finalization, retry, failure, ignore and renewal checks: exact `id`, `status = 'processing'`, `lease_owner = worker`, `fencing_token = token`, and `lease_expires_at > clock_timestamp()`.
- `fencing_token` increments atomically in the claim and reclaim statements only.
- Domain database mutation and inbox finalization share one transaction. If finalization updates zero rows, roll back the complete transaction including domain mutations.
- A stale worker cannot finalize, retry, fail, ignore or renew a reclaimed row.
- Do not hold a database transaction open during external Telegram API network calls. Commit inbox finalization, then call the Bot API in a separate step.
- External side effects cannot be atomic with the database. Interactive replies after commit may be lost or duplicated. Phase 5 notification delivery keeps ODT-16 terminal `unknown` and no automatic resend. Do not claim exactly-once external delivery.

## 8. TG-03/TG-01 summary parameters

| Parameter | Value | Status |
|---|---|---|
| Webhook path | `POST /api/v1/telegram/webhook` | Approved E |
| Secret header | `X-Telegram-Bot-Api-Secret-Token` | Approved E (ODT-06) |
| Secret format | 1–256 chars `A-Z a-z 0-9 _ -` | Reuse Phase 1A validator |
| Body limit | 65,536 bytes at Nginx and API | Approved E |
| Content type | `application/json` (optional `charset=utf-8`) | Approved E |
| Compression | Reject non-identity `Content-Encoding` with 415 | Approved E |
| Poll interval | 1 s | Approved D |
| Lease duration | 30 s | Approved D |
| Handler budget | < 2 s | Approved D |
| Max attempts | 5 | Approved D |
| Backoff | 2, 4, 8, 16 s + 0–999 ms jitter | Approved D |
| `retry_after` | Never shorten a legitimate `retry_after`; bounded scheduling or explicit deferral | Approved D with correction |
| Claim order | `COALESCE(next_attempt_at, received_at), id` | Approved F TG-R05 |

## 9. Schema and index inventory summary

| Item | Count |
|---|---:|
| New tables | 2 |
| Total fields across both tables | 31 (`telegram_chats` 11, `telegram_webhook_updates` 20) |
| Primary keys | 2 |
| Unique constraints/indexes | 4 (2 on chats, 1 partial unique on chats, 1 on updates) |
| Non-unique partial indexes | 5 (2 chats cleanup, 3 updates claim/lease/cleanup) |
| Explicit indexes excluding primary keys | 9 |
| Foreign keys | 1 (`telegram_chats.user_id -> users.id`, ON DELETE SET NULL) |
| CHECK constraints | 15 (3 chats, 12 updates) |
| Existing tables modified | 0 |

## 10. Canonical test matrix

Unit tests (no DB):
- Webhook secret validation: missing, wrong, malformed, wrong length, constant-time helper parity, duplicate header array input.
- Raw duplicate-header counting on `rawHeaders`.
- Strict JSON decoder: valid, malformed, trailing data, duplicate keys top-level and nested, escaped-equivalent duplicate keys, invalid UTF-8, depth/size limits.
- Content-Type and Content-Encoding decisions.
- Normalizer regression for accepted, ignored and rejected results.
- Ignored record builder for valid `update_id` with nullable identity and bounded reason codes.
- Backoff and jitter bounds; never shorten a legitimate `retry_after`.
- Proof fencing/finalization predicates build correctly.
- Logging redaction for webhook header, body, `initData`, message text, tokens and secrets.

HTTP integration tests (full app, no real Telegram):
- 401 for missing, wrong, malformed and duplicate secret; no body processing or DB write.
- 415 for wrong/missing content type and compressed body.
- 413 at 65,537 bytes; 200 at 65,535 and 65,536 bytes for valid update.
- 400 for malformed JSON, duplicate keys (nested and escaped-equivalent), invalid UTF-8, missing/invalid `update_id`.
- 400 for rejected update shape with valid `update_id`, no row stored.
- 200 for accepted durable update and for ignored unsupported update.
- Duplicate accepted update returns 200 and does not change row state.
- Parallel duplicate acceptance creates one row.
- 503 when database acceptance is unavailable; safe body and no secret/body logging.
- 201? No: only 200 on webhook success.
- GET/PUT on webhook path returns 405.
- Existing API suite remains green (global parser regression test at existing body behavior).

PostgreSQL integration tests:
- All 15 new CHECK constraints accept valid and reject invalid rows (exact constraint name, SQLSTATE 23514).
- Unique `update_id`; partial unique linked chat per user; unique chat and Telegram user IDs.
- Idempotent acceptance under concurrency creates one row.
- Concurrent workers claim distinct eligible rows with `FOR UPDATE SKIP LOCKED`.
- Claim increments `attempt_count` and `fencing_token` exactly once.
- Terminal rows (`processed`, `ignored`, `failed`) are never claimed; duplicate acceptance never resets counters or terminal state.
- Expired processing lease is reclaimed with incremented fencing token and attempt count.
- Stale worker finalization, retry, failure, ignore and renewal affect zero rows after reclaim.
- Completion with valid fence works; finalization after lease expiry (clock moves past lease) fails even inside a transaction started earlier.
- Domain mutation and finalization commit or roll back together (zero-row finalization rolls back domain row).
- Final-attempt worker crash leaves row reclaimable? No: exhaustion sweep sets `failed` with `terminal_at`; no claim beyond attempt 5.
- Retry scheduling does not increment attempts; backoff `next_attempt_at` is in the future; max 5 enforced.
- Attempt exhaustion finalizes `failed`; never stranded in `received`/`processing`.
- Ignored finalization sets `reason_code` and `terminal_at`; check constraints accept ignored row with nullable identity.
- Cleanup deletes only terminal rows older than cutoff, in bounded batches, and never active/retryable/newly finalized rows.
- Chat unlink sets `user_id = NULL` and `unlinked_at`; re-link clears `unlinked_at`; one linked chat per user enforced; FK SET NULL behavior documented and does not set `unlinked_at`; guest fallback cleanup applies.
- Soft-deleted user chat cleanup uses `users.deleted_at`.
- Migration replay: 4 existing migrations + 1 additive Telegram migration applies cleanly on disposable PostgreSQL 16; second deploy no-op; existing 1471 tests still pass; new constraints/indexes verified by catalog; count changes: 22 tables, 17+15=32 CHECK constraints, index counts +9.

Infrastructure tests:
- Nginx config policy: webhook exact location has 64k limit and JSON 413 body; no per-IP webhook limiter; duplicate secret header forwarded through real Nginx to API returns 401; oversized body through Nginx returns 413; normal API routes keep `client_max_body_size 25m`.
- Graceful shutdown stops poller, waits for in-flight claim/handler up to bounded time, releases no partial state; no new claim after stop signal.
- Mock Bot API transport only in automated tests; no real Telegram requests.
- CI PostgreSQL job applies migrations and runs the full suite.

## 11. Owner decision package (approved 2026-12-26 with corrections)

Approval record: the Project Owner approved decisions A-F on 2026-12-26 with technical corrections TG-R01 through TG-R08. Decision E keeps the 413-at-Nginx-before-authentication note. Decision D corrects `retry_after` so a legitimate provider delay is never shortened to 60 seconds. Decision F adopts the corrected expressions in Sections 3 and 5. Text below records the original proposal and final wording; the approval record above controls.

### A. ODT-03 — Phase 1B schema and migration authorization

- Recommended option: authorize only `telegram_chats`, `telegram_webhook_updates`, one additive migration, and isolated disposable PostgreSQL verification.
- Justification: minimal durable inbox needed for Phase 1B; no existing table change; DB-001/DB-002 closed; CI enforces migration replay.
- Proposed approval wording: "Approve exactly two new tables, `telegram_chats` and `telegram_webhook_updates`, as specified in TELEGRAM_PHASE_1B_FINAL_SPECIFICATION_V1.md Section 5, one additive migration, and isolated disposable PostgreSQL 16 verification. No other schema change is approved."
- Remaining risks: partial index and CHECK constraint behavior must be verified in the disposable drill; target preflight still required before deployment.
- Required before: schema and migration work (1B.1). Not before reading-only specification work.

### B. ODT-11 — Token custody, rotation and connectivity

- Confirmed already: bot username `@X_DealerBot`; Project Owner owns BotFather; one bot for development and initial pilot; separate test bot deferred.
- Recommended option: backend-only secret custody; no credentials in source control or AI chats; separate webhook secret and Bot API token; documented rotation procedure for both; owner Telegram ID allowlist during initial live testing; explicit approval required before real connectivity.
- Justification: separates webhook authentication from Bot API credential; limits blast radius; allows controlled first live test.
- Proposed approval wording: "Confirm backend-only custody of the Bot API token and webhook secret, separate values for each, documented rotation procedures for both, and an owner-only Telegram ID allowlist for the first live test. Real webhook registration and live Telegram connectivity require explicit later approval."
- Remaining risks: operational connectivity and secret rotation drill not yet executed.
- Required before: live connectivity and real token use (1B.8). Not required for mock implementation (1B.1–1B.7).

### C. Retention policy

- Recommended option: the Section 4.1 values (30d terminal inbox, 30d unlinked/deleted/guest chats, 24h link challenges, 10m replay markers, 90d notifications).
- Justification: bounded retention, prevents indefinite guest rows, matches data minimization.
- Proposed approval wording: "Approve the retention values in TELEGRAM_PHASE_1B_FINAL_SPECIFICATION_V1.md Section 4.1 for Phase 1B, Phase 2 and Phase 5, implemented by bounded cleanup jobs."
- Remaining risks: cleanup job scheduling and monitoring not yet implemented.
- Required before: production use of cleanup and before Phase 2; for Phase 1B acceptance, retention approval is required before enabling deletion.

### D. Poller operational defaults

- Recommended option: single in-process poller (ODT-05 approved), 1 s poll, 30 s lease, <2 s handler budget, max 5 attempts, backoff 2/4/8/16 s, jitter 0–999 ms, no shortening of a legitimate `retry_after`; use bounded scheduling or explicit deferral for long provider delays.
- Justification: simple, matches single-instance pilot, bounded work and recovery.
- Proposed approval wording: "Approve the Phase 1B poller defaults in Section 3.2 and Section 8 of the final specification."
- Remaining risks: multi-instance behavior later requires shared claim (already DB-based) and monitoring.
- Required before: implementation of poller (1B.4).

### E. Webhook ingress contract

- Recommended option: Section 2 contract (header-only auth, exact path, error precedence, safe bodies, strict JSON with duplicate-key rejection, 65,536-byte limit at Nginx and API).
- Justification: matches ODT-06 and Telegram header auth; closes duplicate-header/duplicate-key/body-limit gaps.
- Proposed approval wording: "Approve the webhook ingress contract in Sections 2 and 6, including the 65,536-byte webhook body limit at Nginx and API and the stated error responses."
- Remaining risks: real proxy path must be tested; Nginx behavior for duplicate headers verified in infrastructure tests.
- Required before: webhook implementation (1B.3).

### F. Final two-table database schema proposal

- Recommended option: Section 5 schema as corrected by TG-R01 through TG-R08 (31 fields, 15 CHECK constraints, 4 unique indexes, 5 partial non-unique indexes, 1 FK).
- Justification: minimal, no existing table change, supports lifecycle, fencing, ignored compatibility and retention.
- Proposed approval wording: "Approve the canonical two-table schema in Section 5 as the Phase 1B migration contract."
- Remaining risks: exact Prisma representation and generated SQL must be reviewed in 1B.1; catalog verification required.
- Required before: schema implementation (1B.1).

Approval record: ODT-03 (A), ODT-11 operational policy (B), retention (C), poller defaults (D), webhook ingress (E) and final schema with corrections (F) are approved on 2026-12-26. Actual live Telegram connectivity, credential provisioning and operational verification remain pending separate explicit authorization.

## 12. Implementation sequence (after owner approval)

| Milestone | Scope | Dependencies | Expected files | Acceptance |
|---|---|---|---|---|
| 1B.1 | Two-table additive migration, Prisma models, constraint tests, disposable replay — **owner-accepted 2026-12-26** | Approved A, F with corrections, C | `apps/api/prisma/schema.prisma`, new migration directory, new `*.pg.test.ts`, vitest config entry | Accepted; evidence in `docs/database/TELEGRAM_PHASE_1B_SCHEMA_IMPLEMENTATION_REPORT_V1.md` |
| 1B.2 | Durable inbox repository and chat state repository using Section 3 SQL, including audit corrections REP-R01 through REP-R05 — **technically complete pending final owner acceptance of correction evidence** | 1B.1 | `apps/api/src/telegram/telegram-inbox.repository.ts`, `telegram-chat.repository.ts`, shared helpers, unit + PG tests | 31 repository PG tests, 3 repository unit tests; all pass; evidence in `docs/database/TELEGRAM_PHASE_1B_REPOSITORY_IMPLEMENTATION_REPORT_V1.md` and ingress foundation report |
| 1B.3A | Independently testable ingress foundations: strict JSON decoder, raw secret-header validation, media/encoding validation, bounded body reader, ingress validator, safe response contracts and Telegram environment configuration — **technically complete pending owner acceptance** | 1B.2, ingress approval (E), ODT-06 | `telegram-strict-json.ts`, `telegram-webhook-ingress.ts`, `telegram-webhook-body.ts`, related tests, `config/env.ts` | Strict decoder, 401/415/413/400 precedence, byte boundaries, aborted streams, config and redaction tests pass; route not registered |
| 1B.3B | Webhook controller, repository integration, raw header/body wiring, Nginx route and infrastructure duplicate-header verification | 1B.3A, ingress approval (E), ODT-06 | controller/parser wiring, Nginx config, HTTP + real Nginx tests | All 200/400/401/413/415/503 cases, durable acceptance, Nginx 64k JSON 413 and duplicate-header path pass |
| 1B.4 | In-process poller, lease renewal, retry/backoff, exhaustion sweep, graceful shutdown, mock transport wiring | 1B.2, defaults approval (D), ODT-05 | poller/handler service files, shutdown hooks | `test:pg` + concurrency tests; idle loop stoppable; no transaction around network call |
| 1B.5 | Chat state and command handlers (`/start`, `/help`, `/settings`, language callback, linking-disabled response) | 1B.3, 1B.4, ODT-02 approved | handler files, response wiring | Unit + mock integration tests; no account linking; no raw payload logged |
| 1B.6 | Mock integration, HTTP + PG concurrency suite, redaction/security tests, full regression | 1B.5 | integration test files | Canonical test matrix mostly covered; 1471 existing tests still pass |
| 1B.7 | CI integration acceptance: migration deploy + status + full PostgreSQL suite in GitHub Actions | 1B.6 | No workflow change needed (CI already runs migrate deploy/status/test:pg once migration is committed) | CI run all jobs green with the new test counts |
| 1B.8 | Separately authorized live Telegram test: token custody, rotation, owner allowlist, webhook registration | 1B.7, ODT-11 (B), explicit live approval, staging access | Operational runbook only | Live `/start`, health check, rotation drill; no production deployment |

No circular requirements: ODT-03 and schema approval unlock 1B.1; ODT-11 is only needed at 1B.8. DB-004, DB-005 and DB-006 are not prerequisites for the basic Phase 1B inbox.

## 13. Open items and non-approvals after 2026-12-26 approval

- Decisions A-F are approved on 2026-12-26, with technical corrections TG-R01 through TG-R08. ODT-03 and ODT-11 operational policy are approved; live connectivity, credential provisioning and operational verification remain pending separate authorization.
- Retention values are approved. Phase 2 and Phase 5 implementation is not authorized.
- Schema approval covers only the two tables and one additive fifth migration. Phase 1B.2 repository audit corrections and Phase 1B.3A ingress foundations are technically complete pending owner review; Phase 1B.3B controller/route/Nginx work, poller, handlers and live connectivity remain later milestones.
- Database Freeze remains NO-GO; no production deployment is authorized.
- Account linking, `initData` session exchange, notifications and Mini App activation remain out of Phase 1B.
- The only database operations authorized are isolated disposable PostgreSQL 16 verification databases.
