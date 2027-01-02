# ADMIN-07 Dealer Management List

## Verified baseline
- Base branch: feat/admin-06-frontend-foundation @ f7eda1824f673a49e5f4681ac347950851f7dc58
- Web tests: 172 passed (167 baseline + 5 new dealer list tests)
- Typecheck and lint pass. Production build passes.

## Route and component architecture
- Route: /admin/companies (app/admin/companies/page.tsx)
- Page component: src/features/admin/AdminCompaniesPage.tsx
- API client: src/lib/api/admin-companies.ts
- Mobile list layout via CSS at <=768px.

## API integration
- GET /api/v1/admin/companies with page/limit/q/status/sortBy/sortOrder.
- Defaults page 1 limit 20, max 100, depth 10000.
- AbortController cancels superseded requests.

## Permission-aware behavior
- dealer:read required. Moderate-only and unauthenticated users denied; no data request.
- HTTP 403 clears protected data and refreshes profile.

## Search
- Debounced 350ms, Enter submits, clear button, reset to page 1.

## Filters
- Status filter (all, pending, verified, rejected, suspended, inactive).
- Reset filters action. Region filtering deferred (no authoritative region catalog).

## Region catalog
- No authoritative region ID-to-name mapping exists; region column omitted.

## Sorting
- name, createdAt, updatedAt; asc/desc; aria-sort; keyboard accessible.

## Pagination
- Page sizes 20/50/100. Depth capped at 10000 (page*limit). Depth warning shown when total exceeds accessible pages.

## Logo safety
- Reuses SafeCompanyLogo with fallback and stable dimensions.

## Async lifecycle
- Unmount cleanup, Strict Mode safe, session changes invalidate data, no localStorage persistence.

## Accessibility
- Semantic table, caption, aria-sort, keyboard focus, reduced-motion respected via existing styles.

## Localization
- Full uz-Latn and ru keys including new companiesDeniedDescription, depthWarningTitle/Description.

## ADMIN-06A corrections
- Capability rows with subtle separators, mobile drawer brand, simplified copy, loading skeleton aligned.

## Regression tests
- AdminCompaniesPage.test.tsx: 5 tests.
- AdminApp.test.tsx updated for enabled dealer navigation.

## Screenshot evidence
- 40 PNGs in e2e-artifacts/admin-07-visual.
- ZIP: ~/Downloads/XDealer-ADMIN-07-Visual-QA.zip (40 PNGs, integrity verified).

## Known limitations
- Region selector deferred pending authoritative catalog.
- No dealer detail route (ADMIN-08).
- No moderation mutations (ADMIN-08).

## ADMIN-08 extension points
- /admin/companies/[companyId] detail route.
- Moderation actions on status badges.
