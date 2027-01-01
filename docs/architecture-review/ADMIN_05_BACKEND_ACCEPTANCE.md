# XDealer — ADMIN-05 Backend Acceptance Report

- **Purpose:** record the authorized ADMIN-05 backend acceptance, logo URL policy implementation and integrated authorization verification.
- **Status:** implementation branch for Draft PR review only. No merge, provisioning, schema change, production activation or ADMIN-06 frontend work is authorized or performed.
- **Readiness:** Database Freeze stays **NO-GO**. Production readiness verdicts do not change.

## 1. Verified implementation baseline

- ADMIN-04 implementation PR #13 `feat/admin-04-read-api-auth-me` at
  `4ea86b99e03c60637ae88bc6f0d00092bec07b10` (correction commit after ADMIN-04A).
- ADMIN-04A validation PR #14 `validation/admin-04a-hosted-ci` at the same SHA; hosted CI run `53146714767` succeeded.
- `origin/main` remained `bf443c7cbb3c356ab550da6819c530e53d8743ff`; PRs #6–#14 were not modified, merged or closed.
- ADMIN-05 branch: `feat/admin-05-backend-acceptance`, created from the verified ADMIN-04 HEAD.
- Previous baseline totals: API 1567, shared 10, web 138, PostgreSQL 223, mocked E2E 13 (1951 total).

## 2. Approved ODR-ADMIN-13

`ODR-ADMIN-13` — Company Logo URL Security and Media Allowlist Policy — is recorded in the canonical
[`OWNER_DECISION_REGISTER.md`](OWNER_DECISION_REGISTER.md) with status **Approved**, approval date 2027-01-01,
decision authority Project Owner. It approves the storage/CDN host allowlist policy, production HTTPS requirement,
prohibited schemes (`javascript:`, `data:`, `file:`, `blob:`), null projection of unsafe stored values and consistent
application across company, admin and Store Search paths. It selects no storage provider and implicitly approves no
production domain. Implementation reference: [`COMPANY_LOGO_URL_POLICY.md`](../architecture/COMPANY_LOGO_URL_POLICY.md).

## 3. Eight-endpoint inventory

| Endpoint | Auth / permission | Validation and scope | Response / status | Cache | Audit / transaction | Coverage |
|---|---|---|---|---|---|---|
| `GET /api/v1/admin/companies` | authenticated + platform `dealer:read` | allowlisted query; dealer only; non-deleted; `page * limit <= 10,000`; stable `id` tie-break | 200 allowlisted list DTO `{data, meta}`; 400 `VALIDATION_FAILED` / `PAGINATION_TOO_DEEP`; 401/403 | `no-store`, `Pragma: no-cache` | read-only, no DB audit row | service, repository, HTTP, PG, acceptance matrix |
| `GET /api/v1/admin/companies/:companyId` | authenticated + platform `dealer:read` | UUID path; dealer only; non-deleted; generic 404 for non-dealer/deleted/missing | 200 allowlisted detail DTO with masked phone/STIR; safe `logoUrl`; 400/401/403/404 | `no-store`, `Pragma: no-cache` | read-only, one query, no N+1 | service, repository, HTTP, PG, acceptance matrix |
| `GET /api/v1/auth/me` | authenticated self; no admin permission | current principal only; no client-supplied id | 200 `{data:{id,permissions}}` with deterministic allowlist `dealer:read`, `dealer:moderate`; 401/403 fail closed | `no-store`, `Pragma: no-cache` | reads persisted resolution; no JWT claims | HTTP contract tests |
| `POST /api/v1/admin/companies/:companyId/approve` | authenticated + platform `dealer:moderate` | UUID; optional reason; dealer only; `pending → verified` | 201 `{data:{id,status}}`; 400/401/403/404/409 | private mutation | transaction + row lock + audit in same tx | controller, HTTP, integration, PG |
| `POST /api/v1/admin/companies/:companyId/reject` | platform `dealer:moderate` | reason required (1..255); `pending → rejected` | 201 minimal DTO; 400/401/403/404/409 | private mutation | transaction + audit | controller, HTTP, integration, PG |
| `POST /api/v1/admin/companies/:companyId/suspend` | platform `dealer:moderate` | reason required; `verified → suspended` | 201 minimal DTO; 400/401/403/404/409 | private mutation | transaction + audit | controller, HTTP, integration, PG |
| `POST /api/v1/admin/companies/:companyId/restore` | platform `dealer:moderate` | UUID; `suspended → verified` | 201 minimal DTO; 400/401/403/404/409 | private mutation | transaction + audit | controller, HTTP, integration, PG |
| `POST /api/v1/admin/companies/:companyId/reconsider` | platform `dealer:moderate` | UUID; `rejected → pending` | 201 minimal DTO; 400/401/403/404/409 | private mutation | transaction + audit | controller, HTTP, integration, PG |

