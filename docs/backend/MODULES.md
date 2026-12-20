# Backend Modules

Modular monolith `[FROM_TZ §8.3]`. Each module below documents purpose, responsibilities, entities, public
operations, dependencies, authorization, business rules, events and testing.

Global rules `[ARCHITECTURE_DECISION]`:

- A module owns its tables. No module writes another module's tables.
- Cross-module calls go through the owning module's service, not its repository.
- No circular module dependencies; shared logic lives in `common/` or the owning module.
- Public operations are the only entry points; everything else is internal.

---

## 1. AuthModule

- **Purpose:** phone OTP registration/login, JWT issuance, refresh rotation, sessions, Telegram initData exchange.
- **Entities:** `otp_codes`, `refresh_tokens`, `user_sessions`.
- **Operations:** `register`, `login`, `sendOtp`, `verifyOtp`, `refresh`, `logout`, `telegramSession`.
- **Dependencies:** UsersModule, TelegramModule (verify). The rate-limit store is not selected (ADR-001); distributed limiting is required before multi-instance production.
- **Authorization:** public endpoints; rate-limited.
- **Rules:** OTP TTL/attempts/resend limits; refresh rotation with reuse detection; password hashing; refresh token cleanup is chain-atomic in bounded transactions: a rotation chain is deleted only when every row is past the 30-day window, all chain rows are locked `FOR UPDATE` oldest-first, and predecessor rows are deleted before successors. It is idempotent and never deletes active tokens. If chain-wide locking cannot be established, cleanup is an implementation blocker.
- **Events:** `user.registered`, `user.logged_in`.
- **Testing:** OTP expiry, resend limits, refresh replay, invalid initData, rate limits; cleanup keeps active tokens, preserves session ownership and reuse history, deletes only fully eligible chains, handles concurrent workers and skipped locked chains, and is idempotent.

## 2. UsersModule

- **Purpose:** user profiles, language, status, Telegram link.
- **Entities:** `users`.
- **Operations:** `getMe`, `updateMe`, `setLanguage`, `linkTelegram`, `blockUser`.
- **Dependencies:** none upward; used by Auth, Companies.
- **Authorization:** self for profile; `user:manage` for admin changes.
- **Rules:** phone unique and normalized; deleted users soft-deleted, sessions revoked.
- **Events:** `user.updated`.
- **Testing:** language persistence, telegram uniqueness, blocked-user login denial.

## 3. CompaniesModule

- **Purpose:** company profile and membership/branch read composition.
- **Entities:** `companies`, `user_roles` (platform grants, read-only for permission resolution),
  `user_permissions` (individual grants, read-only for permission resolution). This module never writes grant tables.
- **Operations:** `createCompany`, `getCompany`, `updateCompany`, `resolveMembership`.
- **Dependencies:** UsersModule, GeographyModule, NotificationsModule.
- **Authorization:** member management requires `dealer:staff_manage`; company write requires ownership.
- **Rules:** dealer company requires STIR; user may join many companies; scope check on every operation.
- **Events:** `company.created`.
- **Testing:** company profile ownership and company-context resolution. Membership and branch writes are tested by
  their owning modules below.

## 4. CompanyMembersModule

- **Purpose:** invite/remove staff and assign company roles.
- **Entities:** `company_members`.
- **Operations:** `invite`, `accept`, `changeRole`, `remove`.
- **Dependencies:** CompaniesModule, UsersModule, NotificationsModule, AdminModule.
- **Authorization:** `dealer:staff_manage` for membership mutations (`addMember`, `revokeMembership`). Task 02.48-B2 (H-1): company read access never authorizes a mutation. Each mutation calls the fail-closed `requireAuthorization` gate (`common/authorization.ts`) before any read or write. The production app registers no authorization provider, so both mutations fail closed with 403 `AUTH_FORBIDDEN` until the auth/permission layer exists. `listMembers` still uses company read access only.
- **Rules:** one membership per (company, user); role must be company-scoped; the company primary owner (`companies.primary_user_id`) cannot be removed through ordinary membership management (422). `remove` runs in one READ COMMITTED transaction owned by CompanyMembersRepository.transaction: lock the membership row, mark it removed, then call `AdminModule.revokeCompanyScopedGrants(userId, companyId, actorId, tx)`. `CompanyMembersModule` never writes `user_permissions`.
- **Events:** `company.member_added`, `company.member_removed`, `company.staff_invited`, `company.staff_role_changed`.
- **Testing:** role escalation attempts, owner protection, fail-closed denial without provider / on denial / on provider error, authorized test double path, `dealer:staff_manage` request with company scope; membership removal revokes company-scoped grants in the same transaction with explicit READ COMMITTED isolation; injected revoke/audit failure rolls back both; global and other-company grants stay untouched.

