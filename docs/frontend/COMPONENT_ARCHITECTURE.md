# Component Architecture

Components are grouped by responsibility. Server components fetch data; client components handle interaction.

## 1. Component levels

```mermaid
flowchart TD
    L["Layouts<br/>(root, public, dealer, admin)"] --> P["Pages<br/>(routes)"]
    P --> F["Feature components"]
    F --> S["Shared components"]
    S --> U["UI primitives (shadcn)"]
```

- **UI primitives:** button, input, select, dialog, table, tabs, badge. Presentational only.
- **Shared:** header, search bar, cards, states, pagination. Reused across features.
- **Feature:** composed around a domain concept (product, offer, dealer).
- **Pages/layouts:** wiring, data fetching, composition.

## 2. Store feature components

| Component | Type | Props (high level) |
|---|---|---|
| `HomeHero` | Server | deals, categories |
| `CategoryGrid` | Server | categories |
| `ProductCard` | Server/Client | product, lowestPrice, dealerCount, freshness |
| `ProductGrid` | Client | products, loading, empty |
| `SearchBar` | Client | onSearch, initialQuery |
| `FilterPanel` | Client | filters, values, onChange |
| `SortSelect` | Client | value, onChange |
| `PriceComparisonTable` | Client | offers (grouped by unit) |
| `DealerOfferRow` | Client | offer, onContact |
| `ContactButtons` | Client | dealerId, offerId |
| `PromotionCard` | Server | promotion |
| `NearbyDealers` | Server | region, dealers |
| `FavoriteToggle` | Client | targetType, targetId, initial |
| `FreshnessBadge` | Shared | freshness |

## 3. Dealer feature components

| Component | Type | Notes |
|---|---|---|
| `DealerSidebar` | Client | Nav with permission-aware items |
| `MetricCard` | Shared | Dashboard metrics |
| `OfferForm` | Client | Create/edit offer with unit conversion preview |
| `ProductPicker` | Client | Search canonical catalog before creating |
| `RegionSelector` | Client | Region/district multi-select |
| `ImportWizard` | Client | Upload → preview → confirm |
| `ImportErrorTable` | Client | Row/column errors |
| `PromotionForm` | Client | Type-dependent fields |
| `PlanCard` | Shared | Plan with limits |
| `StaffTable` | Client | Members with roles |
| `AnalyticsChart` | Client | Views/contacts over time |

## 4. Admin feature components

| Component | Type | Notes |
|---|---|---|
| `AdminSidebar` | Client | Permission-aware |
| `DealerReviewPanel` | Client | Approve/reject with reason |
| `MergeProductDialog` | Client | Choose target, preview impact |
| `MatchRequestTable` | Client | Approve/merge/reject |
| `PlanEditor` | Client | Limits and price |
| `AdManager` | Client | Placements, dates, labeling |
| `ComplaintDetail` | Client | Status and resolution |
| `KpiGrid` | Shared | The seven KPIs |

## 5. State boundaries

- A component receives data via props; it does not fetch company-scoped data itself, except top-level
  client pages that need live filters.
- Derived display values (formatted price, freshness label, comparable unit) come from `lib/`.
- Business decisions never live in a component.

## 6. Composition rules

1. No component imports from another feature folder directly; use `features/x/index.ts`.
2. Presentational components do not call APIs.
3. A page composes; a feature component coordinates; a UI primitive renders.
4. Server components are the default; client components are explicit and small.
5. No global state for data that can be server-fetched.

## 7. Loading, empty, error per component

Every data component has three states:

| State | Pattern |
|---|---|
| Loading | Skeleton matching final layout |
| Empty | Localized message + action (e.g. clear filters) |
| Error | Localized message + retry, with request id |

## 8. Accessibility

- Semantic HTML, labels for inputs, `aria-*` on interactive controls.
- Focus visible; keyboard navigation in dialogs/tables.
- Contrast per WCAG AA `[ASSUMPTION]`.
