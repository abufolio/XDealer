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

---

# 13. Targeted Visual QA Corrections (Post-Audit)

**Date:** 2026-12-16
**Correction baseline:** clean working tree at `b53f07f` (the original audit above was recorded at `7711108`).
**Mode:** Targeted, read-only-to-backend correction of verified landing-page findings. No commit or push.

## 13.1 Verdict

All high and medium findings from the audit are fixed, except L-4 (small text), which is **partially fixed** by design: priority operational metadata is now 12 px on desktop, while very compact decorative/index metadata and some badges remain below 12 px to preserve the ledger hierarchy and avoid wrapping or overflow. No new horizontal overflow, clipped text, console error, failed request, or comparison drift was found in the final 40-combination browser matrix.

## 13.2 Exact Files Changed

Application source (4 files):

- `apps/web/app/globals.css`
- `apps/web/src/components/landing/Navbar.tsx`
- `apps/web/src/components/landing/MobileNavigation.tsx`
- `apps/web/src/components/landing/ProductSearch.tsx`

Audit documentation/evidence:

- `docs/architecture-review/XDEALER_LANDING_VISUAL_QA_FINAL.md` (this correction section)
- `docs/architecture-review/evidence/xdealer-landing-visual-qa-corrections/` (before/after screenshots)

No package, lockfile, backend, API, Prisma, database, authentication, Identity, Task 02.44, demo-data, or business-logic file was changed. `apps/web/next-env.d.ts` has no final modification.

## 13.3 Root Causes, Fixes, and Finding Classification

| Finding | Status | Root cause established | Fix applied |
|---|---|---|---|
| **C-1** — Market board row heights inconsistent at 961–1024 px (High) | **FIXED** | `.market-offer-dealer` uses `flex-wrap: wrap`; at narrow two-column hero widths the dealer name + verified badge wrap to a second line. `.market-offers` was a flex column, so each row kept its own wrapped height (60.1 px vs 77.1 px). | Changed `.market-offers` to `display: grid; grid-auto-rows: 1fr; gap: 8px;`. All rows now take the tallest content-driven height without fixed heights, truncation, hidden metadata, or font-size reduction. At ≤420 px, `.market-offer` gap is 8 px and inline padding 8 px so 12 px metadata does not introduce new wrapping at 360 px. |
| **H-1** — Mobile drawer focus trap / focus restore | **FIXED** | `MobileNavigation` had no Tab trap and no trigger ref. Focus restore in cleanup was also lost after default anchor navigation. | `Navbar` owns a `menuButtonRef` and passes it as `triggerRef`. `MobileNavigation` focuses the first focusable control on open, traps Tab and Shift+Tab inside the dialog, closes on Escape, locks body scroll, and restores focus to the menu toggle after Escape, close button, backdrop, or navigation link. Restore uses a zero-delay callback with `preventScroll` so it runs after anchor navigation. Panel has `tabIndex={-1}` as a fallback. Navigation architecture is unchanged. |
| **H-2** — Search focus indicators | **FIXED** | `.search-input:focus` and `.search-select:focus` removed the global outline and used only border color or a low-opacity shadow. | Replaced both with a combined focus rule: `outline: 3px solid var(--petrol-600); outline-offset: 2px; border-color: var(--petrol-700); box-shadow: 0 0 0 5px rgba(28, 101, 96, 0.18);`. The ring matches the petrol design language and is clearly visible on the paper search panel. |
| **H-3** — First Escape does not close search suggestions | **FIXED** | Native `<input type="search">` clear behavior fires an input/change event after the Escape keydown. That event ran `onChange`, set the query to empty, and reopened the panel after `setOpen(false)`. | When the panel is open, Escape now calls `event.preventDefault()` and `event.stopPropagation()` before `setOpen(false)`. First Escape closes the panel without changing the query. Empty, non-empty, and no-results states were tested. Typing, ArrowUp/ArrowDown, Enter, click selection, and active-descendant behavior are preserved. |
| **H-4** — Filter-clear touch target | **FIXED** | `.filter-clear` had `min-height: 32px`. | Added `display: inline-flex; align-items: center; min-height: 44px; margin-block: -6px; padding-inline: 2px;`. The visual bar height remains 54 px; the interactive height is 44 px. |
| **L-1** — Footer links 40 px high | **FIXED** | `.footer-link` had `min-height: 40px` (44 px only below 620 px). | Base `.footer-link` is now `min-height: 44px` at all tested widths. |
| **L-2** — Language buttons 42 × 40 px | **FIXED** | `.lang-btn` used `min-width: 42px; min-height: 40px`. | Header `.lang-btn` is now `min-width: 44px; min-height: 44px`. Mobile drawer buttons remain 48 × 44 px. |
| **L-3** — Toast close button 40 × 40 px | **FIXED** | `.toast-close` was 40 × 40 px. | Changed to 44 × 44 px. Accessible name is unchanged and close behavior still removes the toast. |
| **L-4** — Small labels/badges below 12 px | **PARTIALLY FIXED** | Many small labels were 8.5–11.5 px. Not all should increase because compact decorative/index metadata anchors the ledger hierarchy and some badges are width-constrained. | Priority text was raised: product price label `10.5/10 → 12/12`, freshness `11.5/10.5 → 12` (11 px only in 360–420 px two-column cards; 12 px at ≤339 px single column), product price currency `11.5/10.5 → 12`, product meta/offers mobile `11.5 → 12`, market-offer meta and market fresh `11.5 → 12`, market-offer price unit `11 → 12`, verified-mini `10 → 12`, cell-label `9.5 → 12`, offer-unit `11.5 → 12`, product-kicker `9.5/8.5 → 10.5/9.5`, badge-sm `9 → 11`. Some decorative/index labels remain below 12 px intentionally (see Remaining Limitations). |
| **L-5** — Toast-to-CTA spacing at 320 × 568 | **FIXED** | `.toast` was a fixed element with `left: 50%` and `width: auto`; shrink-to-fit was constrained to half the viewport (160–180 px), making the toast very tall. At 320 × 568 the bottom edge was 1.5 px from the first hero CTA; in RU and at other short heights it overlapped CTAs. | Set `.toast` to `width: max-content; max-width: calc(100vw - 32px); padding: 10px 12px 10px 16px;`. For short mobile viewports (`max-width: 620px` and `max-height: 700px`), the toast is placed at `top: calc(var(--header-height) + 12px); bottom: auto;` below the sticky header and above hero content. It no longer overlaps the hero CTA or title in UZ or RU. |
| **L-6 (original report)** — Market board rows vary with content | **FIXED** | Same flex-column / wrapping behavior tracked as C-1. | The grid row change in C-1 makes all three rows equal to the tallest content-driven row at every tested width and locale. |
| **L-7 (original) / L-6 in correction request** — How It Works tab wrapping | **FIXED** | At the correction baseline, both tabs were already one line at 360 px in UZ/RU, but at 320 px UZ the first tab wrapped to two lines. Padding and gap were too large for the narrowest two-column tab layout. | At `max-width: 420px`, `.how-tab` uses `gap: 4px; padding: 8px 4px;` while keeping `font-size: 12.5px`. At 320/360/390/430 px in both locales, both tabs now render as one line at equal 44 px height with no overflow. |

