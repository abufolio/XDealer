# Data Flow

Key end-to-end flows. Arrows show data direction. All writes go through the API; background jobs read/write via
services, never directly from another module's tables.

## 1. Dealer registration and verification

```mermaid
sequenceDiagram
    participant D as Dealer
    participant W as Web / Mini App
    participant API as API
    participant DB as DB
    participant SMS as SMS
    participant ADM as Admin
    participant N as Notifications

    D->>W: phone + company data
    W->>API: POST /auth/register (phone)
    API->>SMS: send OTP
    API->>DB: otp_codes
    D->>W: OTP
    W->>API: POST /auth/verify-otp
    API->>DB: user created
    W->>API: POST /companies (dealer profile)
    API->>DB: companies(status=pending), company_members
    ADM->>API: POST /admin/companies/:companyId/approve (implemented route)
    API->>DB: companies(status=verified), audit_logs
    API->>N: notify dealer
    N->>D: Telegram/SMS "verified"
```

Public visibility rule: products of a `pending/rejected/suspended` dealer never reach public search.

## 2. Product creation by dealer (canonical catalog protection)

```mermaid
flowchart TD
    A["Dealer searches canonical catalog"] --> B{"Exact match?"}
    B -->|"Yes"| C["Attach offer to existing product"]
    B -->|"No"| D["Submit product_match_requests"]
    D --> E["Moderator review"]
    E -->|"Approve new"| F["Create canonical product"]
    E -->|"Merge"| C
    E -->|"Reject"| G["Notify dealer with reason"]
    C --> H["dealer_offers row"]
```

Dealer never types a free-text product into the public catalog.

## 3. Excel import

```mermaid
flowchart LR
    T["Template download"] --> U["Dealer fills Excel"]
    U --> V["Upload to S3"]
    V --> API["POST /dealer/import/excel"]
    API --> Q["job runner (backend deferred)"]
    Q --> P["Parse + normalize rows"]
    P --> M["Match by barcode/size/brand"]
    M --> R{"Row result"}
    R -->|"matched"| O1["Offer candidate"]
    R -->|"new"| O2["Product request candidate"]
    R -->|"invalid"| E1["Error row (shown separately)"]
    O1 --> S["Preview to dealer"]
    O2 --> S
    E1 --> S
    S --> C["Dealer confirms"]
    C --> TX["Transaction: create offers + price history"]
    TX --> DB[("DB")]
```

Rules: no duplicate product creation; errors per row/column; save only after confirmation; large files in background.

## 4. Search and price comparison

```mermaid
sequenceDiagram
    participant S as Store user
    participant W as Web
    participant API as API
    participant DB as DB

    S->>W: query / filters
    W->>API: GET /search?q=&region=&sort=
    API->>DB: FTS + pg_trgm + filters (verified dealers only)
    DB-->>API: product ids
    API->>DB: offers for products + region + freshness
    DB-->>API: offers (prices in unit)
    API->>DB: insert searches row
    API-->>W: paginated results
    W-->>S: product list with lowest price
```

Unit rule: comparison happens within one product and uses the base-unit normalization from
[DATABASE_RULES §2](../database/DATABASE_RULES.md). A box is packaging, converted through the offer's
`pack_quantity`; kg and L are never comparable.

## 5. Contact event

```mermaid
flowchart LR
    U["Store user presses Call/Telegram"] --> A["POST /companies/:companyId/offers/:offerId/contact"]
    A --> V{"Active store member + contact:create"}
    V --> C["Transaction: lock and revalidate store, offer eligibility, channel"]
    C --> DB["contact_events<br/>store user, store company, offer, channel, occurred_at"]
    C --> R["Selected phone/Telegram destination after commit"]
```

The platform records the press; it does not confirm a real sale. Dealer-side contact reads and analytics are not
implemented.

## 6. Price update and freshness

```mermaid
flowchart TD
    D["Dealer updates price"] --> API["PATCH /dealer/offers/:id"]
    API --> TX["Transaction"]
    TX --> P["PricingModule.recordChange (owns and appends offer_price_history)"]
    TX --> O["update dealer_offers price + last_price_updated_at"]
    TX --> F["recompute freshness = fresh"]
    API --> N["notify (optional)"]
    C["Hourly cron"] --> RC["recompute all freshness states"]
    RC --> X["stale → warning or exclusion by system_settings"]
```

## 7. Subscription payment (MVP manual)

```mermaid
sequenceDiagram
    participant D as Dealer
    participant W as Web
    participant API as API
    participant ADM as Admin
    participant DB as DB
    participant N as Notifications

    D->>W: choose plan
    W->>API: POST /subscriptions
    API->>DB: subscription(status=pending_activation) + payment(status=pending)
    D->>ADM: pays outside platform
    ADM->>API: POST /admin/payments/:id/confirm
    API->>DB: subscription_payments(status=paid)
    API->>DB: subscription(status=active) + set period + audit
    API->>N: notify dealer
```

## 8. Promotion lifecycle

```mermaid
stateDiagram-v2
    [*] --> scheduled: created
    scheduled --> active: start_date reached
    active --> expired: end_date reached (auto)
    active --> cancelled: dealer cancels
    expired --> [*]
    cancelled --> [*]
```

## 9. Complaint lifecycle

```mermaid
stateDiagram-v2
    [*] --> open
    open --> in_review: moderator takes it
    in_review --> resolved: action taken
    in_review --> rejected: not valid
    resolved --> [*]
    rejected --> [*]
```

## 10. Analytics aggregation

- Raw events: `searches`, `contact_events`, `favorites`, `subscriptions`, `payments`.
- Daily cron computes KPIs: Active Stores, Active Dealers, Fresh Offers, Contact Conversion, Repeat Stores,
  Paid Dealer Conversion, Dealer Retention.
- Dealer analytics is scoped to the dealer's own company.
- Admin analytics aggregates platform-wide.

## 11. Data privacy in flows

- Images go to S3 with access policy; no raw PII in URLs.
- `initData` is never stored and never logged; only `auth_method='telegram'` is persisted (AR-06).
- Audit logs store actor and entity IDs, never secrets, and redact PII (list in
  [SECURITY_ARCHITECTURE §9](SECURITY_ARCHITECTURE.md)).
