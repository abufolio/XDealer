# DB-002 Check Constraint Implementation Report V1

- **Status:** CLOSED — OWNER-ACCEPTED 2026-12-26. Technical implementation complete and verified in isolated disposable PostgreSQL 16 databases. CI migration replay Variant B accepted and verified in GitHub Actions. Database Freeze remains NO-GO.
- **Branch:** `feat/db-002-check-constraints`
- **Baseline:** `36b781ba37835a8d75725014bd66deb7b014ad46` (fixture remediation HEAD on `chore/db-002-independent-review-corrections`)
- **Database:** disposable PostgreSQL 16.16 containers, loopback-only ports, tmpfs data directories, no persistent volumes.
- **Prisma:** 7.10.1, `prisma migrate deploy` only. No `db push`.
- **Result:** PASS for clean migration replay, populated upgrade, invalid-data preflight, atomic failure rollback, and constraint tests.

## 0. Owner acceptance record (2026-12-26)

The Project Owner formally accepted DB-002 technical implementation closure on 2026-12-26:

- DB-002 status: **CLOSED — OWNER-ACCEPTED 2026-12-26**.
- Six new named PostgreSQL CHECK constraints accepted.
- Seventeen total migration-backed CHECK constraints accepted.
- One additive fourth migration accepted.
- Twenty dealer STIR fixtures and one deleted-user fixture corrections accepted.
- Fourteen new constraint tests and PostgreSQL suite (13 files, 144 passing tests) accepted.
- GitHub Actions CI run `51909649176` (PR #3) successful; total verified CI baseline 1471 passing tests.
- CI PostgreSQL migration replay Variant B (migrate deploy + migrate status + test:pg) accepted.

Recorded limitations (still valid):

- Existing target database contents remain unverified.
- Target-specific read-only data preflight is mandatory before deployment.
- Production deployment requires separate authorization.
- Database Freeze remains NO-GO.
- The invalid-data failure experiment failed at the first CHECK constraint. It is not independent proof of rollback after partial DDL execution. A later-stage failure rollback test may be performed under separate future authorization.

## 1. Approved owner decisions (2026-12-26)

- **OD-DB002-1 APPROVED:** one new additive migration after fixture remediation; creation and isolated disposable PostgreSQL 16 verification authorized. Existing databases remain outside this authorization; target-database preflight remains mandatory before any future deployment.
- **OD-DB002-2 APPROVED:** ordinary `ADD CONSTRAINT` for the clean disposable database and small-database baseline. Staged `NOT VALID` + `VALIDATE CONSTRAINT` is documented for future large existing databases. A future production database is not assumed small or empty.
- **OD-DB002-3 APPROVED:** automated role and permission revocation without a human actor stays deferred. Human-actor revocation invariants are preserved.
- **OD-DB002-4 CONFIRMED:** `audit_logs.actor_user_id` keeps `ON DELETE RESTRICT`. No foreign-key change. Future deletion/anonymization policy remains separate.
- **OD-DB002-5 NO ADDITIONAL DECISION:** catalog provisioning does not create individual `user_permissions` grants. Self-grant data preflight is retained.
- **OD-DB002-6 APPROVED:** dealer STIR whitespace validation now matches JavaScript `trim()`. NULL, empty and whitespace-only values are rejected for dealer companies. No new STIR numeric-format, registration or length rule was added.

## 2. Migration created

- **Directory / name:** `apps/api/prisma/migrations/20261226120000_add_identity_company_audit_check_constraints/migration.sql`
- **SHA-256:** `3bda4663fe819e05f746ac01f079b250ec0929834b15c6aa75be4ed4c474238b`
- **Content:** exactly six `ALTER TABLE ... ADD CONSTRAINT ... CHECK` statements. No conditional skip SQL. No table, column, index, foreign key, default or enum change. No existing migration modified.

### 2.1 Final SQL expressions

1. `users_deleted_at_status_check` on `users`:
   `CHECK (("status" = 'deleted') = ("deleted_at" IS NOT NULL))`
2. `user_roles_revoke_pair_check` on `user_roles`:
   `CHECK (("revoked_at" IS NULL) = ("revoked_by" IS NULL))`
3. `user_permissions_revoke_pair_check` on `user_permissions`:
   `CHECK (("revoked_at" IS NULL) = ("revoked_by" IS NULL))`
4. `user_permissions_no_self_grant` on `user_permissions`:
   `CHECK ("user_id" <> "granted_by")`
5. `companies_dealer_stir_required` on `companies`:
   `CHECK ("type" <> 'dealer' OR ("stir" IS NOT NULL AND btrim("stir", E' \t\n\r\f\x0B\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF') <> ''))`
6. `audit_logs_actor_type_check` on `audit_logs`:
   `CHECK (("actor_type" = 'user' AND "actor_user_id" IS NOT NULL) OR ("actor_type" = 'system' AND "actor_user_id" IS NULL))`

An earlier draft in the compatibility review used default `btrim(stir)`. It was replaced by the explicit character set required by OD-DB002-6. The comment in `schema.prisma` was updated to match; no model or field changed.

### 2.2 STIR whitespace behavior

The explicit `btrim` character set contains the JavaScript `trim()` whitespace and line-terminator characters: U+0009 TAB, U+000A LF, U+000B VT, U+000C FF, U+000D CR, U+0020 SPACE, U+00A0, U+1680, U+2000–U+200A, U+2028, U+2029, U+202F, U+205F, U+3000, U+FEFF. Non-dealer companies keep optional STIR behavior. A non-empty value with surrounding whitespace remains valid.

## 3. Original migration checksum verification

Before and after implementation, all three existing migration files have the same SHA-256:

- `20261221102741_add_mvp_business_models/migration.sql` — `67483976f046f4ba25626f66ea1ee5d0212a0605293c27b055e6341269a3b388`
- `20261221115625_add_otp_auth/migration.sql` — `ade81207016152654df6a3374cd8e0c684c8a907feeb6c616cab3e2dbefad682`
- `20261223120000_add_otp_rate_limit_attempts/migration.sql` — `edbf168cc33ac5149c4a950f1e23cebafac65accbe093f31c7f0edd1785c654b`

No existing migration was modified.

## 4. Scenario A — clean database migration

Fresh empty database: 0 tables before migration. `prisma migrate deploy` applied all four migrations in order. All six new constraints are `convalidated = true`.

Second `prisma migrate deploy`: "No pending migrations to apply." Migration records stayed at 4. No duplicate rows, no schema change.

## 5. Scenario B — populated database upgrade

Fresh database migrated with the original three migrations only (temporary copy of the migration set; tracked migrations unchanged).

Populated synthetic valid records before upgrade:

| Table | Rows |
|---|---:|
| users | 3 (active, blocked, deleted with timestamp) |
| user_roles | 2 (both null; both populated) |
| user_permissions | 1 (different grantor) |
| companies | 2 (dealer with STIR; store without STIR) |
| audit_logs | 2 (user with ID; system without ID) |

Preflight queries returned 0 for every check. The fourth migration applied through `prisma migrate deploy`. Results after upgrade:

- Row counts unchanged: users 3, user_roles 2, user_permissions 1, companies 2, audit_logs 2.
- All six new constraints exist and are validated (6).
- Migration records: 4 finished.
- Sampled values preserved (status/deleted_at, company type/STIR, audit actor pair).

No row loss and no data modification.

## 6. Scenario C — invalid data preflight

Fresh database migrated with the original three migrations only, then populated with invalid synthetic rows for the six invariants.

Preflight results (read-only):

| Query | Violations |
|---|---:|
| users deleted pair | 1 |
| user_roles revoke pair | 1 |
| user_permissions revoke pair | 1 |
| user_permissions self-grant | 1 |
| user_permissions granted_by NULL | 0 (column is NOT NULL; cannot occur) |
| dealer STIR missing/whitespace-only (tab) | 1 |
| audit actor pair | 1 |

Each intended violation was detected. The dealer STIR tab-only row was caught by the explicit whitespace set, not by default `btrim`.

Migration attempt with violations: failed with Prisma P3018 and PostgreSQL SQLSTATE `23514`, exact constraint `users_deleted_at_status_check`. Atomicity check after failure:

- New constraints present: 0 (all six adds rolled back).
- Finished migration records: 3; one unfinished failed row recorded by Prisma.
- Invalid data unchanged (no automatic repair, delete or normalization).

Future data-remediation procedure (separate owner-approved task): run the preflight queries against the target database; if any count is non-zero, do not deploy; plan data fixes per affected table; apply fixes in a reviewed, backed-up, owner-approved change; re-run preflight to zero; then deploy the migration. Never edit this applied migration or repair data silently inside migration SQL.

## 7. Constraint test coverage

New file: `apps/api/src/database/check-constraints.pg.test.ts` (14 tests). Added to `vitest.integration.config.ts`.

- Catalog test: all six constraints exist on the expected tables, are validated, and match expression fragments.
- `users_deleted_at_status_check` (3): accept active/blocked/deleted valid rows; reject active/blocked with `deleted_at`; reject deleted without `deleted_at` and reject UPDATE clearing only `deleted_at`.
- `user_roles_revoke_pair_check` (2): accept both null and both populated; reject each incomplete pair on INSERT and UPDATE.
- `user_permissions_revoke_pair_check` (2): accept both null, both populated, and expired unrevoked grant; reject the incomplete pairs on INSERT and UPDATE.
- `user_permissions_no_self_grant` (1): accept different grantor/recipient; reject identical `user_id = granted_by` on INSERT and UPDATE.
- `companies_dealer_stir_required` (3): accept valid dealer STIR and non-dealer without STIR; reject NULL, empty, spaces, tabs, CR, LF, mixed whitespace and JavaScript trim Unicode whitespace values; reject UPDATE clearing STIR and accept a valid non-empty value after trimming.
- `audit_logs_actor_type_check` (2): accept user actor with ID and system actor without ID; reject user actor without ID and system actor with ID on INSERT and UPDATE.

Every negative case asserts SQLSTATE `23514` and the exact violated constraint name through the `pg` driver error fields. Supporting foreign-key data is valid, so failures come only from the intended CHECK constraint.

## 8. Regression results

- `git diff --check`: pass.
- `pnpm check:boundaries`: pass (0 violations, 355 modules, 1473 dependencies).
- `pnpm test:boundaries`: pass (14 boundary cases, 11 manifest cases).
- `pnpm --filter @xdealer/api typecheck`: pass.
- `pnpm --filter @xdealer/api test`: 74 files, 1170 tests passed (unchanged baseline).
- `pnpm --filter @xdealer/api build`: pass.
- Targeted ESLint on new test file and integration config: pass.
- PostgreSQL integration tests against migrated disposable DB: 13 files, 144 tests passed (130 existing + 14 new), 0 failed, 0 skipped.

## 9. Expected versus actual schema inventory (Scenario A)

| Object | Expected | Actual | Result |
|---|---:|---:|---|
| Application tables (excluding `_prisma_migrations`) | 20 | 20 | PASS |
| Application columns | 179 | 179 | PASS |
| Application enums | 15 | 15 | PASS |
| Primary keys (application) | 20 | 20 | PASS |
| Foreign keys | 31 | 31 | PASS |
| Explicit unique indexes (excluding PK backing) | 17 | 17 | PASS |
| Partial unique indexes (included in 17) | 5 | 5 | PASS |
| Ordinary indexes | 24 | 24 | PASS |
| Custom CHECK constraints | 17 | 17 | PASS |
| Successful Prisma migration records | 4 | 4 | PASS |

All 17 CHECK constraints exist and are validated (11 original + 6 new).

## 10. Schema drift findings

`pnpm --filter @xdealer/api exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma` reported "No difference detected."

Known limitation: Prisma cannot express CHECK constraints in `schema.prisma`, so this diff does not classify custom SQL CHECK constraints as drift. They were verified directly through PostgreSQL catalogs (`pg_constraint`, `pg_get_constraintdef`, `convalidated`). Foreign keys, indexes, enums and columns remain as in the baseline.

## 11. Locking considerations and staged rollout

Ordinary `ADD CONSTRAINT ... CHECK` takes an `ACCESS EXCLUSIVE` lock on the table and scans existing rows to validate. This is acceptable for the clean disposable database and a small existing database. It is not safe to assume a future production database is small or empty.

Future large existing databases should use a staged rollout in NEW migrations without editing an applied migration:

1. Migration N: `ALTER TABLE ... ADD CONSTRAINT <name> CHECK (...) NOT VALID;` — short lock, existing rows not scanned.
2. Migration N+1: `ALTER TABLE ... VALIDATE CONSTRAINT <name>;` — `SHARE UPDATE EXCLUSIVE` lock; does not block reads/writes; scans rows to validate.

If preflight or validation fails, fix data under separate approval and re-run validation. Do not modify already applied migrations.

## 12. CI compatibility and required remediation (not applied)

Historical state before CI Variant B: the `api-postgres` job in `.github/workflows/ci.yml` ran `prisma db push`, which does not create custom SQL CHECK constraints. With the new catalog and violation tests, that job would fail against an incomplete schema (the tests do not silently pass).

Update 2026-12-26: CI Variant B is implemented in `.github/workflows/ci.yml` on branch `feat/db-002-check-constraints` (commit `b6daa59`) and accepted by the Project Owner. GitHub Actions run `51909649176` passed all three jobs, applied all four migrations, and ran 13 PostgreSQL files / 144 tests. The proposed diff below is retained as historical evidence:

```diff
-      # Push the existing Prisma schema into the disposable CI PostgreSQL
-      # service only. No production database, migration, or schema change.
-      - name: Provision disposable PostgreSQL schema
-        run: pnpm --filter @xdealer/api exec prisma db push
+      # Apply the committed migration history to the disposable CI
+      # PostgreSQL service only. No production database.
+      - name: Apply committed migrations to disposable PostgreSQL
+        run: pnpm --filter @xdealer/api exec prisma migrate deploy
```

Validation strategy: CI `api-postgres` job applies all four committed migrations to a fresh `postgres:16` service container, then runs `pnpm --filter @xdealer/api test:pg` (expected 13 files, 144 tests). No workflow file was modified in this task.

## 12A. Rollback evidence limitation (recorded 2026-12-26)

The Scenario C failure stopped at the first added constraint (`users_deleted_at_status_check`). All six constraint adds were absent afterward, consistent with a transactional migration. However, this experiment failed at the first DDL statement, so it is not independent proof of rollback after partial DDL execution. Do not overstate it. A later-stage failure rollback test may be performed under separate future authorization.

## 13. Cleanup evidence

- Dedicated disposable containers created and removed: fixture regression run plus Scenario A, B and C runs (loopback ports 55432–55436). No `db002` container remains.
- Temporary credentials were generated per container in memory; never written to tracked files or printed. Connection URLs were redacted from command output.
- Temporary SQL/config/migration-copy files under `/tmp` were deleted.
- No existing development, staging or production database was accessed.
- No global Docker prune used.

## 14. Remaining deployment requirements

- Mandatory read-only target-database preflight (7 queries) before any real deployment; all counts must be 0. Use the explicit whitespace `btrim` set in query 6.
- Owner approval for the deployment target and timing.
- DB-002 owner acceptance: recorded 2026-12-26 (CLOSED — owner-accepted).
- CI migration replay Variant B: implemented and verified in GitHub Actions; accepted.
- Database Freeze remains NO-GO.
- Telegram Phase 1B is not approved by this work and stays blocked by ODT-03 and ODT-11.

## 15. Technical closure recommendation

DB-002 is CLOSED — owner-accepted 2026-12-26. Technical closure: one additive migration, six validated CHECK constraints (17 total), clean and populated replay verified, invalid-data preflight verified, CI migration replay Variant B verified, and 144 PostgreSQL tests passing (130 existing + 14 new). The rollback evidence limitation is recorded in Section 12A. Database Freeze remains NO-GO.
