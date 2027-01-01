# User Roles and Permissions

Roles come directly from the TZ `[FROM_TZ §3]`. The platform has eight conceptual roles in this requirements document. Authorization is enforced on the
**backend**, and always includes a company/ownership check — role alone is never enough for company data.

> **Implementation reconciliation (2026-12-31):** This page describes TZ concepts and does not exactly match the
> runtime catalog. The implemented shared catalog (`packages/shared/src/contracts/authorization-catalog.ts`) currently
> defines five roles: `super_admin`, `catalog_moderator`, `dealer_moderator`, `dealer_owner` and `store`. The
> approved Admin Panel target adds `dealer:read`, maps `dealer_moderator` to `dealer:read` + `dealer:moderate`, and
> explicitly gives `super_admin` `dealer:read` + `dealer:moderate` alongside `role:manage` + `settings:manage`
> (`ODR-ADMIN-01`, `ODR-ADMIN-02`). These mapping changes are implemented in the shared catalog code (ADMIN-03,
> tested by unit tests and disposable hosted PostgreSQL CI). Existing database roles are **not yet provisioned** and
> production activation is **not authorized**. The canonical decision source is
> [`OWNER_DECISION_REGISTER.md`](../architecture-review/OWNER_DECISION_REGISTER.md); see §8 below and
> [`ADMIN_PANEL_ARCHITECTURE_V1.md`](../architecture-review/ADMIN_PANEL_ARCHITECTURE_V1.md).

## 1. Role definitions

| Role | Scope | Purpose |
|---|---|---|
| `guest` | Anonymous | View catalog, search, see offers and prices. |
| `store` | Store company | Save products/dealers to favorites, contact dealers, manage own profile. |
| `dealer_owner` | Dealer company | Full control of the company, staff, products, offers, promotions, plan. |
| `dealer_manager` | Dealer company | Manage allowed products and offers. |
| `dealer_operator` | Dealer company | Enter products and update prices. |
| `moderator` | Platform | Review dealers and products, merge duplicates, handle complaints. |
| `admin` | Platform | Manage all sections of the platform. |
| `super_admin` | Platform | System settings and administrator rights. |

`[ASSUMPTION]` Dealer staff sub-roles (Owner/Manager/Operator) are the TZ §5.8 staff roles and map onto
`dealer_owner`, `dealer_manager`, `dealer_operator` company memberships.

> **Runtime catalog note (ADMIN-03, implemented in code):** the shared authorization catalog defines `dealer:read` and
> `dealer:moderate` as independent platform-only permissions. Approved runtime mappings are `super_admin` =
> `role:manage`, `settings:manage`, `dealer:read`, `dealer:moderate` and `dealer_moderator` = `dealer:read`,
> `dealer:moderate`; `catalog_moderator`, `dealer_owner` and `store` get no dealer administration permissions. This is
> a code/catalog change only: existing database roles are not yet provisioned and production activation is not
> authorized. See [`AUTHORIZATION.md`](../backend/AUTHORIZATION.md) §4.3.

## 2. Permission catalog

Permissions are atomic strings, granted via roles and scoped by company.

| Permission | Meaning |
|---|---|
| `catalog:read` | View products, offers, prices. |
| `search:read` | Use search and filters. |
| `favorite:manage` | Add/remove favorites. |
| `contact:create` | Record contact events. |
| `store:update` | Edit own store profile. |
| `dealer:update` | Edit own company profile. |
| `dealer:staff_manage` | Invite/remove staff. |
| `product:create` | Propose new product / match request. |
| `offer:read` | Read own offers. |
| `offer:create` | Create own offers. |
| `offer:update` | Update own offers and prices. |
| `offer:archive` | Archive own offers. |
| `promotion:create` | Create own promotions. |
| `promotion:update` | Update own promotions. |
| `import:excel` | Use Excel import. |
| `export:data` | Export own data. |
| `analytics:dealer` | View own dealer analytics. |
| `subscription:manage` | Manage own subscription/plan. |
| `complaint:create` | Submit a complaint. |
| `dealer:read` | Read authorized dealer company lists and details for moderation review; no mutation authority (implemented in runtime catalog, `ODR-ADMIN-01`; read endpoints implemented in ADMIN-04). |
| `dealer:moderate` | Approve, reject, suspend, restore and reconsider dealer companies (implemented in runtime catalog; five moderation POST endpoints implemented). |
| `product:moderate` | Merge/hide products; handle match requests. |
| `promotion:moderate` | Review promotions. |
| `complaint:moderate` | Review complaints. |
| `advertisement:manage` | Manage advertising placements. |
| `plan:manage` | Create/change plans and limits. |
| `user:manage` | Manage users. |
| `analytics:platform` | View platform analytics. |
| `settings:manage` | Change system settings. |
| `audit:read` | Read audit logs. |
| `role:manage` | Manage roles/permissions. |

