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

## 2. Guards (proposed implementation)

```ts
@RequirePermission('offer:update')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Patch('dealer/offers/:id')
updateOffer(@Param('id') id, @Body() dto, @CurrentCompany() companyId) {
  return this.offers.updateOwn(id, companyId, dto);
}
```

- `@CurrentCompany()` comes from a resolved membership, never from a header/body directly.
- Repositories require `companyId` and include it in the query; a route that cannot supply one is a bug.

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
  `user:manage`, `plan:manage`, `analytics:platform`, `audit:read`).
- Deny wins: the absence of a permission is a denial; there is no implicit wildcard.

## 5. Escape hatches

| Case | Rule |
|---|---|
| Platform admin | Explicit `admin` permissions; still audited. |
| Moderator | Explicit permissions; cannot change plans/payments unless granted `plan:manage` `[FROM_TZ §3.1]`. |
| Super Admin | Separately granted `settings:manage`, `role:manage`. |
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

Related: [SECURITY_ARCHITECTURE](../architecture/SECURITY_ARCHITECTURE.md),
[SECURITY_REVIEW](../architecture-review/SECURITY_REVIEW.md), [TEST_CASES](../testing/TEST_CASES.md).
