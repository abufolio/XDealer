# Functional Requirements

Each `FR-xxx` is a testable behavior. Traceability to [BUSINESS_REQUIREMENTS.md](BUSINESS_REQUIREMENTS.md)
and, where relevant, to modules in [backend/MODULES.md](../backend/MODULES.md).

Priority: **M** = MVP mandatory `[FROM_TZ §15]`, **P2** = beyond MVP/deferred (not a delivery commitment without
scope approval), **X** = excluded from MVP.

## 1. Authentication and registration

| ID | Requirement | Priority | BR |
|---|---|---|---|
| FR-001 | Register by phone number; the system sends an OTP over SMS. | M | BR-019 |
| FR-002 | Verify the OTP, then collect first/last name and choose user type (store or dealer). | M | BR-019 |
| FR-003 | OTP codes expire after a limited time; resend is rate-limited; repeated wrong attempts cause temporary block. | M | BR-019, BR-044 |
| FR-004 | Password stored with a strong hashing algorithm (Argon2id or bcrypt cost ≥12). | M | BR-044 |
| FR-005 | Issue JWT access token and rotating refresh token per session. | M | BR-008, BR-044 |
| FR-006 | Guest can browse the catalog; favorites and personal statistics require login. | M | BR-008 |
| FR-007 | A user can belong to multiple companies; permissions are evaluated per company. | M | BR-009 |
| FR-008 | Admin cabinet supports 2FA where available. | P2 | BR-044 |
| FR-009 | Optional Mini App login via initData verification, linking to an existing phone account, if separately approved. | P2 | BR-049 |

## 2. Company, store, dealer profiles

| ID | Requirement | Priority | BR |
|---|---|---|---|
| FR-010 | Store registration creates a store profile: name, phone, region, district, address. | M | BR-018 |
| FR-011 | Dealer registration captures company name, STIR, legal address, activity region, responsible person, phone, Telegram, logo, description, product categories. | M | BR-019 |
| FR-012 | Dealer registration state machine: `pending → verified | rejected | suspended | inactive`. | M | BR-019 |
| FR-013 | Unverified/rejected/suspended dealers' products never appear in public search. | M | BR-019 |
| FR-014 | Owner can invite staff with role Owner/Manager/Operator; each action is recorded. | M | BR-027 |
| FR-015 | A company can have several branches, each with its own address and regions. | M | BR-042 |
| FR-016 | Dealer declares service regions (region, district, city, delivery zone). | M | BR-026 |
| FR-017 | A dealer can serve several regions. | M | BR-026 |
| FR-018 | Store profile has notification settings and preferred language. | M | BR-018 |
| FR-019 | Dealer can upload a company logo to S3-compatible storage. | M | BR-019 |

## 3. Canonical product catalog

| ID | Requirement | Priority | BR |
|---|---|---|---|
| FR-020 | Products have one canonical record with a stable UUID and never duplicate per dealer. | M | BR-039 |
| FR-021 | Product fields: name, brand, category, volume/weight, unit, packaging type, barcode(s), units per box, description, images. | M | BR-013 |
| FR-022 | Product names are stored in `product_translations` (uz-Latn, ru) and searched across languages. | M | BR-011 |
| FR-023 | Barcode is unique per product; duplicates are rejected at write time. | M | BR-039 |
| FR-024 | Dealer adding a product must select from the canonical catalog first. | M | BR-021 |
| FR-025 | If not found, dealer submits a `product_match_requests` entry for moderator review. | M | BR-021 |
| FR-026 | Matching uses normalized name + barcode + brand + size + unit + packaging similarity. | M | BR-039 |
| FR-027 | Uncertain matches are never auto-merged; they go to moderator. | M | BR-039 |
| FR-028 | Admin can merge duplicate products; offers and history are re-pointed, source product archived. | M | BR-030 |
| FR-029 | Admin can hide/archive an incorrect product without losing its offers or statistics. | M | BR-030 |
| FR-030 | Product card shows dealer count, lowest advertised price and last update time. | M | BR-013 |
| FR-031 | Product detail shows all dealers, prices, minimum order, service regions, contacts, promotions. | M | BR-014 |

## 4. Dealer offers and pricing

