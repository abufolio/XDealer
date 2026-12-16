# XDealer Execution Readiness Reconciliation

## 1. Executive Summary

This documentation-only reconciliation report inspects the actual repository state (main, HEAD cbd3ed8, 5 untracked files), verifies all owner and technical decisions against authoritative source documents, and produces a corrected decision status table, technical finding reassessment, database freeze verdict, and an accelerated MVP critical path for the December 20–25, 2026 target.

**Key findings:**

- **No D-series or Q-series decisions are Accepted.** All remain Proposed or Open. The historical report that listed D-10/Q-02, Q-15, and Q-16 as "Accepted" does not match the repository evidence. The OWNER_DECISION_REGISTER.md explicitly states: "Hech bir D-series Proposed statusi yoki Q-series Open statusi o'zgartirilmaydi" — none of the D-series Proposed or Q-series Open statuses have been changed.

- **Owner decisions requiring approval:** D-01, D-03, D-07, D-09, D-10, D-11, Q-01, Q-02, Q-03, Q-04, Q-06, Q-08, Q-09, Q-10, Q-11, Q-15, Q-16, ODR-B01, ODR-B03 — 29 pending owner decisions identified in the register.

- **Database Freeze verdict:** NO-GO. Six blockers: IR-02 (evidence gap), IR-03 (products search columns), IR-08 (quantity precision), IR-09 (NULL-distinct unique), IR-12 (promotions schema), IR-13 (cross-table constraints). Plus D-09/D-10/D-11 undecided.

- **Architecture Freeze verdict:** NO-GO. ADR-001…ADR-005 all Proposed; IR-04 (module ownership), IR-05 (circular dependencies) remain.

- **MVP readiness for Dec 20–25, 2026:** NOT READY. Zero end-to-end MVP functions implemented. Backend foundation (auth, RBAC, companies) not started. Database schema draft unvalidated. No initial migrations possible.

- **Repository state:** main branch, HEAD cbd3ed8, 5 untracked files in docs/architecture-review/. Working tree clean except expected untracked files. No source code, schema, migrations, or ADR status changes were made during this audit.

## 2. Actual Repository State

| Item | Value |
|---|---|
| Branch | main |
| HEAD commit | cbd3ed8 fix(web): resolve landing page visual QA findings |
| Working tree | Clean (5 untracked files in docs/architecture-review/) |
| Untracked files | XDEALER_INDEPENDENT_QA_REPORT.md, XDEALER_MVP_READINESS_REPORT.md, XDEALER_OWNER_DECISIONS_CLOSURE_PLAN.md, XDEALER_OWNER_SESSION_P1_P3.md, XDEALER_OWNER_SESSION_P1_P3_QA.md |
| Remote | https://github.com/abufolio/XDealer.git |
| Monorepo | pnpm 12 workspace: apps/api, apps/web, packages/shared, packages/config |
| Stack | NestJS 12, TypeScript 6, Node >=24.15, pnpm >=12 |
| CI | .github/workflows/ci.yml — 7 steps (install, boundary, boundary tests, build, typecheck, lint, test) |
| Package status | apps/api: foundation only (23 .TS files, no business modules, Prisma Client unmounted); apps/web: public landing only (23 components, no auth/dealer/admin); packages/shared: health contract + 2 tests; packages/config: ESLint/tsconfig baseline |
| API routes | GET /api/v1/health (200), GET /health/ready (503 `database: not_configured`) |
| Prisma schema | apps/api/prisma/schema.prisma: 434 rows, 10 models, DRAFT NOT FROZEN, no migration tooling installed |
| Typecheck (pnpm) | FAIL — local Node 24.13.0 < required 24.15.0 engine constraint |
| Vitest: api | 153/153 PASS (shared 2/2) |
| Lint | PASS |
| Boundary tests | PASS — 0 violations |

## 3. Authoritative Sources

The following documents are the source of truth for this reconciliation. Every conclusion references the exact source document and section or line.

### 3.1 Owner Decision Register

- **Path:** `docs/architecture-review/OWNER_DECISION_REGISTER.md`
- **Date:** 2026-12-08 (owner register date); last owner approval 2026-12-14
- **Content:** 53 owner cards / 56 IDs / 70 items / 29 pending owner decisions
- **Key quote (§8.1):** "Jami register item/card: 70; Haqiqiy pending owner qarorlari: 29 — D-01…D-03, D-09…D-11; Q-04…Q-12, Q-14…Q-16; ODR-P01…P07; ODR-B01…B03; Q-Identity-05 (faqat distribyutor scope'ni). O-1 (`ODR-A01`), `ODR-E01`…`ODR-E08`, `ODR-R01`…`ODR-R07`, `Q-Identity-01`…`Q-Identity-04` va `Q-Identity-06`…`Q-Identity-09` approved, pending emas."
- **Owner-approved decisions (explicit):** O-1 (`ODR-A01`, cache/queue deferral, 2026-12-12); `ODR-E01`…`ODR-E08` (HTTP error contract, 2026-12-13); `ODR-R01`…`ODR-R07` (rate limiting, 2026-12-13); `Q-Identity-01`…`Q-Identity-04` and `Q-Identity-06`…`Q-Identity-09` (2026-12-14); `Q-Identity-05` (Dealer scope only, conditional, 2026-12-14).
- **Register §10 (approval log):** 27 rows. Q-16 has no separate row — it is merged into the `D-11 / Q-03 / Q-16` row. The `Owner answer` field contains sub-answers: `D-11/Q-03: ...` and `Q-16: ...`.

### 3.2 Owner Session (P1/P3)

- **Path:** `docs/architecture-review/XDEALER_OWNER_SESSION_P1_P3.md`
- **Date:** 2026-12-16
- **Content:** 9 decisions in P1/P3 packages, all Proposed/Open. No decisions Accepted.
- **Section 0 (Qisqa xulosa):** All 9 decisions' joriy holati o'zgarishsiz qoldirilgan. "bu 9 qarorning hech biri hozir tasdiqlangan emas."
- **Section 9 (Ketma-ketlik tekshiruvi):** P1–P3 tartib: D-09 → D-01 → D-03 → ODR-B01 → ODR-B03 → D-11/Q-03 → Q-15; Q-14 mustaqil.
- **P1 decisions:** D-09/Q-01 (branch pricing scope, Proposed); D-01 (offer uniqueness, Proposed).
- **P2 decisions:** D-03 (measurement, Proposed); ODR-B01 (min_order_qty/unit, Unresolved).
- **P3 decisions:** ODR-B03 (stale visibility, Unresolved); D-11/Q-03 + Q-16 (Proposed; Q-03 Open; Q-16 Open); Q-15 (Open); Q-14 (Open).

### 3.3 Architecture Decisions (D-01…D-11)

- **Path:** `docs/architecture-review/ARCHITECTURE_DECISIONS.md`
- **Status vocabulary:** Proposed (recommended, awaiting owner approval); Accepted (approved by owner, **none Accepted**); Rejected; Superseded.
- **Rule (doc header):** "Rule for future work: no decision may be marked Accepted by an agent. Only the project owner can do that, and the change must be recorded in REVIEW_CHANGELOG.md."
- **All D-01…D-11 statuses:** Proposed. None Accepted.

Specific statuses:
- D-01: Proposed (offer ownership/uniqueness)
- D-02: Proposed (subscription/payment state machines)
- D-03: Proposed (measurement: dimension/base unit/pack)
- D-04: Proposed (X-Company-Id selector)
- D-05: Proposed (search on PostgreSQL + aliases)
- D-06: Proposed (Telegram initData verified, never persisted)
- D-07: Proposed (offer lifecycle vs freshness separate fields)
- D-08: Proposed (soft delete per-table, not global)
- D-09: Proposed (branch-level pricing is optional, hybrid model recommended)
- D-10: Proposed (MVP is UZS-only; currency column stays)
- D-11: Proposed (offer precedence: eligible branch → fallback)

### 3.4 Open Questions (Q-01…Q-16)

- **Path:** `docs/architecture-review/OPEN_QUESTIONS.md`
- **Rule (doc header):** "a default is not an answer, and a recommendation is not an approval. Defaults and recommendations are labeled [PROPOSED] in the documents that use them. A question closes only when the project owner explicitly accepts the recommendation and the change is recorded in REVIEW_CHANGELOG.md."
- **All Q-01…Q-16 statuses:** Open. None Accepted.