## 3. Role → permission matrix

> **Note:** The matrix below is the TZ conceptual matrix and is not the runtime catalog. It includes roles such as
> `admin`, `moderator`, `dealer_manager` and `dealer_operator` that are not separate `roles` rows in the current
> implementation. See §8 for the approved runtime mapping for Admin Panel permissions.

| Permission | Guest | Store | D. Owner | D. Manager | D. Operator | Moderator | Admin | Super Admin |
|---|---|---|---|---|---|---|---|---|
| `catalog:read` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `search:read` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `favorite:manage` | ➖ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `contact:create` | ➖ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `store:update` | ➖ | ✅ | ➖ | ➖ | ➖ | ➖ | ✅ | ✅ |
| `dealer:update` | ➖ | ➖ | ✅ | ➖ | ➖ | ➖ | ✅ | ✅ |
| `dealer:staff_manage` | ➖ | ➖ | ✅ | ➖ | ➖ | ➖ | ✅ | ✅ |
| `product:create` | ➖ | ➖ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `offer:read` | ➖ | ➖ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `offer:create` | ➖ | ➖ | ✅ | ✅ | ✅ | ➖ | ✅ | ✅ |
| `offer:update` | ➖ | ➖ | ✅ | ✅ | ✅ | ➖ | ✅ | ✅ |
| `offer:archive` | ➖ | ➖ | ✅ | ✅ | ➖ | ➖ | ✅ | ✅ |
| `promotion:create` | ➖ | ➖ | ✅ | ✅ | ➖ | ➖ | ✅ | ✅ |
| `promotion:update` | ➖ | ➖ | ✅ | ✅ | ➖ | ➖ | ✅ | ✅ |
| `import:excel` | ➖ | ➖ | ✅ | ✅ | ✅ | ➖ | ✅ | ✅ |
| `export:data` | ➖ | ➖ | ✅ | ✅ | ➖ | ➖ | ✅ | ✅ |
| `analytics:dealer` | ➖ | ➖ | ✅ | ✅ | ➖ | ➖ | ✅ | ✅ |
| `subscription:manage` | ➖ | ➖ | ✅ | ➖ | ➖ | ➖ | ✅ | ✅ |
| `complaint:create` | ➖ | ✅ | ✅ | ✅ | ✅ | ➖ | ✅ | ✅ |
| `dealer:read` | ➖ | ➖ | ➖ | ➖ | ➖ | ✅ | ✅ | ✅ |
| `dealer:moderate` | ➖ | ➖ | ➖ | ➖ | ➖ | ✅ | ✅ | ✅ |
| `product:moderate` | ➖ | ➖ | ➖ | ➖ | ➖ | ✅ | ✅ | ✅ |
| `promotion:moderate` | ➖ | ➖ | ➖ | ➖ | ➖ | ✅ | ✅ | ✅ |
| `complaint:moderate` | ➖ | ➖ | ➖ | ➖ | ➖ | ✅ | ✅ | ✅ |
| `advertisement:manage` | ➖ | ➖ | ➖ | ➖ | ➖ | ➖ | ✅ | ✅ |
| `plan:manage` | ➖ | ➖ | ➖ | ➖ | ➖ | ➖ | ✅ | ✅ |
| `user:manage` | ➖ | ➖ | ➖ | ➖ | ➖ | ➖ | ✅ | ✅ |
| `analytics:platform` | ➖ | ➖ | ➖ | ➖ | ➖ | ➖ | ✅ | ✅ |
| `settings:manage` | ➖ | ➖ | ➖ | ➖ | ➖ | ➖ | ➖ | ✅ |
| `audit:read` | ➖ | ➖ | ➖ | ➖ | ➖ | ➖ | ✅ | ✅ |
| `role:manage` | ➖ | ➖ | ➖ | ➖ | ➖ | ➖ | ➖ | ✅ |

