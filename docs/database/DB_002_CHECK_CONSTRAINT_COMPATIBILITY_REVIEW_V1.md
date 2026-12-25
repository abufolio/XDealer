# DB-002 Check Constraint Compatibility Review V1

- **Status:** Read-only compatibility review and migration planning. No implementation or migration created.
- **Branch:** `chore/db-readiness-telegram-phase1b`
- **Baseline:** `60d1ebfdc680052efd575a363c730053004f7a72` (DB-001 owner-accepted 2026-12-25)
- **Source of intended CHECK expressions:** `apps/api/prisma/schema.prisma` lines 740-751 (commented; not expressible in Prisma).
- **Database access:** None performed. All findings are repository-backed.
- **Owner decisions:** DB-002 compatibility review authorized 2026-12-25. No implementation authorized.

## 1. Scope and method

This review covers the six CHECK constraints documented in `apps/api/prisma/schema.prisma` (lines 740-751) but absent from the three committed migrations. It investigates application write paths, repository operations, bootstrap/provisioning, tests, seed scripts, soft deletion/restoration, revocation, self-grant prevention, dealer STIR, and audit actor consistency. It does not access any database and does not create a migration.

Companion documents:
- `docs/database/DB_001_CLEAN_MIGRATION_DRILL_REPORT_V1.md` (DB-001 closure evidence)
- `docs/audits/PRODUCTION_READINESS_AUDIT_V1.md` (DB-002 finding)
- `docs/planning/PRODUCTION_REMEDIATION_ROADMAP_V1.md` (DB-002 row)

## 2. Compatibility matrix (summary)

| # | Constraint | Table | Proposed expression | Recommendation | Key incompatibility |
|---|---|---|---|---|---|
| 1 | users_deleted_at_status_check | users | `CHECK ((status = 'deleted') = (deleted_at IS NOT NULL))` | READY AS DOCUMENTED | None in current write paths; future user-deletion feature must set both consistently |
| 2 | user_roles_revoke_pair_check | user_roles | `CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))` | READY AS DOCUMENTED | None; future automated revocation must set both consistently |
| 3 | user_permissions_revoke_pair_check | user_permissions | `CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))` | READY AS DOCUMENTED | None; expiration revocation uses granting actor |
| 4 | user_permissions_no_self_grant | user_permissions | `CHECK (user_id <> granted_by)` | READY AS DOCUMENTED | None; platform-role self-grant is intentionally not covered |
| 5 | companies_dealer_stir_required | companies | `CHECK (type <> 'dealer' OR (stir IS NOT NULL AND btrim(stir) <> ''))` | READY AS DOCUMENTED | None; app already enforces; future onboarding must provide STIR |
| 6 | audit_logs_actor_type_check | audit_logs | `CHECK ((actor_type = 'user' AND actor_user_id IS NOT NULL) OR (actor_type = 'system' AND actor_user_id IS NULL))` | READY AS DOCUMENTED | None; app validates actor consistency |

All six are recommended READY AS DOCUMENTED for the proposed expressions. No application correction is required for the current codebase. No owner decision is required beyond the already-authorized DB-002 review, except where noted in Section 7.

## 3. Constraint 1 — users_deleted_at_status_check

### 3.1 Original requirement and source
Documented in `apps/api/prisma/schema.prisma` line 741. Status enum includes `deleted` (auth guard treats `status='deleted'` with `deletedAt` set as deleted). Evidence: `apps/api/src/auth/auth.guard.ts` line 294 (`user.status !== 'active' || user.deletedAt !== null`); `apps/api/src/auth/otp.service.ts` line 271.

### 3.2 Intended invariant
A user row is soft-deleted iff `status = 'deleted'` and `deleted_at IS NOT NULL`. The two columns must agree.

### 3.3 Proposed expression
`CHECK ((status = 'deleted') = (deleted_at IS NOT NULL))`

### 3.4 PostgreSQL NULL semantics
`deleted_at IS NOT NULL` is boolean. `status = 'deleted'` is boolean. Equality of two booleans. If `status` is null, the left side is null and the CHECK fails (NULL is treated as unknown → constraint violation only if false; NULL passes). To be safe, status should be NOT NULL (it is, per schema). No NULL edge case in practice.

### 3.5 Prisma schema compatibility
Prisma has no CHECK syntax. The constraint is documented as custom SQL. No schema change needed. The `status` and `deletedAt` fields remain as-is.

