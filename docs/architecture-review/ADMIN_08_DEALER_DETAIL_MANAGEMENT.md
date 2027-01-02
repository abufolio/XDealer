# ADMIN-08 — Dealer Detail, Moderation Management and ADMIN-07A Final Corrections

- **Date:** 2027-01-02
- **Baseline implementation HEAD:** `feat/admin-07-dealer-management-list` @ `66a9301708f13deb05c58f810c359d79d96e9a7c`
- **Baseline `origin/main`:** `bf443c7cbb3c356ab550da6819c530e53d8743ff` (unchanged)
- **Implementation branch:** `feat/admin-08-dealer-detail-management`
- **Validation branch:** `validation/admin-08-hosted-ci` (matched to the implementation HEAD, Draft validation-only PR)
- **Scope:** frontend admin dealer detail and five moderation workflows, remaining ADMIN-07A corrections, regression tests and visual QA. No backend, schema, permission, CI, dependency or deployment changes. No ADMIN-09 or Telegram authentication work.

## 1. Verified baseline and contract findings

The backend routes and DTOs were verified from source before UI work:

- Read controller: `apps/api/src/admin/admin-companies-read.controller.ts`
- Moderation controller: `apps/api/src/admin/admin.controller.ts`
- Moderation service: `apps/api/src/admin/admin.service.ts`
- DTOs: `apps/api/src/admin/dto/*.ts`

### 1.1 Read endpoint

`GET /api/v1/admin/companies/:companyId`

- Permission: `dealer:read`, platform scope (controller-level `@RequirePermission('dealer:read', { scope: 'platform' })`).
- Invalid UUID: `400` from `ParseUUIDPipe`; the frontend validates the UUID before issuing any request.
- Missing, deleted or non-dealer company: generic `404` (no existence disclosure).
- Response DTO (explicit allowlist, no object spread):

```json
{
  "data": {
    "id": "<uuid>",
    "name": "string",
    "type": "dealer",
    "status": "pending | verified | rejected | suspended | inactive",
    "regionId": "<uuid> | null",
    "logoUrl": "string | null",
    "createdAt": "ISO-8601",
    "updatedAt": "ISO-8601",
    "maskedPhone": "string | null",
    "maskedStir": "string | null"
  }
}
```

Only these fields are displayed. STIR and phone are shown only through the backend-approved masked values. No internal user IDs, raw audit metadata, moderation notes, Telegram identity or unmasked tax/phone data are rendered. `regionId` is not shown because region names are deferred (DB-006) and raw UUIDs are not business information.

### 1.2 Moderation endpoints

All five routes use `POST /api/v1/admin/companies/:companyId/<action>`, require `dealer:moderate` with platform scope, return HTTP `201`, and use the minimal response contract:

```json
{ "data": { "id": "<company uuid>", "status": "<resulting status>" } }
```

| Action | Endpoint | Valid source | Result | Reason field | Reason validation |
|---|---|---|---|---|---|
| Approve | `POST .../:companyId/approve` | `pending` | `verified` | optional | trimmed; if present, string 1–255 |
| Reject | `POST .../:companyId/reject` | `pending` | `rejected` | required | trimmed; string 1–255; missing reason rejected in service with 422, invalid DTO with 400 |
| Suspend | `POST .../:companyId/suspend` | `verified` | `suspended` | required | trimmed; string 1–255; missing reason rejected in service with 422, invalid DTO with 400 |
| Restore | `POST .../:companyId/restore` | `suspended` | `verified` | optional | trimmed; if present, string 1–255 |
| Reconsider | `POST .../:companyId/reconsider` | `rejected` | `pending` | optional | trimmed; if present, string 1–255 |

Service behavior verified in `transitionCompany`:

- Authorization is re-checked inside the service (`dealer:moderate`, platform).
- Company row is locked in a transaction; missing/deleted/non-dealer → `404`.
- Self-moderation (actor is `primaryUserId`) → `403`.
- Active membership of the target company by the actor → `403`.
- Invalid source status → `409` (concurrent modification protection via row lock).
- Every transition writes an audit record with `before`/`after` snapshots and the reason where applicable.
- Admin moderation/read controllers have no endpoint-specific rate-limit policy; HTTP `429` is still handled generically with `Retry-After`.

## 2. Detail route and navigation

