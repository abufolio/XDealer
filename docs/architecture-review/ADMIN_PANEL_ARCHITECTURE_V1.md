# XDealer — Admin Panel Architecture V1

- **Status:** Approved design baseline for the Admin Panel MVP. Implementation is not authorized by this document.
- **Approval source:** Project Owner decisions `ODR-ADMIN-01`…`ODR-ADMIN-12` (approved 2026-12-31) and `ODR-ADMIN-13`
  (approved 2027-01-01). The canonical approval record is
  [`OWNER_DECISION_REGISTER.md`](OWNER_DECISION_REGISTER.md).
- **Inputs:** Phase ADMIN-01 read-only architecture and authorization audit (2026-12-31); repository evidence on `main`; existing
  authorization, API, database and frontend documentation.
- **Implementation status note (ADMIN-03A integration baseline, 2026-12-31; ADMIN-04, ADMIN-05 and ADMIN-06 implementation added):** this revision
  reconciles the implementation inventory with Draft PRs #9, #10 and #11 integrated on one verification branch, plus the
  ADMIN-04 dealer read API and `/auth/me` implementation on its stacked feature branch. Approved decisions are unchanged.
  Code implementation is not database provisioning or production activation.
- **Labels used in this document:** **Implemented in code** = present in the ADMIN-03A baseline or ADMIN-04 branch and
  covered by repository tests. **Tested locally** = offline unit/typecheck/build checks without a database. **Tested in disposable hosted
  CI** = unit/HTTP/PostgreSQL checks run only in the hosted GitHub Actions workflow. **Not yet provisioned / not activated in
  production** = runtime catalog code exists but no database role/grant was changed and production activation is not authorized.
  **Approved target** = fixed by an `ODR-ADMIN-*` or existing owner decision. **Technical recommendation** = design choice that
  is not owner-approved policy. **Open prerequisite** = not yet decided or not implemented.
- **Readiness:** Database Freeze stays **NO-GO**. Production readiness verdicts do not change because of this document.

## 1. Approved decisions and references

| Decision | Decision ID | Summary |
|---|---|---|
| D1 | `ODR-ADMIN-01` | `dealer:read` and `dealer:moderate` are independent platform-scoped permissions. Neither implies the other. Neither may be granted through company-scoped grants. Approved mapping: `dealer_moderator` gets both; `catalog_moderator`, `dealer_owner` and `store` get no dealer administration permissions; ordinary users get none. Existing access changes go through controlled, audited provisioning. |
| D2 | `ODR-ADMIN-02` | `super_admin` explicitly receives `dealer:read` and `dealer:moderate` in addition to `role:manage` and `settings:manage`. Super Admin has no wildcard bypass and remains subject to permission enforcement, self-moderation and conflict rules, audit, production 2FA, account and session validity. |
| D3 | `ODR-ADMIN-03` | Dealer reads use `GET /api/v1/admin/companies` and `GET /api/v1/admin/companies/:companyId` with platform `dealer:read`, dealer type only. Existing five POST moderation actions remain under platform `dealer:moderate`. A separate `AdminCompaniesReadController` is required. Outdated `/admin/dealers` and `PATCH status` docs are reconciled. |
| D4 | `ODR-ADMIN-04` | Explicit allowlisted response DTOs. List and detail fields are restricted; raw `Company` entities, raw phone, full STIR, Telegram identifiers, moderation notes, sensitive rejection/suspension details, `primaryUserId`, `verifiedBy`, auth/session data and audit metadata are excluded by default. Applies to read and mutation responses. |
| D5 | `ODR-ADMIN-05` | `dealer:read` and `dealer:moderate` do not grant audit history. `audit:read` is a separate future catalog and implementation milestone. Audit history UI is outside the current MVP. |
| D6 | `ODR-ADMIN-06` | All dealer administration endpoints operate only on `type = dealer`. Authorized requests for non-dealer, missing or soft-deleted companies return generic 404 `RESOURCE_NOT_FOUND`. Applies to list, detail and all five moderation actions. |
| D7 | `ODR-ADMIN-07` | Ordinary reads use sanitized operational logging and do not create a database audit row. Sensitive-data disclosure, moderation mutations, and grant/revoke operations require audit events. Existing redaction and retention policies remain. |
| D8 | `ODR-ADMIN-08` | Admin limit stays `ODR-R04`: 300 requests per minute per authenticated admin user. In-memory limiter is permitted for development and deterministic unit tests. Production requires shared multi-instance enforcement. No Redis or new storage table is approved. |
| D9 | `ODR-ADMIN-09` | Preserves `Q-Identity-07`, `Q-Identity-08` and `Q-Identity-09` without reopening or duplicating them. Policy is approved; implementation gaps stay open. |
| D10 | `ODR-ADMIN-10` | Future authenticated `GET /api/v1/auth/me` returns necessary identity and effective platform permissions only. No roles or permissions are embedded in JWTs. Frontend checks are UX only; backend stays authoritative. |
| D11 | `ODR-ADMIN-11` | All five moderation mutations return explicit minimal allowlisted DTOs. A caller with `dealer:moderate` but no `dealer:read` must not obtain unrelated company details from a mutation response. |
| D12 | `ODR-ADMIN-12` | Admin Panel MVP scope is fixed; all other admin modules are deferred. |
| D13 | `ODR-ADMIN-13` | Company logo URLs require an exact configured storage/CDN host allowlist; HTTPS is required in production; unsafe schemes and unapproved hosts are rejected on input and projected as `null` on company, admin and Store Search reads. See [`COMPANY_LOGO_URL_POLICY.md`](../architecture/COMPANY_LOGO_URL_POLICY.md). |

Preserved approvals: `Q-Identity-06` (module ownership), `Q-Identity-07` (individual grants), `Q-Identity-08` (moderator/dealer
conflict policy), `Q-Identity-09` (production Super Admin 2FA), `ODR-E01`…`ODR-E08` (error contract), `ODR-R01`…`ODR-R07`
(rate limits), and the Database Freeze **NO-GO** status.

