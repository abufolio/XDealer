# Engineering status

Telegram 1B.8A offline review on Draft PR [6](https://github.com/abufolio/XDealer/pull/6). At takeover, local and remote 5f6ea69 matched. [CI 52320039918](https://github.com/abufolio/XDealer/actions/runs/52320039918) passed Verify, API PostgreSQL and mocked web E2E.

- 1B.1–5 include schema, inbox, strict ingress, worker, poller and localized commands. [1B.6 and 1B.7 evidence](../database/TELEGRAM_PHASE_1B_6_VERIFICATION_REPORT_V1.md) is technical. Formal closure remains separate.
- 1B.8A includes fetch adapter, owner policy and offline tests. Live bootstrap is inactive. Offline owner checks now run before normalization and include queued work. Local lint, boundaries, typecheck, API build and 1,524 API tests passed. SIGTERM runs separately in CI. P01–P14 are now registered integration cases. [Run 52448926815](https://github.com/abufolio/XDealer/actions/runs/52448926815) on 34ffc02 passed 269 PG tests across 20 files including all 14 owner tests, required SIGTERM 1/1 and mocked E2E 13/13. P06/P09 now exercise Nest poller startup after owner rotation and signal cancellation. [Run 52449563790](https://github.com/abufolio/XDealer/actions/runs/52449563790) on 20ff64f passed the same counts. Local PostgreSQL was not run.
- Store contact retry and stale confirmation fixes live on independent [Draft PR #7](https://github.com/abufolio/XDealer/pull/7), based on main. Local web lint, typecheck, build, 139 tests and 14 mocked E2E passed. Follow-up 64419e5 corrected mock per-liter prices for a six-bottle box and checked contact attribution. Backend pricing was unchanged.
- Dealer offer lifecycle hardening lives on independent [Draft PR #8](https://github.com/abufolio/XDealer/pull/8) (`fix/dealer-offer-lifecycle-stale-responses` from `main`, head `e11033c`). Web changes clear detail and create views on company or offer changes, ignore stale mutation responses and errors, abort superseded product searches, remove the duplicate availability control, and add 9 unit tests plus 2 mocked E2E tests. API changes lock the offer row (`lockAndFindOffer`) for edit, confirm and archive, with unit coverage and a PostgreSQL concurrent edit/archive test. Local web tests 147/147, mocked E2E 15/15, API dealer unit tests 21/21, API typecheck/build, lint and boundaries passed. Unmount cleanup now invalidates pending mutation generations on the create and detail screens, with 5 new regression tests. [CI 52928622947](https://github.com/abufolio/XDealer/actions/runs/52928622947) on `e11033c` passed Verify, API PostgreSQL integration and mocked web E2E.
- No live access or production approval. Database Freeze NO-GO. See [backlog](ENGINEERING_BACKLOG.md) for acceptance criteria and [handoff](SESSION_HANDOFF.md) for the active checkpoint.

## 2027-01-02 Master Autonomy V3
- Branch: `feat/tg-auth-02-challenge-flow`, HEAD `9fde69a`.
- Milestone F completed: browser Telegram authentication flow (API client + UI + messages).
- Checks: root lint, web typecheck/build, API typecheck, boundaries PASS.
- Hosted CI run `53329930051`: Verify/API PostgreSQL/Web E2E all success.
- Database Freeze remains NO-GO; production readiness remains NO-GO.

## 2027-01-02 Master Autonomy V3.2-R2
- Branch: `feat/tg-auth-02-challenge-flow`; baseline `434e3c5`, implementation `7751d34`.
- Dealer-to-Store mocked integration (shared stateful fixture, A-01..A-07/A-09/A-10), Dealer regression (B-01..B-08/B-10), Store regression (C-01..C-11), session isolation (E-04/E-07) and Admin 429 browser feedback added: 39 new mocked tests; full mocked Playwright 145/145 passed (baseline 106).
- ODR-ADMIN-08 implemented: 300 req/min per authenticated admin UUID, shared controller guard budget, deterministic in-memory dev/test limiter, production fail-closed until approved shared storage exists. Admin unit/HTTP tests and authorization integration fixture updated; full API suite 1921 passed, 1 skipped.
- Web unit 290/290; web/API typecheck and builds, lint, boundaries, boundary negative tests passed. Visual QA: 120 screenshots across 5 viewports, 2 languages, 12 states; archive `e2e-artifacts/XDealer-V3.2-R2-Visual-QA.zip` (untracked).
- CI run `53359427269` (implementation `7751d34`): Verify PASS, API PostgreSQL integration PASS, Web E2E mocked PASS. Details in [V3.2-R2 acceptance record](../planning/V3_2_R2_ACCEPTANCE.md).
- Production shared Admin rate-limit storage remains BLOCKED/not approved; production readiness NO-GO; Database Freeze NO-GO; PR #6/#26 Draft.

## 2027-01-02 Master Autonomy V3.2
- Branch: `feat/tg-auth-02-challenge-flow`.
- V3.2 cycle: admin visual regression remediated (capability heading expectation corrected to `Sizning vakolatlaringiz` / `Ваши полномочия`). Both previously failing visual tests now pass (2/2).
- Store/dealer/admin modules inspected against existing tests; web unit 290/290 pass, mocked Playwright 67/67 pass, visual Playwright 63/63 pass.
- Quality gates: pnpm lint 0 errors, pnpm check:boundaries 0 violations, pnpm test:boundaries pass, web/api typecheck pass, web/api build pass.
- Integration (real DB-backed) tests remain not runnable locally under Database Freeze; reported as unexecuted.
- Database Freeze NO-GO; production readiness NO-GO; PR #6/#26 Draft.

## 2027-01-02 Master Autonomy V3.1
- Branch: `feat/tg-auth-02-challenge-flow`.
- Telegram frontend recovery (Phase B): hardened TelegramLoginFlow — bounded polling with server expiry, bounded network retry/backoff, request cancellation and stale-response isolation, duplicate-completion guard, safe bot deep link validation, conflict error preservation, fullName validation, rate-limit cooldown, local expiry guard.
- Telegram tests (Phase C): added `src/lib/api/auth.test.ts` (11), `src/features/auth/TelegramLoginFlow.test.tsx` (15), and `e2e/mocked/telegram-auth-mocked.spec.ts` (8). Web unit tests pass (24 files). Mocked Playwright Telegram scenarios pass (8/8).
- Client transport: `isAbortError` now treats only our own aborted signal as abort, so transport failures classify as network errors (retryable). Boundaries/lint pass.
- Store/dealer/admin: inspected; existing implementations and tests verified; no new gaps requiring code changes in this cycle beyond existing branches.
- Visual QA: 2 pre-existing admin visual failures (capability heading after retry) remain; not introduced by this change.
- Database Freeze NO-GO; production readiness NO-GO; PR #6 and PR #26 remain Draft.
