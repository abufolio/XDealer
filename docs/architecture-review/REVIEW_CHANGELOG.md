# Review Changelog

Record of documentation changes made by the 2026-12-04 architecture review and its remediation. Every entry names
the file, what changed, why, and the finding IDs it resolves. Review documents are listed in
[REVIEW_REPORT.md](REVIEW_REPORT.md); the task breakdown is in [REMEDIATION_PLAN.md](REMEDIATION_PLAN.md).

This is a documentation-only change set. No application code, migration, dependency, `package.json` or
infrastructure configuration was created or modified, and the source PDF was not touched.

---

## 1. Documents created

| File | Contents | Findings |
|---|---|---|
| `architecture-review/REVIEW_REPORT.md` | Scope, method, architecture assessment, AR-01…AR-26, risk classification, readiness verdict | all |
| `architecture-review/DATABASE_REVIEW.md` | Entity, table, FK, constraint, index, enum, precision, unit and soft-delete review | AR-01…AR-04, AR-09…AR-14, AR-18, AR-19, AR-22, AR-23 |
| `architecture-review/SECURITY_REVIEW.md` | AuthN/authZ, company isolation, IDOR protocol, Telegram, sessions, uploads, logging, retention | AR-05, AR-06, AR-08, AR-16, AR-25 |
| `architecture-review/SEARCH_ARCHITECTURE_REVIEW.md` | Normalization, transliteration, synonyms, typo tolerance, barcode, ranking, indexes, benchmark protocol and corpus | AR-07 |
| `architecture-review/ARCHITECTURE_DECISIONS.md` | D-01…D-08 with context, options, decision, consequences, status | AR-01…AR-12 |
| `architecture-review/REMEDIATION_PLAN.md` | RM-01…RM-38 grouped P0–P3 with dependencies and acceptance criteria | all |
| `architecture-review/OPEN_QUESTIONS.md` | Q-01…Q-14 with why it matters, alternatives, default in effect, blocked work (Q-01…Q-03 revised and Q-15/Q-16 added by §6) | all |
| `architecture-review/REVIEW_CHANGELOG.md` | This record and the §4 consistency checklist | all |

All D-* decisions are **Proposed**. No agent marked a decision Accepted.

---

## 2. Existing documents changed

### Root

| File | What changed | Why | Findings |
|---|---|---|---|
| `README.md` | Module count corrected to 27 (search is a service inside Products); architecture-review row added to the documentation map; status raised to 1.1 with the conditional-readiness verdict | Stale count and missing review entry point | AR-15, AR-21, RM-13 |
| `AI_CONTEXT.md` | Unit rule replaced (`dimension`/`base_unit`/`base_quantity`/`pack_quantity`, no mass↔volume); delete policy changed from global soft delete to per-table; barcode rule corrected to many-per-product with one primary; document count and review links added | The agent entry point still described the pre-review schema | AR-04, AR-10, AR-12, AR-15, AR-21 |
| `CHANGELOG.md` | `[1.1.0]` entry listing review documents and remediation areas | Change history requirement | RM-13 |
| `DOCUMENTATION_AUDIT.md` | Document/directory counts updated (73 / 14); readiness verdict now points at the review | Counts and verdict were stale after the review | AR-21 |

### Database

| File | What changed | Why | Findings |
|---|---|---|---|
| `DATABASE_DESIGN.md` | `companies` is the single tenancy root and FK target; two partial unique indexes per offer scope; composite branch FK; `selling_unit` replaces `price_type`; offer `status` vs derived `freshness`; dimension/base-unit/base-quantity and `pack_quantity`; subscription `pending_activation` and one-live index; `user_sessions.auth_method`; `user_permissions`; `offer_regions` invariant; merge rules; missing checks and indexes; phantom table removed; `cities` marked deferred | Schema contradictions that would become migration defects | AR-01…AR-12, AR-14, AR-19, AR-22, AR-23 |
| `DATA_DICTIONARY.md` | Field-level counterpart of every change above; money precision and rounding rules; per-table delete policy reference; barcode primary/partial unique; retention notes | Single source of truth for columns must match the design | AR-01…AR-12, AR-14, AR-16, AR-18…AR-23 |
| `DATABASE_RULES.md` | §1 money comparison/rounding; §2 measurement and packaging; §3 lifecycle and derived freshness; §5 merge; §6 verification; §7 role storage; §8 per-table delete policy; §9 single status enum list; §10 region invariant; §11 subscription/payment machines; §12 plan limits; §14 search data rules; §15 migration rules | Rules were spread across documents with divergent values | AR-01…AR-14, AR-18, AR-19, AR-22, AR-23 |
| `ER_DIAGRAM.md` | Company-owned relationships redrawn; measurement and session enums added; one-live subscription noted as an index rather than a diagram edge | Diagram described a different schema than the dictionary | AR-01, AR-02, AR-04, AR-06 |
| `ENTITY_RELATIONSHIPS.md` | FK targets corrected to `companies`; offer-region subset invariant; subscription cardinality | Same | AR-01, AR-02, AR-03, AR-09 |