## 13.4 Before/After Measurements

### Market board rows (`C-1` / original `L-6`)

All values are the three `.market-offer` heights in px, top to bottom.

| Width | Locale | Before | After |
|---:|---|---|---|
| 960 | uz / ru | 60.1, 60.1, 60.1 | 60.7, 60.7, 60.7 |
| 961 | uz | 60.1, 77.1, 77.1 | 80.3, 80.3, 80.3 |
| 961 | ru | 77.1, 77.1, 77.1 | 80.3, 80.3, 80.3 |
| 973 | uz / ru | 60.1, 77.1, 77.1 | 80.3, 80.3, 80.3 |
| 1024 | uz / ru | 60.1, 77.1, 60.1 | 80.3, 80.3, 80.3 |
| 1079 | uz / ru | 60.1, 60.1, 60.1 (measured at baseline 1079) | 80.3, 80.3, 80.3 |
| 1120 / 1440 | uz / ru | 60.1, 60.1, 60.1 | 60.7, 60.7, 60.7 |

At every tested width, the three rows are equal within 0.5 px. Content-fit checks passed: no row overflow, no clipping, and all dealer names, verified badges, minimum-order metadata, and prices stay inside the row bounds. The slight height increase at wide mobile/small desktop sizes comes from the deliberate 12 px metadata increase, not from clipping or fixed heights.

### Interaction, touch targets, and polish

