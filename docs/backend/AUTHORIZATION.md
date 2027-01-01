# Authorization

Roles → permissions → object-level ownership. Role alone never grants access to company data.

> **Authoritative rule for company context.** This section is the single definition; other documents link here
> instead of restating it (AR-05).

## 1. Two layers

```mermaid
flowchart TD
    R["HTTP request"] --> A["AuthGuard: JWT + session state"]
    A --> P["PermissionsGuard: @RequirePermission"]
    P --> C["CompanyScope: resolve membership"]
    C --> O["Object check: entity.company_id == membership.company_id"]
    O -->|"pass"| H["Handler"]
    O -->|"fail"| N["404 not_found"]
```

- `PermissionsGuard` checks a static permission (role permissions + `user_permissions` grants).
- `CompanyScope` resolves `companyId` from `company_members` for the authenticated user.
- A `DealerScope` further checks the specific offer/branch ownership.
- Foreign **resources** return `404` to prevent enumeration; foreign **route classes** return `403`. See §3.1.

## 2. Guards (implemented)

`AuthModule` registers two global `APP_GUARD` providers in this order: `AuthGuard` then
`PermissionsGuard` (`apps/api/src/auth/auth.module.ts`). The ordering is covered by a runtime test in
`auth.module.test.ts`.

```ts
@RequirePermission('dealer:staff_manage', { scope: 'company', companyParam: 'companyId' })
@Post()
addMember(...) { ... }
```

- `AuthGuard` validates the Bearer credential and active persisted session/user, then attaches the trusted
  frozen `{ userId, sessionId }` principal. Missing/invalid credentials and revoked/expired sessions return 401.
- `PermissionsGuard` requires that trusted principal (401 if absent) and reads route metadata:
  - `@RequirePermission(permission, { scope: 'platform' })` calls the existing `AUTHORIZATION_PROVIDER` with
    `companyId: null`.
  - `@RequirePermission(permission, { scope: 'company', companyParam })` calls the same provider with the
    canonical UUID read only from that server-side route parameter. `X-Company-Id`, query fields and body fields
    are never used as guard authorization context. A missing or malformed parameter denies with 403.
  - `@AuthenticatedOnly()` explicitly marks a route that currently has no established permission contract; the
    trusted principal is still required.
- Missing, malformed, unknown-shape or conflicting route metadata denies with 403 `AUTH_FORBIDDEN`. Every
  non-public route must carry exactly one explicit authorization marker, so a new endpoint cannot silently skip
  route-level authorization. `@Public()` routes bypass only authentication/permission checks; conflicting public
  and authorization metadata is denied.
- Permission evaluation reuses the single fail-closed `requireAuthorization` gate. Missing provider, provider
  errors, malformed decisions and denials all return 403. No second permission resolver exists.
- Current controller integration: `CompanyMembersController.add` and `.revoke` declare `dealer:staff_manage` in
  company scope using `:companyId`. Their service methods keep the existing `requireAuthorization` check for direct
  and internal callers and for the race between guard and mutation; the HTTP path therefore resolves twice, and no
  request-scoped authorization cache is added so revocation stays immediate. `CompanyMembersController.list`,
  `CompaniesController`, and `AuthController` use `@AuthenticatedOnly()` because they have no established
  permission contract beyond authentication (company reads keep repository ownership scoping). No permission
  names are invented for them.
- `AuthModule` also registers the global `PermissionsGuard` in tests through the same guard order. The provider
  must still verify the user's active membership and permission for the canonical company id; the guard does not
  perform membership or permission resolution itself.
- A separate `CompanyScopeGuard`/`@CurrentCompany` layer is still not implemented. Repositories require
  `companyId` in their query signature and company resources continue to return 404 for foreign owners.

## 3. Company context: `X-Company-Id` is a selector, not an authorization source

A user may belong to several companies `[FROM_TZ §3.1]`, so a request must say which company it acts for. It does so
with the `X-Company-Id` header. The header is **never trusted**; it is validated against `company_members` on every
request.

Normative rules:

1. If `X-Company-Id` is present, the user must have an active `company_members` row for that company. Otherwise:
   - on a **resource** route (`/dealer/offers/:id`) → `404` (do not confirm the resource exists);
   - on a **route-class** violation (no membership at all, e.g. a store calling `/dealer/*`) → `403`.
2. If the header is absent and the user has exactly one active membership, that membership is used.
3. If the header is absent and the user has several memberships, company-scoped routes return
   `400 COMPANY_CONTEXT_REQUIRED` — they never guess.
4. `company_id` is never read from a request body or a query string for a scoped write.
5. Only the **resolved** `companyId` is passed to repositories; the raw header value never reaches a query.
6. Membership resolution may be cached for ≤ 60 s, keyed by `(userId, companyId)`, and is invalidated when a
   membership changes or is removed, so revocation is not delayed by token lifetime.