### Backend

| File | What changed | Why | Findings |
|---|---|---|---|
| `MODULES.md` | 27 modules with corrected ownership: search inside Products, no phantom Search module; offer scope, permissions, regions, merge and session rules; no Telegram payload stored | Module map contradicted the schema | AR-01, AR-02, AR-03, AR-07…AR-10, AR-15, AR-17, AR-22 |
| `BUSINESS_LOGIC.md` | §1 merge algorithm incl. barcode conflicts; §2/§3 unit normalization; §4 one visibility predicate; §9 transactional plan limits; §10 subscription lifecycle; §11 promotion validation | Algorithms were implied, not specified | AR-01…AR-05, AR-10, AR-14, AR-18 |
| `AUTHENTICATION.md` | §6 `auth_method`, `expires_at`/`revoked_at`, HMAC verification, freshness window, replay cache, revocation on unlink/block; `initData` never persisted or logged | Telegram/session handling was ambiguous | AR-06 |
| `AUTHORIZATION.md` | One normative `X-Company-Id` selector rule; static permission + `user_permissions` resolution order and deny default | Three contradictory statements existed | AR-05, AR-08 |
| `BACKGROUND_JOBS.md` | Freshness computation, subscription cleanup and grace expiry, import retry/idempotency | Jobs followed the old state model | AR-03, AR-11 |
| `ERROR_HANDLING.md` | `OFFER_DUPLICATE` no longer mentions `price_type`; duplicate is per scope | Error text used a removed key | AR-01, AR-24 |

### Architecture

| File | What changed | Why | Findings |
|---|---|---|---|
| `SYSTEM_ARCHITECTURE.md` | 27 modules; Search removed as a module; favorites owner corrected | Module list was wrong | AR-15 |
| `SECURITY_ARCHITECTURE.md` | Company selector aligned; `initData` never persisted; audit redaction list; upload magic-byte validation and export formula-injection protection; retention policy | Security prose had no enforcing field list | AR-05, AR-06, AR-16, AR-25 |
| `TELEGRAM_ARCHITECTURE.md` | HMAC verification, freshness check, replay cache, link confirmation, unlink revocation, no payload persistence | Replay and revocation were unspecified | AR-06 |
| `DATA_FLOW.md` | Subscription flow uses `pending_activation` + payment `pending`; Telegram session flow stores only `auth_method` | Flows used the removed `pending_payment` subscription status | AR-03, AR-06 |

### API

| File | What changed | Why | Findings |
|---|---|---|---|
| `API_CONVENTIONS.md` | `X-Company-Id` links to the authoritative rule; `Idempotency-Key` requirement documented | Contracts did not state the company-context or idempotency rule | AR-05, AR-19, AR-20 |
| `DEALER_ENDPOINTS.md` | Offer create/update carries scope (`company`/`branch`) and `selling_unit`/`pack_quantity`; subscription returns `202` + `pending_activation`; import confirm requires idempotency; region shrink behavior | Contract contradicted schema and state model | AR-01, AR-03, AR-09, AR-20 |
| `ADMIN_ENDPOINTS.md` | Product merge algorithm and barcode-conflict cases; activation only via verified payment | Merge and activation were under-specified | AR-03, AR-10 |
| `PRODUCT_ENDPOINTS.md` | `dimension` + `comparisonBasis` on comparison; price-history visibility rule | Lowest price had no comparison basis | AR-04, AR-12, AR-20 |

### Requirements, integrations, testing, decisions

| File | What changed | Why | Findings |
|---|---|---|---|
| `requirements/USER_ROLES_AND_PERMISSIONS.md` | Per-user grant (`user_permissions`) and resolution order | Referenced table did not exist | AR-08 |
| `requirements/FUNCTIONAL_REQUIREMENTS.md` | FR-032/034/035 restated in the dimension/packaging model (intent unchanged) | Requirements named removed fields | AR-04, AR-24 |
| `integrations/PAYMENT_PROVIDERS.md` | Manual flow writes `pending_activation` + payment `pending`; added the rule that `pending_payment` is never a subscription status | The sequence diagram still used the removed value | AR-03 |
| `testing/TEST_CASES.md` | Unit test cases use `base_quantity`/`pack_quantity`; box without pack quantity rejected | Tests encoded the old unit model | AR-04 |
| `testing/QUALITY_GATES.md` | IDOR gate, search p95 gate and Telegram tests referenced | Gates must match the new rules | AR-06, AR-07, AR-19 |
| `GLOSSARY.md` | Full-text search defined by capability; PostgreSQL named as the chosen implementation | Technology choice presented as a definition | AR-25 |
| `decisions/ADR-003-DATABASE-DESIGN.md` | Company ownership, partial unique indexes, dimension/packaging model, read-time normalization | ADR described the superseded design | AR-01, AR-02, AR-04 |
| `decisions/ADR-005-SEARCH-STRATEGY.md` | Query pipeline, normalization, synonyms and a measured performance target | No measurable acceptance existed | AR-07 |

