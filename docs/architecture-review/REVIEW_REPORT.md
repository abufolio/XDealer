# XDealer — Architecture Review Report

- **Date:** 2026-12-04
- **Scope:** the complete `docs/` documentation set (65 documents) and the original TZ PDF.
- **Review type:** architecture, database, security and search review of documentation only.
- **Result:** the documentation baseline is **not ready** for schema implementation as-is. 4 critical, 8 high,
  11 medium and 3 low findings were identified. All four critical findings have a documented remediation that does
  **not** change any TZ business requirement.

Labels follow the project convention: `[FROM_TZ]`, `[FROM_TASK_BRIEF]`, `[ARCHITECTURE_DECISION]`, `[PROPOSED]`,
`[ASSUMPTION]`, `[OPEN_QUESTION]`, `[DEFERRED]`.

---

## 1. Executive summary

The documentation set is unusually complete for a pre-code project: requirements are traceable to the TZ, the
canonical-product vs. dealer-offer distinction is preserved, MVP boundaries are explicit, and the security model
correctly treats cross-company access as the primary risk.

The problems are not missing pages. They are **contradictions between pages that would become contradictions in the
schema**:

1. The `dealer_offers` uniqueness rule makes branch-specific pricing impossible, although the TZ explicitly allows it
   (`[FROM_TZ §14.4]`).
2. `dealer_id` is used simultaneously for `companies.id` and for the `dealers` profile table, so the ER diagram and
   the data dictionary describe two different schemas.
3. The subscription lifecycle has no state for "requested but not paid"; `pending_payment` is used as a subscription
   status in three documents although it exists only as a payment status.
4. The unit model stores a single `unit` plus a free-standing `units_per_box`, which cannot express "a box of 12 ×
   1.5 L bottles", treats mass and volume as one comparable group, and has no precision or rounding rule.

Each of these is cheap to fix now and expensive after migrations exist. None of them requires a new service, a new
technology or a scope change. The recommended architecture remains: **modular monolith, NestJS + PostgreSQL +
Prisma, PostgreSQL-based search, one shared backend for web and Telegram Mini App**.

Overall readiness after the remediation recorded here: **conditionally ready** — the schema can be implemented once
the P0 decisions in [REMEDIATION_PLAN.md](REMEDIATION_PLAN.md) are accepted; 3 of them are business questions, not
technical ones.

## 2. Review scope and method

### 2.1 Sources inspected

| Source | What was checked |
|---|---|
| `XDealer_Texnik_Topshiriq_TZ.pdf` (23 pages) | Business rules, §5.4 offers, §7 DB, §9 auth, §11 plans, §14.1/14.2/14.4, §15 MVP, §17 NFR |
| `README.md`, `AI_CONTEXT.md`, `PROJECT_OVERVIEW.md`, `DOCUMENTATION_AUDIT.md`, `GLOSSARY.md`, `CHANGELOG.md` | Baseline claims, module counts, labels, decisions |
| `requirements/` (6) | BR/FR/NFR/AC traceability, role matrix, MVP scope |
| `architecture/` (6) | Containers, module boundaries, data flow, Telegram, security |
| `database/` (5) | Tables, columns, constraints, indexes, ER model, relationships |
| `backend/` (6) | Modules, business algorithms, authN/authZ, jobs, errors |
| `api/` (6) | Contracts, conventions, endpoint coverage |
| `integrations/` (5) | Telegram, payments, SMS, storage, maps |
| `frontend/`, `ui-ux/`, `testing/`, `infrastructure/`, `roadmap/`, `decisions/` | Consistency with the above |

### 2.2 Method

1. Extracted the PDF with `pdftotext -layout` and read all 22 sections.
2. For every schema claim, checked the data dictionary, the ER diagram, the rules document and the module
   description for the same fact.
3. For every state (offer, subscription, payment, promotion, verification), reconstructed the state machine from all
   documents that mention it and compared.
4. For every security rule in prose, asked: *which constraint, guard or test enforces it?*
5. For every numeric target, asked: *on what dataset, with what measurement?*
6. Recorded only findings that are visible in the documents, not stylistic preferences.

### 2.3 What this review did not do

- No stakeholder interviews, no production data, no load testing. Search performance numbers below are targets and
  **test protocols**, not measurements.
- No legal review of Uzbek personal-data or advertising law.
- No application code, migrations, dependency changes or configuration changes were made.

## 3. Architecture assessment

| Area | Assessment | Notes |
|---|---|---|
| Business-model fidelity | **Strong** | Product ≠ Offer is preserved everywhere; MVP exclusions are respected. |
| Modular monolith | **Sound** | 27 modules with a declared dependency direction; no microservice creep. |
| Data model | **Weak** | Entity identity is ambiguous (`dealer_id`), uniqueness rules contradict business needs, measurement model is under-specified. |
| Authorization model | **Good with one defect** | Two-layer RBAC + ownership is right; the `X-Company-Id` rule is stated three different ways. |
| Authentication | **Good with gaps** | Token model and rotation are correct; Telegram verification is described but replay/linking/revocation are incomplete. |
| Search | **Directionally right, unverifiable** | PostgreSQL FTS + trigram is the correct MVP choice; normalization, synonyms and measurable acceptance are missing. |
| Billing | **Incomplete** | Payment entity and provider readiness are fine; the subscription state machine is not defined. |
| Telegram | **Correctly scoped** | One backend, one frontend; Mini App is a presentation target, not a second app. |
| Operability | **Adequate** | Jobs have retries/idempotency; observability and retention rules are thin. |
| Documentation quality | **High** | Traceable, labeled, internally linked; the failures are consistency failures, not coverage failures. |

## 4. Findings

Severity meanings:

- **CRITICAL** — would produce a wrong or unimplementable schema, or silently break a TZ requirement.
- **HIGH** — would produce a security hole, an ambiguous contract, or a migration that must be undone.
- **MEDIUM** — produces rework, drift or unverifiable claims during implementation.
- **LOW** — documentation hygiene; no functional impact.

### 4.1 Critical findings

---

#### AR-01 — Offer uniqueness blocks branch-specific pricing

- **Severity:** CRITICAL
- **Affected files:** `database/DATABASE_DESIGN.md` §3 `dealer_offers`, §5; `database/DATA_DICTIONARY.md` §Offers;
  `database/DATABASE_RULES.md` §9; `backend/MODULES.md` §11; `database/ER_DIAGRAM.md`; `docs/decisions/ADR-003`
- **Problem:** `dealer_offers` has a nullable `branch_id` and a global `UNIQUE (dealer_id, product_id, price_type)`.
  With that constraint two branches of one distributor cannot both publish the same product: the second insert
  violates the unique index regardless of `branch_id`.
- **Evidence:**
  - TZ §14.4: "Bitta distribyutorning bir nechta filiallari bo'lishi mumkin … Zarur bo'lsa, filialga bog'langan
    narxlar." — branch-linked prices are explicitly allowed `[FROM_TZ]`.
  - `DATABASE_DESIGN.md`: `branch_id | uuid NULL | Branch-specific price [FROM_TZ §14.4]` together with
    `UNIQUE (dealer_id, product_id, price_type) | One offer per unit type`.
  - `DATA_DICTIONARY.md`: `Unique (dealer_id, product_id, price_type).`
- **Business impact:** a distributor with branches in Namangan, Chust and Pop cannot publish different prices per
  branch — the exact scenario the TZ §14.4 added. Workaround would be registering fake separate companies, which
  breaks subscription and staff semantics.
- **Technical impact:** any index chosen here is hard to change later without downtime; the constraint also makes
  "one offer per dealer/product" and "one offer per branch/product" impossible to express together.
- **Root cause:** the constraint was written for the company-level model and `branch_id` was added afterwards without
  re-deriving uniqueness. PostgreSQL treats `NULL`s as distinct in a normal UNIQUE constraint, so a naive
  `UNIQUE (dealer_id, branch_id, product_id, price_type)` would allow unlimited company-wide duplicates.
- **Recommended solution:** scope uniqueness to the offer's ownership level with **partial unique indexes**:
  - company-wide offer (owned by the dealer company, no branch): unique on `(company_id, product_id)`
    `WHERE branch_id IS NULL AND status <> 'archived'`;
  - branch offer: unique on `(branch_id, product_id)` `WHERE branch_id IS NOT NULL AND status <> 'archived'`;
  - drop `price_type` from the key: one offer per scope and product, with `selling_unit` describing that single
    price. Rationale in [ARCHITECTURE_DECISIONS.md](ARCHITECTURE_DECISIONS.md) D-01.
  - enforce branch ownership with a composite FK `(branch_id, company_id) → company_branches(id, company_id)`.
- **Documentation changes:** DATABASE_DESIGN §3/§5, DATA_DICTIONARY (offers), DATABASE_RULES (new §), ER_DIAGRAM,
  ENTITY_RELATIONSHIPS, MODULES §11, ADR-003, DEALER_ENDPOINTS (offer create/update + branch semantics).
- **Verification criteria:**
  1. Two branches of one company can each hold an offer for the same product (test: insert both, both succeed).
  2. A third offer for the same branch+product is rejected with `OFFER_DUPLICATE`.
  3. A company-wide offer plus branch offers for the same product can coexist; the branch offer takes precedence in
     the branch's region.
  4. Two company-wide offers for the same product are rejected.
  5. A branch_id belonging to another company is rejected by the database, not only by the service.

---

#### AR-02 — `dealer_id` conflates `companies` and `dealers`; a referenced column does not exist

- **Severity:** CRITICAL
- **Affected files:** `database/DATABASE_DESIGN.md`, `database/DATA_DICTIONARY.md`, `database/ER_DIAGRAM.md`,
  `database/DATABASE_RULES.md` §6, `backend/MODULES.md`, `backend/BUSINESS_LOGIC.md`, `api/*.md`
- **Problem:** `dealer_offers.dealer_id`, `promotions.dealer_id`, `contact_events.dealer_id`,
  `import_jobs.dealer_id` and `product_match_requests.dealer_id` are documented as `FK companies(type=dealer)`, but
  the ER diagram draws `DEALERS ||--o{ DEALER_OFFERS` and `DEALERS ||--o{ PRODUCT_MATCH_REQUESTS`, i.e. the profile
  table's own `id`. A FK cannot point at two tables. In addition `DATABASE_RULES.md` §6 requires
  `companies.status = verified AND dealers.status = verified`, but `dealers` has **no** `status` column.
- **Evidence:** `DATABASE_DESIGN.md` ("dealer_id | uuid FK | companies(type=dealer)") vs `ER_DIAGRAM.md`
  ("DEALERS ||--o{ DEALER_OFFERS : publishes") and `dealers(id, company_id unique, responsible_person, …)`.
- **Business impact:** verification and visibility rules cannot be implemented as written; "who owns this offer"
  becomes ambiguous exactly where authorization must be exact.
- **Technical impact:** Prisma cannot model this without picking one target and contradicting a document; every
  company-scoped query in AUTHORIZATION and SECURITY assumes `dealer.company_id`, which does not exist if the FK
  points at `dealers.id`.
- **Root cause:** TZ table names (`dealers`, `dealer_offers`) were copied as entity names without deciding that the
  **tenancy root is the company** and the dealer is a 1:1 profile of it.
