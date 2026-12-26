# Telegram Phase 1B.3B Webhook Integration Report

Date: 2026-12-26.

## Scope

Phase 1B.3B NestJS webhook integration, ingress corrections, conditional Telegram registration, durable inbox acceptance, Nginx 64 KiB edge policy, HTTP tests and real isolated proxy verification.

## Baseline

- Starting branch HEAD: db92d1d881f4f072dc5172ca9488e1eae279fb89
- Main baseline: c7273f62d251a1cf2bc0b070b91992d0a23f082a
- Branch was 18 commits ahead of main and zero behind before corrections.

## Audit dispositions

- WEB-R01: CONFIRMED. Telegram ingress middleware was registered unconditionally. Corrected in app.factory.ts.
- WEB-R02: CONFIRMED. Service accepted the full ingress union. Narrowed to accepted and ignored results only.
- WEB-R03: CONFIRMED. Broad message regex replaced with specific typed/message classification.
- WEB-R04: CONFIRMED. Nginx 413 contract restored with requestId and timestamp; HSTS preserved in the 413 location.
- WEB-R05: PARTIALLY CONFIRMED. Existing HTTP tests expanded; PG-backed test coverage remains repository-level.
- WEB-R06: VERIFIED. Real isolated Nginx -> API -> PostgreSQL drill completed.

## Numeric decoder correction

`isExactIntegerToken()` now rejects `1e-1`, `1e-2` and accepts exact integers, including `0e-100`.

## Real proxy verification

Disposable PostgreSQL 16, NestJS API and Nginx were used on loopback-only ports. All five migrations were applied and status was up to date.

Observed results:

- Valid webhook: HTTP 200 and database row created.
- Missing secret: HTTP 401.
- Wrong secret: HTTP 401.
- Duplicate identical secret headers: HTTP 401.
- Duplicate different secret headers: HTTP 401.
- Mixed-case duplicate headers: HTTP 401.
- 65,535-byte body: HTTP 200.
- 65,536-byte body: HTTP 200.
- 65,537-byte body: HTTP 413 with requestId and timestamp.
- HSTS present on 200 and 413.
- Unsupported media type: HTTP 415.
- Invalid JSON: HTTP 400.
- Duplicate JSON keys: HTTP 400.
- Database unavailable: HTTP 503.
- Trusted proxy: client-supplied X-Forwarded-For ignored.
- No synthetic secret value found in API logs.

## Test totals

- API unit: 1263 tests, 79 files, all passed.
- PostgreSQL integration: 198 tests, 15 files, all passed.
- Nginx configuration: nginx -t passed.

## Schema and migration preservation

schema.prisma and all five migration files unchanged. Migration checksums unchanged.

## Cleanup

Disposable PostgreSQL container, Nginx container, temporary TLS material and temporary logs were removed.

## Remaining blockers

- No live Telegram connectivity was performed.
- No production deployment was performed.
- Phase 1B.4 remains unauthorized.