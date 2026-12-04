# AI_CONTEXT — XDealer Project Memory

> Read this first. It is the entry point for any AI agent joining XDealer.
> Detailed documents are linked; do not duplicate them here.

## 1. Project identity

- **Name:** XDealer
- **Type:** B2B FMCG catalog platform `[FROM_TZ]`
- **Market:** Uzbekistan; **first region:** Namangan `[FROM_TZ]`
- **Status:** Documentation baseline v1.0. **No application code exists yet.**
- **Source of truth:** `docs/XDealer_Texnik_Topshiriq_TZ.pdf` (23 pages, read in full).

## 2. Business purpose

Connect retail stores with FMCG dealers in one catalog so stores can search a product, compare dealers' prices on
the same unit, filter by their region, and contact the dealer directly.

## 3. Target users

Grocery stores, minimarkets, retail outlets (demand side); dealers/distributors (supply side); platform
admin/moderator (governance).

## 4. MVP scope `[FROM_TZ §15]`

Store/dealer registration, dealer verification, canonical catalog, search + filters, dealer offers/prices,
phone/Telegram contact, Excel import, promotions, region filter, dealer cabinet, admin panel, contact statistics,
price freshness, responsive web, Telegram Mini App `[FROM_TASK_BRIEF]`.

## 5. Excluded from MVP `[FROM_TZ §15]`

In-platform ordering, in-platform payment for goods, delivery management, automatic warehouse stock,
credit/nasiya, dealer-to-dealer trading, complex logistics, Android/iOS apps (phase 2).

## 6. Technology stack `[FROM_TZ §8.3 + PROPOSED]`

Next.js + TypeScript + Tailwind + shadcn/ui; NestJS REST; PostgreSQL; Prisma; Redis + BullMQ; S3-compatible
storage; Docker + Nginx + Ubuntu; GitHub Actions; Sentry; grammY; Vitest + Supertest + Playwright.
See [ADR-001](decisions/ADR-001-TECHNOLOGY-STACK.md).

## 7. Architecture principles

Modular monolith, separation of concerns, SOLID, clear module boundaries, DB integrity, secure authN/authZ,
company-level isolation, API versioning, centralized errors, structured + audit logging, background jobs,
testability, maintainability, scalability without premature complexity.
See [ADR-002](decisions/ADR-002-MODULAR-MONOLITH.md), [SYSTEM_ARCHITECTURE](architecture/SYSTEM_ARCHITECTURE.md).

## 8. Core business entities

`users`, `companies`, `company_members`, `company_branches`, `stores`, `dealers`, `products`,
`product_barcodes`, `dealer_offers`, `offer_regions`, `offer_price_history`, `promotions`, `regions`,
`districts`, `contact_events`, `searches`, `plans`, `subscriptions`, `subscription_payments`, `advertisements`,
`complaints`, `notifications`, `audit_logs`, `system_settings`.

## 9. Critical business rules (never violate)

1. **Product ≠ Dealer Offer.** One canonical product; many offers.
2. **No duplicate products.** Match by barcode/brand/size; uncertain → moderator.
3. **Money is `DECIMAL(14,2)`** with separate currency; never FLOAT.
4. **Compare only compatible units.** Each product has one `dimension` (count/mass/volume) + `base_unit` +
   `base_quantity`; a box offer carries `pack_quantity` in base units. Mass and volume are never compared.
5. **Freshness:** 0–3d fresh, 4–7d update recommended, 8–14d stale, 15+d excluded; configurable.
6. **Unverified dealers are invisible** in public search.
7. **A dealer can only modify its own offers.** Stores cannot modify dealer data.
8. **Every price change appends history.**
9. **Products with offers are archived, never hard-deleted.**
10. **Company isolation:** every company-scoped query includes `company_id` from membership.

## 10. Database summary

UUID PKs, UTC timestamptz, per-table delete policy (`DATABASE_RULES` §8, not a global soft delete), many barcodes
per product with one primary, append-only price history, derived freshness, read-time normalized price, indexed
search.
See [DATABASE_DESIGN](database/DATABASE_DESIGN.md), [DATABASE_RULES](database/DATABASE_RULES.md),
[ER_DIAGRAM](database/ER_DIAGRAM.md), [DATA_DICTIONARY](database/DATA_DICTIONARY.md).

## 11. Backend module map

Auth, Users, Companies, CompanyMembers, Branches, Stores, Dealers, Products, Categories, Brands, Offers, Pricing,
Promotions, Geography, Favorites, Contacts, Imports, Notifications, Subscriptions, Payments, Advertisements,
Complaints, Analytics, Admin, Audit, Telegram, SystemSettings.
See [MODULES](backend/MODULES.md).

## 12. Frontend application map

One Next.js app: public store `/`, store account `/account`, dealer `/dealer`, admin `/admin`; Mini App reuses
the store experience. See [ROUTING](frontend/ROUTING.md), [SCREEN_INVENTORY](ui-ux/SCREEN_INVENTORY.md).

## 13. Telegram integration

