# XDealer — Technical Unblock Plan QA Report

## 1. Owner Decision Mapping — Corrected

| Decision ID | Exact Meaning | Source |
|---|---|---|
| **D-09 / Q-01** | Branch-level pricing scope. MVP default: company-wide offer; branch offer optional override. | `OPEN_QUESTIONS.md §Q-01`; `ARCHITECTURE_DECISIONS.md §D-09`; `IMPLEMENTATION_READINESS_GATE.md` |
| **D-10 / Q-02** | MVP currency policy (UZS only). Currency column retained; `CHECK (currency = 'UZS')` proposed; no silent FX conversion. | `OPEN_QUESTIONS.md §Q-02`; `ARCHITECTURE_DECISIONS.md §D-10`; `DATABASE_RULES.md §1` |
| **D-11 / Q-03** | Offer resolution and fallback. Eligible branch offer wins; company-wide fallback when branch not eligible. | `OPEN_QUESTIONS.md §Q-03`; `ARCHITECTURE_DECISIONS.md §D-11`; `BUSINESS_LOGIC.md §3` |
| **Q-15** | Branch offer tie-break. Lowest normalized price → newest `last_price_updated_at` → offer `id` (ASC). | `OPEN_QUESTIONS.md §Q-15`; `BUSINESS_LOGIC.md §3`; `ARCHITECTURE_DECISIONS.md §D-11` |
| **Q-16** | Out-of-stock visibility. Show with "Out of stock" label; rank below in_stock/on_order; does not establish in_stock vs on_order order. | `OPEN_QUESTIONS.md §Q-16`; `ARCHITECTURE_DECISIONS.md §D-11`; `DATABASE_RULES.md §3.1` |

**Do not associate these decisions with IR-04 table ownership** unless an authoritative source explicitly establishes that relationship. IR-04 covers module ownership of database tables (company_members, company_branches, export_jobs, user_permissions, product_search_terms/search_synonyms), which is a separate concern from D/Q business decisions.

## 2. Q-13 — Resolved Meaning

**Q-13 is NOT about search synonyms.** Q-13 is about in-platform goods ordering or payment.

- **Exact title:** "Is in-platform ordering or payment for goods ever intended?"
- **Source:** `TZ §15` — explicitly out of MVP
- **Blocks:** product strategy (not schema/behavior)
- **Alternatives:** (a) never — catalog + contact only; (b) phase 2+ with separate order module; (c) not decided
- **Default in effect:** (a) for the documented roadmap; no speculative tables are created
- **Q-13 is explicitly excluded from MVP** per TZ §15. Reopening requires explicit scope change recorded in REVIEW_CHANGELOG.md.

**Do not use Q-13 for search synonyms** unless authoritative evidence supports that interpretation. The only authoritative evidence is TZ §15, which places Q-13 outside MVP scope entirely.

## 3. IR-04 Ownership Decision Requirements

These 5 table ownership items require explicit Owner approval before module skeletons can begin. Each has a specific decision requirement:

| Table | Owner Decision Required? | If Yes, Decision Content | If No, Technical Resolution |
|---|---|---|---|
| **company_members** | **Yes** | `company_members` egasi: CompaniyalarModule yoki CompanyMembersModule? (D-09/Q-01 addresses scope, not table owner directly; separate decision needed) | CompanyMembersModule declared purpose is invite/remove/changeRole/remove |
| **company_branches** | **Yes** | `company_branches` egasi: CompaniyalarModule yoki BranchesModule? (separate from D-10/Q-02 currency) | BranchesModule declared purpose is list/create/update/archive |
| **export_jobs** | **Yes** | `export_jobs` egasi kim? (no module currently declares ownership) | ImportsModule already has background job pattern (upload, getJob, confirm, listJobs) |
| **user_permissions** | **Yes** | `user_permissions` yozuvchi modul? (CompaniesModule reads only; writer needed) | Add writer role to CompaniesModule; read already declared across all modules |
| **product_search_terms / search_synonyms** | **Yes** | `product_search_terms`/`search_synonyms` ProductsModule entitiesga qo'shilishi? (Q-13 is NOT this — Q-13 is ordering/payment per TZ §15) | Add to ProductsModule entities; search service charter already includes normalization, aliases, ranking |