`AdminCompaniesReadController` is separate from `AdminController`; read routes never inherit class-level
`dealer:moderate`. Failures use the global error envelope; raw Prisma entities and exception text are not returned.

## 4. Authorization acceptance matrix

Integrated HTTP tests in `apps/api/src/admin/admin-authorization.integration.test.ts` use the real
`PersistedAuthorizationProvider` and `AuthorizationResolutionService` with read and mutation routes in one application.
`apps/api/src/auth/auth-me.http.test.ts` verifies `/auth/me` with the same real resolver.

| Case | Result | Evidence |
|---|---|---|
| A. Unauthenticated caller | protected endpoints return 401 | acceptance matrix J; auth-me HTTP; security integration |
| B. Authenticated ordinary user | no admin reads/moderation; minimal self-profile only | acceptance matrix J; auth-me HTTP |
| C. Store member | membership grants no platform admin access | acceptance matrix J; existing moderation integration D/E |
| D. Dealer owner | ownership grants no platform admin access; self-moderation blocked | acceptance matrix J; moderation integration E; PG acceptance |
| E. Company-scoped permission holder | no platform dealer admin access; platform-only codes filtered from company scope | acceptance matrix J; moderation integration D; PG authorization tests |
| F. Platform `dealer:read` only | list/detail allowed; all five mutations denied | acceptance matrix J; moderation integration A; PG read tests |
| G. Platform `dealer:moderate` only | list/detail denied; moderation follows business rules; minimal DTO | acceptance matrix J; moderation integration B |
| H. Both dealer permissions | reads and moderation allowed subject to restrictions | acceptance matrix J; moderation integration C; `dealer_moderator` role mapping |
| I. Dealer moderator role | shared mapping gives `dealer:read` + `dealer:moderate` | acceptance matrix J; PG acceptance |
| J. Super Admin role | explicit mapped permissions only; no wildcard bypass | acceptance matrix J; moderation integration G |
| K. Expired individual grant | contributes no access | acceptance matrix J; moderation integration F; PG acceptance |
| L. Revoked individual grant | contributes no access | acceptance matrix J; moderation integration F; PG acceptance |
| M. Overlapping sources | active independent source remains valid; duplicate permissions collapsed | acceptance matrix J; auth-me HTTP; moderation integration F |
| N. Suspended/deleted/restricted account | authentication rejects with 401; no operation executes | acceptance matrix J; auth-me HTTP; security integration |
| O. Revoked/expired session | authentication rejects with 401 before authorization | acceptance matrix J; security integration |

Platform resolution uses active platform role assignments plus active, unexpired global individual grants. Company
memberships, company roles and company-scoped grants never contribute to platform admin permissions. `/auth/me`
returns only the fixed allowlist in fixed order without duplicates and never adds permission claims to JWTs.

## 5. Logo URL validation policy

