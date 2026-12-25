# Post-Lint Semantic Review V1

Date: 2026-12-24

Repository: `~/Projects/XDealer`

Baseline HEAD: `8896f83c04efbe93f90d05a792c06bd1ae33600a`

Review mode: read-only. No application source, test, Prisma schema, migration, CI configuration, or production system was changed. This report is the only new artifact.

## 1. Executive verdict

**Semantic review verdict: CONDITIONAL PASS**

No blocking semantic regression was found in the current uncommitted changes. The boundary factory, TypeScript fix, ESLint configuration change, and lint/type cleanup preserve observed runtime behavior in the reviewed code.

The verdict is conditional because hosted GitHub Actions has not run. The local evidence recorded in the roadmap was not rerun during this read-only review. `REL-001` and `FE-002` remain `PARTIALLY COMPLETE`. Overall Production Readiness remains `FAIL`.

Follow-up (2026-12-24): the three actionable low findings F-01, F-02, and F-03 are resolved locally. See §8. The semantic verdict remains CONDITIONAL PASS because hosted CI is still not verified.

**Hosted CI verification: NOT VERIFIED**

## 2. Reviewed files and scope

The review covered all 66 tracked modified files in `git diff HEAD` and all 3 untracked files at review time.

Reviewed groups:

- CI and documentation: `.github/workflows/ci.yml`, `docs/backend/AUTHENTICATION.md`, `docs/infrastructure/DEPLOYMENT.md`, `docs/infrastructure/MONITORING.md`, `docs/planning/PRODUCTION_REMEDIATION_ROADMAP_V1.md`.
- Shared and lint configuration: `packages/shared/src/contracts/authorization-catalog.test.ts`, `packages/config/eslint/base.mjs`.
- API production source: `apps/api/src/admin/admin.service.ts`, `apps/api/src/admin/authorization-catalog.provisioning.ts`, `apps/api/src/audit/audit.module.ts`, `apps/api/src/auth/devsms-otp-delivery.provider.ts`, `apps/api/src/auth/otp.service.ts`, `apps/api/src/auth/refresh-token.repository.ts`, `apps/api/src/company-members/company-members.service.ts`, `apps/api/src/dealer-offers/dealer-offers.repository.ts`, `apps/api/src/dealer-offers/dealer-offers.service.ts`, `apps/api/src/dealer-offers/dto/list-offers-query.dto.ts`, `apps/api/src/health/health.controller.ts`, `apps/api/src/prisma/prisma.service.ts`, `apps/api/src/products/products.service.ts`.
- API tests: all modified `*.test.ts` files under `apps/api/src`, plus untracked `apps/api/src/database/partial-unique-indexes.pg.test.ts` and `apps/api/src/graceful-shutdown.test.ts`.
- Web source and tests: all changed files under `apps/web/src`, `apps/web/e2e`, `apps/web/playwright.config.ts`, plus untracked `apps/web/e2e/mocked/auth-mocked.spec.ts`.
- Hallmark tooling scripts: `.agents/skills/hallmark/scripts/capture.mjs`, `sloplint-render.mjs`, `sloplint.mjs`.
- Existing waves: CI jobs, `DB-003` driver-adapter metadata change, `REL-002` concurrency test, `REL-004` shutdown lifecycle change, `REL-005` readiness documentation/tests, and new mocked auth E2E test were included in the review.

I also checked repository scripts in root `package.json`, `apps/api/package.json`, `apps/web/package.json`, and `packages/shared/package.json` against the roadmap and CI commands.

## 3. Confirmed safe changes

### 3.1 Audit composition factory

Reviewed `apps/api/src/audit/audit.module.ts:12-19` against `audit.service.ts` and `audit.repository.ts`.

