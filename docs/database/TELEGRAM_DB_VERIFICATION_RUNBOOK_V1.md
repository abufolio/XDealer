# Telegram DB Verification Runbook V1

- **Status:** Documentation only. Database Freeze NO-GO. No PostgreSQL started, no migrations executed, no DB writes.
- **Purpose:** Prepare disposable PostgreSQL verification for Telegram auth transaction and concurrency scenarios.

## Prerequisites (owner authorization required)
- Owner explicit authorization for local PostgreSQL access.
- Disposable PostgreSQL instance (Docker per ODR-A02: postgres:18.7-trixie, 127.0.0.1:5432).
- Shadow database `xdealer_shadow` for Prisma migration verification only after authorization.
- Environment variables in `.env` (not committed).

## Scenarios to verify (UNVERIFIED until executed)
1. Migration compatibility — clean migration drill on disposable DB.
2. Failed-state transaction persistence — challenge marked failed commits audit row.
3. Credential issuance rollback — failure rolls back user creation + identity binding + consumption.
4. Concurrent challenge consumption — two workers, one succeeds, one gets 0 rows.
5. Concurrent identity binding — conditional updateMany affected-row check prevents double bind.
6. Duplicate contact updates — idempotent markContactReceived.
7. Terminal state preservation — consumed challenge cannot be re-consumed.
8. Deleted-account restrictions — restricted account blocks completion.
9. Unique constraint conflict handling — duplicate telegram_id rejected.

## Execution (after authorization)
- Run API PG test suite: `pnpm --filter @xdealer/api test` with DATABASE_URL set.
- Record results in `TELEGRAM_PHASE_1B_6_VERIFICATION_REPORT_V1.md`.
- Mark each scenario PASS/FAIL with run ID.

## Current status
All scenarios UNVERIFIED. No execution performed. Database Freeze remains NO-GO.