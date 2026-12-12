# Background Jobs

Background work must be durable. The queue and execution backend is deferred (ADR-001, owner decision `ODR-A01`).
Heavy work never blocks a request `[FROM_TZ §17.1]`. Durable execution, retries, idempotency, persisted job status
and failure recovery are required before Excel import/export implementation.

## 1. Queues

| Queue | Job | Trigger | Retry | Idempotency |
|---|---|---|---|---|
| `imports` | `processExcelImport` | Dealer upload | 3, backoff | by `import_job.id` |
| `imports` | `confirmImport` | Dealer confirm | 3 | by job id + confirm token |
| `exports` | `buildExport` | Dealer/admin export | 3 | by `export_job.id` |
| `freshness` | `recomputeFreshness` | Hourly cron | 2 | idempotent by definition |
| `notifications` | `sendNotification` | Domain event | 5, exponential | by `notification.id` |
| `analytics` | `aggregateDaily` | Daily cron | 2 | by date key |
| `cleanup` | `expireOtp` | Every 10 min | 1 | idempotent |
| `cleanup` | `deactivatePromotions` | Every 5 min | 1 | by promotion status |
| `cleanup` | `expireSubscriptions` | Hourly | 1 | by period end |
| `cleanup` | `pruneRecentlyViewed` | Daily | 1 | idempotent |

## 2. Excel import worker

```mermaid
flowchart LR
    Q["imports queue job"] --> S["Download from S3"]
    S --> P["Stream-parse rows"]
    P --> V["Validate columns"]
    V --> M["Match canonical product"]
    M --> B["Build offer candidates + errors"]
    B --> J["Update import_jobs(status=needs_confirmation)"]
    J --> N["Notify dealer"]
```

Sound design constraints `[ARCHITECTURE_DECISION]`:

- Stream rows; do not load the file into memory.
- Batch DB reads/writes (e.g. 500 rows).
- Store errors in `import_job_errors` with row/column.
- Never create products during import; only offers or requests.
- Progress is persisted so an interrupted job can resume or be retried.

## 3. Freshness cron

```
every hour:
  UPDATE dealer_offers
  SET freshness =
    CASE
      WHEN now() - last_price_updated_at <= make_interval(days => :fresh_days)     THEN 'fresh'
      WHEN now() - last_price_updated_at <= make_interval(days => :update_days)    THEN 'update_recommended'
      WHEN now() - last_price_updated_at <= make_interval(days => :stale_days)     THEN 'stale'
      ELSE 'excluded'
    END
  WHERE status = 'active';
```

- Thresholds read from `system_settings` (never hard-coded in SQL).
- `freshness` is derived; `status` is the lifecycle (`active`/`archived`) and is never written by this job (AR-11).
- The job only touches rows whose state can change: `WHERE status='active' AND freshness <> 'excluded'` in the
  production query, backed by a partial index.
- Emits `offer.stale` events, notified once per threshold crossing.

### 3.1 Subscription expiry job

```
 hourly:
   pending_activation older than billing.intent_ttl_hours (72) -> cancelled, payment -> failed
   active with current_period_end < now() and auto_renew=true  -> attempt renewal / past_due
   active with current_period_end < now() and auto_renew=false -> expired
   past_due past grace_days                                   -> expired
```

All transitions are idempotent and audited when performed by an admin action rather than the scheduler.

## 4. Notification worker

- Consumes `notification` rows with `status=queued`.
- Sends by channel (SMS, Telegram).
- Sets `status=sent/failed`, `sent_at`.
- Retries with exponential backoff; after max attempts, marks `failed` and alerts.
- Deduplicates identical payloads within a short window `[PROPOSED]`.

## 5. Scheduling

- Use a single scheduler for cron (`@nestjs/schedule`) with a distributed single-runner guarantee so only one instance runs. The lock mechanism follows the deferred backend choice.
- Cron jobs are idempotent.
- Long jobs report progress to the row and to the UI.

## 6. Operational rules

| Rule | Reason |
|---|---|
| Jobs must not run unbounded | Protect DB/CPU |
| Every job has a timeout | Avoid stuck workers |
| Failed jobs are visible in monitoring | Reliability |
| Job payloads are minimal (ids), data read from DB | Prevent stale payloads |
| No PII in queue payloads | Privacy |
| Rate-limit outbound SMS/Telegram | Provider quotas |

## 7. Monitoring

- Queue depth, failure rate, job duration metrics.
- Sentry captures thrown errors with job id.
- Alerts when `imports` backlog > threshold or `notifications` failed > threshold.

## 8. Testing

- Unit tests for processors with a mocked queue.
- Integration tests with a test double for the selected job backend. No Redis container is required while Redis is deferred.
- E2E: upload a small Excel and observe job completion.
- Failure tests: malformed file, provider failure, timeout.