## 5. BranchesModule

- **Purpose:** company branches, addresses, branch-scoped data.
- **Entities:** `company_branches`.
- **Operations:** `list`, `create`, `update`, `archive`.
- **Dependencies:** CompaniesModule, GeographyModule.
- **Authorization:** `dealer:update`.
- **Rules:** a branch belongs to exactly one company; branch-specific prices reference a branch.
- **Events:** `branch.created`.
- **Testing:** cross-company branch access denial.

## 6. StoresModule

- **Purpose:** store profile and store-side settings.
- **Entities:** `stores`.
- **Operations:** `getProfile`, `updateProfile`, `setNotificationSettings`.
- **Dependencies:** CompaniesModule, GeographyModule.
- **Authorization:** `store:update` (own company only).
- **Rules:** a store cannot modify dealer data; prefers region-based search.
- **Events:** `store.profile_updated`.
- **Testing:** store cannot access dealer endpoints (403/404).

## 7. DealersModule

- **Purpose:** dealer profile, registration, verification, status, service regions.
- **Entities:** `dealers`, `dealer_service_regions`.
- **Operations:** `register`, `getProfile`, `updateProfile`, `setServiceRegions`, `approve`, `reject`,
  `suspend`, `changePlan`.
- **Dependencies:** CompaniesModule, GeographyModule, SubscriptionsModule, NotificationsModule, AuditModule.
- **Authorization:** dealer methods `dealer:update`; admin methods `dealer:moderate`.
- **Rules:** unverified dealers invisible publicly; status transitions valid; all changes audited.
- **Events:** `dealer.pending`, `dealer.verified`, `dealer.rejected`, `dealer.suspended`.
- **Testing:** visibility matrix across statuses; forbidden transitions.

## 8. ProductsModule

- **Purpose:** canonical product catalog.
- **Entities:** `products`, `product_translations`, `product_barcodes`, `product_images`,
  `product_match_requests`, `product_search_terms`, `search_synonyms`.
- **Operations:** `searchAdmin`, `getById`, `createByModerator`, `update`, `merge`, `archive`,
  `addBarcode`, `requestNewProduct`.
- **Dependencies:** CategoriesModule, BrandsModule, ImportsModule, AuditModule.
- **Authorization:** `product:create` for requests; `product:moderate` for create/merge/archive.
- **Rules:** never duplicate; unique `barcode`, matching on `barcode_normalized`; uncertain match → moderator;
  archive not delete; owns the search service (normalization, aliases, ranking).
- **Events:** `product.created`, `product.merged`, `product.archived`, `product.match_requested`.
- **Testing:** barcode uniqueness conflict, merge re-points offers/history, archive preserves offers.

## 9. CategoriesModule

- **Purpose:** category tree.
- **Entities:** `categories`, `category_translations`.
- **Operations:** `list`, `create`, `update`, `archive`, `move`.
- **Dependencies:** none.
- **Authorization:** `product:moderate`.
- **Rules:** two-level tree; cannot archive category with active products without reassignment.
- **Events:** `category.created`.
- **Testing:** parent/child integrity, translation fallback.

## 10. BrandsModule

- **Purpose:** brands and duplicate brand merging.
- **Entities:** `brands`, `brand_translations`.
- **Operations:** `list`, `create`, `update`, `merge`, `archive`.
- **Dependencies:** ProductsModule (merge effect), AuditModule.
- **Authorization:** `product:moderate`.
- **Rules:** merged brand keeps a pointer; products re-pointed atomically.
- **Events:** `brand.merged`.
- **Testing:** merge moves products, no orphans.

