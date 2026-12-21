# Identity Schema Delta Proposal (Task 02.44, revision R3)

- **Status:** Proposal only. No schema, migration, code or database change is applied by this task. Documentation
  reconciliation for this revision is applied in Task 02.44-R3. R3 corrects the R2 audit conditions: company-scoped
  grant membership locking, constraint-name-scoped `23505` retry, refresh-token cleanup predecessor/successor
  protocol, and stale documentation.
- **Date:** 2026-12-19 (revision R3; R2 2026-12-19; R1 2026-12-19; original proposal 2026-12-18).
- **Owner scope decision (2026-12-19):** the Project Owner approved expanding the Identity/Tenancy Prisma schema
  scope from ten to **fourteen models plus one enum** (`AuditActorType`). The added models are `UserRole`,
  `RolePermission`, `UserPermission` and `AuditLog`. This decision changes the schema scope only. It does not
  approve Database Freeze, initial migrations, a writer for the catalogs or any other gate.
- **Basis:** Task 02.43 read-only schema audit (`hisobot.md` §24.2), the approved Identity & Tenancy decisions in
  `OWNER_DECISION_REGISTER.md` §5, `IDENTITY_TENANCY_OWNER_DECISION_PROPOSAL.md`, the independent review of the
  original 02.44 proposal (findings R-01…R-14), and the current draft at `apps/api/prisma/schema.prisma`.
- **Boundary:** `schema.prisma` is unchanged (still ten models, 434 lines). Database Freeze is still **NO-GO**.
  Initial Migrations are still **NO-GO**. No `prisma validate`, `prisma format`, generation or migration was run
  (Prisma CLI and `apps/api/prisma.config.ts` do not exist yet).
- **Re-audit result:** All ten 02.43 findings (C1–C3, H1–H4, M1–M3, L1) are still open in the current draft.
  L1 is a documentation finding and is reconciled in the documentation set by Task 02.44-R1; the schema findings
  stay open until a separate schema-only task applies them. Task 02.44-R2 applied the final R1 audit corrections.
  Task 02.44-R3 applies the R2 audit corrections. It adds no model, enum or owner decision.

How to read this document:

- **Proposed delta** = a change that a later implementation task may apply after review. It is not applied here.
- **Custom SQL** = an object Prisma schema cannot express reliably at the selected version; it belongs to the
  migration stage and needs replay plus a shadow database.
- **Service rule** = a rule enforced in application code and covered by tests, not a column or index.

---

## 1. Executive summary

The current draft has ten models: `User`, `UserSession`, `RefreshToken`, `Role`, `Permission`, `Company`,
`CompanyMember`, `CompanyBranch`, `Store`, `Dealer`. It does not implement the eight approved Identity decisions in
full. The 02.43 audit recorded three critical issues, four high issues, three medium issues and one low documentation
issue.

This proposal gives one concrete delta for each finding. The approved scope adds four models and one enum, changes a
few columns and relations, and lists the custom SQL items for the migration stage.

| Finding | Short title | Proposed change type | Closure kind |
|---|---|---|---|
| C1 | `user_roles` is missing | New Prisma model + `role_permissions` companion | Schema + custom SQL/service guard |
| C2 | `User.phone` is globally unique | Remove `@unique`, add partial unique index + soft-delete CHECK | Custom SQL + service rule |
| C3 | `RefreshToken.userId` and `sessionId` are independent | Composite FK to `UserSession(id, user_id)` | Prisma schema |
| H1 | `user_permissions` is missing | New Prisma model + revoke lifecycle + two partial unique indexes | Schema + custom SQL + service rules |
| H2 | Dealer STIR CHECK is missing | Conditional CHECK constraint with blank-string guard | Custom SQL + service rule until migration |
| H3 | Refresh-token family comment is stale | Comment fix, no column | Comment/docs |
| H4 | Retention cleanup has no index | Index on `refresh_tokens(expires_at)` | Prisma schema |
| M1 | `tokenHash` is `text` with a B-tree unique index | Change to `varchar(64)` unique | Prisma schema + doc sync |
| M2 | `Role.scope` has no enforcement | Named service guards and tests (no schema column) | Service rule + tests |
| M3 | `audit_logs` is missing | New Prisma model + enum + BRIN index + actor invariant | Schema + custom SQL |
| L1 | `MODULES.md` still shows the IR-04 ownership conflict | Documentation update (applied 2026-12-19) | Docs |

Model count after the delta: **14 models + 1 enum** (`UserRole`, `RolePermission`, `UserPermission`, `AuditLog`,
`AuditActorType`). `otp_codes` stays outside this delta: it is an Auth stage table and has no 02.43 finding.

---

## 2. Re-audit of the current draft (read-only)

Checked file: `apps/api/prisma/schema.prisma` at HEAD `e416164`. The file did not change during this task.

| Finding | Evidence in current draft | Status |
|---|---|---|
| C1 | No `UserRole` model. Top comment excludes `user_roles`. `Role` has no platform-assignment relation. | Open |
| C2 | `User.phone String @unique @db.VarChar(20)` applies to every row, including soft-deleted rows. | Open |
| C3 | `RefreshToken` has separate `user` and `session` relations; no composite key with `user_id` and `session_id`. | Open |
| H1 | No `UserPermission` model. Top comment excludes `user_permissions`. | Open |
| H2 | `Company.stir` is nullable unique; no `CHECK` requires STIR for dealers. Comment says the CHECK is unresolved. | Open |
| H3 | `RefreshToken` comment says `UNRESOLVED — DO NOT FREEZE: no family identifier exists`. | Open |
| H4 | `RefreshToken` has indexes on `sessionId` and `userId` only; no index on `expiresAt`. | Open |
| M1 | `RefreshToken.tokenHash String @unique @map("token_hash") @db.Text`. | Open |
| M2 | `CompanyMember.roleId` and `Role.scope` have no scope check. Comment says scope is a service rule only. | Open |
| M3 | No `AuditLog` model or enum. Top comment excludes `audit_logs`. | Open |
| L1 | `docs/backend/MODULES.md` §24 said `AdminModule` owns no entities, while Q-Identity-06 gives it platform grant writes. §3 listed `user_roles` and `user_permissions` under `CompaniesModule` (read-only). | Documentation reconciled 2026-12-19; see §3 L1 |

---

## 3. Proposed delta by finding

### C1 — Add `user_roles` (and the `role_permissions` companion)

**Decision source:** Q-Identity-02 (bootstrap needs a place to grant platform roles), Q-Identity-06
(`AdminModule` writes platform roles), Q-Identity-08 (moderator/dealer conflict needs a platform-role lookup),
Q-Identity-09 (Super Admin 2FA is tied to a Super Admin account). `DATABASE_RULES.md` §7: `user_roles` holds
**platform** roles only; company roles stay on `company_members.role_id`.

