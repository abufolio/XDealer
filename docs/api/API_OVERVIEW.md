# API Overview

Versioned REST API, `/api/v1` `[FROM_TZ §8]`. The backend is independent of the frontend `[FROM_TZ §8]`.
OpenAPI/Swagger is generated from the code and must stay current `[FROM_TZ §8.1]`.

## 1. Endpoint groups

| Group | Base | Auth | Doc |
|---|---|---|---|
| Auth | `/auth` | Public (rate-limited) | [AUTH_ENDPOINTS](AUTH_ENDPOINTS.md) |
| Users | `/users` | Bearer | [AUTH_ENDPOINTS](AUTH_ENDPOINTS.md) |
| Catalog | `/products`, `/categories`, `/brands` | Public read | [PRODUCT_ENDPOINTS](PRODUCT_ENDPOINTS.md) |
| Search | `/search` | Public | [PRODUCT_ENDPOINTS](PRODUCT_ENDPOINTS.md) |
| Dealers (public) | `/dealers` | Public | [PRODUCT_ENDPOINTS](PRODUCT_ENDPOINTS.md) |
| Offers (public) | `/offers` | Public read | [PRODUCT_ENDPOINTS](PRODUCT_ENDPOINTS.md) |
| Dealer cabinet | `/dealer/*` | Dealer | [DEALER_ENDPOINTS](DEALER_ENDPOINTS.md) |
| Admin | `/admin/*` | Admin/Moderator | [ADMIN_ENDPOINTS](ADMIN_ENDPOINTS.md) |
| Telegram | `/telegram` | Public/internal | [AUTH_ENDPOINTS](AUTH_ENDPOINTS.md) |
| Geography | `/regions`, `/districts` | Public | [PRODUCT_ENDPOINTS](PRODUCT_ENDPOINTS.md) |
| Favorites | `/favorites` | Store | [DEALER_ENDPOINTS](DEALER_ENDPOINTS.md) |
| Contacts | `/companies/:companyId/offers/:offerId/contact` | Authenticated store (`contact:create`) | [PRODUCT_ENDPOINTS](PRODUCT_ENDPOINTS.md) |
| Promotions | `/promotions`, `/dealer/promotions` | Public read / dealer write | [DEALER_ENDPOINTS](DEALER_ENDPOINTS.md) |
| Subscriptions | `/plans`, `/subscriptions` | Public read / dealer | [DEALER_ENDPOINTS](DEALER_ENDPOINTS.md) |
| Complaints | `/complaints` | Store/dealer | [ADMIN_ENDPOINTS](ADMIN_ENDPOINTS.md) |
| Notifications | `/notifications` | Bearer | [AUTH_ENDPOINTS](AUTH_ENDPOINTS.md) |
| Imports/Exports | `/dealer/import`, `/dealer/export` | Dealer | [DEALER_ENDPOINTS](DEALER_ENDPOINTS.md) |

## 2. Public endpoints (store experience)

| Method | Path | Purpose |
|---|---|---|
| GET | `/products` | Paginated product list |
| GET | `/products/:id` | Product detail with offers |
| GET | `/products/:id/offers` | Offers for a product |
| GET | `/categories` | Category tree |
| GET | `/brands` | Brand list |
| GET | `/search` | Search products/offers |
| GET | `/dealers` | Dealer list (verified only) |
| GET | `/dealers/:id` | Dealer profile |
| GET | `/offers` | Offer list with filters |
| GET | `/promotions` | Active promotions |
| GET | `/regions` | Regions |
| GET | `/districts?regionId=` | Districts |

### 2.1 Authenticated store endpoints

| Method | Path | Purpose |
|---|---|---|
| POST | `/companies/:companyId/offers/:offerId/contact` | Record contact intent for an eligible offer; requires active store membership and `contact:create` |

