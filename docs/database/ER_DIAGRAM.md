# ER Diagram

Mermaid ER diagram of the core schema. Field lists are abbreviated here; the full data dictionary is in
[DATA_DICTIONARY.md](DATA_DICTIONARY.md).

> Corrected 2026-12-04: the tenancy root is `COMPANIES`; `DEALERS` is a 1:1 profile and no longer owns offers
> (AR-02). Offer uniqueness is per company scope or per branch scope (AR-01).

## 1. Identity

```mermaid
erDiagram
    USERS ||--o{ USER_SESSIONS : has
    USERS ||--o{ REFRESH_TOKENS : has
    USERS ||--o{ USER_ROLES : holds
    USERS ||--o{ USER_PERMISSIONS : "granted"
    ROLES ||--o{ USER_ROLES : assigned
    ROLES ||--o{ ROLE_PERMISSIONS : grants
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : granted
    PERMISSIONS ||--o{ USER_PERMISSIONS : "granted per user"
    OTP_CODES }o--|| USERS : "phone"

    USERS {
        uuid id PK
        varchar phone UK
        varchar email
        text password_hash
        varchar full_name
        bigint telegram_id UK
        varchar preferred_language
        enum status
        timestamptz created_at
    }
    ROLES {
        uuid id PK
        varchar code UK
        enum scope
    }
    PERMISSIONS {
        uuid id PK
        varchar code UK
    }
    USER_ROLES {
        uuid id PK
        uuid user_id FK
        uuid role_id FK
    }
    USER_PERMISSIONS {
        uuid id PK
        uuid user_id FK
        uuid permission_id FK
        uuid company_id FK
        varchar reason
        timestamptz expires_at
    }
    OTP_CODES {
        uuid id PK
        varchar phone
        text code_hash
        enum purpose
        timestamptz expires_at
        timestamptz consumed_at
    }
    USER_SESSIONS {
        uuid id PK
        uuid user_id FK
        enum auth_method
        timestamptz last_seen_at
        timestamptz expires_at
        timestamptz revoked_at
    }
    REFRESH_TOKENS {
        uuid id PK
        uuid user_id FK
        uuid session_id FK
        text token_hash
        timestamptz expires_at
    }
```

## 2. Tenancy and catalog

```mermaid
erDiagram
    COMPANIES ||--o{ COMPANY_MEMBERS : has
    USERS ||--o{ COMPANY_MEMBERS : joins
    ROLES ||--o{ COMPANY_MEMBERS : scoped
    COMPANIES ||--o{ COMPANY_BRANCHES : has
    COMPANIES ||--o| STORES : "profile"
    COMPANIES ||--o| DEALERS : "profile"
    COMPANIES ||--o{ SUBSCRIPTIONS : buys
    PLANS ||--o{ SUBSCRIPTIONS : "plan"
    SUBSCRIPTIONS ||--o{ SUBSCRIPTION_PAYMENTS : pays

    REGIONS ||--o{ DISTRICTS : contains
    DISTRICTS ||--o{ CITIES : contains
    REGIONS ||--o{ DEALER_SERVICE_REGIONS : "dealer area"
    COMPANIES ||--o{ DEALER_SERVICE_REGIONS : serves
    REGIONS ||--o{ OFFER_REGIONS : "offer area"
    DISTRICTS ||--o{ OFFER_REGIONS : "offer area"

    CATEGORIES ||--o{ CATEGORIES : "parent"
    CATEGORIES ||--o{ PRODUCTS : classifies
    BRANDS ||--o{ PRODUCTS : brands
    PRODUCTS ||--o{ PRODUCT_TRANSLATIONS : translated
    PRODUCTS ||--o{ PRODUCT_BARCODES : has
    PRODUCTS ||--o{ PRODUCT_IMAGES : has
    PRODUCTS ||--o{ PRODUCT_SEARCH_TERMS : "alias"
    PRODUCTS ||--o{ DEALER_OFFERS : "offered by"
    COMPANIES ||--o{ DEALER_OFFERS : publishes
    COMPANY_BRANCHES ||--o{ DEALER_OFFERS : "branch scope"
    COMPANIES ||--o{ PRODUCT_MATCH_REQUESTS : requests

    COMPANIES {
        uuid id PK
        enum type
        varchar name
        varchar stir
        enum status
    }
    COMPANY_MEMBERS {
        uuid id PK
        uuid company_id FK
        uuid user_id FK
        uuid role_id FK
    }
    COMPANY_BRANCHES {
        uuid id PK
        uuid company_id FK
        boolean is_main
    }
    DEALERS {
        uuid id PK
        uuid company_id FK
        varchar telegram_username
    }
    STORES {
        uuid id PK
        uuid company_id FK
        uuid district_id FK
    }
    PRODUCTS {
        uuid id PK
        uuid category_id FK
        uuid brand_id FK
        varchar canonical_name
        enum dimension
        enum base_unit
        numeric base_quantity
        enum status
        uuid merged_into_id FK
    }
    PRODUCT_BARCODES {
        uuid id PK
        uuid product_id FK
        varchar barcode UK
        varchar barcode_normalized
    }
    DEALER_OFFERS {
        uuid id PK
        uuid company_id FK
        uuid branch_id FK
        uuid product_id FK
        numeric price
        char currency
        enum selling_unit
        numeric pack_quantity
        enum freshness
        enum status
        timestamptz last_price_updated_at
    }
    PRODUCT_MATCH_REQUESTS {
        uuid id PK
        uuid company_id FK
        varchar proposed_name
        enum status
    }
    PLANS {
        uuid id PK
        varchar code UK
        numeric price_monthly
    }
    SUBSCRIPTIONS {
        uuid id PK
        uuid company_id FK
        uuid plan_id FK
        enum status
    }
    SUBSCRIPTION_PAYMENTS {
        uuid id PK
        uuid subscription_id FK
        enum provider
        enum status
        numeric amount
    }
```

