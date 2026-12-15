# XDealer Public Landing Page — Visual QA Final Report

**Date:** 2026-12-15  
**Scope:** Public landing page only (`apps/web`, route `/`)  
**Branch:** `main` (latest commit `7711108 feat(web): implement localized landing page`)  
**Audit mode:** Read-only. No application source, backend, API, Prisma, database, authentication, Identity, Task 02.44, dependencies, demo data, or business logic was changed.

## 1. Verdict

**Conditional pass.** The redesigned landing page is responsive and functional across the tested matrix. There is no horizontal overflow, no clipped text, no document-width mismatch, no console or page error, no failed request, and no external request in the 144 automated browser combinations. All core public flows (search, category filtering, product cards, comparison, tabs, CTA actions, toast, language switching, reduced motion) work. One high-severity visual inconsistency remains (C-1), plus four medium accessibility/interaction findings and several low-severity polish findings. No critical blocker was found.

## 2. Methodology

- Static technical checks: TypeScript, ESLint, module boundary check, production build.
- Browser automation: headless Google Chrome 159.0.8154.58 with cached `playwright-core` 1.62.1 (`--no-sandbox`, `--hide-scrollbars`).
- Production app served locally at `http://127.0.0.1:3100/`.
- Locale coverage: `uz-Latn` and `ru` where applicable.
- Viewport coverage: 28 standard widths from 320 to 2560 px, plus 44 extra height/orientation combinations, for 144 total combinations.
- Interaction, accessibility, focus, keyboard, reduced-motion, touch-target, and contrast checks were run with Playwright.
- Screenshots were captured as JPEG evidence and inspected visually.
- Temporary scripts and JSON results were kept in `/tmp/xdealer-audit`; temporary scripts are not part of the repository.

Commands used:

```text
export PATH=/home/abu/.nvm/versions/node/v24.13.0/bin:$PATH
./apps/web/node_modules/.bin/tsc -p apps/web/tsconfig.json --noEmit
./node_modules/.bin/eslint apps/web/app apps/web/src
node scripts/check-boundaries.mjs
cd apps/web && ./node_modules/.bin/next build
```

## 3. Coverage Summary

| Area | Result |
|---|---:|
| Automated viewport/locale/height combinations | 144 |
| Standard widths | 28 (320–2560 px) |
| Extra height/orientation combinations | 44 |
| Locales | 2 (`uz-Latn`, `ru`) |
| Horizontal overflow failures | 0 |
| Clipped text failures | 0 |
| Document width mismatches | 0 |
| Console errors | 0 |
| Page errors | 0 |
| Failed requests | 0 |
| External requests | 0 |
| Placeholder text clipped | 0 |
| Category label/arrow overlaps | 0 |
| H1 count errors | 0 |
| Duplicate IDs | 0 |
| Unnamed controls | 0 |
| Missing labels | 0 |
| Focusable elements inside `aria-hidden` | 0 |
| Comparison header-to-row drift | 0 px |
| Desktop nav wrapping at >=1120 px | 0 |
| Required screenshots | 29 |

Breakpoints confirmed:

- Navigation collapses to hamburger at 1119 px and below; desktop labels render on one line at 1120 px and above.
- Products: 1 column at 339 px or less, 2 columns at 340–820 px, 3 columns at 821–1140 px, 4 columns at 1141 px and above.
- Comparison: card layout at 1180 px and below; single column at 620 px and below.
- Search dropdown opens below the panel at 820 px and below and above the panel at 821 px and above.

## 4. Regression Matrix (16 Previously Reported Findings)

| # | Previously reported check | Result | Notes |
|---:|---|---|---|
| 1 | Horizontal overflow | Pass | 0/144 combinations |
| 2 | Clipped text | Pass | 0/144 combinations |
| 3 | Document width mismatch | Pass | 0/144 combinations |
| 4 | Console/page errors | Pass | 0/144 combinations |
| 5 | Failed/external requests | Pass | 0/144 combinations |
| 6 | Search placeholder fitting | Pass | 0 clipped |
| 7 | Region select text fitting | Pass | 0 clipped |
| 8 | Category arrow overlap | Pass | 0 overlaps |
| 9 | H1 count | Pass | Exactly 1 |
| 10 | Duplicate IDs | Pass | None |
| 11 | Unnamed controls | Pass | None |
| 12 | Missing labels | Pass | None |
| 13 | Focusable controls in `aria-hidden` | Pass | None |
| 14 | Comparison header-to-row drift | Pass | 0 px at >=1181 px |
| 15 | Desktop navigation wrapping | Pass | No wrapping at >=1120 px in UZ/RU |
| 16 | Mobile drawer behavior | Pass | Coverage, backdrop, header, scroll lock, Escape, link close, landing at header bottom |

One previous finding remains open and is listed as C-1 below. The other 15 checks show no regression.

## 5. Findings

### C-1 — Hero market board offer rows have inconsistent heights at 961–1024 px (High, Open)

At widths 961–1024 px, the three `.market-offer` rows in the hero market board render at two different heights (60.1 px vs 77.1 px) depending on offer content. Measured values:

| Width | Locale | Offer row heights |
|---:|---|---|
| 960 | uz/ru | 60.1, 60.1, 60.1 |
| 961 | uz | 60.1, 77.1, 77.1 |
| 961 | ru | 77.1, 77.1, 77.1 |
| 1024 | uz/ru | 60.1, 77.1, 60.1 |

Evidence: `961-uz-full.jpg`, `1024-uz-full.jpg`, matrix metrics.

### H-1 — Mobile drawer does not trap focus and does not restore focus (Medium, Open)

`MobileNavigation` locks body scroll, closes on Escape, and moves focus into the panel, but it does not implement a focus trap and does not restore focus to the menu toggle after closing. With 42 Tab presses, focus leaves the dialog and reaches page content behind it.

Evidence: component source, `mobile-390-menu.jpg`.

### H-2 — Search input and region select override the global focus ring (Medium, Open)

The global focus style is a 3 px petrol outline. `.search-input:focus` sets `outline: none` and relies only on a 1 px border color change. `.search-select:focus` also sets `outline: none` and relies on a 3 px `rgba(28,101,96,0.22)` box-shadow. The input has no visible focus ring beyond the border change; the select’s shadow has low contrast.

Measured computed styles:

| Control | Outline | Box shadow |
|---|---|---|
| `.search-input` | `3px none` | none |
| `.search-select` | `3px none` | `rgba(28,101,96,0.22) 0 0 0 3px` |

Evidence: `desktop-1440-search-focus.jpg`.

### H-3 — Escape does not close search suggestions on the first press (Medium, Open)

When the search input contains text and ArrowDown has been used, pressing Escape once does not close the suggestion panel. The native `<input type="search">` clear behavior fires an input/change event, which sets the query to an empty string and reopens the panel. A second Escape press closes it. Empty-input Escape works on the first press.

Evidence: `searchesc` interaction measurements.

### H-4 — Filter-clear control is below the 44 px touch target (Medium, Open)

After selecting a category, `.filter-clear` measures 93.3 × 32 px. This is above the 24 px minimum but below the 44 px target used for primary controls.

Evidence: interaction measurement.

### L-1 — Footer links are 40 px high (Low)

Footer links and footer link buttons measure 40 px in height at desktop widths.

### L-2 — Language buttons are 42 × 40 px (Low)

`.lang-btn.is-active` measures 42 × 40 px.

### L-3 — Toast close button is 40 × 40 px (Low)

`.toast-close` measures 40 × 40 px. Its `aria-label` is present.

### L-4 — Small text in labels and badges (Low)

Automated text inventory found many 9–11.5 px labels/badges, including:

- `.cell-label` 9.5 px
- `.product-kicker` 9.5/8.5 px
- `.product-price-label` 10.5/10 px
- `.freshness` 11.5/10.5 px
- `.category-index-num` 10.5 px
- `.eyebrow` 11.5 px
- `.badge.badge-sm` 9 px
- `.verified-mini` 10 px
- `.market-offer-meta` 11.5 px
- `.product-meta` / `.product-offers` 11.5 px

These remain readable but are below common 12 px body-text guidance.

### L-5 — Toast has a very small gap to the hero CTA at 320 px (Low)

At 320 × 568 px, the toast bottom edge is at 548.0 px and the first hero CTA top edge is at 549.5 px, leaving a 1.5 px gap. No overlap was measured at 320, 390, or 1440 px.

### L-6 — Market board rows vary with content at all widths (Low/Observation)

Offer row heights range from 58.1 to 108.1 px depending on content. This is expected for content-driven rows, but the abrupt 60.1/77.1 px change at 961–1024 px is the defect tracked as C-1.

### L-7 — How It Works tab has a 3-line label at 360 px (Low/Observation)

At 360 px, the first `.how-tab` wraps to 3 lines while the second wraps to 1 line. Functionality is unaffected.

## 6. Accessibility Validation

| Check | Result |
|---|---|
| H1 count | 1 |
| Landmarks (header/main/footer/nav) | 1 each |
| Skip link | Present, targets `#main-content` |
| Search form | `role="search"`, labeled |
| Mobile navigation | `role="dialog"`, `aria-modal="true"`, labeled |
| Comparison product tabs | `aria-pressed` reflects selection |
| How It Works tabs | `aria-selected`, keyboard arrow navigation works |
| Unnamed controls | 0 |
| Missing labels | 0 |
| Duplicate IDs | 0 |
| Focusable controls in `aria-hidden` | 0 |
| Focus indicators | Visible on most controls; weak on search input/select (H-2) |
| Touch targets | Several 40 px controls and one 32 px control (L-1 to L-3, H-4) |
| Low-contrast text | 0 failures; minimum computed contrast 5.02:1 |
| Heading outline | H1 → H2 → H3, no skipped levels observed |
| Reduced motion | Transitions reduce to `0.00001s`; smooth scrolling becomes auto |

Automated contrast check used computed styles against effective background colors. Text over images and decorative overlays were not measured.

## 7. Functional Validation