## 11. OffersModule

- **Purpose:** dealer offers, offer regions, availability.
- **Entities:** `dealer_offers`, `offer_regions`.
- **Operations:** `listOwn`, `create`, `update`, `archive`, `setRegions`, `listByProduct`, `applyPromotionProjection` (internal projection update; does not define promotion eligibility).
- **Dependencies:** ProductsModule, CompaniesModule, GeographyModule, PricingModule.
- **Authorization:** `offer:create/update/archive`, own company only.
- **Rules:** owned by `company_id` (dealer company); optional `branch_id`;
  one active company-wide offer per product **and** one active offer per branch per product (partial indexes specified,
  not implemented); `price>0`; `min_order_qty>0`; `pack_quantity>0` required iff `selling_unit='box'`;
  `offer_regions ⊆ dealer_service_regions`; comparison only within one product's dimension.
- **Events:** `offer.created`, `offer.updated`, `offer.archived`, `offer.price_changed`.
- **Testing:** cross-dealer update denial; branch pricing; duplicate per scope; foreign branch rejection;
  unit normalization; region filter; promotion-price validation only under the owner-approved promotion model/rule.

## 12. PricingModule

- **Purpose:** price history, freshness computation and policy.
- **Entities:** `offer_price_history` (append); freshness is an OffersModule-owned projection on `dealer_offers`.
- **Operations:** `recordChange` (called by OffersModule in the offer transaction), `recomputeFreshness`, `getHistory`, `policy`.
- **Dependencies:** SystemSettingsModule. It accepts offer context from the caller and returns freshness results; it does not write `dealer_offers` directly.
- **Authorization:** internal + dealer read of own history.
- **Rules:** history append-only with `source`/`reason`; freshness derived from `last_price_updated_at`;
  thresholds from settings; `freshness` is never the offer lifecycle (`status` is `active`/`archived`).
- **Events:** `price.changed`, `offer.stale`, `offer.excluded`.
- **Testing:** threshold boundaries (3/4, 7/8, 14/15), reactivation on update, no `status='stale'` row is possible.

## 13. PromotionsModule

- **Purpose:** dealer promotions.
- **Entities:** `promotions`.
- **Operations:** `list`, `create`, `update`, `cancel`, `expireScheduled`.
- **Dependencies:** OffersModule, ProductsModule, GeographyModule, NotificationsModule.
- **Authorization:** `promotion:create/update`; `promotion:moderate` for review.
- **Rules:** `ends_at > starts_at` where applicable; scheduled lifecycle and consent-based notifications remain subject to the documented promotion model and owner decisions. No settled price-validation or offer-invalidation rule is declared here.
- **Events:** `promotion.created`, `promotion.expired`.
- **Testing:** date validation and auto-expiration; price validation only after target/type applicability is decided.

## 14. GeographyModule

- **Purpose:** geographic reference data (`regions`, `districts`, `cities`) and region validation/filtering.
- **Entities:** `regions`, `districts`, `cities`.
- **Operations:** `listRegions`, `listDistricts`, `listCities`, `validateRegion`.
- **Dependencies:** none.
- **Authorization:** public read; `settings:manage` to edit.
- **Rules:** Namangan seeded; inactive regions excluded from filters. Does not own dealer service-region assignments (`DealersModule`) or offer-region assignments (`OffersModule`).
- **Events:** `geography.updated`.
- **Testing:** filter correctness, inactive exclusion.

## 15. FavoritesModule

- **Purpose:** favorite products/dealers and recently viewed.
- **Entities:** `favorites`, `recently_viewed`.
- **Operations:** `add`, `remove`, `list`, `recordView`, `listRecent`.
- **Dependencies:** ProductsModule, CompaniesModule.
- **Authorization:** `favorite:manage`; self only.
- **Rules:** unique (user, target); prune recent to N.
- **Events:** `favorite.added`.
- **Testing:** duplicate favorite idempotency, private scoping.

## 16. ContactsModule

