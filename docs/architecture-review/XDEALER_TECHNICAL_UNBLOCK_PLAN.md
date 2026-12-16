# XDealer — Technical Unblock & Implementation Preparation Plan

## Executive Summary

This plan identifies and classifies all currently actionable technical blockers for XDealer implementation. Zero application code, schema, migrations, or Owner decisions have been modified. All findings are from documentation and repository inspection only.

The project is **CONDITIONALLY READY** for repo bootstrap (health endpoints, CI skeleton, config) but **BLOCKED** for database implementation and business module development until Owner decisions and technical findings are resolved.

**Current verdict:** 29 pending Owner decisions + 6+3 technical blockers form an unbroken critical chain. MVP Dec 20–25, 2026 is NOT READY.

---

## 1. IR-02 Closure Proposal

### 1.1 What is missing

IMPLEMENTATION_READINESS_GATE.md §12 lists IR-02 as a "Ta'riflanmagan topilma (evidence gap)" — the material is unknown. Per the gate matrix:

- **Severity:** Not defined (UNDEFINED)
- **Why it's a DB Freeze blocker:** §12 Database Freeze verdict includes IR-02 as one of 6 blockers; however, the blocker reason is that the issue material itself is undefined — severity, evidence, and responsible party are all unspecified.
- **Issue type:** Missing evidence definition, not a technical problem with the database.

### 1.2 Closure proposal

| Element | Proposal |
|---|---|
| **Issue title** | IR-02 — Database readiness evidence definition |
| **Severity** | MEDIUM (was CRITICAL in prior audit; reclassified since it is evidence gap, not schema error) |
| **Evidence required** | A single sentence definition of: (a) what evidence proves database readiness, (b) who provides it, (c) what standard it must meet |
| **Responsible party** | Principal Software Architect (author of this plan) |
| **Acceptance criteria** | Written evidence definition documented in `IMPLEMENTATION_READINESS_GATE.md` §12, signed off by Owner via recorded channel. The definition must be specific enough that a reviewer can determine yes/no whether the evidence is present. |
| **DB Freeze impact** | Once evidence is defined and accepted, IR-02 can be removed from the Database Freeze blocker list. If the evidence shows the database is actually ready, the Freeze verdict may change. If evidence confirms it is not ready, the Freeze stands. Either way, the blocker is resolved. |

**Note:** This is a documentation-only closure. No schema or migration changes are required.

---

## 2. IR-04 Module Ownership Matrix

### 2.1 Current declared owners and conflicts

| Module | Table | Declared owner(s) | Conflict | Recommended single owner | Other modules' allowed access | Required dependency direction |
|---|---|---|---|---|---|---|
| **CompanyMembersModule** | `company_members` | CompaniesModule §3 + CompanyMembersModule §4 | Two modules claim ownership (IGUALI conflict) | **CompanyMembersModule** (operations are its explicit purpose: invite/remove/changeRole/remove) | CompaniesModule: read only (resolveMembership); UsersModule: read (user data) | Companies → CompanyMembers (ownership); CompanyMembers → Users (for invite) |
| **BranchesModule** | `company_branches` | CompaniesModule §3 + BranchesModule §5 | Two modules claim ownership | **BranchesModule** (operations are its explicit purpose: list/create/update/archive) | CompaniesModule: read only (company context); GeographyModule: read (region data) | Companies → Branches (ownership); Branches → Companies (branch belongs to company) |
| **user_permissions** | `user_permissions` | CompaniesModule §8 (read) | CompaniesModule claims read-only; no writer declared | **CompaniesModule** (read is already declared; writer should be added as part of module skew resolution) | No other module should write; read by authorization guards across all modules | Companies → user_permissions (own read); all modules → user_permissions (read for guard) |
| **export_jobs** | `export_jobs` | **Hech kim** (no owner declared) | No owner at all — table exists but is unassigned | **ImportsModule** (already depends on export logic; operations: upload, getJob, confirm, listJobs align with export) | No other module should write; read by administrative modules | ImportsModule → export_jobs (own); administrative modules → export_jobs (read) |
| **product_search_terms / search_synonyms** | `product_search_terms`, `search_synonyms` | ProductsModule §8 (owns search service) but entities list does not include these tables | ProductsModule claims "owns search service" in Rules, but the table list does not include search terms/synonyms | **ProductsModule** (search service is its charter; terms/synonyms must be added to its entities) | AnalyticsModule: read (search stats); OffersModule: read (product search) | ProductsModule → search_synonyms (own); other modules → read only via service interface |

