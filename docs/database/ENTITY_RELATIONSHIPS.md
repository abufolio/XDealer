# Entity Relationships

Textual model of the relationships. Diagram: [ER_DIAGRAM.md](ER_DIAGRAM.md). Uniqueness and enum rules:
[DATABASE_RULES.md](DATABASE_RULES.md).

> Corrected 2026-12-04: offers and other dealer-owned rows are owned by `companies`, not by the `dealers` profile
> table (AR-02).

## 1. Identity

| Relationship | Cardinality | Notes |
|---|---|---|
| users → user_sessions | 1:N | One session per login; carries `auth_method`, expiry and revocation. |
| users → refresh_tokens | 1:N | Per session; rotated. |
| users → user_roles → roles | N:M | Platform-scoped roles. |
| users → user_permissions → permissions | N:M | Per-user exceptions, optionally company-scoped. |
| roles → role_permissions → permissions | N:M | Permission grants. |
| users → otp_codes (by phone) | 1:N | OTP is by phone, not user. |

## 2. Tenancy

| Relationship | Cardinality | Notes |
|---|---|---|
| users ↔ companies (via company_members) | N:M | User may belong to several companies `[FROM_TZ §3.1]`. |
| companies → company_branches | 1:N | Distributor may have branches `[FROM_TZ §14.4]`. |
| companies → stores | 1:0..1 | Store profile. |
| companies → dealers | 1:0..1 | Dealer profile (no status of its own). |
| companies → company_members | 1:N | Each with a role. |
| company_members → roles | N:1 | Company-scoped role. |
| companies → dealer_service_regions | 1:N | Service envelope `[FROM_TZ §5.7]`. |

## 3. Catalog

| Relationship | Cardinality | Notes |
|---|---|---|
| categories → categories | 1:N (parent) | Main → subcategory, two levels. |
| categories → category_translations | 1:N | Per locale. |
| categories → products | 1:N | |
| brands → brands | 1:N (merged_into) | Duplicate merge. |
| brands → products | 1:N | |
| products → product_translations | 1:N | Per locale; stores the normalized name. |
| products → product_barcodes | 1:N | Barcode unique globally; many per product allowed. |
| products → product_images | 1:N | |
| products → product_search_terms | 1:N | Aliases/synonyms for search. |
| products → products (merged_into) | 1:N | Merge target. |
| companies → product_match_requests | 1:N | Dealer requests a new product. |
| product_match_requests → products | N:0..1 | After approval. |

## 4. Offers and pricing

| Relationship | Cardinality | Notes |
|---|---|---|
| companies (dealer) → dealer_offers | 1:N | The company owns the offer. |
| company_branches → dealer_offers | 1:N (optional) | `branch_id NULL` = company-wide offer. |
| products → dealer_offers | 1:N | Many offers per product `[FROM_TZ §5.4]`. |
| dealer_offers → offer_regions | 1:N | Many regions per offer; subset of the dealer's envelope. |
| regions → offer_regions | 1:N | |
| dealer_offers → offer_price_history | 1:N | Append-only, `RESTRICT`. |
| dealer_offers → promotions | 1:N (optional) | A promotion discounts one offer. |
| products → promotions | 1:N (optional) | When the promotion is product-level. |
| dealer_service_regions → offer_regions | 1:N (invariant) | Effective set ⊆ envelope, enforced at write time. |

Uniqueness:

| Scope | Rule |
|---|---|
| Company-wide offer | at most one active offer per `(company_id, product_id)` |
| Branch offer | at most one active offer per `(branch_id, product_id)` |
| Archived offers | excluded from both rules (history is kept) |

## 5. Engagement

| Relationship | Cardinality | Notes |
|---|---|---|
| users → favorites | 1:N | Products/dealers/offers. |
| users → recently_viewed | 1:N | Unique per product; pruned to 20. |
| users → contact_events | 1:N | Store user presses. |
| dealer_offers → contact_events | 1:N | Which offer was contacted. |
| companies (dealer) → contact_events | 1:N | Receive contacts (`dealer_company_id`). |
| users → searches | 1:N (nullable) | Guest hash possible. |

## 6. Billing

| Relationship | Cardinality | Notes |
|---|---|---|
| plans → subscriptions | 1:N | Dealer subscribes. |
| companies → subscriptions | 1:N (one live) | Enforced by a partial unique index over pending_activation/trial/active/past_due. |
| subscriptions → subscription_payments | 1:N | One payment intent per activation/renewal. |

Lifecycle: [DATABASE_RULES §11](DATABASE_RULES.md).

## 7. Governance

| Relationship | Cardinality | Notes |
|---|---|---|
| companies → advertisements | 1:N | Optional sponsor. |
| users → complaints | 1:N | Reporter. |
| complaints → [dealer/product/offer/price] | polymorphic | Target type + id. |
| users → notifications | 1:N | |
| users → audit_logs | 1:N (actor) | Append-only; `actor_type=system` when no user. |

## 8. Ops

| Relationship | Cardinality | Notes |
|---|---|---|
| companies → import_jobs | 1:N | Excel imports. |
| import_jobs → import_job_errors | 1:N | Row errors. |
| users → export_jobs | 1:N | |

## 9. Referential rules

- `dealer_offers.company_id` → `companies.id` `ON DELETE RESTRICT`.
- `dealer_offers.branch_id` → `company_branches.id` as part of the composite FK
  `(branch_id, company_id) → company_branches(id, company_id)` `ON DELETE RESTRICT`.
- `dealer_offers.product_id` → `products.id` `ON DELETE RESTRICT` (archive, never delete).
- `offer_price_history.offer_id` → `dealer_offers.id` `ON DELETE RESTRICT`. History is never cascaded away.
  (The previous open question about `CASCADE` is resolved: no cascade.)
- `product_barcodes.product_id` → `products.id` `ON DELETE RESTRICT`; barcodes move only via the documented merge
  algorithm ([DATABASE_RULES §5.1](DATABASE_RULES.md)).
- `subscriptions.company_id` → `companies.id` `ON DELETE RESTRICT`.
- `subscription_payments.subscription_id` → `subscriptions.id` `ON DELETE RESTRICT`.
- Deleting a company uses soft delete (`status='inactive'`); offers and history are preserved.
- `ON DELETE CASCADE` is allowed only for `import_job_errors`, `role_permissions` and `product_search_terms`.

## 10. Ownership and aggregation roots

- `companies` is the tenancy root. Every company-scoped table is reachable from `company_id`.
- `products` is the catalog root; offers and references point to it.
- `offers`/`dealer_offers` is the comparison root; price history and contact events hang from it.
- `plans`/`subscriptions` are the monetization root; payment history hangs from subscriptions.
- `dealers` and `stores` are profiles, never roots.