**Proposed Prisma delta:**

```prisma
model UserRole {
  id        String    @id @db.Uuid
  userId    String    @map("user_id") @db.Uuid
  roleId    String    @map("role_id") @db.Uuid
  grantedBy String?   @map("granted_by") @db.Uuid
  revokedAt DateTime? @map("revoked_at") @db.Timestamptz
  revokedBy String?   @map("revoked_by") @db.Uuid
  createdAt DateTime  @default(now()) @map("created_at") @db.Timestamptz

  user    User  @relation("UserRoleAssignee", fields: [userId], references: [id], onDelete: Restrict)
  role    Role  @relation(fields: [roleId], references: [id], onDelete: Restrict)
  grantor User? @relation("UserRoleGrantor", fields: [grantedBy], references: [id], onDelete: Restrict)
  revoker User? @relation("UserRoleRevoker", fields: [revokedBy], references: [id], onDelete: Restrict)

  @@index([roleId])
  @@index([userId])
  @@map("user_roles")
}
```

- Columns match `DATA_DICTIONARY.md` (`id`, `user_id`, `role_id`, `granted_by` nullable, `revoked_at`, `revoked_by`,
  `created_at`).
- Add the `Role.userRoles UserRole[]` back-relation and three `User` back-relations with distinct names (assignee,
  grantor, revoker).
- **Revoke lifecycle (R2).** `revokedAt` and `revokedBy` are set together. A row is not hard-deleted; revocation
  keeps provenance and writes an `audit_logs` row in the same transaction. Add a custom SQL CHECK:

```sql
ALTER TABLE user_roles
  ADD CONSTRAINT user_roles_revoke_pair_check
  CHECK ((revoked_at IS NULL) = (revoked_by IS NULL));
```

- **Active-row uniqueness (R2).** Replace the ordinary unique with a custom SQL partial unique index:

```sql
CREATE UNIQUE INDEX user_roles_active_unique
  ON user_roles (user_id, role_id)
  WHERE revoked_at IS NULL;
```

- **Re-grant rule (R2).** A revoked row (`revoked_at IS NOT NULL`) frees the key. A re-grant revokes the old active
  row with an UPDATE (`revoked_at`, `revoked_by`) and inserts a new row in one transaction. The service must not
  reuse the old row. An existing valid active row is returned unchanged (idempotent). Concurrent grant/re-grant
  follows the same unique-conflict/retry rule as `user_permissions` in H1.
- `role_permissions` is not a 02.43 finding code, but permission resolution cannot work without it
  (`AUTHORIZATION.md` §4; `IDENTITY_TENANCY_OWNER_DECISION_PROPOSAL.md` §1). Treat it as a companion delta:

```prisma
model RolePermission {
  roleId       String @map("role_id") @db.Uuid
  permissionId String @map("permission_id") @db.Uuid

  role       Role       @relation(fields: [roleId], references: [id], onDelete: Cascade)
  permission Permission @relation(fields: [permissionId], references: [id], onDelete: Cascade)

  @@id([roleId, permissionId])
  @@map("role_permissions")
}
```

- `onDelete: Cascade` is allowed for `role_permissions` only (`DATABASE_RULES.md` §13; `ENTITY_RELATIONSHIPS.md` §9).
- Scope check is a service rule: a `user_roles` row must point to a role with `scope = 'platform'`
  (`DATABASE_RULES.md` §7). Guard owner is `AdminModule` (see M2). R-09.
- Writer: `AdminModule` for `user_roles` and `user_permissions` (Q-Identity-06). Ownership of the role catalog,
  permission catalog and `role_permissions` matrix stays technical question TD-01; this proposal does not decide it.
  No writer is invented for those tables. R-02, R-14.
- **Bootstrap guard (Q-Identity-02, technical deferral).** The one-time bootstrap guard must not depend on the
  presence or absence of an active Super Admin `user_roles` row. `user_roles` rows are not hard-deleted; revocation
  sets `revoked_at`/`revoked_by` and writes an `audit_logs` row in the same transaction. Whether bootstrap already
  ran is decided only by the durable append-only Q-Identity-02 bootstrap marker. This proposal does not choose the
  marker shape, placement, CLI name, flags or operator identity; those remain technical deferrals recorded in §9.
  R-10.

### C2 — Replace the global phone unique with an active-user partial unique index

**Decision source:** Q-Identity-03: phone numbers may be reused after account deletion; uniqueness applies to active
users; the new account starts empty; old sessions and credentials are revoked.

**Current draft:** `phone String @unique @db.VarChar(20)`.

**Proposed delta:**

1. Remove `@unique` from `User.phone`. Keep `@db.VarChar(20)`.
2. Add a custom SQL partial unique index:

```sql
CREATE UNIQUE INDEX users_phone_active_unique
  ON users (phone)
  WHERE deleted_at IS NULL;
```

- The soft-delete marker is `deleted_at` plus `status = 'deleted'` (`DATABASE_RULES.md` §8). The predicate uses
  `deleted_at IS NULL`. Blocked users still have `deleted_at IS NULL`, so a blocked user's phone stays unique and
  cannot be re-registered to bypass the block.
- Add a custom SQL consistency CHECK so the two soft-delete fields cannot disagree (R-06):

```sql
ALTER TABLE users
  ADD CONSTRAINT users_deleted_at_status_check
  CHECK ((status = 'deleted') = (deleted_at IS NOT NULL));
```

- The delete flow sets `status = 'deleted'` and `deleted_at` in one transaction. A row with `status <> 'deleted'`
  and a non-null `deleted_at`, or with `status = 'deleted'` and a null `deleted_at`, is rejected.
- `DATABASE_RULES.md` §13.1 uses partial predicates for scoped keys. Add this rule there as a documentation sync
  item (done in Task 02.44-R1).
- Login and registration must resolve `phone` to the row with `deleted_at IS NULL`. The service must also:
  verify phone ownership by OTP, create a new empty account, revoke all old sessions/credentials, and never move
  company memberships, roles or permissions to the new account (Q-Identity-03).
- Prisma 7 partial-index support is a Preview feature. Use reviewed custom SQL unless round-trip support is verified
  at the selected patch (TD-03/TD-06).

### C3 — Bind refresh tokens to the session owner with a composite FK

**Decision source:** Technical correction #1 in `IDENTITY_TENANCY_OWNER_DECISION_PROPOSAL.md` §4; Q-Identity-01 defines
the family as `UserSession`. Independent review R-13 accepts this correction.

**Proposed Prisma delta:**