- **Recommended solution:** make the company the owner everywhere.
  - `dealer_offers.company_id`, `promotions.company_id`, `product_match_requests.company_id`,
    `import_jobs.company_id` → `companies(id)`; `contact_events.dealer_company_id` (the row also references a store
    actor, so the explicit prefix is kept).
  - `dealers` becomes a pure 1:1 profile (`dealers.company_id UNIQUE`), with **no** status: verification status lives
    on `companies.status`, and dealer-specific visibility derives from `companies.type` + `companies.status`.
  - ER redrawn so `COMPANIES ||--o{ DEALER_OFFERS` and `COMPANIES ||--o| DEALERS`.
  - Every API body field stays `dealerId`-free; the dealer company is resolved from membership.
- **Documentation changes:** all `database/*`, `backend/MODULES.md` §11/13/16/17, `backend/BUSINESS_LOGIC.md` §3/§5,
  `architecture/DATA_FLOW.md` §4, `api/DEALER_ENDPOINTS.md`, `api/PRODUCT_ENDPOINTS.md`, ADR-003, `AI_CONTEXT.md` §9.
- **Verification criteria:**
  1. Every FK in the data dictionary names exactly one target table and that table has the referenced column.
  2. Public visibility is expressible as a single predicate on `companies` (+ offer state); no `dealers.status` is
     referenced anywhere (`grep -r "dealers.status" docs/` returns only the explanation of the change).
  3. An offer created by a member of company A is invisible to a member of company B (IDOR test).
  4. The ER diagram and the data dictionary list the same FK targets for every offers/promotions/contact table.

---

#### AR-03 — Subscription lifecycle is undefined and `pending_payment` is not a subscription state

- **Severity:** CRITICAL
- **Affected files:** `database/DATABASE_DESIGN.md` §3 `subscriptions`/`subscription_payments`,
  `database/DATA_DICTIONARY.md` §Billing, `database/DATABASE_RULES.md` §9/§10,
  `backend/BUSINESS_LOGIC.md` §10, `integrations/PAYMENT_PROVIDERS.md` §2/§6/§8,
  `architecture/DATA_FLOW.md` §7, `api/DEALER_ENDPOINTS.md` §11, `api/ADMIN_ENDPOINTS.md` §8
- **Problem:** the subscription enum is `trial, active, past_due, cancelled, expired`, but three flows write
  `subscription(status=pending_payment)`. No document defines:
  when a subscription row is created, what happens between "dealer clicks Buy" and "admin confirms", how a failed
  renewal behaves, whether `cancelled` means "no renewal" or "terminated now", or how two concurrent purchases are
  prevented.
- **Evidence:** `PAYMENT_PROVIDERS.md` (`API->>DB: subscription(status=pending_payment)`),
  `BUSINESS_LOGIC.md` (`create → status=pending_payment`), `DATA_FLOW.md` §7, `DEALER_ENDPOINTS.md`
  (`creates pending_payment`), vs `DATABASE_RULES.md` §9 enum list which has no such value.
- **Business impact:** a dealer who requests a plan has no representable state; an admin cannot see "awaiting
  payment"; plan limits have no defined moment of application; revenue reporting cannot distinguish "churned" from
  "never activated".
- **Technical impact:** enum mismatch is a migration; without a partial unique index "one active subscription per
  company" is a comment, not a constraint; the payment intent has nowhere to live if the subscription row only
  exists after payment.
- **Root cause:** payment status and subscription status were modelled as one concept in the prose flows, while the
  schema modelled them separately. Nobody wrote the state machine.
- **Recommended solution:** two independent state machines (see [ARCHITECTURE_DECISIONS.md](ARCHITECTURE_DECISIONS.md)
  D-02):
  - `subscriptions.status ∈ {pending_activation, trial, active, past_due, cancelled, expired}`;
    `pending_activation` is the "requested, awaiting payment" state.
  - `subscription_payments.status ∈ {pending, paid, failed, refunded}` — unchanged, and now the single place where
    "pending payment" language lives.
  - subscription created together with a `pending` payment in one transaction;
  - `UNIQUE (company_id) WHERE status IN ('pending_activation','trial','active','past_due')` — one live subscription;
  - grace period after a failed renewal (`past_due`), duration in `system_settings`;
  - `cancelled` = terminated; "do not renew" is `auto_renew = false` + `cancel_at_period_end = true` on an
    `active` subscription.
- **Documentation changes:** DATABASE_DESIGN, DATA_DICTIONARY, DATABASE_RULES §9/§10, BUSINESS_LOGIC §10,
  PAYMENT_PROVIDERS, DATA_FLOW §7, DEALER_ENDPOINTS §11, ADMIN_ENDPOINTS §8, ADR (new D-02).
- **Verification criteria:**
  1. Every document that mentions subscription status uses only the six documented values.
  2. `grep -rn "pending_payment" docs/` finds no `subscriptions.status` claim (only payment-language references and
     the migration note).
  3. State-transition table covers all transitions and the guard for each; no transition to `active` is possible from
     an unverified webhook.
  4. Two concurrent purchases for one company yield one live subscription (partial unique index rejects the second).
  5. Expiry applies limits without deleting data (already required by TZ §11.2).

---

#### AR-04 — Measurement model cannot normalize packaging, and mass/volume are treated as comparable

- **Severity:** CRITICAL
- **Affected files:** `database/DATABASE_DESIGN.md` (`products`, `dealer_offers`), `database/DATA_DICTIONARY.md`,
  `database/DATABASE_RULES.md` §2, `backend/BUSINESS_LOGIC.md` §2, `api/PRODUCT_ENDPOINTS.md` §1,
  `docs/decisions/ADR-003`