| ID | Requirement | Priority | BR |
|---|---|---|---|
| FR-032 | Dealer creates one offer per (product, scope) — company-wide or branch — with price, currency, minimum order, selling unit and pack quantity, delivery terms, regions, validity. | M | BR-022 |
| FR-033 | Price is stored as `DECIMAL(14,2)` with a separate currency code; never FLOAT. | M | BR-022 |
| FR-034 | A product carries `dimension` (count/mass/volume), `base_unit` and `base_quantity`; an offer's `selling_unit` ∈ {piece, box, gram, kilogram, milliliter, liter}. | M | BR-022 |
| FR-035 | Comparison is only within one dimension; the system converts box↔piece using the product's `base_quantity` and the offer's `pack_quantity`. Mass and volume are never compared. | M | BR-015 |
| FR-036 | Every price change appends to `offer_price_history` with old price, new price, actor and timestamp. | M | BR-040 |
| FR-037 | Creating/updating a price sets `last_price_updated_at = now()` and recomputes freshness. | M | BR-023 |
| FR-038 | Freshness thresholds are configurable in `system_settings` by admin. | M | BR-023 |
| FR-039 | Offer freshness state: `fresh` (0–3d), `update_recommended` (4–7d), `stale` (8–14d), `excluded` (15+d). | M | BR-023 |
| FR-040 | Stale offers are either shown with a clear warning or hidden from search according to settings. | M | BR-023 |
| FR-041 | When a dealer updates a price, the offer becomes active again. | M | BR-023 |
| FR-042 | A dealer cannot modify another dealer's price (enforced server-side). | M | BR-009 |
| FR-043 | An offer can target multiple regions/districts via `offer_regions`. | M | BR-026 |
| FR-044 | Offer has availability state, promotion state, price validity end date. | M | BR-022 |

## 5. Search, filtering, sorting

| ID | Requirement | Priority | BR |
|---|---|---|---|
| FR-045 | Search by name, brand, category, barcode and synonyms. | M | BR-011 |
| FR-046 | Typo tolerance via `pg_trgm` similarity. | M | BR-011 |
| FR-047 | Search across Uzbek Latin, Cyrillic and Russian names. | M | BR-011 |
| FR-048 | Target p95 search response 300–500 ms under normal load. | M | BR-011 |
| FR-049 | Every search request is recorded in `searches` (query, filters, result count, user or null). | M | BR-011 |
| FR-050 | Filters: region, district, brand, category, price range, minimum order, delivery availability, verified dealers, promotion availability, recently updated. | M | BR-016 |
| FR-051 | Sorting: cheapest, most expensive, newest offer, most contacted dealer, recommended. | M | BR-016 |
| FR-052 | Recommendation ranking must not be driven only by ad spend; it considers freshness, verification and regional fit. | M | BR-016 |
| FR-053 | Pagination on every list endpoint (default 20, max 100). | M | BR-011 |

## 6. Contact events

| ID | Requirement | Priority | BR |
|---|---|---|---|
| FR-054 | Each offer shows Call, Telegram and View profile actions. | M | BR-017 |
| FR-055 | Press records store user (or guest hash), dealer, offer, product, channel, timestamp. | M | BR-017 |
| FR-056 | Repeat presses by the same user are distinguishable and artificial activity is filtered. | M | BR-017 |
| FR-057 | The platform records the press but does not auto-confirm a real sale. | M | BR-017 |
| FR-058 | In-platform ordering is not available. | X | BR-046 |

## 7. Imports and exports

| ID | Requirement | Priority | BR |
|---|---|---|---|
| FR-059 | Dealer downloads the Excel template. | M | BR-024 |
| FR-060 | Upload validates rows; errors are listed separately per row and column. | M | BR-024 |
| FR-061 | Import never creates duplicate products; rows match canonical products by barcode/size/brand. | M | BR-024 |
| FR-062 | Uploaded data is saved only after dealer confirmation. | M | BR-024 |
| FR-063 | Large files are processed as a background job with progress status. | M | BR-024, BR-048 |
| FR-064 | Dealer exports products and statistics to Excel/CSV. | M | BR-043 |
| FR-065 | Admin exports dealer/store/product/plan reports. | M | BR-043 |

## 8. Promotions

