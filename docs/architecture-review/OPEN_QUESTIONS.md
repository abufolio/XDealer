# Open Questions

Questions that the documentation cannot answer without a business or legal decision. Each entry states why it
matters, what is blocked, the alternatives, and the documented default that applies **until** it is answered.

Rule: a default is not an answer, and a recommendation is not an approval. Defaults and recommendations are
labeled `[PROPOSED]` in the documents that use them. A question closes only when the project owner explicitly
accepts the recommendation and the change is recorded in [REVIEW_CHANGELOG.md](REVIEW_CHANGELOG.md).

Legend: **Blocks** — `DB` schema/migration, `BE` backend behavior, `FE` frontend behavior, `LEGAL` external decision.

---

## Q-01 — Is branch-level pricing required at launch?

- **Blocks:** DB, BE
- **Owner:** product owner
- **Status:** **Open** — recommendation recorded as D-09; not accepted by the owner.
- **Recommendation:** **Variant C (hybrid)** — a company-wide offer is the default; a branch offer is optional and
  overrides it only for that branch.
- **Why it matters:** the TZ says branch-linked prices are allowed "if necessary" `[FROM_TZ §14.4]`. If branch
  pricing is mandatory (Variant B), every dealer needs at least one branch and the offer form requires a branch
  selection. If branch pricing is optional (Variant C), a dealer may publish a company-wide offer and add branch
  prices only where they differ.
- **Alternatives:**
  - **A — company-level only.** One offer per company and product; `branch_id` is not used for pricing. Simplest, but
    it removes the TZ §14.4 capability, and the first distributor with two real price lists forces a schema change.
  - **B — branch-level only.** Every offer carries a branch; branch offers apply only inside that branch. Exact, but
    it makes a branch mandatory for the common single-location dealer and makes the existing "dealer offer"
    language in the TZ branch-centric.
  - **C — hybrid.** Company-wide offer is the standing price; an optional branch offer overrides it for the branch's
    covered regions. This is Variant A plus the TZ §14.4 capability, with no mandatory branch.
- **Note on B vs C:** the two variants need the **same** tables and the same partial indexes (`branch_id` nullable).
  The difference is the default workflow and the resolution rule, not the schema. C was chosen because it keeps
  onboarding simple while preserving the branch price path.
- **Default in effect:** C `[PROPOSED]`. A company-wide offer has `branch_id IS NULL`; a branch offer has a non-null
  `branch_id`.
- **Impact if answered differently:** A removes the need for the branch selector and the second unique index; B adds
  a required branch to every offer and an onboarding step; C is the documented design.

## Q-02 — Is the MVP single-currency (UZS only)?

- **Blocks:** DB, BE
- **Owner:** product owner
- **Status:** **Open** — recommendation recorded as D-10; not accepted by the owner.
- **Recommendation:** **Variant A (UZS only)** for the MVP, with the `currency` column retained for future expansion.
- **Why it matters:** every money column already stores `currency`. If the MVP is UZS-only, a `CHECK` constraint
  prevents mixed-currency rows from appearing through imports or bugs, and comparison never has to handle FX. If
  multi-currency is expected, an FX policy (source, refresh rate, historical rate) is required — that is a feature,
  not a constraint.
- **Alternatives:** (a) UZS-only with a `CHECK`, keep the column for the future; (b) allow multiple currencies but
  never compare across them; (c) full FX conversion.
- **Answers to the follow-up questions:**
  1. **Keep `currency`?** Yes. It is a `char(3)` on every money-bearing row and is part of the TZ schema language
     `[FROM_TZ §7.2]`. Removing it would be the only change that makes later expansion a breaking migration.
  2. **UZS-only validation?** Yes, at three layers: a database `CHECK (currency = 'UZS')` on `dealer_offers`,
     `subscription_payments` and `plans`; DTO validation on every write endpoint; and import-row validation with an
     explicit `UNSUPPORTED_CURRENCY` error (never a silent default to UZS).
  3. **How is another currency blocked?** By the `CHECK` constraint as the last line of defence. A non-UZS value
     fails the write, the transaction rolls back, and the API returns a validation error naming the offending row.
     The constraint is removed only together with an approved multi-currency requirement and an FX policy (RM-37).