- `AuditRepository` remains encapsulated. It is still a private implementation detail of the audit module and is not exported through the module's Nest exports. Boundary rules still allow only the audit module public entries.
- `createAuditService()` returns only `AuditService`. It does not expose `AuditRepository`, redaction helpers, or database internals.
- No production module calls the factory. A repository search found only the two PostgreSQL tests. The Nest module still declares the same `providers` and `exports`.
- The factory does not create accidental production service instances. `AuditRepository` is stateless and has no Prisma client, connection pool, transaction ownership, or mutable cache. `AuditService` has no mutable instance state.
- The factory does not bypass required production DI configuration. `AuditService` requires only `AuditRepository`, which has no configuration or scoped provider. Direct construction is equivalent for the integration-test use.
- The integration-test use is architecturally appropriate. It replaces private imports with a public composition seam and keeps the repository private. The helper currently lives in production module code; this is a small test-support seam. If the boundary policy later adds a dedicated test-support entry, the helper can move there without changing behavior.
- Audit transactions and error propagation are unchanged. `audit.service.ts` and `audit.repository.ts` were not modified. `AuditService.record` still uses the caller-owned transaction client. The PostgreSQL tests still verify rollback when audit insertion fails.

The factory is a low-risk architectural observation, not a blocking defect. See F-04.

### 3.2 NestJS metadata and ESLint configuration

Reviewed `packages/config/eslint/base.mjs:23-53` and every import changed by the lint cleanup.

- Decorated API controller and provider dependencies retain value imports where runtime reflection is required. Examples checked:
  - `DealerOffersService` still value-imports `DealerOffersRepository`, `AuditService`, and `CLOCK`.
  - `ProductsService` still value-imports `PrismaService` and `AuditService`.
  - `HealthController` still value-imports `PrismaService`.
  - `AdminService` still value-imports `AdminRepository`, `AuditService`, and `AUTHORIZATION_PROVIDER`.
  - `CompanyMembersService` still value-imports its injected repositories and services.
  - `OtpAuthService` still value-imports `CLOCK` and `OTP_RATE_LIMITER`, and keeps the runtime string token for the delivery provider.
  - `AuthModule` keeps value imports for the provider classes and injection tokens.
- DTO classes keep value imports for generated enums and keep class-validator decorators. Removed `IsString` in `list-offers-query.dto.ts` was unused. Production service files use `import type` only for DTO type annotations, not for controller `@Body()` or `@Query()` metadata. Controllers still import DTO classes as values.
- No decorated production class dependency was changed to a type-only import. Type-only imports were limited to interfaces, type aliases, test doubles, generated Prisma types, and non-decorated type annotations.
- `projectService` is configured with `tsconfigRootDir` set to the repository root. The project service resolves package tsconfigs for each package.
- `allowDefaultProject` contains exactly five files that are not part of package tsconfigs: two Hallmark fixture TSX files, `apps/api/prisma.config.ts`, `apps/api/vitest.config.ts`, and `apps/api/vitest.integration.config.ts`. The list is narrow and each entry is justified.
- The configured rules remain `@typescript-eslint/consistent-type-imports: error` and `@typescript-eslint/no-unused-vars: error`. No rule, severity, ignore pattern, or compiler setting was weakened.
- No active React hook rule was disabled. The removed `eslint-disable-next-line react-hooks/exhaustive-deps` comments referenced a plugin that is not configured. The hook dependency arrays themselves did not change.

### 3.3 Type safety and test doubles

- No `as any` remains in `apps/api/src`, `apps/web/src`, `apps/web/e2e`, `packages/shared/src`, `packages/config/eslint`, or `.agents/skills/hallmark/scripts` for the inspected TypeScript and MJS files.
- Prisma enums, `Prisma.TransactionClient`, `Prisma.Decimal`, and generated enum values replaced broad casts in production services and PostgreSQL tests. Runtime values are the same string enum values.
- Remaining `unknown as` and `as never` assertions are concentrated in test doubles and deliberately invalid fixtures. Production source uses narrow assertions or real types.
- `ProductService` list-row test fixture now uses `Prisma.Decimal` and `.toFixed(3)` for the `Decimal(12,3)` database format. This preserves the existing `'1500.000'` and `'1234.567'` test expectations and does not touch production code.
- `dealer-offers.service.test.ts` keeps a narrow `malformedOffer` helper for invalid timestamp fixtures. The valid-enum tests now use real enum values without casts.
- `otp-audit.test.ts` uses optional chaining for the captured audit argument. The second assertion still fails if no audit call occurred, so the privacy test remains effective.

