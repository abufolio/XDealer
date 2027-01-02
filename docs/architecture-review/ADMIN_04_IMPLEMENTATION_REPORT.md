# XDealer — ADMIN-04 Implementation Report

- **Purpose:** record the authorized ADMIN-04 implementation of the dealer admin read API and authenticated profile endpoint.
- **Baseline:** PR #12 integration branch `integration/admin-03a-verified-baseline` at `0fdaec32670b7edaa4a4e53afeadea18bd5c94ee` (hosted CI 52956418459 success).
- **Feature branch:** `feat/admin-04-read-api-auth-me`.
- **Status:** implementation branch for Draft PR review only. No merge, provisioning, schema change or production activation is authorized or performed.
- **Readiness:** Database Freeze stays **NO-GO**. Production readiness verdicts do not change.

## 1. Implemented endpoints

| Endpoint | Authorization | Status |
|---|---|---|
| `GET /api/v1/admin/companies` | authenticated + platform `dealer:read` | Implemented |
| `GET /api/v1/admin/companies/:companyId` | authenticated + platform `dealer:read` | Implemented |
| `GET /api/v1/auth/me` | authenticated self; no admin permission | Implemented |

`AdminCompaniesReadController` is separate from `AdminController`, so read routes do not inherit class-level
`dealer:moderate`. `AdminController` moderation behavior is unchanged.

## 2. List and detail contracts

- Query: `page` (integer min 1, default 1), `limit` (1..100, default 20), `q` (optional, trimmed and whitespace
  normalized, 1..100 chars, company name contains case-insensitive), `status` (canonical `CompanyStatus`),
  `regionId` (optional UUID), `sortBy` (`createdAt|updatedAt|name`, default `createdAt`), `sortOrder` (`asc|desc`,
  default `desc`). Unknown parameters are rejected with 400 `VALIDATION_FAILED`. Pagination depth follows the existing
  project convention `page * limit <= 10,000`; deeper pages return 400 `PAGINATION_TOO_DEEP` (maximum offset 9,900
  with limit 100). This was corrected in ADMIN-04A after independent review.
- Ordering always appends `id ASC` as a unique tie-breaker.
- List DTO allowlist: `id`, `name`, `type` (`dealer`), `status`, `regionId`, `logoUrl`, `createdAt`, `updatedAt`.
- Detail adds `maskedPhone` and `maskedStir`. Responsible person, legal address and description remain excluded.
- Missing, soft-deleted and non-dealer detail targets return generic 404 `RESOURCE_NOT_FOUND`.
- Responses send `Cache-Control: no-store` and `Pragma: no-cache`.

## 3. Data masking (technical implementation detail)

`apps/api/src/common/data-masking.ts`:

- Phone: trim, remove common separators (`space - . ( ) [ ] /`); accept 8..15 digits, and a leading `+` only when the
  first digit is 1..9. Keep the leading `+` and only the last two digits; mask every other digit with `*`.
  Example: `+998901112233` → `+**********33`.
- STIR: trim; accept exactly 9 digits; keep only the last two digits. Example: `901000001` → `*******01`.
- Null, empty, short or malformed values return `null`. Original values are never echoed; stored data is not changed.

## 4. Database query design and performance

- `AdminRepository.findDealerCompanies` builds one `where` (`type = dealer`, `deletedAt = null`, optional status,
  regionId, name contains) and uses it for both `findMany` and `count` in parallel.
- The list `select` excludes phone, STIR, moderation and internal columns. The detail query selects only approved
  fields plus `stir` and the 1:1 `dealer.phone` relation in one query, so no N+1 lookup exists.
- Sorting is allowlisted in code; pagination arithmetic is bounded and checked as safe integers.
- No schema, migration or index change. Future optimization recommendation: an index supporting common admin list
  filters/sort (for example `type, deleted_at, status, created_at`) and optional name search support require separate
  authorization because Database Freeze is NO-GO. Current `@@index([status, type])` supports parts of status/type
  filtering only.
- `logoUrl` was returned as the stored string or null with no HTML generation in ADMIN-04. The former open
  cross-module decision is recorded as `ODR-ADMIN-13` (approved 2027-01-01) and implemented in ADMIN-05:
  invalid or unapproved stored values are projected as `null` in company, admin and Store Search responses. See
  [`COMPANY_LOGO_URL_POLICY.md`](../architecture/COMPANY_LOGO_URL_POLICY.md) and
  [`ADMIN_05_BACKEND_ACCEPTANCE.md`](ADMIN_05_BACKEND_ACCEPTANCE.md).

## 5. Privacy and logging review

- Existing request logging and error filter log the path without the query string, request id, method, status, code and
  latency; search values and sensitive payloads are not logged. No new logging was added.
- Ordinary reads write no database audit row (`ODR-ADMIN-07`). Sensitive-data disclosure is not implemented.
- Admin rate limiting (`ODR-ADMIN-08`, 300/min per authenticated admin user with shared production enforcement) remains
  an open production prerequisite; no limiter was added in ADMIN-04.

## 6. Tests added

- `apps/api/src/common/data-masking.test.ts` — masking edge cases and non-mutation.
- `apps/api/src/admin/admin-companies-read.service.test.ts` — service authorization, query validation, defaults,
  filters, pagination metadata, allowlisted mapping and sensitive-field exclusion.
- `apps/api/src/admin/admin-companies-read.repository.test.ts` — shared list/count `where`, projected selects, ordering,
  tie-breaker, dealer/non-deleted detail predicate and no N+1.
- `apps/api/src/admin/admin-companies-read.http.test.ts` — HTTP authorization matrix, valid/invalid queries, exact DTO
  allowlists, generic 404, cache headers and search privacy in logs.
- `apps/api/src/auth/auth-me.http.test.ts` — authentication failures, minimal self-profile, permission allowlist,
  super_admin mapping, company-scope isolation, expired/revoked/overlapping grants, client-id spoofing, no JWT claims
  and fail-closed resolution.
- `apps/api/src/admin/admin-companies-read.pg.test.ts` — registered in `vitest.integration.config.ts`; real dealer
  filtering, list/count consistency, pagination/sorting, masking, generic 404, platform permission separation,
  company-scope isolation and grant expiry/revocation. PostgreSQL tests run only in the hosted disposable CI workflow.

## 7. Validation and remaining gates

Local validation results and hosted CI evidence are recorded in the Draft PR and final task report. Remaining gates:
hosted PostgreSQL execution evidence, admin rate limiter, admin frontend, controlled catalog provisioning and production
activation, and Q-Identity-07/08/09 open implementation gaps.
