# DB-002 Check Constraint Compatibility Review V1

- **Status:** CLOSED — OWNER-ACCEPTED 2026-12-26. Compatibility review, fixture remediation, and migration implementation complete. Migration `20261226120000_add_identity_company_audit_check_constraints` created and verified in isolated disposable PostgreSQL 16 databases (clean replay, populated upgrade, invalid-data preflight): 13 files, 144 PostgreSQL tests passed. CI migration replay Variant B accepted. Existing database data compatibility remains UNKNOWN until target preflight. Database Freeze remains NO-GO. See `DB_002_CHECK_CONSTRAINT_IMPLEMENTATION_REPORT_V1.md`.
- **Branch:** `chore/db-readiness-telegram-phase1b`
- **Baseline (reviewed HEAD):** `af12a49a6c029c99537d8922f3fb3cdb36421659` (DB-001 owner-accepted 2026-12-25). Git state verified 2026-12-25: origin/main advanced from `60d1ebf` to `af12a49` by fast-forward push of the two documentation commits; no merge commit. The local `main` branch remains at `60d1ebf` (behind 2). The previous report's "no merge to main" statement is no longer accurate for the remote: origin/main now contains `6d46313` and `af12a49`. This correction branch is created from the verified baseline `af12a49`.
- **Source of intended CHECK expressions:** `apps/api/prisma/schema.prisma` lines 740-751 (commented; not expressible in Prisma).
- **Database access:** None performed. All findings are repository-backed.
- **Owner decisions:** DB-002 compatibility review authorized 2026-12-25. Implementation, CI Variant B, and DB-002 closure accepted 2026-12-26 (OD-DB002-1 to OD-DB002-6 resolved as recorded in the implementation report).

## 1. Scope and method

This review covers the six CHECK constraints documented in `apps/api/prisma/schema.prisma` (lines 740-751) but absent from the three committed migrations. It investigates application write paths, repository operations, bootstrap/provisioning, tests, seed scripts, soft deletion/restoration, revocation, self-grant prevention, dealer STIR, and audit actor consistency. It does not access any database and does not create a migration.

Companion documents:
- `docs/database/DB_001_CLEAN_MIGRATION_DRILL_REPORT_V1.md` (DB-001 closure evidence)
- `docs/audits/PRODUCTION_READINESS_AUDIT_V1.md` (DB-002 finding)
- `docs/planning/PRODUCTION_REMEDIATION_ROADMAP_V1.md` (DB-002 row)

## 2. Compatibility matrix (summary)

Statuses below are split by evidence type. "Static" means code review only. "DB-verified" means confirmed in the DB-001 disposable drill (constraint existence only; data compatibility was not checked against a real database).

| # | Constraint | Table | Proposed expression | Business invariant | App write paths | PG integration fixtures | Unit-test fixtures | E2E/seed data | Existing DB data | Migration readiness |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | users_deleted_at_status_check | users | `CHECK ((status = 'deleted') = (deleted_at IS NOT NULL))` | Compatible | Compatible | Corrected (fixture fixed 2026-12-26) | Compatible (mocked inconsistent data is intentional) | Compatible | Unknown (preflight required) | Implemented in migration 20261226120000; deployment pending preflight + owner acceptance |
| 2 | user_roles_revoke_pair_check | user_roles | `CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))` | Compatible | Compatible | Compatible | Compatible | Compatible | Unknown (preflight required) | Implemented in migration 20261226120000; deployment pending preflight + owner acceptance |
| 3 | user_permissions_revoke_pair_check | user_permissions | `CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))` | Compatible | Compatible | Compatible | Compatible | Compatible | Unknown (preflight required) | Implemented in migration 20261226120000; deployment pending preflight + owner acceptance |
| 4 | user_permissions_no_self_grant | user_permissions | `CHECK (user_id <> granted_by)` | Compatible | Compatible | Compatible | Compatible | Compatible | Unknown (preflight required) | Implemented in migration 20261226120000; deployment pending preflight + owner acceptance |
| 5 | companies_dealer_stir_required | companies | `CHECK (type <> 'dealer' OR (stir IS NOT NULL AND btrim(stir, E' \t\n\r\f\x0B\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF') <> ''))` (OD-DB002-6) | Compatible | Compatible | Corrected (20 fixtures fixed 2026-12-26) | Compatible (mocked) | Compatible (E2E uses uniqueStir) | Unknown (preflight required) | Implemented in migration 20261226120000; deployment pending preflight + owner acceptance |
| 6 | audit_logs_actor_type_check | audit_logs | `CHECK ((actor_type = 'user' AND actor_user_id IS NOT NULL) OR (actor_type = 'system' AND actor_user_id IS NULL))` | Compatible | Compatible | Compatible | Compatible | Compatible | Unknown (preflight required) | Implemented in migration 20261226120000; deployment pending preflight + owner acceptance |