### 3.1 403 vs 404

| Situation | Status | Reason |
|---|---|---|
| Authenticated, lacks the required permission | `403` | The route class is not available to this role; leaks nothing |
| Authenticated, has permission, resource belongs to another tenant | `404` | Confirms nothing about the other tenant's data |
| Authenticated, valid membership, resource archived/deleted | `404` | It is not addressable |
| No authentication | `401` | — |
| Several memberships, no `X-Company-Id` | `400 COMPANY_CONTEXT_REQUIRED` | Ambiguity is an error, not a default |

Earlier documents mixed `403` and `404` for foreign offers; the table above resolves it.

## 4. Permission resolution

```
effective_permissions(user, company) =
    role_permissions(role of company_members(user, company))
  ∪ user_permissions where user_id = user AND (company_id = company OR company_id IS NULL)
  ∪ role_permissions(platform roles of user)          -- platform routes only
```

- `user_permissions` exists because `[FROM_TZ §3.1]` requires an explicit grant exception (e.g. a moderator allowed to
  manage plans). Grants are audited, carry a `reason`, and may expire.
- A company-scoped grant can never contain a platform-reserved permission (`settings:manage`, `role:manage`,
  `user:manage`, `plan:manage`, `analytics:platform`, `audit:read`, `dealer:read`, `dealer:moderate`). The canonical
  list is exported from the shared catalog as `PLATFORM_ONLY_PERMISSION_CODES`.
- Deny wins: the absence of a permission is a denial; there is no implicit wildcard.

### 4.1 Implemented authorization resolution (Production Security Integration)

- `AuthModule` registers the production `PersistedAuthorizationProvider` under the existing `AUTHORIZATION_PROVIDER` token (`apps/api/src/auth/persisted-authorization.provider.ts`). The provider delegates read-only resolution to `AuthorizationResolutionService` in `CompaniesModule` (`apps/api/src/companies/authorization-resolution.service.ts`), preserving Q-Identity-06: AdminModule owns grant writes, CompanyMembersModule owns membership writes, and CompaniesModule only reads grant/role/membership data for resolution. It never writes grants and opens no transaction or audit write.
- Platform scope (`companyId === null`) resolves active platform role permissions plus active, unexpired global `user_permissions` grants. Company memberships, company role permissions and company-scoped grants never contribute.
- Company scope requires an active `company_members` row for the requested company with a company-scoped role. It resolves that role's permissions plus active, unexpired `user_permissions` matching the company or global (`company_id IS NULL`). A missing/inactive membership returns no permissions and never falls back to global grants; platform roles and other companies' grants never contribute.
- Revoked assignments/grants and expired grants (`expires_at <= now`) are denied. Expiry is evaluated with the injected trusted clock in the provider; PostgreSQL clock/locking behavior is not verified by tests. Malformed persisted rows, cross-company rows returned by a query, non-active users, invalid input and provider errors all fail closed (`{ allowed: false }` → 403 `AUTH_FORBIDDEN`). Missing provider/malformed decision handling remains in `requireAuthorization`.
- Authentication and authorization remain separate: `AuthGuard` attaches only the principal; `PermissionsGuard` enforces route metadata; the provider resolves permissions only from an actor id, permission and nullable company scope. Services never treat a client-supplied role or company id as authorization. `AdminService` and `CompanyMembersService` consume the provider through the H-2 gate, and the HTTP membership mutation routes enforce the same contract earlier through `PermissionsGuard`. `CompaniesModule` read/ownership routes and company member listing rely on the authenticated principal (`@AuthenticatedOnly()`) and scoped repository queries because no declarative permission contract exists for them yet.
- Owner-policy gaps are not silently invented: Q-Identity-07's rule that only Super Admin grants individual permissions is currently enforced through the platform-reserved `role:manage` permission, not a separate `super_admin` role-code check; Q-Identity-08 moderator/dealer conflict enforcement is not implemented; Q-Identity-09 production Super Admin 2FA is not implemented (no approved method/enrollment/recovery contract or schema field); Q-17, Q-18 and audit event names/payloads remain open as recorded in the open-questions/owner-decision documents.
- ADMIN-02A moderation corrections (`ODR-ADMIN-04`, `ODR-ADMIN-06`, `ODR-ADMIN-11`): `AdminRepository.lockCompanyById`
  locks the row `FOR UPDATE` and includes `company.type`; `AdminService.transitionCompany` rejects non-dealer, missing and
  soft-deleted companies with generic 404 before ownership, membership or status checks. All five moderation mutation
  endpoints return the minimal allowlisted DTO `{ data: { id, status } }`; no raw `Company` fields leave HTTP. Mutation
  authorization still requires only platform `dealer:moderate` and does not require `dealer:read`.