1. On `UserSession`, add `@@unique([id, userId])`.
2. On `RefreshToken`, replace the two separate relations with one composite relation:

```prisma
session UserSession @relation(fields: [sessionId, userId], references: [id, userId], onDelete: Restrict)
```

- Remove `RefreshToken.user User @relation(...)` and `User.refreshTokens RefreshToken[]`. The composite relation
  already carries the user FK through `(session_id, user_id)`. Keeping both relations would create duplicate FKs on
  `user_id`.
- Keep `@@index([userId])` (revoke-all / retention queries filter by `user_id`) and `@@index([sessionId])`.
- Result: a refresh token cannot point to a session owned by another user. The database rejects the insert or update.
- Related technical correction #2 (R-07): `replacedBy` is **required** in this delta, not optional. Make it a nullable
  unique self-FK with `onDelete: SetNull`:

```prisma
replacedBy String?       @map("replaced_by") @db.Uuid
replacedByToken RefreshToken? @relation("RefreshTokenReplacement", fields: [replacedBy], references: [id], onDelete: SetNull)
replacedTokens  RefreshToken[] @relation("RefreshTokenReplacement")

@@unique([replacedBy])
```

- The unique constraint stops a rotation chain from forking. Multiple NULLs remain valid (tokens with no successor).
- `onDelete: SetNull` is **not** a no-block guarantee (R3 correction). Deleting a successor updates the
  predecessor's `replaced_by` column and takes a row lock on that predecessor. The delete can wait if another
  transaction holds the predecessor lock, and it clears a retained predecessor's chain pointer. Cleanup must use the
  chain-atomic protocol in §3 H4; it must not delete individual rows from a partially retained chain.
- Rotation tests must cover fork rejection, chain traversal and chain-atomic cleanup. If chain-wide locking cannot
  be established in implementation, refresh-token cleanup is an implementation blocker (see §3 H4).

### H3 — Update the refresh-token family comment

**Decision source:** Q-Identity-01: one `UserSession` is one refresh-token family. A reuse/replay revokes the whole
session and all its tokens. No `family_id` column is required.

**Proposed delta:** Replace the `RefreshToken` "UNRESOLVED — no family identifier" comment with the approved rule:
family = `UserSession`; reuse revokes `UserSession.revokedAt` and every token of that session; parallel logins stay
separate; no `familyId` column. Also record the Q-Identity-04 retention rule in the same comment block: revoked or
expired rows stay 30 days after the original `expiresAt`, then a bounded idempotent cleanup may remove them.

No column change. Update the stale wording in the file header if it still lists family tracking as unresolved.

### H4 — Add the retention index on `refresh_tokens(expires_at)`

**Decision source:** Q-Identity-04 cleanup rule: revoked or expired rows stay 30 days after their original
`expiresAt`; cleanup is periodic, idempotent and bounded.

**Proposed delta:** Add `@@index([expiresAt])` to `RefreshToken` (index name `refresh_tokens_expires_at_idx`).

The cleanup query filters `expires_at < now() - interval '30 days'` in bounded batches. Indexing `expires_at` serves
that query. A partial predicate cannot use `now()` because it is not immutable. Active tokens are never purged.

- **Correction (R3): `ON DELETE SET NULL` can block cleanup.** `refresh_tokens.replaced_by` is a self-FK from a
  predecessor to its successor. Deleting a successor runs `UPDATE predecessor SET replaced_by = NULL`. That update
  takes a row lock on the predecessor. If another worker, revocation, or rotation holds the predecessor lock, the
  delete waits. If the predecessor is still inside the retention window, the update also erases a chain pointer that
  reuse detection and incident reconstruction need. Separate per-row batches can therefore wait on a locked row and
  can break a retained chain. The earlier "never blocks" claim is withdrawn.
- **Chain-atomic deletion protocol (proposed, not implemented):**
  - A rotation chain is the connected predecessor/successor set of tokens in one `user_session`. A session may
    have separate chains from parallel logins; each chain is handled as one unit.
  - A chain is eligible only when **every row in that chain** satisfies
    `expires_at < now() - interval '30 days'`. Active tokens (`expires_at > now()`) never make a chain eligible and
    are never selected or deleted. A partially eligible chain waits until its last row passes the window, so
    reuse-detection history is preserved for the full window.
  - In one `READ COMMITTED` transaction, the worker selects eligible chain heads ordered by `expires_at, id` with
    `LIMIT N`, re-reads the whole chain, locks **all chain rows `FOR UPDATE`** in ascending `(created_at, id)` order
    (the same order rotation must use), re-checks eligibility and re-checks that no row is active or locked, then
    deletes the chain oldest-first (predecessor before successor). Deleting oldest-first also removes the FK
    reference before the successor delete, so `SET NULL` does not touch a retained predecessor.
  - Use `FOR UPDATE NOWAIT` or a bounded lock timeout. If a lock cannot be taken, skip that chain and try it in a
    later run; do not wait on an unrelated worker. `SKIP LOCKED` may select the head, but it does not protect the
    predecessor update, so chain-wide locking is required.
  - Each transaction is bounded by chain count `N` and a maximum row count. A failed transaction rolls back only
    that batch. Retry a skipped or deadlock-victim chain later with a bounded retry count; do not retry other
    errors. Re-running is idempotent because deleted rows no longer match.
  - The composite FK to `UserSession(id, user_id)` preserves session ownership. The `UserSession` row is never
    deleted.
- Batch size `N`, the per-run cap, lock timeout and retry limit are bounded technical settings chosen in the
  Auth/Operations technical design. Do not run an unbounded delete.
- **Implementation blocker:** chain-wide detection and locking across predecessor/successor rows is unverified and
  needs an implementation design plus concurrency tests. If the team cannot show that every chain is locked and
  deleted atomically, cleanup must not run. Record it as a blocker instead of assuming the FK handles it.

No scheduler or purge code is part of this task; audit-log retention stays separate (Q-06, open).

### H1 — Add `user_permissions`

**Decision source:** Q-Identity-07: only Super Admin grants; every grant has a mandatory `reason` and a mandatory
expiration; expired grants give no access; grant and revoke are audited; self-grant is forbidden. Q-Identity-06:
`AdminModule` writes individual grants. `DATABASE_RULES.md` §7: resolution order is user grant, then role permissions,
then deny; company-scoped grants can never hold a platform-reserved permission.

**Proposed Prisma delta:**

