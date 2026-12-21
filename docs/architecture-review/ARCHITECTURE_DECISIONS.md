# Architecture Decisions (Review)

Decisions reached during the architecture review. They are recorded here **before** being promoted into
`docs/decisions/` ADRs, so that the review history is preserved even if a decision is later rejected.

Status vocabulary:

- **Proposed** — recommended by this review, awaiting project-owner approval. It may be implemented in the
  documentation, but not treated as settled.
- **Accepted** — approved explicitly by the project owner. **None of these decisions is Accepted yet.**
- **Rejected** — considered and not adopted.
- **Superseded** — replaced by a later decision.

Rule for future work: no decision may be marked Accepted by an agent. Only the project owner can do that, and the
change must be recorded in [REVIEW_CHANGELOG.md](REVIEW_CHANGELOG.md).

---

## D-01 — Offer ownership and uniqueness

- **Status:** Proposed
- **Related findings:** AR-01, AR-02
- **Affected documents:** `database/DATABASE_DESIGN.md`, `database/DATABASE_RULES.md`, `database/DATA_DICTIONARY.md`,
  `database/ER_DIAGRAM.md`, `docs/decisions/ADR-003`

### Context

The TZ separates a canonical product from dealer offers `[FROM_TZ intro, §5.4]` and allows a distributor to have
several branches with "branch-linked prices if necessary" `[FROM_TZ §14.4]`. The documented schema had
`branch_id` nullable and a global `UNIQUE (dealer_id, product_id, price_type)`.

### Problem

Which entity owns an offer, and what exactly must be unique?

### Options considered

1. **Company-owned offers only; branches are display metadata.** Simplest, but loses the TZ §14.4 capability and
   cannot represent a distributor with genuinely different branch prices.
2. **Branch-owned offers only; every offer must have a branch.** Forces every dealer to create a branch, and makes
   the common one-location dealer awkward. Also breaks existing "dealer offer" language in the TZ.
3. **Company-owned offers, optional branch scope, two partial unique indexes (chosen).** A company-wide offer has
   `branch_id IS NULL`; a branch offer has `branch_id` set. Uniqueness is enforced per scope.
4. **Allow multiple offers per product per dealer differentiated by `price_type`.** Rejected: the same dealer would
   appear twice in "3 dealers sell this", lowest price becomes ambiguous, and the two prices can contradict.

### Decision

Option 3, with:

- `company_id` as the owner FK (see AR-02), `branch_id` nullable;
- partial unique index `(company_id, product_id) WHERE branch_id IS NULL AND status <> 'archived'`;
- partial unique index `(branch_id, product_id) WHERE branch_id IS NOT NULL AND status <> 'archived'`;
- composite FK `(branch_id, company_id) → company_branches(id, company_id)`;
- `price_type` renamed `selling_unit` and removed from the key: one offer per scope and product.

### Reasoning

- It satisfies both TZ statements without forcing a branch on small dealers.
- Partial indexes are the only way to express "one per company scope" and "one per branch scope" simultaneously in
  PostgreSQL, because `NULL` is distinct in a plain unique constraint.
- Removing `price_type` from the key removes a class of inconsistent data rather than adding a rule to police it.

### Consequences

**Positive:** branch pricing works; duplicates are impossible per scope; the dealer count is exact; "lowest price" is
deterministic.

**Negative:** a dealer cannot publish a piece price and a box price for the same product as two offers. If that need
appears, the model becomes `offer` (container) + `offer_price_tiers` — a later, additive migration.

**Operational:** index churn when archiving (partial index predicate includes `status`). Acceptable at this volume.

### Open dependency

Q-01 and Q-03 in [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md): whether branch pricing is mandatory, and which offer wins when
a company-wide and a branch offer both cover a region. The decision above stands either way; only the default
resolution rule depends on the answer, and that rule is recorded in D-11.

---

## D-02 — Subscription and payment are two state machines

- **Status:** Proposed
- **Related findings:** AR-03, AR-21
- **Affected documents:** `database/DATABASE_DESIGN.md`, `database/DATABASE_RULES.md`,
  `integrations/PAYMENT_PROVIDERS.md`, `backend/BUSINESS_LOGIC.md`, `architecture/DATA_FLOW.md`,
  `api/DEALER_ENDPOINTS.md`, `api/ADMIN_ENDPOINTS.md`

### Context

The subscription enum (`trial, active, past_due, cancelled, expired`) has no state for "the dealer asked for a plan and
is expected to pay", while three flows wrote `subscription.status='pending_payment'`.

### Problem

Where does "awaiting payment" live, and what are the legal transitions?

### Options considered

1. **Add `pending_payment` to `subscriptions.status`.** Minimal change, but keeps payment vocabulary inside the
   subscription, so a failed payment and an expired subscription can never be distinguished cleanly.