- **Purpose:** contact events (presses).
- **Entities:** `contact_events`.
- **Operations:** `create`, `listForDealer`, `stats`.
- **Dependencies:** OffersModule, CompaniesModule, AnalyticsModule.
- **Authorization:** `contact:create` for store; `analytics:dealer` to read.
- **Rules:** repeat detection; artificial activity filter; press ≠ sale.
- **Events:** `contact.created`.
- **Testing:** repeat marking, guest recording.

## 17. ImportsModule

- **Purpose:** Excel template, upload, validation, background import.
- **Entities:** `import_jobs`, `import_job_errors`.
- **Operations:** `getTemplate`, `upload`, `getJob`, `confirm`, `listJobs`.
- **Dependencies:** ProductsModule, OffersModule, PricingModule, StorageModule, Jobs.
- **Authorization:** `import:excel`.
- **Rules:** no duplicate product creation; match by barcode/size/brand; errors separate; save after confirm.
- **Events:** `import.completed`.
- **Testing:** malformed rows, duplicate prevention, large file background.

## 18. NotificationsModule

- **Purpose:** SMS/Telegram/in-app notifications.
- **Entities:** `notifications`.
- **Operations:** `send`, `listMine`, `markRead`, `settings`.
- **Dependencies:** TelegramModule, SMS integration, UsersModule.
- **Authorization:** self; internal.
- **Rules:** consent-based; channel preference; retries.
- **Events:** `notification.sent`, `notification.failed`.
- **Testing:** retry/backoff, preference filtering.

## 19. SubscriptionsModule

- **Purpose:** plans, subscriptions, limits.
- **Entities:** `plans`, `subscriptions`.
- **Operations:** `listPlans`, `createSubscription`, `cancel`, `applyPlanLimits`, `expireDue`.
- **Dependencies:** CompaniesModule, PaymentsModule, SystemSettingsModule.
- **Authorization:** `subscription:manage`; `plan:manage` for admin.
- **Rules:** one live subscription per company (`pending_activation`, `trial`, `active`, `past_due`); a
  subscription and its `pending` payment are created together; limits enforced inside the write transaction;
  expiry applies restrictions without deleting data.
- **Events:** `subscription.activated`, `subscription.expired`, `subscription.past_due`.
- **Testing:** limit enforcement under concurrency, expiry behavior, double subscription prevention,
  `pending_activation → active` only via a verified payment.

## 20. PaymentsModule

- **Purpose:** subscription payments (manual MVP; provider-ready).
- **Entities:** `subscription_payments`.
- **Operations:** `createIntent`, `confirmManual`, `webhookPayme`, `webhookClick`, `webhookUzum`.
- **Dependencies:** SubscriptionsModule, AuditModule.
- **Authorization:** `subscription:manage`; admin `subscription:manage`.
- **Rules:** manual confirmation is supported. Webhook retries can be safely deduplicated only after the provider event
  identity and transactional receipt contract are defined; `external_id` alone identifies a provider transaction, not
  necessarily each event. A verified valid payment activates the plan.
- **Events:** `payment.paid`, `payment.failed`.
- **Testing:** duplicate same-event replay, same event id with changed payload rejection, signature verification, plan activation;
  receipt storage/provider event-id contract remains unresolved and unimplemented.

## 21. AdvertisementsModule

- **Purpose:** ad placements and labeling.
- **Entities:** `advertisements`.
- **Operations:** `listActive`, `create`, `update`, `end`.
- **Dependencies:** CompaniesModule, CategoriesModule.
- **Authorization:** `advertisement:manage`.
- **Rules:** every ad marked "Advertisement"/"Sponsored"; date window valid.
- **Events:** `advertisement.ended`.
- **Testing:** labeling presence, date filtering.

## 22. ComplaintsModule

- **Purpose:** complaints and moderation.
- **Entities:** `complaints`.
- **Operations:** `create`, `listMine`, `listAdmin`, `changeStatus`, `resolve`.
- **Dependencies:** CompaniesModule, ProductsModule, NotificationsModule, AuditModule.
- **Authorization:** `complaint:create`; `complaint:moderate`.
- **Rules:** reporter can see own complaint status; status changes notify reporter.
- **Events:** `complaint.created`, `complaint.status_changed`.
- **Testing:** status transitions, notification.