```prisma
model UserPermission {
  id           String    @id @db.Uuid
  userId       String    @map("user_id") @db.Uuid
  permissionId String    @map("permission_id") @db.Uuid
  companyId    String?   @map("company_id") @db.Uuid
  grantedBy    String    @map("granted_by") @db.Uuid
  reason       String    @db.VarChar(255)
  expiresAt    DateTime  @map("expires_at") @db.Timestamptz
  revokedAt    DateTime? @map("revoked_at") @db.Timestamptz
  revokedBy    String?   @map("revoked_by") @db.Uuid
  createdAt    DateTime  @default(now()) @map("created_at") @db.Timestamptz

  user      User       @relation("UserPermissionGrantee", fields: [userId], references: [id], onDelete: Restrict)
  permission Permission @relation(fields: [permissionId], references: [id], onDelete: Restrict)
  company    Company?   @relation(fields: [companyId], references: [id], onDelete: Restrict)
  grantor    User       @relation("UserPermissionGrantor", fields: [grantedBy], references: [id], onDelete: Restrict)
  revoker    User?      @relation("UserPermissionRevoker", fields: [revokedBy], references: [id], onDelete: Restrict)

  @@index([userId])
  @@index([companyId])
  @@map("user_permissions")
}
```

- `expiresAt` is **not nullable** because Q-Identity-07 makes expiration mandatory for every grant. `DATA_DICTIONARY.md`
  is synced in Task 02.44-R1.
- `grantedBy` is `NOT NULL` (dictionary: FK users, admin). `reason` is `NOT NULL`.
- **Revoke lifecycle (R-03).** Add `revokedAt` and `revokedBy` so a grant can be revoked explicitly without deleting
  its audit trail. `revokedAt`/`revokedBy` are set together; add a custom SQL CHECK:

```sql
ALTER TABLE user_permissions
  ADD CONSTRAINT user_permissions_revoke_pair_check
  CHECK ((revoked_at IS NULL) = (revoked_by IS NULL));
```

- **Self-grant prohibition (R-08).** Add a custom SQL CHECK:

```sql
ALTER TABLE user_permissions
  ADD CONSTRAINT user_permissions_no_self_grant
  CHECK (user_id <> granted_by);
```

- Add two custom SQL partial unique indexes that apply to **active** rows only:

```sql
CREATE UNIQUE INDEX user_permissions_global_unique
  ON user_permissions (user_id, permission_id)
  WHERE company_id IS NULL AND revoked_at IS NULL;

CREATE UNIQUE INDEX user_permissions_company_unique
  ON user_permissions (user_id, permission_id, company_id)
  WHERE company_id IS NOT NULL AND revoked_at IS NULL;
```

- **Re-grant and concurrency rule (R-03, R2, R3).** A revoked row frees the unique key, so a later grant inserts
  a new active row. An expired row also gives no access. Lock order is fixed: **membership (if company-scoped) →
  grants**. In one transaction:
  - **Company-scoped grant:** first lock the corresponding active `company_members` row `FOR SHARE`. If no row
    exists or the membership is not `active`, reject the grant. Re-read the membership status after the lock, then
    continue. The removal path takes the same row `FOR UPDATE` first, so the two paths serialize.
  - For the tuple `(user_id, permission_id, company_id)`, lock any existing active `user_permissions` row
    `FOR UPDATE` (if present) and re-read current state:
    - valid active (`revoked_at IS NULL` and `expires_at > now()`): return it without a write (idempotent);
    - expired active (`revoked_at IS NULL` and `expires_at <= now()`): set `revoked_at`/`revoked_by` and insert a
      new active row;
    - no active row: insert a new active row.
  The partial unique indexes are the final defense when concurrent transactions race with no row or with the same
  expired row.
- **`23505` retry rule (R3):** retry **only** when the violated constraint/index name is one of the expected active
  partial unique indexes: `user_permissions_global_unique`, `user_permissions_company_unique`, or
  `user_roles_active_unique` (plus the company-scoped membership lock path). Do not retry a primary-key, foreign-key,
  other unique, validation or CHECK violation. On an expected conflict: roll back the whole transaction, open a fresh
  transaction, re-read current state, and retry at most once. If the expected conflict persists, return a
  deterministic conflict result. Never insert blindly or use stale state. The service must not reuse an expired or
  revoked row. Expiry enforcement uses `expires_at <= now()`; no expiry value is put in an index predicate because
  `now()` is not immutable.
- **Constraint-name exposure (verify during implementation):** PostgreSQL reports `23505` with the constraint/index
  name in the error `constraint` field. Prisma exposes a unique violation as `PrismaClientKnownRequestError`
  `P2002`; `meta.target` may contain the column list or constraint name depending on the Prisma version and the
  `@prisma/adapter-pg` driver error. The implementation must confirm the exact constraint name is readable before
  relying on it. If the name cannot be obtained, do not retry: return a conflict or stop. This is unverified and is
  an implementation check, not a claim.
- **Company-scoped grant versus membership removal (R3):** lock order on both paths is membership → grants. The
  grant path locks `company_members` `FOR SHARE` and re-checks active status. `CompanyMembersModule.remove` locks
  the same membership row `FOR UPDATE`, marks it removed, then calls `AdminModule.revokeCompanyScopedGrants` in the
  same transaction. `READ COMMITTED` assumptions: if removal commits first, the grant re-check sees the removed
  status and rejects; if the grant commits first, removal proceeds and its revoke step removes the new grant.
  Concurrency tests must cover grant vs removal in both orders, inactive/removed membership rejection, and no
  active company-scoped grant after removal.
- **Revoke versus protected write (R2).** A protected transaction locks the active membership row `FOR SHARE` (for
  company-scoped writes), then the relevant `user_permissions` grant row `FOR SHARE`, before authorization and
  mutation. Revocation locks the membership row `FOR UPDATE` first (when membership removal is involved), then
  active grant rows `FOR UPDATE` in ascending id order. Both paths use the same membership → grants order. If
  revocation commits first, the protected write sees the revoked state after it acquires the lock and is denied;
  otherwise the protected write commits before the revocation takes effect. Grant and revoke write their
  `audit_logs` rows in the same transaction.
