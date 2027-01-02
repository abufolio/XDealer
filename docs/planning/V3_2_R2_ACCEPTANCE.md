# XDealer V3.2-R2 Acceptance Record

Date: 2027-01-02/03
Branch: `feat/tg-auth-02-challenge-flow`
Baseline SHA: `434e3c53b59fba52be0b87def1be0074b508e89f`
Implementation SHA: `7751d34805b2e8d81d521f2a72d190128e0c1dfe`
Authorization: owner Master Autonomy V3.2-R2. No production deploy, no DB schema/migration changes, no Redis, no new storage, no main merge, PR #6/#26 remain Draft. Database Freeze NO-GO. Production readiness NO-GO.

## 1. Coverage reconciliation and classification

| Scenario area | Classification | Evidence |
|---|---|---|
| Dealer creates offer, Store discovers it | NEW_TEST_REQUIRED -> FIXED_AND_VERIFIED | A-01, A-10 in `dealer-store-integration-mocked.spec.ts` using shared stateful fixture |
| Dealer price update reflected in Store | NEW_TEST_REQUIRED -> FIXED_AND_VERIFIED | A-02, A-10 |
| Minimum-order update does not change normalized price | NEW_TEST_REQUIRED -> FIXED_AND_VERIFIED | A-03, C-05 |
| Confirmation and freshness in Store | NEW_TEST_REQUIRED -> FIXED_AND_VERIFIED | A-04, B-05 |
| Archived offer removed from Store | NEW_TEST_REQUIRED -> FIXED_AND_VERIFIED | A-05, A-10 |
| Multiple dealer comparison | NEW_TEST_REQUIRED -> FIXED_AND_VERIFIED | A-06 |
| Piece/box/pack normalization | NEW_TEST_REQUIRED -> FIXED_AND_VERIFIED | A-07, C-04, API `normalized-price.test.ts` |
| Eligibility filters (suspended/unverified/region/out-of-stock/expired) | EXISTING_VERIFIED at API layer; backend authoritative | Existing API/PostgreSQL tests; frontend mocks do not prove backend filtering |
| Contact after offer change/archive | NEW_TEST_REQUIRED -> FIXED_AND_VERIFIED | A-09, C-06, C-08, C-09 |
| Dealer update/archive/confirm failures | NEW_TEST_REQUIRED -> FIXED_AND_VERIFIED | B-01..B-05 |
| Duplicate mutation prevention | NEW_TEST_REQUIRED -> FIXED_AND_VERIFIED | B-06; existing create double-submit test |
| Dealer input boundaries and isolation | NEW_TEST_REQUIRED -> FIXED_AND_VERIFIED | B-07, B-08 |
| Dealer session expiration | EXISTING_VERIFIED (read) + FIXED_AND_VERIFIED (mutation) | Existing `dealer-lifecycle-mocked` test; E-07 |
| Dealer RU localization | NEW_TEST_REQUIRED -> FIXED_AND_VERIFIED | B-10 |
| Store pagination | NEW_TEST_REQUIRED -> FIXED_AND_VERIFIED | C-01 |
| Search race/cancellation | EXISTING_VERIFIED (overlapping submit blocked) | Existing `store rapid search is blocked while a request is pending` |
| Product detail failures | NEW_TEST_REQUIRED -> FIXED_AND_VERIFIED | C-03 (404, 503, abort, retry) |
| Normalized price dimensions | NEW_TEST_REQUIRED -> FIXED_AND_VERIFIED | C-04, A-07, API unit test |
| Contact failure matrix | NEW_TEST_REQUIRED -> FIXED_AND_VERIFIED | C-06 (400/401/403/404/409/429/503/network) |
| Contact rate limit/cooldown | NEW_TEST_REQUIRED -> FIXED_AND_VERIFIED | C-07 |
| Contact privacy and clearing | NEW_TEST_REQUIRED -> FIXED_AND_VERIFIED | C-08, existing store journey tests |
| Store RU and session/company switching | NEW_TEST_REQUIRED / EXISTING_VERIFIED -> FIXED_AND_VERIFIED | C-10, C-11; existing switching tests |
| Admin rate limiting | IMPLEMENTATION_REQUIRED -> FIXED_AND_VERIFIED (dev/test/HTTP); production BLOCKED_WITH_EVIDENCE | D backend implementation + tests |
| Admin 429 browser feedback | EXISTING implementation verified; browser coverage NEW_TEST_REQUIRED -> FIXED_AND_VERIFIED | D-08 UZ/RU tests |
| Session/logout/back isolation | PARTIAL EXISTING + FIXED_AND_VERIFIED (back after logout, mutation expiry) | E-04, E-07; existing Store/Dealer/Admin logout and read expiry tests |
| Responsive visual QA | NEW_TEST_REQUIRED -> VERIFIED | 120 screenshots, 5 viewports, 2 languages |

