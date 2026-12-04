# State Management

## 1. State categories

| Category | Where | Example |
|---|---|---|
| Server data | Server Components + URL | Product lists, offers |
| URL state | Search params | `q`, `region`, `sort`, `page` |
| Form state | Client component | Offer form, import wizard |
| Session state | Cookie + server | Auth, active company |
| UI state | Local component | Dialog open, tab |
| Cross-page session cache | TanStack Query (client) | Favorites, notifications |

## 2. Principles

1. Prefer **server state** fetched at request time over client stores.
2. Keep shareable state in the URL.
3. Do not duplicate server data in a global client store.
4. Cache only what tolerates staleness; prices always come fresh from the API.
5. No business rules in state logic.

## 3. Search and filters

```text
/search?q=coca&region=namangan&district=...&brand=...&category=...&sort=price_asc&page=2
```

- The server component reads `searchParams` and queries the API.
- Changing a filter updates the URL (client component with `router.replace`).
- Back/forward navigation restores state naturally.

## 4. Session and company context

- Access/refresh tokens are httpOnly cookies; the client cannot read them.
- The current user and memberships come from `GET /users/me` (server).
- Active company is in a cookie (`active_company`) and validated against memberships by the API.
- Switching company updates the cookie and invalidates company-scoped queries.

## 5. Client data caching (where used)

`[PROPOSED]` TanStack Query for client components that need live updates (dealer dashboard counters,
notifications).

| Data | staleTime | Notes |
|---|---|---|
| Dealer dashboard | 30s | Live-ish metrics |
| Notifications | 60s | Unread count |
| Favorites | 30s | Toggle optimistic |
| Product offers | 0 | Always fresh (price) |
| Search results | 0 | Server-rendered |

Rule: price/offer data is never cached client-side in a way that shows stale prices as current.

## 6. Forms

- `react-hook-form` + `zod` resolver `[PROPOSED]`.
- Validation mirrors API DTOs but the API remains authoritative.
- Unit conversion preview computed client-side for display; the API recomputes for ranking.
- Submit → API error envelope → field errors.

## 7. Optimistic updates

| Action | Optimistic? |
|---|---|
| Favorite toggle | Yes, revert on error |
| Notification read | Yes |
| Price update | No (must confirm) |
| Import confirm | No |

## 8. Error and retry

- A failed query shows an error state with a retry action.
- A 401 triggers one refresh attempt, then redirect to login.
- A 429 backs off; the UI shows a retry timer.

## 9. What is not in client state

- Authorization decisions.
- Freshness thresholds.
- Plan limits.
- Product matching results.
