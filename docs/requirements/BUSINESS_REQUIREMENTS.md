# Business Requirements

Source: `XDealer_Texnik_Topshiriq_TZ.pdf` §1–§6, §11, §13–§22. Each requirement is traceable.
IDs `BR-xxx` are used throughout the documentation set.

## BR-001 — Unify the market in one digital catalog
XDealer must unite FMCG dealers, distributors and retail stores in one digital catalog `[FROM_TZ §1]`.
Acceptance: a store can search a product and see dealers that sell it.

## BR-002 — Store value proposition
A store must be able to: search by name or barcode, see selling dealers, compare prices, see minimum order
quantity, see dealer service regions, see promotions and discounts, and contact the dealer by phone or Telegram
`[FROM_TZ §1.1]`.

## BR-003 — Dealer value proposition
A dealer must be able to: register a company, complete the company profile, publish products to the catalog,
set a price per product, declare minimum order quantity, declare service regions, publish promotions, and see
store contact events and statistics `[FROM_TZ §1.2]`.

## BR-004 — Admin value proposition
Admin must be able to: verify and approve dealers, manage the product catalog, create categories and brands,
control suspicious data, manage advertising and plans, view platform statistics, and handle complaints
`[FROM_TZ §1.3]`.

## BR-005 — Three cabinets on one backend
The platform consists of XDealer Store, XDealer Dealer and XDealer Admin. All cabinets work on one backend and
one database `[FROM_TZ §2]`.

## BR-006 — Responsive web first
Store, dealer and admin are responsive web; the backend is a REST API; PostgreSQL is the database; files use
S3-compatible storage; the TZ recommends Redis for caching `[FROM_TZ §2.1, §8.3]`, and no cache backend is selected for MVP bootstrap (ADR-001, owner decision `ODR-A01`); notifications use SMS/Telegram, push later `[FROM_TZ §2.1]`.
Acceptance: the site works on phone, tablet and desktop.

## BR-007 — No separate mobile apps in phase 1
Separate Android/iOS apps are not required in the first phase. The API must keep later mobile development
possible `[FROM_TZ §2.1, §15]`.

## BR-008 — Role model
Guest, Store, Dealer Owner, Dealer Manager, Dealer Operator, Moderator, Admin, Super Admin
`[FROM_TZ §3]`. See [USER_ROLES_AND_PERMISSIONS.md](USER_ROLES_AND_PERMISSIONS.md).

## BR-009 — Permission restrictions
- A dealer cannot change another dealer's price `[FROM_TZ §3.1]`.
- A store cannot modify dealer products `[FROM_TZ §3.1]`.
- A moderator cannot change plans and payment settings without explicit permission `[FROM_TZ §3.1]`.
- Significant admin actions are written to the audit log `[FROM_TZ §3.1]`.
- A user may belong to several companies, with separate permissions in each `[FROM_TZ §3.1]`.

## BR-010 — Store interface
Home page must include: search panel, categories, most-searched products, new promotions, nearby dealers,
recommended products, recently viewed, popular brands `[FROM_TZ §4.1]`.

## BR-011 — Search capabilities
Search by product name, brand, category, barcode and synonyms; typo tolerance; Uzbek/Russian/Latin names;
target 300–500 ms; scalable search; every search recorded in statistics `[FROM_TZ §4.2]`.

## BR-012 — Categories
Main categories: Food, Drinks, Sweets, Snacks, Household chemicals, Personal hygiene, Children's products,
each with subcategories `[FROM_TZ §4.3]`. Admin can create categories and subcategories independently.

## BR-013 — Product card
Product image, name, brand, volume/weight, packaging type, barcode, number of available dealers, lowest
advertised price, last price update time `[FROM_TZ §4.4]`.

## BR-014 — Product detail page
Full description, all dealers, dealer prices, minimum order, delivery region, dealer contact details, price
update date/time, promotion availability, link to dealer profile `[FROM_TZ §4.5]`.

## BR-015 — Comparable units
Prices must be compared in the same unit of measure. A piece price must not be compared directly with a box
price; the system must account for units per box `[FROM_TZ §4.5]`.

## BR-016 — Filtering and sorting
Filters: region, district, brand, category, price range, minimum order quantity, delivery availability,
verified dealers, promotion availability, recently updated offers `[FROM_TZ §4.6]`.
Sorting: cheapest, most expensive, newest offer, most contacted dealer, recommended.
Recommendation must not be based only on advertising spend; it must consider data freshness, verification and
regional fit `[FROM_TZ §4.6]`.