- **Problem:** the model has `products.unit` (base unit, including `box`), `products.volume_value` +
  `products.volume_unit` (`l`,`ml`,`g`,`kg`), `products.units_per_box`, and `dealer_offers.price_type` +
  `min_order_unit` + a duplicated `units_per_box`. Four defects follow:
  1. `box` is listed as a base `unit`, but a box is packaging whose content is product-specific.
  2. `units_per_box` can only express "box → pieces"; "box of 12 × 1.5 L bottles" (a volume product sold by box)
     cannot be normalized at all — the exact case for most FMCG beverages.
  3. `DATABASE_RULES.md` §2 groups `kg` and `liter` in one comparable "mass/volume" dimension, while a later line
     says never mix mass and volume. The rule contradicts itself, and the `comparable()` pseudocode in
     BUSINESS_LOGIC treats `dimension(kg)=mass`, `dimension(liter)=volume` (correct) — so the documents disagree.
  4. No precision or rounding rule exists for normalized prices; `price / units_per_box` on `DECIMAL(14,2)` produces
     more decimals than 2, and comparison ordering depends on the rounding choice.
- **Evidence:** `DATABASE_RULES.md` §2 base-unit table (box factor = `units_per_box`, dimension "count") and
  comparison rule 1 ("count (piece/box) or mass/volume (kg/liter)"); `products.unit` enum `piece, box, kg, liter`;
  `BUSINESS_LOGIC.md` `normalized_price()` returns `price / units_per_box` with no rounding.
- **Business impact:** "cheapest per unit" can be wrong or impossible for beverages, cooking oil, and any multi-pack.
  A wrong lowest price on the store-facing screen is the platform's core value proposition failing.
- **Technical impact:** `units_per_box` is copied onto offers as a "snapshot", creating two sources of truth that
  drift when a dealer edits the product; the comparison service cannot be implemented unambiguously from these docs.