| Check | Before | After | Evidence |
|---|---|---|---|
| Filter-clear target | 93.3 × 32 px | 97.3 × 44 px; filter bar stays 54 px high | `after-390-uz-filter-clear.jpg` |
| Footer links | 40 px high desktop | 19 links, minimum 44.9 × 44 px at 390/768/1440 | Browser measurement |
| Header language buttons | 42 × 40 px | 44 × 44 px | Browser measurement |
| Mobile drawer language buttons | 48 × 44 px | 48 × 44 px (unchanged) | Browser measurement |
| Toast close | 40 × 40 px | 44 × 44 px, accessible label present | Browser measurement, `after-320x568-uz-toast.jpg` |
| Toast vs hero CTA at 320 × 568 (UZ) | Toast bottom 548.0 px, CTA top 549.5 px, gap 1.5 px | Toast top 84.0 px / bottom 160.6 px; CTA top 549.5 px; no overlap; title top 177.4 px, no overlap | `after-320x568-uz-toast.jpg` |
| Toast vs hero CTA at 320 × 568 (RU) | Earlier short-height matrix found overlap when toast was bottom-fixed | Toast top 84.0 / bottom 150.0 px; CTA top 524.4 px; no overlap | Browser measurement |
| Toast vs hero CTA at 360 × 667 and 390 × 700 (UZ/RU) | Bottom-fixed toast overlapped CTAs in the short-height matrix | Toast top 84.0 / bottom 150.0 px; no CTA or title overlap in all four locale/size combinations | Browser measurement |
| How It Works tabs | At 320 px UZ first tab wrapped to two lines; 360 px already one line at correction baseline | Both tabs one line, 44 px equal height at 320/360/390/430 px UZ/RU | `after-320-uz-how-tabs.jpg`, `after-360-uz-how-tabs.jpg` |
| Search input / select focus | Outline none; select shadow `rgba(28,101,96,0.22) 0 0 0 3px` | Input and select: `solid 3px rgb(28, 101, 96)`, offset 2 px, shadow `rgba(28,101,96,0.18) 0 0 0 5px` | `after-1440-uz-search-focus.jpg` |
| Search Escape | First Escape reopened panel after native input clear | First Escape closes panel; query remains `Coca` after 400 ms; `aria-expanded="false"`; empty and no-results states close too | Browser interaction measurements |
| Mobile drawer focus | Focus escaped after 42 Tabs; no restore after Escape | 24 Tab and 24 Shift+Tab presses stay inside dialog; Escape, close button, backdrop, and `#katalog` link all close and return focus to `.menu-toggle`; link lands section at 84.1/84.3 px with header 75 px | Browser interaction measurements, `after-390-uz-mobile-drawer.jpg` |
| Language switching | UZ default, RU persisted after reload | UZ default → RU stored/pressed → reload RU → back to UZ; drawer switch also updates `lang` and keeps panel open | Browser persistence test |
| Reduced motion | Scroll auto, transitions ~0.00001s | Confirmed `scroll-behavior: auto`, transition `1e-05s`, hero primary CTA still focuses search | Browser check |

## 13.5 Browser Regression Results

Test environment: headless Google Chrome 159.0.8154.58 with cached `playwright-core` 1.62.1, production build served at `http://127.0.0.1:3100/`.

Matrix: **40 combinations** = 17 widths × 2 locales (`uz-Latn`, `ru`) at 900 px height, plus 3 short-height viewports × 2 locales.

- Widths: 320, 360, 390, 430, 768, 900, 960, 961, 973, 1024, 1079, 1120, 1140, 1181, 1280, 1440, 1920.
- Short heights: 320 × 568, 360 × 667, 390 × 700.

| Matrix check | Result |
|---|---:|
| Horizontal overflow failures | 0 / 40 |
| Document width mismatches | 0 / 40 |
| Clipped text failures | 0 / 40 |
| Console errors / page errors | 0 / 0 |
| Failed requests / external requests | 0 / 0 |
| Search placeholder / region select fitting failures | 0 / 0 |
| Category label/arrow overlap failures | 0 / 40 |
| H1 errors / duplicate IDs | 0 / 0 |
| Unnamed controls / missing labels | 0 / 0 |
| Focusable elements inside `aria-hidden` | 0 / 40 |
| Comparison header-to-row drift failures (≥1181 px) | 0 |
| Desktop navigation wrapping/overflow failures (≥1120 px) | 0 |
| Market row inequality failures | 0 / 40 |
| Market content clipping/overflow failures | 0 / 40 |
| SEO title/meta/lang/skip/landmark failures | 0 |

Additional specific checks:

- Search: suggestions count 2 for `Coca`; ArrowDown changes `aria-activedescendant` and selected option; first Escape closes in non-empty, empty, and no-results states; query is not unexpectedly cleared; Enter and click selection update the input/panel and comparison correctly at 1440 and 390 px in UZ/RU.
- Mobile suggestions remain visible after the existing smooth scroll completes at 390 px (dropdown fully inside viewport after ~300 ms; verified at 100, 300, 700, and 1200 ms).
- Category select/clear works at 390/768/1440 px: 12 → filtered products → 12, filter bar and clear button removed. Product card/toast flows still work.
- Footer at 390/768/1440 px: 19 visible links, minimum 44.9 × 44 px; touch layout and desktop layout both pass.
- Visual review at 320 and 360 px: no overflow, no clipped text; at 360 px UZ market metadata stays one line after the narrow-screen gap adjustment; RU market metadata wrapping matches the baseline pattern (first row wrapped) and rows remain equal. Freshness wrapping at 360 px matches the pre-correction pattern; at 390 px freshness fits one line. Screenshots: `after-320-uz-product-grid.jpg`, `after-360-uz-product-grid.jpg`, `after-360-ru-product-grid.jpg`.