Implemented in `apps/api/src/common/company-logo-url.ts` (pure, no network/DNS/file access, no new dependency).
Configuration `COMPANY_LOGO_ALLOWED_HOSTS` is parsed in `apps/api/src/config/env.ts` and exposed as
`COMPANY_LOGO_POLICY` by `AppConfigModule`.

- Absolute URL only; `https` required in production; `http` allowed only outside production.
- Exact allowlisted hostname match, case-normalized; no subdomain, suffix or substring matching.
- Reject credentials, protocol-relative input, non-default ports, backslashes, whitespace/control characters,
  malformed input and prohibited schemes (`javascript:`, `data:`, `file:`, `blob:`, all other non-http(s)).
- Missing/empty allowlist is valid at startup and permits no logo URL (fail closed).
- Invalid allowlist entries (wildcard, scheme, port, path, credentials, empty entry, invalid hostname) stop startup.
- `null`/missing logo remains valid. Existing stored values are never rewritten.

## 6. Input and output behavior

- **Company create:** missing/`null` stores `null`; approved URL stores normalized value; unsafe or unapproved value
  returns `400 VALIDATION_FAILED` before any write.
- **Company update:** omitted `logoUrl` preserves semantics; explicit `null` clears; invalid new value returns
  `400 VALIDATION_FAILED` before any write. An unrelated valid update beside an existing invalid stored logo succeeds.
- **Company read (`GET /companies`, `GET /companies/:id`, create/update response):** valid approved value normalized;
  missing/invalid/unapproved stored value becomes `null`.
- **Admin list/detail:** `logoUrl` sanitized the same way through the existing allowlisted DTOs.
- **Store Search offers:** `dealer.logoUrl` sanitized the same way.
- Rejected raw URL input is not logged or echoed. Stored database values and schema are unchanged.

## 7. Moderation lifecycle verification

Existing implementation remains unchanged and is covered by controller, HTTP, integration and disposable PostgreSQL
tests:

- `pending → verified` (approve), `pending → rejected` (reject, reason required), `verified → suspended` (suspend,
  reason required), `suspended → verified` (restore), `rejected → pending` (reconsider).
- Invalid source status returns 409 `CONFLICT`; missing/non-dealer/soft-deleted company returns generic 404;
  self-moderation (primary owner or active member) returns 403; both transitions use a row lock and audit in the same
  transaction; audit failure rolls back the status update.
- Responses are only `{ data: { id, status } }`; raw Prisma entities are never exposed.

## 8. Read API acceptance

- List: dealer-only, non-deleted, shared `where` for list and count, name search normalization, status and region
  filters, defaults `page=1`, `limit=20`, max limit 100, depth `page * limit <= 10,000`, `id ASC` tie-break, empty
  result `200` with `data: []`, `totalPages: 0`, unknown/invalid parameters rejected.
- Detail: allowlisted fields plus masked phone/STIR, safe logo, generic 404, no sensitive/internal metadata.
- Privacy: `Cache-Control: no-store` and `Pragma: no-cache` on protected reads; request logging excludes query values
  and rejected logo input; ordinary reads write no DB audit row.

## 9. Auth/me acceptance

- Identity comes only from the trusted authenticated principal.
- Effective platform permissions are resolved fresh from persisted state with `AuthorizationResolutionService`;
  revoked/expired grants and inactive users contribute nothing; deterministic allowlist order; no duplicates.
- No roles, memberships, tokens, session secrets or JWT permission claims are exposed. Response headers are
  `no-store` / `no-cache`. Resolution failure fails closed with 403.

## 10. Test coverage and actual local evidence

- New logo policy unit tests: `apps/api/src/common/company-logo-url.test.ts` — 26 tests covering approved HTTPS,
  unknown/subdomain hosts, prohibited schemes, protocol-relative, credentials, malformed, missing/null, empty config,
  invalid allowlist, host case, exact matching, unexpected port, stored invalid projection.