- Add back-relations on `User` (three named relations: grantee, grantor, revoker), `Permission` and `Company`.
- Writer: `AdminModule` (Q-Identity-06). Guard owner for scope and reserved permissions: `AdminModule`.
- **Membership removal (R-08, R2).** `CompanyMembersModule` owns membership lifecycle. `AdminModule` is the sole
  writer of `user_permissions`. `CompanyMembersModule.remove` opens one database transaction, locks the active
  membership row `FOR UPDATE`, marks the membership removed, then calls the public
  `AdminMembershipGrantCleanup.revokeCompanyScopedGrants(userId, companyId, actorId, tx)` contract (Task 02.48-B3-R1; exported by AdminModule) in the same transaction.
  `AdminModule` locks active company-scoped grant rows `FOR UPDATE` in ascending id order, sets
  `revoked_at`/`revoked_by`, writes `audit_logs` rows through `AuditModule.record` in that transaction, and returns.
  When called with `tx`, `AdminModule` must not start a nested transaction, commit or roll back.
  `CompanyMembersModule` commits once after the call. If the Admin call or audit write fails, the whole transaction
  rolls back: membership stays active and grants stay active. If commit succeeds, both changes become visible
  together. `CompanyMembersModule` never writes `user_permissions` directly. A removed member must not keep an
  active company-scoped grant.
  - **Dependency direction:** `CompanyMembersModule` → `AdminModule` (public service call). `AdminModule` does not
    import `CompanyMembersModule`, so no dependency cycle is added.
  - **Limitation:** a shared transaction context (`tx`) is a required public contract. If the implementation cannot
    pass one database transaction context across module services, stop and report; do not substitute a direct table
    write or a second transaction.
  - **Tests:** atomic success; injected Admin/audit failure rolls back both membership removal and grant
    revocation; grant vs removal race in both orders; removed/inactive membership rejects a new grant; no active
    company-scoped grant remains after removal; global/platform grants and other-company grants stay untouched;
    audit rows are written once; boundary test proves `CompanyMembersModule` never writes `user_permissions`.
- Service rules and tests: only Super Admin grants/revokes; no self-grant; mandatory reason and expiry; expired
  grants give no access; grant and revoke write an `audit_logs` row in the same transaction; a company-scoped grant
  must not hold a reserved permission (`settings:manage`, `role:manage`, `user:manage`, `plan:manage`,
  `analytics:platform`, `audit:read`). The reserved-permission rule is cross-table and stays a service check
  (`AUTHORIZATION.md` §4).

### H2 — Add the dealer STIR CHECK

**Decision source:** Q-Identity-05 conditional approval: Dealer scope is approved (TZ §5.1 requires STIR for dealer
registration). Distributor scope is **open** and stays unresolved. Q-Identity-05 remains open until the
Owner/business answers whether a distributor is a dealer category or a separate company.

**Proposed delta (custom SQL), revised for blank strings (R-12):**

```sql
ALTER TABLE companies
  ADD CONSTRAINT companies_dealer_stir_required
  CHECK (type <> 'dealer' OR (stir IS NOT NULL AND btrim(stir) <> ''));
```

- The blank-string guard rejects empty or whitespace-only STIR values. The same `btrim` rule is enforced by the
  companies service before the migration exists, and input is trimmed on write.
- Keep `Company.stir @unique`. It follows `DATA_DICTIONARY.md` and `DATABASE_RULES.md` §13.1: ordinary PostgreSQL
  UNIQUE allows multiple NULLs, so multiple companies without STIR stay valid. The missing part was the conditional
  requirement, not the unique constraint.
- If the Owner adds distributors to the STIR requirement (Option B), change the predicate to
  `type NOT IN ('dealer', 'distributor') OR (stir IS NOT NULL AND btrim(stir) <> '')`. If all types require STIR
  (Option C), add `stir IS NOT NULL AND btrim(stir) <> ''`. Do not guess now.
- Prisma schema cannot express this single-table CHECK. Apply it as reviewed custom SQL in the migration stage
  (verify Prisma 7 CHECK support at the selected patch). Until the migration exists, the companies service checks
  the same rule in the creating transaction and tests it.
- No change to STIR format or legal validation: none is approved.

### M1 — Change `tokenHash` from `text` to a fixed-size hash column

**Finding:** `tokenHash String @unique @map("token_hash") @db.Text` puts an unbounded `text` column in a B-tree unique
index. PostgreSQL B-tree entries have a size limit. A fixed-size token hash avoids that limit and states the column
shape.

**Proposed delta:** `tokenHash String @unique @map("token_hash") @db.VarChar(64)`.

- `64` is a technical assumption for a SHA-256 hex digest. The documents do not fix the hash algorithm or encoding
  (`AUTHENTICATION.md` §3 only says "hashed in DB"). If the Auth stage selects another encoding (for example
  base64url, 43 characters), adjust the length before Database Freeze. Independent review R-11 accepts this
  assumption.
- Keep `@unique`. Sync `DATA_DICTIONARY.md` and `DATABASE_DESIGN.md` (currently `text UNIQUE`) when the schema delta
  is applied. `DATA_DICTIONARY.md` is synced in Task 02.44-R1.
- Raw refresh tokens are never stored (Q-Identity-04).

### M2 — Enforce `Role.scope` matching

**Finding:** `Role.scope` exists, but nothing stops a platform role from being assigned in `company_members.role_id`
or a company role from being assigned in `user_roles.role_id`.

**Proposed delta:** No Prisma column or index can express a cross-table scope match. Follow the documented rule in
`DATABASE_RULES.md` §7 and technical correction #4. Name the guard owners (R-09):

- **Guard owner for company membership:** `CompanyMembersModule` (`invite`, `accept`, `changeRole`). The assigned
  role must have `scope = 'company'`. Reject any platform role.
- **Guard owner for platform grants:** `AdminModule` (platform role grant and revoke). The assigned role must have
  `scope = 'platform'`. Reject any company role.
- **Read owner:** `CompaniesModule` and the authorization resolution path read `user_roles`, `role_permissions`,
  `user_permissions` and `company_members` without writing them.
- Tests for both denial directions, for the moderator/dealer conflict from Q-Identity-08, for self-grant denial,
  and for reserved permissions on company-scoped grants.
- Optional defense in depth: a reviewed SQL trigger or constraint only if the Owner/DB review asks for it. Do not add
  it in the base delta.
- Gate finding IR-13 stays **open**. This proposal names the guard owners but does not implement or test the guards.

### M3 — Add `audit_logs`

**Decision source:** `DATA_DICTIONARY.md` `audit_logs`; `DATABASE_RULES.md` §8 (append-only, never deleted);
`SECURITY_ARCHITECTURE.md` §9 (redaction); Q-Identity-02 (bootstrap writes an audit row), Q-Identity-07 (grant and
revoke audited in the same transaction), Q-Identity-08 (moderation audit). `MODULES.md` §25: `AuditModule` owns it.

**Proposed Prisma delta:**