## 2. Workstream A — Dealer-to-Store mocked integration

- Shared stateful fixture: `apps/web/e2e/support/dealer-store-fixture.ts`. One object holds synthetic offers, companies, and contact requests; Dealer mutations (create/update/confirm/archive) and Store reads (search/product offers/contact) use the same state. Separate Playwright browser contexts and logins are used for Dealer and Store.
- Fixture values are mathematically consistent: 1.5 L product; piece 15000 -> 10000/L; box 60000 pack 6 -> 6666.67/L. Prices are normalized to two decimal strings to match API decimal representation.
- File `apps/web/e2e/mocked/dealer-store-integration-mocked.spec.ts` (9 tests): A-01..A-07, A-09, A-10. A-08 backend-only eligibility filtering was not claimed from frontend mocks; existing API and PostgreSQL tests remain the authority.
- A-10 runs the mandated cross-module journey: Dealer login -> company select -> create offer -> Store login in a separate context -> search -> discover -> Dealer price update -> Store refresh -> updated comparison -> authorized contact -> Dealer archive -> Store refresh -> offer no longer eligible. It is explicitly mocked cross-module E2E, not PostgreSQL-backed integration.

## 3. Workstream B — Dealer regression

File `apps/web/e2e/mocked/dealer-regression-mocked.spec.ts` (9 tests): B-01 validation failure; B-02 conflict; B-03 network uncertainty/no duplicate write; B-04 archive failure matrix (403/404/409/503/network); B-05 confirmation failure without fake freshness; B-06 duplicate mutation prevention with delayed responses; B-07 input boundaries; B-08 two-company isolation; B-10 Russian lifecycle. B-09 read-time session expiration remains covered by the existing Dealer lifecycle suite and is extended for mutations by E-07.

## 4. Workstream C — Store regression

File `apps/web/e2e/mocked/store-regression-mocked.spec.ts` (17 test instances from 11 definitions): C-01 pagination; C-03 detail failures; C-04 mass/count/volume normalized prices; C-05 minimum-order independence; C-06 contact failure matrix (400, 403, 404, 409, 503 and network interruption; 429 is covered by C-07 and 401 session expiry by C-11); C-07 429 cooldown using deterministic timing and Retry-After; C-08 destination absence before success and clearing after dismiss; C-09 selected-offer targeting; C-10 Russian journey; C-11 expired session during contact. C-02 overlapping submission prevention remains covered by the existing Store journey suite.

No confirmed application defect required code changes in Store/Dealer/Admin 429 handling. Defects found and corrected were in the new synthetic fixture and test expectations (Store contact endpoint ownership semantics, two-decimal price strings, normalized price trimming, dialog button duplication, fixture contact lookup).

## 5. Workstream D — Admin rate limiting (ODR-ADMIN-08)