- Route: `apps/web/app/admin/companies/[companyId]/page.tsx` → `/admin/companies/<company-uuid>`.
- Dealer names in the desktop table and mobile cards are `next/link` links; no clickable table rows and no full-document reloads.
- Header breadcrumb is hidden on the detail route; the detail content renders `Bosh sahifa / Dilerlar / [Company name]` with the list link and the company name as the current leaf. The return link (`Dilerlar ro‘yxatiga qaytish`) is present in loading, error, denied and loaded states.
- List state (search, status, page, limit, sort field/order, scroll position) is kept in a memory-only module (`adminCompanyListState.ts`) keyed to the session generation. Nothing is written to URL parameters, `localStorage` or `sessionStorage`; a new session starts with a clean list state.
- Returning via the explicit link or browser Back restores the previous query and page; browser Forward reopens the detail with the same in-memory session.

## 3. Authorization matrix and UX

| Caller | Detail/list | Moderation | Frontend behavior |
|---|---|---|---|
| Unauthenticated | Redirect to login | None | No protected dealer requests; direct detail URL returns to login with `returnTo` |
| No `dealer:read` | Denied | Not applicable | Stable access-denied panel; zero dealer requests |
| `dealer:moderate` only | Denied | Not shown | Denied UX without read access; zero dealer detail/list requests |
| `dealer:read` only | Allowed | Hidden | Read-only note; no moderation buttons; zero mutation requests |
| `dealer:read` + `dealer:moderate` | Allowed | Valid actions only | Backend remains the authorization authority |
| Permission revoked mid-session | Content cleared / profile refreshed | Dialog closed | Bounded profile refresh pattern; stale responses ignored |

Read `403` uses the existing bounded `/auth/me` refresh (one automatic refresh per session generation, already established in ADMIN-07A) and clears protected state. Operation `403` stays inside the moderation dialog with a localized error; it does not trigger `refreshProfile()` so the detail screen is not unmounted and no `/auth/me` loop occurs. Unknown or missing permissions never grant access client-side.

## 4. Moderation actions and confirmation UX

- Actions shown are derived only from `MODERATION_ACTIONS_BY_STATUS` matching the backend graph. All five actions are never shown simultaneously.
- Each action opens an accessible modal dialog with a title, consequence text, error area, cancel button and explicit confirm button. Focus is trapped inside while open, Escape closes, and focus returns to the initiating action button.
- Approve: optional reason not requested; consequence text explains the dealer becomes verified and visible.
- Reject / Suspend: localized reason textarea, required validation (empty and whitespace-only blocked before request), 255-character limit with live counter, server validation errors mapped to localized messages, confirm disabled while submitting.
- Restore / Reconsider: explicit confirmation only, no reason field.
- Reasons are held only in component state while the dialog is open; they are never written to storage, URLs, logs or analytics and are cleared on close/success.
- Successful mutation: localized success alert, canonical detail refetch (`GET /admin/companies/:id`), actions recomputed from the refetched status, list refetched on return. No optimistic success is shown from the minimal mutation response.
- Duplicate submissions are blocked while pending (disabled controls and submitting label). Enter/repeated clicks cannot dispatch a second mutation in the same pending state.
- Header actions are a responsive wrapping action area (no sticky overlay), so essential controls are not hidden on 320px and cannot cover focused content.

## 5. Error lifecycle, conflicts and unknown outcomes

- Loading: skeleton with `aria-busy`, localized loading text and the return action.
- Invalid company ID: validated client-side; requested action is not sent, generic not-found state shown.
- Generic `404` / non-dealer / malformed ID: `Diler topilmadi` with no existence disclosure.
- `401`: existing session-expiry lifecycle clears the session and returns to login (`reason=session-expired` where applicable).
- `403`: read denial uses bounded profile refresh and clears protected data; operation denial stays in the dialog with localized copy and no automatic retry.
- `409`: closes the dialog, shows the localized "dealer status changed" alert, refetches canonical detail, recomputes valid actions and requires a fresh deliberate confirmation; the failed mutation is never repeated automatically.
- `429`: uses `Retry-After` deadline-based cooldown; localized countdown, disabled retry/actions, no automatic retry storm.
- Network failure/timeout (`status 0`, aborted request, `TimeoutError`): shows localized recovery state with retry; the request may or may not have reached the server.
- Unknown mutation outcome (network/timeout/status 0): dialog shows the "outcome unknown" message; moderation actions are blocked until a canonical refresh succeeds. Mutations are never auto-retried. Aborting a browser request is not treated as cancelling an already-executed backend transaction.
- Mutation success followed by failed canonical refetch: shows the localized "action accepted but data not refreshed" state with a refresh action, without claiming the final state.
- No raw backend error messages, permission codes or technical identifiers are rendered.

## 6. Rate limiting (ADMIN-07A correction 6.1)

