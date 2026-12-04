# Remediation Plan

Prioritized correction plan. This plan is **documentation remediation** completed in this review, plus the code-phase
work that follows from it. Each task has an acceptance criterion so completion is verifiable.

Priority meanings:

- **P0** — must be fixed before any schema or module implementation. Blocks correctness.
- **P1** — must be fixed before the relevant module is implemented.
- **P2** — can be addressed during implementation; does not block the first migration.
- **P3** — future improvement; recorded so it is not forgotten.

Status column: `Done` = documentation corrected in this review; `Open` = requires an owner decision or code-phase
work; `Deferred` = intentionally later.

## P0 — before implementation

| ID | Task | Affected documents | Depends on | Acceptance criteria | Status |
|---|---|---|---|---|---|
| RM-01 | Make `companies` the FK target for every dealer-owned table; remove the non-existent `dealers.status` rule; redraw the ER relationships | `database/DATABASE_DESIGN.md`, `DATA_DICTIONARY.md`, `ER_DIAGRAM.md`, `ENTITY_RELATIONSHIPS.md`, `DATABASE_RULES.md` §6, `backend/MODULES.md`, `AI_CONTEXT.md` | — | Every FK names exactly one existing target; `grep "dealers.status"` returns only the change note; ER shows `COMPANIES → DEALER_OFFERS` | Done |
| RM-02 | Replace the offer unique constraint with two partial unique indexes; add composite branch FK; drop `price_type` from the key | `DATABASE_DESIGN.md`, `DATA_DICTIONARY.md`, `DATABASE_RULES.md`, `MODULES.md` §11, `DEALER_ENDPOINTS.md` | RM-01 | Two branches can hold the same product; duplicate per scope rejected; foreign branch rejected by the DB | Done |
| RM-03 | Split offer lifecycle from freshness (`status ∈ {active, archived}`; `freshness` derived) and define one visibility predicate | `DATABASE_RULES.md` §3/§9, `DATA_DICTIONARY.md`, `BUSINESS_LOGIC.md` §4, `BACKGROUND_JOBS.md` §3 | RM-02 | No document lists `stale` in `status`; exactly one visibility predicate is referenced everywhere | Done |
| RM-04 | Replace the unit model with dimension/base-unit/base-quantity/pack-quantity; define precision and rounding | `DATABASE_RULES.md` §2, `DATABASE_DESIGN.md`, `DATA_DICTIONARY.md`, `BUSINESS_LOGIC.md` §2/§3, `PRODUCT_ENDPOINTS.md`, ADR-003 | — | Beverage multipack example computes correctly; kg and L can never be compared; no floating point in any rule | Done |
| RM-05 | Define the two subscription/payment state machines, add `pending_activation`, add the one-live-subscription index, replace all `pending_payment` subscription claims | `DATABASE_DESIGN.md`, `DATA_DICTIONARY.md`, `DATABASE_RULES.md` §9/§10, `BUSINESS_LOGIC.md` §10, `PAYMENT_PROVIDERS.md`, `DATA_FLOW.md` §7, `DEALER_ENDPOINTS.md`, `ADMIN_ENDPOINTS.md` | RM-01 | Transition table complete; no subscription-status claim uses `pending_payment`; concurrent purchase rejected | Done |
| RM-06 | Make one authoritative statement of the `X-Company-Id` selector rule and link the others to it | `backend/AUTHORIZATION.md`, `SECURITY_ARCHITECTURE.md` §4, `API_CONVENTIONS.md` §3, `USER_ROLES_AND_PERMISSIONS.md` §5 | — | One normative paragraph; other documents link, not restate | Done |
| RM-07 | Replace `user_sessions.telegram_init` with `auth_method`; add session `expires_at`/`revoked_at`; document the HMAC, freshness, replay cache and revocation | `DATA_DICTIONARY.md`, `DATABASE_DESIGN.md`, `AUTHENTICATION.md` §6, `TELEGRAM_ARCHITECTURE.md` §7, `MODULES.md` §26, `AUTH_ENDPOINTS.md`, `ENVIRONMENT_VARIABLES.md` | — | `grep "telegram_init"` returns only the migration note; replay test defined; unlink revokes sessions | Done |
| RM-08 | Model per-user permission grants (`user_permissions`) with a documented resolution order | `USER_ROLES_AND_PERMISSIONS.md` §3, `DATABASE_DESIGN.md`, `DATA_DICTIONARY.md`, `MODULES.md` (Auth/Users/Companies) | RM-01 | Moderator grant path documented and auditable; company role cannot receive platform permissions | Done |
| RM-09 | Define the `dealer_service_regions` ⟷ `offer_regions` invariant and the visibility source | `DATABASE_RULES.md`, `DATABASE_DESIGN.md`, `DATA_DICTIONARY.md`, `BUSINESS_LOGIC.md`, `PRODUCT_ENDPOINTS.md` | RM-02 | Subset rule stated once; shrink behavior defined; search predicate names one table | Done |
| RM-10 | Specify the product merge algorithm including barcode conflicts | `DATABASE_RULES.md` §5, `ADMIN_ENDPOINTS.md` §3, `BUSINESS_LOGIC.md` §1 | RM-01 | Shared/unique/third-party barcode cases defined; merge is atomic and idempotent | Done |
| RM-11 | Add the missing constraints and indexes (partial uniques, token hash, provider+external id, region NULL handling, keyset-ready indexes) | `DATABASE_DESIGN.md` §4/§5, `DATA_DICTIONARY.md` | RM-02, RM-05 | Index list matches the rules; every unique stated once | Done |
| RM-12 | Record all review decisions with status Proposed and an owner-approval gate | `architecture-review/ARCHITECTURE_DECISIONS.md`, `docs/decisions/ADR-003`, ADR-005 | — | No decision is marked Accepted by an agent | Done |
| RM-13 | Create this review record and the change history | `architecture-review/*` | — | All eight review documents exist and are linked from `README.md` | Done |