## 2. Current implementation inventory

**Current implementation inventory (integrated ADMIN-03A baseline: PR #9 + PR #10 + PR #11, 2026-12-31; ADMIN-04/05/06 additions noted):**

| Area | Evidence | Current behavior |
|---|---|---|
| Admin controller | `apps/api/src/admin/admin.controller.ts` | `@Controller('admin/companies')` with class-level `@RequirePermission('dealer:moderate', { scope: 'platform' })`. Only five `POST :companyId/{approve,reject,suspend,restore,reconsider}` actions. Responses return the minimal allowlisted `CompanyModerationResponseDto` `{ data: { id, status } }`. |
| Admin read controller (ADMIN-04) | `apps/api/src/admin/admin-companies-read.controller.ts`, `admin-companies-read.service.ts` | Separate `AdminCompaniesReadController` with class-level platform `dealer:read`. `GET /admin/companies` and `GET /admin/companies/:companyId` use allowlisted DTOs, `Cache-Control: no-store`, dealer-only non-deleted queries, deterministic pagination/sorting and masked phone/STIR. |
| Admin service | `apps/api/src/admin/admin.service.ts` | `transitionCompany` re-checks platform `dealer:moderate`, locks the company with `type`, rejects non-dealer, missing and soft-deleted companies with generic 404 before ownership/membership/status checks, rejects self-moderation by primary user or active member, checks allowed source status, updates the company, and writes an audit row in the same transaction. |
| Admin repository | `apps/api/src/admin/admin.repository.ts` | `lockCompanyById` uses `FOR UPDATE` and selects `company.type`. ADMIN-04 adds `findDealerCompanies` (shared eligibility/filter `where` for list + count, narrow select, allowlisted sort with `id ASC` tie-break, bounded skip/take) and `findDealerCompanyById` (dealer + non-deleted in query, single query with optional dealer phone). |
| Authorization catalog | `packages/shared/src/contracts/authorization-catalog.ts` | `dealer:read` and `dealer:moderate` exist exactly once and are independent platform-only permissions. `dealer_moderator` has `dealer:read` + `dealer:moderate`; `super_admin` has `role:manage`, `settings:manage`, `dealer:read`, `dealer:moderate`; other roles have no dealer administration permissions. `PLATFORM_ONLY_PERMISSION_CODES` is exported from the shared catalog. Existing database roles are not yet provisioned. |
| Guards and provider | `apps/api/src/auth/auth.module.ts`, `auth.guard.ts`, `permissions.guard.ts`, `apps/api/src/common/authorization.ts`, `apps/api/src/companies/authorization-resolution.service.ts` | Global `AuthGuard` then `PermissionsGuard`; fail-closed permission checks; platform scope uses active platform roles and global grants; revoked/expired grants and invalid sessions deny; company-scope resolution filters platform-only codes while preserving legitimate company permissions such as `dealer:staff_manage`. |
| Provisioning | `apps/api/src/admin/authorization-catalog.provisioning.ts` | Idempotent catalog provisioning from the shared catalog; reconciles missing approved mappings on existing `super_admin` and `dealer_moderator` roles; rejects unexpected extra permissions on an existing managed role; requires `role:manage`; writes audit rows. Provisioning has not been run against any real database. |
| Companies API | `apps/api/src/companies/companies.controller.ts` | `@AuthenticatedOnly()` owner/member-scoped company API; this is not an admin read API and has no admin scope. |
| Audit | `apps/api/src/audit/audit.service.ts` | Write-only audit with payload redaction. No read/list endpoint. |
| Auth API | `apps/api/src/auth/auth.controller.ts`, `auth-profile.service.ts` | Auth, logout, session revocation, and implemented `GET /api/v1/auth/me` (ADMIN-04): authenticated self-profile with current user id and allowlisted effective platform dealer capabilities resolved from persisted state; `no-store`; no JWT permission claims. |
| Frontend | `apps/web/app/admin`, `apps/web/src/features/admin`, `apps/web/src/components/ui/SafeCompanyLogo.tsx` | ADMIN-06 implements the permission-aware `/admin` shell/landing, sidebar/header/mobile drawer, loading/denied/error states and Uzbek/Russian admin copy. `GET /auth/me` is consumed through the existing client; session remains memory-only and backend authorization stays authoritative. Dealer list/detail pages and moderation workflows remain ADMIN-07/08 scope. See [`ADMIN_06_FRONTEND_FOUNDATION.md`](ADMIN_06_FRONTEND_FOUNDATION.md). |
| Rate limiting | `apps/api/src/auth/otp-rate-limiter.ts` | OTP limiter exists. No `/admin/*` limiter exists. |
| Schema | `apps/api/prisma/schema.prisma` | `Company`, `Dealer`, `Role`, `Permission`, `UserRole`, `RolePermission`, `UserPermission`, `AuditLog` exist. `Company` has `@@index([status, type])`. `Dealer` is 1:1 with `Company` via unique `companyId`. No schema or migration change was made by ADMIN-02A/ADMIN-03. |

**Implemented in code (ADMIN-02A/ADMIN-03/ADMIN-03A):** `dealer:read` catalog item, approved role mappings, platform-only
enforcement for both dealer permissions, dealer-only type enforcement for all five moderation actions, and minimal mutation
response DTOs. These are covered by source-PR CI and the combined ADMIN-03A unit/HTTP suite; combined PostgreSQL checks run
only in the disposable hosted CI workflow.

**Implemented in code (ADMIN-04):** `AdminCompaniesReadController`, `AdminCompaniesReadService`, dealer list/detail
repository queries and read DTOs, conservative phone/STIR masking, and authenticated `GET /auth/me` with allowlisted
effective platform capabilities. Unit/HTTP tests cover the authorization matrix, dealer-only filtering, pagination, masking,
sensitive-field exclusion, cache headers and privacy; the new PostgreSQL suite runs only in the disposable hosted CI workflow.

**Remaining implementation gaps:** admin rate limiter, admin frontend, controlled catalog provisioning and production
activation, and the Q-Identity-07/08/09 enforcement gaps already recorded in
[`AUTHORIZATION.md`](../backend/AUTHORIZATION.md) §4.1.

## 3. Target architecture

- **Module ownership stays unchanged.** `AdminModule` owns platform grants and admin controllers/services; `CompaniesModule`
  remains read-only for grant resolution; `CompanyMembersModule` owns company memberships; `AuditModule` owns audit writes.
- **Two controllers for one resource.** Keep `AdminController` for the five existing moderation mutations. Add a separate
  `AdminCompaniesReadController` under `AdminModule` for `GET /admin/companies` and `GET /admin/companies/:companyId`.
  This prevents the read routes from inheriting class-level `dealer:moderate`.
- **Shared service/repository stays in `AdminModule`.** Read queries belong in `AdminRepository`; DTO mapping and read
  authorization belong in a dedicated read service or narrow methods on `AdminService`. Do not export `AdminService` outside
  the module; the existing boundary test must stay green.
- **Platform-only authorization.** Read routes require platform `dealer:read`. Mutation routes require platform
  `dealer:moderate`. Mutation authorization never requires `dealer:read`. Both permissions are added to the platform-reserved
  set so company-scoped grants cannot carry them.
- **Type gate in one place.** Dealer-only filtering is part of every list query; detail and all five mutations resolve the
  company with `type = dealer` and `deletedAt IS NULL`, returning generic 404 otherwise. The projection used for row locking
  must include `type`.
- **No implicit wildcard.** `super_admin` receives the two dealer permissions explicitly in the catalog; it does not bypass
  route metadata, self-moderation checks or conflict checks.

## 4. Permission matrix

### 4.1 Current behavior (implemented code in the ADMIN-03A integration baseline)

| Actor | Admin area | Dealer list/detail | Moderation actions | Audit history | Sensitive data |
|---|---|---|---|---|---|
| Unauthenticated | 401 | 404 route absent | 401 | 404 | Not exposed |
| Ordinary authenticated user | No UI | Route absent | 403 | Route absent | Not exposed |
| `store` member | No UI | Route absent | 403 | Route absent | Not exposed |
| `dealer_owner` / dealer member | No UI | Route absent | 403 | Route absent | Not exposed |
| `catalog_moderator` | No UI | Route absent | 403 | Route absent | Not exposed |
| `dealer_moderator` | No UI | Route absent | 201 minimal `{data:{id,status}}` on allowed transition; 404 non-dealer/missing/deleted; 403 self-moderation/membership | Route absent | Only `id` and `status` |
| `super_admin` | No UI | Route absent | 201 with explicit `dealer:moderate` mapping; 403 when role lacks it; 404 non-dealer; no bypass | Route absent | Only `id` and `status` |
| Revoked/expired grant user | — | — | 403 | — | — |
| Suspended or deleted user | — | — | 401/403 | — | — |

The list/detail "route absent" cells mean the GET endpoint does not exist; they are not a security guarantee for a future
route. The catalog mappings are implemented in code only: an existing deployed database role is not provisioned until an
explicit audited provisioning step, so a live `super_admin` or `dealer_moderator` row may receive 403 until then.

### 4.2 Approved target behavior

| Actor | Admin area | List dealers | Dealer detail | Approve / Reject / Suspend / Restore / Reconsider | Audit history | Sensitive data disclosure |
|---|---|---|---|---|---|---|
| Unauthenticated | Redirect to login | 401 | 401 | 401 | 401 | None |
| Ordinary authenticated user | No admin navigation; 403 state | 403 | 403 | 403 | 403 | None |
| `store` member | No admin navigation; 403 state | 403 | 403 | 403 | 403 | None |
| Dealer member / `dealer_owner` | No admin navigation; 403 state | 403 | 403 | 403 | 403 | None |
| `catalog_moderator` | No admin navigation; 403 state | 403 | 403 | 403 | 403 | None |
| Platform `dealer:read` only (role or direct grant) | Admin shell and dealer list visible | 200 | 200 | 403 | 403 | Allowlisted fields + approved masked fields only |
| Platform `dealer:moderate` only | Admin shell may be shown, but read screens must not be offered as usable workflows | 403 | 403 | 200 | 403 | Minimal mutation DTO only; no unrelated details |
| Both permissions | Yes | 200 | 200 | 200 | 403 | Allowlisted fields as above |
| `dealer_moderator` (target role mapping) | Yes | 200 | 200 | 200 | 403 | Allowlisted fields as above |
| `super_admin` (target role mapping) | Yes | 200 | 200 | 200 | 403 | Same limits as other roles; no bypass |
| Revoked or expired permission | Permission checks fail | 403 | 403 | 403 | 403 | None |
| Suspended / inactive user | Session rejected | 401/403 | 401/403 | 401/403 | 401/403 | None |
| Deleted user | Session rejected | 401 | 401 | 401 | 401 | None |
| Company-scoped permission holder | No platform route access | 403 | 403 | 403 | 403 | None |

**Moderate-only case.** Backend mutation authorization checks only `dealer:moderate`. A moderate-only caller can perform
moderation actions and receives the minimal mutation confirmation DTO. The backend list/detail reads return 403 because
`dealer:read` is absent. Frontend UX must not send a moderate-only user into list/detail screens that require `dealer:read`;
the pattern is to rely on `GET /auth/me` platform permissions, show the admin shell with only available capabilities, and
handle any unexpected 403 with an access-denied state. Detailed product guidance for a moderate-only operator without read
access remains a frontend presentation decision; the backend contract above does not add `dealer:read` as an implicit
prerequisite for mutations.

**Audit history.** No actor has an implemented audit history endpoint. `dealer:read` and `dealer:moderate` do not grant it.
`audit:read` is not created by these decisions.

## 5. API and authorization contracts

All routes use base `/api/v1`, global error envelope, bearer authentication and `Cache-Control: no-store` for private admin
responses.

### 5.1 Dealer list — Implemented (ADMIN-04)

`GET /api/v1/admin/companies`

- Permission: `dealer:read`, scope `platform`.
- Controller: separate `AdminCompaniesReadController`.
- Company type: `dealer` only. Soft-deleted companies are excluded. Non-dealer rows never appear. Eligibility is part of
  the database query and the matching count query.
- Query DTO: `page` (integer, min 1, default 1), `limit` (integer, min 1, max 100, default 20), `status`
  (canonical `CompanyStatus`: `pending|verified|rejected|suspended|inactive`), `q` (trimmed whitespace-normalized company
  name search, 1..100 characters), `regionId` (UUID, optional), `sortBy` (`createdAt|updatedAt|name`, default `createdAt`),
  `sortOrder` (`asc|desc`, default `desc`). Unknown query parameters fail validation with 400 `VALIDATION_FAILED`.
  Pagination depth follows the existing project convention `page * limit <= 10,000`; deeper pages return 400
  `PAGINATION_TOO_DEEP` (maximum offset 9,900 with limit 100).
- Deterministic tie-break: `id ASC` after the chosen sort key.
- Response: `{ data: DealerSummaryDto[], meta: { page, limit, total, totalPages } }`. Empty result is 200 with `data: []`
  and `totalPages: 0`.
- Invalid UUID, enum, sort or pagination values return 400. Deleted/missing/non-dealer detail IDs return 404
  `RESOURCE_NOT_FOUND`.

### 5.2 Dealer detail — Implemented (ADMIN-04)

`GET /api/v1/admin/companies/:companyId`

- Permission: `dealer:read`, scope `platform`.
- Resolves an active, non-deleted company with `type = dealer`; otherwise generic 404.
- Returns `{ data: DealerDetailDto }` with the list allowlist plus `maskedPhone` and `maskedStir`. Conditional fields
  (responsible person, legal address, description) remain excluded until approved.
- Masking implementation detail: only the last two digits of a valid phone are revealed (leading `+` preserved, earlier
  digits replaced with `*`, 8..15 digits accepted); a valid 9-digit STIR reveals only its last two digits; null, empty,
  short or malformed values return `null`.

### 5.3 Existing moderation actions — implemented, contracts corrected by target

- `POST /api/v1/admin/companies/:companyId/approve`
- `POST /api/v1/admin/companies/:companyId/reject`
- `POST /api/v1/admin/companies/:companyId/suspend`
- `POST /api/v1/admin/companies/:companyId/restore`
- `POST /api/v1/admin/companies/:companyId/reconsider`

Permission: `dealer:moderate`, scope `platform`; `dealer:read` is not required. Existing lifecycle transitions and mandatory
reason rules remain: approve `pending → verified`; reject `pending → rejected` with reason; suspend `verified → suspended` with
reason; restore `suspended → verified`; reconsider `rejected → pending`; invalid source status returns 409. Self-moderation
returns 403. Non-dealer, missing or soft-deleted company returns generic 404 after authorization. Every successful mutation
writes an audit row in the same transaction with existing redaction.

**Approved minimal mutation response (technical shape to be finalized in ADMIN-02A after consumer review):**

```json
{
  "data": {
    "id": "11111111-1111-4111-8111-111111111111",
    "type": "dealer",
    "status": "verified",
    "updatedAt": "2026-12-31T10:00:00.000Z"
  }
}
```

This shape must not include phone, STIR, legal address, dealer profile fields, `primaryUserId`, `verifiedBy`, moderation
reason/notes, or audit metadata. Existing web/mobile consumers of these endpoints must be inspected before the response
shape changes; any consumer that reads removed fields must be updated in the same authorized implementation milestone.

### 5.4 Optional synthetic list response

```json
{
  "data": [
    {
      "id": "11111111-1111-4111-8111-111111111111",
      "name": "Synthetic Dealer LLC",
      "type": "dealer",
      "status": "pending",
      "regionId": "22222222-2222-4222-8222-222222222222",
      "logoUrl": null,
      "createdAt": "2026-12-30T10:00:00.000Z",
      "updatedAt": "2026-12-30T10:00:00.000Z"
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
}
```

### 5.5 Auth permission discovery — Implemented (ADMIN-04)

See §8. It is an authenticated contract for the current user only.

### 5.6 Error semantics

- 401 for missing/invalid credential, revoked/expired session, invalid account.
- 403 `AUTH_FORBIDDEN` for authenticated callers that lack the route permission, including permission revocation during an
  active session.
- 404 `RESOURCE_NOT_FOUND` for missing, soft-deleted or non-dealer company on dealer admin routes; do not disclose that a
  non-dealer company exists.
- 400 `VALIDATION_FAILED` for malformed query/path/body input; 400 `PAGINATION_TOO_DEEP` when `page * limit > 10,000`.
- 409 for invalid moderation state transition.
- 429 `RATE_LIMITED` with `Retry-After` when the admin limiter triggers.
- Error bodies use the existing global envelope from `ODR-E01`…`ODR-E08`; server exception text is never forwarded.

## 6. Data visibility and masking matrix

| Field | List | Detail | Mutation response | Rule |
|---|---|---|---|---|
| Company `id` | Yes | Yes | Yes | Allowlisted |
| Company `name` | Yes | Yes | No | Allowlisted; read only |
| Company `type` | Yes | Yes | Yes | Always `dealer` |
| Company `status` | Yes | Yes | Yes | Allowlisted |
| `regionId` / region information | Yes | Yes | No | Allowlisted; region label if available |
| `createdAt`, `updatedAt` | Yes | Yes | `updatedAt` only | Allowlisted |
| Approved logo information (`logoUrl`) | Yes | Yes | No | Allowlisted; valid approved URL or `null` (`ODR-ADMIN-13`); no arbitrary HTML |
| Phone | No | Masked | No | Masking only; raw phone excluded by default |
| STIR | No | Masked | No | Masking only; full STIR excluded by default |
| Responsible person | No | Conditional | No | Only when business necessity and disclosure rules are defined |
| Legal address | No | Conditional | No | Only when business necessity and disclosure rules are defined |
| `description` | No | Conditional, if separately approved | No | Keep excluded until approved |
| `suspendedReason` / rejection details / internal moderation notes | No | No | No | Sensitive moderation detail; excluded by default |
| `primaryUserId`, `verifiedBy`, `deletedAt` | No | No | No | Internal fields; excluded |
| Raw telephone/Telegram identifiers | No | No | No | Excluded by default |
| Auth/session data, access or refresh tokens | No | No | No | Never exposed |
| Audit metadata (`audit_logs` rows, actor ids, before/after) | No | No | No | Separate future capability only |

Any future full-sensitive-data access requires a separate authorization and audit decision. Prisma `Company` or `Dealer`
entities must never be returned directly from admin HTTP handlers.

## 7. Moderation lifecycle

```
pending --approve--> verified --suspend--> suspended --restore--> verified
pending --reject---> rejected --reconsider--> pending
verified --> inactive (company closed; outside admin action set)
```

- Verification status lives only on `companies.status`; `Dealer` has no status column.
- Deleted (`deletedAt IS NOT NULL`) companies are not addressable from dealer admin routes.
- Concurrent moderation is serialized with the existing row lock; a stale transition returns 409.
- Every successful transition stays atomic with its audit row.
- Dealer-only type enforcement is part of lookup/resolution for every transition, so a non-dealer target returns generic 404
  after permission checks.

## 8. Auth/me permission discovery

Implemented endpoint (ADMIN-04): `GET /api/v1/auth/me`.

- Authentication: valid bearer session via `AuthGuard` + `@AuthenticatedOnly()`; missing/invalid token, expired access
  token, revoked/expired session and suspended/deleted account return 401.
- Authorization state: resolved on every request from the persisted read-only resolver, including role changes,
  revocations and expired grants. It does not trust stale JWT claims.
- Response: `{ "data": { "id": "<current user uuid>", "permissions": ["dealer:read", "dealer:moderate"] } }`.
  Only the trusted principal id and the explicit current-MVP platform capability allowlist are returned. No role names,
  memberships, grant records/sources, password/OTP data, session internals, tokens, Telegram secrets or internal
  database metadata are exposed. Ordinary users receive `[]`.
- Permissions: effective **platform** permissions only, deduplicated in fixed allowlist order. Company memberships,
  company roles and company-scoped grants never contribute. Do not add roles or permissions to JWT access tokens
  (preserves Q-19 and M1 design). Resolution failure/malformed data fails closed with 403 `AUTH_FORBIDDEN`.
- Caching: `Cache-Control: no-store` and `Pragma: no-cache`; no shared cache; `Vary: Authorization` if a proxy cache is
  ever introduced.
- Frontend behavior: fetch after session establishment and on relevant navigation/focus; refresh after a 401/403 mutation
  or permission-related error; clear session and redirect to login on 401; on 403 show access-denied and refresh permissions.
  Permission changes take effect on the next API request because the backend is authoritative.
- `GET /users/me` remains a separate existing contract; do not overload it with platform permissions without a dedicated
  decision.

## 9. Security and conflict-of-interest rules

- **Fail closed:** every route carries an explicit permission or `@AuthenticatedOnly()` marker. Admin routes must carry
  `dealer:read` or `dealer:moderate`; missing/malformed metadata returns 403.
- **No wildcard and no JWT authorization:** permissions are resolved per request from persisted state. `super_admin` is
  subject to the same route checks and restrictions.
- **Moderator self-moderation:** an actor who is the company's primary user or an active member cannot moderate that
  company. Preserve this server-side denial and audit behavior.
- **Q-Identity-08 conflict policy:** a moderator cannot own or be a member of a dealer company; no exception. Enforcement
  must cover role assignment and dealer membership changes, not only the moderation action, and both transitions need
  concurrency-safe checks with audit. This policy is approved; full implementation remains an open gap.
- **Q-Identity-07 individual grants:** only Super Admin may grant individual permissions to moderators; reason and expiry
  are mandatory; expired grants do not authorize; grants and revocations are audited; self-grant is forbidden. Current code
  enforces the gate through `role:manage`, not a separate `super_admin` code check; closing that gap requires a separate
  decision/implementation.
- **Q-Identity-09 production 2FA:** mandatory for Super Admin in production and enforced server-side; the method,
  enrollment and recovery flow remain technical design. Not implemented.
- **Revocation freshness:** revoked permission, revoked membership, revoked session, expired grant and suspended/deleted
  user must deny on the next protected request. No request-scoped authorization cache is added.
- **Tenant isolation:** platform routes never resolve permissions from company memberships; company-scoped grants never
  satisfy platform permissions. Cross-company reads use admin scope only through explicit platform permission, not company
  membership.
- **Input safety:** global validation pipe rejects unknown fields and echoes only safe field/issue details. IDs are
  validated as UUIDs. Search input is parameterized by Prisma and must not be logged raw.
- **Cache and URL privacy:** admin responses are `no-store`; filters may use URL query params but must not contain PII such
  as phone numbers or STIR. Avoid placing sensitive values in browser history or page titles.
- **Browser storage:** preserve the existing memory-only access/refresh session model; no tokens in local storage or URLs.
- **No live security testing** is authorized by this document.

## 10. Rate-limit architecture

- Approved limit: `300 requests/minute per authenticated admin user` (`ODR-R04`), applying to `/admin/*`.
- Development and deterministic unit tests may use an in-memory fixed/rolling limiter in the existing style.
- Production must enforce one shared policy across all API replicas; multiple replicas must not multiply the effective limit.
  The storage choice (for example a shared coordination service) is an independent engineering prerequisite and is **not**
  selected by `ODR-ADMIN-08`; Redis is not adopted and no new database table or migration is approved.
- Preserve the hybrid edge/application architecture (`ODR-R05`) and the 429 contract with `Retry-After` (`ODR-R07`).
- Until a shared production mechanism is selected and verified, production multi-instance enforcement remains an open
  prerequisite; do not claim ODR-R04 is operational.

## 11. Audit policy

| Operation | Operational logging | Database audit row |
|---|---|---|
| Ordinary dealer list, filter, search, standard detail read | Sanitized request log (method, route without query, status, requestId, latency, actor id if available); never raw sensitive search values | Not required |
| Approved sensitive-data disclosure (future) | Sanitized security log | Mandatory audit event plus separate authorization decision |
| Approve, reject, suspend, restore, reconsider | Sanitized request log | Mandatory in the same transaction; existing redaction |
| Grant or revoke platform role or individual permission | Sanitized request log | Mandatory per existing audit behavior |
| Permission / authorization denial | Existing low-level logging; no PII | Not added |

Existing `audit_logs` retention policies stay unchanged. Avoid unnecessary PII in operational and audit logs. Audit history
read UI and `audit:read` are not part of this milestone.

## 12. Frontend route and feature structure

Approved target routes:

- `/admin` — admin shell/landing; no dashboard statistics in MVP (may redirect to `/admin/companies`).
- `/admin/companies` — dealer moderation queue/list, search, status filter, pagination.
- `/admin/companies/[companyId]` — dealer detail and moderation actions.

Recommended structure (technical recommendation, no implementation yet):

```
apps/web/app/(admin)/admin/
  layout.tsx
  page.tsx
  companies/page.tsx
  companies/[companyId]/page.tsx
apps/web/src/features/admin/
  api/companies.ts
  api/me.ts
  components/AdminShell.tsx
  components/AdminSidebar.tsx
  components/DealerModerationList.tsx
  components/DealerModerationFilters.tsx
  components/DealerCompanyDetail.tsx
  components/ModerationActionDialog.tsx
  components/RejectReasonForm.tsx
  components/StatusBadge.tsx
  hooks/useAdminCompanies.ts
  hooks/useAdminCompany.ts
  hooks/useAdminPermissions.ts
  types/contracts.ts
```

- Reuse existing `AppHeader`, locale switch and UI primitives (`Alert`, `Badge`, `Button`, `Dialog`, `EmptyState`, `ErrorState`,
  `Pagination`, `Select`, `Skeleton`, `LoadingIndicator`). Do not add a new framework, state library or UI dependency without
  justification.
- Preserve feature boundaries: admin feature consumes typed API contracts and shared exports only.
- Session: use existing memory-only session store. Missing session redirects to `/login?next=/admin...`; the backend remains
  authoritative.
- List: URL-driven filters and page; debounce search; cancel stale requests with an abort/generation guard; do not send raw
  sensitive values to logs.
- Detail: status badge, allowlisted fields, action buttons conditioned on `dealer:moderate`. Moderate-only callers must not
  be offered workflows that require `dealer:read` data they cannot read.
- Dialogs: confirmation for approve/restore/reconsider; reason form for reject/suspend (required, trimmed, max 255). Use
  accessible dialog primitives with focus trap, Escape close and labelled controls.
- Mutation safety: block duplicate submission while pending; cancel or ignore stale responses after unmount or navigation
  (follow the PR #8 generation-guard pattern); on timeout/network uncertainty show that the outcome is unknown and reload
  detail/list; on 401 clear session and redirect; on 403 show access denied and refresh permission discovery.
- States: loading, empty, error with retry, access denied, session expired.
- Responsive: desktop sidebar, mobile drawer/collapsible navigation, list becomes cards or horizontally safe table.
- Localization: all visible strings in `uz-Latn` and `ru`; map API error codes through the existing localized error catalog.
- Frontend checks are UX only. Never hide a backend authorization requirement or rely on UI hiding for security.

## 13. Accessible and localized UX requirements

- Keyboard access for navigation, filters, pagination, dialogs, reason form and action buttons.
- Visible focus, escape to close dialogs, focus restoration, semantic table/list labels, status text not conveyed by color
  alone, screen-reader labels for icon-only buttons.
- Sufficient contrast and touch targets in both Uzbek Latin and Russian layouts; text expansion must not clip controls.
- Every new string exists in both `uz-Latn` and `ru`; dates, numbers and status labels localized consistently.
- Error messages use the existing API error code mapping; server exception text is never rendered.
- Responsive verification at mobile and desktop widths with no horizontal overflow for normal content.
- Loading/empty/error states announce appropriately and do not rely on motion alone.

## 14. Database impact classification

| Class | Meaning | Admin Panel impact |
|---|---|---|
| A | No database change required | Existing `Company`, `Dealer`, `Role`, `Permission`, `RolePermission`, `UserRole`, `UserPermission`, `AuditLog` tables support read routes and existing moderation. `dealer:read` fits the existing permission table with no schema change (static inspection). |
| B | Shared TypeScript catalog modification | `packages/shared/src/contracts/authorization-catalog.ts` adds `dealer:read` and approved mappings (`ODR-ADMIN-01`, `ODR-ADMIN-02`). Catalog and provisioning tests must change. No runtime catalog code exists yet. |
| C | Runtime authorization implementation | Platform-only enforcement, production `dealer:read`/`dealer:moderate` reservation, `GET /auth/me`, admin rate limiter, dealer-only type enforcement, minimal DTOs. No schema change implied. |
| D | Permission and role mapping provisioning | `permissions`, `roles`, `role_permissions` data update via explicit authorized provisioning. No actual provisioning is authorized here. |
| E | Database data changes | Provisioning changes rows in existing tables; separately approved. No data changes in ADMIN-02. |
| F | Schema and migration changes | Not required for `dealer:read` or admin reads. Future optional indexes (for example `deletedAt`/type/status/createdAt, region or name trigram) are future optimization only and require separate authorization. Database Freeze remains NO-GO. |
| G | Production activation | Separate gate. Production requires shared rate-limit enforcement and the existing readiness/security prerequisites. |

Safe future provisioning requirements (not executed):

- Reconcile existing role mappings explicitly for `dealer_moderator` and `super_admin`; never silently broaden roles.
- Idempotent run; unexpected existing permission detection remains fail-closed.
- Record expected access changes for existing accounts before activation, including Super Admin grant implications.
- Audit permission and mapping changes; run dry-run first where supported.
- Provide a rollback plan that restores prior mappings without silently removing unrelated permissions.
- Verify catalog, provisioning unit tests and disposable PostgreSQL tests before activation; no production DB access here.

## 15. Test and acceptance matrix

| Area | Required test | Acceptance |
|---|---|---|
| Authorization unit | `dealer:read` platform; `dealer:moderate` platform; neither implies the other; missing/malformed metadata 403 | Each case passes |
| Company-scope denial | Company-scoped grant cannot satisfy or contain `dealer:read`/`dealer:moderate`; company membership does not authorize admin routes | 403 / grant rejected |
| Permission mapping | Catalog has `dealer:read`; approved mappings only; `catalog_moderator`, `dealer_owner`, `store` unchanged | Catalog tests updated |
| Provisioning | Idempotent full catalog; unexpected extra role permission rejected; no role assignment | Unit + PG tests (when authorized) |
| Service/API | List/detail DTO allowlist; filter/search/pagination/sort; max limit; validation errors; 404 for non-dealer/deleted/missing | Unit tests |
| HTTP integration | 200, 401, 403, 404, 400, 409, no-store header; raw entity never returned | Supertest/Nest tests |
| Moderation mutation DTO | All five actions return minimal allowlisted DTO; moderate-only caller gets no unrelated fields | Contract tests |
| Dealer-only enforcement | List excludes non-dealers; detail and all five mutations return generic 404 for store/distributor/missing/deleted | Regression tests |
| Negative authorization | Moderate-only GET 403; read-only POST 403; revoked/expired grant 403; suspended/deleted user 401/403; self-moderation 403 | All pass |
| Revocation | Active session loses access on next request after grant/session/membership revocation | Integration test |
| Company isolation | Platform route membership has no effect; cross-company data never appears | Negative tests |
| Sensitive field exclusion | `primaryUserId`, `verifiedBy`, auth/session, audit metadata excluded; phone/STIR masked; no raw Prisma entity | Contract tests |
| Pagination/filter | defaults, max 100, invalid 400, deterministic tie-break `id ASC`, empty result | Tests |
| Concurrency | Concurrent approve/reject: one succeeds, one 409; reads do not lock | PostgreSQL test when authorized |
| Auth/me | Returns only current user identity and effective platform permissions; revoked/expired excluded; no-store; 401 semantics | Service + HTTP tests |
| Rate limiting | 300/min per admin user; 429 with `Retry-After`; deterministic unit tests; production shared-enforcement evidence separate | Tests + prerequisite evidence |
| Frontend component | List, filters, pagination, detail, dialogs, reject/suspend form, permission-aware actions, access denied, loading/empty/error | Component tests |
| Mocked E2E | Read-only user browses; moderate-only user cannot use read workflow; action flow; 401/403/revocation handling | Playwright mocked |
| Full-stack E2E | Real API + DB with approved disposable environment | Separate authorization; not in ADMIN-02 |
| Accessibility | Keyboard, focus trap, escape, labels, status announcement | Audit |
| Responsive visual QA | Desktop and mobile layouts, no overflow, readable localization | Screenshot review |
| Localization | All new strings in `uz-Latn` and `ru`; localized API errors | Tests/review |

## 16. Implementation milestones

| Milestone | Objective | Dependencies | Expected modules/files | Authorization requirements | Database impact | Acceptance | Required tests | Owner approval boundaries | Completion evidence |
|---|---|---|---|---|---|---|---|---|---|
| ADMIN-01 | Architecture and authorization audit | — | Report only | Read-only | None | Audit reviewed | Static evidence | No implementation | Audit report (2026-12-31) |
| ADMIN-02 | Record owner decisions, permission design and architecture docs | ADMIN-01 | Owner Decision Register, this document, reconciled API/auth/role/frontend docs | Documentation only | None | Docs validated, committed, Draft PR, CI | Non-DB doc checks | Documentation authorized; no runtime | This commit and PR |
| ADMIN-02A | Existing moderation security corrections: dealer-only enforcement for all five actions, generic 404, minimal mutation DTOs, compatibility review, regression tests | ADMIN-02 | `AdminController`, `AdminService`, `AdminRepository`, DTOs, tests, consumer compatibility notes | Platform `dealer:moderate` only; no implicit `dealer:read` | A (no schema change) | All five actions reject non-dealer targets with 404; minimal DTOs; existing consumers updated or confirmed compatible | Unit, HTTP, PG where authorized | Runtime implementation separately authorized; no DB migration; no schema change | Diff, test results, CI |
| ADMIN-03 | Authorization catalog integration: `dealer:read`, approved role mappings, platform-only enforcement, catalog/provisioning tests | ADMIN-02 (and no DB provisioning authorization) | `packages/shared/src/contracts/authorization-catalog.ts`, catalog tests, provisioning service/tests, reserved-permission set | Catalog change only; no actual provisioning run without approval | B (catalog code); D/E only when separately authorized | Catalog/provisioning tests pass; no silent grants | Unit + PG only when authorized | Catalog code change separately authorized; provisioning execution and DB access separate approval | Diff, tests, CI |
| ADMIN-04 | Admin read-only API and `/auth/me` contract | ADMIN-03 | `AdminCompaniesReadController`, read service/repository methods, read DTOs, auth controller/service for `/auth/me`, tests | Platform `dealer:read`; `/auth/me` authenticated self | A + C; no schema change | List/detail contract and permission discovery pass tests | Unit + HTTP | Implementation separately authorized; no JWT permission claims | Diff, tests, CI |
| ADMIN-05 | Backend acceptance, logo URL policy and integrated authorization verification | ADMIN-04 | `ODR-ADMIN-13` logo URL policy, company/admin/Store Search integration, eight-endpoint acceptance matrix and PostgreSQL acceptance source | Uses existing auth test fixtures | Disposable hosted PostgreSQL CI only | Policy and integrated backend acceptance green | Unit, HTTP, integration, PG | Local PostgreSQL and production activation remain prohibited | Test output, CI, [`ADMIN_05_BACKEND_ACCEPTANCE.md`](ADMIN_05_BACKEND_ACCEPTANCE.md) |
| ADMIN-06 | Admin frontend foundation | ADMIN-04/05 | `(admin)/admin/layout.tsx`, `AdminShell`, `AdminSidebar`, i18n keys, `useAdminPermissions` | Session guard; backend authoritative; no admin data fetch without permission | None | Layout, permission-aware navigation, 401/403 states | Component tests | Frontend implementation separately authorized | Diff, tests, screenshot evidence |
| ADMIN-07 | Dealer moderation list | ADMIN-06 | `/admin/companies` page, filters, search, pagination, empty/error states | Platform `dealer:read` for data | None | List workflow with URL state, stale cancellation | Component + mocked E2E | Frontend implementation authorized separately | Diff, tests, visual evidence |
| ADMIN-08 | Dealer details and moderation actions | ADMIN-07 | Detail page, action dialogs, reason form, mutation handling | Read with `dealer:read`; actions with `dealer:moderate`; minimal DTO handling | None | Detail and all five actions work; moderate-only handling documented | Component + mocked E2E | Frontend implementation authorized separately | Diff, tests, visual evidence |
| ADMIN-09 | Security, revocation, conflict, rate limiting and production prerequisite verification | ADMIN-05/08 | Security tests, limiter implementation and storage selection record, conflict/grant enforcement if separately approved | No new implicit grants | A/B; shared limiter storage may require separate decision, not approved here | Revocation, conflicts, 429 contract and production prerequisites verified or explicitly blocked | Security/unit/integration; no live security testing | Rate-limit storage choice, Q-Identity-07/08/09 implementation and production prerequisites require separate decisions | Evidence report |
| ADMIN-10 | E2E, accessibility, responsive and visual QA | ADMIN-09 | Mocked Playwright tests, a11y checks, responsive screenshots, localization verification | Same as target | None | E2E and UX checks pass | Mocked E2E, a11y review, localization tests | QA authorization separate; no production access | Test output, screenshots |
| ADMIN-11 | Final acceptance and documentation | ADMIN-10 | Acceptance record, status/handoff docs where repository memory lives | — | None | Acceptance evidence linked; unresolved items listed | Documentation checks | No merge/deploy implied | Final report and PR |

No future milestone is marked complete. Runtime implementation does not start as part of ADMIN-02.

## 17. Open technical prerequisites

1. **Production shared admin rate-limit storage:** mechanism and operational evidence are not selected; no Redis or new table
   is approved.
2. **Conditional DTO fields:** responsible person, legal address and description need business justification and final
   disclosure rules before inclusion. Masked phone/STIR are implemented with the conservative technical default in §5.2.
3. **Mutation response compatibility:** the minimal `{ data: { id, status } }` DTO is implemented in code (ADMIN-02A);
   existing API consumers were reviewed in that scope, and future admin frontend work must consume only this DTO.
4. **Permission discovery payload:** ADMIN-04 finalized the minimal contract as `{ data: { id, permissions } }` with the
   dealer capability allowlist, consistent with Q-19/M1. Any future need for more identity fields or memberships requires a
   separate contract change.
5. **Moderate-only UX:** confirm the presentation rule when a caller can mutate but cannot read company details; backend
   contract does not require `dealer:read` for mutations.
6. **Q-Identity-07/08/09 enforcement:** approved policies whose implementation gaps remain; do not mark them closed.
7. **Audit event names/payloads:** existing provisional names remain provisional until their own decision.
8. **Optional future indexes:** admin list indexes beyond `@@index([status, type])` are optimization only and need separate
   authorization because Database Freeze is NO-GO.
9. **Legacy role documentation:** `USER_ROLES_AND_PERMISSIONS.md` describes conceptual TZ roles that do not match the runtime
   catalog exactly; this document and the register are the approved admin mapping source, and the implementation uses the
   shared catalog.

## 18. Existing PR dependency assessment

- PR #6 (Telegram, `80e23fb`), PR #7 (Store, `64419e5`) and PR #8 (Dealer Offers, `e11033c`) are open Draft PRs based on
  `main`. Admin Panel documentation starts from verified `origin/main` and includes no feature commits from those branches.
- PR #9 (architecture docs, `c056541`), PR #10 (moderation security, `452a146`) and PR #11 (authorization catalog,
  `e61e147`) are integrated only on the isolated ADMIN-03A verification branch; the original Draft PRs remain open and
  unmerged.
- Project memory files (`docs/project/PROJECT_STATUS.md`, `SESSION_HANDOFF.md`, `ENGINEERING_BACKLOG.md`) exist only on PR #6.
  This branch intentionally does not create or overwrite them.
- Admin runtime work has no hard code dependency on PR #6, #7 or #8. Merging those Draft PRs remains an owner decision; do
  not merge any PR from this milestone.
- If future Admin implementation touches shared admin/company files that also changed on another branch, rebase or merge
  carefully after owner-approved integration.

## 19. Explicitly deferred scope

- Dashboard statistics and analytics.
- User administration and store administration.
- Role and permission management UI.
- Audit history UI and the `audit:read` permission.
- Telegram administration.
- Excel import/export monitoring.
- System settings UI.
- Additional admin product, category, brand, match-request, advertisement, promotion, complaint, plan and payment UI.
- Full sensitive-data disclosure to admins.
- New authorization bypass/wildcard behavior.

Existing backend capabilities remain in place even where their frontend UI is deferred.