## BR-017 — Direct contact
Each dealer offer shows buttons: Call, Write on Telegram, View dealer profile. Orders are not placed in the
platform in the MVP `[FROM_TZ §4.7]`.
Every button press records: store user, dealer, source product page, date/time, chosen channel. Repeated presses
are shown separately and artificial activity is filtered. The platform records the press but does not
automatically confirm that a real sale happened `[FROM_TZ §4.7]`.

## BR-018 — Store cabinet
Personal profile, store name, phone, region/district/address, favorite products, favorite dealers, recently
viewed products, contact history, notification settings `[FROM_TZ §4.8]`.

## BR-019 — Dealer registration and verification
Registration fields: company name, STIR, legal address, activity region, responsible person, phone, Telegram,
logo, short description, product categories sold `[FROM_TZ §5.1]`.
Flow: register → confirm phone by SMS → submit company data → admin review → after approval, visible in catalog.
States: Pending, Verified, Rejected, Suspended, Inactive. Unverified dealers' products must not appear in
public search `[FROM_TZ §5.1]`.

## BR-020 — Dealer dashboard metrics
Total products, active offers, stale prices, views, contact presses, most viewed products, most contacted
products, promotion statistics, plan status `[FROM_TZ §5.2]`.

## BR-021 — Product creation by dealer
The dealer must select an existing product from the canonical catalog. If not found, the dealer submits a request
to create a new product. A dealer must never repeatedly create the same product under a new name
`[FROM_TZ §5.3]`.

## BR-022 — Dealer offer contents
Canonical product ID, dealer ID, sale price, currency, price type (piece/box/kg/liter), minimum order quantity,
units per box, delivery terms, delivery regions, availability state, promotion state, price validity, last
updated time `[FROM_TZ §5.4]`.

## BR-023 — Price freshness rules
Flow: dealer enters price → system saves update time → after the threshold the price is marked stale. Freshness
thresholds (default, admin-editable): 0–3 days new, 4–7 days update recommended, 8–14 days stale,
15+ days automatically removed from active search. A stale offer is shown with a clear warning or removed
according to settings. A dealer updating its price reactivates the offer `[FROM_TZ §5.4]`.

## BR-024 — Excel import
Mandatory. Download template → fill products/prices/quantities → upload → validate → show errors separately →
dealer confirms → data saved `[FROM_TZ §5.5]`.
Columns: barcode, product name, brand, category, volume, unit, packaging type, units per box, price,
minimum order, region, availability, promotion price, price validity date.
Existing products must not be re-created. Match on barcode, size and brand. Non-matching rows are shown
separately `[FROM_TZ §5.5]`.

## BR-025 — Promotions
Types: percentage discount, special price, quantity-purchase discount, limited-time promotion, new-product
promotion `[FROM_TZ §5.6]`.
Fields: name, product, old price, new price, start date, end date, region, minimum quantity, description.
When the promotion period ends, it is automatically deactivated `[FROM_TZ §5.6]`.

## BR-026 — Dealer service regions
A dealer sets regions: region, district, city, delivery zone if needed. One dealer may serve several regions.
A store can filter dealers that match its own region `[FROM_TZ §5.7]`.

## BR-027 — Dealer staff
The company owner can invite staff: Owner (full control), Manager (products, prices, promotions), Operator
(product entry and price updates). Every staff action is recorded `[FROM_TZ §5.8]`.

## BR-028 — Admin panel
Dashboard: total users, stores, dealers, verified dealers, active products, active offers, stale prices, total
contacts, daily/weekly/monthly activity, revenue by plans `[FROM_TZ §6.1]`.

## BR-029 — Dealer management by admin
View, approve, reject, block, inspect data, change plan, inspect products, observe statistics `[FROM_TZ §6.2]`.

## BR-030 — Catalog management by admin
Add product, rename, merge brand, change category, merge duplicates, hide incorrect products, manage barcodes.
Before removing a product from the catalog, its dealer offers and historical statistics must be preserved; use
archive instead of delete `[FROM_TZ §6.3]`.

## BR-031 — Plan management
Admin can create/change plans: name, price, validity period, product count limit, staff limit, advertising
capability, analytics capability, priority placement right `[FROM_TZ §6.4]`.

## BR-032 — Advertising management
Ad placements: home banner, in-category advertising, sponsored offers in search results, recommended dealers,
advertising on the promotion page. Every ad must be clearly marked "Advertisement" or "Sponsored"
`[FROM_TZ §6.5]`.

## BR-033 — Complaints and moderation
Stores or dealers can complain about: wrong price, fake product, incorrect dealer data, promotion terms not
followed, wrong phone number, other issues. Admin reviews the complaint, changes its status and records the
result `[FROM_TZ §6.6]`.