### 3.4 API semantic review

- OTP: `otp.service.ts` only removed an unused `NotFoundException` import. OTP creation, cooldown, rate limiting, delivery outcome handling, verification, grant issuance, audit payloads, and transaction boundaries are unchanged.
- Provider delivery outcomes: `devsms-otp-delivery.provider.ts` only moved the `OtpDeliveryResult` import to a type-only import. Request, timeout, status mapping, and outcome mapping are unchanged.
- Authorization: `admin.service.ts` added nested Prisma 7 driver-adapter error metadata handling. It still reads only explicit index names and still ignores `meta.target`. Unit tests cover unknown and retry paths. `authorization-catalog.provisioning.ts` only removed an unused type import.
- Company membership: `company-members.service.ts` changed `tx: any` to `tx: Prisma.TransactionClient` and removed unused injection-token/type imports. Membership provisioning, authorization checks, cleanup, and transaction behavior are unchanged.
- Dealer offers: repository query fields now use generated enum types. Service casts were removed. `nextSellingUnit` and `nextAvailability` now use existing enum values instead of `String(...)`; Prisma enum runtime values are strings, so behavior is unchanged. Transaction and audit rollback tests remain.
- Product search and product writes: removed `as any` casts around DTO enum values and status literals. Values are identical runtime enum strings. Product search SQL, pagination, validation, and audit behavior are unchanged.
- Database errors: `PrismaService` now implements `OnApplicationShutdown` instead of `OnModuleDestroy`. The documented and tested order closes HTTP first, then disconnects Prisma, then ends the pool. Unit tests and `graceful-shutdown.test.ts` cover normal shutdown and disconnect failure. This is an intentional `REL-004` change, not a lint rewrite.
- Health readiness: `health.controller.ts` received a documentation comment only in the recorded diff. The existing readiness behavior and contracts are covered by tests.
- Audit behavior: `audit.service.ts` and `audit.repository.ts` are unchanged. Only the public composition helper was added.

### 3.5 Web semantic review

- `DealerOfferCreateScreen.tsx`, `DealerOfferDetailScreen.tsx`, `OfferComparisonCard.tsx`, and test files changed only unused imports, stale lint comments, or unused state setter removal. Event handlers, validation, API calls, and JSX behavior are unchanged.
- `DealerOfferDetailScreen.tsx:63` now declares `const [reloadToken] = useState(0)`. The baseline never called `setReloadToken`; it was already unused. The effect dependency still includes the constant token. This is pre-existing dead state, not a new regression.
- `DealerOffersScreen.tsx`, `ProductOffersScreen.tsx`, and `StoreSearchScreen.tsx` keep their exact dependency arrays. Only stale unmounted rule comments were removed. No runtime hook behavior changed.
- `ProductOffersScreen.test.tsx` and `DealerOffersScreen.test.tsx` only removed unused test imports.
- `client.test.ts` uses a type-only `ApiClient` import for type annotations.
- `contact-links.ts` only removed an unused `TELEGRAM_PATTERN` constant. Phone and destination validation functions are unchanged.
- Mocked E2E files only replaced inline `import('@playwright/test').Page` type annotations with `type Page` imports. No test flow or mock handler changed.
- `auth-mocked.spec.ts` adds a phone login test that checks URL, visible company buttons, and one request each to `/auth/otp/request`, `/auth/otp/verify`, and `/auth/complete`.
- No visual tests were performed during this review. Do not treat the web review or mocked E2E evidence as visual acceptance.