`[ASSUMPTION]` Moderator cannot change plans or payment settings unless explicitly granted `[FROM_TZ §3.1]`. The
matrix therefore denies `plan:manage` to moderator by default and models a per-user grant (`user_permissions`).

> **Admin Panel target note (2026-12-31):** `dealer_moderator` has `dealer:read` + `dealer:moderate`;
> `super_admin` has `role:manage` + `settings:manage` + `dealer:read` + `dealer:moderate`; `catalog_moderator`,
> `dealer_owner` and `store` receive no additional dealer administration permissions. The two dealer permissions are
> independent platform-scoped permissions; neither implies the other, and neither may be granted through a
> company-scoped grant. There is no wildcard. See `ODR-ADMIN-01` and `ODR-ADMIN-02`.

## 4. Hard restrictions `[FROM_TZ §3.1]`

1. A dealer can never update another dealer's offer/price.
2. A store can never modify dealer products or offers.
3. A moderator cannot change plans or payment settings without explicit permission.
4. Admin actions that matter are written to `audit_logs`.
5. A user may belong to several companies; roles are resolved **per company membership**, never globally.

## 5. Authorization model

Authorization is **two layers**:

```
Request → JWT auth → role check (RBAC) → company/ownership check (object-level) → DB scoped query
```

- `company_id` is never taken from the request body for a company-scoped operation; it is resolved from the
  authenticated membership.
- Repositories always receive `company_id` in the where-clause.
- A missing or foreign `company_id` returns `404` (not `403`) for resources the caller cannot see, to avoid
  enumeration `[PROPOSED]`.

## 6. Company-scoped roles

```
users ──< company_members >── companies
                 │
                 └── roles (scoped by company_id where applicable)
```

`user_roles` is retained as the TZ table name but flattened into `company_members.role_id` for company roles and
`user_roles` for platform roles `[ARCHITECTURE_DECISION]`. Details in
[database/DATABASE_DESIGN.md](../database/DATABASE_DESIGN.md).

## 7. Unresolved questions

- `[OPEN_QUESTION]` Is one phone number allowed to create both a store and a dealer account?
- **Resolved policy, implementation gap:** moderator/dealer conflict (`Q-Identity-08`) and mandatory production Super
  Admin 2FA (`Q-Identity-09`) are approved decisions; their implementation is incomplete and must not be marked complete
  by this document. `ODR-ADMIN-09` preserves those decisions unchanged.

## 8. Approved Admin Panel role mapping and scope

This section records the approved decisions (`ODR-ADMIN-01`, `ODR-ADMIN-02`). The shared catalog code now implements
the mappings (ADMIN-03); existing database roles are **not yet provisioned** and production activation is **not
authorized**.

| Role | Scope | Existing permissions | Approved admin target permissions |
|---|---|---|---|
| `super_admin` | platform | `role:manage`, `settings:manage` | Add `dealer:read`, `dealer:moderate`. No wildcard or authorization bypass; still subject to self-moderation, conflict, audit, production 2FA and session checks. |
| `dealer_moderator` | platform | `dealer:moderate` | Add `dealer:read` (keep `dealer:moderate`). |
| `catalog_moderator` | platform | `catalog:read/create/update/archive` | No additional dealer permissions. |
| `dealer_owner` | company | `catalog:read`, `offer:*`, `dealer:staff_manage`, `analytics:dealer` | No additional dealer moderation permissions. |
| `store` | company | `catalog:read`, `search:read`, `contact:create` | No additional dealer moderation permissions. |
| Ordinary authenticated users | — | Role/membership dependent | No automatic dealer administration permissions. |

- `dealer:read`: read authorized dealer company lists/details; no moderation or mutation authority.
- `dealer:moderate`: retain approve/reject/suspend/restore/reconsider; `dealer:read` is not required for mutation
  authorization.
- Neither permission implies the other. Both are platform-only and unavailable through company-scoped grants.
- Existing access changes require controlled, audited provisioning; silent or unreviewed grants are prohibited.
- `GET /api/v1/auth/me` (`ODR-ADMIN-10`, implemented in ADMIN-04) exposes the current user id and allowlisted effective
  dealer platform capabilities for UX only; the backend remains authoritative on every protected request. Roles and
  permissions are not embedded in JWTs.