Specific statuses:
- Q-01: Open (branch-level pricing required at launch?)
- Q-02: Open (MVP single-currency UZS only?)
- Q-03: Open (which offer wins when company-wide and branch both apply?)
- Q-04: Open (SMS provider / Telegram requestContact?)
- Q-05: Open (can moderator also own dealer company?)
- Q-06: Open (legal obligations for personal data, advertising, retention?)
- Q-07: Open (advertisement monetization — paid, house, mixed?)
- Q-08: Open (Free plan limits / trial policy?)
- Q-09: Open (RPO/RTO targets?)
- Q-10: Open (price history retained forever?)
- Q-11: Open (staff permissions branch-scoped?)
- Q-12: Open (public price history endpoint allowed?)
- Q-13: Open (in-platform ordering/payment ever intended?)
- Q-14: Open (freshness notification cadence?)
- Q-15: Open (which branch offer wins when two branches cover same store region?)
- Q-16: Open (should out_of_stock offers appear in search results?)

### 3.5 Implementation Readiness Gate

- **Path:** `docs/architecture-review/IMPLEMENTATION_READINESS_GATE.md`
- **Date:** 2026-12-07
- **Principal Software Architect / Senior Backend Engineer**
- **Verdict:** CONDITIONAL GO — repo bootstrap + identity/tenancy modelini boshlash mumkin; **Database Freeze — NO-GO**
- **Key clause:** "Hech bir ADR qabul qilinmagan. ADR-001 Proposed bo'lib qoladi. Boshqa ADR va D-01…D-11 Proposed. Shundan 3 tasi (D-09/D-10/D-11 = Q-01/Q-02/Q-03) bevosita birinchi migratsiyaga tegishli."
- **Database Readiness:** NO-GO. 6 blockers: IR-02, IR-03, IR-08, IR-09, IR-12, IR-13. Plus D-09/D-10/D-11 undecided.

### 3.6 Independent QA Re-audit

- **Path:** `docs/architecture-review/XDEALER_INDEPENDENT_QA_REPORT.md`
- **Date:** 2026-12-16
- **Verdict:** PASS WITH ISSUES
- **H-03 finding:** Register §10 format has 6 columns but does not include the specified `tasdiqlovchi` (approver) and `evidence` fields as originally described. This was correctly flagged as a Medium issue.
- **6 of 7 corrections verified as fully correct.** H-03 partially correct — format has 6 columns but misses `tasdiqlovchi` and `evidence` fields in the way described.

### 3.7 MVP Readiness Report

- **Path:** `docs/architecture-review/XDEALER_MVP_READINESS_REPORT.md`
- **Date:** 2026-12-16
- **Verdict:** NOT READY. Namangan MVP pilot 2026-12-20…25 da boshlanishi uchun tayyor emas.
- **Key blocker:** Zero MVP business functions implemented end-to-end. Database Freeze NO-GO. Architecture Freeze NO-GO. All ADRs Proposed.

## 4. Owner Decision Reconciliation

This section verifies each decision against the actual source documents, carrying no status forward from previous reports.

### 4.1 Verification Results

| Decision | Source Document | Previously Reported | Actual Status | Approval Date | Evidence Location | Remaining Dependency | MVP Blocker |
|---|---|---|---|---|---|---|---|
| D-10 / Q-02 — UZS-only currency | ARCHITECTURE_DECISIONS.md §D-10; OPEN_QUESTIONS.md §Q-02 | Accepted (historical) | **Proposed** | — | ARCHITECTURE_DECISIONS.md §D-10; OPEN_QUESTIONS.md §Q-02 | Q-02 owner approval | DB Freeze (CHECK constraint) |
| Q-15 — Branch offer tie-break | OPEN_QUESTIONS.md §Q-15; BUSINESS_LOGIC.md §3 | Accepted (historical) | **Open** | — | OPEN_QUESTIONS.md §Q-15; BUSINESS_LOGIC.md §3 | Q-15 owner approval | Search resolution test |
| Q-16 — Out-of-stock visibility | OPEN_QUESTIONS.md §Q-16; ARCHITECTURE_DECISIONS.md §D-11 | Accepted (historical) | **Open** | — | OPEN_QUESTIONS.md §Q-16; AD §D-11 | Q-16 owner approval | Display + dealer count |
| D-09 / Q-01 — Branch pricing | ARCHITECTURE_DECISIONS.md §D-09; OPEN_QUESTIONS.md §Q-01 | Proposed / Open | **Proposed** | — | ARCHITECTURE_DECISIONS.md §D-09; OPEN_QUESTIONS.md §Q-01 | Q-01 owner approval | Offers, branches, DB Freeze |
| D-11 / Q-03 — Offer resolution | ARCHITECTURE_DECISIONS.md §D-11; OPEN_QUESTIONS.md §Q-03 | Proposed / Open | **Proposed** | — | ARCHITECTURE_DECISIONS.md §D-11; OPEN_QUESTIONS.md §Q-03 | Q-03 owner approval (independent of Q-16) | Search resolver, DB Freeze |

### 4.2 Corrected Pending Decision Count

- **Total unique owner decisions:** 53 cards / 56 IDs in the register
- **Approved (Owner-approved, recorded in register):** O-1 (`ODR-A01`), `ODR-E01`…`ODR-E08`, `ODR-R01`…`ODR-R07`, `Q-Identity-01`…`Q-Identity-04`, `Q-Identity-06`…`Q-Identity-09` — 24 decisions
- **Still pending (Proposed or Open):** 29 decisions — D-01, D-02, D-03, D-09, D-10, D-11; Q-01, Q-02, Q-03, Q-04, Q-05, Q-06, Q-07, Q-08, Q-09, Q-10, Q-11, Q-15, Q-16; ODR-B01, ODR-B03, ODR-P01…P07
- **Accepted:** 0 (zero) D-series or Q-series decisions have been Accepted. Only the 24 technical/identity decisions listed above are Approved.

### 4.3 Shared Row Structure (D-11/Q-03/Q-16)

Register §10 has one row for `D-11 / Q-03 / Q-16`. The `Owner answer` field contains three sub-answers:
- `D-11/Q-03: Eligible branch offer wins; company-wide fallback when branch ineligible.`
- `Q-16: Show out-of-stock with label; company-wide fallback suppressed.`
These are independent — Q-16 does not cause D-11/Q-03 to be approved. The shared row preserves the structure but documents each sub-answer separately.

## 5. Technical Decision Reconciliation

This section assesses all ADRs and technical decisions against actual source documents.

### 5.1 ADR Status Table

| ADR | Current Status | Decision Complete? | Implementation Blocker? | Required Action |
|---|---|---|---|---|
| ADR-001 Technology Stack | Proposed; Prisma, Prisma 7.x Stable, Node.js 24 LTS owner-approved; other choices Technical Lead-selected, closure pending | No — exact patch/dependency compatibility unverified; no package manifest/lockfile | Stack decision record updated; no DB blocker yopildi | Owner/ADR closure process; never mark Accepted without approval |
| ADR-002 Modular Monolith | Proposed; recommended architecture, not strict TZ requirement | No — MODULES.md ownership/cycle findings remain (IR-04/IR-05) | **Yes** for module implementation/freeze | Preserve owner/architecture decision and resolve graph/ownership findings |
| ADR-003 Database Design | Proposed (2026-12-04 amend) | Yes (model level) — company ownership, partial unique, unit model, lifecycle | **Yes** — IR-03, IR-08, IR-09 hujjatlararo bo'shliqlar | ADR-003 tasdiqlash va IR-03/08/09 ni yopish |
| ADR-004 Telegram Mini App | Proposed; optional/deferred extension, not MVP mandatory | No — Q-04 remains open if pursued | No MVP blocker | Keep Proposed; do not add Mini App to MVP; preserve Telegram contact/notifications |
| ADR-005 Search Strategy | Proposed | Yes — PostgreSQL FTS + pg_trgm, normalization, benchmark protokoli | Yo'q (foundation uchun) — search bosqichida SR-10 o'lchovi kerak | Tasdiqlash; benchmarkni o'lchash (RM-18) |

### 5.2 Technical Decision (D-01…D-11) Status Table

