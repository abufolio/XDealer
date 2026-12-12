# System Architecture

## 1. Architectural style

**Modular monolith** `[FROM_TZ §8.3 + ARCHITECTURE_DECISION]`. One NestJS deployable containing clearly separated
modules, one PostgreSQL database and S3-compatible object storage. No shared cache backend and no queue backend are
selected for MVP bootstrap (ADR-001; owner decision `ODR-A01`). Microservices are not
introduced at the MVP stage (see [ADR-002](../decisions/ADR-002-MODULAR-MONOLITH.md)).

## 2. System context

```mermaid
flowchart TB
    StoreUser["Store user<br/>(web / Telegram Mini App)"]
    DealerUser["Dealer user<br/>(web / Telegram bot)"]
    Admin["Admin / Moderator<br/>(web dashboard)"]
    TG["Telegram<br/>Bot API + Mini Apps"]
    SMS["SMS provider"]
    Pay["Payment providers<br/>Payme / Click / Uzum"]
    Maps["Map provider API"]

    subgraph XDealer["XDealer Platform"]
        Web["Next.js web app<br/>store / dealer / admin"]
        API["NestJS REST API<br/>/api/v1"]
        Jobs["Background job runner<br/>(backend deferred)"]
        DB[("PostgreSQL")]
        S3[("S3-compatible storage")]
    end

    StoreUser --> Web
    DealerUser --> Web
    Admin --> Web
    StoreUser -->|"Mini App"| TG
    TG -->|"initData / webhook"| API
    Web -->|"HTTPS JSON"| API
    API --> DB
    API --> S3
    API --> Jobs
    Jobs --> DB
    Jobs --> S3
    API --> SMS
    API --> Pay
    API --> Maps
```

`[ASSUMPTION]` The map provider is chosen at implementation time (Google Maps, Yandex Maps or 2GIS); see
[integrations/MAPS.md](../integrations/MAPS.md).

## 3. Container view

| Container | Technology | Responsibility |
|---|---|---|
| Web app | Next.js + TypeScript + Tailwind + shadcn/ui | Store, dealer, admin UIs; server components fetch API; Mini App reuses it. |
| API | NestJS REST, `/api/v1` | Business logic, authN/authZ, validation, OpenAPI. |
| Workers | backend deferred (ADR-001) | Excel import, exports, notifications, freshness recalculation. Durable execution, retries, idempotency, status and recovery are required. |
| Database | PostgreSQL | Persistent relational data. |
| Cache | none selected | No shared cache for bootstrap. Distributed rate limiting is required before multi-instance production. |
| Object storage | S3-compatible | Product images, logos, import files, exports. |
| Reverse proxy | Nginx | TLS, static caching, rate limiting, routing. |
| Monitoring | Sentry + server metrics | Error tracking, alerts. |

## 4. Request path

```mermaid
sequenceDiagram
    participant B as Browser / Mini App
    participant N as Nginx
    participant W as Next.js
    participant A as NestJS API
    participant P as PostgreSQL
    participant S as S3

    B->>N: HTTPS request
    N->>W: page / static
    W->>A: fetch /api/v1/... (server side)
    A->>P: query (company-scoped)
    P-->>A: rows
    A-->>W: JSON
    W-->>B: HTML / RSC
    B->>S: image CDN (signed/public)
```

## 5. Module boundaries (high level)

```mermaid
flowchart LR
    subgraph Platform
        Auth
        Users
        Companies
        Catalog["Catalog<br/>(products, categories, brands)"]
        Offers["Offers & Pricing"]
        Promotions
        Geography
        Search["Search<br/>(service in Products)"]
        Contacts
        Imports
        Subscriptions
        Payments
        Ads
        Complaints
        Notifications
        Analytics
        Admin
        Audit
        Telegram
    end
    Auth --> Users
    Users --> Companies
    Companies --> Offers
    Catalog --> Offers
    Offers --> Search
    Promotions --> Offers
    Geography --> Offers
    Companies --> Subscriptions
    Subscriptions --> Payments
    Audit -.-> Auth
    Audit -.-> Admin
```

Full module responsibilities: [BACKEND_ARCHITECTURE.md](BACKEND_ARCHITECTURE.md) and
[backend/MODULES.md](../backend/MODULES.md) — **27 modules**. Search is not a separate module: it is a service inside
ProductsModule (corrected after AR-15; the diagram previously implied a 28th module).

## 6. Data ownership

| Data | Owning module |
|---|---|
| Users, sessions, OTP | Auth/Users |
| Companies, members, branches | Companies |
| Products, categories, brands, barcodes, images | Catalog |
| Offers, offer regions, price history, freshness | Offers + Pricing |
| Promotions | Promotions |
| Regions, districts, cities | Geography |
| Product search text, aliases, synonyms | Products (Search service) |
| Favorites, recently viewed | Favorites |
| Contact events | Contacts |
| Searches (statistics) | Analytics |
| Plans, subscriptions, payments | Billing |
| Advertisements, complaints, notifications, audit | Respective modules |

Rule: a module never writes another module's tables directly; cross-module changes go through a service or an event
`[ARCHITECTURE_DECISION]`.

## 7. Runtime environments

| Environment | Purpose |
|---|---|
| Local | Docker Compose: postgres, api, web, mailhog. A Redis container is added only if a later decision selects one. |
| Staging | Production-like, separate DB, test data, payment sandbox. |
| Production | Namangan launch, real data, backups, monitoring. |

## 8. Scaling path (without a rewrite)

1. Vertical scaling of API/database.
2. Read replicas for search/list queries.
3. An optional short-TTL cache for hot catalog pages. The backend is not selected; add it only after a measured workload decision (ADR-001).
4. Move search to a dedicated engine only if measured `pg_trgm`/FTS latency fails NFR-002.
5. Extract a module into a service only when justified by measured load (see ADR-002).

## 9. Key architectural risks

| Risk | Impact | Mitigation | See |
|---|---|---|---|
| Catalog duplication | Product loses central value | Match pipeline + moderator, unique barcode | [DATABASE_RULES](../database/DATABASE_RULES.md) |
| Stale prices | Platform unreliable | Freshness states + admin thresholds | [BR-023](../requirements/BUSINESS_REQUIREMENTS.md) |
| Cross-company leak | Trust and legal | Company-scoped repositories + IDOR tests | [SECURITY](SECURITY_ARCHITECTURE.md) |
| Search performance at 100k offers | NFR failure | Index strategy, pagination, cache | [ADR-005](../decisions/ADR-005-SEARCH-STRATEGY.md) |
| Telegram Mini App divergence | Duplicate business logic | Shared frontend + backend | [ADR-004](../decisions/ADR-004-TELEGRAM-MINI-APP.md) |