```prisma
enum AuditActorType {
  user
  system
}

model AuditLog {
  id          String         @id @db.Uuid
  actorUserId String?        @map("actor_user_id") @db.Uuid
  actorType   AuditActorType @map("actor_type")
  companyId   String?        @map("company_id") @db.Uuid
  action      String         @db.VarChar(80)
  entityType  String         @map("entity_type") @db.VarChar(60)
  entityId    String?        @map("entity_id") @db.Uuid
  before      Json?          @db.JsonB
  after       Json?          @db.JsonB
  ipHash      String?        @map("ip_hash") @db.VarChar(64)
  userAgent   String?        @map("user_agent") @db.VarChar(255)
  requestId   String?        @map("request_id") @db.VarChar(64)
  createdAt   DateTime       @default(now()) @map("created_at") @db.Timestamptz

  actor   User?    @relation("AuditActor", fields: [actorUserId], references: [id], onDelete: Restrict)
  company Company? @relation(fields: [companyId], references: [id], onDelete: Restrict)

  @@index([actorUserId])
  @@index([entityType, entityId])
  @@index([companyId])
  @@map("audit_logs")
}
```

- Columns match `DATA_DICTIONARY.md` `audit_logs`, including `request_id` (RM-29 records the request-id gap; the
  column is already in the dictionary and is included here).
- Add `User.auditLogs AuditLog[] @relation("AuditActor")` and `Company.auditLogs AuditLog[]`.
- `user_agent` and `ip_hash` are kept as documented. `audit_logs` has no `updated_at` and no `deleted_at`; it is
  append-only.
- **Actor type invariant (R-05).** Add a custom SQL CHECK so an actor type always matches the actor id:

```sql
ALTER TABLE audit_logs
  ADD CONSTRAINT audit_logs_actor_type_check
  CHECK ((actor_type = 'user' AND actor_user_id IS NOT NULL)
      OR (actor_type = 'system' AND actor_user_id IS NULL));
```

- Add `@@index([actorUserId])` (R-05) for per-actor audit queries.
- `AuditActorType` values (`user`, `system`) come from `DATA_DICTIONARY.md`. Add the enum to `DATABASE_RULES.md` §9
  (done in Task 02.44-R1).
- Index on `created_at`: `DATABASE_DESIGN.md` §4 requires `audit_logs USING brin (created_at)`. Prisma cannot express
  BRIN. Add custom SQL:

```sql
CREATE INDEX audit_logs_created_at_brin ON audit_logs USING brin (created_at);
```

- **Append-only grants and read path (R-04).** `AuditModule` exposes `record` and `list` (`MODULES.md` §25), and
  `audit:read` gates `list`. A single role with `INSERT`-only access cannot serve `list`. The migration stage must
  split the access path:
  - The application write role gets `INSERT` only on `audit_logs`. No `UPDATE` or `DELETE`.
  - `AuditModule.list` reads through a separate read-only database role/connection with `SELECT` only on
    `audit_logs`. No `UPDATE` or `DELETE`.
  - If the environment uses one database role, that needs a separate Owner/Security decision. It is not assumed here.
  Exact role names and grants belong to the Database role design; the grant plan is blocked by Database Freeze and
  the role design.
- Retention stays **open** under Q-06 (`audit_logs` 5 years is still `[PROPOSED]`). No retention answer is invented.
- `before`/`after` must be redacted before insert (redaction list in `SECURITY_ARCHITECTURE.md` §9). Writer is
  `AuditModule` through `AuditModule.record` in the same transaction (`AUTHORIZATION.md` §8).

### L1 — Align `MODULES.md` with Q-Identity-06

**Finding:** `MODULES.md` §24 said `AdminModule` "Entities: none own; reads across" and the closing line said
"AdminModule orchestrates but does not own data". Q-Identity-06 gives `AdminModule` the platform roles
(`user_roles`) and individual permission grants (`user_permissions`). §3 lists `user_roles` and `user_permissions`
under `CompaniesModule` with read-only access, which is correct, but the writer was not named in the module catalog.
This kept the IR-04 ownership conflict visible.

**Documentation delta applied in Task 02.44-R1 (not a schema change):**

- `MODULES.md` §24 `AdminModule`: entities are `user_roles` and `user_permissions` (write, Q-Identity-06); reads
  across for orchestration; `audit_logs` stays with `AuditModule`.
- `MODULES.md` §3 `CompaniesModule`: `user_roles` and `user_permissions` are explicitly read-only for permission
  resolution.
- `MODULES.md` closing line: `AdminModule` owns the platform grant tables; it does not write other modules' tables.
- Writer ownership of the role catalog, permission catalog and `role_permissions` stays TD-01 open. No owner is
  invented.
- Gate §6.1/IR-04 and §16 are updated so they no longer say `user_permissions` has no writer. IR-04 and IR-13 stay
  open for the other ownership and guard items.

---

## 4. Aggregate schema delta

After approval, a later schema-only implementation task would apply these changes to
`apps/api/prisma/schema.prisma`:

| Item | Change |
|---|---|
| `User` | Remove `@unique` from `phone`; add back-relations for `userRoles` (three names: assignee, grantor, revoker), `userPermissions` (three names: grantee, grantor, revoker), `auditLogs` |
| `UserSession` | Add `@@unique([id, userId])` |
| `RefreshToken` | Replace `user` + `session` relations with composite `session` relation on `[sessionId, userId] → [id, userId]`; make `replacedBy` a required nullable unique self-relation with `onDelete: SetNull`; change `tokenHash` to `@db.VarChar(64)`; add `@@index([expiresAt])`; update family/retention comment |
| `Role` | Add `userRoles`, `rolePermissions` back-relations |
| `Permission` | Add `rolePermissions`, `userPermissions` back-relations |
| `Company` | Add `userPermissions`, `auditLogs` back-relations; STIR CHECK as custom SQL |
| New models | `UserRole` (revoke columns + active partial unique), `RolePermission`, `UserPermission`, `AuditLog` |
| New enum | `AuditActorType { user, system }` |
| Still excluded | `otp_codes` (Auth stage), `regions`, `districts`, `dealer_service_regions` |

Model count after delta: **14 models + 1 enum**. No migrations, seed data, IDs or UUID defaults are added. IDs remain
application-supplied. `@@map` names stay snake_case as documented.

### Custom SQL items for the migration stage