## BR-034 — Monetization
XDealer does not charge stores. Main revenue comes from dealer subscriptions and advertising `[FROM_TZ §11]`.
Plans: Free 0, Start 199,000, Standard 399,000, Business 699,000 UZS/month, Enterprise by agreement.
Prices are an initial business hypothesis to be validated with real dealers `[FROM_TZ §11]`.

## BR-035 — Plan limits
Product count, company staff count, Excel import capability, analytics level, promotion publishing, advertising
capability, priority placement, plan validity period `[FROM_TZ §11.1]`.

## BR-036 — Payments
Manual confirmation in the MVP is acceptable, but the database and backend must be ready for automatic payment
integration later. Providers: Payme, Click, Uzum Bank, others. Successful payment must activate the plan
automatically; expiry must apply plan restrictions `[FROM_TZ §11.2]`.

## BR-037 — Map and regional search
Show dealer location, service regions, search by store area, region/district filters, go to dealer profile from
the map. MVP only needs the dealer's address and served districts; complex routing and delivery logistics are
excluded `[FROM_TZ §12]`.

## BR-038 — Analytics
Dealer analytics: product views, contact presses per product, which regions show interest, most viewed, most
contacted, promotion views, price update statistics `[FROM_TZ §13.1]`.
Admin analytics: DAU, WAU/MAU, new stores, new dealers, users by region, searches by category, contacts,
paid plans, revenue, retention `[FROM_TZ §13.2]`.
Seven KPIs: Active Stores, Active Dealers, Fresh Offers, Contact Conversion, Repeat Stores, Paid Dealer
Conversion, Dealer Retention `[FROM_TZ §13.3]`.

## BR-039 — Data standardization
One canonical catalog, one ID per product. Match on barcode, brand, size, unit and packaging. If matching is
uncertain, the system must not merge automatically; it sends the case to a moderator `[FROM_TZ §14.1]`.

## BR-040 — Price history
Every dealer price change preserves the previous price with date `[FROM_TZ §14.2]`.

## BR-041 — Price trust
The platform must not automatically treat a dealer-entered price as true. It tracks price update date, dealer
verification, offer active/stale state and price validity `[FROM_TZ §14.3]`.

## BR-042 — Duplicate dealers and branches
One distributor may have several branches: one company, several branches, each with its own address, its own
region and, if needed, branch-specific prices `[FROM_TZ §14.4]`.

## BR-043 — Data export
A dealer can export its products and statistics as Excel or CSV. Admin can export reports on dealers, stores,
products and plans `[FROM_TZ §14.5]`.

## BR-044 — Resilience
Daily automatic backup, restore test, server monitoring, error logging, secure file storage, basic DDoS/bot
protection, rate limits on important endpoints, production/test environment separation `[FROM_TZ §14.6]`.

## BR-045 — Legal and privacy
Consent for data collection, privacy policy and terms of use, dealer responsibility for published data,
advertising clearly marked, personal data processed per Uzbek law, legal review before launch `[FROM_TZ §17.3]`.

## BR-046 — Payments are not in the MVP for orders
In-platform order payment is excluded; only dealer subscription payments exist and may be manually confirmed
`[FROM_TZ §15]`.

## BR-047 — Dealer analytics value
A dealer must be able to see what value it receives from the platform: views, contacts, statistics
`[FROM_TZ §21.7]`.

## BR-048 — Scalability readiness
Architecture must scale to 20,000+ stores, 1,000+ dealers, 100,000+ offers, all regions of Uzbekistan and
concurrent users without a rewrite `[FROM_TZ §17.2, §21.10]`.

## BR-049 — Telegram Mini App (task-owner extension)
The Telegram Mini App is an MVP requirement per the task-owner brief. It must reuse the same Next.js frontend and
the same backend, with no duplicate implementation of business logic `[FROM_TASK_BRIEF]`.

## Conflict register

| ID | Conflict | Resolution |
|---|---|---|
| C-01 | TZ §2.1 says no separate mobile apps in phase 1; TZ §15 lists Android/iOS under phase 2. | Consistent: mobile apps are phase 2 `[FROM_TZ]`. |
| C-02 | Telegram Mini App is not in the TZ but the task brief makes it an MVP requirement. | Added as `[FROM_TASK_BRIEF]`, documented in [ADR-004](../decisions/ADR-004-TELEGRAM-MINI-APP.md). |
| C-03 | TZ §2.1 lists Telegram among notifications; TZ §15 defers "dealer management via Telegram bot" to phase 2. | Bot notifications in MVP; advanced dealer management via bot deferred `[FROM_TZ]`. |
| C-04 | TZ §22 says the next step is a UI/UX screen list — this documentation set provides it. | Delivered in `ui-ux/`. |