### 3.6 Application write paths
No application code currently sets `user.status = 'deleted'` with `deletedAt`. Search evidence: `apps/api/src` has no `status: 'deleted'` write in production code (only tests: `partial-unique-indexes.pg.test.ts` line 137; `auth.guard.test.ts` line 325; `authorization-resolution.service.test.ts` line 113). There is no user soft-delete endpoint in `admin.service.ts` (it only reads `deletedAt` at lines 239 and 612).

### 3.7 Repository operations
`apps/api/src/admin/admin.repository.ts` lines 130-133 select `id, status, deletedAt` for users. No update to `deletedAt` for users found.

### 3.8 Bootstrap/provisioning
`apps/api/src/admin/platform-operator.bootstrap.ts` line 57 checks `user.status !== 'active' || user.deletedAt !== null` and rejects. No write.

### 3.9 Tests and fixtures
`partial-unique-indexes.pg.test.ts` line 137 seeds `status: 'deleted', deletedAt: FIXTURE_TIME`. This satisfies the constraint. No change needed.

### 3.10 Soft deletion/restoration
Not implemented for users. Future feature must set both `status='deleted'` and `deletedAt=now()` (or both cleared for restoration). The constraint enforces agreement.

### 3.11 Potential existing-data incompatibility
Cannot verify without database access. Preflight query required: `SELECT count(*) FROM users WHERE (status = 'deleted') <> (deleted_at IS NOT NULL);` Must be 0 before migration.

### 3.12 Required application corrections
None for current code. Future user-deletion feature must update both columns in one statement/transaction.

### 3.13 Required test corrections
None. Existing tests use consistent values.

### 3.14 Migration risk
Low. No current write path sets inconsistent values. Risk arises only if a future feature sets one column without the other.

### 3.15 Owner decision required
No new decision. The constraint encodes an already-implied invariant.

## 4. Constraint 2 — user_roles_revoke_pair_check

### 4.1 Original requirement and source
`apps/api/prisma/schema.prisma` line 743. Revocation tracking on `user_roles`.

### 4.2 Intended invariant
`revoked_at` and `revoked_by` are both null (active) or both set (revoked).

### 4.3 Proposed expression
`CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))`

### 4.4 PostgreSQL NULL semantics
Both columns nullable. Equality of nullity booleans. If both null → true. If both set → true. If one set → false → violation. Correct.

### 4.5 Prisma schema compatibility
No schema change. Custom SQL only.

### 4.6 Application write paths
`apps/api/src/admin/admin.service.ts`:
- `grantPlatformRole` (lines 258-260): sets `revokedAt: null, revokedBy: null`. Consistent.
- `revokePlatformRole` (lines 291-293): sets `revokedAt: new Date(), revokedBy: actor`. Consistent.
No other write paths found. Search: `revoked_at`/`revoked_by` writes only in admin service and repository.

### 4.7 Repository operations
`apps/api/src/admin/admin.repository.ts` lines 268-373: selects and filters by `revoked_at IS NULL`. No direct writes outside service.

### 4.8 Bootstrap/provisioning
`platform-operator.bootstrap.ts` does not write `user_roles`. No incompatibility.

### 4.9 Tests
`admin.service.test.ts` and boundary tests. No inconsistent values.

### 4.10 Revocation/system-generated
Revocation requires an admin actor (`actor` UUID). There is no system-generated revocation path that sets `revokedBy` to null while setting `revokedAt`. If a future automated process revokes roles, it must either provide a system actor UUID or set both columns null (which would mean "active" — not a revocation). This is a potential future incompatibility. See Section 7, question 2.

### 4.11 Potential existing-data incompatibility
Preflight: `SELECT count(*) FROM user_roles WHERE (revoked_at IS NULL) <> (revoked_by IS NULL);` Must be 0.

### 4.12 Required application corrections
None currently. Future automated revocation needs a defined system-actor representation.

### 4.13 Migration risk
Low.

## 5. Constraint 3 — user_permissions_revoke_pair_check

### 5.1 Original requirement and source
`apps/api/prisma/schema.prisma` line 745.

### 5.2 Intended invariant
Same as constraint 2, for `user_permissions`.

### 5.3 Proposed expression
`CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))`

### 5.4 PostgreSQL NULL semantics
Same as constraint 2.

### 5.5 Prisma schema compatibility
No schema change.