2. **No subscription row until payment succeeds.** The intent has nowhere to live: `subscription_payments` requires a
   subscription, and the admin has nothing to confirm.
3. **`pending_activation` on the subscription + `pending` on the payment, created together (chosen).**

### Decision

Option 3.

```
Subscription:  pending_activation → active → past_due → expired
                      │               │
                      ├→ trial ───────┤
                      ├→ cancelled    └→ cancelled
Payment:       pending → paid | failed | refunded
```

| Transition | Trigger | Guard |
|---|---|---|
| `[*] → pending_activation` | Dealer selects a paid plan | No live subscription for the company |
| `pending_activation → active` | Payment `paid` confirmed (manual or webhook) | Payment belongs to this subscription; amount ≥ plan price |
| `pending_activation → trial` | Dealer starts a trial / Free plan | Trial not already used (`[OPEN_QUESTION]` Q-08) |
| `pending_activation → cancelled` | Dealer abandons, or intent expires (72 h) | — |
| `trial → active` | First payment | — |
| `trial → expired` | Trial end, no payment | — |
| `active → past_due` | Renewal charge fails | Grace period starts (`billing.grace_days`, default 7) |
| `past_due → active` | Payment succeeds within grace | — |
| `past_due → expired` | Grace ends unpaid | Limits applied, data retained `[FROM_TZ §11.2]` |
| `active → cancelled` | Dealer/admin terminates immediately | Audit |
| `* → expired` | Period end with `auto_renew=false` | — |

Rules:

- `auto_renew=false` + `cancel_at_period_end=true` means "do not renew", **not** `cancelled`. `cancelled` means the
  subscription was terminated.