Key corrections (from independent review, verified against source):
- Constraint 1 fixture was incompatible: one PostgreSQL integration fixture (`platform-operator.bootstrap.pg.test.ts` line 86) inserted `status='active'` with `deletedAt` set. It was corrected on 2026-12-26 (see Section 3 and the fixture remediation execution record).
- Constraint 5 had 20 incompatible dealer company fixtures without STIR. All 20 were corrected on 2026-12-26 (see Section 7 and the fixture remediation execution record).
- Fixture remediation status (2026-12-26): fixture compatibility for constraints 1 and 5 was corrected. Migration implementation (2026-12-26): all six CHECK constraints were added in migration `20261226120000_add_identity_company_audit_check_constraints` and verified in isolated disposable PostgreSQL 16 databases (13 files, 144 tests including 14 new constraint tests). Existing database data compatibility remains unknown until target preflight. Deployment and final DB-002 owner acceptance remain separate.
- No application code correction is required for any of the six constraints. Fixture corrections are required for constraints 1 and 5 before migration.
- Existing-database compatibility is unknown for all six until preflight queries run (read-only). No database was accessed in this review.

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
`partial-unique-indexes.pg.test.ts` line 137 seeds `status: 'deleted', deletedAt: FIXTURE_TIME`. This satisfies the constraint. No change needed there.

Independent review finding (verified): `apps/api/src/admin/platform-operator.bootstrap.pg.test.ts` line 86 calls `insertUser('active', true)`. The helper (lines 49-56) sets `status: 'active'` and `deletedAt: new Date()`. This row violates `users_deleted_at_status_check` (status is not 'deleted' but deleted_at is set). The INSERT would fail after the constraint is added. The test's stated intent is "rejects inactive, deleted, and missing users"; the deleted case must use a consistent deleted user.

Smallest fixture correction preserving intent: change the helper type to `'active' | 'blocked' | 'deleted'` and call `insertUser('deleted', true)`. Do not modify the unit-test mock at `platform-operator.bootstrap.test.ts` line 109, which intentionally keeps inconsistent mocked data (`status: 'active'`, `deletedAt: new Date()`) to exercise defensive rejection of inconsistent data. That mock does not touch the database and must remain as defensive coverage.

### 3.10 Soft deletion/restoration
Not implemented for users. Future feature must set both `status='deleted'` and `deletedAt=now()` (or both cleared for restoration). The constraint enforces agreement.

### 3.11 Potential existing-data incompatibility
Cannot verify without database access. Preflight query required: `SELECT count(*) FROM users WHERE (status = 'deleted') <> (deleted_at IS NOT NULL);` Must be 0 before migration.

### 3.12 Required application corrections
None for current code. Future user-deletion feature must update both columns in one statement/transaction.

### 3.13 Required test corrections
One PostgreSQL integration fixture must be corrected before the migration: `platform-operator.bootstrap.pg.test.ts` line 86 (`insertUser('active', true)` → `insertUser('deleted', true)` with helper type widened). Unit-test mocks remain unchanged (defensive coverage). See the fixture remediation plan.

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

### 7.9 Tests (corrected)
`companies.service.test.ts` lines 57, 74, 79, 267 test STIR enforcement. `companies.pg.test.ts` line 68 uses `stir: '123456789'`. Consistent.

Independent review finding (verified): 20 PostgreSQL integration fixtures create dealer companies without a STIR. Each violates `companies_dealer_stir_required` on INSERT (NOT VALID still enforces new writes). Exact inventory:

1. apps/api/src/admin/company-verification.pg.test.ts line 113 - DEALER_PENDING (createMany).
2. apps/api/src/admin/company-verification.pg.test.ts line 226 - DEALER_PENDING (rollback test, create).
3. apps/api/src/database/partial-unique-indexes.pg.test.ts line 193 - "Dealer Co" (create).
4. apps/api/src/database/partial-unique-indexes.pg.test.ts line 252 - "Dealer Co" (create).
5. apps/api/src/store-search/store-search.pg.test.ts line 137 - DEALER_A.
6. apps/api/src/store-search/store-search.pg.test.ts line 145 - DEALER_B.
7. apps/api/src/store-search/store-search.pg.test.ts line 153 - DEALER_REGION_B.
8. apps/api/src/store-search/store-search.pg.test.ts line 161 - DEALER_UNVERIFIED.
9. apps/api/src/store-search/store-search.pg.test.ts line 169 - DEALER_SUSPENDED.
10. apps/api/src/store-search/store-search.pg.test.ts line 177 - DEALER_DELETED.
11. apps/api/src/store-search/store-search.pg.test.ts line 186 - DEALER_NO_PROFILE.
12. apps/api/src/store-search/store-search.pg.test.ts line 194 - DEALER_USER_COMPANY.
13. apps/api/src/contact-events/contact-events.pg.test.ts line 149 - DEALER_A.
14. apps/api/src/contact-events/contact-events.pg.test.ts line 157 - DEALER_REGION_B.
15. apps/api/src/contact-events/contact-events.pg.test.ts line 165 - DEALER_UNVERIFIED.
16. apps/api/src/contact-events/contact-events.pg.test.ts line 173 - DEALER_SUSPENDED.
17. apps/api/src/contact-events/contact-events.pg.test.ts line 181 - DEALER_DELETED.
18. apps/api/src/contact-events/contact-events.pg.test.ts line 190 - DEALER_NO_PROFILE.
19. apps/api/src/dealer-offers/dealer-offers.pg.test.ts line 80 - COMPANY_ID.
20. apps/api/src/dealer-offers/dealer-offers.pg.test.ts line 88 - OTHER_COMPANY_ID.

Non-affected dealer data (verified):
- apps/web/e2e/support/db.ts already supplies stir via uniqueStir().
- apps/api/src/companies/companies.pg.test.ts line 68 already supplies stir: '123456789'.
- apps/api/src/auth/security.integration.test.ts is a mocked unit record with stir: '123456789' (no database).
- Unit tests (companies.service.test.ts, admin.company-verification.test.ts) are mocks and do not touch the database.

### 7.10 Potential existing-data incompatibility (corrected)
Preflight: `SELECT count(*) FROM companies WHERE type = 'dealer' AND (stir IS NULL OR btrim(stir) = '');` Must be 0.

### 7.11 btrim versus JavaScript trim (new)
Application validation uses stir.trim() (JavaScript), which removes all Unicode whitespace (spaces, tabs, newlines, carriage returns, and others). The CHECK uses PostgreSQL btrim(stir), which removes only the space character (U+0020) by default. Tabs and newlines are NOT removed by btrim.

Consequence: a stir value containing only tabs or newlines passes the CHECK (btrim leaves it non-empty) but fails application validation (trim makes it empty). The application is stricter, so no app-created row is invalid. Direct database inserts or migration data could create rows that pass the CHECK but would be rejected by the app.

Also, a stir value with leading or trailing tabs passes the CHECK as non-empty even if the visible content is empty after JavaScript trim. This is a parity gap between the documented expression and the application rule.

Options (owner decision required if strict parity is desired):
- Option A (recommended): keep the documented expression; add a preflight check for tab/newline-only stir values; rely on application validation for new writes.
- Option B: change the expression to btrim(stir, E' \t\r\n') (or equivalent) so the database trims the same character set as JavaScript.
- Option C: use a regular expression such as stir ~ '\\S' (contains at least one non-whitespace character), which matches JavaScript's notion of whitespace more closely but still differs for Unicode.

No change to the expression is recommended without an owner decision. The current expression stays as documented.

### 7.12 Synthetic STIR strategy (new)
For the 20 affected fixtures, use deterministic synthetic 9-digit numeric strings, one unique value per dealer company within a test. Pattern: stir: '900000001', stir: '900000002', etc., or derive from the dealer identifier. Values must be non-empty after trim, distinct within the test (unique constraint), and must not be presented as real STIR data. They are test fixtures only. No new STIR format requirement is introduced: the CHECK and the app only require non-empty trimmed text.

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

### 8.10 Foreign-key referential actions (corrected)
Independent review finding (verified): `apps/api/prisma/schema.prisma` line 646 declares `onDelete: Restrict` for `audit_logs.actor_user_id`. `apps/api/prisma/migrations/20261221102741_add_mvp_business_models/migration.sql` line 467 creates the FK as `ON DELETE RESTRICT ON UPDATE CASCADE`. So the FK action is already RESTRICT and is not unknown. The earlier claim that it could not be determined without database access is wrong.

Consequence: deleting a user with audit rows is blocked by the database. This matches the documented invariant. OD-DB002-4 is no longer a required decision for introducing RESTRICT; RESTRICT is already implemented.