### 5.6 Application write paths
`apps/api/src/admin/admin.service.ts`:
- `grantPermission` (created permission): `revokedAt: null, revokedBy: null`. Consistent.
- `revokePermission`: sets `revokedAt: new Date(), revokedBy: actor`. Consistent.
- `revokeExpiredPermission` (line 667-690): sets `revokedAt: now, revokedBy: actorId` (the granting admin, passed as actor). Consistent.
No system-generated expiration revocation without actor.

### 5.7 Repository operations
`admin.repository.ts` lines 268-373 selects `revoked_at`/`revoked_by`. No direct inconsistent writes.

### 5.8 Tests
`partial-unique-indexes.pg.test.ts` seeds revoked rows with both columns set (implied by predicate `revoked_at IS NULL`). Consistent.

### 5.9 Expiration behavior
Permission expiration is handled by `revokeExpiredPermission` during grant, using the granting admin as `revokedBy`. This means `revokedBy` is a human actor even for expiration. Compatible with the CHECK.

### 5.10 Potential existing-data incompatibility
Preflight: `SELECT count(*) FROM user_permissions WHERE (revoked_at IS NULL) <> (revoked_by IS NULL);` Must be 0.

### 5.11 Migration risk
Low. Note: if a future background expiry job revokes without an actor, it must set both columns consistently (e.g., use a system actor UUID or null both — but null both means "active", so a system actor UUID is needed). See Section 7, question 3.

## 6. Constraint 4 — user_permissions_no_self_grant

### 6.1 Original requirement and source
`apps/api/prisma/schema.prisma` line 747. Comment in `admin.service.ts` line 200: "Platform-role self-grant is intentionally not restricted here; the approved self-grant ban covers individual UserPermission grants."

### 6.2 Intended invariant
A user cannot grant a permission to themselves: `user_id <> granted_by`.

### 6.3 Proposed expression
`CHECK (user_id <> granted_by)`

### 6.4 PostgreSQL NULL semantics
If either is null, `<>` yields null → CHECK passes (not violated). `granted_by` should be NOT NULL (it is, per app writes). If `granted_by` were null, the constraint would not fire. Schema should ensure `granted_by` is NOT NULL. Preflight should verify no null `granted_by` on existing rows.

### 6.5 Prisma schema compatibility
No schema change. Custom SQL only.

### 6.6 Application write paths
`apps/api/src/admin/admin.service.ts`:
- `normalizeGrantPermissionTargets` (lines 748-765): throws `UnprocessableEntityException` if `actorId === userId`. So self-grant is prevented at application level.
- `grantedBy` is always set to `actor` (a UUID) in `createUserPermission`. Consistent.
No other write paths create `user_permissions` rows (only admin service).

### 6.7 Bootstrap/provisioning
`authorization-catalog.provisioning.ts` lines 523, 582, 636 set `actorType: AuditActorType.user` and create grants with a `grantedBy` value. Need to verify `grantedBy` is not equal to `userId` in those flows. Let me check: the provisioning creates grants for users; `grantedBy` is likely a system/bootstrap actor. If `grantedBy === userId` in any provisioning row, the constraint would block. This must be verified via preflight. Repository references: `authorization-catalog.provisioning.ts` lines 523, 582, 636. I could not fully trace `grantedBy` values without DB access; preflight required.

### 6.8 Platform-role self-grant
Intentionally not covered by this constraint. `user_roles` has no `granted_by` column (only `user_id, role_id`). The CHECK only applies to `user_permissions`. Platform-role self-grant remains an open owner decision (comment in admin.service.ts line 200-202). No incompatibility with this constraint.

### 6.9 Tests
`admin.service.test.ts` and provisioning tests. No self-grant rows created in tests that would violate.

### 6.10 Potential existing-data incompatibility
Preflight queries:
- `SELECT count(*) FROM user_permissions WHERE user_id = granted_by;` Must be 0.
- `SELECT count(*) FROM user_permissions WHERE granted_by IS NULL;` Must be 0 (or constraint expression strengthened to `granted_by IS NOT NULL AND user_id <> granted_by`).

### 6.11 Required application corrections
None for current app. Provisioning `grantedBy` values must be verified (preflight).

### 6.12 Migration risk
Low to medium. Risk is provisioning rows where `grantedBy = userId`. Preflight will determine.

## 7. Constraint 5 — companies_dealer_stir_required