- **Default in effect:** (a) `[PROPOSED]`; cross-currency comparison is disabled in all cases.
- **Note:** (c) is the only option that changes business behavior and would need a new requirement, not just a schema
  change.

## Q-03 — Which offer wins when a company-wide and a branch offer both apply?

- **Blocks:** BE
- **Owner:** product owner
- **Status:** **Open** — recommendation recorded as D-11; not accepted by the owner.
- **Recommendation:** **branch-specific offer wins when it is eligible**; otherwise the company-wide offer is a
  scope-limited fallback (see the fallback policy in D-11).
- **Why it matters:** with both offer scopes allowed, a store in a region covered by both could see two prices from
  the same dealer, or one. This affects the dealer count ("3 dealers"), the lowest price, and the offer list.
- **Alternatives:** (a) branch offer wins in its region, company-wide offer is hidden there (most specific wins);
  (b) both are shown, branch first; (c) only company-wide offers are public and branch prices are internal.
- **Default in effect:** (a), implemented by the resolver in `BUSINESS_LOGIC.md` §3 and specified in D-11. The dealer
  count is per company either way, so the store never sees "the same dealer twice".
- **What the default does not yet answer:** what happens when the branch offer exists but is stale, expired,
  unavailable or outside the store's region. D-11 resolves this with an explicit eligibility rule and a documented
  fallback choice; the owner still has to approve it.
- **Known gap:** when two branches of the same company both cover the store's region, the "branch wins" rule alone
  does not choose between them — see Q-15.

## Q-04 — Which SMS provider, and can Telegram `requestContact` replace SMS OTP?

- **Blocks:** BE, LEGAL (provider contract)
- **Status:** Partially resolved by `ODR-TGAUTH-01`…`ODR-TGAUTH-06` (2027-01-02): Telegram verification is the
  primary MVP registration and login approach; SMS provider integration is deferred; the existing OTP system is
  preserved; contact sharing, fallback, conflict handling, challenge storage and browser result delivery are
  approved. SMS provider selection and live Telegram credential provisioning remain open.
- **Why it matters:** phone verification is the only identity anchor `[FROM_TZ §9.1]`. `requestContact` would remove
  SMS cost and friction for Mini App users, but it only works inside Telegram and creates a second registration path.
- **Alternatives:** (a) SMS only; (b) SMS + Telegram contact for Mini App with server-side `contact` verification;
  (c) Telegram-only for Mini App users (breaks web parity).
- **Default in effect:** SMS only; Telegram is an additional login, not an identity source.
- **Risk:** (b) needs a cryptographic check that the shared contact belongs to the authenticated Telegram user; the
  payload is signed by Telegram, so the check is possible but must be tested against the live API.

## Q-05 — Can a moderator also own or work for a dealer company?

- **Blocks:** BE (policy), LEGAL (conflict of interest)
- **Why it matters:** a moderator approves dealers and merges products. Ownership of a dealer company is a direct
  conflict of interest, and it also creates a permission-resolution question (which role applies on which route).
- **Alternatives:** (a) prohibited and enforced at membership creation; (b) allowed with mandatory audit and a
  second-approver rule; (c) allowed without restriction.
- **Default in effect:** not enforced; recorded as an open risk in the security review.

## Q-06 — What are the exact legal obligations for personal data, advertising and retention?

- **Blocks:** LEGAL, DB (retention), FE (consent copy)
- **Why it matters:** the TZ requires a privacy policy and consent `[FROM_TZ §17.3]` but does not specify retention
  periods, lawful basis, or advertising labeling rules under Uzbek law. Retention values drive schema policy and
  deletion jobs.
- **Alternatives:** none technical; requires legal counsel.
- **Default in effect:** proposed retention — `searches` 180 days, `contact_events` 24 months, `audit_logs` 5 years,
  `import_jobs` files 30 days. All marked `[PROPOSED]`, not implemented in code.

## Q-07 — Are advertising placements paid, and how is "Advertisement" labeling enforced?