### P0 owner decisions (blocking)

| ID | Decision needed | Blocks | Reference |
|---|---|---|---|
| RM-14 | Is branch-level pricing required at launch, or optional when a dealer creates branches? | Default offer-resolution rule | Q-01, D-09 |
| RM-15 | Is the MVP UZS-only? | `CHECK (currency='UZS')`, price filters | Q-02, D-10 |
| RM-16 | When a company-wide offer and a branch offer both apply, which is shown? | Search resolution rule | Q-03, D-11 |

These three are business questions. The documentation now states a **recommended** answer for each (D-09, D-10, D-11),
labels it `[PROPOSED]`, and keeps the question open until the project owner accepts it. Implementation can be prepared
on the recommendation and changed later without a schema change; it must not be described as approved before the
owner's explicit acceptance.

## P1 — before the relevant module is implemented

| ID | Task | Module / documents | Depends on | Acceptance criteria | Status |
|---|---|---|---|---|---|
| RM-17 | Implement the search normalization pipeline, alias/synonym tables, barcode normalization and deterministic ranking | Search (in Products), `DATABASE_DESIGN.md`, `PRODUCT_ENDPOINTS.md`, ADR-005 | RM-04 | The 14-case corpus passes | Done (doc) / Open (code) |
| RM-18 | Build the search benchmark dataset and script; record measured p50/p95/p99 | `testing/QUALITY_GATES.md`, `TEST_CASES.md`, ADR-005 | RM-17 | Reproducible from the repo; no unmeasured latency claim remains | Open |
| RM-19 | Implement IDOR + company-scope test suite for every company-scoped route | `testing/TEST_CASES.md`, `AUTHORIZATION.md` | RM-06 | 5-step protocol from the security review passes for each route | Open |
| RM-20 | Implement the Telegram verification + replay + unlink revocation tests | `testing/TEST_CASES.md`, `TELEGRAM_ARCHITECTURE.md` | RM-07 | Replay rejected; unlink terminates sessions; no `initData` in logs | Open |
| RM-21 | Type the `plans.limits` JSON and enforce limits transactionally | Subscriptions, `DATABASE_DESIGN.md`, `BUSINESS_LOGIC.md` §9 | RM-05 | Concurrent import cannot exceed the product cap | Done (doc) / Open (code) |
| RM-22 | Link promotions to offers and validate price/region consistency | Promotions, `DATABASE_DESIGN.md`, `BUSINESS_LOGIC.md` §11 | RM-02, RM-09 | Promotion cannot undercut a stale or archived offer; region checked | Open |
| RM-23 | Define notification types, payload shapes and preferences | Notifications, `DATA_DICTIONARY.md`, `MODULES.md` §18 | — | Type catalogue documented; preferences modelled | Open |
| RM-24 | Define audit redaction and the `searches`/`contact_events` retention policy | `SECURITY_ARCHITECTURE.md`, `DATABASE_DESIGN.md`, `DATABASE_RULES.md` §8 | — | Redaction list explicit; retention value decided or `[OPEN_QUESTION]` | Done (doc) / Open (decision) |
| RM-25 | Add Excel export formula-injection protection and upload magic-byte validation | `SECURITY_ARCHITECTURE.md` §5, `IMPORTS` | — | Documented control with a test case | Done (doc) |