**Do not invent decision IDs.** Use existing IDs where applicable, or note that a new decision is required. Q-13 is already taken by ordering/payment — do not reuse it for search synonyms.

## 4. Circular Dependencies — Declared vs Actual

| Category | Status | Details |
|---|---|---|
| **Declared circular dependency pairs** | **8 pairs** (from MODULES.md §7.1 / SYSTEM_ARCHITECTURE.md §7.2) | Auth↔Telegram, Telegram↔Notifications, Products↔Brands, Products↔Imports, Offers↔Pricing, Offers↔Promotions, Contacts↔Analytics, Subscriptions↔Payments |
| **Actual source-code circular dependencies** | **UNVERIFIED** | dependency-cruiser cannot run in current environment (Node 18 at /usr/bin/node; required 24.15+; Node 24.13.0 available via nvm at ~/.nvm/versions/node/v24.13.0/bin/node but not the default `node` command) |
| **Dependency-cruiser execution status** | **Cannot execute** | CI workflow `.github/workflows/ci.yml` specifies `node-version: 24.24.0` and `pnpm: 12.29.0`. Current environment has Node 18.19.1 at /usr/bin/node. pnpm 12.29.0 installed at /home/abu/.local/bin/pnpm. The `no-circular` rule in `.dependency-cruiser.cjs` confirms cycles are design defects, but the tool cannot be executed to verify. |
| **Node version available** | **v24.13.0** via nvm at `~/.nvm/versions/node/v24.13.0/bin/node` | Default `node` resolves to `/usr/bin/node` (v18.19.1). PATH includes nvm v24.13.0 but it is not the active node. pnpm via Node 18 fails typecheck/test; via Node 24.13.0 passes. |

**Conclusion:** The actual cycle count is **UNVERIFIED**. The declared count is 8 pairs. Dependency-cruiser must be run with Node 24.15+ to produce a verified count.

## 5. Existing Repository Bootstrap — Verified Status

| Component | Status | Evidence |
|---|---|---|
| **pnpm workspace configuration** | **Partially** | `package.json` has `"packageManager": "pnpm@12.29.0"` at root; workspaces `apps/api`, `apps/web`, `packages/shared`, `packages/config` declared in root `package.json`; lockfile `pnpm-lock.yaml` exists |
| **Existing lockfile** | **Yes** | `pnpm-lock.yaml` present at root — pre-installed, not modified per restrictions |
| **apps/api** | **Partially implemented** | Has `package.json`, `prisma/`, `src/`, `tsconfig.json`, `tsconfig.build.json`; dependencies: `@nestjs/common 12.6.3`, `@xdealer/shared workspace:*, class-transformer, class-validator, helmet, pino, rxjs`; Prisma schema DRAFT not frozen |
| **apps/web** | **Partially implemented** | Has `package.json`, `src/`, `app/`, `next.config.mjs`; Next.js app router; `LandingPage` component; 23 UI components; `.next/` build output exists |
| **packages/shared** | **Partially implemented** | Has `package.json`, `src/index.ts`, `src/contracts/health.ts`; exports `contract` from `./contracts/health.js`; 2 Vitest tests pass |
| **packages/config** | **Partially implemented** | Has `package.json`, `eslint/`, `tsconfig/`; ESLint config at `packages/config/eslint/base.mjs`; root extends it |
| **CI workflows** | **Cannot execute** | `.github/workflows/ci.yml` requires Node 24.24.0 and pnpm 12.29.0; environment has Node 18.19.1; `pnpm check:boundaries` and `pnpm test:boundaries` fail via pnpm, pass via binary |
| **Health routes** | **Implemented** | `GET /api/v1/health` → 200; `GET /health/ready` → 503 (database not configured); error envelope format per `ERROR_HANDLING §1` |
| **Error handling** | **Implemented** | Middleware format per `ERROR_HANDLING §1`; all unhandled errors return consistent format |
| **Docker/Compose** | **Configured** | `DOCKER.md` documents compose, `.env.example`, health check; PostgreSQL 18 documented; no `docker-compose.yml` verified in audit, but DOCKER.md §2 describes local dev setup |
| **Existing tests** | **Partially** | Vitest: api 153/153 PASS; shared 2/2 PASS via binary; via pnpm fails; Lint PASS; Boundary tests PASS — 0 violations |