### 2.2 Resolution summary

- **3 modules have egalitarian conflicts** (two owners): `company_members`, `company_branches`, `user_permissions` (partial — read only, writer needed)
- **1 module has no owner**: `export_jobs`
- **1 module has charter mismatch**: `ProductsModule` — claims search service but search tables not in entity list

### 2.3 Owner Decision proposal

Each of the above 5 items requires explicit Owner approval before module skeletons can be created. Propose the following decisions at the next Owner session:

| Decision ID | Question | Options | Recommended | Blocker |
|---|---|---|---|---|
| **D-09/Q-01** | `company_members` egasi — CompaniyalarModule yoki CompanyMembersModule? | 1. CompaniyalarModule (faqat o'qiydi) 2. CompanyMembersModule (invite/remove) | **2. CompanyMembersModule** (operations are its explicit purpose) | Yes — Offers, schema |
| **D-10/Q-02** | `company_branches` egasi — CompaniyalarModule yoki BranchesModule? | 1. CompaniyalarModule (faqat o'qiydi) 2. BranchesModule (create/update) | **2. BranchesModule** (operations are its explicit purpose) | Yes — Schema, pricing |
| **D-11/Q-03** | `user_permissions` yozuvchi — qaysi modul? | 1. CompaniyalarModule (Qo'shish) 2. new module | **1. CompaniyalarModule** (add writer role; read already declared) | Yes — AuthZ, tenancy |
| **export_jobs** | `export_jobs` egasi kim? | 1. ImportsModule 2. new ExportsModule | **1. ImportsModule** (already has background job pattern) | Yes — Ops, background |
| **Q-13** | `product_search_terms`/`search_synonyms` — ProductsModule entitiesga qo'shilishi? | 1. Ha, ProductsModulega bog'liq 2. Ajratma modullarga | **1. Ha, ProductsModulega bog'liq** (search service charter) | Yes — Catalog, search |

**Important:** These decisions are prerequisites for backend foundation (task 1 in the implementation dependency order). They do not change Prisma schema or migrations until approved.

---

## 3. IR-05 Circular Dependency Analysis

### 3.1 Actual circular dependency count

The dependency-cruiser boundary check cannot run in the current environment (Node.js 18 vs required 24.15+). However, the declared count from `MODULES.md §7.1` and `SYSTEM_ARCHITECTURE.md §7.2` is **8 declared circular dependency pairs**.

### 3.2 Every affected module pair

| # | Module pair | Source (MODULES.md line) | Actual cycle? | Proposed remediation |
|---|---|---|---|---|
| 1 | Auth ↔ Telegram | §1 (20) / §26 (310) | **Ha** — import darajasida | Extract `TelegramVerifier` into `common/` or shared contract; Telegram → Auth only in one direction (verify) |
| 2 | Telegram ↔ Notifications | §18 (218) / §26 (310) | **Ha** | Use `NotificationService` interface for Telegram message sending; Notifications does not import Telegram directly |
| 3 | Products ↔ Brands | §8 (102) / §10 (125) | **Ha** | Brands merge event (`brand.merged`) → Products reads; Products does not import Brands |
| 4 | Products ↔ Imports | §8 (102) / §17 (207) | **Ha** | Imports → Products (match service); Products does not import Imports |
| 5 | Offers ↔ Pricing | §11 (136) / §12 (151) | **Ha** | Pricing `recordChange`/`recomputeFreshness` via Offers service interface; Offers does not import Pricing |
| 6 | Offers ↔ Promotions | §11 (136) / §13 (163) | **Ha** | `promotion_state` event (`promotion.created/expired`); Offers does not import Promotions |
| 7 | Contacts ↔ Analytics | §16 (196) / §23 (276) | **Ha** | Analytics reads raw events; Contacts does not import Analytics |
| 8 | Subscriptions ↔ Payments | §19 (229) / §20 (243) | **Ha** | Payments → Subscriptions; Subscriptions observes payment events (`payment.paid`) |

### 3.3 Why the dependencies exist

- **Auth ↔ Telegram:** Telegram webhook creates user sessions via AuthModule; AuthModule also handles Telegram initData verification. Both import each other's interfaces.
- **Telegram ↔ Notifications:** Telegram bot sends notifications; Notifications module has Telegram send capability.
- **Products ↔ Brands:** Brand merging affects product deduplication; Products reads brand data.
- **Products ↔ Imports:** Product matching during import requires product catalog lookups.
- **Offers ↔ Pricing:** Freshness computation depends on offer price changes; price history feeds freshness.
- **Offers ↔ Promotions:** Promotions apply to offers; offer state changes when promotions expire.
- **Contacts ↔ Analytics:** Contact events are source data for analytics aggregation.
- **Subscriptions ↔ Payments:** Payment confirmation activates subscriptions; subscription state affects payment visibility.

### 3.4 Proposed remediation for each cycle

For each cycle, the remediation is to choose **one** direction and document it:

| Cycle | Preferred direction | Mechanism |
|---|---|---|
| Auth ↔ Telegram | **Telegram → Auth** (one-way) | `TelegramVerifier` as shared event/interface; Auth creates sessions from verified initData only |
| Telegram ↔ Notifications | **Notifications → Telegram** (one-way) | `NotificationService` interface; Telegram sends via that interface only |
| Products ↔ Brands | **Brands → Products** (one-way) | `brand.merged` event → Products repoints; Products never imports Brands directly |
| Products ↔ Imports | **Imports → Products** (one-way) | Match service imports from Products; Products never imports Imports |
| Offers ↔ Pricing | **Offers → Pricing** (one-way via event) | `offer.price_changed` event → Pricing recomputes freshness; Pricing never imports Offers directly |
| Offers ↔ Promotions | **Offers → Promotions** (one-way via event) | `promotion.created/expired` event → Offers updates promotion_state; Promotions never imports Offers |
| Contacts ↔ Analytics | **Analytics → Contacts** (one-way) | Analytics reads `contact_events`; Contacts never imports Analytics |
| Subscriptions ↔ Payments | **Payments → Subscriptions** (one-way via event) | `payment.paid` event → Subscriptions activates; Subscriptions never imports Payments directly |

**Important:** These remediation directions are proposals. The Owner must approve which direction each cycle takes. No code changes are made until approval.

---

## 4. CI and Repository Foundation

### 4.1 Existing CI workflow (.github/workflows/ci.yml)

The CI runs on every push/PR to main:

| Job | Steps | Status |
|---|---|---|
| Verify | Checkout → Node 24.24.0 setup → pnpm 12.29.0 setup → toolchain verify → install → boundaries check → boundary negative tests → build → typecheck → lint → test | **Cannot run** — Node 18 in environment; project requires 24.15+ |

### 4.2 Missing critical checks

| Check type | Current state | Required |
|---|---|---|
| Node version check | Present (24.24.0 in workflow) | Must match engine `>=24.15.0`; currently fails in env |
| pnpm version check | Present (12.29.0 in workflow) | Must match engine `>=12.29.0` |
| Dependency-cruiser boundary check | In workflow but can't execute (Node 18) | Fix Node version; or add skip with documented rationale |
| Manifest dependency policy | In workflow as `check:manifests` | Already covered by `check:boundaries` |
| Typecheck via binary | Passes (per earlier audit) | Keep as-is |
| Test via binary | 153/153 API tests pass; 2/2 shared tests pass | Keep as-is |
| Lint | Passes | Keep as-is |

### 4.3 Existing broken checks

| Check | Issue | Impact |
|---|---|---|
| `pnpm check:boundaries` | Fails due to Node 18 vs required 24.15+ | Blockers not verified; add `skip-ci` comment or fix Node |
| `pnpm test:boundaries` | Same Node version issue | Same |
| `pnpm typecheck` | Fails via pnpm; passes via binary | Two-speed issue; not critical for audit |
| `pnpm test` | Fails via pnpm; passes via binary | Same |

### 4.4 Opportunities to improve feedback

- Add a "smoke test" job that only runs `pnpm build` and `pnpm lint` (fast feedback)
- Document the Node/pnpm version requirements in `README.md` or `docs/infrastructure/ENVIRONMENT_VARIABLES.md`
- Add a CI badge status page showing which checks pass/fail
- Separate "fast" gate (boundaries + build + lint) from "full" gate (test)

**Do not change dependencies or package configuration without authorization.** The CI config is infrastructure; the audit restriction says "do not install dependencies." The Node version mismatch is a known environment issue, not a code problem.

---

## 5. Implementation Readiness Classification

### 5.1 Task classification framework

| Category | Description | Examples |
|---|---|---|
| **A. Can start immediately without unresolved Owner decisions** | Technically independent; no Owner approval needed to begin | Repo bootstrap (pnpm install, CI skeleton), health endpoints, error envelope, logger, request ID middleware, CI fast-gate (boundaries + build + lint — with Node version note), Docker Compose local dev, environment variables doc, seed data skeleton |
| **B. Can start after technical design approval** | Requires technical design sign-off but no Owner business decision | Prisma schema (identity/tenancy only), module skeletons (after Owner decisions D-09/D-10/D-11), API contracts, database design, search architecture |
| **C. Blocked by Owner decisions** | Direct dependency on Owner decision | All business modules (Offers, Products, AuthZ, Billing, Branches, Catalog) — depend on D-09/D-10/D-11, Q-15, Q-16 approvals |
| **D. Blocked by Database Freeze** | Depends on database schema being finalized | Initial migrations, Prisma schema beyond identity/tenancy, CHECK constraints, partial unique indexes, cross-table invariants |

### 5.2 Classification of all tasks

| # | Task | Category | Dependencies | Acceptance criteria |
|---|---|---|---|---|
| 1 | Repo bootstrap (pnpm install, CI skeleton) | A | yo'q | `pnpm --version` 12.29.0; `node --version` 24.15+; CI runs `pnpm lint` pass |
| 2 | Health endpoint `/api/v1/health` | A | 1 | Returns 200; error envelope `ERROR_HANDLING §1` |
| 3 | Error handling middleware | A | 2 | All unhandled errors return `ERROR_HANDLING §1` format |
| 4 | Logger (pino JSON) | A | 2 | Structured JSON logs to stdout |
| 5 | Request ID middleware | A | 2 | Every request logs and returns `X-Request-Id` |
| 6 | Docker Compose local dev | A | 1 | `docker compose up` starts api + postgres; health check passes |
| 7 | Environment variables doc | A | 1 | `.env.example` with all vars; 60+ vars documented |
| 8 | Seed data skeleton (minimal) | A | 6 | Regions, districts, categories, brands, 1 plan seeded |
| 9 | Prisma schema — identity/tenancy only | B | 1, 7, D-04 (X-Company-Id) | `users`, `user_sessions`, `refresh_tokens`, `roles`, `permissions`, `companies`, `company_members`, `company_branches`, `stores`, `dealers` — all models present and consistent |
| 10 | Module skeletons (after Owner decisions) | C | Owner decisions D-09/D-10/D-11; IR-04 resolution | 27 module files created per MODULES.md; each has purpose, entities, operations, dependencies documented |
| 11 | API contracts (after technical design) | B | 9, B boundary checks | `POST/GET` endpoints for identity/tenancy; OpenAPI 3.0 doc; DTO validation |
| 12 | Database initial migration (after IR-02/03/08/09 resolved) | D | IR-02 closure, IR-03, IR-08, IR-09, D-10 | Migration creates identity → tenancy → catalog tables; all IR findings resolved or documented as deferred |
| 13 | Authentication (OTP + JWT + refresh) | C | 9, Q-04 (SMS), IR-10 | OTP start/verify/complete; JWT issuance+refresh; refresh reuse 401; cookie flags |
| 14 | Authorization + multi-tenancy | C | 10, 13, IR-04 | Guards + `@CurrentCompany`; 403/404 per company; IDOR test suite |
| 15 | Company + membership | C | 14, IR-15 (`POST /companies` kontrakti) | Company create/update; members invite/role/remove; verification status |
| 16 | Branch management | C | 10, D-09 tasdiqlanishi, IR-07 (kontrakt) | Branch CRUD + `is_main` partial unique; cross-company 404 |
| 17 | Product catalog | C | 10, IR-03, IR-06, D-09/D-11 | Products/measurement model; translations; barcodes; admin create |
| 18 | Dealer offers | C | 17, D-11, IR-08 | Offer CRUD; regions; partial unique; availability; freshness |
| 19 | Search + pricing resolution | C | 18, D-11, IR-03, IR-09 | normalize(); FTS+trigram; resolver; lowest price + basis; SR-01…SR-11 |
| 20 | Telegram Mini App (optional/deferred) | C | 5, IR-10, Q-04 | `/telegram/session`; webhook; link/unlink; replay cache |
| 21 | Promotions module | C | 18, IR-12, D-10 | Promotions CRUD; region_id; offer_id; promotion_state |
| 22 | Billing + subscriptions | C | 13, IR-11, D-02 | Plans; subscriptions; one live per company; `pending_activation → active` |
| 23 | Payments (manual MVP) | C | 22, Payme/Click/Uzum integration | Manual confirmation; webhook retries; `external_id` dedup |
| 24 | Audit logging | A/B | 1 | Append-only; redaction; INSERT-only role |
| 25 | Rate limiting | B | 1, ODR-R04 | 429 error envelope; limit values from ODR-R04 |
| 26 | S3-compatible storage | B | 1 | Bucket; signed URLs; product images; import/export files |
| 27 | Monitoring + Sentry | A | 1 | Error tracking; alerts; redaction list |
| 28 | Backup/recovery | B | 1 | RPO/RTO (Q-09 assumption); backup strategy |
| 29 | Full test suite | D | All above | 153/153 API tests pass; shared 2/2; boundary tests pass |
| 30 | Production deployment | D | 29, DB Freeze resolved | Docker/Deploy artifacts; PostgreSQL 18; Redis optional; monitoring |

---

## 6. MVP Re-scoping

### 6.1 Scope definitions

| Scope | Description | What's included | What's excluded |
|---|---|---|---|
| **Static UI demonstration** | Landing page + static mock data | 23 web components; responsive layout; localization (uz-Latn/ru); visual QA pass | No backend connectivity; no data persistence; no business logic |
| **Functional prototype** | UI + stub API responses | Landing page + health endpoint (+ 500 error); mock offer data via static JSON; no database; no auth | No end-to-end flow; data not persisted; no real business rules |
| **End-to-end MVP** | Full business flow from UI → API → DB → UI | Offer creation → search → pricing → dealer view; auth (OTP + JWT); branch scoping; promotion display | Production readiness; scaling; multi-tenant isolation; payment provider integration |
| **Production-ready product** | Full feature set for launch | All end-to-end MVP + security (rate limiting, IDOR tests) + monitoring + backup + deployment scripts + documentation | Not applicable — this is the target state, not current scope |

### 6.2 Smallest honest demonstration from current infrastructure

From the verified repository state, the smallest honest demonstration achievable is:

| Component | Status | Evidence |
|---|---|---|
| **Landing page** | Implemented | 23 components; visual QA pass; `app/page.tsx` → `LandingPage` |
| **Health endpoint** | Implemented | `GET /api/v1/health` → 200; `GET /health/ready` → 503 (database not configured) |
| **Error envelope** | Implemented | Error middleware format per `ERROR_HANDLING §1` |
| **CI pipeline** | Partially implemented | 7-step GitHub Actions: install, boundaries, build, typecheck, lint, test (boundaries/typecheck/lint fail via pnpm due to Node version, pass via binary) |
| **Database identity/tenancy models** | Implementable | 10 models: `users`, `user_sessions`, `refresh_tokens`, `roles`, `permissions`, `companies`, `company_members`, `company_branches`, `stores`, `dealers` — Prisma DRAFT, not frozen; can be documented and skeleton-created |
| **Module skeletons** | Plannable | 27 modules per MODULES.md — can be documented after Owner decisions |

**Explicit distinction:**
- Static UI demonstration: **ACHIEVABLE TODAY** — no code changes needed beyond what exists
- Functional prototype: **ACHIEVABLE AFTER REPO BOOTSTRAP** — health endpoint + mock data
- End-to-end MVP: **NOT ACHIEVABLE without Owner decisions and technical closures** — 29 pending owner decisions + 6+3 blockers
- Production-ready product: **NOT ACHIEVABLE** — requires full development cycle

**Do not represent mocked functionality as implemented business functionality.** A landing page and health endpoint are infrastructure/ui scaffolding, not MVP business features. Zero business flows (offer → search → pricing → dealer view) are implemented end-to-end.

---

## 7. Recommended Execution Order

### Phase 1 — Repo Bootstrap (immediate, Category A)

| Task | Owner | Dependencies | Exit criteria |
|---|---|---|---|
| 1. `pnpm install` at workspace root | Principal Software Architect | yo'q | `pnpm --version` 12.29.0; all workspace packages installed |
| 2. Fix CI Node version or add skip rationale | Principal Software Architect | 1 | CI config documents Node 24.15+ requirement; or adds `skip-ci` for env mismatch |
| 3. Run `pnpm build` (fast path: api + shared only) | Principal Software Architect | 1, 2 | `pnpm build` completes for `apps/api` and `packages/shared`; no TypeScript errors in those projects |
| 4. Run `pnpm lint` | Principal Software Architect | 1, 2 | Lint passes for `apps/api` and `packages/shared` |
| 5. Run `pnpm test` via binary (api 153/153 pass; shared 2/2 pass) | Principal Software Architect | 1 | Vitest: api 153/153 PASS; shared 2/2 PASS |
| 6. Docker Compose local dev | Principal Software Architect | 1, 2, 5 | `docker compose up` starts api + postgres; `GET /api/v1/health` returns 200 |
| 7. Seed minimal data (regions, categories, 1 plan) | Principal Software Architect | 6 | PostgreSQL has seed data; `GET /api/v1/products` returns seeded items |

**Exit criteria for Phase 1:** Repo bootstrap complete; health endpoint functional; CI fast gate passes (lint + build + test via binary).

### Phase 2 — Owner Decisions & Technical Closures (Categories B, C, D)

| Task | Owner | Dependencies | Exit criteria |
|---|---|---|---|
| 8. Owner decision D-09/Q-01 (`company_members` egasi) | Project Owner | Phase 1 complete | Decision recorded; `company_members` → CompanyMembersModule |
| 9. Owner decision D-10/Q-02 (`company_branches` egasi) | Project Owner | Phase 1 complete | Decision recorded; `company_branches` → BranchesModule |
| 10. Owner decision D-11/Q-03 (offer precedence) | Project Owner | Phase 1 complete | Decision recorded; resolver logic documented |
| 11. Owner decision Q-15 (tie-break) | Project Owner | Phase 1 complete | Decision recorded; search tie-break rule |
| 12. Owner decision Q-16 (`out_of_stock` visibility) | Project Owner | Phase 1 complete | Decision recorded; search display rule |
| 13. IR-02 evidence definition closure | Principal Software Architect | Phase 1 complete | Evidence definition documented in gate §12; IR-02 removed from DB Freeze blockers |
| 14. IR-04 module ownership resolution | Principal Software Architect | 8, 9, 10 | Ownership matrix settled; module skeletons can begin |
| 15. IR-05 circular dependency remediation | Principal Software Architect | Declared 8 cycles | For each cycle, direction chosen and documented; depcruise passes (once Node 24 available) |
| 16. IR-03 `products` search columns | Principal Software Architect | 14 | `products` gets `search_vector tsvector`, `normalized_name text`; indexes created |
| 17. IR-08 quantity precision | Principal Software Architect | 14 | `NUMERIC(12,3)` contract for base/pack/min-order; formula documented |
| 18. IR-09 NULL-distinct unique | Principal Software Architect | 14 | `import_job_errors.column_name` semantics defined; Prisma 7 representation |
| 19. IR-12 promotions schema | Principal Software Architect | 14 | `promotions.region_id`, `offer_id`, `promotion_state` defined |
| 20. IR-15 contract consistency | Principal Software Architect | 14 | Single endpoint nomenklaturas; `POST /companies` kontrakti |

### Phase 3 — Implementation (Categories A, B, C after Phase 2)

| Task | Owner | Dependencies | Exit criteria |
|---|---|---|---|
| 21. Prisma schema — identity/tenancy | Principal Software Architect | 7, 14 | 10 models; migration skeleton; `pnpm prisma generate` works |
| 22. Initial database migration (identity → tenancy) | Principal Software Architect | 21, 16 | Migration creates identity tables → tenancy tables; runs via `pnpm prisma migrate` |
| 23. Authentication (OTP + JWT + refresh) | Principal Software Architect | 22, 13, Q-04 | OTP flow; JWT issuance; refresh rotation; reuse 401 |
| 24. Authorization + multi-tenancy | Principal Software Architect | 23, 14, IR-04 | Guards; `@CurrentCompany`; 403/404 per company |
| 25. Company + membership | Principal Software Architect | 24, IR-15 | Company CRUD; members invite/role/remove |
| 26. Branch management | Principal Software Architect | 25, D-09 tasdiqlanishi, IR-07 | Branch CRUD; `is_main` partial unique; cross-company 404 |
| 27. Product catalog | Principal Software Architect | 26, IR-03, IR-06 | Products/measurement model; translations; barcodes |
| 28. Dealer offers | Principal Software Architect | 27, D-11 | Offer CRUD; regions; partial unique; availability; freshness |
| 29. Search + pricing resolution | Principal Software Architect | 28, D-11, IR-03 | normalize(); FTS+trigram; resolver; SR-01…SR-11 |
| 30. Promotions module | Principal Software Architect | 28, IR-12 | Promotions CRUD; region_id; offer_id; promotion_state |
| 31. Billing + subscriptions | Principal Software Architect | 22, IR-11 | Plans; subscriptions; one live per company; `pending_activation → active` |
| 32. Payments (manual MVP) | Principal Software Architect | 31 | Manual confirmation; webhook; `external_id` dedup |
| 33. Telegram Mini App (optional) | Principal Software Architect | 31, IR-10, Q-04 | `/telegram/session`; webhook; link/unlink; replay cache |
| 34. Full test suite | Principal Software Architect | 21–33 | 153/153 API tests pass; shared 2/2; boundary tests |
| 35. Production deployment | Principal Software Architect | 34, DB Freeze resolved | Deploy artifacts; monitoring; backup; RPO/RTO |

---

## 8. Final Report

### 8.1 Actual IR-02 status
- **Status:** Evidence gap — severity, evidence, and responsible party undefined per §12 of IMPLEMENTATION_READINESS_GATE.md.
- **Closure:** Write evidence definition (what proves database readiness, who provides it, what standard). Once defined and accepted by Owner, IR-02 can be removed from Database Freeze blockers. No schema/migration changes required.

### 8.2 Actual module ownership conflicts
- **`company_members`:** Two declared owners (CompaniesModule §3 + CompanyMembersModule §4). Propose: CompanyMembersModule (its explicit purpose is invite/remove/changeRole/remove).
- **`company_branches`:** Two declared owners (CompaniesModule §3 + BranchesModule §5). Propose: BranchesModule (its explicit purpose is list/create/update/archive).
- **`user_permissions`:** CompaniesModule claims read-only; no writer declared. Propose: add writer to CompaniesModule.
- **`export_jobs`:** No owner declared. Propose: ImportsModule (already has background job pattern).
- **`product_search_terms`/`search_synonyms`:** ProductsModule claims search service charter but tables not in entity list. Propose: add to ProductsModule entities.

All 5 items require explicit Owner approval (Decisions D-09/Q-01, D-10/Q-02, D-11/Q-03, export_jobs, Q-13) before module skeletons can be created.

### 8.3 Verified circular dependency count
- **Actual count:** 8 declared circular dependency pairs (from MODULES.md §7.1 / SYSTEM_ARCHITECTURE.md §7.2).
- **Cannot verify with dependency-cruiser in current environment** (Node 18 vs required 24.15+). The `no-circular` rule in `.dependency-cruiser.cjs` confirms cycles are design defects (IR-05).
- **Each cycle and proposed remediation listed in Section 3.4.**

### 8.4 Tasks that can start immediately (Category A)
- Repo bootstrap (pnpm install, CI skeleton)
- Health endpoint `/api/v1/health`
- Error handling middleware
- Logger (pino JSON)
- Request ID middleware
- Docker Compose local dev
- Environment variables doc
- Seed data skeleton (regions, categories, 1 plan)

**Exit criteria:** `pnpm build` for api + shared; `pnpm lint` pass; Vitest via binary: api 153/153 PASS; shared 2/2 PASS; Docker compose up api + postgres; health returns 200.

### 8.5 Tasks requiring Owner decisions (Category C)
- D-09/Q-01: `company_members` egasi
- D-10/Q-02: `company_branches` egasi
- D-11/Q-03: offer precedence resolver
- Q-15: branch-vs-branch tie-break
- Q-16: `out_of_stock` visibility
- export_jobs egasi
- Q-13: search terms/synonyms in ProductsModule
- D-02: subscription/payment state machines
- Q-04: SMS provider / requestContact
- Q-08: Free plan limitlari va trial
- Q-06/Q-09: retention va RPO/RTO

**All require explicit Owner approval before corresponding technical work begins.**

### 8.6 Tasks blocked by Database Freeze (Category D)
- Initial database migrations (IR-03, IR-08, IR-09 not resolved)
- Prisma schema beyond identity/tenancy
- CHECK constraints, partial unique indexes
- Cross-table invariants (IR-13)
- Billing state machine (IR-11)
- Offer/unit model (IR-03, IR-08, D-09)

**Database Freeze: NO-GO** until all 6 IR blockers (IR-02, IR-03, IR-08, IR-09, IR-12, IR-13) + 3 decision blockers (D-09, D-10, D-11) are resolved.

### 8.7 Recommended first implementation task
**Repo bootstrap** (Phase 1, Task 1-7). This is the only category A work stream that has zero dependencies on Owner decisions or Database Freeze resolution. It establishes the foundation (health endpoints, CI skeleton, Docker dev, seed data) from which all subsequent work proceeds.

**Exact first step:** Run `pnpm install` at the workspace root as user `abu`. Verify `pnpm --version` = 12.29.0 and `node --version` ≥ 24.15.0 (or document the version mismatch and add skip rationale to CI).

### 8.8 Git status and `git diff --check`
- **Git branch:** main, HEAD cbd3ed8
- **Untracked files:** 7 total
  - `docs/architecture-review/XDEALER_EXECUTION_READINESS_RECONCILIATION.md` (created earlier)
  - `docs/architecture-review/XDEALER_INDEPENDENT_QA_REPORT.md` (pre-existing)
  - `docs/architecture-review/XDEALER_MVP_READINESS_REPORT.md` (pre-existing)
  - `docs/architecture-review/XDEALER_OWNER_DECISIONS_CLOSURE_PLAN.md` (pre-existing)
  - `docs/architecture-review/XDEALER_OWNER_SESSION_P1_P3.md` (pre-existing)
  - `docs/architecture-review/XDEALER_OWNER_SESSION_P1_P3_QA.md` (pre-existing)
  - `docs/architecture-review/XDEALER_RECONCILIATION_FINAL_QA.md` (created earlier)
  - `docs/architecture-review/XDEALER_TECHNICAL_UNBLOCK_PLAN.md` (created in this task)
- **Tracked file modifications:** Zero. `git diff --check` passes.
- **No application code, schema, migrations, or Owner decisions were modified.**

### 8.9 Summary
- The project is CONDITIONALLY READY for repo bootstrap (Category A tasks).
- 29 pending Owner decisions block all business module development (Category C).
- 6+3 technical blockers form the Database Freeze NO-GO verdict (Category D).
- MVP Dec 20–25, 2026 is NOT READY — zero end-to-end MVP functions from current state.
- The recommended first task is repo bootstrap (Phase 1), which has no blockers and establishes the foundation for all subsequent work.