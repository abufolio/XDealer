# Telegram Transaction and Concurrency Design V1

> Canonical Phase 1B correction (2026-12-26): docs/planning/TELEGRAM_PHASE_1B_FINAL_SPECIFICATION_V1.md Sections 3, 4 and 7 control lifecycle, SQL, retry, fencing and cleanup. This document keeps the concurrency rationale. The old failed-row claim, double attempt increment, invalid DELETE SQL and lease condition gaps below are superseded.

- **Status:** Documentation only. No schema, migration or database change is authorized.
- **Branch:** `feat/telegram-bot-mvp`
- **Purpose:** Define atomic and concurrent behavior for the durable Telegram inbox and related Phase 2 and Phase 5 flows.

## 1. Concurrency model

- Use PostgreSQL `READ COMMITTED`.
- Use row-level locks in a documented order.
- Use `FOR UPDATE SKIP LOCKED` for worker claim queries.
- Use a fencing token for every processing lease.
- Keep all domain mutation and inbox finalization in the same transaction where possible.
- Roll back the whole transaction on any failure.

## 2. Durable acceptance

### 2.1 Operation

1. Validate the webhook secret before database access.
2. Normalize the update into the approved envelope.
3. Open a transaction.
4. Insert a row into `telegram_webhook_updates`.
5. On unique `update_id` conflict, roll back the insert and read the existing row.
6. Return HTTP 200 after durable acceptance, whether the row is new or duplicate.

### 2.2 Duplicate acceptance

- A duplicate `update_id` is not an error.
- The existing row status is not changed by duplicate acceptance.
- The HTTP response is 200.
- Worker status does not affect the HTTP response.

### 2.3 Stored payload rule

The stored payload contains only the validated normalized envelope. It may include:

- `update_id`
- `update_type`
- `schema_version`
- `event_type`
- `telegram_user_id`
- `chat_id`
- `callback_query_id`
- `challenge_token_hash`

It must not include raw Telegram Update JSON, unrestricted message text, plaintext tokens or raw provider errors.

## 3. Worker claim

### 3.1 Claim query

Canonical claim SQL: see `docs/planning/TELEGRAM_PHASE_1B_FINAL_SPECIFICATION_V1.md` Section 3.4. The earlier query that selected `status IN ('received', 'failed')` is invalid and removed: terminal `failed` rows are never auto-reclaimed.

### 3.2 Claim transaction

1. Select one eligible `received` row with `COALESCE(next_attempt_at, received_at) <= clock_timestamp()` and `attempt_count < max`, ordered by `COALESCE(next_attempt_at, received_at), id`, using `FOR UPDATE SKIP LOCKED` (TG-R05 fairness correction).
2. Increment `fencing_token`.
3. Set `status = 'processing'`.
4. Set `lease_owner` and `lease_expires_at`.
5. Set `processing_started_at` if it is null.
6. Increment `attempt_count` exactly once.
7. Commit.

`SKIP LOCKED` prevents workers from waiting on each other. Each worker gets a distinct row or no row.

## 4. Lease renewal

Lease renewal is optional. If used, it must occur in a transaction that checks the fencing token:

```sql
UPDATE telegram_webhook_updates
SET lease_expires_at = clock_timestamp() + interval '30 seconds'
WHERE id = :id
  AND lease_owner = :worker
  AND fencing_token = :token
  AND status = 'processing'
  AND lease_expires_at > clock_timestamp();
```

If zero rows are updated, the worker has lost the lease and must stop.

## 5. Stale lease reclaim

A separate claim query can reclaim expired leases:

```sql
SELECT *
FROM telegram_webhook_updates
WHERE status = 'processing'
  AND lease_expires_at <= clock_timestamp()
  AND attempt_count < 5
ORDER BY lease_expires_at, received_at, id
FOR UPDATE SKIP LOCKED
LIMIT 1;
```

The reclaim transaction increments `fencing_token` and `attempt_count` once and resets `lease_owner` and `lease_expires_at`. If the expired row already has `attempt_count >= 5`, the exhaustion sweep finalizes it as failed with `terminal_at`; it is never reclaimed again. Full SQL: canonical specification Section 3.4.