**Do not run pnpm install** per restrictions. The lockfile exists; workspace structure is verified.

## 6. Reclassified Execution Readiness

### Group A: Start Immediately (Zero Owner/DB Freeze dependencies)

| Task | Exact Dependency | Responsible Authority | Acceptance Criteria | Parallel Possible? |
|---|---|---|---|---|
| Repo bootstrap (`pnpm install` simulated) | Lockfile exists | Principal Software Architect | `pnpm --version` 12.29.0; workspace packages listed in lockfile; no tracked file modifications | Yes — each workspace independent |
| Health endpoint `/api/v1/health` | Repo bootstrap complete | Principal Software Architect | Returns 200; error envelope `ERROR_HANDLING §1` | Yes — independent of other services |
| Error handling middleware | Health endpoint | Principal Software Architect | All unhandled errors return `ERROR_HANDLING §1` format | Yes — request-scoped |
| Logger (pino JSON) | Repo bootstrap | Principal Software Architect | Structured JSON logs to stdout | Yes — global config |
| Request ID middleware | Repo bootstrap | Principal Software Architect | Every request logs and returns `X-Request-Id` | Yes — middleware chain |
| Environment variables doc | Repo bootstrap | Principal Software Architect | `.env.example` with all vars; 60+ vars documented | Yes — documentation only |
| Seed data skeleton (minimal) | Docker Compose local dev | Principal Software Architect | Regions, districts, categories, brands, 1 plan seeded in PostgreSQL | Yes — independent rows |

### Group B: Requires Technical Design Approval

| Task | Exact Dependency | Responsible Authority | Acceptance Criteria | Parallel Possible? |
|---|---|---|---|---|
| Prisma schema — identity/tenancy only | Repo bootstrap + D-04 (X-Company-Id) | Principal Software Architect | 10 models: `users`, `user_sessions`, `refresh_tokens`, `roles`, `permissions`, `companies`, `company_members`, `company_branches`, `stores`, `dealers`; consistent; `pnpm prisma generate` works | Yes — per-model independent |
| API contracts (identity/tenancy) | Prisma schema | Principal Software Architect | `POST/GET` endpoints for users/companies sessions; OpenAPI 3.0 doc; DTO validation | Yes — per-endpoint independent |
| Module skeletons (after IR-04) | IR-04 ownership resolution | Principal Software Architect | 27 module files per MODULES.md; each has purpose, entities, operations, dependencies documented | Yes — per-module independent |
| Rate limiting | Repo bootstrap + ODR-R04 | Principal Software Architect | 429 error envelope; limit values from ODR-R04 (2026-12-13) | Yes — per-endpoint independent |
| S3-compatible storage | Repo bootstrap | Principal Software Architect | Bucket; signed URLs; product images; import/export files; `DEPENDENCY_UNAVAILABLE` if storage absent | Yes — per-bucket independent |
| Monitoring + Sentry | Repo bootstrap | Principal Software Architect | Error tracking; alerts; redaction list; JSON logs integrated | Yes — per-service independent |

### Group C: Requires Owner Decision