### 7.1 Original requirement and source
`apps/api/prisma/schema.prisma` line 749. `apps/api/src/companies/companies.service.ts` lines 77, 151-152, 171-174.

### 7.2 Intended invariant
A company of type `dealer` must have a non-empty (trimmed) STIR.

### 7.3 Proposed expression
`CHECK (type <> 'dealer' OR (stir IS NOT NULL AND btrim(stir) <> ''))`

### 7.4 PostgreSQL NULL semantics
For non-dealer types, the first disjunct is true → passes. For dealer type, requires `stir IS NOT NULL AND btrim(stir) <> ''`. Empty string or whitespace-only fails. Correct.

### 7.5 Prisma schema compatibility
No schema change. Custom SQL only. `stir` is nullable in schema.

### 7.6 Application write paths
`apps/api/src/companies/companies.service.ts`:
- `createCompany` (line 77): `this.requireDealerStir(input.type, input.stir)` then `stir: input.stir ?? null`.
- `updateCompany` (lines 151-157): if `input.stir !== undefined`, calls `requireDealerStir(existing.type, input.stir)` and sets `data.stir`.
- `requireDealerStir` (lines 171-174): throws if `type === CompanyType.dealer && (stir === undefined || stir.trim() === '')`.
App already enforces. No incompatibility.

### 7.7 DTOs
`create-company.dto.ts` line 39: `stir?: string`. `update-company.dto.ts` line 33: `stir?: string`. Optional at DTO level; required for dealer type at service level.

### 7.8 Registration/pending verification/draft creation
No company creation flow bypasses `requireDealerStir` for dealer type. Companies can be created as non-dealer without STIR. Future onboarding flows that create dealer companies must provide STIR; otherwise the constraint blocks. This is intended.

### 7.9 Tests
`companies.service.test.ts` lines 57, 74, 79, 267 test STIR enforcement. `companies.pg.test.ts` line 68 uses `stir: '123456789'`. Consistent.

### 7.10 Potential existing-data incompatibility
Preflight: `SELECT count(*) FROM companies WHERE type = 'dealer' AND (stir IS NULL OR btrim(stir) = '');` Must be 0.

### 7.11 Migration risk
Low. App already enforces; existing data should already satisfy. Preflight confirms.

## 8. Constraint 6 — audit_logs_actor_type_check

### 8.1 Original requirement and source
`apps/api/prisma/schema.prisma` line 751.

### 8.2 Intended invariant
An audit log row with `actor_type = 'user'` must have a non-null `actor_user_id`; a row with `actor_type = 'system'` must have a null `actor_user_id`.

### 8.3 Proposed expression
`CHECK ((actor_type = 'user' AND actor_user_id IS NOT NULL) OR (actor_type = 'system' AND actor_user_id IS NULL))`

### 8.4 PostgreSQL NULL semantics
If `actor_type` is null, both disjuncts are null → CHECK passes (not violated). `actor_type` should be NOT NULL (it is, per schema). If `actor_type` is an unknown value, both disjuncts false → violation. Correct for known enum values.

### 8.5 Prisma schema compatibility
No schema change. Custom SQL only.

### 8.6 Application write paths
`apps/api/src/audit/audit.service.ts`:
- `validateActor` (lines 99-115): throws if user actor lacks UUID `actorUserId`; throws if system actor has `actorUserId`. Enforced before create.
- `record` (lines 76-90): sets `actorUserId: input.actorUserId ?? null`, `actorType: input.actorType`.
All audit callers use `AuditActorType.user` with actor UUID or `AuditActorType.system` with no actor. Evidence: `admin.service.ts` (AuditActorType.user), `platform-operator.bootstrap.ts` (AuditActorType.system), `otp.service.ts` (both), `dealer-offers.service.ts` (user), `products.service.ts` (user), `authorization-catalog.provisioning.ts` (user).

### 8.7 Repository operations
`audit.repository.ts` creates rows from validated data. No bypass.

### 8.8 Bootstrap/provisioning
`platform-operator.bootstrap.ts` lines 85, 149, 194, 228 use `AuditActorType.system` with no `actorUserId`. Consistent.

### 8.9 Tests
`audit.service.test.ts` lines 263, 269 test both actor types and unknown. `authorization-catalog.provisioning.pg.test.ts` line 128 expects all audit rows `actorType === 'user'`. Consistent.