- Configuration tests: `apps/api/src/config/env.test.ts` — allowlist parsing, empty allowlist and invalid values.
- Company/service/HTTP tests: `apps/api/src/companies/companies.service.test.ts` and
  `apps/api/src/auth/security.integration.test.ts` cover create/update/read, no partial update, unrelated update next
  to an invalid stored logo, clearing with `null`, sanitized reads and HTTP `400 VALIDATION_FAILED` without raw value.
- Admin/Store Search tests: updated service/HTTP tests cover valid/invalid/unapproved logo serialization; Store Search
  service test covers approved and unsafe dealer logos.
- Integrated acceptance tests: `apps/api/src/admin/admin-authorization.integration.test.ts` expanded with matrix J
  across read and mutation endpoints using the real authorization provider.
- PostgreSQL acceptance source: `apps/api/src/admin/admin-backend-acceptance.pg.test.ts` (6 tests, registered in
  `apps/api/vitest.integration.config.ts`) covers stored invalid logo projection without rewrite, unrelated update,
  approved logo update, real authorization separation, expired/revoked grants and Store Search logo safety. Existing
  moderation/read/provisioning PostgreSQL coverage is preserved. Local PostgreSQL tests were not executed.
- Actual local results on the implementation tree:
  - API unit/HTTP: **89 files, 1632 tests passed** (baseline 88/1567; +65 tests).
  - Shared: **2 files, 10 tests passed**.
  - Web unit: **14 files, 138 tests passed**.
  - Mocked Playwright E2E: **13 tests passed**.
  - Shared/API/Web typecheck and build: passed. API `tsc -p tsconfig.json --noEmit` and
    `tsc -p tsconfig.build.json`: passed.
  - `pnpm lint`: passed. Boundary check: 0 violations. Boundary regression tests: passed. Manifest check: passed.
  - `git diff --check`: clean.
- Hosted CI results (Verify, API PostgreSQL integration, Web E2E mocked) are recorded in the ADMIN-05 Draft PR
  and the task final report after the hosted run completes. No hosted result is claimed before execution.

## 11. Known limitations

- Logo policy validates references only; it does not fetch, download, resize, scan or upload media. No storage
  provider exists.
- No database write cleanup or migration of historical invalid logo values; they are projected as `null` on read.
- Admin list index optimization remains a future recommendation because Database Freeze is NO-GO.
- Admin audit event names/payloads remain provisional from earlier milestones.
- `Audit history`, user management and other deferred admin modules stay planned only.

## 12. Outstanding security prerequisites

Not completed by ADMIN-05 and not marked complete:

- `Q-Identity-07` individual grant enforcement rule.
- `Q-Identity-08` conflict-of-interest enforcement.
- `Q-Identity-09` production Super Admin 2FA.
- `ODR-ADMIN-08` shared production admin rate limiting (300/min).
- Controlled permission provisioning in existing/deployment databases (catalog code only; no grants applied).
- Production storage/CDN host configuration and provider selection (`ODR-ADMIN-13` selects neither).
- Database Freeze **NO-GO**.

## 13. ADMIN-06 readiness

Backend functional acceptance for the eight ADMIN endpoints and the logo URL policy is ready for frontend
consumption. ADMIN-06 may build the permission-aware admin foundation against the merged baseline once PRs #12/#13/#14
integration decisions are made by the owner. Recommended ADMIN-06 starting branch/commit is the verified ADMIN-05 HEAD
recorded in the final task report (stacked on PR #13). Frontend must render a placeholder for `logoUrl: null` and must
use only the allowlisted DTOs (`{id, status}` for moderation).

## 14. Explicit production restrictions

A successful backend acceptance does not authorize production activation. No merge into `main`, no deployment, no
database provisioning or migration, no production data access, no real production hostname, no secrets, no new
dependency, no storage provider, no rate limiter/2FA implementation and no ADMIN-06 frontend implementation were
performed or authorized by this milestone.
