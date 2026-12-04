# Navigation Map

## 1. Global top bar (store)

```mermaid
flowchart LR
    L["Logo → /"] --> S["Search"]
    S --> C["Categories"]
    C --> P["Promotions"]
    P --> R["Region selector"]
    R --> F["Favorites"]
    F --> A["Account / Login"]
    A --> TG["Language (uz/ru)"]
```

## 2. Mobile bottom navigation (store)

| Item | Route |
|---|---|
| Home | `/` |
| Search | `/search` |
| Categories | `/categories` |
| Favorites | `/account/favorites` |
| Account | `/account` |

## 3. Store hierarchy

```mermaid
flowchart TD
    H["Home /"] --> SR["Search /search"]
    H --> CAT["Category /categories/[slug]"]
    H --> PR["Promotions /promotions"]
    H --> MAP["Map /map"]
    SR --> PD["Product /products/[id]"]
    CAT --> PD
    PR --> PD
    PD --> DP["Dealer /dealers/[id]"]
    DP --> CONTACT["Call / Telegram (contact event)"]
    PD --> FAV["Favorite"]
    AC["Account /account"] --> FAVL["Favorites"]
    AC --> REC["Recently viewed"]
    AC --> CH["Contact history"]
    AC --> SET["Settings"]
```

## 4. Dealer cabinet navigation

```mermaid
flowchart TD
    D["Dashboard /dealer"] --> O["Offers /dealer/products"]
    D --> P["Promotions /dealer/promotions"]
    D --> I["Import /dealer/import"]
    D --> A["Analytics /dealer/analytics"]
    D --> S["Staff /dealer/staff"]
    D --> R["Regions /dealer/regions"]
    D --> PL["Plan /dealer/plan"]
    D --> ST["Settings /dealer/settings"]
    O --> NO["Add product /dealer/products/new"]
    O --> EO["Edit offer /dealer/offers/[id]"]
```

Sidebar order: Dashboard, Products & Offers, Promotions, Import, Analytics, Staff, Regions, Plan, Settings.
Items are hidden (cosmetic) when the role lacks permission; the API remains authoritative.

## 5. Admin navigation

```mermaid
flowchart TD
    AD["Dashboard /admin"] --> DL["Dealers /admin/dealers"]
    AD --> CA["Catalog /admin/products"]
    AD --> MR["Match requests /admin/products/match-requests"]
    AD --> CT["Categories /admin/categories"]
    AD --> BR["Brands /admin/brands"]
    AD --> ADS["Advertisements /admin/ads"]
    AD --> PLN["Plans /admin/plans"]
    AD --> CMP["Complaints /admin/complaints"]
    AD --> SUB["Subscriptions /admin/subscriptions"]
    AD --> SET["Settings /admin/settings"]
    AD --> AUD["Audit /admin/audit-logs"]
```

## 6. Auth navigation

```mermaid
flowchart LR
    LOGIN["/login"] --> REG["/register"]
    REG --> T["/register/complete"]
    LOGIN --> VER["/verify"]
    REG --> DR["/register/dealer"]
    DR --> PEN["/register/dealer/pending"]
```

## 7. Breadcrumbs

| Page | Breadcrumb |
|---|---|
| Product | Home / Category / Product |
| Dealer | Home / Dealers / Dealer |
| Dealer offer edit | Dashboard / Products / Offer |
| Admin dealer review | Dashboard / Dealers / Dealer |

## 8. Cross-experience links

- The public store is accessible to everyone (including dealers and admins).
- The dealer cabinet and admin panel are separate paths with their own layouts.
- A dealer's public profile is linked from the cabinet ("view public profile").
- Admin can preview a dealer's public profile.

## 9. Footer

Columns: About, Categories, For dealers, Legal (privacy policy, terms), Contact, Language.
Links: privacy policy, terms of use, advertising policy `[FROM_TZ §17.3]`.

## 10. Telegram Mini App

- No duplicate top bar; Telegram provides the header.
- Back button maps to `router.back()`.
- Deep links open the target screen directly: product, dealer, search.

## 11. 404 / error navigation

- Unknown route → `not-found` with a link home.
- Forbidden → `forbidden` with a link to the appropriate dashboard.
- Error → retry + link home.