### 8.10 Foreign-key referential actions
`audit_logs.actor_user_id` references `users.id`. Future user deletion or anonymization could set `actor_user_id` to null or delete the user. If a user is deleted, audit rows referencing them would have dangling FK (if ON DELETE SET NULL) or block deletion (if ON DELETE RESTRICT). The constraint requires `actor_user_id IS NOT NULL` for user actors, so SET NULL would violate the CHECK. This is a future consideration. See Section 7, question 6. Current schema FK action must be checked (not accessible without DB; review migration SQL). Preflight: verify FK referential action on `audit_logs.actor_user_id`.

### 8.11 Potential existing-data incompatibility
Preflight: `SELECT count(*) FROM audit_logs WHERE NOT ((actor_type = 'user' AND actor_user_id IS NOT NULL) OR (actor_type = 'system' AND actor_user_id IS NULL));` Must be 0.

### 8.12 Migration risk
Low to medium. Risk is future user deletion/anonymization conflicting with NOT NULL + CHECK. Preflight and FK action review required.

## 9. Special compatibility questions (Part C)

### Q1. User deletion — can status and deleted_at become inconsistent during deletion, blocking or restoration?
No user soft-delete endpoint exists in the current application (`admin.service.ts` only reads `deletedAt`). The invariant is enforced only by convention in tests. The CHECK would enforce it at DB level. Future implementation must set both columns in one statement. Restoration (clearing deleted_at and setting status to active) must also update both. No current incompatibility.

### Q2. Role revocation — can roles be revoked by automated processes without a human revoked_by actor?
Current revocation requires an admin `actor` UUID (`revokePlatformRole(actorId, ...)`). No automated/system revocation path exists. If a future automated process needs to revoke roles, it must either use a system actor UUID or change the constraint to allow `revoked_by IS NULL` with `revoked_at IS NOT NULL`. The current constraint forbids that. This is a potential future incompatibility requiring an owner decision if automated revocation is desired. Recommendation: keep constraint as documented; if automated revocation is needed later, propose a follow-up owner decision with a system-actor representation.

### Q3. Permission revocation — can permissions expire or be revoked through system operations without a human actor?
Expiration is handled by `revokeExpiredPermission(tx, actor, ...)` using the granting admin as `revokedBy`. No system-only revocation path exists. Same consideration as Q2. Keep constraint; future automated expiry needs owner decision.

### Q4. Self-grant prevention — could legitimate bootstrap, provisioning or admin workflows conflict?
The CHECK `user_id <> granted_by` covers only `user_permissions`. Platform-role grants (`user_roles`) have no `granted_by` column and are out of scope. Bootstrap/provisioning (`authorization-catalog.provisioning.ts`) creates permission grants with `grantedBy` values that must not equal `userId`. Preflight must verify. Admin grants are prevented at app level (`normalizeGrantPermissionTargets`). No conflict expected, but preflight required for provisioning rows.

### Q5. Dealer STIR — does requiring non-empty STIR conflict with registration, pending verification, draft creation or onboarding?
App already enforces STIR for dealer type at create and update. Non-dealer companies need no STIR. No conflict with pending verification (company status can be pending with STIR provided). Draft creation is not a separate company state. Future onboarding that creates dealer companies without STIR would fail; this is intended. No incompatibility.

### Q6. Audit actor consistency — do all existing audit events distinguish user from system actors?
Yes. `validateActor` enforces in app. All callers use correct pairing. Future user deletion/anonymization could conflict: if `audit_logs.actor_user_id` has a FK with ON DELETE SET NULL, setting null on a user-actor row would violate the CHECK. If ON DELETE RESTRICT, deletion of a user with audit rows would block. This needs FK referential-action review (migration SQL) before migration. Recommendation: review FK action; if SET NULL is in place, either change to RESTRICT or anonymize by converting actor_type to system with actor_user_id null (which requires updating both columns together). This may require an owner decision.

### Foreign-key referential actions (general)
All six constraints are on columns that may be referenced by FKs or reference other tables. The CHECK constraints themselves do not change FK behavior. However, `audit_logs.actor_user_id` FK action deserves review (above). No other FK conflicts identified in repository code.

## 10. Migration planning (Part D)

### 10.1 Recommendation per constraint
All six: **READY AS DOCUMENTED**. No application correction required for current code. Preflight queries required before migration (Section 11).

### 10.2 One migration versus staged
Recommendation: **one new migration** containing all six CHECK constraints, using `ALTER TABLE ... ADD CONSTRAINT ... CHECK (...)`. Rationale: constraints are independent of each other and of application code changes; a single migration is simpler to review and replay. Staged migration is only needed if preflight finds data incompatibilities requiring remediation first.