## P2 — during implementation

| ID | Task | Notes | Status |
|---|---|---|---|
| RM-26 | Correct module counts (27) and the phantom `Search` module / `Store Profile` owner in the system architecture | Documentation hygiene | Done |
| RM-27 | Remove the phantom `dealer_staff_invites` table; mark `cities` as `[DEFERRED]` | Keep the table list truthful | Done |
| RM-28 | Decide `recently_viewed` N (proposed 20) and unify on upsert | `system_settings` | Done |
| RM-29 | Add `request_id` to `audit_logs` and `file_checksum` to `import_jobs` | Operability | Open |
| RM-30 | Add keyset pagination for deep search pages | `[DEFERRED]` until measured | Deferred |
| RM-31 | Add branch-scoped roles (`company_members.branch_id`) | Requires Q-11; not in TZ | Deferred |
| RM-32 | Document the `offer_price_tiers` escape hatch if a dealer needs multiple price units per product | Additive migration | Deferred |

## P3 — future improvements

| ID | Task | Trigger |
|---|---|---|
| RM-33 | Evaluate a dedicated search engine | Benchmark p95 > 500 ms on the documented dataset after tuning |
| RM-34 | Uzbek suffix stemming | Query-log evidence of missed suffix matches |
| RM-35 | Read replica for search/list queries | DB CPU saturation at sustained load |
| RM-36 | Partition `searches` / `audit_logs` by month | Table > 50 M rows |
| RM-37 | Multi-currency with an explicit FX policy | Business decision; schema already carries `currency` |
| RM-38 | Image EXIF stripping and AV scanning | Before opening image upload to all dealers at scale |

## Sequencing rationale

```
RM-01 (identity)
   ├── RM-02 (offer uniqueness) ── RM-03 (lifecycle) ── RM-09 (regions) ── RM-11 (indexes)
   ├── RM-05 (billing)
   └── RM-10 (merge)

RM-04 (units) ── RM-17 (search) ── RM-18 (benchmark)

RM-06 (company context) ── RM-19 (IDOR tests)
RM-07 (Telegram) ── RM-20 (Telegram tests)
RM-08 (permissions) ── depends on RM-01
```

Rationale: identifier and uniqueness decisions change column names and index definitions, so they must precede any
schema authoring. Search depends on the unit model because price filters apply to normalized prices. Authorization
documentation can be fixed independently but its tests cannot run before identity is settled.

## Exit criteria for "ready to implement the database"

1. RM-01 … RM-13 are Done (documentation).
2. RM-14, RM-15, RM-16 are answered by the project owner, or the documented `[PROPOSED]` defaults are explicitly
   accepted as the initial behavior.
3. `grep` checks in the consistency checklist pass ([REVIEW_CHANGELOG.md](REVIEW_CHANGELOG.md) §4).
4. ADR-003 and ADR-005 are re-read against this review and either updated or confirmed unchanged.

## What this plan deliberately does not include

- No microservice extraction, no new datastore, no search engine, no message broker.
- No new product features (orders, payments for goods, delivery, warehouse).
- No rewrite of the requirements or acceptance criteria beyond removing internal contradictions.
- No code, migrations, `package.json` or infrastructure changes.