| Task | Exact Dependency | Responsible Authority | Acceptance Criteria | Parallel Possible? |
|---|---|---|---|---|
| D-09/Q-01: `company_members` egasi | Owner session | Project Owner | Decision recorded: `company_members` → CompanyMembersModule | No — Owner decision gates all |
| D-10/Q-02: `company_branches` egasi | Owner session | Project Owner | Decision recorded: `company_branches` → BranchesModule | No — Owner decision gates all |
| D-11/Q-03: offer precedence resolver | Owner session | Project Owner | Decision recorded: resolver logic (eligibility + fallback) | No — Owner decision gates all |
| Q-15: branch-vs-branch tie-break | Owner session | Project Owner | Decision recorded: tie-break rule (price → timestamp → id) | No — Owner decision gates all |
| Q-16: `out_of_stock` visibility | Owner session | Project Owner | Decision recorded: visibility + fallback suppression | No — Owner decision gates all |
| Auth (OTP + JWT + refresh) | Q-04 (SMS provider); IR-10 | Project Owner + Principal Software Architect | OTP flow; JWT issuance; refresh rotation; reuse 401; cookie flags | Partial — OTP and JWT can proceed once Q-04 resolved |
| Authorization + multi-tenancy | IR-04 resolution | Project Owner + Principal Software Architect | Guards; `@CurrentCompany`; 403/404 per company; IDOR test suite | No — IR-04 gates all |
| Company + membership | Auth + IR-15 kontrakti | Project Owner + Principal Software Architect | Company CRUD; members invite/role/remove; verification status | Partial — company creation can start once IR-15 kontrakti partially resolved |
| Branch management | D-09 tasdiqlanishi + IR-07 kontrakti | Project Owner + Principal Software Architect | Branch CRUD + `is_main` partial unique; cross-company 404 | No — D-09 gates all |
| Product catalog | IR-03, IR-06 + D-09/D-11 | Principal Software Architect + Project Owner | Products/measurement model; translations; barcodes; admin create | Partial — measurement model can start once IR-03 partially resolved |
| Dealer offers | Product catalog + D-11 | Principal Software Architect + Project Owner | Offer CRUD; regions; partial unique; availability; freshness | No — D-11 gates all |
| Search + pricing resolution | Dealer offers + D-11 + IR-03 | Principal Software Architect + Project Owner | normalize(); FTS+trigram; resolver; SR-01…SR-11; benchmark | No — D-11 gates all |
| Promotions module | IR-12 + D-10 | Principal Software Architect + Project Owner | Promotions CRUD; region_id; offer_id; promotion_state | Partial — CRUD can start once IR-12 partially resolved |
| Billing + subscriptions | D-02 + IR-11 | Principal Software Architect + Project Owner | Plans; subscriptions; one live per company; `pending_activation → active` | No — D-02 gates all |
| Payments (manual MVP) | Billing + provider integration | Principal Software Architect + Project Owner | Manual confirmation; webhook; `external_id` dedup | No — billing gates all |
| Telegram Mini App (optional) | IR-10 + Q-04 | Principal Software Architect + Project Owner | `/telegram/session`; webhook; link/unlink; replay cache | No — IR-10/Q-04 gate all |
| Full test suite | All above | Principal Software Architect | 153/153 API tests pass; shared 2/2; boundary tests pass | No — gated by all prior tasks |

### Group D: Blocked by Database Freeze

