# DB-002 Fixture Remediation Plan V2

- **Status:** Fixture compatibility corrected and verified in an isolated disposable PostgreSQL 16 database (2026-12-26). Existing migration regression: PASS (12 files, 130 tests). Later update 2026-12-26: the six CHECK constraints are now implemented in migration `20261226120000_add_identity_company_audit_check_constraints` and verified (13 files, 144 tests). DB-002 technical implementation complete; owner acceptance separate. Database Freeze NO-GO. See `DB_002_CHECK_CONSTRAINT_IMPLEMENTATION_REPORT_V1.md`.
- **Branch:** `chore/db-002-independent-review-corrections`
- **Baseline:** `af12a49a6c029c99537d8922f3fb3cdb36421659`
- **Scope:** Bound fixture remediation needed before the DB-002 migration. Documentation only.

## 1. Purpose

The DB-002 review found two PostgreSQL integration fixture groups that would fail after the six CHECK constraints are added:

- 1 deleted-user fixture (`platform-operator.bootstrap.pg.test.ts` line 86).
- 20 dealer company fixtures without STIR (5 files).

This plan defines the exact changes, counts, corrected values, and validation. No test files are modified in this task.

## 1A. Remediation execution record (dated 2026-12-26)

The bounded fixture remediation was authorized and executed on branch `chore/db-002-independent-review-corrections` (baseline `6e2520e6882382e0dbb0fa8b78e8993bcbda1565`).

- Deleted-user fixture corrected: 1 (`platform-operator.bootstrap.pg.test.ts`). Helper now derives `deletedAt` from `status`; call uses `insertUser('deleted')`. The defensive unit-test mock is unchanged.
- Dealer STIR fixtures corrected: 20 files/companies across 5 files, with deterministic synthetic values as allocated in Section 4.
- Application code, schema, migrations and assertions: unchanged.
- Isolated disposable PostgreSQL 16.16 regression run (`pnpm --filter @xdealer/api test:pg`): 12 test files passed, 130 tests passed, 0 failed, 0 skipped.
- The six proposed CHECK constraints were not installed. The database had only the three committed migrations.
- Existing database data compatibility remains unknown; preflight queries are still required.
- No owner decision was approved or fabricated.

This execution record supersedes the planning-only status statements in Sections 1 and 8 for execution status only. The plan content in Sections 2-7 remains as historical planning evidence.

## 2. Constraints involved

- `users_deleted_at_status_check`: `(status = 'deleted') = (deleted_at IS NOT NULL)`.
- `companies_dealer_stir_required`: `type <> 'dealer' OR (stir IS NOT NULL AND btrim(stir) <> '')`.

## 3. Deleted-user fixture (Finding A)

### 3.1 File

`apps/api/src/admin/platform-operator.bootstrap.pg.test.ts`

### 3.2 Current code (lines 49-56 and 86)

```ts
async function insertUser(status: 'active' | 'blocked' = 'active', deleted = false) {
  await prisma.user.create({
    data: {
      id: USER_ID,
      phone: '+998901234567',
      fullName: 'Bootstrap Target',
      status,
      deletedAt: deleted ? new Date() : null,
      preferredLanguage: 'uz-Latn',
    },
  });
}
...
await insertUser('active', true);
```

### 3.3 Problem

The row has `status = 'active'` and `deletedAt` set. This violates `users_deleted_at_status_check`.

### 3.4 Business intent

The test "rejects inactive, deleted, and missing users" needs a deleted user. A deleted user must have `status = 'deleted'` and `deletedAt` set.

### 3.5 Smallest correction

1. Widen the helper type: `'active' | 'blocked' | 'deleted'`.
2. Change the call at line 86 to `insertUser('deleted', true)`.

No other change. The rejected-user assertions stay the same.

### 3.6 Defensive unit-test coverage

`apps/api/src/admin/platform-operator.bootstrap.test.ts` line 109 keeps mocked inconsistent data (`status: 'active'`, `deletedAt: new Date()`). This mock does not touch the database. It tests defensive rejection of inconsistent data. Keep it unchanged.

## 4. Dealer STIR fixtures (Finding B)

### 4.1 Affected files and count

Total: 20 fixtures across 5 files.

| File | Lines | Count |
|---|---|---|
| `apps/api/src/admin/company-verification.pg.test.ts` | 113, 226 | 2 |
| `apps/api/src/database/partial-unique-indexes.pg.test.ts` | 193, 252 | 2 |
| `apps/api/src/store-search/store-search.pg.test.ts` | 137, 145, 153, 161, 169, 177, 186, 194 | 8 |
| `apps/api/src/contact-events/contact-events.pg.test.ts` | 149, 157, 165, 173, 181, 190 | 6 |
| `apps/api/src/dealer-offers/dealer-offers.pg.test.ts` | 80, 88 | 2 |

### 4.2 Correction

Add `stir: '<synthetic 9-digit value>'` to each dealer company object. Use one unique value per dealer company within a test. Example: `stir: '900000001'`.

### 4.3 Unique constraint

`stir` is `@unique`. Two dealer companies in the same test cannot share a value. Assign distinct values per company.

### 4.4 Application validation

`requireDealerStir` (companies.service.ts) only checks `stir.trim() !== ''` for dealer type. Synthetic values pass. No application code change.

### 4.5 No format requirement

Do not introduce a new STIR format. The CHECK and the app only require non-empty trimmed text.

## 5. Non-affected dealer data

- `apps/web/e2e/support/db.ts` already uses `uniqueStir()`.
- `apps/api/src/companies/companies.pg.test.ts` line 68 already supplies `stir: '123456789'`.
- `apps/api/src/auth/security.integration.test.ts` is a mocked record with `stir: '123456789'`.
- Unit tests are mocks and do not touch the database.

## 6. Regression validation (future task)

After fixture remediation:

1. Run `pnpm --filter @xdealer/api test:pg`. Expect 12 files, all pass.
2. Add DB-002 constraint-specific tests (negative and positive) for each of the six constraints, following `partial-unique-indexes.pg.test.ts`.
3. Run `pnpm check:boundaries` and `pnpm test:boundaries`.
4. Run `git diff --check`.

## 7. Commit strategy recommendation

Recommend separate commits:

- Commit 1: fixture remediation only (test files). This keeps the change small and reviewable. It does not change production behavior.
- Commit 2: DB-002 migration (new migration file + constraint tests) in a separately authorized task.

Reason: fixture remediation is a prerequisite for the migration but is independent of it. Mixing them makes review harder and couples a test-only change to a schema change. Separate commits also allow the fixture commit to be validated on its own.

## 8. Owner decisions still required

- OD-DB002-1: migration timing.
- OD-DB002-2: NOT VALID vs plain ADD.
- OD-DB002-3: automated revocation actor representation.
- OD-DB002-4 (revised): future deletion/anonymization policy.
- OD-DB002-6: STIR whitespace parity (btrim vs JavaScript trim).

OD-DB002-5 no longer requires a decision (provisioning does not create user_permissions rows).

ODT-03 and ODT-11 remain unresolved. No owner decision is fabricated.

## 9. Not in scope

- No test or fixture modification in this task.
- No schema.prisma change.
- No migration creation.
- No database access.
- No Prisma commands.
- No Docker startup.
- No Telegram changes.