Bot notifications + Mini App; backend verifies `initData`; same backend and business logic; no separate frontend.
See [TELEGRAM_ARCHITECTURE](architecture/TELEGRAM_ARCHITECTURE.md), [ADR-004](decisions/ADR-004-TELEGRAM-MINI-APP.md).

## 14. API conventions

`/api/v1`, JWT access + rotating refresh, RBAC + company-scoped authorization, DTO validation, unified error
envelope, pagination, rate limits, Swagger. See [API_CONVENTIONS](api/API_CONVENTIONS.md).

## 15. Security requirements

initData verification, OTP limits, refresh rotation, no cross-company access (404), audit logging, rate limiting,
secrets in env, HTTPS, CSRF/CORS rules. See [SECURITY_ARCHITECTURE](architecture/SECURITY_ARCHITECTURE.md).

## 16. Coding standards

- TypeScript strict; no `any` without justification.
- Controllers thin; services own rules; repositories own Prisma.
- DTO validation on every endpoint; typed API client on the frontend.
- No business logic in components.
- All user-facing strings localized (uz-Latn, ru).
- Meaningful names, small functions, tests next to code.
- Comments explain "why", not "what".
- Never log secrets, OTP, tokens, or raw `initData`.

## 17. Testing requirements

Unit (Vitest), integration (Supertest + test DB), E2E (Playwright), security IDOR suite, 15 acceptance scenarios.
See [TESTING_STRATEGY](testing/TESTING_STRATEGY.md), [TEST_CASES](testing/TEST_CASES.md),
[QUALITY_GATES](testing/QUALITY_GATES.md).

## 18. Deployment overview

Docker Compose on Ubuntu + Nginx; staging and production separated; daily backups with restore drills; Sentry +
metrics. See [DEPLOYMENT](infrastructure/DEPLOYMENT.md), [BACKUP_AND_RECOVERY](infrastructure/BACKUP_AND_RECOVERY.md).

## 19. Important architectural decisions

| ADR | Decision | Status |
|---|---|---|
| [ADR-001](decisions/ADR-001-TECHNOLOGY-STACK.md) | Stack | Proposed |
| [ADR-002](decisions/ADR-002-MODULAR-MONOLITH.md) | Modular monolith | Proposed |
| [ADR-003](decisions/ADR-003-DATABASE-DESIGN.md) | Product vs. offer model | Proposed |
| [ADR-004](decisions/ADR-004-TELEGRAM-MINI-APP.md) | Mini App reuse | Proposed |
| [ADR-005](decisions/ADR-005-SEARCH-STRATEGY.md) | PostgreSQL search | Proposed |

Architecture review (2026-12-04): [REVIEW_REPORT](architecture-review/REVIEW_REPORT.md),
[ARCHITECTURE_DECISIONS](architecture-review/ARCHITECTURE_DECISIONS.md) (D-01…D-08, all Proposed),
[REMEDIATION_PLAN](architecture-review/REMEDIATION_PLAN.md), [OPEN_QUESTIONS](architecture-review/OPEN_QUESTIONS.md).

## 20. Unresolved questions

- Which SMS provider? Which map provider (2GIS/Yandex/Google)?
- Can Telegram `requestContact` replace SMS OTP?
- Legal: exact personal-data and advertising obligations, retention periods.
- Should moderators be allowed to own dealer companies?
- Currency: multi-currency policy.
- RPO/RTO targets.
- Whether adding orders/payments for goods is ever intended (it would change the product).

Full list with alternatives and defaults in effect: [OPEN_QUESTIONS](architecture-review/OPEN_QUESTIONS.md) — Q-01…Q-16.
P0 recommendations (all still Proposed): D-09 optional branch pricing, D-10 UZS-only with `currency` retained,
D-11 eligible-branch precedence with a scope-limited company-wide fallback.

## 21. Current development status

- Documentation: baseline plus architecture review (73 documents; 65 before the review).
- Review verdict: conditionally ready for schema implementation; Q-01, Q-02 and Q-03 are owner decisions still open,
  each with a documented recommendation (D-09…D-11) that is not yet approved.
- Schema: designed, not implemented.
- Code: none.
- Next step: resolve P0 owner decisions (RM-14…RM-16), then implement the stage 1 schema.

## 22. Rules for AI agents

1. Read `docs/README.md` and this file before coding.
2. Read the relevant architecture document.
3. Inspect existing code before modifying it.
4. Follow accepted ADRs; do not rewrite the architecture without approval.
5. Never silently change a business rule — mark it `[PROPOSED]` or `[OPEN_QUESTION]`.
6. Never add a dependency without justification.
7. Never duplicate existing functionality (especially Telegram vs. web).
8. Never bypass authorization or trust frontend identity.
9. Never change the schema without a migration plan.
10. Update the relevant docs after meaningful changes.
11. Report assumptions and unresolved decisions.
12. Do not implement features outside the approved MVP scope.
13. Do not delete historical documentation or the original PDF.
14. Do not introduce microservices without an ADR.
15. Do not change the technology stack without an ADR.