| ID | Status | Biznes talabiga mosligi | DB uchun yetarliligi | BE uchun yetarliligi | Ochiq savol | Blocker |
|---|---|---|---|---|---|---|
| D-01 Offer ownership/uniqueness | Proposed | Ha — TZ §14.4, §5.4 | **Ha** — 2 partial unique + composite FK aniq | Ha | — | DB Freeze (owner tasdig'i) |
| D-02 Subscription/payment state machines | Proposed | Ha — TZ §11 | **Ha** — 6 status, one-live index | Ha — transition table | — | DB Freeze |
| D-03 Measurement (dimension/base/pack) | Proposed | Ha — TZ §4.5 | **Proposed contract documented; owner review pending** — §16 and DATABASE_RULES §§1–2 | Proposed formula | — | DB Freeze |
| D-04 X-Company-Id selector | Proposed | Ha — TZ §3.1 | N/A | **Ha** — norma bitta joyda | — | BE Foundation |
| D-05 Search on PostgreSQL + aliases | Proposed | Ha — TZ §4.2 | **Yo'q** — search ustunlari products da yo'q (IR-03) | Ha | — | Search bosqichi |
| D-06 Telegram initData | Proposed | Ha | Ha — auth_method, session maydonlari | Ha | Q-04 | Telegram bosqichi |
| D-07 Lifecycle vs freshness | Proposed | Ha — TZ §5.4 | Ha — status/freshness ajratilgan | Ha — §3.1 predicate | Q-16 | DB Freeze |
| D-08 Soft delete per-table | Proposed | Ha — TZ §7.2 | Ha — jadval bo'yicha siyosat | Ha | — | DB Freeze |
| D-09 Branch pricing optional | Proposed | **Taxminiy** — "zarur bo'lsa" = ruxsat, majburiyat emas ([ASSUMPTION]) | Ha — sxema o'zgarmaydi | Ha — D-11 resolver | **Q-01** | DB Freeze + Offers |
| D-10 UZS-only | **Proposed** | **Taxminiy** — launch bozori UZS | **Qisman** — CHECK (currency='UZS') [PROPOSED] | Ha | **Q-02** | DB Freeze |
| D-11 Precedence (eligible branch → fallback) | **Proposed** | **Taxminiy** — biznes qoidasi, TZ'da yo'q | Ha — yangi ustun kerak emas | Ha — yagona resolver | **Q-03, Q-15** | DB Freeze + Search test |

### 5.3 Open Questions (Q-01…Q-16) — Actual Severity

| ID | Blocks | Actual Severity if Unanswered | Technical Problem | Still Unresolved | Blocks DB Freeze | Blocks Initial Migrations | Blocks Backend Implementation | Can Defer Beyond MVP | Required Closure Evidence |
|---|---|---|---|---|---|---|---|---|---|
| Q-01 | DB, BE | High | Branch pricing default rule undetermined; partial unique indexes + resolver depend on it | Yes | Indirect (via D-09/D-11) | No | No | No | Owner variant (A/B/C) approval |
| Q-02 | DB, BE | High | `CHECK (currency='UZS')` undetermined; omitted/null/empty currency behavior unresolved | Yes | Yes (IR-03 successor) | Yes (migration blocker) | No | No | Owner UZS-only approval + CHECK constraint definition |
| Q-03 | BE | High | Deterministic dealer count/price undetermined; resolver lacks precedence rule | Yes | Indirect (via D-11) | No | No | No | Owner D-11/Q-03 acceptance + fallback policy |
| Q-04 | BE, LEGAL | Medium | SMS provider selected; Telegram requestContact integration pending | Yes (partially) | No | No | No | No | SMS provider contract; Telegram verification payload check |
| Q-05 | BE, LEGAL | Low/ Medium | Conflict-of-interest policy unenforced; no audit trail | Yes | No | No | No | Yes (policy risk, not schema blocker) | Owner policy: prohibit / allow-with-audit / allow-without-restriction |
| Q-06 | LEGAL, DB | Medium | Retention periods, lawful basis undefined; deletion jobs cannot be designed | Yes | No | Yes (deletion policy) | No | Yes (can defer beyond MVP) | Legal counsel data-class retention matrix |
| Q-07 | BE, FE | Low | Ad billing model undetermined; reporting workflow unknown | Yes | No | No | No | Yes (ad reporting, not core MVP) | Owner: paid / house / mixed |
| Q-08 | DB, BE | Medium | Seed data (plans, limits) undetermined; billing acceptance pending | Yes | No | Yes (seed data blocker) | No | No | Owner Free plan limits + trial policy approval |
| Q-09 | infra | Low | Backup frequency, RPO/RTO targets undetermined; drill design pending | Yes | No (infra, not schema) | No | No | Yes (operational SLA) | Owner: RPO/RTO targets |
| Q-10 | DB, LEGAL | Medium | Price history retention period undefined; deletion contradicts append-only rule | Yes | No (can redesign later) | Yes (schema blocker if forever) | No | No | Legal counsel retention period + archive policy |
| Q-11 | DB, BE | Low | Branch-scoped staff permissions optional; not required by TZ | Yes | No | No | No | Yes (optional feature) | Owner: company-wide only / optional branch / separate table |
| Q-12 | BE, FE | Low | Public price history endpoint scope undefined; dealer privacy risk | Yes | No | No | No | No | Owner: public aggregate / dealer-specific / fully public |
| Q-14 | BE | Low | Notification cadence undetermined; dedup key undefined | Yes | No | No | No | Yes (notification UX, not core) | Owner: threshold crossing / daily digest / both |
| Q-15 | BE | Medium | Branch-vs-branch tie-break undetermined; search resolution non-deterministic when two branches cover same region | Yes | Yes (final search-resolution test) | No | Yes (search resolver test) | No | Owner tie-break: lowest normalized price → latest last_price_updated_at → offer ID |
| Q-16 | BE, FE | Medium | Out-of-stock visibility undetermined; display + dealer count semantics affected | Yes | No (display only, not schema) | No | Yes (display + count) | No | Owner: show with label / hide / always hide |

**Summary:** 3 blockers for DB Freeze (Q-02, Q-08, Q-10 — via IR-03/08/09 chain). 2 blockers for search/resolution (Q-15, Q-16). The remaining 11 are policy questions deferrable beyond MVP or low severity.

## 6. Technical Finding Reassessment

This section revalidates IR-01 through IR-19 against the actual repository state.

### 6.1 IR-01 through IR-19 Current Status

| IR | Severity | Current Problem | Still Unresolved | Blocks DB Freeze | Blocks Initial Migrations | Blocks Backend Implementation | Can Defer Beyond MVP | Required Closure Evidence |
|---|---|---|---|---|---|---|---|---|
| IR-01 | — | Prisma schema vs raw SQL llegarasi (hujjat holati) | Yes — config, migration, extension, Client generation workflow not implemented, runtime un-verified | No (implementation issue, not DB blocker) | No | Yes (Prisma schema impl) | Yes (need Prisma config + migration strategy) | Prisma config, migration history, extension/enum verification; runtime safety verification |
| IR-02 | — | Ta'riflanmagan topilma (evidence gap) | **Yes** — severity, ma'lumot, bosqichi hali ANIDQOLANDI | **Yes** (per Gate §12, listed as Database Freeze blocker) | **Yes** (evidence gap prevents DB Freeze closure) | No | No | **Required:** define severity, identify evidence, assign owner; register entry must document this |
| IR-03 | CRITICAL | `products` search ustunlari (`normalized_name`, `search_vector`, `search_text`) indekslari ro'yxatida bor, lekin `products` jadvalida yo'q | **Yes** — kerakli ustun va indeks qo'shilmagan, Prisma `Unsupported` maydonlar talab qiladi; search bojikizda qayta dizaynga majbur | **Yes** — Database Freeze bloklovchisi | **Yes** — first migration cannot include search columns | Yes (search projection) | No | **Required:** add `search_vector tsvector`, `normalized_name text` to `products` table; create GIN indexes; verify Prisma 7 partial index round-trip |
| IR-04 | CRITICAL | Modul egaligi ziddiyati: `company_members`, `company_branches` ikki modulda "Entities" — `export_jobs` hech kimga yo'q | **Yes** — modular monolith "module owns its table" qoida buzilganday repository chegarasi buziladi; keyin ajratish qimmat | No (modular blocker, not DB Freeze) | No | Yes (module skeletons) | Yes (need module ownership decisions) | Owner decision: `company_members` → CompanyMembersModule, `company_branches` → BranchesModule, `export_jobs` → ImportsModule (or new Exports); circular dependency resolutions |
| IR-05 | HIGH | 8 ta circular dependency (Auth↔Telegram, Telegram↔Notifications, Products↔Brands, Products↔Imports, Offers↔Pricing, Offers↔Promotions, Contacts↔Analytics, Subscriptions↔Payments) | **Yes** — mermaid grafik "no cycles" degan taassurot beradi, satrlar esa buni rad etadi; CI depcruise gate birinchi kundan yiqiladi | No (foundation blocker, not DB Freeze) | No | Yes (backend foundation) | Yes (need dependency resolution before module skeletons) | Resolve each cycle: event vs owned service interface; extract shared contracts |
| IR-06 | HIGH | Product DTO'lari o'chirilgan unit modelini ishlatadi — `POST /dealer/product-requests` va `POST /admin/products` maydonlari AR-04 bo'yicha o'chirilgan (`products.unit`, `volume_*`, `units_per_box`); yangi model `dimension`, `base_unit`, `base_quantity`; DTO'dan schema'ga map qilib bo'lmaydi | **Yes** — moderator/dealer birinchi ekranlari to'g'ri kontrakt ustida qurilmaydi; DTO → schema mapping texniki mazmun emas, biznes mazmun emas | No (API contract blocker) | No | Yes (catalog implementation) | No | **Required:** update both DTOs to `dimension`/`baseUnit`/`baseQuantity`; validate map in codegen or transformation layer |
| IR-07 | HIGH | Branch CRUD API yo'q — `GET/POST/PATCH /dealer/branches` hujjatlarda yo'q; FR-015 "kompaniyaning bir nechta filiali bo'lishi mumkin" talab qiladi; `dealer_offers.branchId` mavjud; ammo branch yaratishning yagona yo'li bo'lmasa `branchId` hech qachon ishlatilmaydi | **Yes** — D-09 Variant A qabul qilinsa branch maydoni olib tashlanadi; Variant C tanlansa branch selector ixtiyoriy bo'ladi, lekin API yo'q | No (API blocker, not DB Freeze) | No | Yes (branch management) | Yes (need BranchesModule + FR-015 kontrakti) | Owner D-09 variant approval + FR-015 kontrakt yozish |
| IR-08 | HIGH | Quantity precision va formula nomuvofiqligi — `NUMERIC(12,3)` model to'g'ri, lekin formula teshigi bor (IR-08) logical-schema review va Prisma/migration tekshiruvi qolgan | **Yes** — logical schema yoki runtime tasdig'i emas; `base/pack/min-order quantity uchun NUMERIC(12,3)` — yagona qaror; promotion quantity precision va `min_order_qty` birligi hali yozilmagan | **Yes** — Database Freeze bloklovchisi | Yes (precision/formula affects migration) | Yes (offer write path, DTO) | No | **Required:** owner/architect logical schema review; define formula contract; IR-08 closure evidence |
| IR-09 | HIGH | NULL-distinct unique teshiklari — `search_synonyms`, `product_search_terms`, `import_job_errors` hujjatda to'liq birxillashtirilmagan; `import_job_errors.column_name` multiplicity unresolved; §16 ga qarang | **Yes** — nullable-key rules hujjatda to'liq birxillashtirilmagan; katalog synonym qo'shganda dublikat paydo bo'ladi; import xatolari takrorlanadi; keyin tozalash migratsiyasi kerak | **Yes** — Initial Migration bloklovchisi | **Yes** (multiplicity unresolved prevents migration) | Yes (import UI/error contract) | No | **Required:** owner `import_job_errors.column_name` semantikasini tanlaydi; Prisma 7 representation, custom SQL va replay/shadow verification implementatsiya bosqichida tekshiriladi |
| IR-10 | HIGH | Telegram unlink qoidasi ikki xil — AUTH_ENDPOINTS "sessions from Mini App remain valid until expiry [PROPOSED]" deydi; autentifikatsiya va xavfsizlik hujjatlari "unlink revokes all `auth_method='telegram'` sessions" deydi | **Yes** — noto'g'ri variant tanlansa, Telegram akkauntidan uzilgan sessiya 30 kuncha yashaydi — account takeover oynasi | No (Auth blocker, not DB Freeze) | No | Yes (Telegram implementation) | Yes (need AUTH_ENDPOINTS revoke variant tuzish) | AUTH_ENDPOINTS ni revoke varianti bilan tuzish (yoki ataylab qoldirilsa, ADR bilan asoslash) |
| IR-11 | HIGH | Admin plan o'zgartirish billing state machine'ni chetlab o'tadi — qoida "faqat verified payment subscription'ni `active` qiladi, bitka tirik subscription"; admin endpoint `planId` oladi, audit yozadi, limit qo'llaydi — lekin `subscription`/`payment` yaratilishi, mavjud obuna bilan munosabati, period hisobi tasvirlanmagan | **Yes** — bir kompaniyada ikki xil "plan" manbai paydo bo'lsa, one-live index buziladi, revenue hisoboti buziladi; keyin obuna tarixini tiklab bo'lmaydi | No (Subscriptions blocker) | No | Yes (subscriptions/payments) | Yes (need admin plan change guard + audit) | Admin plan o'zgartirish ham `pending_activation → active` yo'lidan (yoki `subscription_payments.provider='manual'` bilan) o'tishi; alohida "plan override" maydoni sifatida rasmiylashtirish |
| IR-12 | MEDIUM | Promotions kontrakti va sxemasi mos emas — API `regionId` qabul qiladi va biznes qoidasi regionni tekshiradi, lekin `promotions` jadvalida `region_id` ustuni yo'q; `offer_id` [PROPOSED] deb belgilandi (AR-18 hal qilinmagan); `promotion_state` "derived" deyilgan, derivatsiya qoidasi/trigger yo'q | **Yes** — `promotions.region_id` va `offer_id` qarori; `promotion_state` yangilanish mexanizmi yo'q | No (Promotions blocker) | No | Yes (promotions module) | Yes (need promotion decision P01/P02/P06/P07 closure first) | `promotions.region_id` (yoki promotion-region jadvali) + `offer_id` qarori + `promotion_state` yangilanish mexanizmi |
| IR-13 | MEDIUM | Cross-table/enum constraint'larning bajarilish qatlami belgilanmagan — "company type ∈ dealer/distributor" va "role scope = company/platform" uchun SQL CHECK imkonsizligi tan olingan, "service check" deyilgan, lekin qangi modul/guard buni majburlashi va testi yo'q | **Yes** — har bir cross-table invariant uchun egasi (service yoki trigger) + test case | **Yes** — Database Freeze verdict bloklovchisi (§11 bo'lga 4-va 6-bosqich prerequisite) | No (FD verdict blocker, not migration blocker directly) | Yes (offers, auth) | Yes (need guard + test for each invariant) | Owner/Tech Lead: for each cross-table invariant, define guardian (service or trigger) + test case |
| IR-14 | — | (Not encountered in current audit) | — | — | — | — | — | — |
| IR-15 | LOW/ MEDIUM | Kontrakt nomuvofiqliklari — (a) pagination `data`+`meta` (API) vs `items` (NFR-003); (b) `POST /companies` va `/companies/me` faqat UI/DATA_FLOW'da, API hujjatida yo'q; (c) DATA_FLOW auth endpointlari ishlatadi, API esa yo'q; (d) `GET /offers?dealerId=`, `POST /contact-events {dealerId}` — tenancy `company_id` bo'lsa ham eski nom | **Yes** — bitta endpoint nomenklaturasi; company registration kontraktini yozish (aks holda store/dealer onboarding implementatsiya qilinmaydi) | No (API contract) | No | Yes (Auth + Companies) | Yes (need API contract standardization) | Single endpoint nomenklaturasi; company registration kontraktini yozish |
| IR-16 | — | (Not encountered) | — | — | — | — | — | — |
| IR-17 | MEDIUM | Seed ma'lumot spetsifikatsiyo yo'q — `DOCKER.md` §5 "regions, districts, categories, brands, plans" deydi, `system_settings` defaultlari bor, ammo Free plan limitlari Q-08 da ochiq, ya'ni `plans` seed'i yozilmaydi | **Yes** — `plans` seed'i yozilmaydi; Free plan limitlari Q-08 ochiq `[PROPOSED]` | No (seed data, not DB Freeze) | No | Yes (initial data) | Yes (need seed data before launch) | `plans` seed ma'lumotlari + Free plan limitlari tanlovi |
| IR-18 | — | (Not encountered) | — | — | — | — | — | — |
| IR-19 | LOW | target paths va decisions documentation updated — `apps/api`, `apps/web`, `packages/shared`, `packages/config`, pnpm 12 Workspace va PostgreSQL 18. No workspace or package fayl yarata olgan, repository bootstrap outstanding. `SHADOW_DATABASE_URL` va alohida shadow DB talabi hujjatlashtirilgan, emas | **Yes** — workspace yoki package fayllari yo'qligi sabab bootstrap outstanding | No (bootstrap, not DB Freeze) | No | Yes (repo bootstrap) | Yes (need pnpm workspace + package files) | Create pnpm workspace; create package files; pin Node.js version; implement shadow DB |

### 6.2 Blockers Summary

**Database Freeze blockers (6 + 3 decision-dependent):**
1. IR-02 — evidence gap (severity/evidence/bosqichi undefined)
2. IR-03 — products search columns (add `search_vector`, `normalized_name` + indexes)
3. IR-08 — quantity precision/formula contract
4. IR-09 — NULL-distinct unique multiplicity
5. IR-12 — promotions schema (region_id, offer_id, promotion_state)
6. IR-13 — cross-table/enum invariant guardians/tests
7. **D-09** — branch pricing variant (Q-01)
8. **D-10** — UZS-only + CHECK constraint (Q-02)
9. **D-11** — offer precedence + fallback (Q-03, Q-15)

**Architecture Freeze blockers:**
- IR-04 — module ownership
- IR-05 — 8 circular dependencies
- ADR-001…ADR-005 all Proposed, none Accepted

**MVP readiness blockers:**
- All above DB Freeze blockers
- Zero business modules implemented
- No auth/identity end-to-end flow
- No search or offer resolution implemented
- No deploy artifacts (Docker, Nginx, backup)

## 7. Database Freeze Readiness

**Verdict: NO-GO.**

Six documented blockers prevent Database Freeze:
1. **IR-02** — evidence gap; severity, ma'lumot, bosqichi hali ANIDQOLANDI. Per Gate §12, this is listed as a Database Freeze blocker.
2. **IR-03** — `products` search columns undetermined; migration cannot include unvalidated columns.
3. **IR-08** — quantity precision/formula contract undetermined; affects migration and Prisma schema.
4. **IR-09** — NULL-distinct unique multiplicity unresolved; prevents initial migration.
5. **IR-12** — promotions `region_id`, `offer_id`, `promotion_state` undetermined.
6. **IR-13** — cross-table/enum invariant guardians and tests undefined.

**Additional decision-dependent blockers:**
7. **D-09** — branch pricing variant (Q-01) undetermined; affects offers schema and resolver.
8. **D-10** — UZS-only CHECK constraint (Q-02) undetermined; `CHECK (currency='UZS')` is [PROPOSED] but not Accepted.
9. **D-11** — offer precedence + fallback undetermined; affects search resolver and DB behavior.

**Conditional readiness:** Identity/tenancy 10-model (`users`, `user_sessions`, `refresh_tokens`, `roles`, `permissions`, `companies`, `company_members`, `company_branches`, `stores`, `dealers`) is charted in the Prisma draft and charted as charted in the 02.43 audit (C1–C3, H1–H4, M1–M3, L1). But 02.43 audit found 0 fully correct, 4 partially correct, 2 not documented, 2 not implemented. So identity charted but not validated.

**Database Freeze can NOT be yopilganda:** All 6+3 blockers must be resolved. Until then, initial migrations are blocked and schema changes remain risky.

## 8. MVP Critical Path — December 20–25, 2026

**Verdict: NOT READY.** Zero end-to-end MVP functions. 4–9 days remaining. Technical debt and 29 pending owner decisions + 6 Database Freeze blockers make the target unachievable without re-scoping.

### 8.1 MVP Critical Path Task Table

| Task | Current State | Dependencies | Priority | Estimated Effort | Acceptance Criteria | Category |
|---|---|---|---|---|---|---|
| Owner decision batch closure | 29 pending owner decisions; D-01, D-03, D-07, D-09/D-10/D-11 undecided; Q-01, Q-02, Q-03, Q-15, Q-16 Open | None (owner approval required) | **P0 — Critical** | 1–2 days (if owner available) | All 5 batch decisions (D-09/Q-01, D-10/Q-02, D-11/Q-03, Q-15, Q-16) recorded in Register §10 with variant/acceptance criteria | Owner decisions |
| IR-02 evidence gap resolution | Severity, data, bosqichi undefined; registered as blocker | Owner decision batch closure | **P0 — Critical** | 0.5 day | Severity assigned; evidence identified; bosqichi assigned; register entry updated | Database Freeze |
| IR-03 products search columns | `products` table lacks `search_vector tsvector`, `normalized_name text`; indexes missing | IR-02 resolution | **P0 — Critical** | 1–2 days | `search_vector` + `normalized_name` columns added; GIN indexes created; Prisma 7 partial index round-trip verified; shadow DB updated | DB Freeze → Initial Migration |
| IR-08 quantity precision/formula | `NUMERIC(12,3)` model correct, formula contract undetermined; IR-08 HIGH severity | IR-02 resolution | **P1 — High** | 0.5–1 day | Owner/architect logical schema review; formula defined; CHECK constraints aligned; Prisma predicates verified | DB Freeze |
| IR-09 NULL-distinct unique multiplicity | `import_job_errors.column_name`, `search_synonyms`, `product_search_terms` NULL-handling undefined; multiplicity unresolved | IR-02 resolution | **P1 — High** | 0.5 day | Owner `import_job_errors.column_name` semantikasini tanlaadi; Prisma 7 representation; custom SQL va replay/shadow verification | DB Freeze → Initial Migration |
| D-09/Q-01 branch pricing variant | Proposed; Variant C (hybrid) recommended but not Accepted; `branch_id` nullable; 2 partial unique indexes | IR-02, IR-03 | **P1 — High** | 0.5 day | Owner records Variant C (or A/B) in Register §10; acceptance criteria documented; AD §D-09 updated | Offers, branches, DB Freeze |
| D-10/Q-02 UZS-only + CHECK | Proposed; Variant A recommended but not Accepted; `CHECK (currency='UZS')` [PROPOSED] | IR-02, Q-02 owner approval | **P1 — High** | 0.5 day | Owner records UZS-only in Register §10; `CHECK (currency='UZS')` defined on dealer_offers, plans, subscription_payments; no silent default | DB Freeze → Initial Migration |
| D-11/Q-03 offer precedence | Proposed; "most specific eligible wins + company-wide fallback" recommended but not Accepted; resolver algorithm documented | IR-03, Q-03, Q-15 | **P1 — High** | 0.5–1 day | Owner accepts D-11/Q-03 in Register §10; fallback policy documented; resolver implemented per AD §D-11 | Search resolver, DB Freeze |
| Q-15 branch-vs-branch tie-break | Open; recommendation (a) lowest normalized price → latest `last_price_updated_at` → offer ID [PROPOSED] | D-11/Q-03 acceptance | **P2 — Medium** | 0.5 day | Owner confirms tie-break in Register §10; search resolution test deterministic | Search resolution test |
| Q-16 out-of-stock visibility | Open; recommendation (a) show with "out of stock" label [PROPOSED] | D-11/Q-03 acceptance | **P2 — Medium** | 0.5 day | Owner confirms visibility in Register §10; display badge + filter; dealer count semantics | Display, dealer count |
| Auth foundation (OTP + JWT + refresh rotation) | Not started; no code; env.ts sxemasi yo'q (hisobot.md §21); Q-04 (SMS provider) tanlanmagan | Owner decision batch, IR-02, IR-04 | **P1 — High** | 2–3 days | OTP start/verify/complete; JWT+refresh rotation; sessions; deny-default RBAC; `X-Company-Id` selector; IDOR suite | Backend foundation |
| Companies + membership API | Not started; IR-15 (`POST /companies` kontrakti yo'q); IR-04 (modul egaligi) | Auth foundation | **P1 — High** | 2–3 days | `POST /companies` kontrakti; company create/update; members invite/role/remove; verification status; `X-Company-Id` guard | Backend foundation |
| Branch management | Not started; IR-07 (branch CRUD API yo'q); D-09 tasdig'i | Companies + membership | **P2 — Medium** | 1–2 days | Branch CRUD + `is_main` partial unique; cross-company branch 404; `(id, company_id)` unique | Offers, search |
| Catalog + products | Not started; IR-03 (search columns), IR-06 (DTO mapping), IR-08 (precision) | Branch management | **P2 — Medium** | 2–3 days | products/measurement model; translations; barcodes; admin create; box 12×1.5L → 13 333.33 UZS/L; barcode unique | Catalog |
| Offer CRUD + regions + partial unique | Not started; D-09/D-11 tasdig'i, IR-08 | Catalog | **P2 — Medium** | 1–2 days | Offer CRUD; regions subset; partial unique (company-wide + branch); `OFFER_DUPLICATE`; `OFFER_REGION_NOT_SERVED` | Offers |
| Search + pricing resolution | Not started; D-11, Q-15, IR-03 | Offer CRUD | **P2 — Medium** | 2–3 days | normalize(); FTS+trigram; resolver; lowest price + basis; SR-01…SR-11; SR-10 benchmark o'lchanadi | Search |
| Excel import + promotions (minimal) | Not started; ODR-P01…P07 undecided; IR-12 | Search + offers | **P3 — Low** | 1–2 days | import pipeline; minimal promotion types; manual payment confirmation | Import, promotions |
| Admin panel + dealer cabinet + store account | Not started; frontend yo'q; backend API yo'q | All above | **P3 — Low** | 3–5 days | Frontend + backend for dealer admin, dealer cabinet, store account | Frontend |
| Telegram contact/notifications bot | Not started; Q-04, Q-14, IR-10 undecided | All above | **P3 — Low** | 1–2 days | `/telegram/session`; webhook; link/unlink; replay cache; `initData` logga tushmaydi | Telegram |
| Deployment + backup + monitoring + security/E2E | Not started; no Dockerfile, no docker-compose.yml, no Nginx, no staging/production muhit; CI hanya local dev | All above | **P3 — Low** | 2–3 days | Dockerfile; docker-compose.yml; Nginx; staging/production; deploy pipeline; Sentry monitoring; backup/restore; IDOR/E2E testlari | DevOps |

### 8.2 Category Separation

**Must finish before MVP (P0 — Critical):**
- Owner decision batch closure (5 decisions)
- IR-02 evidence gap
- IR-03 products search columns
- IR-08 quantity precision/formula
- IR-09 NULL-distinct unique multiplicity
- D-09/Q-01 branch pricing variant
- D-10/Q-02 UZS-only + CHECK
- D-11/Q-03 offer precedence

**Can be implemented in parallel (P1 — High):**
- Auth foundation (OTP + JWT + refresh rotation + sessions)
- Companies + membership API
- Branch management
- Catalog + products
- Offer CRUD + regions + partial unique
- Search + pricing resolution
- Excel import + promotions (minimal)

**Can be deferred (P2 — Medium):**
- Q-15 branch-vs-branch tie-break
- Q-16 out-of-stock visibility
- Admin panel + dealer cabinet + store account
- Telegram contact/notifications bot

**Cannot safely be bypassed (Critical path):**
- Owner decision batch — no schema/migration can be finalized without approved decisions
- IR-03 — search columns are required for first migration
- IR-08 — quantity precision affects offer write path and comparison
- IR-09 — NULL-distinct unique affects import and search index integrity

### 8.3 Realistic Assessment for Dec 20–25, 2026

- **4–9 days remaining** (today is 2026-12-16)
- **Zero end-to-end MVP functions** implemented
- **29 pending owner decisions** + **6 Database Freeze blockers** + **2 architecture freeze blockers** are the critical chain
- "Eng qisqa yo'l: freeze blokerlarini yopish → DB migration → Auth + Companies/Branches → Catalog + Offers + Search → minimal read-only store katalog + dealer offer kiritish + admin verification → Telegram contact. Bu ham bir necha hafta talab qiladi."
- **If 20–25 dekabr faqat demo/pitch bo'lsa**, landing + hujjatlar ko'rsatilishi mumkin, lekin u MVP pilot emas.
- **Realistic outcome:** without owner emergency session to close all 29 decisions and resolve 6+3 blockers, the Dec 20–25 pilot is **technically unachievable**. The best achievable outcome is a documented roadmap and prepared repository bootstrap.

## 9. Full Technical Roadmap

### 9.1 Technical Disposition Closure

The following must be closed before any technical work proceeds to freeze:

| Category | Items | Status | Closure Required |
|---|---|---|---|
| Owner decisions | 53 cards / 56 IDs / 70 items | 29 pending; 24 approved (technical/identity) | 29 owner approvals needed (D-01…D-11, Q-01…Q-16, ODR-B01, ODR-B03, ODR-P01…P07) |
| Architecture freeze | ADR-001…ADR-005 | All Proposed, none Accepted | Owner approvals; ADR closure process; REVIEW_CHANGELOG.md updates |
| Database freeze | IR-01…IR-19 | 6+3 blockers prevent freeze | IR-02, 03, 08, 09, 12, 13 resolution; D-09, D-10, D-11 decisions |
| Technical findings | IR-01…IR-19 | 19 findings documented | Each finding: severity, problem, unresolved, DB freeze blocker, migration blocker, backend blocker, deferrable, closure evidence |
| Module ownership | MODULES.md | 8 circular dependencies; 2 modules with dual ownership (company_members, company_branches); export_jobs absent | IR-04, IR-05 resolution; owner decision on module boundaries |
| API contracts | 6+ blocker APIs | IR-06, IR-07, IR-10, IR-11, IR-12, IR-15 | Each: DTO update, endpoint standardization, validation |
| Promotions | ODR-P01…P07 | All Unresolved | P01 target → P02 → P06 → P07 → P03 → P04 → P05 dependency order |
| Search | D-05, Q-15, Q-16 | D-05 Proposed; Q-15, Q-16 Open | Search columns (IR-03); tie-break (Q-15); visibility (Q-16) |

### 9.2 Architecture Freeze

**Verdict: NO-GO.** All 5 ADRs remain Proposed. No decision has been Accepted by the project owner. IR-04 (module ownership) and IR-05 (8 circular dependencies) must be resolved first. The architecture freeze process requires:
1. Owner approval of all 5 ADRs
2. IR-04 resolution (module ownership)
3. IR-05 resolution (circular dependencies → event or owned service interface)
4. REVIEW_CHANGELOG.md recording of each Accepted ADR

### 9.3 Database Freeze

**Verdict: NO-GO.** 6+3 blockers as listed in Section 7. The gate §12 verdict is explicit: "Database Freeze — NO-GO" until all 6 IR blockers + 3 decision blockers are resolved.

### 9.4 Prisma Schema and Migrations

**Current state:** `apps/api/prisma/schema.prisma` — 434 rows, 10 models, DRAFT NOT FROZEN. No migration tooling installed (`prisma` package absent). `prisma validate` fails (engine version constraint). Partial index predicates require Prisma 7 Preview selected-patch verification.

**Required before Database Freeze:**
1. IR-02 resolved (evidence gap filled)
2. IR-03 resolved (products search columns + indexes)
3. IR-08 resolved (quantity precision formula)
4. IR-09 resolved (NULL-distinct unique multiplicity)
5. IR-12 resolved (promotions schema)
6. IR-13 resolved (cross-table invariant guardians/tests)
7. D-09, D-10, D-11 decisions accepted
8. Prisma config established (per ADR-001)
9. Migration strategy defined (reviewed custom SQL for unsupported PSL features)
10. Shadow DB configured

**After Database Freeze:** initial migrations can be written. Partial indexes require `CREATE UNIQUE INDEX` custom SQL (Prisma 7 Preview may not round-trip); these must remain in migration history and be synchronized.

### 9.5 Backend Business Modules

Module implementation order (per Gate §11 dependency order):

1. **Repo + monorepo foundation** (pnpm workspace, package files, lint/format/tsconfig, CI skeleton) — Blockers: ADR-001
2. **Backend application foundation** (NestJS app.module.ts, config validation, error filter, health/ready, depcruise 0 cycle) — Blockers: IR-04, IR-05
3. **PostgreSQL development environment** (docker-compose.yml, PostgreSQL 18, extensions, .env.example, shadow DB) — Blockers: yo'q
4. **Prisma configuration** (schema.prisma, migration scripts, extension/enum strategy, custom SQL migration) — Blockers: ADR-001, IR-01
5. **Identity** (users, sessions, refresh_tokens, roles, permissions) — Blockers: IR-04, IR-05, Q-04, IR-10
6. **Authorization + multi-tenancy** (X-Company-Id selector, deny-default, permission resolution, 403/404) — Blockers: IR-04, IR-13
7. **Companies + membership** (company create/update, members invite/role/remove, verification status) — Blockers: IR-15
8. **Branch management** (branch CRUD + is_main partial unique) — Blockers: IR-07, D-09
9. **Product catalog** (products/measurement model, translations, barcodes, admin create) — Blockers: IR-03, IR-06
10. **Dealer offers** (offer CRUD, regions subset, partial unique, availability, freshness) — Blockers: D-09/D-11, IR-08
11. **Search + pricing resolution** (normalize, FTS+trigram, resolver, lowest price + basis) — Blockers: D-11, IR-03
12. **Promotions** (minimal types for pilot; P01 target decision first) — Blockers: ODR-P01…P07
13. **Subscriptions + Payments** (D-02 basis; pending_activation → active; manual payment confirmation) — Blockers: D-02, IR-11
14. **Notifications + Telegram** (optional/deferred; Q-04, Q-14, IR-10) — Blockers: Q-04, IR-10
15. **Admin panel** — Blockers: all above
16. **Deployment + backup + monitoring + security** — Blockers: all above

### 9.6 Frontend Integration

Current state: apps/web has public landing page only (23 components, uz-Latn/ru, static demo). No auth, no store account, no dealer cabinet, no admin panel.

Required frontend modules (in dependency order):
1. Landing page (already done — 320–2560 px responsive, visual QA pass)
2. Auth flows (login, OTP, JWT, session) — depends on backend auth foundation
3. Company onboarding (company create, membership invite) — depends on Companies module
4. Dealer cabinet (offer management, branch management) — depends on Offers + Branches modules
5. Store account (price search, comparison, dealer contact) — depends on Search + pricing resolution
6. Admin panel (admin operations, plan management) — depends on Subscriptions + Payments + Admin module
7. Telegram Mini App (optional/deferred; Q-04, Q-14, IR-10) — depends on Auth + Notifications

### 9.7 E2E Testing

Current state: Vitest unit/API tests pass (155: shared 2, api 153). Boundary/manifest tests pass. No E2E (Playwright) tests. No IDOR security tests. No search benchmark (RM-18 open).

Required before launch:
1. Playwright E2E test suite (landing + critical flows)
2. IDOR security test suite (per RM-19)
3. Search benchmark (SR-10, RM-18) — normalize, FTS+trigram, lowest price + basis
4. Offer resolution determinism tests (per D-11, Q-15, Q-16)
5. Import/export test suite (per IR-09)

### 9.8 Security Review

Current state: 2 High security findings — IR-05 (circular dependencies) and IR-10 (Telegram unlink); 1 High per Gate (cross-tenant access / IDOR — specified, not tested). Rate limiting specified but not implemented (ODR-R01…R07 approved 2026-12-13, runtime disabled).

Required before launch:
1. IR-10 resolution (Telegram unlink revoke variant)
2. Cross-tenant IDOR test suite
3. Rate limiter implementation + `Retry-After` header
4. Sentry error monitoring + redaction validation
5. Trusted proxy configuration for production
6. File upload security validation (magic-byte, allowlist, formula-injection)

### 9.9 Deployment and Production Readiness

Current state: CI workflow (GitHub Actions) configured but remote natijasi tekshirilmagan. `.env.example` exists. Health/ready endpoints defined. No Dockerfile, no docker-compose.yml, no Nginx config, no staging/production environment, no deploy pipeline, no backup/restore procedure, no storage vendor (O-3 open), no trusted proxy configuration.

Required before production:
1. Dockerfile (multi-stage NestJS build)
2. docker-compose.yml (PostgreSQL 18, Redis optional, shadow DB)
3. Nginx configuration (SSL, proxy, rate limiting, CORS)
4. Staging/production environment configuration
5. Deploy pipeline (CI/CD with Prisma migrate deploy)
6. Backup and recovery procedure (per Q-09 RPO/RTO)
7. Storage vendor selection and configuration (O-3 open)
8. Trusted proxy configuration
9. Monitoring (Sentry, health checks, metrics)
10. Security scanning (dependencies, container)

## 10. Remaining Owner Decisions

From OWNER_DECISION_REGISTER.md §8.1, 29 pending owner decisions:

| Group | Decisions | Status |
|---|---|---|
| **D-series (Architecture decisions)** | D-01, D-02, D-03, D-09, D-10, D-11 | All Proposed; none Accepted |
| **Q-series (Open questions)** | Q-01, Q-02, Q-03, Q-04, Q-05, Q-06, Q-07, Q-08, Q-09, Q-10, Q-11, Q-15, Q-16 | All Open; none Accepted |
| **ODR (Owner decision remediation)** | ODR-B01, ODR-B03, ODR-P01…P07 | ODR-B01, ODR-B03 Unresolved; P01…P07 all Unresolved |
| **Q-Identity** | Q-Identity-01…Q-Identity-09 | 9 approved (2026-12-14); Q-Identity-05 conditional (Dealer scope only) |
| **ODR-A01** | O-1 (cache/queue deferral) | Approved 2026-12-12 |
| **ODR-E01…E08** | HTTP error contract | Approved 2026-12-13 |
| **ODR-R01…R07** | Rate limiting policy | Approved 2026-12-13 |

**Critical batch of 5 decisions** (must be approved before any technical work can proceed to DB Freeze):
1. **D-09 / Q-01** — Branch pricing variant (A: company-only, B: branch-mandatory, C: hybrid). Recommendation: C (hybrid). Affects offers schema, resolver, DB Freeze.
2. **D-10 / Q-02** — MVP currency (UZS-only). Recommendation: Variant A. Affects CHECK constraint, migration, pricing.
3. **D-11 / Q-03** — Offer precedence + fallback. Recommendation: most specific eligible wins + company-wide fallback. Affects search resolver, DB Freeze.
4. **Q-15** — Branch-vs-branch tie-break. Recommendation: lowest normalized price → latest last_price_updated_at → offer ID. Affects search resolution test.
5. **Q-16** — Out-of-stock visibility. Recommendation: show with "out of stock" label. Affects display, dealer count semantics.

## 11. Critical Risks

| # | Risk | Why Critical | Mitigation |
|---|---|---|---|
| 1 | **Owner decision paralysis** — 29 pending decisions, none Accepted (except 24 technical/identity). No decisions can be implemented without owner approval. | All technical work (schema, migrations, backend modules) depends on approved owner decisions. The critical path is blocked until the 5-batch decisions (D-09, D-10, D-11, Q-15, Q-16) and the remaining 24 are approved. | Emergency owner session; written approval via recorded channel if in-person not possible. |
| 2 | **Database Freeze blockers cascade** — IR-02 (evidence gap) is a prerequisite for IR-03, IR-08, IR-09, IR-12, IR-13. Resolving one without the others creates rework. | The 6 Database Freeze blockers are listed as a group in Gate §12; they must all be resolved before Database Freeze. IR-02 is the entry point — until severity/evidence/bosqichi is defined, the others cannot be properly addressed. | Prioritize IR-02 resolution first; then address the chain. |
| 3 | **Prisma ↔ raw SQL migration gap** — Partial unique indexes, CHECK constraints, custom SQL features are specified in documentation but not yet implemented in Prisma 7. When the migration is written, unsupported features must use reviewed custom SQL that stays synchronized with Prisma schema. | Migration may fail at runtime or produce a schema that diverges from Prisma Client generation. The audit found "Prisma schema ↔ raw SQL chegarasi" as IR-01, a persistent risk. | Document the migration strategy upfront; keep partial indexes in custom SQL migration history; verify round-trip on a selected patch before committing. |
| 4 | **Module ownership ambiguity** — `company_members` and `company_branches` are declared as owned by both CompaniesModule and (CompanyMembersModule/BranchesModule). `export_jobs` is unowned. This violates the modular monolith "module owns its table" principle (ADR-002, NFR-015). | Repository boundaries will decay; future refactoring to split the module will be qimmat and risky. CI depcruise gate will flag cycles. | Owner decision: `company_members` → CompanyMembersModule, `company_branches` → BranchesModule, `export_jobs` → ImportsModule (or new Exports). Resolve circular dependencies (IR-05) simultaneously. |
| 5 | **Prisma issue #31144 production safety gate** — Prisma 7.x Stable and exact patch selection are owner-approved (ODR-A01), but this is a separate production safety gate from Database Freeze. | If Prisma generates unsafe migration SQL, production data could be corrupted. This is a must-verify gate before any migration runs. | Verify Prisma 7.x Stable on a copy of the schema; run regression tests; document the safety gate closure. |
| 6 | **Circular dependency chain** — 8 circular dependencies across modules (Auth↔Telegram, Telegram↔Notifications, Products↔Brands, Products↔Imports, Offers↔Pricing, Offers↔Promotions, Contacts↔Analytics, Subscriptions↔Payments). | NestJS `imports:` runtime cycles will break the application. CI depcruise gate will fail on first PR. | Resolve each cycle: prefer event-driven side effects over forwardRef hacks; extract shared interfaces; restructure module boundaries. |
| 7 | **Quantity precision / formula drift** — `NUMERIC(12,3)` is documented, but the normalization formula (especially for pack_quantity, min_order_qty, promotion quantities) is undetermined. If the formula changes later, `offer_price_history` must be rebackfilled. | Pricing comparison is the most visible behavior to dealers; drift causes "eng arzon" displays that destroy dealer trust. | Freeze the formula contract before first migration; document all edge cases; if the model changes, backfill offer_price_history from the source of truth. |
| 8 | **Cross-table invariant guardians** — 4 cross-table invariants identified (IR-13): company type ∈ dealer/distributor, role scope = company/platform, and 2 others from the audit. No guardian service or test exists for any of them. | Without guardians, IDOR or data corruption can occur silently when the invariants are violated in production. | Define a guardian (service or trigger) for each invariant + test case. Record in REVIEW_CHANGELOG.md. |
| 9 | **Rate limiter runtime gap** — ODR-R01…R07 approved 2026-12-13, but the rate limiter code is not running in production. `Retry-After` header not set. Trusted proxy not configured. | API abuse can lead to denial-of-service. In production, the lack of `Retry-After` means clients cannot back off gracefully. | Implement the rate limiter; add `Retry-After`; configure trusted proxy; mark O-2 (rate limiting) as deployed when runtime is confirmed. |
| 10 | **MVP target misalignment** — The December 20–25, 2026 target assumes 4–9 days can complete work that the roadmap estimates at 8–12 weeks for broader completion, and the repository has zero end-to-end MVP functions. | Promising the target without evidence sets expectations that cannot be met. Stakeholders may lose confidence. | Be explicit: the target is unachievable without re-scoping and emergency owner decisions. Deliver the reconciliation roadmap instead. |

## 12. Recommended Immediate Next Actions

| # | Action | Owner | Evidence Source | Target Date |
|---|---|---|---|---|
| 1 | **Emergency owner session** to close the critical batch of 5 decisions: D-09/Q-01, D-10/Q-02, D-11/Q-03, Q-15, Q-16. Record each acceptance in Register §10 with variant name and acceptance criteria. | Project Owner | OWNER_DECISION_REGISTER.md §8.1; XDEALER_OWNER_SESSION_P1_P3.md §0 | 2026-12-17 (within 24 h) |
| 2 | **Resolve IR-02 evidence gap** — define severity, identify evidence, assign bosqichi. Register the finding with closure. | Principal Software Architect | IMPLEMENTATION_READINESS_GATE.md §12; OWNER_DECISION_REGISTER.md §8.1 | 2026-12-17 |
| 3 | **Owner approves D-10/Q-02 (UZS-only) + CHECK constraint** — record in Register §10; apply `CHECK (currency='UZS')` to dealer_offers, plans, subscription_payments; no silent default to UZS. | Project Owner | ARCHITECTURE_DECISIONS.md §D-10; OPEN_QUESTIONS.md §Q-02; DATABASE_RULES.md §1 | 2026-12-17 |
| 4 | **Owner approves D-09/Q-01 (branch pricing variant C, hybrid)** — record in Register §10; AD §D-09 updated; resolver rule documented. | Project Owner | ARCHITECTURE_DECISIONS.md §D-09; XDEALER_OWNER_SESSION_P1_P3.md P1 §2.1 | 2026-12-17 |
| 5 | **Owner approves D-11/Q-03 (offer precedence + fallback)** — record in Register §10; AD §D-11 updated; resolver algorithm documented. | Project Owner | ARCHITECTURE_DECISIONS.md §D-11; XDEALER_OWNER_SESSION_P1_P3.md P3 §4.2 | 2026-12-17 |
| 6 | **Resolve IR-03** — add `search_vector tsvector`, `normalized_name text` to `products` table; create GIN indexes; verify Prisma 7 partial index round-trip on selected patch. | Tech Lead | DATABASE_DESIGN.md §3/§4; SEARCH_ARCHITECTURE_REVIEW.md §3.3/§3.4; IMPLEMENTATION_READINESS_GATE.md §5.3 | 2026-12-19 |
| 7 | **Owner approves IR-08 resolution** — define quantity precision formula; align CHECK constraints; verify Prisma predicates. | Principal Software Architect | DATABASE_RULES.md §2.4, §2.6; BUSINESS_LOGIC.md §2; IMPLEMENTATION_READINESS_GATE.md §5.3 | 2026-12-19 |
| 8 | **Resolve IR-09** — owner defines `import_job_errors.column_name` multiplicity; Prisma 7 representation; custom SQL + replay/shadow verification. | Project Owner + Tech Lead | DATA_DICTIONARY.md search/ops bo'limlari; DATABASE_REVIEW.md §4.3; IMPLEMENTATION_READINESS_GATE.md §5.3 | 2026-12-19 |
| 9 | **Begin backend foundation** — repo bootstrap (pnpm workspace + package files), NestJS app foundation, health/ready endpoints, error envelope, CI depcruise 0 cycle. | Tech Lead | ADR-001; MODULES.md; IMPLEMENTATION_READINESS_GATE.md §11 | 2026-12-20 (parallel with owner decisions) |
| 10 | **Create the reconciliation document** — this file. Verify git diff --check passes; confirm no application code, schema, migrations, or Owner decisions were changed. | Author (this architect) | — | 2026-12-16 (complete) |

## 13. Evidence and Source References

Every important conclusion in this document references the exact source document and section or line. The complete citation map is:

- **OWNER_DECISION_REGISTER.md** — owner register, §§1–8.1, especially §8.1 (pending decisions count, approved list, Register §10 structure)
- **XDEALER_OWNER_SESSION_P1_P3.md** — owner session, whole document (date 2026-12-16, 9 decisions P1/P3, Register §10 27-row log, §0 all decisions Proposed/Open)
- **ARCHITECTURE_DECISIONS.md** — D-01…D-11 decisions, whole document (all statuses Proposed; D-09 Variant C recommended; D-10 Variant A recommended; D-11 recommended algorithm)
- **OPEN_QUESTIONS.md** — Q-01…Q-16 questions, whole document (all statuses Open; each with blocks, recommendation, default)
- **IMPLEMENTATION_READINESS_GATE.md** — gate audit, whole document (date 2026-12-07, CONDITIONAL GO verdict, Database Freeze NO-GO, 12 savob javobi, 6+3 blockers, dependency order)
- **XDEALER_INDEPENDENT_QA_REPORT.md** — independent QA re-audit (date 2026-12-16, PASS WITH ISSUES; H-03: Register §10 format 6 columns but misses tasdiqlovchi/evidence)
- **XDEALER_MVP_READINESS_REPORT.md** — MVP readiness audit (date 2026-12-16, NOT READY; zero MVP functions; 4–9 days remaining; roadmap 8–12 weeks)
- **DATABASE_DESIGN.md** — database design, §§1–5, especially search columns, partial unique indexes
- **DATA_DICTIONARY.md** — data dictionary, search/synonyms/import_job_errors NULL-handling
- **DATABASE_RULES.md** — database rules, §§1–2.6, especially money policy, CHECK constraints, NULL-distinct unique, quantity precision
- **ENTITY_RELATIONSHIPS.md** — ER diagram, cardinality, FK/composite FK
- **BUSINESS_LOGIC.md** — business logic, §§2–3 (measurement, offer resolution), §4 (stale freshness), §11 (promotions)
- **API_OVERVIEW.md**, **API_CONVENTIONS.md**, **AUTH_ENDPOINTS.md**, **PRODUCT_ENDPOINTS.md**, **DEALER_ENDPOINTS.md**, **ADMIN_ENDPOINTS.md** — API contracts
- **MODULES.md** — module ownership, §§1–27, circular dependencies, ownership matrix
- **SYSTEM_ARCHITECTURE.md** — system architecture, §6 (ownership grouping)
- **SEARCH_ARCHITECTURE_REVIEW.md** — search architecture, §§3.3–3.4 (pg_trgm, pg_trgm_ops, normalized_name, search_vector)
- **REVIEW_CHANGELOG.md** — change log (rule: Accepted ADRs must be recorded here)
- **ERROR_HANDLING.md** — error codes, OFFER_DUPLICATE 409, OFFER_UNIT_NOT_COMPARABLE 422
- **XDEALER_INDEPENDENT_QA_REPORT.md** — H-03: Register §10 format analysis (6 columns but incomplete)
- **GIT STATUS** — `git status --short` (5 untracked files, working tree clean); `git branch -v` (main, HEAD cbd3ed8); `git log --oneline -5`; `git diff --check` (passes)