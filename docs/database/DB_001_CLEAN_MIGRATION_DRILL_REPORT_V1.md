# DB-001 Clean Migration Drill Report V1

- **Status:** Drill executed and passed in an isolated disposable PostgreSQL 16 container. Owner acceptance recorded 2026-12-25 (DB-001 technical closure accepted). Database Freeze remains NO-GO and is separate.
- **Branch:** `chore/db-readiness-telegram-phase1b`
- **Baseline:** `60d1ebfdc680052efd575a363c730053004f7a72`
- **Database:** disposable PostgreSQL 16.16, loopback port, tmpfs data directory, no persistent volume.
- **Prisma:** 7.10.1, `prisma migrate deploy`.
- **Result:** PASS for migration replay, repeatability, schema consistency, CHECK constraints, partial unique indexes, and PostgreSQL integration tests.

## 1. Isolation evidence

- Dedicated container with a unique name and a random suffix.
- PostgreSQL 16.16 (Debian), bound to `127.0.0.1` only.
- Fresh empty database: 0 tables, 0 enums, no `_prisma_migrations` table before migration.
- Unique temporary role and database name; no production or development credentials used.
- No existing Docker Compose stack or existing volume reused.
- `DATABASE_URL`, `SHADOW_DATABASE_URL` and `DIRECT_URL` were explicitly controlled; `SHADOW_DATABASE_URL` and `DIRECT_URL` were unset.
- No `.env` or secret file was read.
- Container and temporary resources were removed after the drill.

## 2. Migration-by-migration results

All three committed migrations applied successfully in order:

1. `20261221102741_add_mvp_business_models` — applied.
2. `20261221115625_add_otp_auth` — applied.
3. `20261223120000_add_otp_rate_limit_attempts` — applied.

`_prisma_migrations` contains 3 finished records with checksums. Migration SQL and `schema.prisma` checksums were unchanged before and after the drill.

## 3. Expected versus actual database inventory

| Object | Expected | Actual | Result |
|---|---:|---:|---|
| Application tables | 20 | 20 | PASS |
| Application columns | 179 | 179 | PASS |
| Application enums | 15 | 15 | PASS |
| Primary keys | 20 | 20 | PASS |
| Foreign keys | 31 | 31 | PASS |
| Explicit unique indexes | 17 | 17 | PASS |
| Ordinary indexes | 24 | 24 | PASS |
| Partial unique indexes | 5 | 5 | PASS |
| Custom CHECK constraints | 11 | 11 | PASS |
| Prisma migration records | 3 | 3 | PASS |

`_prisma_migrations` and primary-key backing indexes were excluded from the counts.

## 4. CHECK constraint test results

All 11 migration-backed CHECK constraints were verified with invalid input that produced the intended constraint error, and valid input that succeeded:

- products_base_quantity_positive
- products_dimension_base_unit_check
- products_count_base_quantity_check
- dealer_offers_price_positive
- dealer_offers_min_order_qty_positive
- dealer_offers_currency_uzs
- dealer_offers_pack_quantity_box_check
- dealer_offers_pack_quantity_positive
- otp_rate_limit_attempts_scope_check
- otp_rate_limit_attempts_identifier_hash_check
- otp_rate_limit_attempts_key_version_check

The following six documented constraints are absent from the migration baseline and remain under DB-002. Their absence is expected and was not counted as a drill failure:

- users_deleted_at_status_check
- user_roles_revoke_pair_check
- user_permissions_revoke_pair_check
- user_permissions_no_self_grant
- companies_dealer_stir_required
- audit_logs_actor_type_check

## 5. Partial unique index results

All five partial unique indexes were verified by exact name, columns and predicate:

- users_phone_active_unique
- user_roles_active_unique
- user_permissions_global_unique
- user_permissions_company_unique
- dealer_offers_company_product_active_unique

Duplicate rejection was confirmed for users, user_roles, dealer_offers and user_permissions (global and company). Allowed non-conflicting cases (deleted or revoked rows, archived offers) succeeded. PostgreSQL SQLSTATE 23505 was observed in each rejection.

## 6. Prisma error metadata results

Prisma P2002 was observed for partial unique index violations. The violated index name was available through the driver adapter metadata path `meta.driverAdapterError.cause.constraint.index` for the installed Prisma 7.10.1 version.

## 7. Schema drift findings

