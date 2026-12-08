# MVP Definition and Roadmap

## 1. MVP statement

XDealer MVP is usable when a Namangan store can find a product, compare verified dealers' prices in the correct
unit, and contact a dealer by phone or Telegram — while dealers can publish a catalog at scale and see the interest
their offers receive `[FROM_TZ §22]`.

## 2. MVP feature set (release checklist)

### Foundation
- [ ] Monorepo/app skeleton, env validation, CI/CD, Docker.
- [ ] PostgreSQL schema and migrations.
- [ ] Auth: phone OTP, JWT, refresh rotation.
- [ ] Roles and company-scoped authorization.

### Catalog
- [ ] Regions/districts (Namangan + others).
- [ ] Categories and subcategories.
- [ ] Brands.
- [ ] Canonical products, translations, barcodes, images.
- [ ] Product match requests + moderator review.

### Dealer
- [ ] Dealer registration and verification.
- [ ] Dealer profile and service regions.
- [ ] Offers with price, unit type, minimum order, units per box.
- [ ] Price history and freshness.
- [ ] Excel import (template, validation, confirm).
- [ ] Promotions.
- [ ] Staff and plan limits.

### Store
- [ ] Home page with discovery sections.
- [ ] Search with typo tolerance and filters.
- [ ] Product detail with offer comparison.
- [ ] Dealer profile.
- [ ] Favorites, recently viewed, contact history.
- [ ] Contact events + statistics.

### Admin
- [ ] Dashboard and analytics.
- [ ] Dealer verification.
- [ ] Catalog management and merging.
- [ ] Brands/categories.
- [ ] Advertising.
- [ ] Plans and manual payments.
- [ ] Complaints.
- [ ] Settings and audit log.

### Channels
- [ ] Responsive web (store/dealer/admin).
- [ ] Telegram bot notifications.
- Telegram Mini App is optional/deferred and is not an MVP release requirement. Telegram contact and bot
  notifications required by the TZ remain in scope.

## 3. Explicitly not in the MVP

- Orders, checkout, payments for goods.
- Delivery/warehouse/credit.
- Dealer-to-dealer trading.
- Android/iOS apps.
- Automatic payment providers.
- Telegram Mini App (deferred/optional extension; not required for MVP).
- AI product matching.

## 4. MVP exit criteria

1. All 15 acceptance scenarios pass `[FROM_TZ §18]`.
2. Delivery conditions met `[FROM_TZ §18.1]`.
3. No critical security defect.
4. Search p95 ≤ 500 ms at the agreed load.
5. Backup/restore drill passed.
6. Swagger and user guides delivered.
7. Namangan dealers verified and catalog populated.

## 5. Scope control

Any request to add a non-MVP feature must be recorded as `[PROPOSED]` with an owner decision, not implemented
silently. The MVP boundary is a product decision, not an engineering preference.