| Item | SQL shape | Blocked by |
|---|---|---|
| Active phone unique (C2) | `UNIQUE (phone) WHERE deleted_at IS NULL` | Database Freeze; verify Prisma 7 partial-index support |
| Users soft-delete consistency (C2, R-06) | `CHECK ((status = 'deleted') = (deleted_at IS NOT NULL))` | Database Freeze |
| `user_permissions` global active unique (H1, R-03) | `UNIQUE (user_id, permission_id) WHERE company_id IS NULL AND revoked_at IS NULL` | Database Freeze; same |
| `user_permissions` company active unique (H1, R-03) | `UNIQUE (user_id, permission_id, company_id) WHERE company_id IS NOT NULL AND revoked_at IS NULL` | Database Freeze; same |
| `user_permissions` revoke pair (H1, R-03) | `CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))` | Database Freeze |
| `user_permissions` no self-grant (H1, R-08) | `CHECK (user_id <> granted_by)` | Database Freeze |
| `user_roles` active unique (C1, R2) | `UNIQUE (user_id, role_id) WHERE revoked_at IS NULL` | Database Freeze |
| `user_roles` revoke pair (C1, R2) | `CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))` | Database Freeze |
| Dealer STIR required (H2, R-12) | `CHECK (type <> 'dealer' OR (stir IS NOT NULL AND btrim(stir) <> ''))` | Q-Identity-05 distributor scope for Option B/C; Database Freeze |
| Audit `actor_type` invariant (M3, R-05) | `CHECK ((actor_type = 'user' AND actor_user_id IS NOT NULL) OR (actor_type = 'system' AND actor_user_id IS NULL))` | Database Freeze |
| Audit `created_at` BRIN (M3) | `USING brin (created_at)` | Database Freeze |
| Audit append-only grants (M3, R-04) | app write role `INSERT` only; separate `SELECT`-only read role for `AuditModule.list` | Database role design; Database Freeze |