Implementation:
- `apps/api/src/admin/admin-rate-limiter.ts`: `ADMIN_RATE_LIMITER`, limits 300 requests / 60 000 ms rolling window, bounded per-user buckets keyed by server-authenticated canonical user UUID; invalid identity fails closed; no raw identifiers logged; no background timers.
- `InMemoryAdminRateLimiter` for development and deterministic tests; `UnavailableAdminRateLimiter` for production, whose `consume()` throws `RateLimitedException(1)` -> HTTP 429 + `Retry-After: 1` (fail closed per admin request; unrelated routes unaffected). `createAdminRateLimiter` explicitly selects based on `config.isProduction`, so production never silently uses in-memory limits.
- `apps/api/src/admin/admin-rate-limit.guard.ts`: controller-level `@UseGuards(AdminRateLimitGuard)` on `AdminController` and `AdminCompaniesReadController`. Global AuthGuard and PermissionsGuard run first; the guard reads only `requireAuthContext(request).userId`. One injected limiter instance is shared across both controllers, so there is no per-controller budget multiplication.
- Endpoint inventory: `GET /admin/companies`, `GET /admin/companies/:id` (dealer:read) and `POST /admin/companies/:id/{approve,reject,suspend,restore,reconsider}` (dealer:moderate). No new routes, permissions, DDL, migrations, Redis, or storage introduced.
- Tests: `admin-rate-limiter.test.ts` (13 tests) covers first/300th/301st request, Retry-After seconds, window recovery, independent users, cleanup, concurrency, invalid config and no in-memory production fallback. `admin-rate-limit.http.test.ts` (4 tests) covers shared budget, 429 shape/Retry-After, rejected mutation not reaching business logic, identity isolation, authorization order and self-approval protection. Existing admin HTTP tests were updated to provide the limiter; `admin-authorization.integration.test.ts` (42 tests) now wires the limiter in its real-controller Nest fixture.
- Frontend: existing Admin 429 handling (`AdminCompaniesPage`, `AdminCompanyDetailPage`, `useRateLimitCooldown`, `errors.ts`) already parses Retry-After and localizes UZ/RU. No frontend production code change was needed; `admin-rate-limit-mocked.spec.ts` adds 2 browser tests (UZ moderation 429 cooldown/recovery and RU list 429 localized feedback).

Acceptance verdicts:
- Policy interpretation: compliant with ODR-ADMIN-08 policy (300/min per authenticated admin, shared budget, 429/Retry-After).
- Development implementation: implemented and unit/HTTP verified with deterministic clock.
- Production shared enforcement: BLOCKED — shared multi-instance storage is an approved prerequisite but no storage is authorized (Redis rejected, new tables/migrations/storage not approved). Production fails closed; admin endpoints in production are not usable until this prerequisite is approved.
- Remaining prerequisites: owner-approved shared storage with multi-instance atomic semantics compatible with existing error/Retry-After contracts; production rollout verification.

## 6. Workstream E — Session and permission isolation

- Existing verified: Store logout (`cross-module-mocked`), Dealer logout, Admin logout (`admin-mocked`), protected route navigation after logout, read-time session expiration for Store/Dealer/Admin, failed refresh to login, company switching clearing data/contact result/destination, permission separation and self-approval protection in admin suites.
- New `session-isolation-mocked.spec.ts` (2 tests): E-04 browser back after Store logout cannot restore protected content; E-07 expired session during Dealer offer update returns to login with no false success and exactly one PATCH attempt.
- E-13 membership denial is enforced server-side and covered by existing API authorization/HTTP tests; frontend mocks do not claim server enforcement.

## 7. Workstream F — API contract consistency

Compared frontend clients and mock fixtures with backend controllers/DTOs:
- Dealer create/edit payloads, confirm/archive responses and Store search/offers/contact paths matched existing server contracts. No approved server contract change was made.
- Fixture corrections: contact initiation is scoped by the acting Store company id and the selected offer id (previously compared offer company to store company incorrectly); prices use API two-decimal decimal strings; 404 contact response triggers offer refresh so the UI shows the canonical empty offer state.
- Admin rate-limit contract uses existing generic `RATE_LIMITED` error and `Retry-After`; frontend parses it.
- New API unit test `normalized-price.test.ts` (9 tests) verifies volume, mass, count normalization, half-up rounding, freshness thresholds and Tashkent expiry.

## 8. Workstream G — Targeted responsive QA

- Captured 120 screenshots: 5 viewports (360x800, 390x844, 768x1024, 1366x768, 1440x900) x 2 languages (uz-Latn, ru) x 12 states (Store search, product details/offers, contact confirmation, contact result; Dealer offer list, create, edit, archive dialog; Admin list, detail, moderation dialog, rate-limit feedback).
- Programmatic inspection per capture: document scroll width <= viewport width + 1, no clipped buttons/links/inputs/selects/textareas, visible dialogs within viewport. Result: 120/120 clean; visual spot checks of RU mobile dialog, RU tablet dealer edit, UZ mobile admin rate-limit and RU desktop archive dialog showed readable layout.
- Archive: `/home/abu/Projects/XDealer/e2e-artifacts/XDealer-V3.2-R2-Visual-QA.zip` (contains `shots/`, `INDEX.md`, `manifest.json`). Archive and browser artifacts are not committed.
- No responsive defects requiring application code correction were found in the inspected states.

