# DB-001 Clean Migration Drill Plan V1

- **Status:** Plan only. Not executed. No database operation is authorized by this document.
- **Branch:** `chore/db-readiness-telegram-phase1b`
- **Purpose:** Define the exact, separately authorized disposable PostgreSQL migration drill that closes or explicitly accepts DB-001.
- **Restrictions:** Documentation only. No schema, migration, database, Prisma, dependency, Docker, secret or deployment change is made here.

## 1. Goal

Prove that all three existing migrations apply cleanly and reproducibly to an
empty PostgreSQL 16 database, that the resulting database matches the Prisma
schema and custom SQL documentation, and that a second deployment is a no-op.

## 2. Non-production safeguards

- Use a disposable PostgreSQL 16 instance only. Never use production, staging or shared databases.
- Use isolated database names, for example `xdealer_drill` and `xdealer_drill_shadow`.
- Do not use production credentials. Use a local-only user with no network exposure.
- Bind PostgreSQL to `127.0.0.1` only. Do not expose port 5432 to the network.
- Do not store credentials in source control or in AI conversations. Use a local environment file that is git-ignored.
- Do not run `prisma db push` as migration evidence.
- Drop the drill databases after evidence collection.
- Record all commands and outputs as evidence, not as secrets.

## 3. Prerequisites

- Owner approval for DB-001 migration readiness (ODT-03 remains unresolved; this drill does not by itself approve schema changes).
- All three migration directories present and unchanged:
  - `apps/api/prisma/migrations/20261221102741_add_mvp_business_models`
  - `apps/api/prisma/migrations/20261221115625_add_otp_auth`
  - `apps/api/prisma/migrations/20261223120000_add_otp_rate_limit_attempts`
- `apps/api/prisma/schema.prisma` unchanged.
- A clean checkout of the merged baseline `60d1ebfdc680052efd575a363c730053004f7a72`.

## 4. Drill steps

### 4.1 Provision disposable PostgreSQL 16

Create a local PostgreSQL 16 instance bound to localhost. Create two empty
databases: `xdealer_drill` and `xdealer_drill_shadow`. Create a local-only
role with password. Do not reuse any existing development database.

### 4.2 Verify empty databases

Connect to each database and confirm zero user tables and zero custom types in
the `public` schema before any migration runs. Record the query results.

### 4.3 Apply migrations in order

Set the datasource URL to the drill database. Run:

`npx prisma migrate deploy`

This applies all three migrations in timestamp order. Do not run
`prisma db push`, `prisma migrate dev` or `prisma migrate reset`.

### 4.4 Verify table count

Confirm exactly 20 tables exist in `public`:

audit_logs, companies, company_branches, company_members, contact_events,
dealer_offers, dealers, otp_codes, otp_rate_limit_attempts, permissions,
products, refresh_tokens, role_permissions, roles, stores, user_permissions,
user_roles, users, user_sessions, verification_grants.

### 4.5 Verify foreign keys

Confirm every documented foreign key exists with the documented
`ON DELETE` / `ON UPDATE` actions. Compare against `schema.prisma` relations
and the migration SQL.

### 4.6 Verify indexes

Confirm all unique, partial unique and secondary indexes exist with the
documented names and predicates. Include the five partial unique indexes:

- `users_phone_active_unique`
- `user_roles_active_unique`
- `user_permissions_global_unique`
- `user_permissions_company_unique`
- `dealer_offers_company_product_active_unique`

### 4.7 Verify enums

Confirm all 15 enums exist with the documented values:
UserStatus, AuthMethod, RoleScope, CompanyType, CompanyStatus, MemberStatus,
AuditActorType, ProductDimension, ProductBaseUnit, ProductStatus, SellingUnit,
AvailabilityStatus, OfferStatus, ContactChannel, OtpPurpose.

### 4.8 Verify custom CHECK constraints

Confirm all 11 CHECK constraints present in migration SQL exist:

From `20261221102741_add_mvp_business_models`:
products_base_quantity_positive, products_dimension_base_unit_check,
products_count_base_quantity_check, dealer_offers_price_positive,
dealer_offers_min_order_qty_positive, dealer_offers_currency_uzs,
dealer_offers_pack_quantity_box_check, dealer_offers_pack_quantity_positive.

From `20261223120000_add_otp_rate_limit_attempts`:
otp_rate_limit_attempts_scope_check, otp_rate_limit_attempts_identifier_hash_check,
otp_rate_limit_attempts_key_version_check.

Record the 6 CHECK constraints that are documented in `schema.prisma` but not
present in any migration (users_deleted_at_status_check,
user_roles_revoke_pair_check, user_permissions_revoke_pair_check,
user_permissions_no_self_grant, companies_dealer_stir_required,
audit_logs_actor_type_check) as explicitly missing, not as failures of this
drill.

### 4.9 Verify Prisma constraint-name behavior

Insert conflicting rows and confirm PostgreSQL raises `23505` with the
constraint name exposed through the Prisma 7 pg driver adapter at
`meta.driverAdapterError.cause.constraint.index` (or the equivalent path for
this Prisma version). Cover at least one partial unique index.

### 4.10 Compare database to Prisma schema

Run `npx prisma migrate diff --from-schema-datasource` or the equivalent
read-only comparison between the migrated database and `schema.prisma`.
Record any difference. Expected differences are the 6 missing CHECK
constraints and any Prisma-expressible objects that custom SQL adds.

### 4.11 Run applicable PostgreSQL integration tests

Run `pnpm test:pg` against the drill database. All existing PostgreSQL
integration tests must pass. No test may be skipped to make the run pass.

### 4.12 Verify repeated deployment is a no-op

Run `npx prisma migrate deploy` a second time against the same drill
database. Confirm it reports no pending migrations and applies nothing. Record
the output.

### 4.13 Cleanup

Drop `xdealer_drill` and `xdealer_drill_shadow`. Drop the local role if it
is not reused. Remove any local environment file containing the drill
credentials. Confirm no drill artifact remains.

### 4.14 Evidence collection

Collect and store as evidence (outside source control): command list, raw
outputs, table count query, foreign key query, index query, enum query, CHECK
constraint query, constraint-name error sample, migrate diff output, test:pg
summary, second-deploy output, cleanup confirmation.

## 5. PASS criteria

DB-001 closes (or is explicitly accepted) only if all of the following hold:

- All three migrations apply to an empty database without error.
- Exactly 20 tables exist.
- All documented foreign keys exist with correct actions.
- All documented indexes exist with correct names and predicates.
- All 5 partial unique indexes exist with correct predicates.
- All 11 migration-backed CHECK constraints exist.
- Prisma constraint-name exposure is confirmed for at least one partial unique index.
- `pnpm test:pg` passes against the drill database.
- A second `prisma migrate deploy` is a no-op.
- Cleanup is completed and documented.

## 6. FAIL criteria

The drill fails if any migration errors, any documented object is missing, the
table count differs, `test:pg` fails, the second deployment applies anything,
or cleanup cannot be completed. A failure does not authorize schema or
migration changes; it requires a separate reviewed task.

## 7. Closure effect

Passing this drill verifies migration reproducibility only. It does not
approve schema changes, new tables, retention values, or production
deployment. ODT-03, DB-002 (6 missing CHECK constraints), DB-004, DB-005,
DB-006 and all production readiness gates remain separately tracked.