Not included here: `company_branches.is_main` partial unique. That is a separate 02.43-unrelated open item
(`UNRESOLVED — DO NOT FREEZE` in the draft and technical correction #7). It stays open.

---

## 5. Preconditions before applying this delta

1. **Owner scope approval is recorded (2026-12-19):** 14 models + 1 enum. This is a schema scope decision only.
   This proposal does not approve Database Freeze or initial migrations.
2. **Q-Identity-05 distributor scope** for H2 Option B/C. The base CHECK covers dealer only; that part can proceed.
3. **TD-01** for the writer of the role catalog, permission catalog and `role_permissions` matrix.
   `user_roles` and `user_permissions` are assigned to `AdminModule` (Q-Identity-06).
4. **Token hash algorithm/encoding** for M1 column length.
5. **Prisma foundation:** `apps/api/prisma.config.ts`, Prisma 7 CLI package, `prisma validate`, generated client
   boundary, then `prisma format`. None exists today.
6. **Database Freeze and migration gates:** IR-03/IR-08/IR-09, Prisma issue #31144 production safety gate (TD-06),
   shadow database, custom SQL replay and verification. Database Freeze is still NO-GO.
7. **Audit role design** for the `INSERT`-only write role and `SELECT`-only read role (R-04).
8. **Q-06 audit retention** stays open and does not block the schema columns but blocks any purge job.
9. **Shared transaction context** for `CompanyMembersModule` → `AdminModule.revokeCompanyScopedGrants` (H1) and the
   chain-atomic cleanup locking/settings (H4). These are implementation contracts, not schema blockers for table shape,
   but the handoff must stop and report if one transaction context cannot cross module services, and cleanup must
   stop and report as an implementation blocker if chain-wide locking cannot be established.

---

## 6. Closure checklist for 02.43 findings

| Finding | Schema closure evidence | Non-schema closure evidence |
|---|---|---|
| C1 | `UserRole` model present with revoke columns and active partial unique; `RolePermission` companion present | Platform-scope guard tests; re-grant/revoke concurrency tests; AdminModule writer; bootstrap marker later (deferred) |
| C2 | `phone` has no global `@unique`; partial index and soft-delete CHECK in migration SQL | OTP + new-empty-account + revoke-old-sessions tests; dictionary §13.1 row |
| C3 | Composite relation present; DB rejects cross-user token insert; `replacedBy` unique and SetNull | Rotation/reuse tests; fork rejection; chain-atomic cleanup tests and chain-wide locking blocker verified |
| H1 | `UserPermission` model present with revoke columns; two active partial unique indexes and two CHECKs in migration SQL | Grant/revoke audit, self-grant denial, expiry/re-grant conflict retry, membership-removal transaction handoff, reserved-permission tests |
| H2 | CHECK present in migration SQL with blank-string guard | Service check and tests before migration; Q-Identity-05 outcome documented |
| H3 | Comment matches Q-Identity-01 and Q-Identity-04 | Doc references checked |
| H4 | `@@index([expiresAt])` present | Cleanup query uses the index; chain-atomic locked batch protocol in §3 H4 (later retention task); chain-wide locking is an implementation blocker until verified |
| M1 | `tokenHash` is `varchar(64)` unique | Dictionary/design doc synced; hash algorithm recorded |
| M2 | No schema change expected | Scope-guard tests for both guard owners; optional trigger decision recorded; IR-13 closed |
| M3 | `AuditLog` + `AuditActorType` present; BRIN, actor CHECK and grant SQL in migration | Append-only role grants and read role; redaction tests; enum added to RULES §9 |
| L1 | N/A | `MODULES.md` and IR-04 references aligned (2026-12-19) |

After closure, a re-audit should check the draft and record a new verdict. Until then, the 02.43 verdict remains
**PASS WITH ISSUES** and the schema findings remain open.

---

## 7. Sources checked

- `apps/api/prisma/schema.prisma` (read-only re-audit; unchanged).
- `hisobot.md` §24.2 (02.43 findings C1–C3, H1–H4, M1–M3, L1) and §20/§21 next steps.
- `OWNER_DECISION_REGISTER.md` §5 `Q-Identity-01`…`Q-Identity-09`; §6 TD-01/TD-03/TD-06; §8.2.
- `IDENTITY_TENANCY_OWNER_DECISION_PROPOSAL.md` §§1–4, §8 (technical corrections #1–#8).
- `docs/database/DATA_DICTIONARY.md`, `DATABASE_DESIGN.md`, `DATABASE_RULES.md` §§7, 8, 9, 13, 13.1,
  `ENTITY_RELATIONSHIPS.md` §§1, 9, 10.
- `docs/backend/AUTHENTICATION.md` §§2–5, 8–9; `AUTHORIZATION.md` §§4, 8; `MODULES.md` §§3, 24, 25.
- `docs/architecture-review/IMPLEMENTATION_READINESS_GATE.md` §6 (IR-04), §12, §15, §16;
  `DATABASE_REVIEW.md` AR-19, AR-08.
- `docs/architecture/SECURITY_ARCHITECTURE.md` §9 (audit redaction, append-only).
- Independent 02.44 review findings R-01…R-14 (2026-12-18).

---

## 8. Independent review finding dispositions

Task 02.44-R2 applied the final R1 audit corrections without changing the approved scope: `UserRole` revocation columns
and active-row uniqueness, membership-removal transaction handoff through the public `AdminModule` revoke operation,
grant/re-grant unique-conflict retry, and transactional refresh-token cleanup batches. Task 02.44-R3 then corrects the
R2 audit conditions: membership lock/recheck before a company-scoped grant, constraint-name-scoped `23505` retry,
chain-atomic refresh-token cleanup, and stale documentation. All dispositions below remain as recorded in R1.

| Review ID | Severity | Disposition | Resolution in this revision |
|---|---|---|---|
| R-01 | CRITICAL | **ADDRESSED** | Owner approved 14 models + 1 enum on 2026-12-19; gate §12/§15 updated; scope recorded here and in `hisobot.md`. |
| R-02 | HIGH | **ADDRESSED** | TD-01 narrowed to catalogs and `role_permissions`; `AdminModule` owns `user_permissions`/`user_roles` writes; gate §6.1/IR-04/§16 reconciled; `MODULES.md` updated. |
| R-03 | HIGH | **ADDRESSED** | `UserPermission` has `revoked_at`/`revoked_by`, a revoke-pair CHECK, active-row partial unique indexes, and an explicit re-grant rule. R3 limits `23505` retry to the named active partial unique indexes, with rollback, fresh re-read and at most one retry. |
| R-04 | HIGH | **ADDRESSED** | Audit write role is `INSERT` only; `AuditModule.list` reads through a separate `SELECT`-only role; single-role case is not assumed and needs an Owner/Security decision. |
| R-05 | MEDIUM | **ADDRESSED** | `audit_logs` actor-type CHECK added; `@@index([actorUserId])` added. |
| R-06 | MEDIUM | **ADDRESSED** | Users soft-delete consistency CHECK added; delete flow sets both fields in one transaction. |
| R-07 | MEDIUM | **ADDRESSED** | `replacedBy` is required in the delta, unique, with `onDelete: SetNull`; R3 withdraws the no-block claim and specifies chain-atomic cleanup, with chain-wide locking marked as an implementation blocker until verified. |
| R-08 | MEDIUM | **ADDRESSED** | Self-grant CHECK added; membership removal calls public `AdminModule.revokeCompanyScopedGrants` in the same transaction, never writes `user_permissions` from `CompanyMembersModule`, and audits the revocation. Failure rolls back both changes. |
| R-09 | MEDIUM | **ADDRESSED** | Guard owners named: `CompanyMembersModule` for company roles, `AdminModule` for platform roles; IR-13 stays open until tests. |
| R-10 | MEDIUM | **ADDRESSED** | Q-Identity-02 bootstrap guard and Q-Identity-09 2FA storage are recorded as explicit technical deferrals in §9; `user_roles` keeps history with `revoked_at`/`revoked_by` and no hard delete; the durable marker, not an active `user_roles` row, decides bootstrap state. |
| R-11 | LOW | **ACCEPTED** | M1 `varchar(64)` assumption preserved; hash algorithm/encoding remains an open technical check. |
| R-12 | LOW | **ADDRESSED** | H2 CHECK now rejects NULL and blank/whitespace STIR with `btrim`; service check matches. |
| R-13 | LOW | **ACCEPTED** | C3 composite FK preserved unchanged as the correct design. |
| R-14 | LOW | **ACCEPTED** | `role_permissions` remains a declared companion delta; its writer stays TD-01 open. |

---

## 9. Explicit technical deferrals

These items are recorded as technical deferrals. They are not owner decisions and not schema changes.

### Q-Identity-02 — first Super Admin bootstrap mechanism

The owner decision (2026-12-14) fixes the channel and rule: a protected one-time CLI bootstrap; no API endpoint and no
plain environment variable path. The following mechanism details are deferred to the Auth/Operations technical
design:

- CLI name, command shape, flags and operator identity/authentication.
- The one-time guard and durable marker that stop a second run.
- Placement of the bootstrap audit row.
- Role-revocation lifecycle for `user_roles`. Requirement fixed by this proposal:re not owner decisions and not schema changes.

### Q-Identity-02 — first Super Admin bootstrap mechanism

The owner decision (2026-12-14) fixes the channel and rule: a protected one-time CLI bootstrap; no API endpoint and no
plain environment variable path. The following mechanism details are deferred to the Auth/Operations technical
design:

- CLI name, command shape, flags and operator identity/authentication.
- The one-time guard and durable marker that stop a second run.
- Placement of the bootstrap audit row.
- Role-revocation lifecycle for `user_roles`. Requirement fixed by this proposal: rows are not hard-deleted;
  revocation sets `revoked_at`/`revoked_by` and writes an audit row in the same transaction; re-grant revokes the old
  row and inserts a new row in one transaction. The bootstrap guard does not rely on an active `user_roles` row; only
  the durable append-only Q-Identity-02 bootstrap marker decides whether bootstrap already ran. The marker shape,
  placement, CLI interface and operator identity remain deferred; this proposal does not implement them.
- No seed rows or CLI are added by this task.

### Q-Identity-09 — Super Admin 2FA factor storage

The owner decision (2026-12-14) requires server-side 2FA for Super Admin accounts in production and a secure,
audited recovery process. The following are deferred to the Auth technical design:

- 2FA method and enrollment flow.
- Factor storage model (method, secret/key fields, recovery codes) and the table/columns that hold it.
- Recovery implementation and audit detail.
- Enforcement point details. Requirement already set: a Super Admin without 2FA must not use Super Admin privileges
  in production.

This schema delta adds **no 2FA columns or tables**. That is an explicit deferral, not an omission.

---

## 10. Unresolved owner decisions (recorded, not answered)

| Decision | Status | Effect on this proposal |
|---|---|---|
| **Q-Identity-05** — distributor STIR scope | **Open.** Dealer scope approved by TZ §5.1; distributor scope is a business answer. | Base H2 CHECK covers dealer only. Option B/C predicates are listed and not chosen. No answer is invented. |
| **Q-06** — audit-log retention / legal matrix | **Open.** `audit_logs` 5 years is still `[PROPOSED]`. | `audit_logs` columns and indexes can be proposed; no retention duration, purge job or cleanup schedule is chosen. No answer is invented. |

---

## 11. What this document does not do

- Does not change `apps/api/prisma/schema.prisma`, any migration, SQL file, code, dependency, container or database.
- Does not create `apps/api/prisma.config.ts`.
- Does not run Prisma CLI, validation, formatting, generation, migration or database checks.
- Does not approve a new owner decision, change any Q-Identity status, or change any gate status.
- Does not resolve Q-Identity-05 distributor scope, TD-01 catalog ownership, Q-06 audit retention, or the token hash
  algorithm.
- Does not add `otp_codes`, `regions`, `districts`, 2FA tables or business modules.
- Does not claim Database Freeze is approved. Database Freeze and Initial Migrations remain **NO-GO**.