- `useRateLimitCooldown` is a deadline-based (`Date.now() + Retry-After`) hook scoped to the session generation. A background-tab throttled interval cannot extend or shorten the cooldown; expiry is computed from the deadline.
- On `429`, `AdminCompaniesPage` starts the cooldown from the parsed `Retry-After` (fallback default when absent), disables search, clear, status filter, page size, sort, reset and pagination controls, and guards `fetchList()` plus all handlers so search/filter/sort/pagination cannot fire premature requests.
- Entered search/filter values remain intact during the cooldown; a deliberate retry is enabled after expiry; timers are cleared on unmount and on session-generation change so a previous session's cooldown cannot affect a new session.
- The detail page applies the same parsing/cooldown behavior for read requests and mutations according to the actual endpoint policy (generic handling; no backend policy change).

## 7. Stale-response and session safety

- Detail fetches use `AbortController` plus request sequence/session generation/company ID checks; mutation responses are accepted only when the active dealer, session generation and operation token still match.
- Navigating from dealer A to dealer B before A resolves never overwrites B; a slow A response after unmount is ignored.
- Closing the dialog, logging out or session replacement resets dialog state and prevents stale errors/successes from updating the new state.
- Strict Mode double effects, double clicks and repeated Enter are covered by tests; duplicate mutation dispatch is prevented.
- Rapid navigation between dealers is covered in mocked E2E.

## 8. ADMIN-07A remaining corrections completed

1. **429 cooldown enforcement:** all list controls and handlers are guarded during the cooldown; regression tests cover search, filtering, sorting, pagination, retry after expiry, no retry storm and session change during cooldown.
2. **Compact mobile search placeholder:** Uzbek `Diler qidirish`, Russian `Поиск дилера`; the descriptive accessible label (`searchLabel`) is preserved.
3. **Compact mobile filter layout:** search, compact `Filtrlash va saralash` / `Фильтры и сортировка` disclosure with active-filter count badge and accessible `aria-expanded`/`aria-controls`, result range and dealer cards. Status, page size, sort field, sort direction and reset filters live in the disclosure on mobile and stay visible on desktop. The disclosure closes and resets accessible state on session change.
4. **Logo fallback:** `SafeCompanyLogo` keeps its URL scheme restrictions and error retry policy; initials use a deterministic pastel tone palette with accessible contrast.

## 9. Tests and validation

### 9.1 Baseline → new counts

| Suite | Baseline | After ADMIN-08 |
|---|---|---|
| API unit | 1632 | 1632 (unchanged; verified in hosted CI) |
| Shared | 10 | 10 |
| Web unit | 206 | 261 (+55) |
| API PostgreSQL integration | 229 | 229 (hosted CI only) |
| Mocked E2E | 38 | 53 (+15) |
| Hosted total | 2115 | 2185 (+70) |

New web unit tests: 45 detail/moderation/lifecycle tests, 5 list regression tests, 3 list-state tests, plus logo tone coverage (see `AdminCompanyDetailPage.test.tsx`, `AdminCompaniesPage.test.tsx`, `adminCompanyListState.test.ts`, `SafeCompanyLogo.test.tsx`). Updated existing mocked/visual specs only for the intentional copy (placeholder), mobile filter disclosure and new geometry; behavioral coverage is preserved.

New mocked E2E (`admin-company-detail-mocked.spec.ts`, 15 journeys): admin home → list → detail → return with query/page restoration and Back/Forward; approve; reject validation + trimmed body; suspend; restore; reconsider; read-only; moderate-only denial; forbidden operation (403) without refresh loop; conflict reconciliation requiring fresh confirmation; detail 429 countdown/recovery; network failure recovery; mobile moderation at 390px without overflow; rapid navigation stale-response protection; unauthenticated direct navigation. Request methods, paths, bodies and counts are asserted.

### 9.2 Local validation (this branch, non-database)

- API unit: `pnpm --filter @xdealer/api test` — 89 files, 1632 tests passed (unchanged).
- Shared unit: `pnpm --filter @xdealer/shared test` — 2 files, 10 tests passed.
- Web unit: `pnpm --filter @xdealer/web test` — 22 files, 261 tests passed.
- Mocked E2E: 53 passed.
- ADMIN-08 visual spec: 9 passed, 96 PNGs (95 unique content hashes).
- Previous visual regression specs (admin-07 and admin-07a): 31 passed.
- Typecheck: passed (`pnpm --filter @xdealer/web typecheck`).
- Root production build: passed (route `/admin/companies/[companyId]` present as dynamic route).
- ESLint: passed (run with generated `e2e-artifacts/` moved aside; rules unchanged).
- `check:boundaries`, `test:boundaries`, `check:manifests`: passed.
- `git diff --check`: clean.
- API PostgreSQL integration (229 baseline) and duplication of all checks run only in hosted CI; no local database was accessed.

## 10. Visual QA