### 3.6 Hallmark tooling and documentation

- `capture.mjs` removed an unused variable assignment; screenshots are still awaited.
- `sloplint-render.mjs` replaced destructuring with a shallow copy and key deletion. The emitted finding object has the same fields for plain objects.
- `sloplint.mjs` removed unused locals only.
- Documentation updates in `AUTHENTICATION.md`, `DEPLOYMENT.md`, and `MONITORING.md` match the current scripts and documented readiness contract.
- No Prisma schema or migration file is modified or untracked.

## 4. Potential regressions and findings

No confirmed runtime regression was found in the changed application behavior. The findings below are low-severity risks, test weaknesses, or architecture advisories.

| ID | Severity | Finding | Evidence and line references | Required fix |
|---|---|---|---|---|
| F-01 | Low | Web E2E starts Next with `pnpm start` while the web app uses `output: 'standalone'`. **Resolved locally.** | `apps/web/package.json:9` now starts `node scripts/start-standalone.mjs`. `apps/web/scripts/start-standalone.mjs:5-35` copies `.next/static` (and optional `public`) into `.next/standalone/apps/web`, then imports the standalone `server.js` with `127.0.0.1:3000`. `apps/web/playwright.config.ts:43` keeps `command: 'pnpm start'`, which now matches the standalone runtime. `CI=1 pnpm test:e2e:mock` passed 13 tests with no Next start warning. Hosted behavior remains unverified. | No blocking fix remains. Hosted `web-e2e` run is still required for `FE-002`. |
| F-02 | Low | Refresh-token concurrency test has an optional-chain assertion weakness. **Resolved locally.** | `apps/api/src/auth/refresh-token.pg.test.ts:165-176` now asserts `oldRow` exists, `oldRow?.replacedBy` is a string, `session` exists, and `session?.revokedAt` is a `Date`. Five repeated focused PostgreSQL runs passed 2 files / 16 tests each, and full `test:pg` passed 12 files / 130 tests. | No production fix. Hosted CI run is still required. |
| F-03 | Low | New partial-unique-index test uses a broad whole-input cast for seed data. **Resolved locally.** | `apps/api/src/database/partial-unique-indexes.pg.test.ts:79,98-108` removes `as never`. `SeedUserOverrides = Partial<Pick<Prisma.UserUncheckedCreateInput, 'status' | 'deletedAt'>>`, and `seedUser` uses `UserStatus.active`. Typecheck and repeated PostgreSQL runs passed. | No production fix remains. |
| F-04 | Advisory | Test-only factory lives in production audit module code. | `apps/api/src/audit/audit.module.ts:12-19`. Only the two PG tests import it. It returns only `AuditService`, and the repository is stateless. | No required fix. If architecture introduces a dedicated test-support public entry, move the helper there. Current placement preserves audit encapsulation and boundary rules. |
| F-05 | Advisory | `allowDefaultProject` is a fixed five-file list. | `packages/config/eslint/base.mjs:29-41`. Current lint has no parser errors. New TypeScript config or fixture files outside package tsconfigs will fail lint until the list is updated. | No required fix. Keep the list narrow and update it intentionally when new outside-project files are added. |

### 4.1 Pre-existing observations, not regressions

- `apps/web/src/features/dealer-offers/DealerOfferDetailScreen.tsx:63`: `reloadToken` has no setter. The baseline also had no `setReloadToken` call. This is a pre-existing dead state variable and not caused by the cleanup.
- `apps/web/src/features/dealer-offers/DealerOfferCreateScreen.tsx:133-136`: the effect dependency list is unchanged. Only an unmounted-rule comment was removed. If React hook lint rules are added later, this existing dependency pattern should be reviewed then.
- `apps/api/src/admin/company-verification.pg.test.ts:63-75` and other PostgreSQL tests still use broad `as never` casts for constructed test doubles. This pattern predates the lint cleanup. It does not affect production runtime.
- The baseline audit report `docs/audits/PRODUCTION_READINESS_AUDIT_V1.md` still describes CI without PostgreSQL or E2E jobs. The roadmap records the later workflow additions and the partial status. The audit report is historical and was not edited.

