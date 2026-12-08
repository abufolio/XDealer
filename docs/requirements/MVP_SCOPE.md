# MVP Scope

Source: `[FROM_TZ §15]`, `[FROM_TZ §22]`, and current explicit project-owner scope direction.

The boundary is strict. The TZ states it explicitly so the project is not over-complicated.

## 1. Mandatory in the first version `[FROM_TZ §15]`

| # | Capability | Doc |
|---|---|---|
| 1 | Store and dealer registration | [FUNCTIONAL §1–2](FUNCTIONAL_REQUIREMENTS.md) |
| 2 | Admin dealer verification | [ADMIN_ENDPOINTS](../api/ADMIN_ENDPOINTS.md) |
| 3 | Canonical product catalog | [DATABASE_DESIGN](../database/DATABASE_DESIGN.md) |
| 4 | Product search and filtering | [PRODUCT_ENDPOINTS](../api/PRODUCT_ENDPOINTS.md) |
| 5 | Dealer prices and offers | [DEALER_ENDPOINTS](../api/DEALER_ENDPOINTS.md) |
| 6 | Contact dealer by phone and Telegram | [DATA_FLOW](../architecture/DATA_FLOW.md) |
| 7 | Excel product upload | [BUSINESS_LOGIC](../backend/BUSINESS_LOGIC.md) |
| 8 | Promotions module | [BUSINESS_REQUIREMENTS BR-025](BUSINESS_REQUIREMENTS.md) |
| 9 | Region filter | [MAPS](../integrations/MAPS.md) |
| 10 | Dealer cabinet | [SCREEN_INVENTORY](../ui-ux/SCREEN_INVENTORY.md) |
| 11 | Admin panel | [ADMIN_ENDPOINTS](../api/ADMIN_ENDPOINTS.md) |
| 12 | Contact statistics | [DATA_FLOW](../architecture/DATA_FLOW.md) |
| 13 | Price freshness control | [DATABASE_RULES](../database/DATABASE_RULES.md) |
| 14 | Responsive web design | [RESPONSIVE_DESIGN](../frontend/RESPONSIVE_DESIGN.md) |

## 2. Phase 2 — next development `[FROM_TZ §15]`

- Android and iOS apps.
- Automatic payment integration.
- Dealer management via Telegram bot.
- AI-based product name matching.
- Price dynamics analysis.
- Dealer rating.
- Extended advertising cabinet.
- API integration for large distributors.
- ERP and CRM integration.

Telegram Mini App is optional/deferred and is not a committed MVP or Phase 2 deliverable without a separate scope
decision. This does not defer Telegram contact or notifications required by the TZ.

## 3. Explicitly not in the MVP `[FROM_TZ §15]`

These are the hard exclusions. They appear in the product documentation only to define the boundary.

| Excluded | Why it matters architecturally |
|---|---|
| In-platform order placement | No order entity, no cart, no checkout, no order state machine. |
| In-platform payment (for goods) | Only dealer subscription payments exist. |
| Delivery management | No shipment, route, driver or tracking entities. |
| Automatic warehouse stock | No stock ledger; availability is a dealer-declared state. |
| Credit / nasiya (installment) | No credit ledger, no debt tracking. |
| Dealer-to-dealer trading | No resale or B2B order between dealers. |
| Complex logistics | Map shows address and service districts only. |

**Important:** The absence of orders/payments/delivery is not a temporary limitation to be added later without
care. The TZ §22 states that the product's value is the canonical catalog, offer comparison and price freshness
`[FROM_TZ §22]`. Adding ordering later is a business decision that would change the product definition, and is
`[OPEN_QUESTION]` for the project owner.

## 4. MVP success definition `[FROM_TZ §22]`

When XDealer MVP launches, this end-to-end flow must work:

1. A dealer registers — its company is verified.
2. It publishes products to the catalog — price, minimum quantity and region.
3. A store enters the platform — searches a product and finds dealers.
4. It compares prices — sees dealer offers in its own region.
5. It contacts the dealer — by phone or Telegram.
6. The dealer measures the result — sees views and contact statistics.

## 5. Acceptance boundary

Every MVP item above maps to at least one acceptance scenario in
[ACCEPTANCE_CRITERIA.md](ACCEPTANCE_CRITERIA.md) and one test case in
[testing/TEST_CASES.md](../testing/TEST_CASES.md).

## 6. Delivery scope `[FROM_TZ §20]`

The developer must hand over frontend and backend source, DB schema, Swagger docs, admin/dealer guides, deployment
and backup docs, `.env.example`, migrations, test results and domain/server documentation. Code, domain, server and
database must live in accounts controlled by the client; transfer and usage rights are fixed in the contract.