### 4.2 Approved Admin Panel permission model (2026-12-31)

ADMIN-05 integrated acceptance verifies the combined read and mutation model with the real persisted provider; see
[`ADMIN_05_BACKEND_ACCEPTANCE.md`](../architecture-review/ADMIN_05_BACKEND_ACCEPTANCE.md). `ODR-ADMIN-13` (approved
2027-01-01) governs company logo URL safety and does not change permission resolution or grant rules.

The Project Owner approved `ODR-ADMIN-01`…`ODR-ADMIN-12`, plus `ODR-ADMIN-13` on 2027-01-01; the canonical record is
[`OWNER_DECISION_REGISTER.md`](../architecture-review/OWNER_DECISION_REGISTER.md) and the design detail is in
[`ADMIN_PANEL_ARCHITECTURE_V1.md`](../architecture-review/ADMIN_PANEL_ARCHITECTURE_V1.md). This subsection records the
approved policy; implementation and provisioning status are tracked separately in §4.1 and §4.3.

- `dealer:read` and `dealer:moderate` are independent platform-scoped permissions. `dealer:read` allows approved dealer
  company list/detail reads; `dealer:moderate` allows approve, reject, suspend, restore and reconsider. Neither implies
  the other: mutation authorization does not require `dealer:read`, and read authorization does not accept
  `dealer:moderate`. The provider has no hierarchy or implication today; keep it that way.
- Approved role mapping: `dealer_moderator` gets `dealer:read` + `dealer:moderate`; `super_admin` keeps `role:manage` +
  `settings:manage` and explicitly receives `dealer:read` + `dealer:moderate`; `catalog_moderator`, `dealer_owner` and
  `store` get no additional dealer administration permissions. The existing `dealer_moderator` permission must not be
  broadened silently; provisioning is controlled, idempotent and audited, and no actual provisioning is authorized by the
  documentation decision.
- There is no wildcard. Super Admin remains subject to permission enforcement, self-moderation and conflict-of-interest
  rules, mandatory audit, production 2FA, and account/session validity.
- Both dealer permissions are platform-only and must not be grantable through company-scoped grants. Company
  memberships and company roles never contribute to platform routes.
- Dealer admin routes operate only on `type = dealer` companies. Authorized requests for non-dealer, missing or
  soft-deleted companies return generic 404 `RESOURCE_NOT_FOUND`; authentication and authorization failures keep their
  existing 401/403 semantics. This applies to list, detail and all five moderation actions; the type check and
  `lockCompanyById` projection correction are implemented in code (ADMIN-02A). Read endpoints are implemented (ADMIN-04).
- Admin read routes use a separate `AdminCompaniesReadController` with platform `dealer:read` (ADMIN-04). Read responses
  and the five mutation responses use explicit allowlisted DTOs; raw `Company` entities and default-excluded sensitive
  fields are not returned. `dealer:read` and `dealer:moderate` do not grant audit history; `audit:read` is not created by
  these decisions.
- `GET /api/v1/auth/me` is implemented (ADMIN-04) as the authenticated current-user profile and effective platform
  permission discovery endpoint for the frontend. Roles and permissions are never embedded in JWTs (preserves Q-19 and
  M1); frontend checks are UX only and the backend remains authoritative on every request.
- Q-Identity-07, Q-Identity-08 and Q-Identity-09 remain approved and unchanged (`ODR-ADMIN-09`). Their implementation gaps
  listed in §4.1 stay open until separately closed. In particular, Q-Identity-08 enforcement must cover role assignment
  and dealer membership changes with concurrency-safe checks, not only the moderation action.

### 4.3 Dealer administration permission catalog and integration status (ADMIN-03 / ADMIN-03A)

- **IMPLEMENTED IN CODE:** the shared authorization catalog defines `dealer:read` once and keeps `dealer:moderate`.
  Neither permission implies the other; both are in `PLATFORM_ONLY_PERMISSION_CODES`.
- **IMPLEMENTED IN CODE:** approved role mappings are `super_admin` = `role:manage`, `settings:manage`, `dealer:read`,
  `dealer:moderate`; `dealer_moderator` = `dealer:read`, `dealer:moderate`; `catalog_moderator`, `dealer_owner` and
  `store` keep no dealer administration permissions. There is no wildcard or permission inheritance.
- **IMPLEMENTED IN CODE:** `AdminService` rejects company-scoped individual grants of every platform-only code,
  including both dealer permissions. `AuthorizationResolutionService` excludes platform-only codes from company-scope
  results, so legacy or malformed company-scoped rows cannot authorize dealer administration. Platform scope still
  resolves only active platform roles and global grants; this filter does not affect `dealer:staff_manage`.