- **Blocks:** BE, FE
- **Owner:** product owner
- **Why it matters:** the ranking rule already says sponsored results must be labeled and bounded
  `[FROM_TZ §4.6]`. Whether an ad is sold, bartered, or house inventory changes the admin workflow and reporting, not
  the display rule.
- **Default in effect:** every placement is labeled; `is_paid` is recorded; no billing for ads in the MVP.

## Q-08 — What are the Free plan's limits, and is a trial separate from Free?

- **Blocks:** DB (seed data), BE
- **Why it matters:** the TZ only says "cheklangan mahsulotlar" for Free and gives prices for Start/Standard/Business
  `[FROM_TZ §11]`. Two concepts are currently conflated: a time-limited trial and a permanently free plan.
- **Alternatives:** (a) Free plan with hard limits, no trial; (b) 14-day trial of Standard, then Free; (c) both, with
  trial-once-per-company.
- **Default in effect:** (c) with `trial.days=14` and Free limits `{products: 10, staff: 1, import: false}` —
  explicitly `[PROPOSED]` and seedable.

## Q-09 — What are the RPO/RTO targets?

- **Blocks:** infrastructure, not schema
- **Why it matters:** backup frequency and restore drills cannot be designed without a target. Daily backups are
  required `[FROM_TZ §14.6]`, but a daily backup implies up to 24 h data loss.
- **Alternatives:** (a) RPO 24 h / RTO 8 h (daily dump); (b) RPO 1 h / RTO 2 h (WAL archiving).
- **Default in effect:** (a) documented; `[OPEN_QUESTION]`.

## Q-10 — Should price history be retained forever?

- **Blocks:** DB (growth), LEGAL
- **Why it matters:** `offer_price_history` is append-only and grows with every price update `[FROM_TZ §14.2]`. At
  120 000 offers and weekly updates that is ~6 M rows/year — manageable, but the retention rule must be explicit
  before the table is created, because deleting history later contradicts the append-only rule.
- **Alternatives:** (a) forever; (b) 5 years then archive to cold storage; (c) aggregate older than 2 years.
- **Default in effect:** (a) forever; no deletion path is implemented.

## Q-11 — Do staff permissions need to be branch-scoped?

- **Blocks:** DB (optional column), BE
- **Why it matters:** `company_members` grants permissions across the whole company, so a manager at the Chust branch
  can edit Namangan prices. The TZ does not require branch scoping; distributors with many branches may expect it.
- **Alternatives:** (a) company-wide only (current); (b) `company_members.branch_id NULL` = all branches; (c) a
  separate branch-membership table.
- **Default in effect:** (a). Documented as a deliberate limitation.

## Q-12 — Is the public price history endpoint allowed?

- **Blocks:** BE, FE
- **Why it matters:** price dynamics are valuable to stores and to competitors. `GET /products/:id/price-history` is
  documented as possibly restricted.
- **Alternatives:** (a) public aggregate only (min/median over time, no dealer identity); (b) dealer-specific history
  visible to the dealer and admins only; (c) fully public.
- **Default in effect:** (b) for dealer identity, (a) for aggregates — `[PROPOSED]`.
- **Risk:** (c) is a price-scraping vector and undermines dealers' willingness to publish.

## Q-13 — Is in-platform ordering or payment for goods ever intended?

- **Blocks:** product strategy
- **Why it matters:** it is explicitly out of MVP `[FROM_TZ §15]`. If it is planned for phase 2, some schema choices
  (offer identity, price validity) would be made differently now, and a `[DEFERRED]` note would be added rather than
  a redesign later.
- **Alternatives:** (a) never — catalog + contact only; (b) phase 2+ with a separate order module; (c) not decided.
- **Default in effect:** (a) for the documented roadmap; no speculative tables are created.

## Q-14 — What is the freshness notification cadence?

- **Blocks:** BE (notifications)
- **Why it matters:** the TZ requires that a dealer be warned before an offer is excluded, but not how often. Too
  frequent is spam; too rare means offers silently drop out of search.
- **Alternatives:** (a) once per threshold crossing (7 d, 14 d); (b) a daily digest; (c) both.
- **Default in effect:** (a), once per crossing, with deduplication by threshold and offer.