### 4.2 Follow-up closure

F-01, F-02, and F-03 are resolved locally in §8. F-04 and F-05 remain advisories. Hosted CI is still NOT VERIFIED.

## 5. Required fixes

No blocking source fix is required by this semantic review.

Follow-up status (2026-12-24):

1. F-01 is resolved locally. `pnpm start` now launches the built Next.js standalone server after copying `.next/static` and optional `public` assets.
2. F-02 is resolved locally. The concurrency assertion now fails for missing rows, missing successor links, and missing revocation timestamps.
3. F-03 is resolved locally. The seed helper uses a typed Prisma input subset with no `as never` cast.
4. F-04 and F-05 remain architectural and maintenance advisories. Do not weaken boundary or lint rules to address them.

## 6. CI and test evidence

### 6.1 Roadmap and script consistency

Checked roadmap §13 and §14 commands against repository scripts:

- `pnpm check:boundaries` → root script `node scripts/check-boundaries.mjs`.
- `pnpm typecheck` → root recursive `typecheck`; shared, API, and web scripts exist.
- `pnpm lint` → root script `eslint .`.
- `pnpm test` → root recursive `test`; shared, API, and web test scripts exist.
- `pnpm build` → root recursive `build`; shared, API, and web build scripts exist.
- `pnpm test:boundaries` → root script runs `verify-dependency-rules.mjs` and `verify-manifest-rules.mjs`.
- `pnpm test:e2e:mock` → root forwards to `@xdealer/web` Playwright mocked project.
- `pnpm --filter @xdealer/shared build` → shared package has `build`.
- `pnpm --filter @xdealer/api exec prisma db push` → API has Prisma CLI dependency and `prisma.config.ts`.
- `pnpm --filter @xdealer/api test:pg` → API script runs `prisma generate && vitest run --config vitest.integration.config.ts`.
- `.github/workflows/ci.yml` uses the same commands in `verify`, `api-postgres`, and `web-e2e`. No secret or write permission is configured.

### 6.2 Evidence status

- The roadmap records local passes for boundary checks, typecheck, lint, unit tests, build, boundary negative tests, mocked E2E, and PostgreSQL integration tests.
- Recorded PostgreSQL evidence is 12 files and 130 tests against a disposable `postgres:16` database.
- Recorded unit evidence is shared 2 files / 6 tests, web 14 files / 138 tests, API 70 files / 1079 tests.
- Recorded mocked E2E evidence is 13 passing tests.
- The original read-only review did not rerun the build or test suites. Follow-up verification for F-01, F-02, and F-03 is recorded in §8.
- No GitHub Actions run was performed or observed. Do not claim CI passed.
- `REL-001` and `FE-002` remain `PARTIALLY COMPLETE` in the roadmap.
- All seven P0 findings remain open and NOT VERIFIED. `DB-001` migration replay remains blocked. Overall Production Readiness remains `FAIL`. No finding severity was changed.

## 7. Overall recommendation

**CONDITIONAL PASS for the semantic review.**

Accept the change set as semantically sound for the next verification step. F-01, F-02, and F-03 are resolved locally. Do not close `REL-001` or `FE-002`, and do not claim production readiness, until a real GitHub Actions run succeeds.

## 8. Follow-up remediation (2026-12-24)

### 8.1 F-01 — Next.js standalone E2E startup

