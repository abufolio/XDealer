# Future Phases

Phase 2 and beyond, from the TZ `[FROM_TZ §15]`. Each item is deliberately out of the MVP.

## 1. Phase 2 — planned next

| Item | Why it is phase 2 | Dependency |
|---|---|---|
| Android and iOS apps | Web first `[FROM_TZ §2.1, §15]` | Stable API |
| Automatic payment integration | Manual works in MVP | Payment provider contracts |
| Dealer management via Telegram bot | Bot is used for notifications first | Bot architecture |
| AI product-name matching | Moderator queue works first | Training data |
| Price dynamics analysis | Data accumulates over time | Price history volume |
| Dealer rating | Needs contact/view data | Analytics |
| Extended advertising cabinet | Basic ads in MVP | Ads module |
| Distributor API integration | Distributors need contracts | API versioning |
| ERP/CRM integration | Enterprise demand | Stable schema |

## 2. Phase 2 prerequisites

- MVP schema stable for 3+ months.
- Search performance measured at 100k offers.
- Provider agreements signed for payments.
- Legal review for data and advertising completed.
- Second launch region validated.

## 3. Phase 3 — possible, not committed

- Multi-country expansion.
- Advanced logistics and delivery (would change the product definition).
- In-platform ordering (a business decision, not a technical one).
- Dealer-to-dealer trading.
- Credit/nasiya workflows.
- Recommendation engine beyond rules.

`[OPEN_QUESTION]` Adding orders/payments for goods changes the product's core identity per `[FROM_TZ §22]`; this
requires an explicit owner decision and should not be assumed.

## 4. Architectural readiness now

The MVP already prepares, without implementing:

| Future item | Current preparation |
|---|---|
| Automatic payments | `subscription_payments.provider`, idempotent webhook design |
| Mobile apps | REST API with versioning |
| AI matching | `product_match_requests` + normalized names |
| Price analytics | Append-only `offer_price_history` |
| Dealer rating | `contact_events` + `searches` events |
| More regions | Normalized `regions/districts/cities` |
| Scale | Indexes + Redis + pagination |

## 5. What could force a rewrite (avoid)

- Embedding business logic in the frontend.
- Storing prices as FLOAT.
- Treating a dealer offer as a product.
- Duplicating Telegram business logic.
- Building microservices prematurely.

These are explicitly guarded against in the architecture and ADRs.