## 9. Validation commands and results

| Check | Command | Result |
|---|---|---|
| API unit + integration files | `cd apps/api && ./node_modules/.bin/vitest run --maxWorkers=4` | 108 passed, 1 skipped files; 1921 passed, 1 skipped tests |
| API typecheck | `cd apps/api && ./node_modules/.bin/tsc -p tsconfig.json --noEmit` | PASS |
| API build | `pnpm --filter @xdealer/api build` | PASS |
| Web typecheck | `pnpm --filter @xdealer/web typecheck` | PASS |
| Web production build | `pnpm --filter @xdealer/web build` | PASS |
| Web unit tests | `pnpm --filter @xdealer/web test` | 24 files passed; 290 tests passed |
| Root lint | `pnpm lint` | PASS |
| Boundaries | `pnpm check:boundaries` | PASS |
| Boundary negative tests | `pnpm test:boundaries` | PASS |
| Mocked Playwright (full) | `cd apps/web && pnpm exec playwright test --project=chromium-mocked` | 145 passed, 0 failed, 0 skipped, 0 flaky |
| New mocked specs (subset reruns) | 4 new spec files + session isolation | PASS; cross-module spec ran green repeatedly |
| `git diff --check` | `git diff --check` | PASS |
| PostgreSQL-backed tests | CI job API PostgreSQL integration | PASS on implementation CI run |

Mocked Playwright baseline 106 -> final 145 (+39 tests: A 9, B 9, C 17, D browser 2, E 2). Visual capture spec was temporary and deleted before commit.

## 10. Delivery and CI

Commits (branch `feat/tg-auth-02-challenge-flow`):
- `e7d0eed` feat(api): enforce approved administrative rate limits
- `484f801` test(api): verify admin rate limit contracts and pricing normalization
- `44c65c9` test(e2e): verify shared Dealer-to-Store mocked journeys
- `f21d444` test(web): close Dealer lifecycle regression gaps
- `658f7a2` test(web): strengthen Store comparison and contact regression coverage
- `3305733` test(e2e): verify session isolation and admin rate-limit feedback
- `7751d34` test(api): wire admin limiter in authorization integration module
- Documentation commit: `docs: record V3.2-R2 acceptance evidence` (this file)

CI:
- Run `53358848322` on `3305733`: API PostgreSQL integration PASS, Web E2E (mocked) PASS, Verify FAILED. Root cause: `admin-authorization.integration.test.ts` builds the real admin controllers but lacked the new guard/limiter providers, causing Nest initialization failure/SIGABRT. Fixed in `7751d34` by providing `InMemoryAdminRateLimiter` and `AdminRateLimitGuard` in the fixture; all 42 tests pass locally.
- Run `53359427269` on `7751d34`: ALL PASS. Verify: API tests 1921 passed / 1 skipped (108 passed + 1 skipped files), including `admin-rate-limit.http.test.ts` (4), `admin-rate-limiter.test.ts` (13), `normalized-price.test.ts` (9); web unit 290/290; shared 10/10. Web E2E (mocked): 145 passed, including all A-01..A-10, B-01..B-10, C-01..C-11, D-08 and E-04/E-07 specs. API PostgreSQL integration: 23 files / 288 tests passed plus required Telegram SIGTERM subprocess test.
- Final documentation commit CI run is recorded in the V3.2-R2 final report.

## 11. Remaining blockers

- Database Freeze NO-GO: no persistent local DB access; PostgreSQL validation only in disposable CI.
- Production shared Admin rate-limit storage not approved; production admin limiter fails closed and remains production-unverified.
- Live Telegram bootstrap, real SMS/Telegram calls remain off/unverified.
- Production readiness NO-GO; PR #6/#26 Draft.