| ID | Requirement | Priority | BR |
|---|---|---|---|
| FR-066 | Dealer creates promotions of the five supported types. | M | BR-025 |
| FR-067 | Promotion fields: name, product, old price, new price, start, end, region, min quantity, description. | M | BR-025 |
| FR-068 | Expired promotions are automatically deactivated. | M | BR-025 |
| FR-069 | Promotion price must be lower than the offer price (validation). | M | BR-025 |

## 9. Favorites and history

| ID | Requirement | Priority | BR |
|---|---|---|---|
| FR-070 | Store can favorite products and dealers. | M | BR-018 |
| FR-071 | Recently viewed products are tracked per store user. | M | BR-018 |
| FR-072 | Contact history with dealers is visible in the store cabinet. | M | BR-018 |

## 10. Admin and moderation

| ID | Requirement | Priority | BR |
|---|---|---|---|
| FR-073 | Admin dashboard exposes the metrics in BR-028. | M | BR-028 |
| FR-074 | Admin can approve/reject/suspend dealers and change plans. | M | BR-029 |
| FR-075 | Admin can create/edit categories and brands. | M | BR-030 |
| FR-076 | Moderator reviews product match requests and complaints. | M | BR-033 |
| FR-077 | Admin manages advertising placements, each visibly labeled. | M | BR-032 |
| FR-078 | Admin manages plans and their limits. | M | BR-031 |
| FR-079 | Every significant admin action is written to `audit_logs` with before/after. | M | BR-009 |

## 11. Notifications

| ID | Requirement | Priority | BR |
|---|---|---|---|
| FR-080 | Notify dealer on approval, rejection, price nearing stale, price stale, promotion ending, subscription expiry, payment success. | M | BR-023, BR-036 |
| FR-081 | Notify complaint submitter when complaint status changes. | M | BR-033 |
| FR-082 | Notify company owner when staff is added. | M | BR-027 |
| FR-083 | Users can manage notification settings. | M | BR-018 |
| FR-084 | Promotion notifications are consent-based. | M | BR-025 |

## 12. Subscriptions and payments

| ID | Requirement | Priority | BR |
|---|---|---|---|
| FR-085 | Plans: Free, Start, Standard, Business, Enterprise with limits. | M | BR-034 |
| FR-086 | MVP subscription payment may be confirmed manually by admin. | M | BR-036 |
| FR-087 | Backend models payments so Payme/Click/Uzum can be added without schema change. | M | BR-036 |
| FR-088 | Successful payment activates plan; expiry applies plan restrictions. | M | BR-036 |
| FR-089 | Automatic provider integration. | P2 | BR-036 |

## 13. Analytics

| ID | Requirement | Priority | BR |
|---|---|---|---|
| FR-090 | Dealer analytics per BR-038. | M | BR-038 |
| FR-091 | Admin analytics per BR-038. | M | BR-038 |
| FR-092 | The seven business KPIs are computed. | M | BR-038 |
| FR-093 | Price dynamics analysis. | P2 | BR-038 |
| FR-094 | Dealer rating. | P2 | BR-038 |

## 14. Telegram

| ID | Requirement | Priority | BR |
|---|---|---|---|
| FR-095 | Telegram bot sends notifications and deep links. | M | BR-049 |
| FR-096 | Optional Mini App, if approved later, launches the store experience inside Telegram with verified initData. | P2 | BR-049 |
| FR-097 | If the optional Mini App is implemented, identity is never trusted from the frontend alone. | P2 | BR-044 |
| FR-098 | Advanced dealer management through the bot. | P2 | BR-049 |

## 15. Maps and regions

| ID | Requirement | Priority | BR |
|---|---|---|---|
| FR-099 | Show dealer location and service districts on a map. | M | BR-037 |
| FR-100 | Region/district filters are applied to search. | M | BR-037 |
| FR-101 | Complex routing and delivery logistics. | X | BR-037 |

## Requirement counts

- MVP (M): 91 functional requirements.
- P2 (beyond MVP/deferred): 8, including optional/deferred Mini App requirements FR-009, FR-096 and FR-097.
- Excluded (X): 2.
- Total: 101 functional requirements.
- Note: P2 requirements are retained for planning; FR-027 and FR-028 remain MVP-mandatory (M).
