# Telegram Phase 1B.4B Poller, Lifecycle and Recovery Report

## Status
Implemented on branch `feat/telegram-phase-1b-poller-lifecycle`. Production activation remains disabled.

## Worker audit corrections
- R01: implicit no-op handler removed; missing handler returns idle without claim/reclaim/attempt increment.
- R02: claim/reclaim and finalization paths return infrastructure_error on DB failure.
- R03: invalid retry_after falls back to ordinary backoff; terminal attempt checked before delay.
- R04: classifier uses explicit classes/codes; unknown errors are unexpected, not uncertain commit.
- R05: reply intent and post-commit transport dispatch contract added.
- R06/R07: stored event validation strengthened; exact allowlisted payload fields; duplicate callback ids rejected.

## Poller
- Single in-process poller, one active worker operation, one-second idle interval.
- Lifecycle states: disabled, starting, running, idle, backoff, stopping, stopped.
- Idempotent start/stop, no overlap, cancellable waits, maintenance scheduling.

## Configuration
- TELEGRAM_POLLER_ENABLED default false; requires TELEGRAM_ENABLED=true.

## Tests
- API unit: 1329 passed (85 files).
- PostgreSQL: 223 passed (17 files).