## 23. AnalyticsModule

- **Purpose:** search stats, dealer and admin analytics, KPIs.
- **Entities:** read models over `searches`, `contact_events`, `favorites`, `subscriptions`.
- **Operations:** `dealerDashboard`, `adminDashboard`, `kpis`, `recordSearch`.
- **Dependencies:** ContactsModule, CompaniesModule, SubscriptionsModule.
- **Authorization:** `analytics:dealer` (own company) / `analytics:platform`.
- **Rules:** company-scoped aggregation; no cross-company data.
- **Events:** `analytics.aggregated`.
- **Testing:** scoping, KPI computation correctness.

## 24. AdminModule

- **Purpose:** admin orchestration across modules and platform grant management.
- **Entities:** `user_roles`, `user_permissions` (write, Q-Identity-06); reads across for orchestration; `audit_logs` stays with AuditModule.
- **Operations:** `dashboard`, `dealers`, `catalog`, `brands`, `ads`, `plans`, `complaints`, `grantPlatformRole`, `revokePlatformRole`, `grantPermission`, `revokePermission`, `revokeCompanyScopedGrants`.
- **Dependencies:** all admin-facing modules; it does not import `CompanyMembersModule` (`CompanyMembersModule` calls `AdminModule`'s public revoke operation), so the dependency direction adds no cycle.
- **Authorization:** `dealer:moderate`, `product:moderate`, `advertisement:manage`, `plan:manage`; individual permission grants only by Super Admin (Q-Identity-07, provider rule still open). Task 02.48-B2 (H-2): every privileged grant lifecycle method (`grantPlatformRole`, `revokePlatformRole`, `grantPermission`, `revokePermission`) calls the fail-closed `requireAuthorization` gate for `role:manage` before any read or write. No production authorization provider is registered, so all four fail closed with 403 `AUTH_FORBIDDEN`. An `actorId`, module visibility or a role label is never authorization. A provider error, missing provider or malformed decision denies. Whether the provider must encode the Q-Identity-07 Super Admin rule remains open; no speculative rule and no Q-Identity-08 conflict rule is implemented here.
- **Rules:** internal grant lifecycle is implemented without HTTP controllers. Admin actions are audited through `AuditService.record(tx, input)` in the same transaction; audit action names and payload snapshots are provisional until the owner fixes the event contract. Platform role must have `scope = 'platform'`; individual grants need a non-empty reason of at most 255 code points and a future expiry, forbid self-grant, and are audited on grant and revoke. An active, unexpired grant is returned unchanged (idempotent, no new audit). An expired active grant is revoked and a new row is inserted in one transaction. Expiry in `grantPermission` is decided with fresh database time (`SELECT now()` through the same transaction client) read after the membership and grant locks are held; the same timestamp is used for the expiry comparison and `revokedAt`, and each retry attempt reads a new time (M-1, 02.48-B2). Platform role and permission revocation keep history (`revoked_at`/`revoked_by`) and do not hard-delete. A company-scoped grant locks the active `company_members` row `FOR SHARE`, re-checks active status, then locks any existing active grant `FOR UPDATE`. Grant and removal paths use membership → grants lock order. Retry `23505` only when the reported constraint/index name exactly matches an expected active partial unique index; roll back, re-read in a fresh transaction and retry at most once, then return a deterministic conflict. If the constraint name is not readable, do not retry. `revokeCompanyScopedGrants(userId, companyId, actorId, tx)` is the internal cleanup operation called only by the authorized `CompanyMembersModule.revokeMembership` inside the same READ COMMITTED transaction: lock membership FOR SHARE, read applicable active grant ids ordered ascending (no row lock), then lock each grant row FOR UPDATE by id individually in ascending id order, re-check eligibility after each lock (skip a row that became revoked, missing, or outside the user+company), set revoke fields, write audit rows through `AuditModule.record`, and return the revoked count. A sorted id list does not prove PostgreSQL lock acquisition order; real lock behaviour needs integration tests (M-2, 02.48-B2). With `tx`, it never opens, commits or rolls back a transaction; any failure propagates so the caller rolls back the whole operation. AdminRepository and CompanyMembersRepository set isolation level READ COMMITTED explicitly on their interactive transactions (M-4, 02.48-B2).
- **Revoke semantics (M-3, 02.48-B2):** `revokePermission(actorId, grantId)` revokes only the referenced grant row. It does not revoke a replacement or later grant for the same user+permission[+company] tuple. Historical rows stay intact. Tuple-level revocation (revoke every active grant for a tuple) is a separate unresolved contract and is not implemented.
- **Writer boundary:** role/permission catalog and `role_permissions` matrix ownership is open under TD-01; no writer is assumed here. `AdminModule` is the sole writer of `user_roles` and `user_permissions`; it locks `company_members` read-only and never writes it. `CompanyMembersModule` calls `AdminService.revokeCompanyScopedGrants` and never writes `user_permissions`.
- **Events:** provisionally `admin.platform_role.granted`, `admin.platform_role.revoked`, `admin.user_permission.granted`, `admin.user_permission.revoked`; final names and payloads remain an owner decision.
- **Testing:** fail-closed denial without provider / on denial / on provider error for all four privileged methods; explicit authorized test double path; platform-role scope guard, active idempotency and revoked-history preservation; grant/revoke audit and expiry; fresh database time after locks and on retry; self-grant denial; company-scoped reserved-permission denial; company-scoped grant membership lock and rejection for removed/inactive membership; named-index `23505` retry once in a fresh transaction and no retry for other or unreadable conflicts; deterministic per-id ascending lock request and skip of revoked/foreign/missing rows; membership-removal transaction handoff with cleanup failure propagation; explicit READ COMMITTED transaction options; lock-order checks; boundary test proves `CompanyMembersModule` never writes `user_permissions` and `AdminModule` never writes `company_members`. PostgreSQL row-lock, isolation and rollback behaviour is not verified by mocks; the required integration tests are listed in the Task 02.48-B2 report and need an authorized PostgreSQL milestone (membership→grant lock ordering under concurrent removal and grant, expired-grant race after lock wait, per-id lock wait and deadlock detection, READ COMMITTED re-read after waiting, transaction rollback of membership + grants + audit, `SELECT now()` clock source).

## 25. AuditModule

- **Purpose:** append-only audit log.
- **Entities:** `audit_logs`.
- **Operations:** `record`, `list`.
- **Dependencies:** none (called by all).
- **Authorization:** `audit:read`.
- **Rules:** append-only; no update/delete; redact secrets; all `audit_logs` writes go through `AuditService.record(tx, input)`.
  One payload node budget (1000 nodes) is shared by `before` and `after` per record. Property names are measured in
  Unicode code points before normalization and limited to 128; oversized names become a bounded marker key and their
  values are replaced without traversal. Normal-length names are redacted with the free-text policy, and sanitized-key
  or marker collisions receive deterministic `#n` suffixes. Output properties are own data properties, so `__proto__`
  is preserved safely. The 128-code-point limit applies to the original input key, measured before normalization. A
  normal-length input key can grow after embedded secrets or PII are replaced, so the sanitized output key can be
  longer than 128 code points; it stays bounded by the free-text redaction limit (2000 code points plus the
  truncation marker). Oversized input keys (more than 128 code points) become the fixed marker key and their values
  are replaced with `[REDACTED]` without traversal. Values under sensitive or redacted property names, and values
  under oversized keys, are replaced with `[REDACTED]` without traversal. Phone-key strings are masked as `***last4`
  (four or fewer digits become `[REDACTED]`); non-string phone-key values become `[REDACTED]`. Reached unsupported
  object values and non-finite numbers reject; values hidden by sensitive, phone, redacted-key or oversized-key
  rules or by depth/node limits become markers; Date, Error, bigint, function and symbol use supported conversions.
  `userAgent` original input must be at most 255 code points; redacted output is bounded to 255 code points without
  splitting markers.
  Dependency-cruiser blocks imports of `AuditRepository` and audit internals. The source boundary test detects literal
  `auditLog`, `AuditRepository` and `audit_logs` references in `apps/api/src` TypeScript files, including literal raw SQL
  calls (`$executeRaw`, `$queryRaw` and the unsafe variants). Static scanning does not detect computed delegate access
  or dynamically constructed SQL table names. An AST ban on all raw SQL outside AuditModule is not added because the
  health check legitimately uses `$queryRaw` for `SELECT 1`. Database privileges remain the final enforcement layer.
  Product phone
  format is E.164; accepted local phone formats and numeric business identifier formats remain open, local separated
  forms are masked conservatively and bare local digit strings are not masked. Approved docs fix `ip_hash varchar(64)`
  but not the hash algorithm, encoding, minimum length, salt/HMAC key management or rotation; those remain owner
  decisions.
- **Events:** none.
- **Testing:** immutability, redaction, single per-record payload budget, property-name input limit and sanitized
  output growth, marker collisions, `__proto__`/`constructor`/`prototype` own keys, cyclic plus oversized-key cases,
  exact string boundaries, large key counts, `userAgent` redaction bounds, ownership literal boundary, and dynamic SQL
  bypass fixture.

## 26. TelegramModule

- **Purpose:** bot webhook, initData verification, notifications, deep links.
- **Entities:** none own. Writes `user_sessions.auth_method='telegram'` through AuthModule; stores no Telegram
  payload.
- **Operations:** `handleUpdate`, `verifyInitData`, `sendMessage`, `buildDeepLink`.
- **Dependencies:** AuthModule, UsersModule, NotificationsModule.
- **Authorization:** webhook secret; internal.
- **Rules:** verify HMAC over the data-check-string; freshness window; replay cache; idempotent updates by
  `update_id`; never log or persist `initData` (AR-06).
- **Events:** `telegram.linked`.
- **Testing:** invalid hash, replay, unknown webhook path.

## 27. SystemSettingsModule

- **Purpose:** configurable business settings.
- **Entities:** `system_settings`.
- **Operations:** `get`, `set`, `list`.
- **Dependencies:** none.
- **Authorization:** `settings:manage`.
- **Rules:** validated types; cached; changes audited.
- **Events:** `settings.updated`.
- **Testing:** type validation, cache invalidation.

---

## Dependency direction (no cycles)

```mermaid
flowchart LR
    Auth --> Users
    Auth --> Telegram
    Companies --> Users
    CompanyMembers --> Companies
    CompanyMembers --> Admin
    Branches --> Companies
    Stores --> Companies
    Dealers --> Companies
    Dealers --> Subscriptions
    Catalog["Products/Categories/Brands"] --> Companies
    Offers --> Catalog
    Offers --> Companies
    Offers --> Pricing
    Promotions --> Offers
    Imports --> Offers
    Contacts --> Offers
    Analytics --> Contacts
    Admin --> Dealers
    Admin --> Catalog
    Admin --> Complaints
    Notifications --> Users
    Payments --> Subscriptions
    Telegram --> Users
```

Every arrow points downstream only. `Admiudited.
- **Events:** `settings.updated`.
- **Testing:** type validation, cache invalidation.

---

## Dependency direction (no cycles)

```mermaid
flowchart LR
    Auth --> Users
    Auth --> Telegram
    Companies --> Users
    CompanyMembers --> Companies
    CompanyMembers --> Admin
    Branches --> Companies
    Stores --> Companies
    Dealers --> Companies
    Dealers --> Subscriptions
    Catalog["Products/Categories/Brands"] --> Companies
    Offers --> Catalog
    Offers --> Companies
    Offers --> Pricing
    Promotions --> Offers
    Imports --> Offers
    Contacts --> Offers
    Analytics --> Contacts
    Admin --> Dealers
    Admin --> Catalog
    Admin --> Complaints
    Notifications --> Users
    Payments --> Subscriptions
    Telegram --> Users
```

Every arrow points downstream only. `AdminModule` owns the platform grant tables (`user_roles`, `user_permissions`) and orchestrates other modules; it does not write other modules' tables. `CompanyMembersModule` calls the public `AdminModule.revokeCompanyScopedGrants` operation inside its membership-removal transaction and never writes `user_permissions` directly. Role/permission catalog and `role_permissions` writer ownership remains open under TD-01.