- **Root cause:** the unit model was derived from the TZ field list ("Narx turi: dona/quti/kg/litr", "Qutidagi
  mahsulotlar soni") without separating *dimension*, *unit* and *packaging*, and without asking what is inside the
  box.
- **Recommended solution (see D-03):**
  - three dimensions: `count`, `mass`, `volume`; base units `piece`, `gram`, `milliliter` (`numeric(12,3)` quantities);
  - `products`: `dimension`, `base_unit`, `base_quantity` (e.g. 1500 ml, 500 g, 1 piece) — remove the redundant
    `unit`/`volume_value`/`volume_unit` triple and `units_per_box`;
  - `dealer_offers`: `selling_unit ∈ {piece, gram, kilogram, milliliter, liter, box}` plus
    `pack_quantity numeric(12,3) NULL` = base units contained in one selling unit (required iff `selling_unit='box'`);
  - current proposed normalization (D-03 remains Proposed): `q_base = pack_quantity` for `box`, `products.base_quantity`
    for `piece`, `1` for `gram`/`milliliter`, and `1000` for `kilogram`/`liter`; convert by dimension to comparison
    units (`piece`, `kilogram`, `liter`) and compute `ROUND_HALF_UP(price / quantity_in_comparison_units, 6)` as
    `NUMERIC(20,6)`. `pack_quantity` is already the total base quantity in a box; never multiply it by
    `products.base_quantity`. The normalized value is computed, never stored;
  - a comparison group is a **product**; offers of different products are never normalized against each other, so
    cross-dimension comparison is structurally impossible;
  - rounding: compare at 6 dp, display at 2 dp half-up; `pack_quantity > 0` CHECK.
- **Documentation changes:** DATABASE_DESIGN, DATA_DICTIONARY, DATABASE_RULES §2, BUSINESS_LOGIC §2/§3,
  PRODUCT_ENDPOINTS (offer payload + normalized price), ADR-003, new ADR entry D-03, GLOSSARY.
- **Verification criteria:**
  1. Beverage case computes correctly: 1 box = 12 × 1.5 L = 18 L at 240 000 UZS → 13 333.33 UZS/L; a competing
     1.5 L offer at 21 000 UZS → 14 000 UZS/L ranks higher (more expensive).
  2. A mass product and a volume product are never placed in one comparison list (test asserts grouping by product).
  3. `selling_unit='box'` without `pack_quantity` is rejected; `pack_quantity <= 0` is rejected.
  4. Ordering is stable across 1 000 comparisons with 3 dp quantities (no floating point anywhere in the path).
  5. Changing the product's packaging does not silently change historical offers (documented snapshot rule).

### 4.2 High findings

---

#### AR-05 — Company context is specified three contradictory ways (`X-Company-Id`)

- **Severity:** HIGH
- **Affected files:** `backend/AUTHORIZATION.md` §3, `api/API_CONVENTIONS.md` §3, `architecture/SECURITY_ARCHITECTURE.md`
  §4, `requirements/USER_ROLES_AND_PERMISSIONS.md` §5
- **Problem:** SECURITY says "No endpoint accepts `companyId` from the client for scoped data"; AUTHORIZATION says
  `X-Company-Id` may be sent if the user is a member; API_CONVENTIONS documents it as *the* company-context
  mechanism. A developer implementing the third document violates the second.
- **Evidence:** the three quoted sentences above.
- **Business impact:** none directly; indirectly it is the rule that prevents cross-tenant access, so ambiguity here
  is the highest-value ambiguity to remove.
- **Technical impact:** an implementer may treat the header as authoritative, which is a textbook IDOR.
- **Root cause:** "the user may belong to several companies" (`[FROM_TZ §3.1]`) forces a *selection* mechanism, and
  selection was confused with *authorization source*.
- **Recommended solution:** `X-Company-Id` is a **selector only**. It must match a `company_members` row for the
  authenticated user; it is never used to build a query without that check; absence of the header means "resolve the
  user's single membership, else 400 `COMPANY_CONTEXT_REQUIRED`". Wording unified across all four documents, with one
  authoritative definition in AUTHORIZATION and links from the others.
- **Verification criteria:** one normative paragraph exists; the other documents link to it instead of restating it;
  IDOR test sends a foreign company id in the header and expects `404/403`.

---

#### AR-06 — Telegram `initData` handling: ambiguous field, incomplete replay and revocation rules

- **Severity:** HIGH
- **Affected files:** `database/DATABASE_DESIGN.md` (`user_sessions.telegram_init`), `database/DATA_DICTIONARY.md`,
  `backend/MODULES.md` §26, `backend/AUTHENTICATION.md` §6, `architecture/TELEGRAM_ARCHITECTURE.md` §3/§7,
  `architecture/SECURITY_ARCHITECTURE.md` §2, `api/AUTH_ENDPOINTS.md` §4/§5, `infrastructure/ENVIRONMENT_VARIABLES.md`
- **Problem:** `user_sessions.telegram_init boolean` is named like a stored payload, and MODULES says TelegramModule
  "may write user_sessions.telegram_init", so it reads as if authentication data is persisted. Replay protection is
  described only as "auth_date freshness"; there is no statement that a captured `initData` cannot be replayed inside
  that window, no binding between the Telegram user and the session, no revocation on unlink, and no rule for
  `auth_date` in the future.
- **Evidence:** `DATA_DICTIONARY.md` (`telegram_init boolean`), `MODULES.md` §26, `AUTH_ENDPOINTS.md`
  (`DELETE /users/me/telegram/link` — "sessions from Mini App remain valid until expiry `[PROPOSED]`").
- **Business impact:** account takeover via a leaked `initData` string within the freshness window; unlink does not
  actually unlink.
- **Technical impact:** boolean field cannot express how the session was authenticated; no audit trail of Telegram
  authentication.
- **Root cause:** the field was added to remember "was this session a Mini App session" and was named after the
  protocol artifact.
- **Recommended solution:** never persist raw `initData`; replace the boolean with
  `user_sessions.auth_method ∈ {otp, password, telegram}` (plus `created_at/expires_at/revoked_at`); document the
  exact HMAC algorithm (`secret = HMAC_SHA256("WebAppData", bot_token)`, data-check-string sorted by key, hex HMAC,
  constant-time compare), the freshness window (`TELEGRAM_INITDATA_MAX_AGE_SECONDS=300`, reject future timestamps
  beyond 60 s), a Redis replay cache keyed by the payload hash for the freshness window, and revocation of all
  `auth_method='telegram'` sessions on unlink/block.
- **Verification criteria:** `grep -rn "telegram_init" docs/` returns only the migration note; the replay test
  (same payload twice) fails the second time; unlink terminates Mini App sessions; no log statement includes
  `initData`.

---

#### AR-07 — Search architecture has no normalization, no synonym/alias storage and no measurable acceptance

- **Severity:** HIGH
- **Affected files:** `decisions/ADR-005-SEARCH-STRATEGY.md`, `database/DATABASE_DESIGN.md` §4,
  `backend/BUSINESS_LOGIC.md` §1/§6, `api/PRODUCT_ENDPOINTS.md` §2, `requirements/NON_FUNCTIONAL_REQUIREMENTS.md`,
  `testing/QUALITY_GATES.md`, `testing/TEST_CASES.md`
- **Problem:** the TZ requires search by synonyms, Uzbek/Russian/Latin names and typo tolerance (`[FROM_TZ §4.2]`).
  The design promises `pg_trgm` + FTS, but:
  - there is no table for synonyms or aliases (only a `[PROPOSED]` mention in a risk row);
  - Cyrillic↔Latin mapping is "must be handled in the application" with no artifact;
  - there is no stored normalized name, so trigram indexes index the raw name;
  - barcode search has no normalization rule (leading zeros, EAN-13 vs UPC-A);
  - "300–500 ms" is repeated as an acceptance criterion without a dataset, concurrency or measurement method,
    and `QUALITY_GATES` turns it into "p95 ≤ 500 ms at agreed load" where "agreed" is never defined.
- **Evidence:** ADR-005 "Consequences" and "Risks"; `PRODUCT_ENDPOINTS.md` `/search`; `QUALITY_GATES.md` row
  "Search p95"; `NON_FUNCTIONAL_REQUIREMENTS.md` NFR-002.
- **Business impact:** a store typing "Кока кола" or "koka kola" finds nothing, which is the primary user journey.
- **Technical impact:** relevance cannot be improved without a re-index; the performance target cannot be declared
  met or failed.
- **Root cause:** the TZ's "intiylish" (target) was copied as a requirement, and the linguistic work was deferred to
  "the application" without a schema.
- **Recommended solution:** see [SEARCH_ARCHITECTURE_REVIEW.md](SEARCH_ARCHITECTURE_REVIEW.md) — add
  `product_search_terms` (aliases/synonyms with weight and source), `search_synonyms`, stored normalized columns,
  `simple` FTS configuration for Uzbek, explicit transliteration table, barcode normalization, and a defined
  benchmark dataset + protocol with separate cold/warm targets.
- **Verification criteria:** the 14-case linguistic test corpus in the search review passes; benchmark is reproducible
  from a documented script and dataset; no document claims a latency that the benchmark did not measure.

---

#### AR-08 — `user_permissions` is referenced but does not exist

- **Severity:** HIGH
- **Affected files:** `requirements/USER_ROLES_AND_PERMISSIONS.md` §3, `database/DATABASE_DESIGN.md`,
  `database/DATA_DICTIONARY.md`
- **Problem:** the role matrix note says "models a per-user grant (`user_permissions`)", and TZ §3.1 requires that a
  moderator may change plans *if explicitly granted*. No such table exists in the schema, and no permission override
  model exists.
- **Evidence:** `USER_ROLES_AND_PERMISSIONS.md` §3 last paragraph; the table list in `DATABASE_DESIGN.md` §2.
- **Business impact:** the one TZ rule that needs a per-user exception cannot be implemented.
- **Technical impact:** adding an override table later changes every permission resolution path.
- **Root cause:** an assumption was written into the permission narrative but not into the data model.
- **Recommended solution:** add `user_permissions(id, user_id, permission_id, company_id NULL, granted_by,
  expires_at NULL, reason, created_at)` with unique `(user_id, permission_id, company_id)` and a documented
  resolution order: user override (grant) → role permissions → deny. Overrides are audit-logged and must not be able
  to grant platform-admin permissions to a company role. `[PROPOSED]`
- **Verification criteria:** resolution order documented in one place; a moderator with an explicit
  `plan:manage` grant can change a plan and the action is audited; a company role cannot self-grant a platform
  permission.

---

#### AR-09 — `dealer_service_regions` and `offer_regions` overlap with no invariant

- **Severity:** HIGH
- **Affected files:** `database/DATABASE_DESIGN.md`, `database/DATA_DICTIONARY.md`,
  `backend/BUSINESS_LOGIC.md` §11, `api/DEALER_ENDPOINTS.md` §10
- **Problem:** two region tables describe "where the dealer serves": `dealer_service_regions` (dealer profile) and
  `offer_regions` (per offer). No document says whether offer regions must be a subset of service regions, which one
  the store's region filter uses, or what happens when a dealer shrinks its service regions after publishing offers.
- **Evidence:** both tables in `DATABASE_DESIGN.md`; `BUSINESS_LOGIC.md` §11 only validates promotion region against
  service regions; `PRODUCT_ENDPOINTS.md` filters by `regionId` without stating the source.
- **Business impact:** a store in Pop may see offers from a dealer that no longer serves Pop; or the opposite — a
  dealer's offer is invisible because its service-region row was edited.
- **Technical impact:** the search query joins one of the two; choosing wrong silently changes results; the
  freshness/visibility predicate becomes fragile.
- **Root cause:** TZ §5.7 (dealer service areas) and §5.4 (offer delivery areas) were both modelled literally without
  a relationship.
- **Recommended solution:** `dealer_service_regions` is the **allowed envelope**; `offer_regions` is the **effective
  set** and must be a subset at write time and re-validated when the envelope shrinks (affected offers are flagged
  `update_recommended` with reason `region_outside_service_area`, not silently hidden). Public visibility uses
  `offer_regions`; the dealer grid shows both. Documented as one invariant in DATABASE_RULES. `[ARCHITECTURE_DECISION]`
- **Verification criteria:** creating an offer region outside the envelope returns `OFFER_REGION_NOT_SERVED`;
  shrinking the envelope flags affected offers; the store search predicate references exactly one of the tables and
  the document says which.

---

#### AR-10 — Barcode uniqueness and merge conflicts are under-specified

- **Severity:** HIGH
- **Affected files:** `database/DATABASE_DESIGN.md` §3/§5, `database/DATABASE_RULES.md` §5, `DATABASE_RULES` §11,
  `backend/BUSINESS_LOGIC.md` §1, `api/ADMIN_ENDPOINTS.md` §3
- **Problem:** `product_barcodes.barcode` is globally unique (correct), and multiple barcodes per product are
  allowed (correct, and required by FMCG reality). But the merge algorithm ("moves barcodes") does not say what
  happens when the source and target share a barcode, or when a barcode belongs to an archived product, or how a
  dealer's request that reuses another product's barcode is answered.
- **Evidence:** `DATABASE_RULES.md` §5 "Merging products … re-point offers, price history references, barcodes";
  `ENTITY_RELATIONSHIPS.md` §9 "merging products moves barcodes and removes conflicts explicitly".
- **Business impact:** a merge can fail at the unique index inside a transaction, leaving a moderator with an opaque
  500, or duplicate barcodes can be propagated to two products.
- **Technical impact:** the merge must be idempotent and deterministic; "removes conflicts explicitly" is not an
  algorithm.
- **Root cause:** uniqueness was specified at the column, not at the operation level.
- **Recommended solution:** define the merge pre-check: (1) compute the symmetric difference of barcodes; (2) a
  barcode present on both is re-pointed to the target and the source row is deleted (no data loss: the barcode now
  resolves to the surviving product); (3) a barcode present only on the source moves; (4) any barcode present on a
  *third* product aborts the merge with `PRODUCT_MERGE_CONFLICT` and a diff. All in one transaction, `SERIALIZABLE`
  or an advisory lock on the barcode set. `[ARCHITECTURE_DECISION]`
- **Verification criteria:** merge with 1 shared + 1 unique barcode succeeds; the shared barcode resolves to the
  target; a merge that would create a duplicate aborts and changes nothing; concurrent merge attempts on the same
  products cannot interleave.

---

#### AR-11 — Offer state is duplicated (`status` vs `freshness`) with divergent vocabularies

- **Severity:** HIGH
- **Affected files:** `database/DATABASE_DESIGN.md`, `database/DATA_DICTIONARY.md`, `database/DATABASE_RULES.md`
  §3/§9, `backend/BUSINESS_LOGIC.md` §4, `backend/MODULES.md` §12
- **Problem:** `dealer_offers` has both `status ∈ {active, stale, archived}` and
  `freshness ∈ {fresh, update_recommended, stale, excluded}`. `stale` exists in both. The freshness cron in
  BACKGROUND_JOBS updates only `freshness`, while `status` is documented as `active/stale/archived`, leaving two
  sources of truth that can disagree (`status='active', freshness='excluded'`).
- **Evidence:** `DATABASE_RULES.md` §3 "`freshness` is derived from `last_price_updated_at`"; §9 lists both enums;
  `BACKGROUND_JOBS.md` §3 updates only `freshness`.
- **Business impact:** an offer excluded from search may still be counted as an active offer against plan limits, and
  the dealer dashboard may show it as active.
- **Technical impact:** every visibility predicate must consult both columns; index design becomes ambiguous.
- **Root cause:** lifecycle state and price age were modelled as two enums on the same row without assigning one of
  them to the lifecycle.
- **Recommended solution:** `status ∈ {active, archived}` only (lifecycle: published or withdrawn);
  `freshness ∈ {fresh, update_recommended, stale, excluded}` is the derived price-health state; `archived` is
  terminal. Public visibility = `status='active' AND freshness<>'excluded' AND company verified`. Plan limits count
  `status='active'` (archived offers are not consumption). Documented as invariants. `[ARCHITECTURE_DECISION]`
- **Verification criteria:** no document lists `stale` inside `status`; a single visibility predicate appears in one
  place and is referenced by others; plan-limit counting and search agree on the definition of "active offer".

---

#### AR-12 — Soft delete applied globally, including to tables where it is wrong

- **Severity:** HIGH
- **Affected files:** `database/DATA_DICTIONARY.md` (conventions line), `database/DATABASE_RULES.md` §8,
  `database/DATABASE_DESIGN.md` §1
- **Problem:** the data dictionary says "`deleted_at` for soft delete" as a blanket convention, and
  `DATABASE_DESIGN` §1 lists "Soft delete for important records" `[FROM_TZ §7.2]`. The rules table then lists only 7
  entities. Historical/append-only tables (`offer_price_history`, `audit_logs`, `searches`, `contact_events`,
  `import_job_errors`) must not be soft-deletable, and `deleted_at` on them invites accidental filtering bugs.
- **Evidence:** `DATA_DICTIONARY.md` line 3; `database/DATABASE_RULES.md` §8 table.
- **Business impact:** an audit or price-history row disappearing would violate TZ §7.2 and §14.2.
- **Technical impact:** a naive Prisma middleware that filters `deleted_at IS NULL` everywhere would silently drop
  history rows from analytics.
- **Root cause:** a convention was stated as universal and exceptions were listed in a different document.
- **Recommended solution:** per-table deletion policy table (not a global convention): `none` for append-only,
  `status` for lifecycle-bearing entities, `deleted_at` only where a hidden row must remain queryable
  (`users`, `companies`, `products`, `dealer_offers`). Mixed approach documented: `status` is the primary mechanism,
  `deleted_at` is secondary.
- **Verification criteria:** the data dictionary's conventions paragraph no longer promises `deleted_at` everywhere;
  each table has an explicit policy; no history table has `deleted_at`.

### 4.3 Medium findings

| ID | Finding | Affected files | Root cause | Resolution |
|---|---|---|---|---|
| AR-13 | Money rules are correct on storage but silent on derived values: `normalized_price` divides money, currency is free-form `char(3)`, and no rule says what happens if a row's currency differs from the plan's. | `DATABASE_RULES.md` §1, `ADR-003` | Precision was specified per column, not per computation | Compare at 6 dp, display 2 dp half-up; `CHECK (currency ~ '^[A-Z]{3}$')`; MVP `CHECK (currency='UZS')` on offers/payments `[PROPOSED]`; document "no FX, ever, in MVP" |
| AR-14 | `plans.limits jsonb` has an example but no schema, and limit enforcement is a count-then-insert race (two concurrent imports can exceed the product cap). | `DATABASE_DESIGN.md` `plans`, `BUSINESS_LOGIC.md` §9 | JSON chosen for flexibility, validation deferred | Document the exact `limits` shape + validator; enforce inside a transaction with a row lock on the subscription; add usage counters as `[PROPOSED]` if profiling shows contention |
| AR-15 | Module/document mismatches: README says "25 NestJS modules", MODULES has 27; SYSTEM_ARCHITECTURE lists a `Search` module that does not exist and assigns favorites to "Store Profile". | `README.md`, `AI_CONTEXT.md`, `architecture/SYSTEM_ARCHITECTURE.md`, `backend/MODULES.md` | Documents written in parallel | Correct counts and module list; decide Search lives inside ProductsModule (documented) |
| AR-16 | Audit `before`/`after` JSONB has no redaction rule; `searches` has no retention rule although TZ §17.3 requires a privacy policy. | `DATABASE_DESIGN.md` `audit_logs`, `SECURITY_ARCHITECTURE.md` §9/§10 | Security prose without a field list | Define a redaction list (phone, email, tokens, `initData`, password hash); retention `[OPEN_QUESTION]` with a proposed default (searches 180 d, contact events 24 m) |
| AR-17 | `notifications.payload jsonb` and `type varchar(60)` are untyped; channel preference storage is implied but not modelled. | `DATABASE_DESIGN.md`, `MODULES.md` §18 | Extensibility | Document a `type` catalogue and per-type payload shape; add `notification_preferences` `[PROPOSED]` |
| AR-18 | Historical finding: promotions referenced `product_id` and duplicated prices without requiring an offer link or validating against current offer price. | `DATABASE_DESIGN.md` `promotions`, `BUSINESS_LOGIC.md` §11 | TZ §5.6 described promotions as a separate module | Original proposal was `offer_id` plus price revalidation `[PROPOSED]`; it is not Accepted. Current Model A/Model B alternatives and unresolved target/price-change decisions are documented in `DATA_DICTIONARY.md` promotions. |
| AR-19 | Missing constraints/indexes for the new rules: partial unique indexes for offers and subscriptions, keyset pagination index for search, composite index `(company_id, status, freshness)`, `CHECK (price_valid_until >= created_at::date)`. | `DATABASE_DESIGN.md` §4/§5 | Index list written before rules were finalized | Added in the remediation (see [DATABASE_REVIEW.md](DATABASE_REVIEW.md) §6) |
| AR-20 | API contract gaps: `GET /products` returns `lowestPrice` without a dimension or comparison basis; `POST /dealer/import/jobs/:id/confirm` has no idempotency requirement; `POST /dealer/subscription` returns 201 while creating a request that is not yet an entitlement. | `api/PRODUCT_ENDPOINTS.md`, `api/DEALER_ENDPOINTS.md` | Contracts written before the state machines | Add `comparisonBasis` (`per piece`/`per kg`/`per L`) and `dimension`; require `Idempotency-Key` on confirm; return `202` + `pending_activation` semantics |
| AR-21 | `documents/README` module count, "25", and `DOCUMENTATION_AUDIT` "58→65" claims are now stale after this review adds 8 documents. | `README.md`, `DOCUMENTATION_AUDIT.md`, `AI_CONTEXT.md` | Counts copied manually | Update counts and add the new directory to the maps |
| AR-22 | Phantom table `dealer_staff_invites` appears in the table-group list but is never defined; `cities` is defined and unused by any flow. | `DATABASE_DESIGN.md` §2 | Table list invented during design | Remove the phantom table (staff invite is an OTP/`company_members.status` flow) or define it; document `cities` as optional/`[DEFERRED]` |
| AR-23 | `recently_viewed` is "pruned to the last N per user" with N undefined. | `DATA_DICTIONARY.md` | Placeholder | N = 20 via `system_settings` `[PROPOSED]` |

### 4.4 Low findings

| ID | Finding |
|---|---|
| AR-24 | Terminology drift: `trial` vs `trialing`, "dealer id" vs "dealer company id", "price type" vs "selling unit", `stale` used for both lifecycle and freshness. |
| AR-25 | `GLOSSARY.md` defines "Full-text search" as "PostgreSQL FTS + `pg_trgm`" — a technology choice presented as a definition. |
| AR-26 | Some tables have `updated_at` while others (`company_branches`, `product_barcodes`, `offer_price_history`) logically need it or explicitly must not; the convention is not applied deliberately. |

## 5. Risk classification

| Risk | Likelihood | Impact | Exposure | Findings |
|---|---|---|---|---|
| Wrong price comparison shown to stores | High if built as documented | Very high (core value) | Critical | AR-04, AR-13 |
| Branch pricing impossible / schema rework | Certain if built as documented | High | Critical | AR-01 |
| Cross-tenant data leak via company context | Medium | Very high | Critical | AR-05 |
| Telegram account takeover / replay | Medium | High | High | AR-06 |
| Subscription/revenue logic broken | High | High | High | AR-03 |
| Schema cannot represent verification | Certain | Medium | Critical | AR-02 |
| Search unusable for Cyrillic/Uzbek users | High | High | High | AR-07 |
| Merge corrupts barcodes | Low | High | High | AR-10 |
| Duplicate/divergent offer state | Medium | Medium | High | AR-11 |
| Analytics losing history rows | Medium | Medium | High | AR-12 |
| Unverifiable performance claims | Certain | Medium | Medium | AR-07, AR-19 |
| Documentation drift after code starts | High | Medium | Medium | AR-15, AR-21, AR-24 |

## 6. Recommended remediation

Ordering is by dependency, not only by severity — for example AR-02 must be fixed before AR-01's indexes can be
written, because the column name changes.

1. **Entity identity (AR-02)** — rename to company ownership, remove `dealers.status`, redraw ER.
2. **Offer uniqueness (AR-01)** — partial unique indexes + composite branch FK.
3. **Offer lifecycle (AR-11)** — collapse `status`, keep derived `freshness`.
4. **Measurement (AR-04)** — dimension/unit/packaging model, precision rules.
5. **Subscription and payment (AR-03)** — two state machines, one-live-subscription constraint.
6. **Company context (AR-05)** — one authoritative definition.
7. **Telegram (AR-06)** — `auth_method`, verified-transient `initData`, replay cache, revocation.
8. **Search (AR-07)** — aliases/synonyms schema, normalization, benchmark.
9. **Regions (AR-09), barcodes (AR-10), permissions (AR-08)**.
10. **Medium/low** — money checks, limits, counts, retention, contract fields.

Full task breakdown with acceptance criteria: [REMEDIATION_PLAN.md](REMEDIATION_PLAN.md).

## 7. Remaining open questions

See [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md) — 16 questions, of which 3 block schema implementation:

- branch-level pricing mandatory or optional per dealer (it changes the default resolution rule) — Q-01;
- multi-currency in MVP or UZS-only — Q-02;
- whether a dealer may publish both a company-wide and branch offers, and which wins in the overlap region — Q-03.

The P0 analysis is recorded in [ARCHITECTURE_DECISIONS.md](ARCHITECTURE_DECISIONS.md): **D-09** recommends optional
(hybrid) branch pricing, **D-10** recommends UZS-only with the `currency` column retained, and **D-11** recommends
"most specific eligible offer wins" with a scope-limited company-wide fallback. All three are **Proposed**, not
Accepted. The analysis also opened **Q-15** (branch-vs-branch tie-break) and **Q-16** (`out_of_stock` visibility);
neither blocks the schema.

## 8. Overall architecture readiness

| Dimension | Before review | After remediation |
|---|---|---|
| Business requirement fidelity | Ready | Ready |
| Entity identity | Not ready | Ready |
| Constraints and indexes | Not ready | Ready (pending acceptance of D-09…D-11) |
| Measurement and financial precision | Not ready | Ready |
| Subscription lifecycle | Not ready | Ready |
| Authorization model | Ready with contradiction | Ready |
| Telegram security | Partial | Ready with documented test cases |
| Search | Not verifiable | Ready with benchmark protocol |
| Operability/observability | Adequate | Adequate |

**Verdict:** the architecture is coherent and implementable by one developer with AI assistance **after** the P0
items in the remediation plan are resolved. It is not production-ready, and should not be described as such: no
code, no migrations and no measurements exist yet. The documentation baseline is now a specification that can be
implemented without guessing, except for the three business decisions explicitly listed as open. Those three now
have documented recommendations (D-09…D-11) with acceptance criteria; the remaining precondition is the project
owner's explicit approval, which no agent may give on the owner's behalf.