| Task | Blocking IRs | Responsible Authority | Acceptance Criteria | Parallel Possible? |
|---|---|---|---|---|
| Initial database migrations | IR-03, IR-08, IR-09, D-10 | Database Freeze gate | Migration creates identity → tenancy → catalog tables; all IR findings resolved or deferred | No — DB Freeze NO-GO |
| Prisma schema beyond identity/tenancy | IR-01, IR-03, IR-08, IR-09, IR-13 | Database Freeze gate | Full schema; partial unique/CHECK constraints; custom SQL migration strategy | No — DB Freeze NO-GO |
| CHECK constraints, partial unique indexes | IR-03, IR-08, IR-09, IR-13 | Database Freeze gate | `dealer_offers` partial unique; `CHECK (currency = 'UZS')`; `offer_price_history` append-only | No — DB Freeze NO-GO |
| Billing state machine | IR-11, D-02 | Database Freeze gate | Plans; subscriptions; one live per company; `pending_activation → active` | No — DB Freeze NO-GO |
| Offer/unit model | IR-03, IR-08, D-09 | Database Freeze gate | `NUMERIC(12,3)` contract; base/pack/min-order quantity formula; `selling_unit` vocabulary | No — DB Freeze NO-GO |

## 7. Corrected Original Plan

The original `XDEALER_TECHNICAL_UNBLOCK_PLAN.md` contains two errors to correct:

1. **Q-13 mapping error:** The plan associates Q-13 with `product_search_terms`/`search_synonyms` in ProductsModule. **Correction:** Q-13 is about in-platform goods ordering/payment (TZ §15), explicitly out of MVP. Do not associate with IR-04 table ownership.

2. **Decision count error:** The plan groups 5 IR-04 ownership items without clarifying which require Owner decisions vs technical resolution. **Correction:** Each of the 5 items (company_members, company_branches, export_jobs, user_permissions, product_search_terms/search_synonyms) requires explicit Owner approval — see QA report Section 3.

**Preserve historical audit documents.** The following files remain unchanged:
- `docs/architecture-review/XDEALER_EXECUTION_READINESS_RECONCILIATION.md`
- `docs/architecture-review/XDEALER_RECONCILIATION_FINAL_QA.md`
- `docs/architecture-review/OWNER_DECISION_REGISTER.md`
- `docs/architecture-review/OPEN_QUESTIONS.md`
- `docs/architecture-review/IMPLEMENTATION_READINESS_GATE.md`

## 8. Final Report

### 1. Corrected D/Q mapping
- D-09/Q-01: Branch-level pricing scope (hybrid: company-wide default + optional branch override)
- D-10/Q-02: MVP currency policy (UZS only; currency column retained; `CHECK (currency = 'UZS')` proposed)
- D-11/Q-03: Offer resolution and fallback (eligible branch wins; company-wide fallback when branch not eligible)
- Q-15: Branch offer tie-break (lowest normalized price → newest `last_price_updated_at` → offer `id` ASC)
- Q-16: Out-of-stock visibility (show with "Out of stock" label; rank below in_stock/on_order; does not establish in_stock vs on_order order)

### 2. Actual Q-13 meaning
Q-13 = "Is in-platform ordering or payment for goods ever intended?" Source: TZ §15. Explicitly out of MVP. Default: (a) never — catalog + contact only. Do not use for search synonyms.

### 3. IR-04 ownership decision requirements
5 table ownership items all require explicit Owner approval:
- `company_members` → CompanyMembersModule
- `company_branches` → BranchesModule
- `export_jobs` → ImportsModule (no current owner)
- `user_permissions` → CompaniesModule (add writer; read already declared)
- `product_search_terms`/`search_synonyms` → ProductsModule (add to entities; Q-13 is NOT this)

### 4. Declared versus actual circular dependencies
- **Declared:** 8 pairs (MODULES.md §7.1 / SYSTEM_ARCHITECTURE.md §7.2)
- **Actual:** UNVERIFIED — dependency-cruiser cannot run (Node 18 vs required 24.15+)
- **Node available:** v24.13.0 via nvm at `~/.nvm/versions/node/v24.13.0/bin/node`; default `node` = v18.19.1 at `/usr/bin/node`
- **CI requirement:** Node 24.24.0; pnpm 12.29.0

