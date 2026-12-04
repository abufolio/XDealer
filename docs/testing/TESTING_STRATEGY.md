# Testing Strategy

The TZ requires functional testing, and acceptance is not met by a working UI alone `[FROM_TZ §18]`.

## 1. Test pyramid

```mermaid
flowchart TD
    E2E["E2E (Playwright)<br/>critical flows"] --> I["Integration (Supertest + test DB)<br/>API + DB"]
    I --> U["Unit (Vitest)<br/>services, algorithms"]
    U --> S["Static checks<br/>typecheck, lint, dependency rules"]
```

| Level | Tool | Scope | Speed |
|---|---|---|---|
| Static | `tsc`, ESLint, dependency-cruiser | Types, style, boundaries | Seconds |
| Unit | Vitest | Services, algorithms, validators | Seconds |
| Integration | Vitest + Supertest + Testcontainers | API routes + real Postgres/Redis | Minutes |
| E2E | Playwright | Browser flows (web/Mini App) | Minutes |

`[PROPOSED]` Vitest is the recommended runner (Jest is an acceptable TZ alternative `[FROM_TZ §8.3]`).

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

Plus: Mini App launch with mocked `initData` `[PROPOSED]`.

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
