# Product and Public Catalog Endpoints

These endpoints serve the store experience. They are public; unverified dealer data is never returned.

## 1. Products

Offer normalized prices use the proposed D-03 comparison contract: count → UZS/piece, mass → UZS/kg, volume → UZS/L;
normalized values are decimal strings with six fractional places, computed from exact decimal quantities. D-03 remains
Proposed and this is not an implemented/runtime-verified behavior.

### `GET /products`
- Purpose: paginated catalog.
- Query: `page`, `limit`, `categoryId`, `brandId`, `q`, `sort`.
- Response:
```json
{
  "data": [
    {
      "id": "uuid",
      "name": "Coca-Cola 1.5 L",
      "brand": { "id": "uuid", "name": "Coca-Cola" },
      "categoryId": "uuid",
      "dimension": "volume",
      "baseQuantity": { "value": "1500.000", "unit": "milliliter" },
      "packagingType": "PET",
      "imageUrl": "https://...",
      "dealerCount": 3,
      "lowestNormalizedPrice": {
        "amount": "13333.333333",
        "currency": "UZS",
        "basis": "per_liter"
      },
      "lastPriceUpdatedAt": "2026-12-01T09:00:00Z",
      "freshness": "fresh"
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 132, "totalPages": 7 }
}
```

### `GET /products/:id`
- Purpose: product detail.
- Response adds: `description`, `barcodes`, `translations`, `promotionAvailable`.
- Errors: `RESOURCE_NOT_FOUND`.

### `GET /companies/:companyId/products/:productId/offers`
- Purpose: all offers for the product for the authenticated store company's region (verified dealers only).
- Query: `sort`.
- Company context resolved from canonical `companyId` route and active store membership.
- Response: one group, because all offers belong to one product and therefore one dimension
  `[ARCHITECTURE_DECISION]`:
```json
{
  "data": {
    "groupId": "uuid",
    "dimension": "volume",
    "comparisonBasis": "per_liter",
    "offers": [
      {
        "id": "uuid",
        "dealer": { "id": "uuid", "name": "Dealer A", "verified": true },
        "branch": { "id": "uuid", "name": "Chust filiali" },
        "price": { "amount": "240000.00", "currency": "UZS", "sellingUnit": "box", "packQuantity": "12" },
        "normalizedPrice": { "amount": "13333.333333", "currency": "UZS", "basis": "per_liter" },
        "minOrderQty": "3",
        "availability": "in_stock",
        "freshness": "fresh",
        "lastPriceUpdatedAt": "2026-12-01T09:00:00Z",
        "hasPromotion": false
      }
    ]
  }
}
```
- Rules:
  - `price.sellingUnit` is the unit the dealer stated; `normalizedPrice` is computed server-side at 6 decimals.
  - `packQuantity` is present exactly when `sellingUnit` is `box`.
  - A dealer appears once per product; when both a branch and a company-wide offer apply, the most specific
    **eligible** offer is shown for that region, with a scope-limited company-wide fallback (D-11). `scope` and
    `branchId` identify which offer produced the price.
  - A product never returns offers of more than one dimension — `comparisonBasis` is constant in a response.
  - `lowestPrice` on list/detail endpoints always includes `basis`; its display amount is rounded half-up to 2 decimals.
    `normalizedPrice` on offer records is the comparison value rounded half-up to 6 decimals.

### `GET /products/:id/price-history`
- Purpose: price dynamics (dealer-scoped for dealer cabinets; aggregate for admin).
- Public endpoint may be restricted `[OPEN_QUESTION]`.

## 2. Search

### `GET /companies/:companyId/search`
- Query: `q` (required), `page`, `limit`, `brandId`, `categoryId`,
  `minPrice`, `maxPrice`, `minOrder`, `hasPromotion`, `sort`.
- Company context resolved from canonical `companyId` route and active store membership; region derived server-side.
- Response: product results with lowest comparable price (+ `basis`) and dealer count.
- Behavior: normalization, alias/synonym expansion, typo tolerance, Uzbek/Cyrillic/Latin matching, deterministic
  ranking; records a `searches` row.
- Rules: `q` length ≤ 100; results are limited to publicly visible offers; price filters apply to the normalized
  price; `page * limit ≤ 10 000`.
- Errors: `VALIDATION_FAILED`, `PAGINATION_TOO_DEEP`, `RATE_LIMITED`.
- Full specification: [SEARCH_ARCHITECTURE_REVIEW](../architecture-review/SEARCH_ARCHITECTURE_REVIEW.md).

### `GET /search/suggestions`
- Query: `q`.
- Response: up to 10 product/brand suggestions `[PROPOSED]`.

### `GET /search/barcode`
- Query: `barcode` (digits; spaces and dashes ignored).
- Matching: exact on the normalized barcode, never fuzzy; a single leading zero is ignored for GTIN lengths.
- Response: matching product (if any).
- Errors: `RESOURCE_NOT_FOUND`, `VALIDATION_FAILED`.

## 3. Categories and brands

### `GET /categories`
- Response: two-level tree with translations.
### `GET /categories/:id/products`
- Paginated products in a category.
### `GET /brands`
- Paginated brands with product counts.

## 4. Dealers (public)

### `GET /dealers`
- Query: `regionId`, `districtId`, `page`, `limit`, `q`.
- Response: verified dealers only, with service regions and contact info.
- Rule: a non-verified dealer is never returned here.

### `GET /dealers/:id`
- Response: dealer profile, company name, regions, phone, Telegram, logo, description.
- Errors: `RESOURCE_NOT_FOUND` (including unverified/suspended).

### `GET /dealers/:id/offers`
- Paginated offers of a verified dealer.

## 5. Offers (public)

### `GET /offers`
- Query: `productId`, `dealerId`, `regionId`, `districtId`, `sort`, `page`, `limit`.
- Response: offers; unverified dealers excluded; stale policy applied.

## 6. Promotions

### `GET /promotions`
- Query: `regionId`, `categoryId`, `page`, `limit`.
- Response: active/scheduled promotions with product and dealer; expired excluded.
- Target association, region applicability and `new_product` representation remain provisional pending owner decisions;
  this response description does not select product-level or offer-level targeting.

## 7. Geography

### `GET /regions`
- Response: active regions (Namangan first).
### `GET /districts?regionId=`
- Response: districts in a region.
### `GET /cities?districtId=`
- Response: cities in a district.

## 8. Contact events

### `POST /companies/:companyId/contact-events`
- Auth: authenticated store user with active store membership.
- Request:
```json
{
  "offerId": "uuid",
  "channel": "phone"
}
```
- Response 201: `{ "data": { "id": "uuid", "recorded": true, "destination": "..." } }`.
- Rules: offer eligibility validated for store company region; channel must have a contact detail; no sale confirmation; rate-limited.
- Errors: `VALIDATION_FAILED`, `RESOURCE_NOT_FOUND`, `RATE_LIMITED`.

## 9. Permissions summary

| Endpoint group | Access |
|---|---|
| `/products`, `/categories`, `/brands` | public (`catalog:read`) |
| `/search` | public (`search:read`) |
| `/dealers` (public) | public, verified only |
| `/offers` | public |
| `/promotions` | public |
| `/regions`, `/districts` | public |
| `/companies/:companyId/search` | authenticated store (`search:read`) |
| `/companies/:companyId/contact-events` | authenticated store (`contact:create`) |