## 6. Conditional completion

Completion must be conditional on the fencing token:

```sql
UPDATE telegram_webhook_updates
SET status = 'processed',
    terminal_at = clock_timestamp(),
    lease_owner = NULL,
    lease_expires_at = NULL,
    last_error_code = NULL
WHERE id = :id
  AND status = 'processing'
  AND lease_owner = :worker
  AND fencing_token = :token
  AND lease_expires_at > clock_timestamp();
```

Finalization must also verify `lease_owner` and an unexpired lease via PostgreSQL `clock_timestamp()`. Transaction-start `now()` can accept a stale lease during a long transaction.

If zero rows are updated, the worker lost the lease. The transaction must roll back any domain mutation made in the same transaction.

## 7. Retry scheduling

For a retryable definite rejection before attempt 5:

1. Do not increment `attempt_count` here; it was already incremented exactly once at claim.
2. Set `status = 'received'`.
3. Set `next_attempt_at` using bounded backoff (2, 4, 8, 16 seconds plus bounded jitter).
4. Clear lease fields.
5. Add the same `id`, `lease_owner`, `fencing_token` and `lease_expires_at > clock_timestamp()` guard.
6. Keep `last_error_code`.

At attempt 5, a retryable failure becomes terminal `failed` with `terminal_at` instead of scheduling retry.

For ambiguous external delivery: this belongs to Phase 5 deliveries, not the Phase 1B inbox. Keep ODT-16 terminal `unknown` and do not resend. An expired inbox lease is recovered as in Section 5.

## 8. Maximum attempt exhaustion

When `attempt_count` reaches the configured maximum (5):

1. Set `status = 'failed'`.
2. Set `terminal_at = clock_timestamp()`.
3. Set `last_error_code`.
4. Clear lease fields.
5. Do not schedule another attempt.

A claim-cycle exhaustion sweep also finalizes expired `processing` or stranded `received` rows with `attempt_count >= 5` to `failed` so they never stay stranded. The row remains available for cleanup after the retention period.

## 9. Terminal row cleanup

Cleanup runs in bounded batches (100). PostgreSQL does not allow `DELETE ... ORDER BY ... LIMIT` directly, so use a CTE with bounded selection and `FOR UPDATE SKIP LOCKED`:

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

Each batch is a separate short transaction; repeat until zero rows. Cleanup uses `terminal_at` and must not delete active, processing, retryable or newly finalized rows. Chat cleanup SQL is in the canonical specification Section 4.3.

## 10. Fencing and domain mutation coordination

Fencing terminal finalization alone is not enough. A stale worker could apply a domain mutation in one transaction and then fail finalization in another transaction. That would leave a side effect without a completed inbox row.

The required coordination is:

1. Claim the inbox row and increment the fencing token.
2. Apply all domain mutations in the same transaction.
3. Make domain mutations conditional or idempotent using the inbox row ID or fencing token.
4. Finalize the inbox row in the same transaction.
5. Commit once.

If the fencing token no longer matches, the entire transaction must roll back, including domain mutations.

### 10.1 Account linking example

For `/start link_<token>`:

1. Claim the inbox row.
2. Consume the link challenge by hash in the same transaction.
3. Create or update the user-session link only if the challenge consumption succeeds.
4. Finalize the inbox row with the same fencing token.
5. Commit.

A stale worker cannot consume the same challenge twice because challenge consumption is conditional on `status = 'active'`.

### 10.2 External replies

External Telegram replies must not be sent inside the transaction that finalizes the inbox row. The worker should:

1. Process and finalize the inbox row.
2. Commit.
3. Send the reply in a separate step.

If the process crashes after commit but before the reply, the reply may be lost or duplicated. This is acceptable for the approved at-most-once notification model, and interactive replies may be retried with possible duplicates.

## 11. Account linking and replay protection

### 11.1 Challenge creation

1. Generate 32 random bytes.
2. Encode them as unpadded Base64URL. The result is 43 characters.
3. Hash the canonical 43-character string with SHA-256.
4. Store only `challenge_token_hash`.
5. Set a short expiry.
6. Supersede older active challenges for the same user in the same transaction.