- Spec: `apps/web/e2e/visual/admin-08-visual.spec.ts` — 9 tests; artifacts in `e2e-artifacts/admin-08-visual/` (gitignored); delivery ZIP `~/Downloads/XDealer-ADMIN-08-Visual-QA.zip`.
- Viewports: 320×568, 375×812, 390×844, 768×1024, 1024×768, 1280×800, 1440×900, 1920×1080.
- Locales: uz-Latn and ru.
- Coverage groups:
  - **A. List:** all 8 viewports × 2 locales; mobile compact/filter open; mobile sorting; active filters + badge; reset; rate-limit countdown; long name + broken-logo fallback.
  - **B. Detail:** verified across all viewports × 2 locales (plus selected full-page); pending/rejected/suspended × 2 locales; read-only; long name (desktop/320/ru 390); missing optional fields; broken logo; collapsed sidebar; mobile navigation drawer; tablet and mobile layouts.
  - **C. Moderation:** approve/reject/suspend/restore/reconsider confirm dialogs × 2 locales; reject and suspend empty-reason validation; pending mutation; success + canonical updated status × 2 locales; conflict recovery; forbidden action; detail rate limit; long Russian reason at 320px.
  - **D. System states:** loading skeleton × 2 locales; generic 404 × 2 locales; access denied × 2 locales; network error; timeout state; retry recovery; keyboard focus; dialog focus/Escape restoration; long Russian copy.
- Automated checks in the spec: no horizontal overflow at captured mobile/desktop states, first dealer card fully inside the initial 320×568 viewport in the normal list state, dialog fits viewport at 320px, focus stays inside the dialog, no unexpected page/console errors (expected 4xx/aborted/logo resource failures filtered).
- Result: **96 PNGs**, **95 unique content hashes**. The single intentional identical pair is `detail-verified-uz-1280x800.png` and `system-detail-retry-recovered-uz-1280x800.png` (retry returns to the same canonical verified detail view).
- ZIP: `~/Downloads/XDealer-ADMIN-08-Visual-QA.zip`, fresh flat archive with 99 entries (96 PNGs + `README.md`, `inventory.txt`, `COMPARISON.md`), 99 unique archive paths, archive size 5,664,215 bytes, SHA-256 `148841be6c42e4788d9f1ebc379b2e4846b1b69841b8d2d91fcfca5705037dcc`; `unzip -t` reports no errors.
- Previous ADMIN-06, ADMIN-06A, ADMIN-07 and ADMIN-07A artifact directories and ZIPs were preserved unchanged. Generated screenshots and ZIPs remain gitignored and uncommitted.
- Representative screenshots were inspected (list desktop/mobile, detail desktop/mobile/Russian, suspend dialog, read-only full-page, keyboard focus, active filters, conflict recovery, long Russian reason). No human visual score is claimed; Owner/reviewer assessment remains required.

## 11. Known limitations and integration dependencies

- Region names remain unavailable (DB-006 deferred); `regionId` is deliberately not shown.
- Admin endpoints have no backend rate-limit policy; frontend handles `429` generically if infrastructure or a future policy returns it.
- The detail DTO does not include legal address, description, verification timestamps or region name; these sections are not rendered rather than fabricated.
- Telegram authentication and phone-verification integration are deferred to the Telegram workstream; OTP code was not modified.
- API PostgreSQL integration and full CI verification run only in hosted CI (no local database access).

## 12. ADMIN-09 readiness

ADMIN-08 delivers a complete dealer detail route, all five authorized moderation workflows, list-state restoration, cooldown enforcement and regression/visual coverage on top of the ADMIN-07A baseline. No contract blockers were found for frontend delivery. ADMIN-09 final admin acceptance can proceed against this implementation branch after hosted CI passes; production readiness and Database Freeze NO-GO verdicts remain unchanged.

## 13. MVP schedule checkpoint (target: 2027-01-10)

- ADMIN-08 scope is implemented, locally validated, committed and pushed on 2027-01-02; hosted CI results are recorded in the delivery report.
- Remaining MVP-critical work: ADMIN-09 final admin acceptance, Telegram authentication architecture and backend/frontend integration, feature branch integration preparation, session lifecycle and region-related work, full application integration and QA, security and production preparation, final MVP acceptance and pilot readiness assessment.
- No new backend or database blocker was introduced by ADMIN-08. DB-006 and hosted-only integration validation remain the known constraints.
- Schedule risk: **YELLOW** — the frontend admin scope is on plan, but the remaining Telegram auth, region/session and final integration work is concentrated in the following days and has limited buffer before January 10.
- Recommended next authorized task: finish ADMIN-08 commit/push/CI, then start ADMIN-09 final admin acceptance, followed by TG-AUTH-01 planning as scheduled.
