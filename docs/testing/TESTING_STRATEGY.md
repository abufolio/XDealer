# Testing Strategy

The TZ requires functional testing, and acceptance is not met by a working UI alone `[FROM_TZ §18]`.

## 1. Test pyramid

```mermaid
flowchart TD
    E2E["Browser E2E (Playwright)<br/>critical flows"] --> API["API (Supertest)<br/>HTTP contracts"]
    API --> DB["DB integration (Testcontainers)<br/>Prisma + PostgreSQL 18"]
    DB --> U["Unit (Vitest)<br/>services, algorithms"]
    U --> S["Static checks<br/>typecheck, lint, dependency rules"]
```

| Level | Selected tool (ADR closure pending) | Scope | Speed |
|---|---|---|---|
| Static | `tsc`, ESLint, dependency-cruiser | Types, style, boundaries | Seconds |
| Unit | Vitest | Services, algorithms, validators | Seconds |
| API | Supertest (Vitest may run the suite) | Bootstrapped Nest app: HTTP routing, guards, auth, validation, contracts and errors | Minutes |
| DB integration | Testcontainers + PostgreSQL 18; real Prisma Client | Persistence, constraints, relations, transactions and repositories | Minutes |
| E2E | Playwright | Browser flows across Web and API: store, dealer and admin | Minutes |

**Status:** Technical Lead selected Vitest, Supertest, Testcontainers + PostgreSQL 18 and Playwright; ADR/project-owner
closure remains pending. These roles are separate even if Vitest is the common runner for Node-based suites. Redis
containers are not required while Redis is deferred. No full dependency compatibility is claimed before a package
manifest and lockfile exist.

## 2. What must be unit-tested

- Unit normalization/comparison (`price per piece`).
- Freshness state computation at boundaries (3/4, 7/8, 14/15).
- Product matching score decisions.
- Plan limit enforcement.
- Promotion validation.
- Authorization guards.
- Excel row validation.
- Error mapping.

## 3. What must be integration-tested

- Auth: OTP start/verify, refresh rotation, reuse detection.
- Offers: create/update, price history append, freshness reset.
- Search: filters, region scoping, unverified exclusion.
- Import: upload → validation → confirm → offers created.
- Subscriptions: create, manual confirm, expiry.
- Admin: dealer approve, product merge, complaint status.
- Authorization: cross-company denial.

## 4. What must be E2E-tested

Six MVP success steps `[FROM_TZ §22]`:

1. Dealer registers → company verified.
2. Dealer publishes products with price/min/region.
3. Store enters, searches a product.
4. Store compares offers in its region.
5. Store contacts a dealer.
6. Dealer sees views and contact statistics.

Mini App launch with `initData` is optional/deferred and is not a mandatory MVP E2E path. If separately approved,
add its security and browser/runtime checks then.

Prisma issue #31144 transaction regression tests are a separate production safety gate. Their execution and outcome
must be recorded independently; this general testing strategy does not claim they have passed.

## 5. Test data

- Seed: regions/districts (Namangan), categories, brands, plans.
- Factories for users, companies, dealers, products, offers.
- Isolated DB per integration run; truncate between tests.
- Fixed time injection for freshness tests (clock abstraction).

## 6. Determinism

- Never depend on the wall clock in unit tests.
- Never depend on external SMS/Telegram/payment in tests; use fakes.
- Fixed UUIDs where needed for assertions.

## 7. Coverage policy `[PROPOSED]`

| Area | Target |
|---|---|
| Changed lines | ≥ 70% |
| Business logic services | ≥ 80% |
| Critical auth/offers | ≥ 90% |
| UI components | smoke + key states |

Coverage is a signal, not a goal; a failing untested behavior is not acceptable because coverage is high.

## 8. Environment tests

- Staging runs the full E2E suite.
- Production smoke test after deploy (health, home, search).
- Restore drill in staging monthly.

## 9. Manual QA

- Responsive review at 360/390/768/1024/1440.
- Localization review (uz-Latn, ru).
- Admin and dealer cabinet walkthroughs.
- Accessibility spot checks.

## 10. Definition of done for tests

A feature is complete only when unit + integration tests pass and the E2E path is covered when the feature is
part of a critical flow.