- Confirmed configuration: `apps/web/next.config.mjs:9` sets `output: 'standalone'` and `outputFileTracingRoot` to the workspace root. `apps/web` has no `public` directory in this repository.
- Confirmed build output: `apps/web/.next/standalone/apps/web/server.js` exists. `apps/web/.next/standalone/apps/web/.next/required-server-files.json` reports `relativeAppDir: "apps/web"` and `output: "standalone"`. The standalone tree initially contains no `.next/static` or `public` directory.
- Confirmed runtime rules: installed Next.js docs (`next/dist/docs/app/api-reference/config/next-config-js/output.md`) state that standalone `server.js` is the supported runtime, does not copy `public` or `.next/static` by default, and reads `PORT` and `HOSTNAME`.
- Confirmed production layout: `docker/production/Dockerfile.web` copies standalone output to `/app`, copies `.next/static` to `/app/apps/web/.next/static`, and starts `node server.js` from `/app/apps/web`.
- Change: `apps/web/package.json:9` now runs `node scripts/start-standalone.mjs`. New `apps/web/scripts/start-standalone.mjs` checks for the standalone build, copies `.next/static` to `.next/standalone/apps/web/.next/static`, copies `public` only when it exists, forces `NODE_ENV=production`, `HOSTNAME=127.0.0.1`, `PORT=3000`, and imports the standalone `server.js`. `apps/web/playwright.config.ts:43` still runs `pnpm start`, which now starts the standalone runtime. No CI YAML change was needed.
- Evidence: after a fresh `pnpm build`, `CI=1 pnpm test:e2e:mock` exited 0 with 13 tests passed. The web server printed `node scripts/start-standalone.mjs`; the Next standalone warning is gone. `apps/web/.next/standalone/apps/web/.next/static` exists with `chunks`, `media`, and build asset directory after startup.

### 8.2 F-02 — Refresh-token assertion

- Change: `apps/api/src/auth/refresh-token.pg.test.ts:165-176` now asserts `oldRow` is not null, `oldRow?.replacedBy` equals `expect.any(String)`, `session` is not null, and `session?.revokedAt` equals `expect.any(Date)`. The test still checks one success, one 401 `AUTH_REFRESH_REUSE` failure, rotated token, zero active tokens, and full session revocation.
- Evidence: disposable local PostgreSQL 16 on `127.0.0.1:55435` (`xdealer_test`, local test credential, removed after the run): `prisma db push` exit 0. Focused PostgreSQL run passed 5 times in a row: each run 2 files / 16 tests, exit 0. Full `pnpm --filter @xdealer/api test:pg` passed 12 files / 130 tests, exit 0.

### 8.3 F-03 — PostgreSQL fixture typing

- Change: `apps/api/src/database/partial-unique-indexes.pg.test.ts:79,98-108` removes `as never`. It imports `UserStatus` and defines `SeedUserOverrides = Partial<Pick<Prisma.UserUncheckedCreateInput, 'status' | 'deletedAt'>>`. `seedUser` sets `status: overrides.status ?? UserStatus.active` and adds `deletedAt` only when supplied. No broad cast remains in this file.
- Evidence: `pnpm typecheck` exit 0; focused PostgreSQL runs passed 5 times; full `test:pg` passed 12 files / 130 tests, exit 0.

### 8.4 Final local verification

- `pnpm typecheck`: exit 0; shared, API, and web Done.
- `pnpm build`: exit 0; shared, API, and web builds passed.
- `pnpm lint`: exit 0.
- `CI=1 pnpm test:e2e:mock`: exit 0; 13 passed.
- `pnpm test:boundaries`: exit 0; 14 negative cases across 12 rules passed, 16 violations detected.
- Disposable PostgreSQL focused runs: 5 runs × 2 files / 16 tests, all exit 0. Full `test:pg`: 12 files / 130 tests, exit 0. Container removed.
- `git diff --check`: exit 0.
- No Prisma schema or migration change. No commit or push. No production access, external provider call, SMS, or real credential.
- Hosted GitHub Actions was not run. `REL-001` and `FE-002` remain `PARTIALLY COMPLETE`. All seven P0 findings remain open and NOT VERIFIED. Overall Production Readiness remains `FAIL`.