---

## 3. Documents deliberately left unchanged

| File | Reason |
|---|---|
| `XDealer_Texnik_Topshiriq_TZ.pdf` | Source of truth; never modified. |
| `requirements/BUSINESS_REQUIREMENTS.md` | Business statements derive from the TZ; only the conflict register was reviewed, not rewritten. Terminology in the TZ import template is quoted business language, not schema. |
| `requirements/MVP_SCOPE.md`, `ACCEPTANCE_CRITERIA.md` | No contradiction with the corrected schema was found; changing them would change scope. |
| `roadmap/*` | Dates and stages are owner planning inputs; the review only notes that schema work starts after P0. |
| `infrastructure/*` | No infrastructure change is proposed by this review. |

---

## 4. Consistency checklist (verified)

Each check below was executed against the repository after remediation. A check is listed as passed only if it was
actually run; commands are reproducible from `docs/`.

| # | Check | Command | Result |
|---|---|---|---|
| 1 | No broken relative Markdown links | script over every `*.md` resolving relative targets | **Pass** — 0 broken links (was 2: both this file) |
| 2 | `dealers.status` is not used as a rule | `grep -rn "dealers.status" docs/` | **Pass** — only the explanation and review records |
| 3 | `dealer_id` is not a column on company-owned tables | `grep -rn "dealer_id" docs/database/DATA_DICTIONARY.md` | **Pass** — 0 matches; ownership is `company_id` |
| 4 | Offer uniqueness is two partial indexes | `grep -rn "WHERE branch_id IS NULL" docs/database` | **Pass** — present in design, dictionary and ADR-003, identical text |
| 5 | `price_type` is gone from the live schema | `grep -rn "price_type" docs/ \| grep -v architecture-review/` | **Pass** — only change notes; no rule, glossary entry or contract uses it |
| 6 | `stale` is not a lifecycle status | `grep -rn "status.*stale" docs/database docs/backend` | **Pass** — only statements that it is not a status |
| 7 | Subscription statuses agree | `grep -rn "pending_activation" docs/` | **Pass** — design, dictionary, rules, business logic, jobs, API and payment flow agree |
| 8 | `pending_payment` is never a subscription status | `grep -rn "pending_payment" docs/` | **Pass** — only payment language and the correction note |
| 9 | `telegram_init` is gone | `grep -rn "telegram_init" docs/` | **Pass** — only removal notes; `auth_method` is used everywhere |
| 10 | Session expiry and revocation are documented together | `grep -rn "expires_at\|revoked_at" docs/backend/AUTHENTICATION.md` | **Pass** — same section as `auth_method` |
| 11 | Measurement model is consistent | `grep -rn "dimension\|base_quantity\|pack_quantity" docs/` | **Pass** — database, logic, API and ADR-003 agree; no `units_per_box` remains except removal notes |
| 12 | Mass and volume are never compared | `grep -rn "mass\|volume" docs/database/DATABASE_RULES.md` | **Pass** — §2 forbids cross-dimension comparison |
| 13 | One normative company-selector rule | `grep -rn "X-Company-Id" docs/backend docs/architecture docs/api` | **Pass** — AUTHORIZATION is normative; others link or restate the requirement only |
| 14 | `user_permissions` exists in every layer | `grep -rn "user_permissions" docs/` | **Pass** — requirements, design, dictionary, rules, modules, authorization |
| 15 | Region invariant is stated once | `grep -rn "subset" docs/database/DATABASE_RULES.md` | **Pass** — §10 holds the invariant; design and relations reference it |
| 16 | Module count is consistent | `grep -rn "25 modules\|25 NestJS" docs/ \| grep -v architecture-review/` | **Pass** — 0 matches; all documents say 27 |
| 17 | Module list has no phantom Search module | `grep -n "Search" docs/backend/MODULES.md docs/architecture/SYSTEM_ARCHITECTURE.md` | **Pass** — search is a service inside Products |
| 18 | Document counts are current | `find docs -name '*.md' \| wc -l` | **Pass** — 73 total, matching README/audit/AI_CONTEXT after this file |
| 19 | Money is decimal and comparison is defined | `grep -n "DECIMAL\|decimal" docs/database/DATABASE_RULES.md` | **Pass** — §1 states 6 dp comparison, 2 dp display, no FX |
| 20 | Plan limits have a shape and a race rule | `grep -n "limits" docs/database/DATABASE_RULES.md` | **Pass** — §12 defines JSON shape and transactional enforcement |
| 21 | Audit redaction and upload controls are stated | `grep -n "redact\|magic-byte\|formula" docs/architecture/SECURITY_ARCHITECTURE.md` | **Pass** — all three present |
| 22 | Every review document is linked from the README | `grep -n "architecture-review" docs/README.md` | **Pass** — review row present |
| 23 | ADRs remained Proposed | `grep -n "Status:" docs/decisions/ADR-003-DATABASE-DESIGN.md docs/decisions/ADR-005-SEARCH-STRATEGY.md` | **Pass** — no Accepted status added |

