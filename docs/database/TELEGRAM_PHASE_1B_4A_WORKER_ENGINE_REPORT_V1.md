# Telegram Phase 1B.4A Worker Engine Report

Date: 2026-12-26.

## Scope

Independently callable single-update worker engine and retry policy for Telegram Phase 1B.

## Changed files

- apps/api/src/telegram/telegram-worker-event.ts
- apps/api/src/telegram/telegram-retry-policy.ts
- apps/api/src/telegram/telegram-failure-classifier.ts
- apps/api/src/telegram/telegram-worker.service.ts
- apps/api/src/telegram/telegram-worker.test.ts
- apps/api/src/telegram/telegram-worker-event.test.ts
- apps/api/src/telegram/telegram-retry-policy.test.ts
- apps/api/src/telegram/telegram-failure-classifier.test.ts
- apps/api/src/telegram/telegram-worker.pg.test.ts
- apps/api/src/telegram/telegram-inbox.repository.ts (added findById)
- apps/api/vitest.integration.config.ts
- docs/planning/TELEGRAM_OWNER_DECISIONS_V1.md
- docs/planning/TELEGRAM_PHASE_1B_INTEGRATION_GATE_V1.md
- docs/planning/TELEGRAM_PHASE_1B_FINAL_SPECIFICATION_V1.md

## Worker API

TelegramWorkerService.runOnce() claims at most one inbox update and returns a discriminated result: idle, busy, processed, ignored, retry_scheduled, failed, lease_lost, infrastructure_error, uncertain_commit.

## Claim and reclaim fairness

Alternating claim/reclaim priority per invocation with fallback.

## Stored event validation

Persisted payloads are validated as untrusted data before processing.

## Retry policy

Approved backoff 2/4/8/16 seconds, max 5 attempts, bounded jitter 0-999 ms, retry_after used as max.

## Failure classification

Typed errors and explicit classification matrix; no arbitrary message retry.

## Fencing and lease loss

Existing fence predicates preserved; stale workers cannot finalize.

## Uncertain commit handling

Reconciles via findById; reports infrastructure_error or uncertain_commit without repeating mutation.

## Linking disabled

command.start.link is ignored with linking_disabled and not retried.

## Post-commit transport

Transport runs only after confirmed commit; failures keep row processed.

## Test evidence

- API unit tests: 1324 passed (84 files).
- PostgreSQL integration tests: 223 passed (17 files).
- Worker PG tests: 14 passed.

## Migration and schema preservation

schema.prisma and all five migrations unchanged.

## Remaining limitations

No background polling, timers, lifecycle hooks, real handlers, real transport, live connectivity, deployment or Database Freeze. Phase 1B.4B and Phase 1B.5 remain pending.