### 11.2 Challenge consumption

```sql
UPDATE telegram_link_challenges
SET status = 'consumed',
    consumed_at = now(),
    consumed_by_telegram_user_id = :telegram_user_id
WHERE challenge_token_hash = :hash
  AND status = 'active'
  AND expires_at > now();
```

If zero rows are updated, the challenge is invalid, expired or already consumed.

### 11.3 Telegram identity uniqueness

`users.telegram_id` is unique. A link attempt for a Telegram ID already linked to another user must fail with a conflict. No automatic transfer or merge is allowed.

### 11.4 Additional confirmation

A transferred deep link is not proof that both identities belong to the same person. The recommended mitigation is:

- Require the user to be authenticated in the web session before creating the challenge.
- Show the Telegram username or user ID in the confirmation UI.
- Require an explicit confirmation action before the challenge is consumed.
- Expire the challenge quickly.

This adds friction but reduces unauthorized binding risk.

### 11.5 Unlinking and session revocation

On unlink:

1. Clear or null `users.telegram_id` in a transaction.
2. Revoke all sessions with `auth_method = 'telegram'` for that user.
3. Cancel pending notification intents and deliveries.
4. Commit.

Existing OTP and password sessions remain valid.

### 11.6 Replay marker claim

```sql
INSERT INTO telegram_init_replays (id, purpose, replay_key, telegram_user_id, expires_at)
VALUES (...)
ON CONFLICT (purpose, replay_key) DO NOTHING;
```

The application must check whether the insert succeeded. If it did not, the request is a replay.

For atomic claim and issuance:

1. Insert the replay marker.
2. Verify `initData`.
3. Issue the session.
4. Mark the replay marker consumed.
5. Commit.

If any step fails, roll back the transaction.

## 12. Notification data architecture

### 12.1 Recipient preferences

- Explicit opt-in is required.
- Bot start eligibility is stored separately from opt-in.
- Blocking the bot sets `bot_blocked_at` and cancels pending deliveries.

### 12.2 Intent creation

Notification intent creation must be idempotent. The idempotency key should include the recipient, event type and source entity. If the same key is submitted twice, the existing intent is returned.

### 12.3 Delivery claim

Use the same `FOR UPDATE SKIP LOCKED` and fencing pattern as the inbox. A delivery worker claims one row, increments the fencing token and sets `status = 'sending'`.

### 12.4 Bounded retries

- Retryable definite rejection uses bounded backoff.
- Permanent rejection moves the delivery to `rejected`.
- Ambiguous delivery moves the delivery to `ambiguous` and then `unknown`.
- An expired sending lease moves the delivery to `unknown`.
- No automatic resend occurs after `unknown`.

### 12.5 Cancellation

On unlink or opt-out:

1. Cancel pending intents.
2. Cancel pending deliveries.
3. Keep terminal delivery rows for audit and retention.

## 13. Deadlock and lock ordering

Recommended lock order:

1. `users`
2. `telegram_chats`
3. `telegram_webhook_updates`
4. `telegram_link_challenges`
5. `telegram_init_replays`
6. `telegram_notification_intents`
7. `telegram_notification_deliveries`

Workers should claim only one inbox or delivery row at a time. Batch operations should process rows in ascending `received_at, id` order.

## 14. Crash recovery

- A processing row with an expired lease is reclaimable.
- The new worker increments the fencing token.
- The old worker's finalization fails.
- Domain mutations made by the old worker must roll back because they are in the same transaction.
- If a domain mutation cannot be rolled back, it must be idempotent and keyed by the inbox row or fencing token.

## 15. Required acceptance tests

- Duplicate update returns HTTP 200 and does not create a second row.
- Two workers cannot claim the same row.
- A stale worker cannot finalize after lease expiry.
- Domain mutation and finalization commit or roll back together.
- Challenge consumption is single-use.
- Replay marker insertion prevents duplicate session issuance.
- Ambiguous delivery becomes terminal unknown.
- Expired sending lease becomes terminal unknown.
- Cleanup does not delete active or retryable rows.