`prisma migrate diff --from-config-datasource --to-schema=prisma/schema.prisma` reported no difference for Prisma-expressible objects. The six missing CHECK constraints are not Prisma-expressible and are therefore not part of the schema, so they do not appear as drift. No unexpected schema drift was found. No diff SQL was applied.

## 8. PostgreSQL integration test results

Command: `pnpm --filter @xdealer/api test:pg`

- Test files: 12 passed.
- Tests: 130 passed, 0 failed, 0 skipped.
- Duration: 8.25s.
- Matches the previous baseline of 12 files and 130 tests.

## 9. Second deployment results

A second `prisma migrate deploy` reported "No pending migrations to apply." The migration record count remained 3. No duplicate entries and no additional schema changes occurred.

## 10. Cleanup confirmation

The dedicated container was removed. No db001-drill container remains. The temporary credential file was deleted. No global Docker prune was used. Existing working-tree changes were preserved.

Database and Docker operations were performed exclusively within the authorized disposable test environment. No existing development or production database, persistent infrastructure, application code, schema or migration files were modified.

## 11. Verdicts

- Clean migration replay: PASS.
- Migration repeatability: PASS.
- Schema consistency: PASS (Prisma-expressible objects).
- Existing CHECK constraint verification: PASS (11 present; 6 correctly absent).
- Partial unique index verification: PASS.
- PostgreSQL integration tests: PASS (12 files, 130 tests).
- DB-001 technical closure: CLOSED (owner-accepted 2026-12-25). Historical drill recommendation retained below.
- Database Freeze readiness: not approved; owner acceptance remains separate.
- Telegram Phase 1B readiness: unchanged; still blocked by ODT-03 and ODT-11. DB-001 is no longer a blocker (owner-accepted 2026-12-25).

## 12. Remaining blockers

- ODT-03 unresolved.
- ODT-11 partially open (custody, rotation, connectivity).
- DB-002: 6 missing CHECK constraints (compatibility review completed 2026-12-25).
- DB-004, DB-005, DB-006 open.
- Production readiness gates (SEC-001, SEC-002, SEC-003, INF-001, INF-003, INF-004) open.
- Database Freeze remains NO-GO (separate from DB-001 closure).

## 12A. Owner-acceptance addendum (dated 2026-12-25)

The Project Owner accepted DB-001 technical closure on 2026-12-25, after review of this drill evidence. This addendum records that acceptance. It does not reopen the drill, change any measurement, or imply Database Freeze approval.

- Historical drill recommendation (Section 11): "recommend close or explicitly accept based on this evidence" — superseded by owner acceptance on 2026-12-25.
- Current status: DB-001 = CLOSED (owner-accepted 2026-12-25).
- Database Freeze = NO-GO (separate decision; not granted by this closure).
- Separate future migration authorization is still required for any new migration (including DB-002).
- No new technical evidence is needed to keep DB-001 closed; reopening requires new technical evidence.

## 12B. DB-002 closure addendum (dated 2026-12-26)

DB-002 is CLOSED — OWNER-ACCEPTED 2026-12-26. Historical sections above remain as of the DB-001 drill date (2026-12-24/25) and are preserved.

- A fourth additive migration `20261226120000_add_identity_company_audit_check_constraints` adds the six previously missing CHECK constraints.
- Migration-backed CHECK constraints: 17 total (11 historical + 6 new).
- Fixture corrections: 20 dealer STIR fixtures and 1 deleted-user fixture.
- Constraint tests: 14 new; PostgreSQL suite 13 files / 144 tests; GitHub Actions CI run `51909649176` successful.
- CI PostgreSQL migration replay Variant B (migrate deploy + migrate status + test:pg) accepted.
- The recommended next task in Section 13 (obtain DB-002 decisions and run preflight before migration) is superseded by this closure for implementation. Target-database read-only preflight is still mandatory before any real deployment.
- Database Freeze remains NO-GO. Telegram Phase 1B remains blocked by ODT-03 and ODT-11.

## 13. Recommended next task

DB-001 is closed (owner-accepted 2026-12-25). Next: obtain owner decisions OD-DB002-1 through OD-DB002-3 and run preflight queries (read-only) before any DB-002 migration. Telegram Phase 1B remains blocked until ODT-03 and ODT-11 close; DB-001 is no longer a blocker.