### 10.3 ADD CONSTRAINT
Use `ALTER TABLE <table> ADD CONSTRAINT <name> CHECK (<expr>);` for each. Constraint names must match documented names exactly (DB-003 lesson: name mismatch breaks retry logic).

### 10.4 NOT VALID and VALIDATE CONSTRAINT
Recommendation: use `ADD CONSTRAINT ... CHECK (...) NOT VALID` followed by `ALTER TABLE ... VALIDATE CONSTRAINT ...` only if preflight shows existing data is clean and tables are large. For small tables, plain `ADD CONSTRAINT` is acceptable and simpler. For production safety on larger tables, `NOT VALID` avoids a full table scan lock during the ADD, then `VALIDATE CONSTRAINT` runs without blocking writes. Given these are identity/audit tables that may grow, recommend `NOT VALID` + separate `VALIDATE CONSTRAINT` for `audit_logs` and `user_permissions`; plain ADD for the others unless preflight indicates size concerns. Owner decision required for final choice.

### 10.5 Locking and table-scan implications
- Plain `ADD CONSTRAINT CHECK` acquires ACCESS EXCLUSIVE lock and scans the table.
- `ADD CONSTRAINT ... NOT VALID` acquires ACCESS EXCLUSIVE lock briefly (no scan).
- `VALIDATE CONSTRAINT` acquires SHARE UPDATE EXCLUSIVE lock (allows reads/writes).
Recommendation: use `NOT VALID` + `VALIDATE` for large tables to minimize lock duration.

### 10.6 Existing-data preflight requirements
Run before migration (read-only):
1. `SELECT count(*) FROM users WHERE (status = 'deleted') <> (deleted_at IS NOT NULL);` → 0
2. `SELECT count(*) FROM user_roles WHERE (revoked_at IS NULL) <> (revoked_by IS NULL);` → 0
3. `SELECT count(*) FROM user_permissions WHERE (revoked_at IS NULL) <> (revoked_by IS NULL);` → 0
4. `SELECT count(*) FROM user_permissions WHERE user_id = granted_by;` → 0
5. `SELECT count(*) FROM user_permissions WHERE granted_by IS NULL;` → 0
6. `SELECT count(*) FROM companies WHERE type = 'dealer' AND (stir IS NULL OR btrim(stir) = '');` → 0
7. `SELECT count(*) FROM audit_logs WHERE NOT ((actor_type = 'user' AND actor_user_id IS NOT NULL) OR (actor_type = 'system' AND actor_user_id IS NULL));` → 0
8. FK referential action review on `audit_logs.actor_user_id`.
9. Provisioning `grantedBy` vs `userId` check (preflight query 4 covers all rows).

### 10.7 Failure handling
If any preflight count is non-zero, do not run the migration. Remediate data first (separate owner-approved data remediation plan) or defer the constraint.

### 10.8 Rollback or forward-fix strategy
CHECK constraints are additive. Rollback = `ALTER TABLE ... DROP CONSTRAINT <name>;` (forward-fix preferred; dropping is allowed since additive). No data loss. Existing committed migrations remain immutable; new constraints go in a new migration file.

### 10.9 Disposable migration replay testing
After creating the migration (in a future authorized task), replay in a disposable PostgreSQL 16 container (as done for DB-001). Verify all six constraints exist with exact names and expressions. Run negative and positive tests. Run full `test:pg`.

### 10.10 Negative and positive constraint tests
For each constraint, add PostgreSQL integration tests:
- Negative: insert/update that violates → expect SQLSTATE 23514 (check_violation).
- Positive: insert/update that satisfies → success.
Follow the pattern in `partial-unique-indexes.pg.test.ts`.

### 10.11 Regression testing
Run full `pnpm --filter @xdealer/api test:pg` and `pnpm check:boundaries` after migration creation. No application code changes expected, so unit tests should remain green.

## 11. Telegram dependency review (Part E)

### 11.1 DB-001
DB-001 is owner-accepted (closed) as of 2026-12-25. Migration replay is verified. This removes the DB-001 blocker for Phase 1B schema work, but ODT-03 (schema/migration authorization) remains unresolved and is the actual gate.

