# Project Overview — XDealer

## 1. Identity

| Field | Value |
|---|---|
| Product | XDealer |
| Type | B2B FMCG catalog platform `[FROM_TZ]` |
| Market | Uzbekistan `[FROM_TZ]` |
| Launch region | Namangan region `[FROM_TZ]` |
| Primary users | Grocery stores, minimarkets, retail outlets `[FROM_TZ]` |
| Business model | Catalog + direct contact with dealers; dealer subscriptions and advertising `[FROM_TZ]` |
| MVP constraint | No goods ordering/payment, delivery, warehouse management, credit/nasiya, or dealer-to-dealer trading; dealer subscriptions are in MVP `[FROM_TZ]` |
| Languages | Uzbek (Latin), Russian; English later `[FROM_TZ]` |
| Platforms | Responsive web: Store, Dealer, Admin + one REST API `[FROM_TZ]`; Telegram Mini App optional/deferred |

## 2. The problem

FMCG retail in Uzbekistan is fragmented. A store that needs "Coca-Cola 1.5 L" has no single place to:

- see which dealers actually sell it,
- compare dealers' prices on the **same unit**,
- know the minimum order of each dealer,
- know which dealers serve its district,
- know whether a price is fresh or months old.

Dealers, in turn, maintain their own price lists in Excel or Telegram chats. The same product is entered
under different names and spellings:

- `Coca Cola 1.5`
- `Koka kola 1,5 l`
- `Coca-Cola 1500 ml`
- `Кока кола 1.5л`

These must be **one product** `[FROM_TZ §14.1]`. XDealer solves this by keeping **one canonical product**
and **separate dealer offers** attached to it.

## 3. The central model: Product ≠ Dealer Offer

```
Product:        Coca-Cola 1.5 L        (one canonical product, one ID)
Dealer A offer: 12,000 UZS, min 1 box
Dealer B offer: 11,800 UZS, min 3 boxes
Dealer C offer: 12,200 UZS, min 1 box
```

This is three offers for **one** product `[FROM_TZ]`. Price comparison, freshness and unit normalization all
depend on preserving this separation.

## 4. Users and value

| User | Value received |
|---|---|
| Store | Search, compare, filter by region, contact the dealer directly. |
| Dealer | Publish products/prices at scale (Excel), own its offers, measure interest. |
| Admin | Verify dealers, govern the catalog, manage plans, advertising and complaints. |
| Moderator | Review dealers, products, duplicates and complaints. |

## 5. Scope summary

**MVP (mandatory)** `[FROM_TZ §15]`: store/dealer registration, dealer verification, canonical catalog,
search and filtering, dealer offers and prices, phone/Telegram contact, Excel import, promotions, region filter,
dealer cabinet, admin panel, contact statistics, price freshness control, responsive web.

**Phase 2** `[FROM_TZ §15]`: Android/iOS apps, automatic payment integration, dealer management via Telegram
bot, AI product-name matching, price dynamics analysis, dealer rating, extended advertising cabinet, distributor
API, ERP/CRM integration.

**Explicitly excluded from MVP** `[FROM_TZ §15]`: in-platform order placement, payment for goods, delivery
management, automatic warehouse stock, credit/nasiya, dealer-to-dealer trading, complex logistics.

Note: the TZ says separate Android and iOS apps are not required in the first phase `[FROM_TZ §2.1]` and lists
them under phase 2 `[FROM_TZ §15]`. The Mini App is not an MVP requirement; if introduced later, its integration
and security scope requires a separate decision. Telegram dealer contact and notifications remain in MVP where
specified by the TZ.

## 6. Non-negotiable product principles

1. One canonical product catalog; duplicate product creation is prevented `[FROM_TZ §21.1]`.
2. Dealer offers are separate; each dealer owns its offer `[FROM_TZ §21.2]`.
3. Price freshness is controlled and visible `[FROM_TZ §21.3]`.
4. Excel import is mandatory `[FROM_TZ §21.4]`.
5. Region-aware search `[FROM_TZ §21.5]`.
6. Simple direct contact (phone, Telegram) `[FROM_TZ §21.6]`.
7. Dealer statistics `[FROM_TZ §21.7]`.
8. Admin control `[FROM_TZ §21.8]`.
9. Security and audit `[FROM_TZ §21.9]`.
10. Architecture ready to scale from Namangan to all of Uzbekistan `[FROM_TZ §21.10]`.

## 7. Bold but honest position

XDealer must **not** become a simple classified-ads site `[FROM_TZ §22]`. Its technical value is the combination of:

1. a single product catalog,
2. comparison of different dealers' offers,
3. price-freshness control.

If those three mechanisms are weakened, the product has no defensible difference from a Telegram group of dealer
price lists. This is the primary architectural risk to protect against (see [DOCUMENTATION_AUDIT.md](DOCUMENTATION_AUDIT.md)).

## 8. Timeline

Estimated for a small experienced team: **12–16 weeks** across 10 stages `[FROM_TZ §19]`. These are estimates, not
commitments; they depend on team size and design readiness. See [roadmap/DEVELOPMENT_ROADMAP.md](roadmap/DEVELOPMENT_ROADMAP.md).