## Q-15 — Which branch offer wins when two branches cover the same store region?

- **Blocks:** BE (search resolution)
- **Owner:** product owner
- **Why it matters:** the "branch over company-wide" rule in D-11 resolves the branch-vs-company case, but not the
  branch-vs-branch case. One company may have two branches (for example Namangan and Chust) whose `offer_regions`
  both include the store's district, each with its own price for the same product. Without a tie-break the dealer's
  displayed price depends on query plan order, and the "lowest price" number becomes non-deterministic.
- **Alternatives:**
  - (a) keep **one offer per company** in results and choose the **lowest normalized price** among eligible branch
    offers; tie-break by latest `last_price_updated_at`, then offer `id` for determinism.
  - (b) show the branch closest to the store (requires distance, not in the MVP).
  - (c) count the company once per branch, showing the same dealer twice (rejected: it breaks the dealer count and the
    TZ's "one dealer" presentation).
- **Default in effect:** (a) `[PROPOSED]`, recorded in `BUSINESS_LOGIC.md` §3. It is deterministic and picks the
  price the store would most likely act on, but it can display a branch other than the nearest one.
- **Decision needed:** confirm (a), or request a different tie-break. Does not block the schema; blocks the final
  search-resolution test.

## Q-16 — Should `out_of_stock` offers appear in search results?

- **Blocks:** BE, FE (display only)
- **Owner:** product owner
- **Why it matters:** `availability_status ∈ {in_stock, out_of_stock, on_order}` is dealer-declared
  `[FROM_TZ §5.4]` and is **not** part of the public visibility predicate (`DATABASE_RULES` §3.1), so today an
  out-of-stock offer is shown. If the business expects unavailable products to disappear, the visibility predicate
  changes and the dealer count changes with it.
- **Alternatives:** (a) show with an "out of stock" label and rank lower; (b) hide from public search by default,
  with an availability filter to include them; (c) hide always.
- **Default in effect:** (a) `[PROPOSED]` — availability is a display attribute, not an eligibility gate, and D-11
  does not fall back from an out-of-stock branch offer to the company-wide offer (that would imply stock the branch
  did not declare).
- **Note:** this question was opened by the Q-01/Q-03 analysis; it does not block the schema.

---

## Q-17 — Is tuple-level grant revocation a separate operation?

- **Blocks:** BE
- **Owner:** product owner / technical lead
- **Status:** **Open** — recorded by Task 02.48-B2 (M-3); no behavior change made.
- **Why it matters:** `revokePermission(actorId, grantId)` revokes only the referenced grant row. A replacement or
  later grant for the same user+permission[+company] tuple stays active. Revoking an old grant id must not silently
  revoke a newer grant, and historical rows must stay intact.
- **Alternatives:**
  - **A — id-only revocation (current behavior).** Revoke exactly one row; keep history. Caller must revoke each
    active row it intends to remove.
  - **B — tuple-level revocation.** Add an explicit operation that revokes every active grant for a tuple, with its
    own audit and lock rules. This needs an owner/API decision and is **not** implemented.
- **Default in effect:** A. Tuple-level revocation is an unresolved contract and must not be inferred from the
  existing grantId-based operation.

---

## Q-18 — Is self-grant of a platform role forbidden?

- **Blocks:** BE
- **Owner:** product owner / technical lead
- **Status:** **Open** — recorded by Task 02.48-B3-R1 (L-E); no behavior change made.
- **Why it matters:** The approved self-grant ban applies to individual `user_permissions` grants. `UserRole` grants currently have no self-grant rule: a caller that passes `role:manage` authorization may grant a platform role to their own user id.
- **Alternatives:**
  - **A — keep current behavior (default).** The authorization provider controls who holds `role:manage`; the service adds no platform-role self-grant restriction.
  - **B — forbid platform-role self-grant.** Treat the actor's own user id as invalid for `grantPlatformRole`, matching the individual-permission self-grant ban.
- **Default in effect:** A. No platform-role self-grant restriction is implemented; this remains an owner decision.

## Q-19 — What is the access-token cryptographic and lifecycle contract?

- **Blocks:** BE (production token verification, login/refresh issuance)
- **Owner:** technical lead / security architect (with project owner for final TTL/cookie transport)
- **Status:** **Open** — Production Security Integration implemented a real AuthGuard but no production token verifier; protected routes fail closed until this is answered.
- **Why it matters:** The documentation fixes the access claims (`sub`, `sid`, `iat`, `exp`, `iss`) and a proposed 15-minute access lifetime, but `SECURITY_REVIEW.md` §2.3 records `alg` as not stated. Without an approved algorithm, key and issuer/audience contract, wiring a verifier would silently invent a token protocol.
- **Missing decisions:** (1) pinned JWT algorithm (`HS256` with a ≥256-bit secret or `RS256`/EdDSA) and rejection of `none`/algorithm confusion; (2) key format, secret/key storage, rotation and overlapping `kid` procedure; (3) expected `iss` and `aud` values and validation rules; (4) final access-token TTL (15 min is `[PROPOSED]`); (5) whether web uses the proposed httpOnly cookie transport or the currently implemented `Authorization: Bearer` header only (cookie auth is `[PROPOSED]`; CORS credentials remain false); (6) refresh-token signing/hash/rotation implementation contract is separate and remains unapproved beyond the approved policy decisions.
- **Implemented boundary:** `ACCESS_TOKEN_VERIFIER` (`apps/api/src/auth/access-token-verifier.ts`) is the only token-verification seam. The default verifier rejects every token and the guard returns 401 `AUTH_INVALID_TOKEN`. No token issuance endpoint exists yet.
- **Recommendation:** Approve one algorithm/key contract (prefer asymmetric `EdDSA`/`RS256` with rotated keys, or `HS256` with a ≥256-bit secret in a secret store), explicit issuer/audience values, 15-minute access TTL, and Bearer header for API clients; then implement and test the verifier and login/refresh flows before production.
- **Default in effect:** Fail closed (no production verifier).

---

## Summary

| Question | Blocks | Severity if unanswered |
|---|---|---|
| Q-01 branch pricing | DB, BE | Blocks the default offer-resolution rule; recommendation D-09 |
| Q-02 currency | DB, BE | Blocks a `CHECK` constraint only; recommendation D-10 |
| Q-03 precedence | BE | Blocks deterministic dealer count/price; recommendation D-11 |
| Q-04 SMS provider / requestContact | BE, LEGAL | Blocks registration implementation |
| Q-05 moderator ownership | BE, LEGAL | Policy risk, not a blocker |
| Q-06 legal retention | LEGAL, DB | Blocks deletion jobs |
| Q-07 ad monetization | BE, FE | Blocks ad reporting |
| Q-08 Free plan limits | DB, BE | Blocks seed data |
| Q-09 RPO/RTO | infra | Blocks backup design |
| Q-10 price history retention | DB, LEGAL | Blocks a deletion policy |
| Q-11 branch-scoped staff | DB, BE | Optional feature |
| Q-12 public price history | BE, FE | Blocks one endpoint |
| Q-13 orders in future | strategy | Blocks deferral notes only |
| Q-14 freshness notifications | BE | Blocks notification cadence |
| Q-15 branch-vs-branch resolution | BE | Blocks the final search-resolution test |
| Q-16 out-of-stock visibility | BE, FE | Blocks display and count semantics |
| Q-17 tuple-level grant revocation | BE | id-only revocation is the current default; tuple-wide revocation needs an owner decision |
| Q-18 platform-role self-grant | BE | no restriction is implemented; needs an owner decision |
| Q-19 access-token cryptographic contract | BE | production verifier/issuance blocked; AuthGuard fails closed |

Q-01, Q-02 and Q-03 block the first schema migration. Each now has a documented recommendation (D-09, D-10, D-11)
that can be implemented, but **none is accepted** — the project owner has not approved them. Q-15 and Q-16 were opened
by this analysis: Q-15 blocks the final search-resolution test, Q-16 affects display and dealer-count semantics.
Q-04 and Q-08 block their modules, not the schema. The rest are policy questions that can be answered during
implementation.
