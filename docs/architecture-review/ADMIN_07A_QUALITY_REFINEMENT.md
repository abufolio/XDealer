# ADMIN-07A — Dealer List Quality Corrections, Responsive Refinement and Regression Coverage

- **Date:** 2027-01-02
- **Baseline:** `feat/admin-06-frontend-foundation` @ `f7eda1824f673a49e5f4681ac347950851f7dc58`
- **Starting implementation HEAD:** `aa67af8d5789030939ffa1807cf46f9ec78c6a6d`
- **Implementation branch:** `feat/admin-07-dealer-management-list` (PR #19, Draft)
- **Validation branch:** `validation/admin-07-hosted-ci` (PR #20, Draft, validation only)
- **Scope:** quality corrections only. No backend, schema, permission, CI or deployment changes.
  ADMIN-08 was not started.

## 1. Verified defects and root causes

| # | Defect | Root cause | Correction |
|---|--------|------------|------------|
| 1 | Excessive vertical whitespace above and below the dealer search input on mobile (320px/390px) | `.admin-search-field { flex: 1 1 260px }` inside `.admin-companies-toolbar-row`, which becomes `flex-direction: column` at `max-width: 640px`. In a column flex container the flex-basis is a **height**, so the wrapper was 260px tall and centred a 44px input. | At `max-width: 640px`, `.admin-search-field { flex: 0 0 auto; width: 100%; min-width: 0 }`. Toolbar is now a flex column with 12px gaps; mobile page gap is 16px. |
| 2 | Clearing the search with Backspace did not reset pagination to page 1 | The debounce effect only called `setPage(1)` when `searchInput.trim() !== ''`. Clearing to an empty query skipped the page reset. | Debounce now compares the trimmed value with the last applied value (`appliedSearchRef`) and resets page to 1 for any effective change, including clearing to empty. Unchanged trimmed values schedule no duplicate request. |
| 3 | Persistent `403` on the dealer list could loop: `refreshProfile()` → remount → list request → `403` → `refreshProfile()` | Every `403` called `refreshProfile()` unconditionally. When `/auth/me` still returned `dealer:read`, the page remounted and auto-requested the forbidden list again. | Added `refreshProfileOnForbidden` in `useAdminProfile`: at most one automatic profile refresh per session generation, reset only by a new session or a user-initiated focus/visibility refresh. After the second `403` the page stays in a stable access-denied state; no stale data and no toolbar. Bounded at ≤ 2 list requests and ≤ 2 `/auth/me` requests. |
| 4 | Admin sidebar navigation lost the in-memory session | Navigation links used plain `<a href>`, causing a full page reload. The session is memory-only, so reload redirected to login. Found by the new "authorized dealer list navigation" E2E journey. | `AdminNavigation` now uses `next/link`, preserving the session on client navigation. Rendered markup remains an anchor with the same `href` and `aria-current`. |
| 5 | Empty logo square for missing/broken logos and during slow loads | `SafeCompanyLogo` showed only a generic building icon placeholder; image box was empty while a slow image loaded. | Added optional `initials` prop (backward compatible). New `companyInitials()` helper supports Latin, Cyrillic and other Unicode names (`Alpha Dealer` → `AD`, `Альфа Дистрибуция` → `АД`). Initials show for null/empty/invalid URLs, failed loads, and while an image is still loading. URL scheme restrictions and single-retry-on-error behaviour are preserved. |
| 6 | Uzbek date display was not day-first (`2026-12-20 15:00`) | `Intl.DateTimeFormat` with locale defaults produced a locale-dependent order. | `formatDateTime` now composes `DD.MM.YYYY, HH:mm` from `formatToParts` (for example `20.12.2026, 15:00`) for uz and ru, preserving local-timezone instant semantics. `formatDateOnly` now composes `DD.MM.YYYY` without timezone drift. |
| 7 | Mobile had no sorting control | Sorting existed only in the table header, hidden at `≤ 768px`. | Added a compact mobile sort group (field select + direction toggle) with the same server contract (`name`, `createdAt`, `updatedAt`; `asc`/`desc`). It preserves active search/status filters and resets pagination. |
| 8 | Actions and secondary buttons lacked visible styling | `.admin-btn-secondary` had no styles; disabled buttons had no visual state. | Added admin-scoped secondary and disabled button styles. |

## 2. Search and pagination correctness

- Debounce remains **350ms** (unchanged; no reason to change it was found).
- Keyboard clearing (selection + Backspace), the explicit clear button, whitespace-only input, Enter submit, rapid typing, filter changes during debounce, sorting during debounce and reset filters are all covered by unit tests and mocked E2E.
- Out-of-range page recovery: when the response `meta.totalPages` is smaller than the requested page (or zero), the component recovers to the valid page (or page 1) with a bounded follow-up request.
- Query-depth contract preserved: pages are capped at `floor(10000 / limit)`; the depth warning is shown when `totalPages` exceeds the accessible pages.
- Pagination navigation (previous/next) is hidden when only one page exists; the result range summary stays visible.
- No duplicated requests: trimmed unchanged searches and unchanged page numbers do not schedule new fetches; all filter/sort/page changes are batched.

## 3. Authorization and async safety

- Backend authorization remains authoritative. `dealer:read` is required; moderate-only and unauthenticated users never receive dealer data and dispatch zero dealer-list requests.
- 403 handling:
  - Clears protected list data immediately.
  - Performs at most one automatic `/auth/me` refresh per session generation.
  - Shows a stable access-denied panel without the search toolbar, preventing further automatic requests.
  - If the refreshed profile loses ability to read dealers (for example moderate-only or no capabilities), the shell/denied state replaces the page.
  - A new login (new session generation) or a user-initiated focus/visibility refresh resets the bound and allows recovery.
- Stale-response protection: in addition to `AbortController`, each list request gets a monotonic sequence number and captures the session generation and mount state. Late successes and late failures that do not match the current sequence, generation or mount are ignored. Verified with deferred-response tests and an E2E delayed-response journey.

## 4. Rate limits and error UX

- HTTP 429 / `RATE_LIMITED`: shows a localized title and a `Retry-After`-driven countdown message; the retry button is disabled until the countdown reaches zero. No automatic retry is issued and no backend rate-limit policy was changed.
- Network failure (`NETWORK_ERROR`), 5xx and other failures show localized messages from `getLocalizedApiErrorMessage`; raw backend diagnostics are never shown.
- 401 handling remains with the existing API client/session lifecycle.

## 5. Visual refinement summary

- Search and filter controls: white neutral background, subtle neutral border, 10px radius, consistent 44px height, dark-green brand focus ring (`--admin-primary`), clear button with 34px hit area.
- Status badges: distinct semantic pill styles for verified (green), pending (amber), rejected (red), suspended (copper) and inactive (neutral); localized text always present so color is never the only signal.
- Table: right-aligned tabular date columns, persistent sort indicators (`↕`, active `↑`/`↓`), brand-colored active sort, visible focus rings, improved row hover/focus contrast, long names wrap (`overflow-wrap: anywhere`).
- Mobile cards: clearer hierarchy (name, status badge + localized created date with screen-reader label), consistent 14/16px padding, subtle shadow, initials fallback.
- Mobile sorting stacks field and direction controls at `≤ 640px` so labels are not clipped at 320px.
- Existing brand identity (dark green sidebar, typography, admin tokens) preserved.

## 6. Investigated but not reproduced / deferred

- No unexpected horizontal overflow was reproduced at any required viewport after the fixes.
- `regionId` query support exists in the API client type but no region filter UI was added: there is no authoritative region catalog (separate DB-006 concern).
- The memory-only session limitation (page reload clears the session) remains an established architecture limitation; only client-side navigation was corrected.
- No dealer detail route or moderation actions were added (ADMIN-08).

## 7. Regression coverage

- Web unit: **206 passed** (baseline 172, +34):
  - `AdminCompaniesPage.test.tsx`: 28 tests (was 5): debounce/352ms timing, keyboard and button clearing, whitespace, filters during debounce, sorting during debounce, desktop sorting both directions, mobile sorting parity, pagination/page-size, shrinking result recovery, query-depth cap, reset filters, stale success/error responses, bounded 403 refresh, permission loss, rate limit with Retry-After, network error, date/initials/status rendering, moderate-only and unauthenticated zero-request checks (fixed to wait for the final denied state before asserting).
  - `SafeCompanyLogo.test.tsx`: 7 tests (was 4): initials for null/empty/broken/unsafe URLs and slow loading.
  - `datetime.test.ts`: 4 new tests.
  - `initials.test.ts`: 4 new tests.
- Mocked Playwright E2E: **38 passed** (baseline 25, +13) in `e2e/mocked/admin-companies-mocked.spec.ts`, covering navigation, keyboard search/clear, clear button, status filter/reset, both sort directions, pagination/page size/single page, mobile sorting, empty/no-results, network failure/retry, persistent 403 bound, moderate-only zero requests, rate limit Retry-After and delayed-response isolation. Outgoing query parameters are asserted.
- Visual Playwright suite: **14 tests passed** with 60 screenshots and deterministic layout assertions (no horizontal overflow; mobile search field height ≤ 64px; input ≤ 12px from field edges; 8–20px gap to the next group; first result card near the top). Unexpected console/page errors are asserted empty.

## 8. Visual QA results

- Viewports: 320×568, 375×812, 390×844, 768×1024, 1024×768, 1280×800, 1440×900, 1920×1080.
- Locales: uz-Latn and ru.
- Screenshots: 60 PNGs in `e2e-artifacts/admin-07a-visual/` (original `admin-07-visual/` preserved, 40 PNGs).
- ZIP: `~/Downloads/XDealer-ADMIN-07A-Visual-QA.zip` containing 60 PNGs, `README.md`, `inventory.txt` and before/after comparison notes.
- Representative screenshots were opened and checked in this environment: mobile 320/390 list, desktop 1280 list, mobile sorting, filtered results, long names/broken logos, rate-limited state and Russian desktop sorting. Verified visually: no excess whitespace around search, neutral controls, readable initial-based logos, distinct status pills, day-first dates, no horizontal overflow.
- Before/after evidence: the ADMIN-07 mobile screenshot had a ~260px search field box with large gaps; the ADMIN-07A screenshot has a 44px input with 12px group spacing.

## 9. Remaining limitations

- Session remains memory-only; no production browser token transport decision.
- No region filter (no authoritative catalog).
- No ADMIN-08 detail/moderation UI.
- Visual QA is automated geometry plus representative manual image inspection; no formal accessibility certification was performed.
- `pnpm lint` locally scans generated `e2e-artifacts/` (gitignored, absent in CI); source lint passes clean.

## 10. ADMIN-08 readiness assessment

**GO** for ADMIN-08 dealer detail work as a separate milestone, provided:
- Dealer detail uses the same bounded 403/refresh, stale-response and localization patterns established here.
- Region catalog (DB-006) is not treated as a blocker unless a concrete mandatory field dependency is demonstrated.
- Database Freeze NO-GO and existing production readiness verdicts remain unchanged.