## 13.6 Static Validation Results

Run after the final edit:

| Check | Result |
|---|---|
| TypeScript (`./apps/web/node_modules/.bin/tsc -p apps/web/tsconfig.json --noEmit`) | **Pass**, exit 0 |
| ESLint (`./node_modules/.bin/eslint apps/web/app apps/web/src`) | **Pass**, exit 0 |
| Boundary check (`node scripts/check-boundaries.mjs`) | **Pass**, 4 packages, 77 modules, 0 violations |
| Production build (`cd apps/web && ./node_modules/.bin/next build`) | **Pass**, exit 0, routes `/`, `/_not-found`, `/icon.svg` |

## 13.7 Correction Evidence Index

All correction evidence is under `docs/architecture-review/evidence/xdealer-landing-visual-qa-corrections/`.

Before/after pairs:

- Market board: `before-961-uz-market-board.jpg` → `after-961-uz-market-board.jpg`; `before-1024-uz-market-board.jpg` → `after-1024-uz-market-board.jpg`; `before-1024-ru-market-board.jpg` → `after-1024-ru-market-board.jpg`.
- Search focus: `before-1440-uz-search-focus.jpg` → `after-1440-uz-search-focus.jpg`.
- Mobile drawer: `before-390-uz-mobile-drawer.jpg` → `after-390-uz-mobile-drawer.jpg`.
- Toast at 320 × 568: `before-320x568-uz-toast.jpg` → `after-320x568-uz-toast.jpg`.
- How It Works tabs: `before-320-uz-how-tabs.jpg` → `after-320-uz-how-tabs.jpg`; `before-360-uz-how-tabs.jpg` → `after-360-uz-how-tabs.jpg`.
- Filter clear: `before-390-uz-filter-clear.jpg` → `after-390-uz-filter-clear.jpg`.

Additional after screenshots:

- `after-320-uz-product-grid.jpg`, `after-360-uz-product-grid.jpg`, `after-360-ru-product-grid.jpg`.

## 13.8 Remaining Limitations

- **L-4 remains partially fixed.** Some compact decorative/index labels are intentionally below 12 px: for example `.eyebrow` 11.5 px, `.category-index-num` 10.5 px, `.market-board-label` 10.5 px, `.market-board-stamp` 9.5 px, `.market-lowest-tag` 9 px, `.lowest-badge` 9 px, `.hero-topline` 9.5/10.5 px, `.mobile-nav-link::before` 10.5 px, `.mobile-nav-label` 10.5 px, `.search-label` 10 px, `.search-dropdown-title` 10 px. Increasing these would risk badge overflow or weaken the compact ledger hierarchy, so they were left compact.
- **Short-screen toast placement is intentionally top-below-header.** On viewports up to 620 px wide and 700 px tall, the toast now appears below the sticky header so it cannot collide with stacked hero CTAs or the title. Wider/taller viewports keep bottom-center placement. This is a responsive layout change, not a new component.
- At 320 and 390 px the mobile panel is 100% wide, so the backdrop sits behind the panel and cannot be pointer-clicked there; Escape, close button, and navigation links cover the close paths. Backdrop close/focus restore was also checked programmatically.
- Browser checks use DOM geometry, computed styles, and JPEG screenshots; no physical touch device or screen reader was used. Contrast colors were not changed by this correction, so the original contrast measurements remain applicable.
- Temporary QA scripts and JSON metrics were kept in `/tmp` and are not part of the repository.

## 13.9 Git Status and Scope Confirmation

Baseline before correction edits (2026-12-16): branch `main`, clean working tree at `b53f07f`.

Expected final working tree:

- Modified application source: `apps/web/app/globals.css`, `apps/web/src/components/landing/Navbar.tsx`, `apps/web/src/components/landing/MobileNavigation.tsx`, `apps/web/src/components/landing/ProductSearch.tsx`.
- Modified report: `docs/architecture-review/XDEALER_LANDING_VISUAL_QA_FINAL.md`.
- Untracked evidence: `docs/architecture-review/evidence/xdealer-landing-visual-qa-corrections/`.
- No staged changes, commit, or push.

Scope confirmation:

- Only the public landing page under `apps/web` and the QA report/evidence were changed.
- No backend, API, API contract, Prisma schema/migration, database, authentication, Identity, Task 02.44, demo data, or business logic was changed.
- No new dependencies were added; no package manifest or lockfile changed.
- The Modern Trade Ledger visual identity, content, SEO wording, and existing demo behavior are preserved.