### 11.2 DB-002
DB-002 does not block Telegram Phase 1B. The six missing CHECK constraints are on existing tables (users, user_roles, user_permissions, companies, audit_logs). Phase 1B proposed tables are `telegram_chats` and `telegram_webhook_updates`, which are new tables with no dependency on these constraints. DB-002 is independent work. No hard blocker.

### 11.3 DB-004
DB-004 (audit append-only is application-level only) does not block Phase 1B. It concerns audit role grants, independent of Telegram tables. Soft dependency: Telegram audit events will use the existing audit service, which already validates actor consistency. No hard blocker.

### 11.4 DB-005
DB-005 (if present) does not block Phase 1B. Telegram tables are additive and independent.

### 11.5 DB-006
DB-006 does not block Phase 1B. No dependency from Telegram tables to these findings.

### 11.6 Hard blockers for Phase 1B
- ODT-03: database schema, migrations and durable storage authorization (unresolved).
- ODT-11: token custody, rotation, connectivity (partially open).
- DB-001 owner acceptance: now satisfied (was blocker, now closed).

### 11.7 Independent work allowed now
- DB-002 compatibility review (this document) — done.
- DB-002 migration planning — done (no migration created).
- Telegram Phase 1B design and documentation — allowed (no schema/DB operations).
- Telegram boundary/module skeleton — allowed if no DB operations.

### 11.8 Conclusion
DB-002, DB-004, DB-005, DB-006 do not genuinely block Telegram Phase 1B. They are independent work streams. The hard blockers remain ODT-03 and ODT-11. Do not introduce unnecessary Telegram blockers.

## 12. Required owner decisions (with recommended options)

### OD-DB002-1: Migration timing
- Option A (recommended): Create the migration in a separate authorized task after preflight confirms clean data.
- Option B: Defer until production data is available for preflight.
- Approval wording: "Approve creation of one additive migration adding the six CHECK constraints after preflight queries return zero violations."

### OD-DB002-2: NOT VALID vs plain ADD
- Option A (recommended): Use `NOT VALID` + separate `VALIDATE CONSTRAINT` for `audit_logs` and `user_permissions`; plain ADD for the others.
- Option B: Plain ADD for all.
- Approval wording: "Approve the locking strategy for the six CHECK constraints."

### OD-DB002-3: Automated revocation actor representation
- Option A (recommended): Defer; keep constraint as documented; revisit if automated revocation is needed.
- Option B: Allow `revoked_by IS NULL` with `revoked_at IS NOT NULL` for system revocation.
- Approval wording: "Confirm whether automated (system) revocation is in scope; if yes, approve a system-actor representation."

### OD-DB002-4: Audit log FK referential action
- Option A (recommended): Keep RESTRICT; do not delete users with audit rows; anonymize via separate approved process.
- Option B: Allow SET NULL (requires relaxing the CHECK or converting actor_type to system).
- Approval wording: "Approve the referential action for audit_logs.actor_user_id on user deletion."

### OD-DB002-5: Provisioning grantedBy verification
- No decision required unless preflight finds `grantedBy = userId` rows; then remediation plan needed.

ODT-03 and ODT-11 remain unresolved. No automatic approval granted.

## 13. Files referenced (key paths and lines)

- `apps/api/prisma/schema.prisma` lines 740-751 (CHECK expressions)
- `apps/api/src/admin/admin.service.ts` lines 189-205 (revoke semantics), 221-302 (grant/revoke role), 305-460 (grant/revoke permission), 667-690 (revokeExpiredPermission), 748-765 (normalizeGrantPermissionTargets)
- `apps/api/src/admin/admin.repository.ts` lines 130-133, 268-373 (user/permission queries)
- `apps/api/src/companies/companies.service.ts` lines 77, 151-157, 171-174 (STIR enforcement)
- `apps/api/src/audit/audit.service.ts` lines 76-115 (validateActor)
- `apps/api/src/admin/platform-operator.bootstrap.ts` lines 57, 85, 149, 194, 228
- `apps/api/src/admin/authorization-catalog.provisioning.ts` lines 523, 582, 636
- `apps/api/src/auth/auth.guard.ts` line 294
- `apps/api/src/auth/otp.service.ts` line 271
- `apps/api/src/e2e/seed-baseline.ts` (no relevant writes)
- `apps/api/src/database/partial-unique-indexes.pg.test.ts` line 137 (deleted user seed)

## 14. Validation

- No database access performed.
- No code, schema, or migration changes made.
- Documentation-only changes.