| Flow | Result | Evidence/Notes |
|---|---|---|
| Default locale | Pass | UZ by default |
| Switch to RU and reload | Pass | Persists in `localStorage` |
| Switch back to UZ | Pass | Persists |
| Region select | Pass | `fargona` selectable |
| Search opens on focus | Pass | Dropdown visible |
| ArrowDown/ArrowUp | Pass | Active descendant changes |
| Enter selects active suggestion | Pass | Opens comparison |
| Click suggestion | Pass | Opens comparison |
| Empty search state | Pass | Empty-state message shown |
| No-results state | Pass | “Mos mahsulot topilmadi...” shown |
| Category select | Pass | Filter label, 4 products, scrolls to catalog |
| Clear category | Pass | Filter removed, 12 products |
| Product card without offers | Pass | Toast shown |
| Product card with offers | Pass | Opens comparison and scrolls |
| Comparison tabs | Pass | Product and offers update; `aria-pressed` updates |
| How It Works store/dealer tabs | Pass | Content and `aria-selected` update |
| How It Works keyboard | Pass | ArrowLeft moves focus and selection |
| Hero primary CTA | Pass | Focuses search input |
| Hero secondary CTA | Pass | Scrolls to dealer section |
| Final primary CTA | Pass | Clears filter, scrolls to catalog |
| Final secondary CTA | Pass | Toast shown |
| Dealer CTA | Pass | Toast shown |
| Toast close | Pass | Closes immediately |
| Toast auto-dismiss | Pass | Disappears after ~3 s |
| Toast overlap | Pass | No overlap at 320, 390, 1440 px |
| Reduced motion | Pass | Verified |

One functional defect is tracked as H-3.

## 8. Technical Validation

| Check | Result |
|---|---|
| TypeScript (`tsc --noEmit`) | Pass (exit 0) |
| ESLint | Pass (exit 0) |
| Boundary check | Pass (4 packages, 77 modules, 0 violations) |
| Production build | Pass (routes `/`, `/_not-found`, `/icon.svg`) |
| Browser console errors | 0 |
| Page errors | 0 |
| Failed requests | 0 |
| External requests | 0 |
| Horizontal overflow | 0 |
| Clipped text | 0 |

The build generated a small change in `apps/web/next-env.d.ts`; it is a tool artifact and not a source change.

## 9. Evidence Index

All evidence is under `docs/architecture-review/evidence/xdealer-landing-visual-qa/`.

Full-page screenshots:

- `320-uz-full.jpg`, `320-ru-full.jpg`
- `360-uz-full.jpg`, `360-ru-full.jpg`
- `390-uz-full.jpg`, `390-ru-full.jpg`
- `768-uz-full.jpg`, `900-uz-full.jpg`, `901-uz-full.jpg`, `1024-uz-full.jpg`
- `1120-uz-full.jpg`, `1140-uz-full.jpg`, `1181-uz-full.jpg`
- `1280-uz-full.jpg`, `1440-uz-full.jpg`, `1920-uz-full.jpg`, `2560-uz-full.jpg`

Interaction/state screenshots:

- `mobile-320-menu.jpg`, `mobile-390-menu.jpg`
- `mobile-320-search.jpg`, `mobile-390-search.jpg`
- `desktop-900-search-open.jpg`, `desktop-1440-search-open.jpg`
- `desktop-1440-search-focus.jpg`
- `mobile-390-comparison.jpg`, `desktop-1440-comparison.jpg`
- `mobile-390-toast.jpg`, `desktop-1440-toast.jpg`
- `mobile-360-dealer-cta.jpg`

## 10. Limitations

- Only the public landing page was audited; no backend, API, Prisma, database, authentication, Identity, Task 02.44, dependency, or business-logic behavior was tested or changed.
- Screenshots are JPEG-compressed and were inspected as static images; fine rendering details may be softened.
- Automated checks use computed styles and DOM geometry; they cannot fully validate real assistive-technology output or physical touch behavior.
- Contrast was measured against effective computed background colors, not over images or complex layered backgrounds.
- Smooth-scroll behavior depends on timing; CTA scroll assertions were taken after a 700 ms wait.
- The production build was run during the audit and produced the `next-env.d.ts` artifact noted above.
- Temporary scripts and JSON metrics are in `/tmp/xdealer-audit` and are not committed.

## 11. Git Status Comparison

Baseline recorded at audit start: branch `main`; modified `apps/web/app/layout.tsx` and `apps/web/app/page.tsx`; untracked `apps/web/AGENTS.md`, `apps/web/app/globals.css`, `apps/web/app/icon.svg`, `apps/web/src/`, and the evidence directory.

Final state: branch `main`; latest commit `7711108 feat(web): implement localized landing page`; working tree contains only the audit-generated `apps/web/next-env.d.ts` modification and the untracked evidence/report files. No application source was changed during the audit. The build artifact can be reverted without affecting the landing page.

## 12. Scope Confirmation

- Audited only the public landing page.
- Did not modify application source, backend, API, Prisma, database, authentication, Identity, Task 02.44, dependencies, demo data, or business logic.
- Did not commit or push.
- Preserved existing repository changes; only added the report and required evidence screenshots.