## 3. Offers, promotions, engagement

Promotion links shown below are alternatives, not simultaneous requirements: Model A targets an offer; Model B targets a
product. The selected target, cardinality, `new_product` compatibility, and region/quantity semantics remain unresolved.

```mermaid
erDiagram
    DEALER_OFFERS ||--o{ OFFER_REGIONS : serves
    DEALER_OFFERS ||--o{ OFFER_PRICE_HISTORY : "price log"
    DEALER_OFFERS ||--o{ CONTACT_EVENTS : contacted
    DEALER_OFFERS o|--o{ PROMOTIONS : "Model A alternative"
    PRODUCTS o|--o{ PROMOTIONS : "Model B alternative"
    USERS ||--o{ FAVORITES : marks
    USERS ||--o{ RECENTLY_VIEWED : views
    USERS ||--o{ SEARCHES : searches
    USERS ||--o{ COMPLAINTS : files
    USERS ||--o{ NOTIFICATIONS : receives
    USERS ||--o{ AUDIT_LOGS : acts
    COMPANIES ||--o{ ADVERTISEMENTS : sponsors
    COMPANIES ||--o{ IMPORT_JOBS : uploads
    IMPORT_JOBS ||--o{ IMPORT_JOB_ERRORS : reports
    USERS ||--o{ EXPORT_JOBS : requests

    DEALER_OFFERS {
        uuid id PK
        uuid company_id FK
        uuid branch_id FK
        uuid product_id FK
        numeric price
        enum selling_unit
        numeric pack_quantity
        numeric min_order_qty
        enum availability_status
        date price_valid_until
        enum freshness
        enum status
    }
    OFFER_REGIONS {
        uuid id PK
        uuid offer_id FK
        uuid region_id FK
        uuid district_id FK
    }
    OFFER_PRICE_HISTORY {
        uuid id PK
        uuid offer_id FK
        numeric old_price
        numeric new_price
        enum source
        enum reason
        timestamptz changed_at
    }
    PROMOTIONS {
        uuid id PK
        uuid company_id FK
        uuid offer_id FK
        uuid product_id FK
        enum type
        numeric new_price
        timestamptz starts_at
        timestamptz ends_at
        enum status
    }
    CONTACT_EVENTS {
        uuid id PK
        uuid store_user_id FK
        uuid dealer_company_id FK
        uuid offer_id FK
        enum channel
        timestamptz occurred_at
        boolean is_repeat
    }
    FAVORITES {
        uuid id PK
        uuid user_id FK
        enum target_type
        uuid target_id
    }
    SEARCHES {
        uuid id PK
        uuid user_id FK
        varchar normalized_query
        jsonb filters
        int results_count
    }
    COMPLAINTS {
        uuid id PK
        uuid reporter_user_id FK
        enum target_type
        uuid target_id
        enum status
    }
    ADVERTISEMENTS {
        uuid id PK
        enum placement
        uuid company_id FK
        boolean is_paid
        boolean label_required
    }
    AUDIT_LOGS {
        uuid id PK
        uuid actor_user_id FK
        enum actor_type
        varchar entity_type
        uuid entity_id
        jsonb before
        jsonb after
    }
    IMPORT_JOBS {
        uuid id PK
        uuid company_id FK
        enum status
        int total_rows
        int error_rows
    }
```

## 4. Reading the diagram

- `COMPANIES` is the tenancy root: membership, branches, store/dealer profiles, offers, subscriptions.
- `DEALERS` and `STORES` are 1:1 profiles of a company; they do not own business rows.
- `PRODUCTS` is the catalog root: offers, barcodes, images, translations, search terms, promotions.
- `DEALER_OFFERS` is the comparison root: regions, price history, contact events, promotions.
- A `DEALER_OFFERS` row is owned by a company and optionally scoped to one of its branches; the composite FK
  `(branch_id, company_id)` makes a cross-company branch impossible.
- Polymorphic references (favorites target, complaints target, notifications payload) are intentionally not drawn as
  FK arrows; they are validated in the service layer.
- Zero or one live subscription per company is enforced by a partial unique index, not by the diagram.