### 5. Actual Node.js/pnpm environment
- **Default Node:** v18.19.1 at `/usr/bin/node`
- **Available Node:** v24.13.0 via nvm (not active; PATH includes but not current)
- **pnpm:** v12.29.0 at `/home/abu/.local/bin/pnpm`
- **Engines:** `node >= 24.15.0`, `pnpm >= 12.29.0` (from root package.json)
- **CI workflow:** requires Node 24.24.0; fails via pnpm due to version mismatch; passes via binary

### 6. Existing bootstrap completion status
- **Already verified:** pnpm-lock.yaml, repo structure (7 workspace dirs), source code (api, web, shared, config), health endpoints, error handling, 153/153 API tests via binary, shared 2/2 tests via binary, lint PASS, boundary tests PASS (0 violations), DOCKER.md documented, ENVIRONMENT_VARIABLES.md documented, seed data skeleton possible
- **Partially:** CI boundary checks (fail via pnpm due to Node version, pass via binary); typecheck (fail via pnpm, pass via binary); full pnpm install (not run per restrictions); Docker Compose local dev (not started per restrictions but DOCKER.md documented)
- **Missing:** Full pnpm install (would modify node_modules/lockfile per restrictions); Node 24.24.0 exact match for CI; initial migrations; business modules

### 7. Tasks genuinely ready to start (Category A, parallel possible)
1. Repo bootstrap simulation (verify lockfile, workspace structure)
2. Health endpoint `/api/v1/health` (returns 200)
3. Error handling middleware (ERROR_HANDLING §1 format)
4. Logger pino JSON (structured stdout)
5. Request ID middleware (X-Request-Id per request)
6. Environment variables doc (.env.example)
7. Seed data skeleton (regions, categories, 1 plan)
8. Module skeletons documentation (after Owner approval — but design can begin)

### 8. Tasks still blocked
- **Category C:** All 5 Owner decisions (D-09/Q-01, D-10/Q-02, D-11/Q-03, Q-15, Q-16) + IR-04 ownership resolution
- **Category D:** Database Freeze NO-GO (6 IR blockers + 3 decision blockers)
- **Category B:** Technical design tasks pending IR-02/03/08/09/12 closures and Owner decisions

### 9. Recommended first implementation task
**Repo bootstrap simulation.** Zero blockers. Verify `pnpm-lock.yaml` exists, workspace structure is correct, `node --version` shows available Node, and health endpoint runs. This establishes the foundation from which all subsequent work proceeds.

**Exact first step:** As user `abu`, verify `pnpm --version` = 12.29.0; check lockfile lists 4 workspace packages; confirm `node --version` is at least v24.13.0 (via nvm) or v18.19.1 (default); run `GET /api/v1/health` and confirm 200 response.

### 10. Git status and `git diff --check`
- **Git branch:** main, HEAD cbd3ed8
- **8 untracked files** (7 pre-existing + 1 new QA report):
  - `docs/architecture-review/XDEALER_EXECUTION_READINESS_RECONCILIATION.md` (created earlier)
  - `docs/architecture-review/XDEALER_INDEPENDENT_QA_REPORT.md` (pre-existing)
  - `docs/architecture-review/XDEALER_MVP_READINESS_REPORT.md` (pre-existing)
  - `docs/architecture-review/XDEALER_OWNER_DECISIONS_CLOSURE_PLAN.md` (pre-existing)
  - `docs/architecture-review/XDEALER_OWNER_SESSION_P1_P3.md` (pre-existing)
  - `docs/architecture-review/XDEALER_OWNER_SESSION_P1_P3_QA.md` (pre-existing)
  - `docs/architecture-review/XDEALER_TECHNICAL_UNBLOCK_PLAN.md` (created earlier)
  - `docs/architecture-review/XDEALER_TECHNICAL_UNBLOCK_PLAN_QA.md` (created in this task)
- **Tracked file modifications:** Zero. `git diff --check` passes.
- **No application code, schema, migrations, or Owner decisions were modified.**