- `past_due` retains entitlements for the grace period (documented, because otherwise a card hiccup silently stops a
  dealer's catalog).
- One live subscription per company via a partial unique index over
  `('pending_activation','trial','active','past_due')`.
- Payment vocabulary lives only in `subscription_payments.status`.

### Consequences

**Positive:** every state is representable; revenue reporting can separate "never activated" from "churned"; the
admin queue has a real "awaiting payment" list.

**Negative:** one extra enum value and a 72-hour cleanup job.

---

## D-03 — Measurement: dimension, base unit, packaging

- **Status:** Proposed
- **Related findings:** AR-04, AR-13
- **Affected documents:** `database/DATABASE_RULES.md` §2, `database/DATABASE_DESIGN.md`,
  `database/DATA_DICTIONARY.md`, `backend/BUSINESS_LOGIC.md` §2, `api/PRODUCT_ENDPOINTS.md`, `docs/decisions/ADR-003`

### Context

The TZ requires price comparison by piece/box/kg/liter `[FROM_TZ §5.4, §4.5]`. The documented model used one `unit`
field plus `units_per_box`.

### Problem

How can offers be compared without ever comparing incompatible quantities, and without assuming every box holds the
same number of items?

### Options considered

1. **Keep `units_per_box` only.** Cannot express a box of 12 × 1.5 L bottles, which is the dominant beverage case.
2. **Store a normalized price on the offer.** Fast, but the normalized value becomes a second source of truth that
   goes stale when the product's packaging changes.
3. **Dimension + base unit + product base quantity + offer pack quantity, normalize at read time (proposed recommendation).**

### Decision

Proposed recommendation: Option 3. **D-03 remains Proposed; owner approval is pending.**

```
dimension: count | mass | volume
base unit: piece | gram | milliliter
product:   dimension, base_unit, base_quantity   (1500 ml, 500 g, 1 piece)
offer:     selling_unit ∈ {piece, gram, kilogram, milliliter, liter, box},
           pack_quantity = base units per selling unit (required iff selling_unit = 'box')
q_base = pack_quantity                         when selling_unit = box
       = product.base_quantity                 when selling_unit = piece
       = 1                                     when selling_unit = gram or milliliter
       = 1000                                  when selling_unit = kilogram or liter
normalized_price = ROUND_HALF_UP(price / quantity_in_comparison_units(q_base, dimension), 6)
comparison = within one product only; display per piece / per kg / per L
```

- `box` is **not** a unit of measure. It is packaging with a product-specific content.
- Mass and volume are never comparable; because comparison is scoped to a product (which has one dimension), the case
  cannot arise in code.
- Normalized price is computed, never stored. Quantities are `NUMERIC(12,3)`, money `DECIMAL(14,2)`, derived values
  `NUMERIC(20,6)`.
- Round the positive normalized result half-up to six decimal places, consistent with the money-rounding policy in
  `DATABASE_RULES` §1. All arithmetic remains exact decimal arithmetic.
- For count, comparison units are pieces; for mass, convert grams to kilograms; for volume, convert milliliters to
  liters. `pack_quantity` is the count of packages in the box; total content = `product.base_quantity * pack_quantity`.
- Reject dimension/selling-unit combinations that cannot be converted without changing dimension. This is a proposed
  normalization contract pending owner approval; it does not define `min_order_unit` semantics or integer multiples.

### Consequences

**Positive:** correct comparison for multipacks and liquids; no floating point; no duplicated source of truth; the
offer's `pack_quantity` snapshots the packaging at publish time, so a later product edit does not silently change a
dealer's effective price.

**Negative:** every offer write must validate pack quantity; the comparison query is slightly more complex than
`price / units_per_box`. Both are contained in one service function.

### Open dependency

Q-02 (multi-currency) affects only the currency guard, not the unit model.

---

## D-04 — `X-Company-Id` is a selector, not an authorization source

- **Status:** Proposed
- **Related findings:** AR-05
- **Affected documents:** `backend/AUTHORIZATION.md`, `architecture/SECURITY_ARCHITECTURE.md`,
  `api/API_CONVENTIONS.md`, `requirements/USER_ROLES_AND_PERMISSIONS.md`

### Options considered

1. Company in the URL path (`/companies/:companyId/offers`) — explicit, but duplicates every route and leaks the
   existence of company ids.
2. A company claim inside the JWT — fast, but privileges persist until token expiry after a membership is revoked.
3. `X-Company-Id` header validated against membership on every request (chosen).

### Decision

Option 3, as specified in `backend/AUTHORIZATION.md` §3 and summarized in the security review §3.2.

### Consequences

**Positive:** membership changes take effect immediately; one route shape; no stale privilege in a token.

**Negative:** one extra membership lookup per request (cacheable in Redis for ≤60 s, invalidated on membership
change) `[PROPOSED]`.

---

## D-05 — Search stays on PostgreSQL for the MVP; aliases and synonyms become data

- **Status:** Proposed
- **Related findings:** AR-07
- **Affected documents:** `docs/decisions/ADR-005`, `architecture/DATA_FLOW.md`, `api/PRODUCT_ENDPOINTS.md`,
  `backend/BUSINESS_LOGIC.md`

### Options considered

1. **Trigram + FTS on raw names (previous design).** Fails Cyrillic and alias queries.
2. **Add Elasticsearch/Meilisearch now.** Best relevance, but a second datastore, sync pipeline and ops burden before
   a single launch region.
3. **PostgreSQL with application normalization, alias/synonym tables, deterministic ranking, and a benchmark
   (chosen).**

### Decision

Option 3. Adopt the design in [SEARCH_ARCHITECTURE_REVIEW.md](SEARCH_ARCHITECTURE_REVIEW.md). Revisit only when the
documented benchmark fails on the documented dataset.

### Consequences

**Positive:** no new infrastructure; relevance fixes are data changes, not deployments; measurable acceptance.

**Negative:** Uzbek stemming and very large catalogs will eventually exceed this design; the revisit trigger is
explicit so that is a planned event, not a surprise.

---

## D-06 — Telegram `initData` is verified, never persisted

- **Status:** Proposed
- **Related findings:** AR-06
- **Affected documents:** `database/DATA_DICTIONARY.md`, `architecture/TELEGRAM_ARCHITECTURE.md`,
  `backend/AUTHENTICATION.md`, `backend/MODULES.md`, `api/AUTH_ENDPOINTS.md`,
  `infrastructure/ENVIRONMENT_VARIABLES.md`

### Options considered

1. **Store raw `initData` on the session** for re-verification. Rejected: a stored credential with no need, and it
   contradicts the project's own logging rule.
2. **Store a derived claim only** (`telegram_id`, `auth_date`) on the session. Rejected: duplicates `users.telegram_id`
   and adds a field that can drift.
3. **Store only the authentication method; verification is transient (chosen).**

### Decision

Replace `user_sessions.telegram_init` with `user_sessions.auth_method`. Persist nothing derived from `initData`.
Verify with the documented HMAC, freshness window, replay cache and constant-time comparison. Revoke
`auth_method='telegram'` sessions on unlink or block.

### Consequences

**Positive:** no authentication payload at rest; the session table answers "how was this session created" exactly.

**Negative:** a session cannot be re-verified against Telegram later; not needed, because the JWT is the session.

---

## D-07 — Offer lifecycle and price freshness are separate fields

- **Status:** Proposed
- **Related findings:** AR-11
- **Affected documents:** `database/DATABASE_RULES.md` §3/§9, `backend/BUSINESS_LOGIC.md` §4,
  `backend/BACKGROUND_JOBS.md` §3

### Options considered

1. **One `status` enum containing both lifecycle and freshness values (previous).** Two writers, divergent values.
2. **Only `freshness`, derive `archived` from a timestamp.** Loses the explicit lifecycle vocabulary the API uses.
3. **`status ∈ {active, archived}` + derived `freshness` (chosen).**

### Decision

Option 3. Visibility predicate in one place:
`status='active' AND freshness <> 'excluded' AND company.status='verified'`.

### Consequences

**Positive:** no contradictory rows; plan limits count published offers; one predicate to audit.

**Negative:** every query that used `status='stale'` must use `freshness='stale'`; that is a documentation and
test-fixture change only.

---

## D-08 — Soft delete is per-table, not a global convention

- **Status:** Proposed
- **Related findings:** AR-12
- **Affected documents:** `database/DATA_DICTIONARY.md` conventions, `database/DATABASE_RULES.md` §8

### Options considered

1. **`deleted_at` on every table.** Simple middleware, silently hides history rows.
2. **No soft delete anywhere.** Loses referential history for products and offers.
3. **Explicit per-table policy: `status` / `is_active` / append-only / `deleted_at` (chosen).**

### Decision

Option 3, with the policy table in `database/DATABASE_RULES.md` §8.

### Consequences

**Positive:** history is preserved where it matters and absent where it is noise; no accidental filtering of
`offer_price_history` or `audit_logs`.

**Negative:** developers must consult the policy table instead of relying on a middleware default. This is
intentional: the middleware default was the bug.

---

## D-09 — Branch-level pricing is optional (hybrid model)

- **Decision ID:** D-09
- **Related Question ID:** Q-01
- **Related findings:** AR-01, AR-09
- **Affected documents:** `database/DATABASE_DESIGN.md` (`dealer_offers`), `database/DATABASE_RULES.md` §10,
  `database/DATA_DICTIONARY.md`, `api/DEALER_ENDPOINTS.md`, `frontend/` offer form, `ui-ux/SCREEN_INVENTORY.md`
- **Status:** **Proposed** — awaiting project-owner approval; not Accepted.

### Context

The TZ separates a canonical product from dealer offers and allows a distributor to have several branches with
"branch-linked prices if necessary" `[FROM_TZ §14.4]`. The wording makes branch pricing **allowed**, not mandatory.
The schema already supports an optional `branch_id` and two partial unique indexes (D-01), but the product decision
— whether a dealer must price per branch — was still open.

### Available options

| Dimension | A — company-level only | B — branch-level mandatory | C — hybrid (recommended) |
|---|---|---|---|
| Business impact | One price per company; branch prices impossible; contradicts the capability TZ §14.4 grants | Every branch prices independently; forces branch creation on every dealer, including single-location ones | Company-wide price is the default; branch price exists only where it differs; satisfies TZ §14.4 without forcing branches |
| Database complexity | Lowest: one partial unique index, `branch_id` unused | Medium: `branch_id NOT NULL`, one index, every offer needs a branch row | Medium: two partial unique indexes + composite FK (already in D-01) |
| Backend complexity | Lowest: one lookup per company/product | Medium: branch required on create/import; branch validation on every write | Medium: one deterministic resolution rule and a fallback policy (D-11) |
| Frontend UX impact | No branch selector; dealer cannot express different prices | Branch selector is mandatory on the offer form; import must contain a branch column | Branch selector optional with "all branches" as the default; one extra field, no extra step |
| Search impact | One offer per company/product; no precedence needed | Must aggregate branch offers up to the company for the dealer count | Must collapse branch offers per company using the precedence rule (D-11) |
| MVP scope impact | Narrows an explicit TZ capability | Expands onboarding friction; no new feature, but a mandatory step | Within MVP: the same offer capability the TZ describes, with the smallest default workflow |

### Recommended decision

**Variant C.** A company-wide offer (`branch_id IS NULL`) is the standing price for the company. A branch offer
(`branch_id` set) is optional, applies only inside that branch's covered regions, and overrides the company-wide
offer for those regions. Branch selection is optional in the dealer offer form; the default is "all branches".

### Assumptions

- `[ASSUMPTION]` The TZ phrase "if necessary" means branch pricing is permitted, not mandatory. If the owner reads it
  as a requirement for distributors, D-09 must become Variant B.
- `[ASSUMPTION]` A branch belongs to exactly one company (enforced by the composite FK), so a branch offer has one
  unambiguous owner.

### Business rationale

- It is the only variant that keeps the TZ §14.4 promise without making it a prerequisite: a small dealer can launch
  with one company-wide price, and a distributor can add branch prices later without a migration.
- Variant B looks similar but changes the meaning of "dealer offer" in the TZ and adds a mandatory onboarding step
  for every dealer, including those with a single location.
- Variant A is cheaper today and more expensive later: the first distributor with two price lists would force schema
  and API changes, and the feature is already promised by the TZ.
- Variant B and Variant C share the same database shape; choosing C does not remove the ability to behave like B for
  a dealer that prices every branch.

### Technical consequences

- The offer write path validates that a supplied `branch_id` belongs to the same company (composite FK).
- The offer form may omit `branch_id`; the API treats an absent value as company-wide, never as "all branches" on
  a branch-scoped write.
- Search must resolve multiple candidate offers per company/product; see D-11.
- Import rows may carry a branch column; a row without one is company-wide, not rejected.

### Database consequences

- `dealer_offers.branch_id` stays nullable; `company_id` is the owner FK (D-01).
- Two partial unique indexes remain: one company-wide offer per `(company_id, product_id)` and one offer per
  `(branch_id, product_id)`, both excluding `status='archived'`.
- Composite FK `(branch_id, company_id) → company_branches(id, company_id)` prevents cross-company branches.
- No new column and no new table are required by this decision.

### Backend consequences

- Offer create/update accept an optional `branchId`; when present it is validated against the caller's company.
- A dealer may not publish two company-wide offers for one product (conflict `OFFER_DUPLICATE`), nor two branch
  offers for the same branch and product.
- The resolution rule in D-11 is the single implementation used by product card, offer list, comparison, search and
  dealer count; no module may re-implement it.

### Frontend consequences

- The offer form shows a "Branch" selector with an explicit "All branches (company-wide)" option, defaulted for a
  dealer with one branch.
- A branch offer is labelled with the branch name; a company-wide offer is labelled "All branches".
- Import help text states that the branch column is optional.

### Search consequences

- Results are grouped per dealer company, not per branch; the dealer count stays `count(distinct company_id)`.
- Region filtering happens on `offer_regions`, not on the branch's physical location.
- Only one resolved offer per company/product enters ranking and lowest-price calculation (D-11).

### MVP impact

No new screen and no new module. One optional field, one selector, one resolution rule. The capability is already
listed in the TZ §14.4 and in `DATABASE_DESIGN.md`.

### Risks

- A dealer may believe "all branches" means "this price is guaranteed at every branch"; the UI copy must say it is
  the company-wide price and that branch prices, when present, take precedence.
- Branch-vs-branch overlap is not resolved by this decision — see Q-15.
- If branch pricing turns out to be mandatory for a distributor segment, the workflow (not the schema) changes.

### Acceptance criteria

1. A dealer with no branch can publish a company-wide offer; it appears in search for its covered regions.
2. A dealer with two branches can publish one company-wide offer and two different branch offers for the same
   product, and all three writes succeed.
3. A second company-wide offer for the same product is rejected with `OFFER_DUPLICATE`; a second offer for the same
   branch and product is rejected with the same code.
4. A branch offer cannot reference a branch of another company (API 4xx and database FK).
5. A company-wide offer has `branch_id IS NULL`; no API response invents a branch for it.

### Status

**Proposed.** Implementation may follow the documentation, but the decision is not settled until the project owner
explicitly accepts it and `REVIEW_CHANGELOG.md` records the change.

---

## D-10 — MVP is UZS-only; the currency column stays

- **Decision ID:** D-10
- **Related Question ID:** Q-02
- **Related findings:** AR-13
- **Affected documents:** `database/DATABASE_RULES.md` §1, `database/DATABASE_DESIGN.md`,
  `database/DATA_DICTIONARY.md`, `api/DEALER_ENDPOINTS.md`, `backend/BUSINESS_LOGIC.md`,
  `integrations/PAYMENT_PROVIDERS.md`, import validation
- **Status:** **Proposed** — awaiting project-owner approval; not Accepted.

### Context

XDealer launches in Uzbekistan. Every money-bearing row already carries `currency char(3)`
`[FROM_TZ §7.2]`, which is correct schema language, but the MVP policy — which currencies may actually be written —
was undecided. Multi-currency is only a constraint question until an FX policy exists; with FX it becomes a product
feature (rate source, refresh, historical rate) that the TZ does not require.

### Available options

| Dimension | A — UZS only (recommended) | B — UZS and USD | C — full multi-currency |
|---|---|---|---|
| Dealer price entry | One currency; no selector | Two currencies; dealer must pick and keep them consistent | Any currency; needs a rate at entry time |
| Store comparison | Always like-for-like | Must never compare UZS with USD; results split or filtered | Requires conversion at a defined rate |
| Decimal precision | `DECIMAL(14,2)`, 6 dp comparison, 2 dp display | Same per currency | Same, plus rate precision and rounding order |
| Conversion | None | None (no cross-currency comparison) | Required, with direction and rounding rules |
| Exchange-rate source | Not needed | Not needed if never compared | Required: provider, refresh cadence, historical rate |
| Search and sorting | One price scale; sorting is total | Sorting must separate currencies; a mixed list is meaningless | Sort on converted value; stale rates distort ranking |
| Future expansion | `currency` column retained; add a CHECK-removal migration and a new requirement | Partial: two currencies, still no FX | Full by design, highest cost |
| MVP impact | Minimal; matches the launch market | Adds UI and validation with no user benefit at launch | Out of scope; needs a new requirement |

### Recommended decision

**Variant A — UZS only in the MVP.**

1. **Keep the `currency` column.** Yes, on every money-bearing row (`dealer_offers`, `offer_price_history`,
   `plans`, `subscription_payments`). It is part of the TZ schema and removing it would make later expansion a
   breaking migration.
2. **Validate UZS only.** Yes, at three layers: database `CHECK (currency = 'UZS')`, DTO validation on write
   endpoints, and row-level import validation. `plans` and `subscription_payments` are included, so a plan price and
   a payment cannot disagree with the offer currency.
3. **How other currencies are blocked.** The `CHECK` is the last line of defence; the API returns
   `UNSUPPORTED_CURRENCY` with the offending row/value, and the transaction rolls back. No silent conversion to UZS
   and no defaulting a missing currency.

### Assumptions

- `[ASSUMPTION]` The MVP launch market is Uzbekistan and no launch dealer is contractually required to quote a price
  in USD. If that is false, Variant B must be reconsidered before the schema is frozen.
- `[ASSUMPTION]` Subscription plan prices are also set in UZS for the MVP.

### Business rationale

- The launch market prices in UZS; a currency selector would add a decision to every offer with no benefit.
- Mixed-currency results are worse than no results: a store cannot act on "14 000" and "$1.20" in one list, and the
  MVP has no FX source to make them comparable.
- Keeping the column costs nothing and preserves the TZ schema; the constraint is a one-line migration when a real
  multi-currency requirement arrives.

### Technical consequences

- `CHECK (currency = 'UZS')` exists on offers, history, plans and payments; the generic format check
  (`^[A-Z]{3}$`) remains as a second guard.
- The comparison service still filters by currency defensively, even though all rows are UZS, so removing the CHECK
  later does not silently mix currencies.
- Sorting, lowest price and price filters operate on one scale and need no currency grouping in the MVP.

### Database consequences

- No new column. One `CHECK` per money-bearing table, all marked `[PROPOSED]` until this decision is accepted.
- No exchange-rate table, no rate history, no converted-price column.
- Indexes are unaffected: a single-valued `currency` does not need its own index.

### Backend consequences

- DTOs accept `currency` as an optional constant (`UZS`), not a free enum. The behaviour for an **omitted**
  `currency` is **unresolved**: the recommended decision above forbids defaulting a missing currency, so this bullet
  must not be read as a server-side default. Omitted, null and empty input is one unresolved API-contract question
  (Q-02) that must be recorded as one documented behaviour before implementation.
- Import rejects a non-UZS cell with `UNSUPPORTED_CURRENCY` and reports the row number; it never rewrites the value.
- Manual payment confirmation requires the payment currency to equal the plan currency (both UZS).

### Frontend consequences

- No currency selector in the MVP; the price field is labelled "so'm" / "UZS".
- Error copy for a non-UZS import row names the row and the accepted currency.
- Locale formatting uses the UZS convention; no currency switcher is shown.

### Search consequences

- One price scale means sorting and "lowest price" are globally comparable within a product.
- The defensive currency filter stays in the query, so the future removal of the CHECK cannot create a mixed list.
- No FX or converted-price index is needed.

### MVP impact

None beyond a validation rule. It removes an entire class of comparison bugs and keeps the offer form to one price
field.

### Risks

- A dealer who also trades in USD cannot record a USD price until the policy changes; the error message must be clear
  rather than looking like a system fault.
- Removing the CHECK later is a migration plus a new requirement (RM-37), not a configuration change; this is
  intentional.

### Acceptance criteria

1. Creating or importing an offer with `currency != 'UZS'` fails with `UNSUPPORTED_CURRENCY` and no row is written.
2. `currency` handling on write distinguishes present, omitted, and null/empty input, with one documented behaviour
   recorded for each. The behaviour for omitted and for null/empty input is **unresolved**; no server-side default is
   assumed until that behaviour is recorded.
3. Plan and payment rows also reject non-UZS values.
4. Comparison and lowest price operate on one currency; no converted value is stored.
5. Removing the constraint is documented as RM-37, not done ad hoc.

### Status

**Proposed.** The `CHECK` is documented as `[PROPOSED]` and must not be described as an approved requirement until
the owner accepts this decision.

---

## D-11 — Offer precedence: eligible branch offer, then scope-limited fallback

- **Decision ID:** D-11
- **Related Question ID:** Q-03 (with Q-15 for branch-vs-branch)
- **Related findings:** AR-01, AR-09, AR-11
- **Affected documents:** `backend/BUSINESS_LOGIC.md` §3, `database/DATABASE_RULES.md` §3.1/§10,
  `api/PRODUCT_ENDPOINTS.md`, `api/DEALER_ENDPOINTS.md`, `testing/TEST_CASES.md`
- **Status:** **Proposed** — awaiting project-owner approval; not Accepted.

### Context

With D-09, one company can publish a company-wide offer and one offer per branch for the same product. A store in a
region covered by both must see exactly one price from that dealer, and the dealer must be counted once. The rule
must be deterministic and must not present an invalid offer as current.

Example: company-wide price 15 000 UZS; branch A price 14 000 UZS for the same product, both covering the store's
region. The store must see 14 000 UZS, attributed to branch A, because it is the more specific valid offer.

### Available options

1. **Company-wide always wins.** Simple, but it makes branch pricing pointless and contradicts D-09.
2. **Branch offer wins unconditionally.** Fails when the branch offer is expired, excluded or outside the region;
   the store would see a price the branch is not offering.
3. **Most specific *eligible* offer wins; company-wide is a scope-limited fallback (recommended).** Precedence is
   applied only to offers that pass eligibility; a non-eligible branch offer does not block a valid company-wide
   offer, but the fallback is explicitly attributed to the company, not the branch.

### Eligibility rule (single definition)

An offer is **eligible** for a store at region `R` when all of the following hold:

```
eligible(offer, R) =
      offer.status = 'active'
  AND offer.freshness <> 'excluded'
  AND (offer.price_valid_until IS NULL OR offer.price_valid_until >= today)
  AND R ∈ offer_regions(offer)
  AND company.status = 'verified'
  AND company.type IN ('dealer','distributor')
```

Clarifications:

- "Offer is confirmed" is a **company-level** gate (`companies.status='verified'`). The TZ has no per-offer approval
  step; this decision does not invent one.
- `stale` is not automatically ineligible. It is shown with a warning, or hidden when the
  `freshness.hide_stale` setting is on (`DATABASE_RULES` §3). If hidden, it is not a candidate for display.
- `out_of_stock` and `on_order` are **availability attributes, not eligibility gates** (see Q-16); an out-of-stock
  branch offer still wins its scope and is labelled, rather than silently replaced by the company price.
- Region coverage is `offer_regions`, never the branch's physical location.
- Currency equality is implied by D-10; the resolver still filters on it defensively.

### Assumptions

- `[ASSUMPTION]` `offer_regions` is authoritative for store visibility; a branch's physical location does not extend
  an offer's coverage beyond its declared regions.
- `[ASSUMPTION]` A stale price remains displayable with a warning unless `freshness.hide_stale` is enabled; the TZ
  does not mandate hiding it.
- `[ASSUMPTION]` A dealer's company verification is the only "offer confirmed" gate; the TZ defines no per-offer
  moderation step.

### Resolution algorithm

```text
candidates = eligible offers of this company for this product covering R
branch     = branch-scoped candidates
if branch is not empty:
    resolved = lowest normalized price among branch candidates
               (tie: latest last_price_updated_at, then offer id)   # Q-15
else:
    resolved = the company-wide candidate if eligible, else none
```

The dealer count is computed **after** resolution: one row per company, `count(distinct company_id)`.

### Edge-case rules

| # | Branch offer state | Company-wide offer state | Displayed offer | Fallback used? | In search? |
|---|---|---|---|---|---|
| 1 | Valid (`active`, `fresh`/`update_recommended`, in date, region covered) | Any | **Branch offer**, branch attribution | No | Yes |
| 2 | `stale`, `hide_stale` off | Any eligible | **Branch offer** with a stale warning | No | Yes, ranked lower |
| 2b | `stale`, `hide_stale` on | Eligible | **Company-wide offer**, company attribution | Yes | Yes |
| 3 | `price_valid_until` passed (expired) | Eligible | **Company-wide offer**, company attribution | Yes | Yes (the company offer) |
| 4 | `out_of_stock` (availability, not eligibility) | Any | **Branch offer** with an "out of stock" label | No | Yes (filterable); see Q-16 |
| 5 | Region does not cover `R` | Covers `R` and eligible | **Company-wide offer**, company attribution | Yes | Yes |
| 6 | No branch offer | Eligible | **Company-wide offer** | N/A | Yes |
| 7 | Any invalid (archived, `excluded`, expired, region mismatch) | Also invalid | **None — dealer not shown for this product** | No | No |

Notes on the table:

- Row 4 is deliberately *not* a fallback: the branch declared "out of stock", not "no price"; replacing it with the
  company price would advertise stock the branch did not declare.
- Row 7 includes the case where the company itself is not verified or is suspended: the dealer disappears from public
  results and is not counted. No "price on request" placeholder is introduced in the MVP.
- "Archived" (`status='archived'`) is a withdrawn offer and is never eligible, at either scope.

### Fallback policy — business consequences

The decision above chooses a **scope-limited fallback**: the company-wide offer may replace an invalid branch offer,
but only when the company-wide offer is itself eligible and covers the store's region.

- **Why this is not arbitrary:** the company-wide offer is defined by D-09 as the company's standing price for every
  branch that does not publish a valid override. An expired or withdrawn branch price is no longer an override, so
  the standing price applies.
- **What the store may misread:** the store filtered by branch A and may assume the 15 000 UZS price is branch A's
  price. The safeguard is attribution: the fallback is displayed as the **company-wide** price, without the branch
  name, so it never claims the branch honours it.
- **The alternative (no fallback)** would hide a dealer that still sells the product at its default price, which
  punishes the dealer for a lapsed branch override and reduces catalog coverage.
- **The alternative (show both)** would break "one price per dealer" and make the dealer count and lowest price
  ambiguous; it is rejected.

This fallback remains a **recommendation**, not an approved business rule. If the owner prefers the stricter policy,
only the `else` branch of the algorithm changes; the schema does not.

### Database consequences

- No new column: eligibility reads `status`, `freshness`, `price_valid_until`, `offer_regions`, and the company's
  `status`/`type`.
- Resolution is a read-time query; no resolved-price column is stored (no second source of truth).
- Existing support: the two partial unique indexes enforce scope; `dealer_offers(product_id, status, freshness)`
  retrieves candidates; `offer_regions(region_id, district_id)` filters by the store's region. No new index is
  required by this decision; if the region filter proves slow, an `offer_regions(offer_id, region_id)` index is a
  later, additive change (`[PROPOSED]`, but not assumed here).

### Backend consequences

- One resolver function in Business Logic §3 is used by product card, offer list, comparison, lowest price and
  dealer count. Modules must not implement their own precedence.
- The resolver returns the offer plus its scope (`company` or `branch`) and optional `branchId`; the API exposes the
  scope so the client can attribute the price correctly.
- Archived and `excluded` offers are filtered in the query, not in the view layer.

### Frontend consequences

- A branch-scoped price shows the branch name; a company-wide price shows "All branches" and never borrows the
  branch name the store filtered by.
- A stale offer shows the warning defined by `freshness.hide_stale`; an out-of-stock offer shows an availability
  badge and a filter, not a hidden price.
- The offer list shows one card per dealer company, with the resolved price.

### Search consequences

- Search must resolve before ranking; ranking never sees both offers of one company for one product.
- Lowest price and price filters use the resolved offer's normalized price.
- Region filtering is applied to the resolved offer's `offer_regions`, and the dealer count is deduplicated by
  `company_id` after resolution.
- When two branches cover the same region, Q-15's tie-break makes the result deterministic.

### MVP impact

No new endpoint and no schema change. One resolver plus tests. It makes the product card, comparison and dealer count
consistent with the branch pricing that D-09 allows.

### Risks

- A fallback can show a company-wide price after a branch price lapses; the owner may consider this misleading even
  with company attribution. Documented as the main policy risk.
- Incorrect `offer_regions` data silently changes the resolved offer; the subset invariant (§10) and the shrink
  warning mitigate it.
- Two branches covering one region remain a separate decision (Q-15).

### Acceptance criteria

1. Company 15 000, branch A 14 000, both valid and covering the region → 14 000 shown, attributed to branch A,
   dealer counted once.
2. Same offers, branch A `excluded` → 15 000 company-wide shown with company attribution; branch A's price is not
   shown.
3. Branch A expired → company-wide shown if eligible; if not, the dealer is absent and not counted.
4. Branch A `out_of_stock` → branch price shown with the label; no fallback to the company price.
5. Branch A outside the store's region → company-wide shown if it covers the region; otherwise the dealer is absent.
6. No branch offer, valid company-wide → company-wide shown.
7. Both invalid → dealer absent from results and from the dealer count; no "price on request" row.
8. The resolver is deterministic for a fixed input; repeated runs return the same offer id.
9. Only one price per company/product appears in a result set; the dealer count equals the number of companies.

### Status

**Proposed.** The precedence and fallback above are recommendations; the owner must accept them (and Q-15's tie-break)
before they are treated as settled rules. The schema does not depend on the answer, only the resolver does.

---

## Decisions explicitly not taken

| Considered | Why rejected |
|---|---|
| Microservices for search or notifications | No measured load justifies it; see ADR-002. |
| A separate `dealers` identity in addition to `companies` | Two tenancy roots; the profile table is sufficient. |
| Storing a normalized price column | Second source of truth; packaging changes would require backfills. |
| Per-branch roles in `company_members` | Not required by the TZ; `[OPEN_QUESTION]` Q-11, not a decision. |
| Multi-currency in the MVP | No business requirement, no FX policy; schema keeps `currency` for the future (D-10). |
| A mandatory branch on every offer | Adds onboarding friction for single-location dealers and changes the TZ's "dealer offer" meaning (D-09). |
| Showing both company-wide and branch prices | Breaks "one price per dealer", the dealer count and the lowest-price definition (D-11). |
| A dedicated audit table per entity | One append-only log with entity_type is sufficient and simpler to protect. |