Future anonymization and deletion policy remains a separate consideration: if the owner later wants to anonymize or delete users that have audit rows, that requires either keeping RESTRICT (block deletion) or a separate approved process that converts actor_type to system and sets actor_user_id to null in one transaction (which the CHECK allows only if both columns change together). Do not propose converting historical user audit events into system events merely to bypass referential integrity. Any such change needs its own owner decision.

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
The CHECK `user_id <> granted_by` covers only `user_permissions`. Platform-role grants (`user_roles`) do have a `granted_by` column (`schema.prisma` line 563), but no self-grant CHECK exists for them; that is a separate open owner decision. Bootstrap and provisioning (`authorization-catalog.provisioning.ts`) manage Role, Permission and RolePermission catalog entries and audit events; they do not create `user_permissions` rows and do not write `granted_by`. They cannot violate this CHECK. Admin grants are prevented at app level (`normalizeGrantPermissionTargets`). Preflight on existing `user_permissions` rows is still required (Section 10.6 query 4).

### Q5. Dealer STIR — does requiring non-empty STIR conflict with registration, pending verification, draft creation or onboarding?
App already enforces STIR for dealer type at create and update. Non-dealer companies need no STIR. No conflict with pending verification (company status can be pending with STIR provided). Draft creation is not a separate company state. Future onboarding that creates dealer companies without STIR would fail; this is intended. No incompatibility.

### Q6. Audit actor consistency — do all existing audit events distinguish user from system actors?
Yes. `validateActor` enforces in app. All callers use correct pairing. The FK on `audit_logs.actor_user_id` is already ON DELETE RESTRICT (schema.prisma line 646, migration line 467), so deletion of a user with audit rows is blocked. Future anonymization or deletion policy is a separate owner decision; do not convert historical user audit events into system events merely to bypass referential integrity.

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
6. `SELECT count(*) FROM companies WHERE type = 'dealer' AND (stir IS NULL OR btrim(stir, E' \t\n\r\f\x0B\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF') = '');` → 0
7. `SELECT count(*) FROM audit_logs WHERE NOT ((actor_type = 'user' AND actor_user_id IS NOT NULL) OR (actor_type = 'system' AND actor_user_id IS NULL));` → 0
8. FK referential action on `audit_logs.actor_user_id` is already RESTRICT (no preflight needed; verified in source).
9. Tab/newline-only STIR values: `SELECT count(*) FROM companies WHERE type = 'dealer' AND btrim(stir) <> '' AND stir.trim() = '';` → 0 (parity check; see Section 7.11).
10. Provisioning does not create `user_permissions` rows; no provisioning-specific preflight (query 4 covers all existing rows).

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
DB-002 does not block Telegram Phase 1B. The six originally missing CHECK constraints are on existing tables (users, user_roles, user_permissions, companies, audit_logs). Phase 1B proposed tables are `telegram_chats` and `telegram_webhook_updates`, which are new tables with no dependency on these constraints. DB-002 is now CLOSED — owner-accepted 2026-12-26 (migration `20261226120000_add_identity_company_audit_check_constraints`; 17 total CHECK constraints). No hard blocker.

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
- DB-002 migration implementation — done and CLOSED — owner-accepted 2026-12-26 (migration `20261226120000_add_identity_company_audit_check_constraints`).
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

### OD-DB002-4: Audit log deletion/anonymization policy (revised)
RESTRICT is already implemented (`schema.prisma` line 646, migration line 467). No decision is needed to introduce RESTRICT. This item is now about future policy only.
- Option A (recommended): Keep RESTRICT; do not delete users with audit rows; handle anonymization through a separate approved process if ever needed.
- Option B: Define a separate anonymization process that converts actor_type to system and sets actor_user_id to null in one transaction.
- Approval wording: "Approve whether any future user deletion/anonymization process may touch audit rows, and under what conditions."

Note: do not convert historical user audit events into system events merely to bypass referential integrity.

### OD-DB002-5: Provisioning grantedBy verification (revised)
No decision required. Provisioning does not create `user_permissions` rows, so it cannot violate `user_permissions_no_self_grant`. Preflight query 4 still runs against all existing `user_permissions` rows.

### OD-DB002-6: STIR whitespace parity (new)
- Option A (recommended): Keep the documented `btrim` expression; rely on application validation for tabs/newlines; add a preflight check for tab/newline-only stir values.
- Option B: Change the expression to trim tabs and newlines as well.
- Approval wording: "Approve whether the CHECK should trim the same whitespace set as JavaScript trim()."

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