### Checks that are intentionally **not** passed

These are code-phase or owner-phase items, recorded so they are not mistaken for completed verification.

| Item | State | Reference |
|---|---|---|
| Automated tests for IDOR, Telegram replay and merge | Not implemented — no code exists | RM-19, RM-20 |
| Search latency measurement | Not measured — protocol and dataset documented only | RM-18 |
| ADR approval | Pending project owner | RM-12, RM-14…RM-16 |
| Legal retention decision | Pending legal input | Q-06, RM-24 |

---

## 5. Limits of this change record

- There is no Git metadata in this repository, so this record is organized by document and finding rather than by
  commit. It does not claim a diff that cannot be produced.
- Verification is structural (text, links, enums, counts), not semantic proof that every sentence in 73 documents is
  consistent. Checks 1–23 cover the specific contradictions the review found.
- No benchmark, test suite or migration was run, because none exists.

---

## 6. P0 decision pass (same date, v1.2)

The three blocking business questions were analysed and documented. **No decision was accepted**; all remain
`Proposed` and require the project owner's explicit approval.

| File | What changed | Why |
|---|---|---|
| `architecture-review/ARCHITECTURE_DECISIONS.md` | Added D-09 (optional hybrid branch pricing), D-10 (UZS-only, `currency` retained), D-11 (eligible-branch precedence + scope-limited fallback), each in the full decision format | Q-01, Q-02, Q-03 needed a recommendation with consequences and acceptance criteria |
| `architecture-review/OPEN_QUESTIONS.md` | Q-01/Q-02/Q-03 rewritten with recommendation, status, follow-up answers and edge cases; Q-15 (branch-vs-branch) and Q-16 (`out_of_stock` visibility) added; summary now 16 questions | The questions stay open until the owner approves; the new edge cases were found during the analysis |
| `architecture-review/REVIEW_REPORT.md` | §7 lists 16 questions and the three recommendations; §8 readiness names D-09…D-11 | Keep the verdict consistent with the decision record |
| `database/DATABASE_RULES.md` | §3.1 visibility predicate now includes `price_valid_until`; §1 currency row cites D-10; region note points to D-11 | Expired offers were absent from the single visibility predicate |
| `backend/BUSINESS_LOGIC.md` | §3 adds the eligibility definition, scope-limited fallback and the Q-15 tie-break | One normative resolution rule, not one per module |
| `database/DATABASE_DESIGN.md`, `database/DATA_DICTIONARY.md` | Q-01/Q-02/Q-03 and currency notes cite D-09…D-11 | Remove stale "pending" wording |
| `README.md`, `AI_CONTEXT.md`, `CHANGELOG.md` | Version 1.2, decision status, changelog entry | Change history and entry point |

### Checks run for this pass

| # | Check | Result |
|---|---|---|
| 24 | No broken relative Markdown links | **Pass** — 0 broken links after the new cross-references |
| 25 | No review decision marked Accepted | **Pass** — D-09…D-11 and all earlier decisions are `Proposed` |
| 26 | Q-01/Q-02/Q-03 cross-references agree | **Pass** — OPEN_QUESTIONS, ARCHITECTURE_DECISIONS, REVIEW_REPORT, DATABASE_DESIGN and BUSINESS_LOGIC name the same decision IDs |
| 27 | One offer-precedence definition | **Pass** — BUSINESS_LOGIC §3 is the only algorithm; DATABASE_RULES and the decision link to it |
| 28 | Currency policy stated once | **Pass** — D-10 defines it; DATABASE_RULES §1, DATA_DICTIONARY and DATABASE_DESIGN cite it |
| 29 | Open-question count is current | **Pass** — AI_CONTEXT and REVIEW_REPORT say 16; the historical 1.1.0 entries keep 14 |
| 30 | No code, migration, dependency or PDF change | **Pass** — documentation only |

### Not verified in this pass

- The precedence rules have no executable tests (no code exists). Acceptance criteria are documented, not run.
- The branch-vs-branch tie-break (Q-15) and `out_of_stock` visibility (Q-16) are recommendations, not approved rules.
- FX, legal retention and the remaining Q-04…Q-14 questions are unchanged.