## 3. Dealer cabinet endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/dealer/dashboard` | Metrics |
| GET | `/dealer/offers` | Own offers |
| POST | `/dealer/offers` | Create offer |
| PATCH | `/dealer/offers/:id` | Update offer/price |
| DELETE | `/dealer/offers/:id` | Archive offer |
| GET | `/dealer/products` | Own products |
| POST | `/dealer/product-requests` | Request new product |
| GET | `/dealer/promotions` | Own promotions |
| POST | `/dealer/promotions` | Create promotion |
| PATCH | `/dealer/promotions/:id` | Update |
| GET | `/dealer/import/template` | Download template |
| POST | `/dealer/import/excel` | Upload |
| GET | `/dealer/import/jobs/:id` | Job status |
| POST | `/dealer/import/jobs/:id/confirm` | Confirm import |
| POST | `/dealer/export` | Request export |
| GET | `/dealer/analytics` | Statistics |
| GET | `/dealer/staff` | Members |
| POST | `/dealer/staff` | Invite |
| PATCH | `/dealer/staff/:id` | Change role |
| DELETE | `/dealer/staff/:id` | Remove |
| GET | `/dealer/regions` | Service regions |
| PUT | `/dealer/regions` | Set service regions |
| GET | `/dealer/plan` | Current plan |
| POST | `/dealer/subscription` | Create subscription |
| GET | `/dealer/company` | Company profile |
| PATCH | `/dealer/company` | Update profile |

## 4. Admin endpoints

**Status (ADMIN-05):** Admin Panel MVP design is approved (`ODR-ADMIN-01`…`ODR-ADMIN-13`); the dealer read and
moderation endpoints are implemented and accepted at backend level, and other admin endpoints below are planned and
not implemented. Company logo URL responses follow [`COMPANY_LOGO_URL_POLICY.md`](../architecture/COMPANY_LOGO_URL_POLICY.md).
The canonical contract is [ADMIN_ENDPOINTS](ADMIN_ENDPOINTS.md).

Approved Admin Panel MVP dealer endpoints (list/detail and the five POST actions are implemented):

| Method | Path | Purpose |
|---|---|---|
| GET | `/admin/companies` | Dealer moderation queue/list (implemented; platform `dealer:read`, dealer type only, allowlisted read DTO) |
| GET | `/admin/companies/:companyId` | Dealer detail (implemented; platform `dealer:read`, dealer type only, masked phone/STIR) |
| POST | `/admin/companies/:companyId/approve` | Approve (implemented; platform `dealer:moderate`) |
| POST | `/admin/companies/:companyId/reject` | Reject with reason (implemented; platform `dealer:moderate`) |
| POST | `/admin/companies/:companyId/suspend` | Suspend with reason (implemented; platform `dealer:moderate`) |
| POST | `/admin/companies/:companyId/restore` | Restore (implemented; platform `dealer:moderate`) |
| POST | `/admin/companies/:companyId/reconsider` | Reconsider (implemented; platform `dealer:moderate`) |

Deferred/planned admin endpoints (not implemented, outside Admin Panel MVP):

| Method | Path | Purpose |
|---|---|---|
| GET | `/admin/dashboard` | Platform metrics |
| PATCH | `/admin/dealers/:id/plan` | Change plan (deferred; not an MVP route) |
| GET | `/admin/products` | Catalog admin |
| POST | `/admin/products` | Create canonical product |
| PATCH | `/admin/products/:id` | Update |
| POST | `/admin/products/:id/merge` | Merge duplicate |
| POST | `/admin/products/:id/archive` | Archive |
| GET | `/admin/products/match-requests` | Pending requests |
| PATCH | `/admin/products/match-requests/:id` | Approve/merge/reject |
| GET/POST/PATCH | `/admin/categories`, `/admin/brands` | Manage taxonomy |
| GET | `/admin/ads` | Advertisements |
| POST | `/admin/ads` | Create |
| PATCH | `/admin/ads/:id` | Update/end |
| GET | `/admin/plans` | Plans |
| POST | `/admin/plans` | Create plan |
| PATCH | `/admin/plans/:id` | Update |
| GET | `/admin/complaints` | Complaints |
| PATCH | `/admin/complaints/:id` | Change status |
| GET | `/admin/analytics` | Analytics |
| GET/PATCH | `/admin/settings` | System settings |
| GET | `/admin/audit-logs` | Audit |
| GET | `/admin/subscriptions` | Subscriptions |
| POST | `/admin/payments/:id/confirm` | Manual payment |

## 5. Response shape

Success:

```json
{ "data": { ... } }
```

List:

```json
{ "data": [...], "meta": { "page": 1, "limit": 20, "total": 132, "totalPages": 7 } }
```

Error: see [ERROR_HANDLING](../backend/ERROR_HANDLING.md).

## 6. What the API does not expose

- No order/checkout endpoints.
- No delivery endpoints.
- No credit endpoints.
- No dealer-to-dealer trading endpoints.
Adding any of these is a product decision, not an API task.
