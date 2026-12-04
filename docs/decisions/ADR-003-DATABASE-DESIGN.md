# ADR-003 — Database Design: Canonical Product vs. Dealer Offer

- **Status:** Proposed (awaiting project-owner approval)
- **Date:** 2026-12-03
- **Related:** [DATABASE_DESIGN](../database/DATABASE_DESIGN.md),
  [DATABASE_RULES](../database/DATABASE_RULES.md), [ER_DIAGRAM](../database/ER_DIAGRAM.md)

## Context

The TZ defines the system's core value as: one canonical product catalog, separate dealer offers, and price
freshness control `[FROM_TZ §21, §22]`. It also requires DECIMAL money, UUIDs, UTC, soft delete, unique barcodes
and price history `[FROM_TZ §7.2]`.

The same physical product may be entered as `Coca Cola 1.5`, `Koka kola 1,5 l`, `Coca-Cola 1500 ml`,
`Кока кола 1.5л` and must remain one product `[FROM_TZ §14.1]`.

## Problem

How should products, dealer offers, units, prices and history be modeled so that comparison is correct and
duplicates are prevented?

## Considered alternatives

1. **Canonical `products` + `dealer_offers` (chosen).**
2. One table per dealer's product rows (listing per dealer, no shared product).
3. Product table with price columns per dealer.
4. No unit normalization; compare raw prices.

## Decision

> Amended 2026-12-04 after [architecture review](../architecture-review/REVIEW_REPORT.md): items 2, 3, 5 and 9 were
> corrected (AR-01, AR-02, AR-04, AR-11). The business model is unchanged.

1. `products` is the canonical catalog. One row per real product, UUID, unique barcode, translations, images, search
   aliases.
2. `dealer_offers` is owned by `company_id` (the dealer company) with an optional `branch_id`, and carries `price`,
   `currency`, `selling_unit`, `pack_quantity`, `min_order_qty`/`min_order_unit`, regions, availability, validity and
   freshness. `dealers` is a 1:1 profile of `companies`, not an owner.
3. Uniqueness is per scope, not global: one active company-wide offer per product, and one active offer per branch per
   product (two partial unique indexes). `selling_unit` is not part of the key.
4. `offer_price_history` is append-only, with `source` and `reason`.
5. Measurement uses three dimensions (`count`, `mass`, `volume`) with base units (`piece`, `gram`, `milliliter`);
   `box` is packaging converted through `pack_quantity`; comparison happens only within one product, at 6 decimals.
6. Uncertain product matches go to `product_match_requests`; moderator decides. No auto-merge.
7. Products are archived, never deleted when offers exist.
8. Money is `DECIMAL(14,2)` + `currency char(3)`; currency is never converted.
9. Offer lifecycle (`status`: `active`/`archived`) is separate from price freshness (`freshness`), which is derived
   from `last_price_updated_at`.

## Rationale

- Separating product and offer is the only model that supports price comparison without duplicating the catalog.
- Unit normalization prevents the exact error the TZ warns about `[FROM_TZ §4.5]`.
- Append-only history enables future price-dynamics analysis `[FROM_TZ §14.2]`.
- Moderator-gated matching is safer than probabilistic auto-merging at MVP.

## Consequences

**Positive:** correct comparison, one product ID, auditable prices, ready for analytics.

**Negative / trade-offs:**
- Dealer UX requires selecting an existing product first (a deliberate constraint).
- Matching remains partially manual until AI matching (phase 2).
- A box offer needs a `pack_quantity` snapshot for reliable conversion, and the dealer must supply it.
- A dealer cannot publish two different price units for the same product as two offers; if that becomes a real need,
  it is an additive `offer_price_tiers` migration ([DATABASE_RULES §2](../database/DATABASE_RULES.md)).

## Risks

| Risk | Mitigation |
|---|---|
| Dealers create duplicates via requests | Moderator review + similarity signals |
| Missing `pack_quantity` on a box offer | Rejected at write time (`OFFER_PACK_QUANTITY_REQUIRED`) |
| Price history grows large | Retention policy `[OPEN_QUESTION]` Q-10 |
| Cross-currency comparison | Not supported in MVP; currency filter and a UZS CHECK, recommended in D-10 (Q-02) |
| Two branches of one company publishing the same product | Supported by design (partial unique per branch) |
| Two conflicting prices from one company for one product | Prevented by scope uniqueness |

## Alternatives rejected

- Alternative 2 destroys the canonical catalog and makes comparison a text-matching problem.
- Alternative 3 creates sparse columns and does not scale to many dealers.
- Alternative 4 is directly prohibited by the TZ.
