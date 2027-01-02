# XDealer — ADMIN-06 Frontend Foundation Implementation Report

- **Date:** 2027-01-01
- **Milestone:** ADMIN-06 — Professional Admin Panel Frontend Foundation, Design System and Permission-Aware Application Shell
- **Status:** Implemented and locally verified on branch `feat/admin-06-frontend-foundation`; stacked Draft PR only. No merge, deployment or production activation.
- **Verified backend baseline:** ADMIN-05 implementation HEAD `44d8449b732edc96473e97eab8a4d16b8d81ad2c` (PR #15), validated by PR #16 at the same SHA with hosted CI run `53151548591` (success).
- **Canonical decisions preserved:** `ODR-ADMIN-01`…`ODR-ADMIN-13`, including independent `dealer:read`/`dealer:moderate`, backend-authoritative authorization, minimal `/auth/me`, and the company logo URL allowlist policy (`ODR-ADMIN-13`).
- **Boundary:** ADMIN-07 dealer list and ADMIN-08 detail/moderation workflows are not implemented. No production readiness verdict changed; Database Freeze remains **NO-GO**.

## 1. Scope and route behavior

- Added the `/admin` App Router route under `apps/web/app/admin/`.
- `/admin` is the approved admin shell/landing. It shows only verified capabilities and honest next-milestone context. It contains no fake statistics, charts, counts, activity logs, users or settings.
- No `/admin/companies` or `/admin/companies/[companyId]` page exists yet. They are future ADMIN-07/ADMIN-08 routes.
- Existing landing, login, store, dealer and authentication routes and styles are preserved.
- The root layout remains unchanged; admin global CSS is imported by the admin layout and scoped to `.admin-root` (plus the portal-mounted `.ui-dialog.admin-drawer`).
- Session guard: the existing memory-only session model and `useRequireSession('/admin')` are reused. Logged-out visitors go to `/login?returnTo=%2Fadmin`; expired/cleared sessions show the existing login session notice. No new authentication system, token storage or JWT decoding was added.
- Permission discovery calls `GET /api/v1/auth/me` through the existing `ApiClient` with the existing bearer/refresh flow. Responses are validated by `parseAdminProfile`.

## 2. Frontend architecture and component structure

Feature code lives under `apps/web/src/features/admin/`:

| File | Responsibility |
|---|---|
| `AdminApp.tsx` | Entry orchestration: session guard -> permission discovery -> explicit boundary state. |
| `AdminAccessBoundary.tsx` | Maps loading/error/denied/ready to one state; mounts protected content only after valid permissions. |
| `AdminShell.tsx` | Shell layout, skip link, pathname-aware drawer close, sidebar collapse state. |
| `AdminSidebar.tsx` | Persistent desktop sidebar, brand context, navigation, session summary, collapse/expand. |
| `AdminHeader.tsx` | Mobile menu trigger, breadcrumbs, locale switch and account menu. |
| `AdminNavigation.tsx` | Permission-aware, config-driven navigation; renders only enabled/available entries. |
| `AdminBreadcrumbs.tsx` | Route-aware breadcrumb trail using the same route config. |
| `AdminMobileNavigation.tsx` | Slide-in drawer reusing the shared `Dialog` focus trap, Escape, backdrop and scroll lock. |
| `AdminUserMenu.tsx` | Disclosure account menu with verified ability labels, Escape/outside-close and logout. |
| `AdminLoadingState.tsx` | Neutral skeleton shell with accessible status text; no protected labels/data. |
| `AdminAccessDenied.tsx` | Localized no-permission state with safe link to `/` and logout. |
| `AdminErrorState.tsx` | Localized API failure state with retry; raw server diagnostics never shown. |
| `AdminAuthFrame.tsx` | Standalone brand header for loading/denied/error states with locale and optional logout. |
| `AdminPageHeader.tsx`, `AdminHomePage.tsx` | Page heading and honest capability/next-step content. |
| `AdminProfileContext.tsx` | Scoped profile context for pages inside the shell. |
| `useAdminProfile.ts` | Abortable, generation-guarded `/auth/me` loading and focus/visibility refresh. |
| `types.ts`, `navigation.ts`, `icons.tsx` | Capability model/parser, route extension config, original outline SVG icons. |

Reusable additions:

- `apps/web/src/components/ui/SafeCompanyLogo.tsx` — safe presentation for backend-approved logo URLs with neutral placeholder, single broken-image fallback and no retry loop. Exported from the UI index.
- `Dialog.tsx` — optional `backdropClassName` for drawer styling, stable close callback handling, and backdrop `mousedown` focus preservation. Existing dialog behavior and tests stay intact.
- `apps/web/src/lib/api/auth.ts` — typed `getAuthMe()` transport using the shared client.

## 3. Design system and visual direction

- Original XDealer admin identity derived from the existing Modern Trade Ledger palette: deep petrol brand surfaces/text, copper accent, warm-neutral canvas and restrained semantic colours.
- Semantic tokens are declared once for `.admin-root` and the portal drawer: surfaces, ink/muted text, brand/success/warning/danger/info, borders, focus rings, 4px spacing scale, 6/10/14px radii, shadows and 120/160ms motion tokens.
- Typography uses the existing project font stack (no external font request) with clear hierarchy: 24–28px page title, 17–18px panel titles, 14–15px body, 12–13.5px supporting text.
- Visual character: dark petrol sidebar (256px expanded, 72px collapsed), white sticky header, light neutral workspace, white panels with restrained borders and minimal shadow. No gradients, glass, emoji icons, decorative charts or fake metrics.
- All colour/font declarations in admin CSS use tokens. Reduced-motion disables skeleton shimmer and transitions. Focus-visible uses a high-contrast copper ring on light surfaces and warm amber ring on dark surfaces.

## 4. Permission behavior matrix

| State | UI behavior |
|---|---|
| Unauthenticated | Redirect to `/login?returnTo=%2Fadmin`; no `/auth/me` request and no protected content. |
| Loading / session resolving | Neutral skeleton only; no capability labels, nav labels or page title. |
| No admin permissions (`permissions: []` or unknown-only) | Localized “Kirish cheklangan / Доступ ограничен” card with link to `/` and logout; no shell nav. |
| `dealer:read` only | Shell + read capability only; no moderation controls, no dealer route link. |
| `dealer:moderate` only | Shell + restricted-capability notice; moderation capability only; no read capability, read workflow or dealer route link. |
| Both capabilities | Shell + both verified capabilities; no fake workflows. |
| Revoked during session | Focus/visibility triggers fresh `/auth/me`; previous privileged content is replaced by loading, then updated or denied. |
| API failure | Localized error state with retry; no protected UI. |
| Malformed `/auth/me` | Fails closed with error/retry; non-string permissions, non-array permissions, invalid id and invalid envelope all reject. |
| Logout | Existing `useLogout` clears the memory session immediately and calls `POST /auth/logout`; redirect carries `reason=logged-out`. |
| Session expiration | Existing client refresh/clear flow redirects with `reason=session-expired`. |

Frontend checks remain UX only. Backend authorization is authoritative on every protected request. Roles are never inferred from JWT claims; unknown permission strings grant nothing; one capability never implies the other.

## 5. Authentication integration

- `GET /auth/me` is called only after a session exists.
- Request uses the shared `ApiClient` (`auth: true`, `retryOnAuth: true`, `cache: no-store`, bearer token from memory).
- `parseAdminProfile` validates UUID id, array shape and string permission entries, keeps only allowlisted `dealer:read`/`dealer:moderate`, deduplicates and preserves fixed order.
- Account menu shows only “current session active” and the actual verified capability names. It never invents a name, email, avatar, role, notification count or internal UUID.

## 6. Async lifecycle protection

- Every `/auth/me` effect owns an `AbortController`; cleanup aborts and marks the request inactive on refresh, session change, logout or unmount.
- Results also check the `sessionStore` generation captured at request start, so late success/failure from an old session cannot write state.
- Strict Mode effect replay is covered by a test; only the live request writes the final state.
- Focus and `visibilitychange` refresh authorization without a reload; a revoked capability is removed rather than left stale.
- Loading state always leaves on completion, abort, error or session transition; retry starts a fresh request.

## 7. Responsive layout behavior

- Desktop ≥1024px: 256px sticky sidebar (72px collapsed), sticky 64px header, capped 1180px content measure, two-column overview.
- Tablet 768px and below 960px: sidebar hidden, mobile menu trigger shown, header and single-column content adapt without horizontal scrolling; drawer is 320px / 88vw.
- Mobile: slide-in drawer with modal focus trap, Escape, backdrop close, body scroll lock and focus restoration; 44px controls; page padding reduces to 12px; about 320px the breadcrumb is hidden so the header never truncates or overlaps controls.
- Verified viewports: 320×568, 375×812, 390×844, 768×1024, 1024×768, 1280×800, 1440×900, 1920×1080, in Uzbek and Russian.

## 8. Localization

- Added an `admin` namespace to `uz-Latn.ts` and `ru.ts`; shapes are identical and enforced by TypeScript.
- All admin-visible strings flow through the dictionary, including navigation, states, buttons, account menu, capability descriptions and accessible labels.
- Existing `LocaleProvider`/`LocaleSwitch` are reused. Language choice survives login into `/admin` through the existing locale preference; switching in place updates all admin copy and `html lang`.
- Long Russian labels wrap inside panels and fit navigation/header at tested viewports.

## 9. Accessibility review

- Semantic landmarks: banner header, complementary sidebar, navigation landmarks, main content, breadcrumbs nav, headings h1→h2→h3.
- Skip link to `#admin-main`; visible focus rings on all interactive controls; `aria-current="page"` on active navigation.
- Icon-only controls have accessible names (menu trigger, locale buttons, account trigger, logout at narrow widths).
- Drawer reuses Dialog focus trap, initial focus, Escape, backdrop dismiss, focus restoration and scroll lock; tests cover keyboard open, Tab cycling, backdrop close and Escape restore.
- Loading uses `role="status"`, `aria-live="polite"`, `aria-busy`; errors use `role="alert"`; status badges include text and icons, not colour alone.
- Target size is 44px for interactive controls; transitions are restrained and reduced-motion is supported. No formal WCAG certification is claimed.

## 10. Error, loading and logo safety

- Error copy comes from localized API error codes; server diagnostic text is never rendered.
- `SafeCompanyLogo` renders only http(s) URLs defensively; host allowlisting stays backend policy. `null`, missing and unsafe inputs render a neutral icon placeholder. A failed image load switches to placeholder and is not retried. Fixed aspect/size prevents layout shift; `referrerPolicy="no-referrer"` is set. It is exported and tested for ADMIN-07/08 reuse but not used with fake company data in ADMIN-06.

## 11. Test coverage

- Admin component/integration tests: `AdminApp.test.tsx` (20 tests) covering shell, loading, both/read-only/moderate-only/no-permission states, malformed and failed API responses, retry, revocation, logout, session expiration, session change, late response, unmount, Strict Mode, navigation visibility, sidebar collapse, mobile drawer, Escape/focus restoration, locale switching.
- Admin parser tests: `admin-types.test.ts` (3 tests).
- Safe logo tests: `SafeCompanyLogo.test.tsx` (4 tests).
- Web unit suite: **17 files / 165 tests passed** (baseline 14/138; +3 files/+27 tests).
- Mocked Playwright admin suite: `e2e/mocked/admin-mocked.spec.ts` — **12 journeys passed**, covering all required journeys; full mocked E2E: **25 passed** (baseline 13 + 12).
- Existing store, dealer, auth, landing and UI tests remain green.

## 12. Visual QA evidence

Visual QA used the real production build served locally through `scripts/start-standalone.mjs`; Playwright captured and checked all required viewports/states with no console errors, page errors, failed requests or horizontal overflow. Two visual corrections were made after inspection:

1. Mobile drawer portal was outside `.admin-root` token scope; tokens and resets were applied to `.ui-dialog.admin-drawer`, producing a solid, readable drawer with correct spacing.
2. At 320px the Russian breadcrumb truncated; the breadcrumb now hides at ≤340px while 44px controls and page heading remain, removing truncation without overlap.

Local screenshots (ignored by Git, kept for Owner review) are under `e2e-artifacts/admin-visual/`:

- `shell-uz-1280x800.png`, `shell-ru-1280x800.png`
- `shell-{uz,ru}-{320x568,375x812,390x844,768x1024,1024x768,1440x900,1920x1080}.png`
- `desktop-sidebar-collapsed-{uz,ru}.png`
- `mobile-drawer-{uz,ru}.png`
- `keyboard-focus-{uz,ru}.png`
- `access-denied-uz-1280x800.png`, `access-denied-ru-390x844.png`
- `loading-skeleton-1280x800.png`, `loading-skeleton-390x844.png`
- `api-error-1280x800.png`, `api-error-390x844.png`, `api-error-recovered-1280x800.png`

Visual QA result: **PASS**.

## 13. ADMIN-07 extension points

- `navigation.ts` already holds a disabled `/admin/companies` entry with `requiredCapability: 'dealer:read'`. ADMIN-07 enables it only when the real page exists; ADMIN-06 never renders it.
- `buildAdminBreadcrumbs` has branches ready for `/admin/companies` and `/admin/companies/[companyId]`.
- `AdminHomePage` separates read-only, moderate-only and both-capability presentation; future list/detail pages should call the same profile context rather than decode JWTs or infer roles.
- Reuse `SafeCompanyLogo` for company rows/details and consume only allowlisted `DealerSummaryDto`/`DealerDetailDto` fields.
- Keep API client, session provider and `useAdminProfile` as the single permission-discovery path; handle protected 403 responses by refreshing profile and showing access denied.

## 14. Remaining production limitations

- Browser session is still memory-only (existing limitation); reload signs the user out.
- ADMIN-07 dealer list/search/filter/pagination and ADMIN-08 detail/moderation dialogs are not implemented.
- Admin rate limiting uses the approved ODR-ADMIN-08 policy but shared production enforcement remains an open prerequisite.
- `Q-Identity-07`, `Q-Identity-08`, `Q-Identity-09`, controlled permission provisioning and production storage/CDN configuration remain open.
- Production deployment, database changes and production readiness verdicts are unchanged; Database Freeze remains **NO-GO**.