- **TESTED IN ISOLATED CI (source PRs):** unit tests cover catalog uniqueness and exact mappings, grant rejection,
  resolution separation, provisioning reconciliation and guards; PostgreSQL integration tests cover catalog
  reconciliation and persisted permission resolution in the hosted disposable database. ADMIN-03A adds cross-PR HTTP +
  real provider regression tests (`admin-authorization.integration.test.ts`) to the same combined baseline.
- **NOT YET PROVISIONED / NOT YET ACTIVATED IN PRODUCTION:** no database was changed. Catalog code changes do not
  update existing roles or grants. Adding the new mappings through controlled provisioning changes effective access for
  every existing holder of `super_admin` and `dealer_moderator`; before activation, operators must list current role
  holders, review Q-Identity-08 conflicts, confirm Q-Identity-09 Super Admin 2FA, inspect legacy company-scoped dealer
  grants, and run catalog provisioning as an explicit audited deployment step (application startup never auto-provisions).
- **IMPLEMENTED IN CODE (ADMIN-04):** `AdminCompaniesReadController` serves `GET /admin/companies` and
  `GET /admin/companies/:companyId` with platform `dealer:read`; dealer type and non-deleted eligibility are part of the
  repository query and the matching count query. Responses use explicit allowlisted DTOs; detail exposes only masked
  phone and masked STIR. `GET /api/v1/auth/me` resolves effective platform capabilities from persisted state with the
  same read-only resolver and exposes only the current user id plus an allowlist of dealer capabilities. Roles and
  permissions stay out of JWTs (`ODR-ADMIN-10`).
- **NOT YET PROVISIONED / NOT YET ACTIVATED IN PRODUCTION:** ADMIN-04 did not change roles, grants, schema or migrations.
  Production activation still requires the controlled audited provisioning step and closing the remaining prerequisites
  (including the admin rate limiter).

## 5. Escape hatches

| Case | Rule |
|---|---|
| Platform admin | Explicit permissions; still audited. |
| Dealer moderator | Explicit platform permissions; runtime catalog defines `dealer:read` + `dealer:moderate` (implemented in code, not yet provisioned in existing databases). |
| Moderator | Explicit permissions; cannot change plans/payments unless granted `plan:manage` `[FROM_TZ §3.1]`. |
| Super Admin | Explicit permissions (`settings:manage`, `role:manage`, `dealer:read`, `dealer:moderate` in the runtime catalog, implemented in code, not yet provisioned); no wildcard or bypass. |
| Multi-company user | Membership resolved per request; `X-Company-Id` selects, never authorizes. |

## 6. Data scoping in repositories

```ts
findOffers(companyId: string): Promise<Offer[]> {
  return this.prisma.dealerOffer.findMany({
    where: { companyId, status: 'active' },
  });
}
```

- Every company-scoped repository method requires `companyId`.
- No method returns unscoped rows to a tenant route.
- `offer.branchId` must resolve to a branch of the same company (composite FK enforces this in the database too).

## 7. Role checks vs. permission checks

- Controllers reference **permissions**, not roles.
- Roles map to permission sets in the DB; changing a role's permissions does not change code.
- A permission may be additionally constrained by scope (`own company`).

## 8. Audit

- Authorization failures are logged at a low level (route, status, user id, hashed IP — no PII).
- All significant admin writes go through `AuditModule.record` in the same transaction.
- Ordinary offer price changes are **not** audit-logged; they are recorded in `offer_price_history`.

## 9. Testing matrix

| Test | Expected |
|---|---|
| Dealer A updates Dealer B offer | 404 |
| Store calls dealer offer update | 403 |
| Moderator changes plan without grant | 403 |
| Moderator with `plan:manage` grant changes plan | 200 + audit row |
| Admin approves dealer | 200 + audit row |
| User with membership in company A requests `X-Company-Id: B` | 403/404, never data |
| User with two memberships and no `X-Company-Id` | 400 `COMPANY_CONTEXT_REQUIRED` |
| Body contains `companyId` on create | Ignored; row created under the resolved company |
| Branch of another company referenced in an offer | DB constraint error → 400/404, never stored |
| Unverified dealer offer in public search | not returned |
| Admin list/detail without `dealer:read` (for example `dealer:moderate` only) | 403 |
| Admin moderation action without `dealer:moderate` (for example `dealer:read` only) | 403 |
| Authorized admin request for a non-dealer, missing or soft-deleted company | 404 `RESOURCE_NOT_FOUND` |
| Company-scoped grant containing `dealer:read` or `dealer:moderate` | rejected |
| Revoked/expired grant user calls admin endpoint | 403 on the next request |

Related: [SECURITY_ARCHITECTURE](../architecture/SECURITY_ARCHITECTURE.md),
[SECURITY_REVIEW](../architecture-review/SECURITY_REVIEW.md), [TEST_CASES](../testing/TEST_CASES.md).
