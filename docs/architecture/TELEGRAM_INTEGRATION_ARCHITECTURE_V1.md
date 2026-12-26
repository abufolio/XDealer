# Telegram Bot + Telegram Mini App Integration Architecture V1

- **Status:** Architecture proposal for review. Not an approval, not an ADR set in `Accepted` status, not an implementation.
- **Date:** 2026-12-25
- **Baseline:** `origin/main` at `8896f83` (`Add production remediation roadmap and OTP rate limiting hardening`), inspected in a separate Git worktree on branch `feat/telegram-bot-mvp`.
- **Scope:** Telegram Bot, Telegram Mini App, backend Telegram adapter, account linking, webhook security, notifications, data proposals, ADRs, testing and operations.
- **Boundary:** Documentation only. No bot code, no dependency, no bot token, no webhook registration, no schema change, no migration, no environment secret change, no deployment change, no authentication behavior change, no merge.
- **Canonical Phase 1B contract (2026-12-26):** `docs/planning/TELEGRAM_PHASE_1B_FINAL_SPECIFICATION_V1.md` controls webhook authentication, lifecycle, retry, retention, schema, body limits and fencing. This document keeps the architecture rationale; conflicting earlier details are corrected there.

Labels used in this document:

- `[IMPLEMENTED]` — verified in the repository at the baseline above.
- `[PROPOSED]` — recommendation in this document; requires review or owner approval before implementation.
- `[UNRESOLVED]` — an owner or technical decision that must close before the dependent phase starts.
- `[NOT IMPLEMENTED]` — named in existing documentation but absent from code.

Related existing documents (all on the baseline):

- `docs/architecture/TELEGRAM_ARCHITECTURE.md` — earlier proposal; some points are refined here and one point is changed (webhook secret header instead of secret path). It is not modified by this task.
- `docs/integrations/TELEGRAM.md` — setup/operations notes; not modified.
- `docs/decisions/ADR-004-TELEGRAM-MINI-APP.md` — **Proposed**, says the Mini App is optional/deferred and not mandatory for MVP. This document does not change that status.
- `docs/backend/AUTHENTICATION.md`, `docs/backend/AUTHORIZATION.md`, `docs/architecture/SECURITY_ARCHITECTURE.md`
- `docs/api/API_CONVENTIONS.md`, `docs/api/AUTH_ENDPOINTS.md`
- `docs/infrastructure/DEPLOYMENT.md`, `docs/infrastructure/ENVIRONMENT_VARIABLES.md`
- `docs/planning/PRODUCTION_REMEDIATION_ROADMAP_V1.md`

---

## 1. Context and goals

XDealer is a B2B FMCG dealer-offer platform for Uzbekistan, with the first pilot in Namangan and UI locales Uzbek Latin (`uz-Latn`) and Russian (`ru`). The current repository contains the identity/tenancy foundation, phone OTP authentication, company membership and authorization, a product catalog, dealer offer management, store search with offer comparison, and contact initiation.

The goal of this design is a Telegram integration that:

1. Adds a Telegram Bot for onboarding, account linking, a Mini App launcher, basic support navigation, and user notifications.
2. Opens the existing XDealer web experience as a Telegram Mini App without a second frontend or a second business backend.
3. Keeps XDealer's existing authentication, session, JWT and authorization rules canonical.
4. Adds no second identity system and no automatic permission or role grants.
5. Uses PostgreSQL-backed state where durability is required and adds no new cache, queue or bot infrastructure for the pilot without an approved decision.
6. Is specific to the current routes, roles, permissions, schema, logging and deployment realities.

Non-goals of this design: in-platform ordering/payment, dealer price management through bot chat, an admin bot console, marketing broadcasts, Telegram payments/Stars, replacing SMS OTP with Telegram `requestContact` (open question Q-04), and any new product capability not present in the baseline.

---

## 2. Telegram platform documentation review

- **Documentation review date:** 2026-12-25 (rechecked for this revision).
- **Official sources used only:**
  - `https://core.telegram.org/bots/api`
  - `https://core.telegram.org/bots/webapps`
  - `https://core.telegram.org/bots/api-changelog`
- **Current Bot API version:** **Bot API 10.5**, dated **November 22, 2026** (changelog; Bot API 10.4 is dated November 9, 2026).

Relevant verified behavior only:

| Topic | Official behavior / rule | Design use |
|---|---|---|
| Bot authorization | All Bot API calls use HTTPS `https://api.telegram.org/bot<token>/METHOD_NAME`; the token controls the bot and must be kept secure. | Token is backend-only; never sent to the browser. |
| Updates and `update_id` | An `Update` has a unique integer `update_id` that increases sequentially; Telegram notes it is useful with webhooks to ignore repeated updates or restore order. Updates are kept no longer than 24 hours. | Durable inbox keyed by `update_id`; order is not assumed. |
| Webhook | `setWebhook` sends HTTPS POST with a JSON `Update`. Non-2xx responses cause repeated requests and eventual give-up; the documented contract does not specify the retry schedule or whether `Retry-After` is honored, so it must not be relied on; repeated `410 Gone` for more than 23 hours can auto-remove the webhook. `secret_token` (1–256 chars, `A-Z a-z 0-9 _ -`) makes every request carry `X-Telegram-Bot-Api-Secret-Token`. Webhook and `getUpdates` are mutually exclusive. | Header-only secret, retry handling, no secret in URL; webhook in deployed use. |
| Mini App `initData` | `Telegram.WebApp.initData` is the raw string to validate on the server. `initDataUnsafe` is explicitly marked as data that must not be trusted. | Server validates raw `initData`; `initDataUnsafe` is never used for identity. |
| `initData` signing and canonicalization | The data-check-string contains all received fields except `hash`, sorted alphabetically, as `key=<value>` lines joined by LF. The secret key is HMAC-SHA-256 of the bot token keyed by `WebAppData`; the hash is HMAC-SHA-256 of the data-check-string with that secret key. Parsing `user` is safe only after the hash is valid; `auth_date` freshness must be checked separately. The signed content is the canonical data-check-string, not the raw query-string order. | Canonical `data_check_string`, HMAC first, canonical replay fingerprint, freshness check. |
| Third-party signature | Optional Ed25519 `signature` verification with Telegram public keys, data-check-string prefixed by `bot_id:WebAppData`, plus `auth_date` freshness. | Optional defense-in-depth; never replaces first-party HMAC. |
| Mini App launch data | Official docs state `WebAppInitData` is empty when a Mini App is launched from a keyboard button or from inline mode. A `web_app` keyboard button can use `sendData`; menu-button launches behave like inline-button launches; main Mini App and direct links accept `startapp` and pass `start_param`/`tgWebAppStartParam`. | Launch compatibility table in §10.4; empty or missing `initData` never authenticates. |
| Mini App JS API | `colorScheme`, `themeParams` CSS variables (e.g. `--tg-theme-bg-color`), `BackButton`, `MainButton`/`BottomButton`, viewport and safe-area fields are available. | Theme, viewport and BackButton plan in §10.3. |
| Broadcast limits | Default bots can send up to 30 messages per second for broadcasts; Paid Broadcasts can raise this to up to 1000 per second with Telegram Stars cost. Flood control can return `429` with `ResponseParameters.retry_after`. | Pacing; no paid broadcasts in MVP. |
| Mini App origin restriction (changelog) | On July 14, 2026 Telegram hardened Mini Apps by disallowing Mini App methods from origins different from the original Mini App domain; protection was enabled automatically on July 20, 2026 with BotFather opt-out. | Host the Mini App on the single `WEB_BASE_URL` origin; no third-party origin. |

---

## 3. Current repository findings## 3. Current repository findings

All findings below were verified in the baseline worktree (`origin/main`, `8896f83`). This section is the source of truth for what exists and what is missing.

### 3.1 Workspace, stack, and deployment

| Area | Verified state |
|---|---|
| Monorepo | pnpm workspace (`apps/*`, `packages/*`), Node `>=24.15.0`, pnpm `>=12.29.0`. Packages: `apps/api`, `apps/web`, `packages/shared`, `packages/config`. |
| API stack | NestJS `12.6.3` with Express adapter, Prisma `7.10.1` with `@prisma/adapter-pg` and `pg`, `helmet`, `pino`, `jose`, `class-validator`/`class-transformer`. No bot framework (no grammY), no Telegram SDK, no `@nestjs/throttler`. |
| Web stack | Next.js `16.5.1` App Router with React `19.3.1`, standalone output. No Tailwind/shadcn dependencies are present in `apps/web/package.json`; UI is custom CSS in `src/styles`. |
| Shared package | `packages/shared` exports only `AUTHORIZATION_CATALOG`/roles/permissions and health contracts. No auth, user, company or Telegram contracts. |
| Config package | `packages/config` contains ESLint and TypeScript base configs only. |
| Production topology | `docker/production/docker-compose.yml` has exactly three services: `api`, `web`, `nginx`. PostgreSQL is external. No `worker`, no queue, no cache, no `apps/bot`. Networks: edge-net, internal web-net, internal api-net, data-net. API publishes no host port. Nginx is the single public entry point. |
| Nginx | `docker/production/nginx/default.conf`: `/api/` → `api:4000`, `/` → `web:3000`, a coarse `/api/v1/auth` rate-limit zone (60 r/m, burst 30), loopback health listener. No rule for a Telegram webhook and no generic `/api/` IP limiter. |
| Deployment gates | Production is NO-GO on several open findings: trusted-proxy measurement (`SEC-001`), direct-origin verification (`SEC-002`), live DevSMS delivery (`SEC-003`), schema freeze/migrations (`DB-001`), TLS (`INF-001`), backup/restore (`INF-003`), monitoring/alerting (`INF-004`). This design does not change them. |
| Queue/cache decision | Owner decision `ODR-A01` approved: no shared cache and no queue backend is selected for bootstrap; Redis/BullMQ need a separate justified decision. Rate limiting is single-instance in-process for the pilot (`ODR-R01`); distributed limiting is required before multi-instance. |

### 3.2 Authentication, sessions, and authorization

| Area | Verified state |
|---|---|
| Global guards | `AuthModule` registers global `AuthGuard` then `PermissionsGuard` (`APP_GUARD`). Only `@Public()` routes bypass authentication. Every non-public route needs explicit `@RequirePermission` or `@AuthenticatedOnly` metadata. |
| Access token | `[IMPLEMENTED]` Ed25519 (`EdDSA`) compact JWS via `jose`, `typ` `application/vnd.xdealer.access-token+jwt`, fixed 900 s TTL, 60 s clock skew, required claims `iss, exp, aud, sub, client_id, iat, jti, sid` plus optional `auth_time`. Trusted local keyring selected by `kid`. Produced by `AccessTokenSigner`, verified by `Ed25519AccessTokenVerifier`. No role, permission, company, phone or Telegram claims in the token. |
| Session check | `AuthGuard` validates claims, then loads the persisted `UserSession` by `(sid, sub)` and requires `revokedAt IS NULL`, unexpired `expiresAt`, an active user and no soft delete. Revocation is immediate. Principal is frozen `{ userId, sessionId }`. |
| OTP auth | `[IMPLEMENTED]` `POST /api/v1/auth/otp/request`, `/auth/otp/verify`, `/auth/complete`. OTP stored as keyed HMAC (`OTP_SECRET`/`OTP_SECRETS`), attempts/TTL/cooldown enforced, verification returns a single-use verification grant (`VerificationGrant`), `/auth/complete` consumes the grant, creates the `User` if absent (requires `fullName`, sets `status='active'`, `preferredLanguage='uz-Latn'`), and issues credentials with `authMethod='otp'`. |
| Session issuance | `[IMPLEMENTED]` `CredentialIssuanceService.issueForVerifiedIdentity` is an internal trusted service that already accepts `authMethod: 'otp', 'password', 'telegram'`. It creates `UserSession` (absolute expiry `SESSION_ABSOLUTE_MS`) and an opaque refresh token (32 bytes, base64url, SHA-256 hash stored), signs the access token, and returns `{ accessToken, refreshToken, tokenType, expiresIn }`. It is exported from global `AuthModule`. |
| Refresh | `[IMPLEMENTED]` `POST /api/v1/auth/refresh` with body `{ refreshToken }`, one-time rotation, reuse detection revoking the whole session family. |
| Logout/revocation | `[IMPLEMENTED]` `POST /auth/logout`, `POST /auth/logout-all`, `DELETE /auth/sessions/:id`. `SessionService`/`SessionRepository` revoke `user_sessions.revoked_at` and active `refresh_tokens.revoked_at` in one `READ COMMITTED` transaction with ownership predicates. There is **no** method yet to revoke only sessions with `authMethod='telegram'`, and documented revoke-all triggers for Telegram unlink are not wired. |
| Transport | API `CORS_ORIGINS` is an explicit allowlist; `credentials: false`; `AuthGuard` accepts only `Authorization: Bearer <token>`. Web `ApiClient` stores tokens **in memory only** (`MemorySessionStore`), sends Bearer, uses `credentials: 'omit'`, and clears the session on page reload. Cookie transport is `[NOT IMPLEMENTED]` / proposed. |
| Authorization model | `PersistedAuthorizationProvider` delegates read-only resolution to `AuthorizationResolutionService` (platform scope from `user_roles` + global grants; company scope requires active `company_members` row). Permission resolution combines company role permissions and active unexpired grants; denial by default. Company route scope is read only from the canonical `:companyId` route parameter. `X-Company-Id` is a selector validated against membership, never an authorization source. |
| Roles/permissions | Roles in shared catalog: `super_admin`, `catalog_moderator`, `dealer_moderator` (platform); `dealer_owner`, `store` (company). Permissions: `analytics:dealer`, `catalog:*`, `contact:create`, `dealer:moderate`, `dealer:staff_manage`, `offer:*`, `role:manage`, `search:read`, `settings:manage`. |
| Telemetry on auth | `OtpAuthService` writes audit rows (`auth.otp.requested`, `auth.otp.verified`, `auth.login.completed`) with hashed phone/IP. `AuditService.record(tx, input)` exists. Audit event names for Telegram are `[UNRESOLVED]` (not invented here). |

### 3.3 Schema (baseline, 791 lines)

`[IMPLEMENTED]` models relevant to this design:

- `User`: UUID `id`, active-only unique `phone`, nullable unique `telegramId BigInt` (`@unique`, comment: "Specified, not implemented"), `preferredLanguage` `varchar(8)` default `uz-Latn`, `status`, `deletedAt`, timestamps.
- `UserSession`: `id`, `userId`, `authMethod` enum (`otp`, `password`, `telegram`), `userAgent`, `ipHash`, `createdAt`, `lastSeenAt`, `expiresAt`, `revokedAt`.
- `RefreshToken`: `tokenHash` unique, `sessionId`/`userId` composite FK, `replacedBy` unique nullable, expiry/revocation.
- `OtpCode`, `VerificationGrant`, `OtpRateLimitAttempt` (durable OTP limiter with keyed HMAC identifiers).
- `Company` (`type`: store/dealer/distributor; `status`: pending/verified/rejected/suspended/inactive; `primaryUserId`, region/district scalars), `CompanyMember` (`roleId`, `status`, unique `(companyId, userId)`), `CompanyBranch`, `Store`, `Dealer` (`telegramUsername varchar(64)`, public contact handle, no uniqueness).
- `Role`, `Permission`, `UserRole`, `RolePermission`, `UserPermission`, `AuditLog`.
- `Product` (`nameUz` required, `nameRu` optional, brand/category, dimension/base unit/quantity, barcode, status), `DealerOffer` (company-wide only: no branch column; price, currency, sellingUnit, packQuantity, minOrderQty, availabilityStatus, priceValidUntil, lastConfirmedAt, status; active partial unique `(companyId, productId)`), `ContactEvent` (`storeUserId`, `storeCompanyId`, `offerId`, `channel` phone|telegram, `occurredAt`).
- Enums include `AuthMethod.telegram` and `ContactChannel.telegram`.

No Telegram-specific tables exist. Migrations folder has three migrations; schema is **not frozen** and migration work is blocked by `DB-001`.

### 3.4 API surface (actual controllers)

All routes are under global prefix `/api/v1` except `GET /health/ready`.

| Area | Implemented routes (verified) |
|---|---|
| Health | `GET /api/v1/health` (liveness, public), `GET /health/ready` (readiness, DB only). |
| Auth | `POST /auth/otp/request` (public), `POST /auth/otp/verify` (public), `POST /auth/complete` (public), `POST /auth/refresh` (public), `POST /auth/logout`, `POST /auth/logout-all`, `DELETE /auth/sessions/:id` (all `@AuthenticatedOnly`). `TestOtpController` exists only in test mode. |
| Products | `GET /products`, `GET /products/:id` (public); create/update/archive with platform `catalog:*` permissions. |
| Companies | `POST/GET/PATCH /companies...` `@AuthenticatedOnly` with repository ownership scoping; no declarative permission contract yet. |
| Company members | `POST /companies/:companyId/members` and `DELETE .../members/:userId` require `dealer:staff_manage` company scope; `GET` is `@AuthenticatedOnly`. |
| Store search | `GET /companies/:companyId/search` and `GET /companies/:companyId/products/:productId/offers`, both require `search:read` in company scope. Search requires store membership and region; offers return dealer public view, normalized price, freshness and `contactChannels { phone, telegram }` booleans. |
| Dealer offers | `GET/POST /companies/:companyId/offers`, `GET/PATCH /companies/:companyId/offers/:offerId`, `POST .../:offerId/archive`, `POST .../:offerId/confirm` with `offer:read`, `offer:create`, `offer:update` and `offer:archive` company scope. |
| Contact | `POST /companies/:companyId/offers/:offerId/contact` requires `contact:create` company scope. In one transaction it locks store company/membership, validates store type and region, checks public offer eligibility, locks dealer/product/offer, selects destination from `Dealer.phone` or `Dealer.telegramUsername`, inserts a `ContactEvent`, and returns `{ id, offerId, channel, destination, occurredAt }`. Rate limit 30/rolling 60 s per userId, in-process. **No notification is emitted.** |
| Admin | `POST /admin/companies/:companyId/{approve,reject,suspend,restore,reconsider}` require platform `dealer:moderate`. Status changes and audit writes happen inside `AdminService`. |

Routes named in `docs/api/AUTH_ENDPOINTS.md` such as `POST /telegram/session`, `POST /users/me/telegram/link`, `DELETE /users/me/telegram/link`, `POST /telegram/webhook/...` and `/notifications*` are **not implemented**; there is no `users` controller.

### 3.5 Web application

`[IMPLEMENTED]` Next.js App Router pages:

- `/` — landing page (landing feature components, demo data).
- `/login` — `LoginFlow` phone → OTP → optional full name → complete; stores tokens in memory; redirects to validated `returnTo` or `/select-company`.
- `/select-company` — lists user companies and selects one.
- `/store/[companyId]` — store workspace.
- `/store/[companyId]/search` — `StoreSearchScreen` using `GET /companies/:companyId/search`.
- `/store/[companyId]/products/[productId]` — `ProductOffersScreen` with offer comparison cards, contact initiation dialog (`initiateContact`), destination display (`tel:` / `https://t.me/...`) after success.
- `/dealer/[companyId]`, `/dealer/[companyId]/offers`, `/dealer/[companyId]/offers/new`, `/dealer/[companyId]/offers/[offerId]` — dealer workspace and offer management.
- Locale: `LocaleProvider`, dictionaries `src/messages/uz-Latn.ts` (default, typed shape) and `src/messages/ru.ts`; `fillTemplate` helper. No server-side locale routing.
- Layout: `metadata`, `viewport` with fixed `themeColor`; **no Telegram WebApp script**, no Mini App detection, no `themeParams` CSS bridging, no Telegram back button integration, no route handlers/BFF, no cookie auth.

### 3.6 Logging, security controls and tests

| Area | Verified state |
|---|---|
| Logging | Pino JSON logger with two-layer redaction before pino: sensitive key names (`password`, `secret`, `token`, `authorization`, `cookie`, `otp`, `session_*`, `signing_key`, etc.) and free-text scrubbing (Bearer, JWT, URL credentials, `key=value`, JSON-style assignments). Fail-closed to `[REDACTION_FAILED]`. **On `origin/main` there is no dedicated `initData` redaction.** The unmerged `chore/production-readiness-remediation` branch adds `initData`/`tgWebAppData` redaction and tests; that work is not in this baseline and must not be assumed present. |
| Request security | Helmet, strict trusted-proxy function from `TRUSTED_PROXY_CIDRS` (no blanket `trust proxy`), request-id middleware, CORS allowlist with `credentials: false`, validation pipe (whitelist/unknown-field rejection), global exception filter with the approved error envelope/code catalog (`TELEGRAM_INVALID_INIT_DATA` and `TELEGRAM_LINK_REQUIRED` already exist in the catalog; no `TELEGRAM_ALREADY_LINKED`/replay code exists). |
| Rate limiting | OTP limiter is durable (`OtpRateLimitAttempt`) with per-phone/per-IP HMAC keys and fail-closed behavior. Contact initiation limiter is in-memory per user (30/min, `Retry-After`, single instance). `/telegram/session` 20/min is an approved value (`ODR-R04`) but unimplemented. Trusted proxy measurement is NO-GO (`ODR-R06`), so per-IP app limits are not usable in production until that closes. |
| Config | `apps/api/src/config/env.ts` validates core, database, access-token, trusted-proxy, OTP, OTP-rate-limit and OTP-delivery keys. **No Telegram config keys are read.** `.env.example` has placeholder comments for `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET` under a reserved section; they are not part of the schema. |
| API tests | 80 `*.test.ts` files in `apps/api/src` (unit/integration with controlled doubles and PG integration config `vitest.integration.config.ts`, currently 12 files / 130 PG tests per remediation roadmap). E2E harness and security integration tests exist. No Telegram tests. |
| Web tests | Vitest unit/component tests for auth, store search, offers, providers; Playwright mocked/integration/visual E2E. No Mini App/Telegram tests. |
| CI | `.github/workflows/ci.yml` jobs: `verify`, `api-postgres` (disposable PostgreSQL 16 + `prisma migrate deploy` + `prisma migrate status` + `test:pg`), `web-e2e`. |
| Existing Telegram docs | Earlier `TELEGRAM_ARCHITECTURE.md` proposed a bot framework (grammY), separate bot process or module, a webhook path containing a secret, and a broad notification list (prices, promotions, subscriptions, payments) that does not exist in the current code. This V1 document narrows the MVP notification set to implemented product events. |

### 3.7 Existing capabilities vs what must be added

| Capability | State at baseline | Needed for this design |
|---|---|---|
| Phone OTP login/registration | Exists | Reused unchanged. Telegram never replaces OTP. |
| Access/refresh sessions, revocation | Exists | Extend with Telegram session issuance via existing `CredentialIssuanceService` and a Telegram-only revocation operation in `AuthModule` (proposal). |
| `User.telegramId` numeric identity mapping | Schema field exists, unused | Use as sole Telegram identity mapping; enforce numeric Telegram ID and uniqueness rules in application logic. |
| `authMethod='telegram'` session enum | Exists | Used when issuing Mini App sessions. |
| Company membership and role permissions | Exists | Unchanged; Telegram linking grants nothing. |
| Store search / offer comparison | Exists | Reused in Mini App. |
| Contact initiation | Exists | Reused; add post-commit notification intent in Phase 5 (proposal). |
| Admin company moderation | Exists | Source of dealer account notification events (proposal). |
| Telegram bot process/module | Missing | New `TelegramModule` inside `apps/api` (proposal). |
| Bot API client, commands, webhook, update idempotency | Missing | New adapter + tables (proposal). |
| `initData` verifier, replay store, `/telegram/session` | Missing (docs only) | New service in `AuthModule`, route adapter, replay table (proposal). |
| Account linking challenge + endpoints | Missing (docs only) | New challenge table/service and endpoints (proposal). |
| Telegram chat record and preferences | Missing | New tables (proposal). |
| Notifications module and delivery outbox | Missing | New module/tables and worker loop (proposal). |
| `initData` log redaction | Missing on `origin/main` | Port/merge existing unmerged redaction work or add equivalent before Phase 2 accepts `initData`. |
| Telegram env config validation | Missing | New keys, validated fail-closed when enabled (proposal). |
| Mini App bootstrap/theme/deep links | Missing | Web client integration in existing Next.js app (proposal). |
| Bot username/token | Not created, must not be created in this task | Operator task in later phase with BotFather. |

---

## 4. Target architecture

### 4.1 Component overview

```mermaid
flowchart TB
    subgraph TelegramSide["Telegram"]
        TGClient["Telegram apps (Android / iOS / Desktop)"]
        BotChat["Private chat with XDealer bot"]
        MiniApp["Mini App WebView"]
        BotAPI["Telegram Bot API"]
    end

    subgraph XDealer["XDealer platform (existing deployment + proposed module)"]
        Web["Next.js web app<br/>existing pages + Mini App bootstrap"]
        Nginx["Nginx edge"]
        API["NestJS API /api/v1"]
        subgraph APIModules["API modules"]
            Tele["TelegramModule (proposed adapter)<br/>webhook, Bot API client, update inbox, commands"]
            Auth["AuthModule (existing, extended)<br/>OTP, sessions, Telegram link/session/replay"]
            Search["StoreSearchModule (existing)"]
            Offers["DealerOffersModule (existing)"]
            Contacts["ContactEventsModule (existing)"]
            Admin["AdminModule (existing)"]
            Notify["NotificationsModule (proposed)<br/>preferences, outbox, delivery worker"]
        end
        DB[("PostgreSQL")]
    end

    TGClient --> BotChat
    TGClient --> MiniApp
    BotChat --> BotAPI
    BotAPI -->|"HTTPS POST update + secret header"| Nginx
    Nginx -->|"/api/v1/telegram/webhook"| API
    Nginx -->|"/api/*"| API
    Nginx -->|"/"| Web
    MiniApp -->|"HTTPS initData once + existing API calls"| Nginx
    Web -->|"existing Bearer API calls"| Nginx
    API --> Tele
    API --> Auth
    API --> Search
    API --> Offers
    API --> Contacts
    API --> Admin
    API --> Notify
    Tele -->|"sendMessage / setChatMenuButton etc."| BotAPI
    Tele --> Auth
    Contacts --> Notify
    Admin --> Notify
    Notify --> DB
    Tele --> DB
    Auth --> DB
    Search --> DB
    Offers --> DB
```

Key rules:

1. `TelegramModule` is an **adapter**: it parses, authenticates and dispatches Telegram updates, calls Bot API, and calls public services of existing modules. It does not implement search, offer, contact or authorization logic.
2. `AuthModule` remains the only owner of identity, sessions, refresh tokens and credential issuance. `TelegramModule` depends on `AuthModule`, never the reverse (avoids a module cycle; already anticipated in `IDENTITY_PLATFORM_ARCHITECTURE.md` §2).
3. `ContactEventsModule` and `AdminModule` remain the owners of their data and transactions. Notification intents are recorded through `NotificationsModule` in the same transaction (proposal) or not at all.
4. The web application remains the single frontend. Inside Telegram, the same pages run in the Telegram WebView with a small bootstrap layer.
5. PostgreSQL is the only durable shared state selected for MVP, consistent with `ODR-A01` (no Redis/queue). A future extraction of the Telegram module or notification worker is allowed when measured load or operational need justifies it (see ADR-2 and ADR-5).

### 4.2 Placement comparison: `TelegramModule` in `apps/api` vs standalone `apps/bot`

| Criterion | A. NestJS `TelegramModule` in `apps/api` | B. Separate `apps/bot` application |
|---|---|---|
| Current complexity | One API codebase and one deployable; new module with clear boundaries. | New app, package, build target, Dockerfile, tests, CI job, deployment service. |
| Deployment topology | Fits the existing Compose stack (`api`, `web`, `nginx`). Webhook route goes through existing Nginx and API hardening (Helmet, limits, logging, request-id, trusted proxy). | Needs a new public HTTPS endpoint or an internal service plus Nginx routing; new container and network rules; trusted-proxy analysis again. |
| Operational cost | Low. Shares DB pool, migrations, env validation, health, shutdown hooks. | Higher: separate secrets, health checks, logs, metrics, restarts, deployment rollback. |
| Security boundary | Domain code and Telegram code share the process; boundary is enforced by Nest module imports and dependency-cruiser rules, plus mandatory adapter-only calls into Auth/Contacts. Bot token stays in the API secret set. | Process isolation is stronger if the bot is compromised, but the bot still needs DB or API access to link accounts, causing either a second credential with DB access or an internal API surface to secure. |
| Failure isolation | A slow bot handler can affect API latency unless the webhook responds quickly and processing is bounded (designed in §9). | Independent failure domain and scaling. |
| Scalability | Single-instance pilot matches `ODR-R01`. Multi-instance needs shared idempotency and claiming (already in PostgreSQL), which works with either option. | Scales independently, but that is not yet a measured need. |
| Transactions | Notification intent and business write can share one DB transaction, preventing lost or phantom notifications. | Cross-process delivery requires outbox polling; notifications from API to bot would need shared DB or messaging. |
| Testing | Existing Vitest + PG suites can cover the module and controller directly. | Adds a separate test harness and cross-app integration tests. |
| Repository precedent | Modular monolith is the documented architecture (`ADR-002`, `SYSTEM_ARCHITECTURE.md` §1). | Separate bot process was only a draft idea in `TELEGRAM_ARCHITECTURE.md`. |

**Recommendation (MVP): Option A — `TelegramModule` inside `apps/api` as a thin adapter.** Re-evaluate extraction to `apps/bot` only when at least one measured trigger occurs: notification volume and delivery latency compete with API latency; bot processing needs independent scaling; or multiple bots/channels are required. This is ADR-2, status Proposed.

### 4.3 Module boundaries and proposed file placement

Proposed structure (not created in this task):

- `apps/api/src/telegram/` — `telegram.module.ts`, `telegram.controller.ts` (webhook, public route with its own secret validation), `telegram-webhook.service.ts`, `telegram-bot-api.client.ts`, `telegram-update-dispatcher.ts`, `telegram-commands/*`, `telegram-chat.repository.ts`, `telegram-templates.ts` (uz-Latn/ru).
- `apps/api/src/auth/` — `telegram-init-data.verifier.ts`, `telegram-session.service.ts` (or methods on a new `TelegramIdentityService`), `telegram-link.service.ts`, `telegram-link.repository.ts`, `telegram-replay.store.ts`, `telegram-revocation` extension in `SessionRepository`/`SessionService`, plus controller routes.
- `apps/api/src/notifications/` (Phase 5) — `notifications.module.ts`, `notification-preferences.service.ts`, `notifications.service.ts` (intent creation), `notification-delivery.service.ts` / poller, repositories, templates.
- `apps/web/src/features/telegram/` — Telegram WebApp bootstrap provider, `start_param` parser/router, theme/viewport adapter; a small script loader in `app/layout.tsx` or a Telegram-gated client component. No separate app.
- `apps/api/src/config/env.ts` — new Telegram configuration block (proposal).
- `packages/shared` — optional shared deep-link/start-param grammar and notification template keys if both web and API need them (proposal; keep it framework-free).

Existing dependency rules (`scripts/check-boundaries.mjs`, `.dependency-cruiser.cjs`) must be extended when code is added. This design does not modify them.

---

## 5. Component responsibilities

### 5.1 Telegram Bot

| Responsibility | Behavior | Notes |
|---|---|---|
| `/start` | Record/update the Telegram chat, greet in the chat language, explain XDealer briefly, show buttons: open Mini App, help, settings. If a valid link payload (`link_<token>`) is present, consume the challenge (Flow 2). | Bot never asks for phone/Otp in chat; identity linking happens through the authenticated challenge flow. |
| `/help` | Short help in current language: what XDealer does, link to existing catalog via Mini App, how to contact a dealer, support contact/operator link. | Static localized text only. No support ticket system is created. |
| `/settings` | Show link status (without displaying personal data), language choice (`uz-Latn` / `ru`), notification opt-in/opt-out, and an entry to unlink via Mini App/Web settings. | Preferences persisted; no business data edits in chat. |
| Welcome and onboarding | First `/start` welcome; explain store vs dealer use and that account linking is optional; entry to Mini App. | Must not auto-create an XDealer account. |
| Language selection | Inline keyboard `O'zbekcha` / `Русский`; store per Telegram chat (`uz-Latn` default; Telegram `language_code` only as initial hint: `ru` → `ru`, otherwise `uz-Latn`). For linked users, keep chat language and `User.preferredLanguage` consistent by explicit choice. | Links to existing dictionary shape; no new locale. |
| Account linking entry point | `/start link_<token>` is hashed in transient ingress memory; the bot calls `AuthModule.consumeLinkChallengeByHash(tokenHash, telegramUserId)` to consume the short-lived challenge created by the authenticated web/Mini App user. Only `challenge_token_hash` is persisted. `/start` without payload explains how to link and opens Mini App. | Conflict/expiry messages are generic; no details that reveal another account. |
| Mini App launcher | Menu button and inline keyboard `web_app` button; deep links `t.me/<bot>?startapp=<payload>`. Do not use a reply keyboard `web_app` button where a Telegram session is required (§10.4). | Uses `WEB_BASE_URL`; no second URL. |
| Notifications | Sends only approved event notifications to linked, opted-in users who have started the bot. | Delivery is owned by NotificationsModule; bot only transports. |
| Support navigation | Localized help + operator contact link (owner supplies destination) + open Mini App. | No invented support workflow/data model. |
| Explicitly not in bot | Price/offer editing, catalog management, admin moderation, order status, broadcasts, payments, phone-number collection. | Deferred beyond MVP. |

### 5.2 Telegram Mini App

| Responsibility | Behavior |
|---|---|
| Open XDealer inside Telegram | The same Next.js app routes served at `WEB_BASE_URL`. The Mini App bootstrap detects non-empty `window.Telegram.WebApp.initData` and exchanges raw `initData` for an existing XDealer session. The unlinked OTP-and-link path uses separate `link` and `session` replay purposes (§6.4.1). Reply keyboard launches with empty `initData` fall back to normal OTP login. |
| Reuse existing app | Store and dealer pages are reused: `/select-company`, `/store/[companyId]/search`, `/store/[companyId]/products/[productId]`, `/dealer/[companyId]/offers...`, `/login` for OTP when unlinked. No second frontend build. |
| Store journeys | Browse/search products, compare offers (existing normalized price/freshness/channel UI), initiate contact (existing dialog and API). |
| Dealer journeys | Access dealer offer management only when the authenticated user has an active membership and the existing permission (`offer:read/create/update/archive`, `dealer:staff_manage` for staff). Telegram linking never grants these. |
| Launch routing | Parse `start_param` into an allowlisted route grammar; if absent or invalid, route to `/select-company`; always let API authorization decide access. |
| Telegram chrome | Apply theme from `themeParams` with brand fallback, use `expand()`/viewport height and safe-area insets, map `BackButton` to router navigation, use `MainButton` only for a single primary action where it does not duplicate existing in-page buttons (optional for MVP). |
| Session behavior | Use the existing memory-only session store in the MVP; refresh via existing `/auth/refresh`. Page reload inside the WebView loses memory session and may re-use the same `initData`; this is an explicit unresolved limitation (ADR-3, ADR-7). |

### 5.3 Backend Telegram adapter and Auth extensions

- `TelegramModule`: webhook endpoint, secret validation, body/size/type checks, update idempotency, dispatcher for allowed update types, Bot API client, chat record, command handlers, template rendering.
- `AuthModule` extensions: `initData` verifier, replay marker store, linking challenge service/repository, Mini App session exchange, link/unlink operations, Telegram-only session revocation. All session/token creation goes through the existing `CredentialIssuanceService`.
- `NotificationsModule` (Phase 5): notification intent, preferences, delivery outbox, retry/worker, dedupe, localized templates.

---

## 6. Authentication model

XDealer's existing phone OTP + Ed25519 access token + rotating refresh token + persisted `UserSession` remains canonical. Telegram integration adds **identity proof** and **session issuance through the existing service**, not a parallel authentication system.

### 6.1 Trust boundaries

| Claim / data | Trusted source | Never trusted |
|---|---|---|
| Telegram numeric user ID | Server-side HMAC-validated `initData` (Mini App) or Telegram webhook update `from.id` authenticated by webhook secret (Bot). | `initDataUnsafe`, client body fields such as `telegramId`, query params, `Dealer.telegramUsername`, Telegram `username`/first name. |
| XDealer user | Persisted `users.id` active and not deleted. | Client-supplied user ID. |
| Session identity | `UserSession` row + signed `sid`/`sub` tokens issued by `CredentialIssuanceService`. | Any Telegram field used as an XDealer session. |
| Authorization | `PersistedAuthorizationProvider` + `PermissionsGuard` + object/company checks. | Telegram identity or Telegram chat membership as a permission grant. |

**Telegram identity verification answers "which Telegram account is this?" It never answers "what may this XDealer user do?"** Authorization remains entirely in XDealer's existing role/membership/grant model.

### 6.2 Linking rules (canonical)

1. `users.telegram_id` (`bigint`, unique) is the only mapping from a Telegram numeric user ID to an XDealer user. Username is never a key and is not stored for identity.
2. One Telegram account maps to at most one active XDealer user; one XDealer user has at most one linked Telegram account (existing unique column).
3. Linking is an authenticated action by an XDealer user who already proved phone ownership through the existing flow (web or Mini App OTP login). Phone OTP is not bypassed or shortened.
4. Telegram never auto-creates an XDealer account. An unlinked Telegram user may browse public catalog endpoints per existing behavior, but store/dealer routes require a linked/OTP session.
5. Linking never changes `User.status`, roles, membership, grants or company status.
6. An unlinked user who opens the Mini App receives `409 TELEGRAM_LINK_REQUIRED` (existing error code) without consuming a session replay marker, and is shown the existing phone OTP login. After OTP login inside the Mini App, the authenticated user links the current Telegram identity with the same `initData` if it is still fresh (deterministic flow in §6.4.1).
7. Telegram account already linked to another XDealer user → refuse with `409 TELEGRAM_ALREADY_LINKED` (new error code proposal; no disclosure of the other account). No transfer, no merge, no admin auto-fix. Support verification is an owner policy.
8. Blocked or deleted users cannot link or get a session; refresh/guard already reject them.

### 6.3 Account linking Flow A — existing XDealer user links Telegram

Primary mechanism: **short-lived, single-use challenge** created by an authenticated user and consumed by a verified Telegram identity.

Proposed endpoints (adapters over `AuthModule`):

- `POST /api/v1/users/me/telegram/link/challenge` — authenticated (`@AuthenticatedOnly`, rate-limited). Returns `{ data: { deepLink, expiresIn } }` once. Requires no permission beyond authentication; does not change company scope.
- Bot consumes the challenge when the Telegram user opens `https://t.me/<botUsername>?start=link_<rawToken>`.
- `POST /api/v1/users/me/telegram/link` — authenticated; body `{ initData }` for the Mini App path. Verifies raw `initData` server-side (canonical HMAC and freshness), atomically claims a one-time replay marker for purpose `link`, checks conflicts, and links the numeric Telegram user ID to the current authenticated user. This is how a user who logged in by OTP inside the Mini App links without opening the bot chat flow. It does not issue XDealer tokens; see §6.4.1.
- `DELETE /api/v1/users/me/telegram/link` — authenticated; unlinks the current user's Telegram account.

Challenge design (`[PROPOSED]`, `telegram_link_challenges` table in §12.3):

| Property | Proposal |
|---|---|
| Generation | 32 CSPRNG bytes, base64url (43 chars, 256-bit entropy). Deep-link start payload `link_<token>` (48 chars, allowed characters `A-Z a-z 0-9 _ -`, within Telegram's 64-char start-parameter limit). |
| Storage | Store only `sha256(rawToken)` hex, never the raw token. Return the raw token once in the deep link. |
| Binding | Bound to `user_id` (the authenticated requester). |
| TTL | 10 minutes (proposal). |
| Single-use | Atomic consume: `UPDATE ... SET consumed_at = now() WHERE token_hash = ? AND consumed_at IS NULL AND expires_at > now() RETURNING ...`. Exactly one winner; concurrent attempts lose. |
| Reuse/replay | A consumed or expired token is rejected with a generic message; no partial link. A new challenge supersedes/expires the user's previous active challenge (one active challenge per user partial unique index proposal). |
| Telegram identity source | Bot path: `from.id` from a webhook update that passed secret validation (never from the command text). The bot hashes `/start link_<token>` in transient ingress memory and calls `AuthModule.consumeLinkChallengeByHash(tokenHash, telegramUserId)`; only `challenge_token_hash` is persisted and the raw token is never stored or logged. Mini App path: `user.id` parsed from HMAC-valid raw `initData` (never `initDataUnsafe`). |
| Consumption order | Verify Telegram identity → consume challenge and link in one DB transaction → reply to bot. If the Telegram ID is already bound to another user, do not reassign; return conflict. |
| Errors | Expired/used/unknown token → generic localized bot message; conflict → localized "already linked to another account; contact support" message. |
| Rate limit | Challenge creation per user (e.g., 5/min, proposal) and bot link attempts per Telegram user (in-process throttle proposal) in addition to edge protection. |
| Audit | Audit event names/payloads for Telegram link/link-rejected/unlink are `[UNRESOLVED]`; once approved, write via `AuditService.record` in the same transaction, with no raw token or initData. |

Challenge outcome matrix:

| Case | Result |
|---|---|
| Valid token, Telegram ID not linked | Link `users.telegram_id = from.id`; consume challenge; success. |
| Valid token, same user already linked to same Telegram ID | Treat as idempotent success only if the challenge is still valid and unconsumed; consume; no change. |
| Valid token, same user already linked to a different Telegram ID | Reject. Require explicit unlink first, then a new challenge (no silent replacement). |
| Telegram ID already linked to another active user | Reject `TELEGRAM_ALREADY_LINKED`; consume challenge or leave? Consume to prevent brute/retry loops; bot shows conflict message. |
| Expired / consumed / unknown token | Reject generic message; no write. |
| Requester user blocked/deleted | Reject; no link. |

**Replacement policy:** to link a different Telegram account, the user explicitly unlinks first. No automatic replacement and no silent transfer. This is a proposal; owner may choose an explicit replace confirmation, but that would still revoke old Telegram sessions.

### 6.4 Flow B — Mini App authentication with `initData` (linked flow)

Proposed endpoint: `POST /api/v1/telegram/session` (public route, own rate limit, no OTP, no permission metadata). Request body `{ initData }` only.

Server order is fixed and deterministic:

1. Enforce body size cap (proposal 8 KiB), JSON shape and raw `initData` parsing rules. Reject empty, missing, oversized, malformed or duplicate-key input with `401 TELEGRAM_INVALID_INIT_DATA` (missing/empty body field never authenticates).
2. Build the canonical `data_check_string`, verify the HMAC in constant time, then parse `user` and validate `auth_date` freshness (exact algorithm in §8.2). Reject all failures with the same `401 TELEGRAM_INVALID_INIT_DATA`. **Do not claim a replay marker at this stage.**
3. Resolve the verified numeric `user.id` and look up `User` by `telegram_id` with `deletedAt IS NULL`, `status='active'`.
4. If no active linked user exists: return `409 TELEGRAM_LINK_REQUIRED` (existing catalog code). **Do not claim a `session` replay marker and do not create a session.** The request still obeys the endpoint rate limit. Repeated unlinked attempts only return `409` and reveal no other account data. The client follows §6.4.1.
5. If a linked active user exists: atomically claim the replay marker for purpose `session` with the canonical fingerprint (`telegram_init_replays`, TTL >= 600 s proposal; §8.3). If the claim conflicts, return the same `401 TELEGRAM_INVALID_INIT_DATA` and issue no session. This is the mandatory replay assertion for successful authentication; it is never skipped or weakened.
6. After the claim succeeds, call existing `CredentialIssuanceService.issueForVerifiedIdentity({ userId, authMethod: 'telegram', userAgent, ipHash })`. This creates a normal `UserSession` with `auth_method='telegram'`, a normal refresh token and a normal Ed25519 access token. Return the same envelope shape as `/auth/complete`: `{ data: { accessToken, refreshToken, tokenType: 'Bearer', expiresIn } }` with `Cache-Control: no-store`.
7. If session issuance fails after the replay marker was claimed (for example a database error), the marker remains consumed and a retry of the same `initData` is rejected as replay. This is fail-closed; the user opens a fresh Mini App launch. Do not release or reuse the marker for a failed attempt.
8. The Mini App stores tokens in the existing memory session store (`MemorySessionStore`), and every subsequent API call uses the existing Bearer transport and guards.
9. No new JWT, claim, session table or refresh mechanism is introduced. Company context and permissions come from the existing active membership/grant resolution.

#### 6.4.1 Unlinked Mini App user — deterministic OTP then link flow

A valid but unlinked Telegram identity creates no replay marker at `/telegram/session`. This allows the same launch `initData` to be used for the separate authenticated `link` operation and then for the separate `session` operation. The purpose discriminator keeps these replay domains separate without weakening successful authentication.

1. **Launch:** Telegram opens the Mini App with raw `initData`. The Mini App calls `POST /telegram/session { initData }` once.
2. **Unlinked result:** the server verifies HMAC and freshness, finds no active linked user, and returns `409 TELEGRAM_LINK_REQUIRED`. No replay marker is claimed; no session is created.
3. **OTP login:** the Mini App shows the existing phone OTP login (`/login`). The user completes the existing `/auth/otp/request`, `/auth/otp/verify`, `/auth/complete` flow. The Mini App holds the resulting normal OTP session in memory. Phone OTP rules are unchanged.
4. **Explicit link action:** after OTP login, the authenticated user chooses to link the current Telegram account. The Mini App sends `POST /users/me/telegram/link` with the existing OTP Bearer token and `{ initData }` (the same raw launch `initData` if it is still within freshness). If the launch `initData` has expired while the user did OTP, the link call is rejected with `401 TELEGRAM_INVALID_INIT_DATA`; the Mini App then offers the authenticated challenge flow (`POST /users/me/telegram/link/challenge` and `t.me/<bot>?start=link_<token>`) or asks the user to reopen the Mini App.
5. **Atomic link:** the link endpoint verifies the canonical HMAC and freshness, requires the authenticated active user, and in one database transaction atomically claims the replay marker for purpose `link` with the canonical fingerprint, checks `users.telegram_id` conflicts, and sets `users.telegram_id = verified Telegram ID`. If the `link` marker already exists, return `401 TELEGRAM_INVALID_INIT_DATA`; if another active user owns that Telegram ID, return `409 TELEGRAM_ALREADY_LINKED`; make no partial change.
6. **What linking returns:** `POST /users/me/telegram/link` returns a small success response (proposal `200 { data: { linked: true } }`) and **does not issue XDealer tokens**. The existing OTP session remains valid; linking changes no roles, memberships or permissions.
7. **Obtaining a Telegram-method session after link:** immediately after a successful link, the Mini App calls `POST /telegram/session` once more with the same raw `initData` if it is still fresh. This succeeds because the earlier `409` claimed no `session` marker and the link call claimed only the distinct `link` marker. The server looks up the newly linked active user, atomically claims the `session` purpose marker, and issues the normal `auth_method='telegram'` session. The Mini App replaces its in-memory session with the returned tokens.
8. **When a fresh Mini App launch is required:** a fresh launch is required if the original `initData` is no longer fresh (for example OTP took longer than the freshness window) or if the `session` marker was already claimed by a prior successful exchange. In that case the post-link `/telegram/session` call returns `401 TELEGRAM_INVALID_INIT_DATA`; the Mini App shows a localized "open XDealer from Telegram again" state. The next launch has fresh `initData`, sees the linked user, and issues a Telegram session automatically. If the user does not need a Telegram session in the current launch, skipping the post-link call is safe; the existing OTP session continues and the next fresh launch issues a Telegram session.
9. **Retries:** retrying `POST /users/me/telegram/link` with the same `initData` is rejected as a `link` replay because the `link` marker is already claimed. Retrying `/telegram/session` after a successful exchange is rejected as a `session` replay. On a lost link response, the client can read current link status or reopen; it must not loop.

### 6.5 Unlinking, replacement, and revocation### 6.5 Unlinking, replacement, and revocation

Proposed `DELETE /users/me/telegram/link` behavior in one transaction:

1. Set `users.telegram_id = NULL` for the authenticated user (only if linked; idempotent success if already null).
2. Revoke all active `UserSession` rows for that user with `auth_method='telegram'` and all their active `refresh_tokens` (new repository method owned by `AuthModule`; existing `SessionService` only revokes one session or all sessions).
3. Cancel pending Telegram notification deliveries for that user (Phase 5).
4. Keep the `telegram_chats` row (bot conversation) but treat the user as unlinked; future `/start` works as an unlinked user. Chat row deletion follows retention policy.
5. Mini App/Web local session is cleared by its logout flow; the API revocation is authoritative and immediate.
6. A Telegram user who still has a live `initData` from before unlink cannot obtain a new session because no `User` matches `telegramId`; old sessions are already revoked.
7. Linking a different Telegram account follows the same flow after unlink; old Telegram sessions were revoked at unlink.

`[UNRESOLVED]` Whether blocking the bot (`my_chat_member` stop) should also revoke Telegram sessions. Proposal: blocking the bot stops notifications; it does not by itself prove account compromise, so it does not revoke sessions unless the owner chooses stricter behavior.

### 6.6 Session transport and routing compatibility

- The API exposes `POST /telegram/session` under the existing `/api/v1` prefix and existing CORS allowlist. The Mini App runs on the same web origin (`WEB_BASE_URL`, e.g. `https://xdealer.uz`), so no new CORS origin is required as long as the Mini App uses the same domain.
- Existing `credentials: false` and Bearer-only guard are preserved. No cookie transport is introduced by this design.
- The existing memory-only web session (`SEC-007` / `FE-001`) is a pilot limitation for both web and Mini App: a page reload loses the session. For Mini App specifically, a reload can resend the same `initData` within the freshness window, which replay protection rejects. Design consequence and options are recorded in ADR-3/ADR-7. Acceptable MVP behavior: the Mini App shows "reopen from Telegram" after a reload that cannot re-authenticate, or the team chooses the same-origin BFF cookie transport first. No silent weakening of replay protection is proposed.

---

## 7. Telegram identity verification vs XDealer authorization (summary table)

| Question | Mechanism | Result |
|---|---|---|
| Is this request from the XDealer bot's Telegram user? | HMAC-verified raw `initData` (Mini App) or secret-authenticated webhook update (Bot). | Verified Telegram numeric ID. |
| Which XDealer user is it? | `users.telegram_id = telegram numeric ID`, active and not deleted. | `userId` or `TELEGRAM_LINK_REQUIRED` / conflict. |
| Is this XDealer session valid? | Existing `CredentialIssuanceService` + `AuthGuard` persisted session checks. | Yes/no; revoked/expired rejected. |
| May this user read this company/search/offer/contact? | Existing `PermissionsGuard` + `PersistedAuthorizationProvider` + company membership + object ownership + region/public eligibility. | 200/403/404 as today. |
| Does Telegram link grant roles? | Never. | No role/membership/grant changes. |

---

## 8. Mini App security design

### 8.1 Raw `initData` handling

- The Mini App reads `window.Telegram.WebApp.initData` (the raw string) from the Telegram WebApp script. If empty/absent, the app behaves as a normal web page (existing login flow), never as authenticated by Telegram.
- The Mini App sends `initData` only in a JSON body, never in a URL query, path, fragment, referrer, localStorage, sessionStorage, cookie, analytics event, error message or log. A linked launch sends it once to `POST /api/v1/telegram/session`. An unlinked launch sends it once to `/telegram/session` (which returns `409` without claiming a marker), once to the authenticated link endpoint (claims purpose `link`), and at most once again to `/telegram/session` after link success (claims purpose `session`). Each purpose has its own one-time replay assertion.
- `initDataUnsafe` is not read for identity, not sent to the API, and not stored. Telegram's official documentation explicitly warns that `initDataUnsafe` must not be trusted; it is only a client convenience object that a user or injected script can alter.
- The client never sends a claimed `telegramId`, username, name or phone as identity input. The server derives the identity only from verified data.
- The API parses the raw payload as URL-encoded `key=value` pairs with strict rules: size cap (proposal 8 KiB), duplicate-key rejection, required `hash`, required `user` JSON object, permitted known fields; parse JSON only after HMAC verification; reject malformed fields.
- Raw `initData` is never persisted. Only a replay fingerprint derived from the verified canonical content (with a purpose discriminator) is temporarily persisted for replay protection.

### 8.2 Exact server-side validation algorithm `[PROPOSED]` (matches official Telegram docs)

```
1. Receive raw initData string in the JSON body. Reject empty/missing, oversized (> 8 KiB proposal),
   malformed, invalid percent-encoding, or duplicate-key payloads. Reject hash not 64 lowercase hex.
2. Parse all key=value pairs once (URL-decode values once). Reject duplicate keys, unknown malformed
   pairs and ambiguous input. Extract `hash`. Do not parse `user` yet.
3. Build the canonical data_check_string: all pairs except `hash`, sorted alphabetically by key,
   each as `key=value`, joined with "\n". Use the decoded values from the verified field set.
4. secret_key = HMAC_SHA256(key = "WebAppData", message = bot_token)
   expected = hex(HMAC_SHA256(key = secret_key, message = canonical_data_check_string))
   Compare expected and received `hash` in constant time. If not equal -> reject 401.
5. ONLY after HMAC verification: parse `user` JSON from its canonical pair value and validate
   `user.id` is a positive safe integer (Telegram numeric ID, store as bigint/string).
   Ignore names, username and language_code for identity.
6. Validate `auth_date` is an integer Unix timestamp with the injected trusted clock:
   reject if older than 300 s (TELEGRAM_INITDATA_MAX_AGE_SECONDS) or more than 60 s in the future.
7. Select the operation purpose: `session` for /telegram/session, `link` for /users/me/telegram/link.
   NEVER fingerprint the raw input. Derive the replay fingerprint from verified canonical content:
   fingerprint = hex(SHA256("xdealer:telegram:initdata:replay:v1" + NUL + purpose + NUL
                            + canonical_data_check_string))
8. Apply the operation-specific replay claim (§8.3, §6.4, §6.4.1):
   - /telegram/session: resolve the active linked user first. If none -> 409 without any claim.
     If linked -> atomically claim (purpose='session', fingerprint) before issuing tokens.
   - /users/me/telegram/link: authenticated user; atomically claim (purpose='link', fingerprint)
     inside the link transaction before changing users.telegram_id.
   If the claim conflicts -> 401 TELEGRAM_INVALID_INIT_DATA (same uniform error).
9. Optionally verify Telegram's Ed25519 `signature` field with Telegram's official public key as
   defense-in-depth; not required for first-party use and not a substitute for steps 3-8.
```

**Why hashing the raw string is insufficient.** Telegram signs the canonical `data_check_string` sorted alphabetically by key, not the raw query-string byte order. Moving parameters, changing percent-encoding in the raw string, or otherwise reordering the same signed field set changes `sha256(raw initData)` but produces the same valid Telegram HMAC. A raw-string replay store would therefore treat reordered copies of one valid `initData` as different values and accept them again within the freshness window. Duplicate-key payloads create ambiguous canonicalization and must be rejected before verification. The fingerprint must come only from the verified canonical field set, must include a purpose discriminator, and must be computed only after HMAC validation. Raw `initData` is never stored.

**Purpose discriminator.** Separate `session` and `link` purposes are required. They are distinct security operations: `session` issues credentials for a linked identity, while `link` mutates the authenticated user's Telegram mapping. Domain separation keeps an unlinked `409` from blocking the legitimate link operation, stops a consumed link assertion from being replayed as a session assertion, and still allows only one successful replay claim per purpose for the same signed content. The `link` operation still requires an authenticated XDealer session and never grants authorization.

Notes:

- The bot token stays in the backend secret store; it is never sent to the browser.
- `auth_date` freshness alone is not replay protection; the replay marker closes replay within the window.
- A leaked bot token allows forged `initData`. Controls: backend-only storage, startup validation, rotation/revocation runbook (BotFather token revoke), revoking Telegram sessions after rotation, monitoring rejects. This residual risk is explicit.
- The older `TELEGRAM_ARCHITECTURE.md` and `AUTHENTICATION.md` describe HMAC validation but do not address canonical replay fingerprinting; this document makes parsing, duplicate-key, size, clock and purpose rules explicit.

### 8.3 Replay protection

- Table proposal `telegram_init_replays` uses composite primary key `(purpose, fingerprint)`: `purpose` is `session` or `link`; `fingerprint` is `sha256` of the purpose-prefixed canonical verified `data_check_string` (§8.2). Atomic claim uses `INSERT ... ON CONFLICT (purpose, fingerprint) DO NOTHING` (or equivalent); `/telegram/session` claims atomically before issuance, and the link endpoint claims inside its link transaction. A conflict means replay.
- TTL must cover the full acceptance window: `max_age + future_skew + safety` = at least 360 s; proposal 600 s. Cleanup removes expired rows in bounded batches. Index `expires_at`.
- Claim points are fixed: `/telegram/session` claims `session` only after finding an active linked user and before session issuance; an unlinked `409` claims nothing. `POST /users/me/telegram/link` claims `link` atomically inside the link transaction before changing `users.telegram_id`. This preserves one successful replay assertion per purpose and never weakens successful authentication.
- A replay and a bad signature produce the same client response: `401 TELEGRAM_INVALID_INIT_DATA`. Internal logs record only a safe reason code (`signature`, `freshness`, `replay`, `parse`) and request id, never raw data or fingerprint values.
- PostgreSQL storage works across processes and restarts, consistent with `ODR-A01` (no Redis). Single-instance in-memory cache is not sufficient for production assertions; even for the pilot the DB marker is preferred if schema is approved.
- Raw `initData` is never stored. The fingerprint is not reversible plaintext, but it is derived from identity data and is still restricted.
- If a claim succeeds and the operation later fails before completion, the marker stays consumed (fail closed). The user gets a fresh launch instead of a retry bypass.

### 8.4 Session exchange, token handling, revocation### 8.4 Session exchange, token handling, revocation

- Successful exchange calls existing `CredentialIssuanceService` with `authMethod='telegram'` and returns the existing token envelope with `Cache-Control: no-store` and `Pragma: no-cache`.
- Access token lifetime (900 s), Ed25519 verification, refresh rotation and reuse detection are unchanged.
- Existing `AuthGuard` rejects revoked/expired sessions immediately, so `DELETE /users/me/telegram/link` and session revocation take effect without waiting for token expiry.
- Refresh tokens remain opaque and are never stored in readable client storage (MVP: memory only).
- Logout from Mini App uses existing `/auth/logout` (memory session cleared in the client finally block).
- Server-side revocation: unlink revokes all `auth_method='telegram'` sessions; logout-all remains available; admin/user block already blocks sessions via guard user status.

### 8.5 Rate limiting and abuse protection

- `POST /telegram/session`: approved value 20/min per IP (`ODR-R04`) but unimplemented. Implementation must follow the auth fail-closed policy (`ODR-R03`). Per-IP enforcement in production depends on trusted-proxy readiness (`ODR-R06`, currently NO-GO); until measured, the pilot limiter would use the same trusted `req.ip` mechanism as OTP and must not read `X-Forwarded-For` directly. This is a pilot/security gate, not something to bypass.
- `POST /users/me/telegram/link` and challenge creation: authenticated rate limits (proposal 5/min per user) and bot link attempts throttle.
- Webhook endpoint: not subject to a generic per-IP application limiter (Telegram retries would be blocked); protection is secret-token authentication, bounded body size, strict parsing, idempotency, and optional edge IP protection that excludes this path or tolerates Telegram retries. Webhook rate-limit policy is an `[UNRESOLVED]` owner/technical item (also noted as open in `API_CONVENTIONS.md`).
- Challenge tokens are 256-bit random, hashed at rest, TTL-bound, single-use; brute force is infeasible.
- Bot replies: throttle commands per Telegram user/chat (proposal e.g., 1 update processing per chat with small spacing) to respect Telegram 1 msg/s per chat and prevent spam loops.

### 8.6 Sensitive-data redaction and logging

- Never log: raw `initData`, any `initData` field values (user object, phone, names, `hash`, `signature`, `query_id`), the bot token, the webhook secret token or header value, link challenge tokens or deep links containing them, phone numbers, OTP codes, refresh/access tokens, raw Telegram update JSON or message text.
- Log allowed fields: `request_id`, route/operation, outcome code, HTTP status, anonymous/numeric internal identifiers only where needed, `update_id`, update type, `authMethod`, safe failure reason, duration, and aggregate counters. Telegram numeric user ID is quasi-identifier data; prefer internal user ID or hashed Telegram ID in logs unless a measured operational need requires the raw ID.
- **Baseline gap:** `origin/main` has generic redaction for keys such as `token`/`secret` but **no dedicated `initData`/`tgWebAppData` handling**. The unmerged `chore/production-readiness-remediation` branch adds tests and rules for raw and URL-encoded `initData` fields. Phase 1/2 must include equivalent redaction and tests before any endpoint accepts `initData`. Redaction failure stays fail-closed (`[REDACTION_FAILED]`).
- Do not put secrets in URLs; the webhook secret is a header, not a path segment (this changes the earlier draft note). Query-string secrets appear in access logs and proxies.

---

## 9. Bot webhook architecture

### 9.1 Endpoint and validation

- **Endpoint:** `POST /api/v1/telegram/webhook` (stable path, no secret in URL). Public route (excluded from user authentication) but protected by its own mandatory secret check at the handler boundary. Only POST; other methods 404/405 as the framework allows.
- **Header:** `X-Telegram-Bot-Api-Secret-Token` must be present and equal to `TELEGRAM_WEBHOOK_SECRET_TOKEN` using constant-time comparison. Missing or wrong → `401` (no body detail, no processing) and a safe log/rate metric. Do not fall back to a secret path or query parameter. `TELEGRAM_WEBHOOK_SECRET` placeholder in `.env.example` is not an implemented key; this design uses `TELEGRAM_WEBHOOK_SECRET` as the canonical key name (the earlier `TELEGRAM_WEBHOOK_SECRET_TOKEN` name is superseded; reconcile `.env.example` when implementing).
- **Body validation:** require JSON object, body size cap (proposal 64 KiB at the route/Nginx level), valid `update_id` integer, known update shape. Reject malformed JSON with `400`. Do not echo input in errors.
- **Secret creation:** generate at least 32 random bytes, encode to base64url/hex so it fits Telegram's 1–256 chars `A-Z a-z 0-9 _ -` rule. Store only in the backend environment/secret store (Docker env or mounted secret; never Git, frontend, logs, or docs). Startup validation should fail closed if Telegram is enabled and the token/secret is missing or malformed (proposal).
- **Secret rotation `[PROPOSED]`:** 
  1. Generate new secret; deploy API with `TELEGRAM_WEBHOOK_SECRET_TOKEN` = new and an optional `TELEGRAM_WEBHOOK_SECRET_TOKEN_PREVIOUS` accepted for a bounded window.
  2. Call `setWebhook` with `secret_token=<new>` (operator action, out of scope of this task).
  3. Verify with `getWebhookInfo` (URL, pending updates, last errors).
  4. Remove the previous secret after the window and a verification period.
- **Bot token rotation `[PROPOSED]`:** revoke/reissue in BotFather, update the API secret, update webhook if needed, revoke all `auth_method='telegram'` sessions (because old `initData` remains valid only until freshness; but sessions issued before compromise may be live), invalidate the replay store if required, and verify.
- HTTPS is terminated at Nginx; Telegram requires HTTPS for webhooks. The existing Nginx `/api/` location already routes to the API; no new public port or service is required. Nginx must not apply a generic per-IP limit that blocks Telegram retry bursts on this path (policy unresolved).

### 9.2 Allowed update types for MVP

Configure `allowed_updates` in `setWebhook` to reduce noise and keep the attack surface small:

| Update type | MVP | Purpose |
|---|---|---|
| `message` | Yes | Private-chat commands `/start`, `/help`, `/settings`, deep-link `/start link_<token>`. Only `chat.type = 'private'` is processed. |
| `callback_query` | Yes | Inline keyboard callbacks for language selection and notification opt-in/opt-out (and `answerCallbackQuery`). |
| `my_chat_member` | Optional (recommended) | Detect bot blocked/unblocked in private chat to update delivery eligibility. Not required for the first slice. |
| All others (`edited_message`, `channel_post`, `inline_query`, `chat_join_request`, `poll`, payments, etc.) | No | Ignored, logged as ignored by type only. |

Group/channel chats are not supported in MVP. The bot rejects or ignores non-private updates without processing content.

### 9.3 Selected inbound webhook processing model and retry guarantees

**Selected model for the XDealer MVP: Model B — durable normalized inbox.** The webhook validates the secret, parses and normalizes the Update into a minimal typed event envelope, commits the acceptance row (idempotent by `update_id`) and only then returns `200`. Processing of accepted events runs through a PostgreSQL-backed in-process poller with lease, bounded retries and cleanup. No raw Update JSON or unrestricted message text is persisted, and no new external queue, Redis or container is added.

Comparison of the two candidate models:

| Criterion | Model A — inline processing | Model B — durable normalized inbox (selected) |
|---|---|---|
| Raw payload persistence | None | None (only a validated minimal typed envelope) |
| Request handling | Short synchronous handler in the inbound request | Acceptance commits the event; processing in a poller |
| Failure recovery | Relies on Telegram redelivery with an unspecified schedule | Deterministic internal retries with lease and bounded backoff |
| Idempotency | `update_id` dedupe in memory/DB | Atomic `update_id` claim plus normalized envelope |
| Privacy | No raw payload | No raw payload; only approved schemas; tokens hashed before persistence |
| Operational cost | Lower code, but retry timing and delivery loss depend on Telegram | Small poller in the existing API process; cleanup job |
| Delivery loss risk | Higher: a crash can strand work until Telegram retries, with uncertain timing | Lower: accepted work is durably queued and processed internally |

Trade-offs, security implications, failure recovery and operational cost:

- Model A is simpler but makes crash recovery and retry timing depend on Telegram, whose retry schedule is not documented. Delivery loss is harder to reason about.
- Model B costs a small poller and cleanup job, but uses the PostgreSQL instance that is already required, adds no infrastructure, and gives deterministic recovery, idempotency and a clear privacy boundary. For a B2B platform where contact notifications and account linking must not be lost, Model B is the better fit.
- Security: the normalized envelope stores only approved command/callback schemas and hashes challenge tokens before persistence. Raw Update JSON, message text, names and phone numbers are never stored or logged.
- Failure recovery: accepted events survive process restarts; leases and fencing prevent double finalize; bounded retries with a terminal `failed` state prevent infinite retry storms.
- Operational cost: one in-process poller and one bounded cleanup job inside `apps/api`; no new container, queue or cache (`ODR-A01`).

Normalized event envelope (persisted in `telegram_webhook_updates`):

- `update_id` (idempotency key), `update_type` (approved type only), `schema_version`, `event_type` (approved command/callback schema), `telegram_user_id` and `chat_id` when present, `payload` (validated minimal envelope; for `start.link` only `challenge_token_hash`, never the plaintext token).
- State and lease fields: `status`, `attempt_count`, `lease_owner`, `lease_expires_at`, `next_attempt_at`, `received_at`, `processed_at`, `last_error_code` (safe code only).
- Retention: processed/ignored/failed markers 30 days after terminal_at (proposal; canonical specification Section 4.1 supersedes the earlier 7-day value); bounded cleanup required.

Acceptance endpoint behavior (Telegram-facing):

1. Validate the secret header in constant time; missing or wrong → `401`, no processing.
2. Parse and validate the body (size cap, JSON shape, `update_id`, approved update type). Malformed body → `400`.
3. Normalize the Update into the typed envelope. Unsupported type → record `ignored`, return `200` to avoid retry loops.
4. Idempotent insert: `INSERT ... ON CONFLICT (update_id) DO NOTHING`. If a row already exists for any status (`received`, `processing`, `processed`, `ignored`, `failed`), return `200` and do no work. A durably accepted update is never retried by the webhook response.
5. Commit the durable acceptance row before returning `200`. Accepted work is never stranded in a non-terminal row; processing claims, leases, backoff and terminal failures belong to the poller and do not determine the webhook response after durable acceptance.
6. Acceptance failures (secret, parse, normalize, idempotent insert or database failure) remain distinct from worker failures and may return `401`, `400` or `5xx` so Telegram can retry acceptance; they are not poller retries.
7. An authenticated duplicate `update_id` for any durably accepted row returns `200`, including `received`, `processing`, `processed`, `ignored` and `failed`.

Acceptance failures may return non-2xx, and Telegram then retries acceptance on its own unspecified schedule. The application may include a `Retry-After` header as an HTTP courtesy, but Telegram's handling of it is not part of the documented contract and must not be relied on. The application's own retry scheduling (`next_attempt_at`, lease expiry, backoff) is internal to the inbox poller and governs when a queued event is (re)processed by our worker. It is not Telegram delivery retry scheduling, and it does not determine the webhook response after durable acceptance.

Lease, retry and crash recovery (application-controlled, internal):

- Lease claim/reclaim: conditional `UPDATE` setting `status='processing'`, `lease_owner`, `lease_expires_at = now() + lease`, `attempt_count = attempt_count + 1`, with a predicate that allows claim only from `received` (ready or due) or `processing` with an expired lease. A row lock or equivalent predicate makes exactly one caller win.
- Before claiming, if `attempt_count >= max_attempts`, move atomically to terminal `failed`, set `processed_at`, and release the lease. This is poller-internal state; it does not generate a webhook HTTP response. Emit an alert/metric.
- Finalize: `UPDATE ... SET status='processed'|'ignored'|'failed', processed_at=now(), lease_owner=NULL, lease_expires_at=NULL WHERE update_id=? AND status='processing' AND lease_owner=? AND lease_expires_at > now()`. The `lease_owner` predicate is a fencing check: a stale worker whose lease was reclaimed cannot overwrite a newer result. If the update affects zero rows, the worker lost the lease and stops without further state writes.
- Transient failure: the lease owner records a safe `last_error_code`; if `attempt_count >= max_attempts`, it finalizes `failed` and the poller stops retrying; otherwise it sets `status='received'`, clears the lease, sets `next_attempt_at = now() + backoff`, and the poller retries after `next_attempt_at`.
- Proposed constants: lease 30 s, handler budget below 2 s, maximum 5 attempts, bounded exponential backoff.

Crash and concurrency cases:

| Case | Result |
|---|---|
| Crash after acceptance commit, before `200` | Telegram gets no `200` and retries acceptance; the retry sees the committed row and returns `200` with no work. The accepted row is already durably queued and is processed by the poller. |
| Crash after lease claim, before side effect | The lease expires. The poller reclaims the stale `processing` row after expiry and processes it. |
| Crash after DB side effect, before finalize | The poller reclaims after lease expiry; state-based handlers converge; DB transitions happen at most once per idempotency key. An already-sent Telegram reply can be sent again (see §9.4). |
| Crash after finalize `processed`, before sending `200` | The retry sees `processed` and returns `200` with no side effect. |
| Duplicate arrives while the first request holds an active lease | It gets `200` because the update is already durably accepted; no second handler runs. The poller continues processing the accepted row. |
| Worker pauses past lease expiry and another worker reclaims | The stale worker's finalize affects zero rows because of the `lease_owner` predicate; it stops. A reply already in flight may still reach Telegram (external ambiguity). |
| Attempt count reaches maximum | Terminal `failed`, `last_error_code` set, `200` returned to stop Telegram retry storms, alert/metric emitted. No automatic infinite retry; no raw payload stored for offline replay. |

State idempotency: handlers are state-based (`/start` upserts chat state; language change sets the chosen value; link challenge consumption is atomic; `/settings` re-renders state). Re-running an update converges to the same DB state; unique constraints and conditional updates prevent duplicate business rows.

Logging and abuse: log `update_id`, update type, processing status, attempt count, duration, safe error code, `request_id`. Never log raw update, message text, user names, phone numbers, tokens, secret headers or `initData`. The webhook is not CORS-relevant (server-to-server). If a generic Nginx per-IP rule is added later, this path needs an explicit exception or a separate rule (owner/technical decision).

### 9.4 External Telegram delivery versus atomic database transitions

- **Atomic database state transitions `[PROPOSED]`:** terminal inbox transition, replay marker claim, challenge consumption, link write, notification intent dedupe and delivery state changes use unique constraints, transactions and conditional updates. For a given operation the database effect happens at most once per idempotency key, even when requests are duplicated or workers race. This is database atomicity; it does not mean the whole operation is guaranteed to complete successfully.
- **External Bot API delivery is not covered by that guarantee.** Telegram Bot API `sendMessage` has no idempotency key. A timeout, connection reset, or process crash after the request may leave the backend unsure whether Telegram accepted and delivered the message. Telegram retries inbound webhook delivery, not our outbound message. No claim of exactly-once Telegram message delivery is made without a Telegram-provided idempotency mechanism.
- **Chosen MVP delivery trade-off `[PROPOSED]`:**
  - Interactive bot replies (webhook handlers): bounded retry attempts with possible duplicates. A crash or timeout after Telegram accepted a reply but before the row is finalized can produce one duplicate reply after retry. No guaranteed delivery is promised. DB state transitions remain at most once per idempotency key. User-visible effect: a user may occasionally see the same bot reply twice after a rare crash; no duplicate account link, challenge consumption or role change occurs.
  - Notification messages: at-most-once after a send attempt starts. The notification poller atomically moves a delivery to `sending` with a lease, then calls Telegram. A definite pre-acceptance failure (for example `429` with `retry_after`, DNS failure, connection refused) can be retried. A process crash, network timeout or expired sending lease after the request may have reached Telegram is recorded as terminal `unknown` and is not reclaimed for automatic resend under the proposed policy. User-visible effect: a dealer can miss one Telegram notification in a rare crash/timeout; the notification intent remains in the database, and users get no duplicate spam. The owner may change this to at-least-once later and accept duplicate notifications; that is a separate decision (ODT-16).
- No owner or operator should describe this system as delivering Telegram messages exactly once.

---

## 10. Mini App integration strategy---

## 10. Mini App integration strategy

### 10.1 Reuse decision

Repository inspection supports reuse: the existing Next.js app already contains authenticated store and dealer journeys with API integration, refresh handling, locale dictionaries and responsive CSS. Building a second frontend would duplicate business flows, auth transport, localization and tests. Recommendation: reuse the existing Next.js app inside Telegram with a thin Telegram bootstrap layer (ADR-1). This does **not** change the current documented status that the Mini App is optional/deferred (`ADR-004`); activating it requires owner approval.

### 10.2 Bootstrap and session flow

1. Only inside Telegram, load the official Telegram WebApp script (`https://telegram.org/js/telegram-web-app.js`) in a controlled client component or layout script (proposal). The script is not required for normal web use.
2. A Telegram bootstrap provider runs before protected data rendering:
   - If `window.Telegram.WebApp?.initData` is empty/absent → normal web behavior, existing phone OTP login; never authenticate from Telegram. This includes launches where official docs say `initData` is empty (reply keyboard button or inline mode).
   - If present → read `colorScheme`, `themeParams`, `viewportStableHeight`, safe-area insets; call `WebApp.ready()`, optionally `expand()`.
   - Send raw `initData` once to `POST /api/v1/telegram/session` (only when the string is non-empty).
   - On 200 → `establishSession(tokens)` in the existing `MemorySessionStore`; fetch companies through existing `/companies`; route using `start_param` or `/select-company`.
   - On `409 TELEGRAM_LINK_REQUIRED` → show the existing phone OTP login (`/login`) with a notice that the Telegram account is not linked. After OTP login, the user may explicitly link with `POST /users/me/telegram/link { initData }` (same launch data if still fresh; purpose `link`), then the Mini App calls `/telegram/session` once more (purpose `session`) as defined in §6.4.1. If that call returns `401`, show the reopen state. If the launch `initData` expired during OTP, offer the authenticated challenge link flow or reopen.
   - On `401 TELEGRAM_INVALID_INIT_DATA` or replay → show a localized "Open XDealer from Telegram again" state; do not retry automatically in a loop. A fresh launch is required for a new Telegram session.
   - Guard against duplicate exchange calls (React strict mode/remounts) with an in-flight promise per app launch.
3. All subsequent calls use the existing `ApiClient` with Bearer tokens and `credentials: 'omit'`. No API contract changes for search, offers, contact, companies, admin or dealer routes.

### 10.3 Telegram UI behavior

| Concern | Proposal |
|---|---|
| Theme | Map `themeParams` colors to CSS custom properties (e.g., `--tg-theme-bg-color`, `--tg-theme-text-color`, `--tg-theme-button-color`, `--tg-theme-hint-color`, `--tg-theme-secondary-bg-color`) with the existing brand palette as fallback; react to `themeChanged`. Keep readable contrast; do not break normal web palette. |
| Viewport | Use Telegram viewport stable height and safe-area/content-safe-area insets; avoid content under the Telegram header and bottom controls. `expand()` where suitable. |
| Back button | Show `WebApp.BackButton` on non-root Mini App routes; `onClick` → `router.back()`; hide at the entry route. |
| Main button | Optional. Use only if a single primary action is needed and it does not duplicate an existing in-page primary button. Avoid enabling it for destructive/contact actions without the existing confirmation dialog. |
| External links | Existing `tel:` and `https://t.me/<dealerUsername>` links remain; use `WebApp.openLink`/safe URL construction where appropriate. Never pass untrusted URLs. |
| Closing | `WebApp.close()` only on explicit user action; not on errors. |
| Language | Prefer `User.preferredLanguage` for linked users; for unlinked messages use chat language (`telegram_chats.preferred_language`). Mini App UI uses existing `LocaleProvider` dictionaries (`uz-Latn`, `ru`). |
| Loading/offline | Show existing loading/error states; Telegram WebView network failures use existing `NETWORK_ERROR` handling. |

### 10.4 Mini App launch entry points and deep links

Official launch methods differ in what `initData` they provide. This table records which methods are suitable for authenticated `initData` exchange and follows the official Mini Apps documentation.

| Launch method | `initData` behavior (official docs and server rule) | Suitable for authenticated `POST /telegram/session` or Mini App link? | MVP use |
|---|---|---|---|
| Main Mini App / direct links (`https://t.me/<bot>?startapp=...`, `https://t.me/<bot>/<app>?startapp=...`) | Mini App runs with `start_param` (and `tgWebAppStartParam`) from non-empty `startapp`; raw `initData` is validated server-side; missing or empty is rejected. | Yes, when raw `initData` is present and valid. | Primary authenticated entry, including notification deep links. |
| Bot menu button (`setChatMenuButton` or BotFather, `web_app`) | Official docs say menu-button launches work like inline-button launches. Raw `initData` is validated server-side. | Yes, when raw `initData` is present and valid. | Default private-chat entry. |
| Inline keyboard `web_app` button | Inline-button Mini App launch; server validates raw `initData`; missing or empty is rejected. | Yes, when raw `initData` is present and valid. | `/start`, `/help`, `/settings`, notification buttons in private chat. |
| Reply keyboard `web_app` button | Official docs state `WebAppInitData` is empty when launched from a keyboard button; this button can use `sendData` service messages. | No. Treat as unauthenticated; do not rely on `initData`. | Not used for authenticated launch in MVP. |
| Inline-mode Mini App (inline query result) | Official docs state `WebAppInitData` is empty for inline mode launches. | No. | Out of scope. |
| Attachment menu, chat join requests, guest/other launch types | Not reviewed for MVP; some provide different data/query IDs. | Out of scope. | Out of scope. |

Rules for every launch:

- A missing or empty `window.Telegram.WebApp.initData` must never authenticate a user. The Mini App shows normal web behavior and the existing phone OTP login, never a Telegram-derived session.
- The client calls `/telegram/session` only when the raw `initData` string is non-empty. The server still rejects missing, empty, malformed, expired, invalid or replayed values.
- The client never reads `initDataUnsafe` for identity and never sends a claimed Telegram ID. Server verification and `users.telegram_id` lookup decide identity.
- Do not use a reply keyboard `web_app` button where the next screen depends on a Telegram session. Use the bot menu button, an inline keyboard `web_app` button, the main Mini App or a direct link instead.

Entry points and links (ADR-7):

1. **Bot menu button** configured to open the Mini App (BotFather main Mini App or `setChatMenuButton` `web_app`).
2. **Inline keyboard `web_app` button** in `/start`, `/help`, `/settings`, and notification messages, with URL = `WEB_BASE_URL` + route/path. Reply keyboard `web_app` buttons are not used for authenticated launch.
3. **Main Mini App / direct Mini App links:** `https://t.me/<botUsername>?startapp=<payload>` (main Mini App) and `https://t.me/<botUsername>/<appName>?startapp=<payload>` if a direct-link app is configured later. `start_param`/`tgWebAppStartParam` arrives in the Mini App.
4. **Bot deep-link for linking:** `https://t.me/<botUsername>?start=link_<token>` (not a Mini App parameter; consumed by bot `/start`).
5. **Normal web URL:** `WEB_BASE_URL` works outside Telegram with existing phone OTP login.

Proposed `startapp` grammar (allowlist; parse strictly; reject/fallback on anything else; characters limited to `A-Za-z0-9_-` plus UUID hyphens; keep total well under Telegram limits):

| Payload | Route after authentication | Notes |
|---|---|---|
| *(empty)* | `/select-company` | Default. |
| `store_<companyId>` | `/store/<companyId>/search` | companyId must be canonical UUID; membership/permission enforced by API. |
| `product_<companyId>_<productId>` | `/store/<companyId>/products/<productId>` | Search/offer comparison deep link. |
| `dealer_<companyId>` | `/dealer/<companyId>/offers` | Dealer workspace. |
| `offer_<companyId>_<offerId>` | `/dealer/<companyId>/offers/<offerId>` | Notification deep link for dealers. |

Rules: `start_param` is navigation only, never authorization. If the user lacks access, existing API responses (403/404) and UI error states apply. If company context is absent or ambiguous, route to `/select-company`. Validate UUIDs before building router paths.

### 10.5 Session limitation (reload)### 10.5 Session limitation (reload)

The baseline web session is memory-only. Inside Telegram:

- Opening the Mini App gives fresh `initData` with a fresh `auth_date`/hash; exchange works and replay protection is honored.
- Reloading the page inside the same WebView may re-use the same `initData` (same hash). The replay marker rejects it. The MVP behavior is a localized "reopen the Mini App from Telegram" message, not a weakened replay check.
- If this UX is unacceptable for pilot, the prerequisite is the already-open browser session transport decision (`SEC-007` / `FE-001`, same-origin BFF with HttpOnly cookies). That is out of scope here and cannot be smuggled in as part of Telegram work (ADR-3).

---

## 11. Sequence diagrams and user journeys

All journeys obey: phone OTP is never bypassed; bot never duplicates business logic; all authorization is server-side; localized text uses `uz-Latn` and `ru`; unlinked users are sent to existing login or onboarding; internal errors show friendly localized messages.

### 11.1 Journey 1 — New user opens the bot

```mermaid
sequenceDiagram
    autonumber
    participant U as Telegram user
    participant TG as Telegram
    participant API as API TelegramModule
    participant DB as PostgreSQL
    participant P as Inbox poller
    participant Auth as AuthModule

    U->>TG: Open bot chat, press Start (/start)
    TG->>API: Webhook ingress: POST /api/v1/telegram/webhook (Update, secret header)
    API->>API: Validate secret, parse and normalize Update
    API->>DB: Commit durable acceptance (received, keyed by update_id)
    API-->>TG: HTTP 200
    P->>DB: Claim accepted row (received -> processing, lease)
    P->>DB: Upsert telegram_chats (telegram_user_id, chat_id, language hint, bot_started_at)
    P->>Auth: Look up linked user for from.id (read only)
    Auth-->>P: Not linked (null)
    P->>TG: sendMessage welcome (uz-Latn or ru) + buttons [Open XDealer] [Help] [Settings]
    TG-->>U: Welcome + Mini App launch button
    Note over U,API: No XDealer account is created. No permissions are granted.
```

Language: first message uses `ru` if Telegram `language_code` starts with `ru`, otherwise `uz-Latn`; the user can switch in `/settings`. The welcome explains that opening XDealer shows the public catalog and that phone login is required for store/dealer actions.

### 11.2 Journey 2 — Existing XDealer user links Telegram

```mermaid
sequenceDiagram
    autonumber
    participant U as XDealer user (phone-verified)
    participant W as Web/Mini App
    participant API as API AuthModule
    participant DB as PostgreSQL
    participant U2 as User in Telegram
    participant TG as Telegram
    participant Bot as API TelegramModule
    participant P as Inbox poller

    U->>W: Already logged in (OTP), opens Telegram link setting
    W->>API: POST /users/me/telegram/link/challenge (Bearer)
    API->>API: Rate limit, authenticated user only
    API->>DB: Insert telegram_link_challenges (hash, user_id, expires_at 10m, single active)
    API-->>W: deepLink t.me/<bot>?start=link_<token>, expiresIn
    W-->>U: Show link
    U2->>TG: Tap link → bot chat /start link_<token>
    TG->>Bot: Webhook ingress: POST /api/v1/telegram/webhook (Update, secret header)
    Bot->>Bot: Validate secret, parse and normalize; hash raw token in transient ingress memory
    Bot->>DB: Commit durable acceptance (received, keyed by update_id; payload stores only challenge_token_hash)
    Bot-->>TG: HTTP 200
    P->>DB: Claim accepted row (received -> processing, lease)
    P->>P: Read stored challenge_token_hash only
    P->>API: AuthModule consumeLinkChallengeByHash(tokenHash, from.id)
    API->>DB: Atomic consume by token_hash (unused, unexpired) + check conflicts + set users.telegram_id
    alt Linked successfully
        API-->>P: linked userId
        P->>TG: sendMessage localized success + Open XDealer button
    else Telegram already linked to another user
        API-->>P: TELEGRAM_ALREADY_LINKED
        P->>TG: sendMessage localized conflict (no other-account details)
    else Token expired/used/unknown
        API-->>P: generic invalid
        P->>TG: sendMessage localized reopen-from-web-linking message
    end
```

Mini App variant: an authenticated user in the Mini App sends raw `initData` to `POST /users/me/telegram/link`; the server verifies canonical HMAC and freshness, atomically claims a `link` purpose replay marker, checks conflicts, and links the same numeric ID. The user must have completed OTP login first. The endpoint issues no tokens; the deterministic sequence is Journey 3a (§11.3a).

### 11.3 Journey 3 — Linked user opens the Mini App

```mermaid
sequenceDiagram
    autonumber
    participant U as Telegram user
    participant TG as Telegram client
    participant MA as Next.js Mini App (existing pages)
    participant API as API
    participant Auth as AuthModule
    participant DB as PostgreSQL

    U->>TG: Tap menu button, inline web_app button, main Mini App or direct link
    TG->>MA: Open WEB_BASE_URL with raw initData + start_param
    MA->>MA: Read raw WebApp.initData (never initDataUnsafe)
    alt Missing or empty initData
        MA-->>U: Normal web behavior: phone OTP login (no Telegram auth)
    else Raw initData present
        MA->>API: POST /api/v1/telegram/session { initData } once
        API->>Auth: Strict parse, canonical data_check_string, HMAC verify, auth_date check
        alt Invalid, expired or malformed
            API-->>MA: 401 TELEGRAM_INVALID_INIT_DATA
            MA-->>U: Localized reopen-from-Telegram message
        else Valid signed identity
            Auth->>DB: Find active user by users.telegram_id
            alt No linked active user
                API-->>MA: 409 TELEGRAM_LINK_REQUIRED (no replay marker claimed)
                MA-->>U: Existing phone OTP login + optional link notice
            else Linked active user
                Auth->>DB: Atomic claim telegram_init_replays (purpose=session, canonical fingerprint)
                alt Claim conflict (replay)
                    API-->>MA: 401 TELEGRAM_INVALID_INIT_DATA
                    MA-->>U: Localized reopen-from-Telegram message
                else Claim won
                    Auth->>DB: Issue UserSession via CredentialIssuanceService (authMethod=telegram)
                    Auth-->>API: userId, accessToken, refreshToken, expiresIn
                    API-->>MA: 200 token envelope (Cache-Control no-store)
                    MA->>MA: Establish memory session; parse start_param to allowlisted route
                    MA->>API: Existing calls (companies, search, offers) with Bearer
                    API-->>MA: Existing authorization-checked data
                end
            end
        end
    end
```

### 11.3a Journey 3a — Unlinked Mini App user logs in with OTP and links Telegram

```mermaid
sequenceDiagram
    autonumber
    participant U as Telegram user
    participant MA as Mini App (existing web app)
    participant API as API
    participant Auth as AuthModule
    participant DB as PostgreSQL

    U->>MA: Open Mini App from menu button, inline web_app button, main Mini App or direct link
    MA->>API: POST /api/v1/telegram/session { initData }
    API->>Auth: Parse, canonical HMAC verify, auth_date check; find active user by telegram_id
    Auth-->>API: No active linked user
    API-->>MA: 409 TELEGRAM_LINK_REQUIRED (no replay marker claimed)
    MA-->>U: Existing phone OTP login (uz-Latn or ru)
    U->>MA: Complete phone OTP in existing /login flow
    MA->>API: Existing /auth/otp/request, /verify, /complete
    API-->>MA: Normal OTP session tokens (memory only)
    U->>MA: Choose "Link this Telegram account"
    MA->>API: POST /users/me/telegram/link (Bearer OTP) { initData }
    API->>Auth: Re-verify canonical HMAC + auth_date; require active authenticated user
    Auth->>DB: Transaction: claim replay (purpose=link, canonical fingerprint), check conflicts, set users.telegram_id
    alt Link success
        API-->>MA: 200 linked (no XDealer tokens issued here)
        MA->>API: POST /api/v1/telegram/session { initData } once for Telegram session
        API->>Auth: Verify; find linked active user; atomically claim purpose=session marker
        alt Fresh initData and session claim won
            Auth->>DB: Issue UserSession via CredentialIssuanceService (authMethod=telegram)
            API-->>MA: 200 token envelope (no-store)
            MA->>MA: Replace memory session; keep OTP session valid server-side; route start_param
        else Expired, replayed or claim conflict
            API-->>MA: 401 TELEGRAM_INVALID_INIT_DATA
            MA-->>U: Localized reopen state; fresh launch required for Telegram session
        end
    else Conflict or replay
        API-->>MA: 409 TELEGRAM_ALREADY_LINKED or 401 TELEGRAM_INVALID_INIT_DATA
        MA-->>U: Localized error; no automatic retry loop
    end
```

If the launch `initData` expires during OTP, the link call is rejected with `401`. The Mini App then offers the authenticated challenge flow (`POST /users/me/telegram/link/challenge`) or a fresh launch. Link success never grants permissions; the OTP session stays valid and authorization is unchanged.

### 11.4 Journey 4 — Store user searches and compares offers### 11.4 Journey 4 — Store user searches and compares offers

```mermaid
sequenceDiagram
    autonumber
    participant U as Store user in Mini App
    participant MA as Existing web screens
    participant API as Existing API modules
    participant DB as PostgreSQL

    U->>MA: Select store company (or deep link store_<companyId>)
    MA->>API: GET /companies/:companyId/search?q=... (Bearer)
    API->>API: PermissionsGuard search:read (company scope) + membership + store region
    API->>DB: Search active products + eligible offers in store region
    API-->>MA: StoreSearchProductListEnvelope
    U->>MA: Open product / offers comparison
    MA->>API: GET /companies/:companyId/products/:productId/offers
    API->>API: search:read + public eligibility (verified dealer, same region, price valid, freshness not excluded)
    API-->>MA: StoreProductOffersEnvelope (price, normalized price, freshness, contactChannels)
    MA-->>U: Comparison cards (existing UI), uz-Latn or ru
```

No new store search capability or business rule is introduced. Mini App UI is the existing `StoreSearchScreen` and `ProductOffersScreen`.

### 11.5 Journey 5 — Store user contacts a dealer

```mermaid
sequenceDiagram
    autonumber
    participant U as Store user
    participant MA as OfferComparisonCard (existing)
    participant API as API ContactEventsModule
    participant DB as PostgreSQL
    participant Notify as NotificationsModule (Phase 5, proposed)

    U->>MA: Choose channel phone or telegram, confirm dialog
    MA->>API: POST /companies/:companyId/offers/:offerId/contact { channel }
    API->>API: Rate limit 30/min/user; PermissionsGuard contact:create
    API->>DB: Transaction: lock store/membership/offer/dealer; validate eligibility
    API->>DB: Insert contact_events row; select destination (dealer phone or t.me username)
    opt Phase 5 notification intent in same transaction
        API->>Notify: Create notification intent + delivery (dedupe key contact_event:<id>)
    end
    API-->>MA: 200 ContactInitiationView { destination, channel, occurredAt }
    MA-->>U: Reveal phone/t.me link + event time
    Note over API,DB: If the transaction rolls back, no contact event and no notification intent exists.
```

The existing destination reveal and safe link validation remain unchanged. Notification does not change the contact response or reveal anything extra to the store.

### 11.6 Journey 6 — Dealer receives a notification

```mermaid
sequenceDiagram
    autonumber
    participant Worker as Notifications delivery poller (proposed, in API process)
    participant DB as PostgreSQL
    participant TG as Telegram Bot API
    participant U as Dealer user in Telegram

    Worker->>DB: Claim due pending delivery (status pending, next_attempt_at <= now)
    Worker->>DB: Check recipient linked (users.telegram_id), chat started, not blocked, preference enabled
    alt Eligible
        Worker->>TG: sendMessage chat_id with localized template + Open XDealer button (deep link offer_<companyId>_<offerId>)
        alt 200 OK
            Worker->>DB: Mark sent, store provider message_id, sent_at
            TG-->>U: Message in private chat
        else 429 with retry_after
            Worker->>DB: Mark retry with next_attempt_at = now + retry_after
        else 403 blocked / 400 chat not found
            Worker->>DB: Mark permanently undeliverable; mark chat unreachable
        else ambiguous transport failure (timeout, connection reset, 5xx)
            Worker->>DB: Mark terminal unknown; no automatic resend
        end
    else Not eligible (unlinked, not started, blocked, opted out)
        Worker->>DB: Mark skipped/not_eligible; no Telegram call
    end
```

### 11.7 Journey 7 — Dealer opens XDealer from the notification

```mermaid
sequenceDiagram
    autonumber
    participant U as Dealer user
    participant TG as Telegram
    participant MA as Mini App
    participant API as API
    participant DB as PostgreSQL

    U->>TG: Tap "Open XDealer" button (t.me/<bot>?startapp=offer_<companyId>_<offerId>)
    TG->>MA: Launch Mini App from inline web_app button or main/direct link with fresh initData and start_param
    MA->>API: POST /telegram/session { initData }
    API->>API: Verify canonical initData, find linked user, claim session-purpose replay marker
    API->>DB: Issue UserSession authMethod=telegram
    API-->>MA: Tokens
    MA->>MA: Parse start_param -> /dealer/<companyId>/offers/<offerId>
    MA->>API: GET /dealer company/offer data using existing endpoints
    API->>API: PermissionsGuard offer:read/analytics:dealer, active membership, ownership
    alt Authorized
        API-->>MA: Offer detail
        MA-->>U: Dealer offer screen
    else Not authorized or wrong company
        API-->>MA: 403/404
        MA-->>U: Existing access-denied state; deep link grants nothing
    end
```

### 11.8 Journey 8 — User unlinks Telegram

```mermaid
sequenceDiagram
    autonumber
    participant U as XDealer user
    participant W as Web or Mini App settings (entry point)
    participant API as API AuthModule
    participant DB as PostgreSQL
    participant Notify as NotificationsModule (Phase 5)
    participant TG as Telegram (optional confirmation)

    U->>W: Choose unlink Telegram
    W->>API: DELETE /users/me/telegram/link (Bearer)
    API->>DB: Transaction: users.telegram_id = NULL; revoke all user_sessions auth_method='telegram' + refresh_tokens
    API->>Notify: Cancel pending Telegram deliveries for user (Phase 5)
    API-->>W: 204
    W-->>U: Localized confirmation; Telegram sessions are ended
    Note over API,DB: Next Mini App open from old Telegram account gets 409 TELEGRAM_LINK_REQUIRED.
    Note over U,TG: Web/Mini App settings UI is proposed; no settings page exists today.
```

Optional bot confirmation: if a notification delivery to the unlinked Telegram chat is still allowed? It is better not to send anything to an unlinked chat after unlink except nothing. The bot chat remains usable for `/start` onboarding without account identity.

---

## 12. Data and domain design (proposals only — no schema change)

Existing schema is not modified by this task. Everything below is a proposal for a future, approved migration task (blocked by `DB-001`). Ownership follows existing module ownership rules; no module writes another module's tables directly except through the owning service.

### 12.1 Existing objects reused

| Object | Existing field/behavior | Proposed rule |
|---|---|---|
| `users.telegram_id` (`bigint`, nullable, unique) | Already exists, unused. | Sole identity mapping. Treat as signed 64-bit integer; validate positive safe integer from Telegram. Multiple NULLs allowed. Cleared on unlink. Sensitive (external identity). |
| `user_sessions.auth_method` enum includes `telegram` | Already exists. | Set to `telegram` only for sessions created from verified `initData`. |
| `user_sessions`, `refresh_tokens` | Existing revocation semantics. | Extend revocation query to filter `auth_method='telegram'` for unlink (service/repository change, no schema change). |
| `dealer.telegram_username` | Existing public contact handle. | Never used as Telegram identity, never used for bot chat lookup. Remains a contact destination only. |
| `contact_events` | Existing contact record. | Referenced by notification dedupe (`contact_event:<id>`), no schema change needed for that reference if stored in notification payload/dedupe key. |

### 12.2 Proposed `telegram_chats`

- **Purpose:** Bot conversation state for a Telegram account: chat ID, language, whether the user has started the bot and whether the bot is blocked. Does not contain XDealer identity mapping.
- **Owner:** `TelegramModule` (proposed). Read by `NotificationsModule` for delivery eligibility; no direct writes from other modules.
- **Fields (proposal):** `telegram_user_id bigint`, `chat_id bigint`, `chat_type` (`private` only in MVP), `preferred_language varchar(8)` (`uz-Latn` | `ru`, default `uz-Latn`), `bot_started_at timestamptz`, `blocked_at timestamptz NULL`, `last_seen_at timestamptz`, `created_at`, `updated_at`.
- **Uniqueness:** `telegram_user_id` PK (or unique). Add unique `chat_id` if only private chats are supported; private chat ID normally equals user ID, but keep both explicit.
- **Indexes:** `chat_id` lookup for delivery; `bot_started_at` only if needed for cleanup.
- **Sensitive fields:** Telegram numeric user ID and chat ID are external identifiers; treat as personal data, do not log, restrict access. No names, usernames, phone numbers or message content stored.
- **Retention:** while the chat is legitimately linked; proposed delete 30 days after unlink, 30 days after user deletion, or 30 days of guest inactivity (canonical specification Section 4.1 supersedes the earlier 180-day value; legal retention is `Q-06`, `[UNRESOLVED]`). Unlink sets unlinked_at; it does not require deleting the chat row immediately.
- **Relationship to `User`:** logical lookup via `users.telegram_id`; do not duplicate `user_id` here to avoid two sources of truth for the link.

### 12.3 Proposed `telegram_link_challenges`

- **Purpose:** Short-lived single-use challenge binding an authenticated XDealer user to the Telegram account that presents the token.
- **Owner:** `AuthModule` (proposed `TelegramLinkService`/repository). `TelegramModule` calls `AuthModule` to consume; it does not write this table directly.
- **Fields (proposal):** `id uuid PK`, `user_id uuid NOT NULL FK users(id) ON DELETE RESTRICT`, `token_hash char(64) NOT NULL`, `expires_at timestamptz NOT NULL`, `consumed_at timestamptz NULL`, `consumed_by_telegram_id bigint NULL`, `created_at timestamptz NOT NULL DEFAULT now()`, optional `created_ip_hash varchar(64)`.
- **Uniqueness:** `token_hash` unique. One active challenge per user: partial unique index on `(user_id)` where `consumed_at IS NULL` (names/predicates final only in migration review). Creating a new challenge expires/supersedes the previous active row atomically or rejects until expiry (choose one in implementation; proposal: supersede).
- **Indexes:** `expires_at` for cleanup; `user_id` for lookups/cleanup.
- **Sensitive fields:** `token_hash` (not secret-equivalent alone, but restrict), `consumed_by_telegram_id`, `created_ip_hash`. Raw token is never stored or logged.
- **TTL / retention:** valid 10 minutes (proposal); cleanup after `expires_at + 1 day` (proposal) to keep short evidence; never retained indefinitely.
- **Atomicity:** consume with conditional update on `consumed_at IS NULL AND expires_at > now` returning the row. All conflict checks and `users.telegram_id` update happen in one transaction.

### 12.4 Proposed `telegram_init_replays`

- **Purpose:** Reject replay of harvested or reordered Mini App `initData` within its validity window, separately for authentication and linking.
- **Owner:** `AuthModule` (initData verifier/session service).
- **Fields (proposal):** `purpose varchar(16) NOT NULL` (`session` or `link`), `fingerprint char(64) NOT NULL` (hex SHA-256 of purpose-prefixed canonical verified `data_check_string`, §8.2), `expires_at timestamptz NOT NULL`, `created_at timestamptz NOT NULL DEFAULT now()`.
- **Uniqueness:** composite primary key `(purpose, fingerprint)` is the atomic claim. Raw input order is not part of the key.
- **Indexes:** primary key covers lookup; `expires_at` for bounded cleanup.
- **Sensitive fields:** fingerprint derives from payload that contains PII; not reversible to plaintext, still restrict. Raw `initData` is never stored.
- **Claim semantics:** `/telegram/session` claims only `session` after finding an active linked user; an unlinked `409` claims nothing. The authenticated link endpoint claims only `link` inside its transaction. One successful claim per purpose.
- **TTL / retention:** at least `300 s max age + 60 s future skew + safety`, proposal 600 s; delete expired rows via bounded cleanup (no indefinite retention). Use an injected trusted clock.

### 12.5 Proposed `telegram_webhook_updates`

- **Purpose:** Durable idempotency, lease and bounded retry state for Telegram updates keyed by `update_id`. Only a validated, minimal, typed event envelope is persisted; raw Telegram Update JSON and unrestricted message text are never stored. Approved command and callback schemas only.
- **Owner:** `TelegramModule`.
- **Fields (proposal):** `update_id bigint PK`, `update_type varchar(32) NOT NULL` (approved type only), `schema_version smallint NOT NULL` (envelope schema version), `event_type varchar(32) NOT NULL` (approved command/callback schema, e.g. `command.start`, `command.help`, `callback.language`, `start.link`), `telegram_user_id bigint NULL` (numeric sender when present in the validated update), `chat_id bigint NULL`, `payload jsonb NOT NULL` (validated minimal envelope; never raw Update JSON or unrestricted message text; for `start.link` stores only `challenge_token_hash` char(64), never the plaintext token), `status varchar(16) NOT NULL` (`received`, `processing`, `processed`, `ignored`, `failed`), `attempt_count smallint NOT NULL DEFAULT 0`, `lease_owner varchar(64) NULL`, `lease_expires_at timestamptz NULL`, `next_attempt_at timestamptz NULL`, `received_at timestamptz NOT NULL DEFAULT now()`, `processed_at timestamptz NULL`, `last_error_code varchar(64) NULL` (safe code only).
- **Uniqueness:** `update_id` primary key guarantees one row and one atomic claim. Partial index `(status, next_attempt_at)` for ready rows; partial index `(status, lease_expires_at)` for stale lease recovery.
- **Sensitive fields:** the raw Update JSON, message text, names, phone numbers and payment data are not stored. The row stores only the validated minimal typed event envelope described in §9.3; it is not a metadata-only inbox and it does not depend on Telegram redelivery for recovery. A future payload-storage model needs a separate approved encrypted/short-retention design.
- **Lease and retry rules:** lease expiry 30 s proposal; claim/reclaim increments `attempt_count`; conditional finalize includes `lease_owner` and unexpired lease; maximum 5 attempts proposal; terminal `failed` is not automatically revived by duplicate delivery.
- **Retention:** proposal 30 days after terminal_at for processed/ignored/failed rows (canonical specification Section 4.1 supersedes the earlier 7-day value); bounded cleanup job required.
- **Tie-in:** the unique update_id marker is retained while work is active and for 30 days after terminal state. Check unusual IDs do not break the claim model.

### 12.6 Proposed `notification_preferences`

- **Purpose:** Per-user, per-category Telegram notification consent and channel preference.
- **Owner:** `NotificationsModule` (proposed). AuthModule/TelegramModule read via service only.
- **Fields (proposal):** `user_id uuid NOT NULL FK users(id) ON DELETE RESTRICT`, `event_category varchar(40) NOT NULL` (e.g., `dealer_contact_request`, `dealer_account`, future types), `channel varchar(16) NOT NULL` (`telegram`), `enabled boolean NOT NULL DEFAULT false`, `consented_at timestamptz NULL`, `updated_at timestamptz NOT NULL`.
- **Uniqueness:** primary key or unique `(user_id, event_category, channel)`.
- **Indexes:** primary key covers lookup; optional `(user_id)` for listing.
- **Sensitive fields:** low sensitivity; still no phone/Telegram data duplicated.
- **Defaults / consent:** Telegram delivery requires explicit opt-in AND a started bot conversation (`telegram_chats.bot_started_at IS NOT NULL`) AND linked `users.telegram_id`. `/start` alone is a prerequisite, not consent for all notifications; consent is an explicit action in `/settings` or Mini App settings (proposal).
- **Retention:** account lifetime; delete/anonymize with user deletion according to `Q-06` legal decision.

### 12.7 Proposed `notifications` and `notification_deliveries`

- **Purpose:** In-app notification record and per-channel delivery state with retry/dedupe.
- **Owner:** `NotificationsModule` (proposed). Domain modules create intents through `NotificationsService` (in the same transaction where supported).
- **`notifications` (proposal):**
  - Fields: `id uuid PK`, `recipient_user_id uuid NOT NULL FK users(id)`, `type varchar(60) NOT NULL`, `category varchar(40) NOT NULL`, `template_key varchar(60) NOT NULL`, `payload jsonb NOT NULL` (minimal, validated, no secrets/raw initData/full PII), `dedupe_key varchar(160) NOT NULL`, `created_at timestamptz NOT NULL DEFAULT now()`, optional `read_at timestamptz NULL`.
  - Uniqueness: unique `(recipient_user_id, dedupe_key)` to prevent duplicate notification records for the same business event/recipient.
  - Indexes: `(recipient_user_id, created_at DESC)` for listing; `created_at` for retention cleanup.
  - Retention: chats 30 days after unlink/deletion/guest inactivity (canonical specification Section 4.1 supersedes the earlier 180-day value); deliveries 90 days after terminal state (proposal), configurable by owner.
  - Sensitive fields: `payload` may reference company/offer/product; keep store PII out unless approved; restrict read access to recipient.
- **`notification_deliveries` (proposal):**
  - Fields: `id uuid PK`, `notification_id uuid NOT NULL FK notifications(id) ON DELETE CASCADE`, `channel varchar(16) NOT NULL` (`telegram`), `recipient_telegram_user_id bigint NULL`, `chat_id bigint NULL`, `status varchar(16) NOT NULL` (`pending`, `sending`, `sent`, `retry`, `failed_permanent`, `unknown`, `skipped`, `cancelled`), `attempt_count smallint NOT NULL DEFAULT 0`, `lease_owner varchar(64) NULL`, `lease_expires_at timestamptz NULL`, `next_attempt_at timestamptz NULL`, `sent_at timestamptz NULL`, `provider_message_id varchar(64) NULL`, `failure_code varchar(64) NULL`, `created_at`, `updated_at`.
  - Uniqueness: unique `(notification_id, channel)` prevents duplicate delivery rows per channel.
  - Indexes: `(status, next_attempt_at)` for the poller; `notification_id`; optional `chat_id`.
  - Ambiguous delivery: `sending` is leased before the Bot API call; a definite pre-acceptance failure may become `retry`; a crash, timeout or expired sending lease after the request may have reached Telegram becomes terminal `unknown` and is not reclaimed for automatic resend under the proposed policy (at-most-once trade-off, §9.4).
  - Sensitive fields: `chat_id`, `recipient_telegram_user_id`; `failure_code` must be a safe enumerated code, not raw provider error text. Do not store message text (rendered from template + payload) or raw Telegram responses.
  - Retention: proposal 90 days for sent/failed records, then aggregate or delete; outbox rows for pending/sent must survive deploy restarts.

### 12.8 Proposed configuration keys (no change now)

| Key | Secret | Proposed rule |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | Yes | Backend only; required when Telegram is enabled; validate format and fail closed; never log. |
| `TELEGRAM_WEBHOOK_SECRET_TOKEN` | Yes | Backend only; 1–256 chars `A-Za-z0-9_-`; required when webhook is enabled; optional `..._PREVIOUS` only during rotation window. |
| `TELEGRAM_WEBHOOK_SECRET` | Placeholder only | Existing `.env.example` placeholder; proposal is to not use it, use `..._SECRET_TOKEN` and reconcile docs later. |
| `TELEGRAM_BOT_USERNAME` | No (public) | Used to build `t.me/<bot>` links; non-secret. |
| `TELEGRAM_INITDATA_MAX_AGE_SECONDS` | No | Proposal default 300; validation bounds (e.g., 60–600). |
| `TELEGRAM_INITDATA_FUTURE_SKEW_SECONDS` | No | Proposal default/limit 60. |
| `TELEGRAM_ENABLED` (or feature flags) | No | Proposal to disable module startup when Telegram is not configured; no silent fallback. |

---

## 13. Architecture Decision Records (all Proposed; none approved)

### ADR-1 — Reuse the existing Next.js frontend for the Mini App

- **Status:** Proposed.
- **Context:** Existing Next.js App Router app contains the complete store and dealer journeys, API client, OTP login, locale dictionaries and tests. `ADR-004` currently treats the Mini App as optional/deferred. Telegram Mini Apps are HTTPS web apps opened in a WebView with `initData` and optional Telegram JS controls.
- **Options:**
  1. Reuse the existing Next.js app with a thin Telegram bootstrap layer.
  2. Build a separate Mini App frontend.
  3. Do not build the Mini App now; bot notifications only.
- **Recommendation:** Option 1 when the Mini App is approved; render the same routes at `WEB_BASE_URL`, add Telegram WebApp detection, one-time session exchange, theme/viewport/back-button adaptation. Option 3 is the current documented scope until the owner decides.
- **Rationale:** No duplicated screens, auth flows, localization or business rules; lowest maintenance; existing e2e/unit coverage continues to apply.
- **Consequences:** Telegram WebView constraints (reload/session limitation, theme/safe areas, back button) must be handled; web CSS must work inside Telegram; `ADR-004` and MVP scope documents need an explicit owner decision to activate.
- **Unresolved owner decisions:** Is the Mini App activated for pilot/phase 1 or still deferred? Store-only or store+dealer in Mini App? (Existing permissions allow both; product scope needs confirmation.)

### ADR-2 — Place the Telegram bot adapter inside `apps/api` for the MVP

- **Status:** Proposed.
- **Context:** Existing deployment is one API container behind Nginx; modular monolith; `ODR-A01` excludes new cache/queue infra unless justified; the bot needs identity/session and business module access; Telegram traffic for the Namangan pilot is small.
- **Options:**
  1. `TelegramModule` inside `apps/api`.
  2. Separate `apps/bot` application.
- **Recommendation:** Option 1 for MVP, as a thin adapter that calls `AuthModule`, `ContactEventsModule`, `AdminModule` and `NotificationsModule` services; extract later only on measured triggers.
- **Rationale:** Fits existing Compose topology and security/observability controls; shares DB transactions for notification intents; avoids second service, secrets, deploy and trusted-proxy analysis; reuses API tests and PG harness.
- **Consequences:** Webhook processing shares process resources with API and must be bounded; dependency rules must enforce adapter boundaries; a process crash affects both; future scaling/extraction requires module boundary discipline now.
- **Unresolved owner decisions:** Accept single-process bot+API for pilot? Confirm when extraction to `apps/bot` will be evaluated. Choose bot framework/library or no-library HTTP client (grammY is named only in old draft docs, not installed; adding any dependency needs approval).

### ADR-3 — Preserve existing authentication; use Telegram numeric ID and server-verified linking

- **Status:** Proposed.
- **Context:** Existing phone OTP, Ed25519 tokens, rotating refresh tokens, persisted sessions and RBAC/company membership are implemented and security-tested. Telegram adds external identity that must not bypass OTP or grant permissions. `users.telegram_id` and `authMethod='telegram'` already exist in schema/issuance code.
- **Options:**
  1. Keep existing auth; link Telegram numeric ID via authenticated single-use challenge / verified `initData`; issue normal sessions with `authMethod='telegram'`.
  2. Add a separate Telegram authentication/session system.
  3. Auto-create accounts or grant roles from Telegram profile/phone via `requestContact`.
- **Recommendation:** Option 1. Flow A (existing user links): authenticated challenge consumed by webhook `from.id`, or authenticated `POST /users/me/telegram/link` with verified `initData` and purpose `link` replay claim. Flow B (Mini App auth): verify canonical raw `initData`, find linked `users.telegram_id`, atomically claim purpose `session`, then issue normal session through `CredentialIssuanceService`. An unlinked `409` claims no marker; after OTP and link success the same still-fresh `initData` may be used once for `session`, otherwise a fresh launch is required (§6.4.1). Never trust `initDataUnsafe`, usernames or client profile fields. Unlink revokes `auth_method='telegram'` sessions and clears `telegram_id`.
- **Rationale:** Preserves all existing security decisions and user/session semantics; no new token format or claims; all authorization stays in `PermissionsGuard`/provider; Telegram cannot escalate privileges.
- **Consequences:** Requires `initData` verifier, replay store, link challenge, linking/unlink endpoints, Telegram-only revocation; requires schema additions (blocked by `DB-001`) and redaction work.
- **Unresolved owner decisions:** Reuse of `requestContact` for registration (Q-04: default remains SMS only); conflict support policy when Telegram ID belongs to another user; whether bot block revokes sessions; what happens to an existing Telegram link if a user is deleted/blocked (proposal: clear/revoke through existing lifecycle).

### ADR-4 — Webhook processing strategy: header secret, durable `update_id` idempotency, bounded async processing

- **Status:** Proposed.
- **Context:** Telegram sends HTTPS POST updates, retries on non-2xx and gives up after a reasonable number of attempts, provides `X-Telegram-Bot-Api-Secret-Token`; the documented contract does not specify retry timing or `Retry-After` handling. The existing API has one instance and no queue. Old draft docs proposed a secret path and synchronous handling.
- **Options:**
  1. Header-only secret + durable PostgreSQL inbox (`update_id`) with lease and poller processing (no raw payload stored).
  2. Secret in URL path + inline handling.
  3. Long polling only.
  4. External queue/worker service.
- **Recommendation:** Option 1, refined in §9.3–§9.4: `POST /api/v1/telegram/webhook`, constant-time secret header, durable `update_id` row with lease. Acceptance commits the validated minimal typed event before `200`; an authenticated duplicate `update_id` for any durably accepted row returns `200`, including `received`, `processing`, `processed`, `ignored` and `failed`. Processing claims, leases, backoff and terminal failures belong to the poller and do not determine the webhook response after durable acceptance; acceptance failures remain distinct from worker failures. Stale lease reclaim, bounded attempts, and terminal `failed` follow. Atomic database transitions are required (at most once per idempotency key); external Telegram message delivery is explicitly not exactly-once (§9.4). No secret in URL. No new queue service in MVP (`ODR-A01`); a future extraction/queue needs a separate ADR.
- **Rationale:** Reliable idempotency across restarts, safe handling of Telegram retries/duplicates, no secret leakage in access logs, minimal infrastructure.
- **Consequences:** Adds inbox table with lease columns and cleanup job; accepted work is recovered by the poller through durable rows and lease reclaim, not by Telegram redelivery; stale lease reclaim and fencing prevent double finalize; interactive replies can duplicate after crash-after-send; strict logging/no raw payload storage; webhook path must be excluded from any future generic per-IP edge limit.
- **Unresolved owner decisions:** Rate-limit policy for webhook (existing open item); confirm 30 s lease, 5-attempt cap and inline model vs standalone worker; secret rotation procedure ownership; whether a future encrypted payload store is ever needed.

### ADR-5 — Notification architecture: transactional outbox + preferences + retry, no marketing

- **Status:** Proposed.
- **Context:** No notifications module, tables, worker or generic SMS notification path exists. Existing product events: contact event creation (store contacts dealer), company moderation status changes, and dealer account changes. Older docs list price/promotion/subscription/payment notifications, but those features/jobs do not exist in baseline. Telegram messaging limits and retry behavior apply.
- **Options:**
  1. Transactional notification intent/outbox in PostgreSQL + preferences + delivery state + in-process poller + Telegram transport in `TelegramModule`.
  2. Fire-and-forget Telegram calls from domain services.
  3. External queue/worker service.
  4. No notifications (not acceptable for the requested capability).
- **Recommendation:** Option 1 for events that exist now: new dealer contact request and important dealer account moderation events. Controllers/handlers never send Telegram messages directly. Delivery only to linked, opted-in users who have started the bot. Dedupe by business event + recipient + channel. Leased `sending`, retry with backoff and Telegram `retry_after` for definite pre-acceptance failures, permanent failures stored, and ambiguous crash, timeout or expired sending lease recorded as terminal `unknown` without auto-resend (at-most-once chosen, §9.4, ODT-16). No marketing/broadcast; no price freshness notifications until a freshness job exists.
- **Rationale:** Prevents lost/phantom notifications, gives audit of delivery state, supports retries and opt-out, keeps bot adapter thin and consistent with no-new-infra constraint.
- **Consequences:** Adds tables, a poller, template catalog in uz-Latn/ru, privacy rules for payloads and opt-in UI; in-process poller shares API resources; a crash/timeout after a send attempt may lose one Telegram notification (terminal `unknown`, no duplicate spam); DB transitions happen at most once per idempotency key; owner confirms trade-off ODT-16.
- **Unresolved owner decisions:** Recipient rules per event (proposal: contact request → active dealer company members with `analytics:dealer`; moderation events → company primary user/dealer_owner members); what content may appear in Telegram messages (proposal: no store personal data); opt-in defaults; retention; whether pending notifications are in-app too; confirm at-most-once vs at-least-once notification delivery (ODT-16).

### ADR-6 — Telegram identity data retention and minimization

- **Status:** Proposed.
- **Context:** Telegram IDs, chat IDs, challenge hashes, replay hashes, update markers and delivery records are personal or linkable data. Legal retention is open (`Q-06`). Existing logging avoids PII; redaction for `initData` is not on baseline.
- **Options:**
  1. Minimize and bound: keep only `users.telegram_id` while linked; retention values are proposed in the canonical specification Section 4.1 (terminal updates 30 days, chat cleanup 30 days after unlink/deletion/guest inactivity, challenges 24 hours, replay markers 10 minutes after expiry, deliveries 90 days).
  2. Keep indefinitely for analytics.
  3. Store raw initData/updates.
- **Recommendation:** Option 1. Never store raw `initData` or raw update payloads; store only hashes where replay protection requires it; define cleanup jobs; require legal confirmation of retention values.
- **Rationale:** Least data, lower leak impact, aligns with existing privacy rules and redaction direction.
- **Consequences:** Requires cleanup jobs and monitoring; analytics using Telegram IDs is limited; support cannot reconstruct past orders from bot data; some tables need TTL-based deletion.
- **Unresolved owner decisions:** Exact retention periods for chat rows, update markers, delivery records and notification payloads; whether to keep unlinked `telegram_chats`; legal basis/notice text for linking Telegram (Q-06).

### ADR-7 — Bot and Mini App launch entry points and deep-link grammar

- **Status:** Proposed.
- **Context:** Telegram supports bot menu button, inline and reply keyboard `web_app` buttons, `t.me/<bot>?startapp=...` main Mini App links, direct Mini App links, and `?start=link_...` bot deep links. Official docs state `WebAppInitData` is empty when launched from a keyboard button or inline mode, so reply keyboard launches cannot be used for Telegram authentication. The existing app has company-scoped routes that need company IDs. Deep links must not become authorization.
- **Options:**
  1. One bot username; menu button opens main Mini App at `WEB_BASE_URL`; inline `web_app` buttons; `startapp` grammar routed by a small parser; bot deep link `start=link_<token>` for linking.
  2. Separate Telegram-only URL/frontend entry.
  3. Only menu button with no deep links.
- **Recommendation:** Option 1. Publish authenticated entry points: BotFather main Mini App/menu button, inline keyboard `web_app` buttons in `/start`, `/help`, `/settings` and notifications, main Mini App/direct links (`t.me/<bot>?startapp=<payload>`), and linking deep link `t.me/<bot>?start=link_<token>`. Do not use reply keyboard `web_app` buttons for authenticated launch; missing or empty `initData` falls back to phone OTP. Allowlist `startapp` payloads: `store_<companyId>`, `product_<companyId>_<productId>`, `dealer_<companyId>`, `offer_<companyId>_<offerId>`; fallback `/select-company`; validate UUIDs; server authorization always enforced.
- **Rationale:** Works with existing routes, supports real dealer/store journeys and notifications, keeps one frontend and one auth path, avoids URL authorization leaks.
- **Consequences:** Requires `start_param` parser and route handling in web; bot username is public config; malformed/foreign deep links must fail safely; launch compatibility differences (empty `initData` on reply keyboard/inline mode) must be tested; entry point configuration is an operator action (BotFather/setChatMenuButton) outside this task.
- **Unresolved owner decisions:** Bot username/display name, support contact destination, whether dealer Mini App is included at launch, whether direct-link Mini App (`t.me/<bot>/<app>`) is needed, and who owns BotFather setup and token custody.

---

## 14. Security threat model

Threats are listed against the actual assets and trust boundaries of this design. Authorization remains the existing `AuthGuard` + `PermissionsGuard` + `PersistedAuthorizationProvider`; Telegram adds identity proof and transport surfaces.

| Threat | Attack path / example | Impact | Controls in this design | Residual / open |
|---|---|---|---|---|
| Spoofed Telegram identity | Client supplies `telegramId` or `userId` in body, or reads/altered `initDataUnsafe` | Impersonate another XDealer user | Server verifies raw `initData` HMAC with bot token; bot uses webhook `from.id`; client identity fields ignored | Bot token compromise remains highest-impact risk; rotation runbook required |
| Forged/expired Mini App data | Tampered `hash`, wrong bot token, old `auth_date`, malformed/duplicate fields | Unauthorized session | Constant-time HMAC compare, strict parsing, max age 300 s and 60 s future skew, uniform `401 TELEGRAM_INVALID_INIT_DATA` | Freshness/skew values are proposals; bot token must stay backend-only |
| `initData` replay / canonicalization bypass | Captured `initData` resent within freshness, or query parameters reordered/re-encoded so `sha256(raw input)` differs while HMAC stays valid; duplicate keys create ambiguous canonicalization | Duplicate session issuance / replay | Reject duplicate keys/malformed input; verify HMAC over sorted canonical `data_check_string` first; fingerprint only canonical verified content with purpose (`session`/`link`); atomic composite PK `(purpose, fingerprint)` with bounded TTL; raw never stored | Requires approved table/migration (`DB-001`); in-memory store is insufficient across instances/restarts |
| Raw `initData` or secret leakage | Logging request bodies, URLs, errors, analytics, or unredacted logs | Leak PII and authentication material | Body-only transport, no URL/query, no persistence, no logging; dedicated `initData`/`tgWebAppData` redaction + tests (must be ported from unmerged work to baseline) | `origin/main` currently lacks dedicated `initData` redaction; fail-closed logger exists |
| Webhook spoofing | Attacker posts fake Update to the public webhook path | Fake commands/links, resource abuse | Mandatory constant-time `X-Telegram-Bot-Api-Secret-Token` check; missing/wrong → `401` no processing; stable path without secret; body size cap | Secret rotation runbook and monitoring required |
| Webhook secret in URL / access logs | Old draft pattern placed secret in path | Secret leak via Nginx/proxy logs | Secret only in header; no path/query secret | Reconcile old `TELEGRAM_ARCHITECTURE.md`/`TELEGRAM.md` before implementation |
| Duplicate or out-of-order updates | Telegram retries, redelivery, at-least-once behavior; duplicate arrives while first handler is processing | Duplicate messages/state or wrong order effects | Durable `update_id` row with lease; authenticated duplicate of a durably accepted row returns 200; stale lease reclaim; owner-fenced finalize; state-based idempotent handlers; no ordering assumptions; bounded retries | External bot reply can duplicate after crash-after-send; not exactly-once message delivery |
| Link challenge brute force/replay/tampering | Guessing token, reusing consumed deep link, modifying token | Link attacker's XDealer account to victim Telegram or vice versa | 256-bit random token, SHA-256 hash storage, 10-min TTL, atomic single-use consume, authenticated creator binding, Telegram ID from verified webhook/`initData` | User must initiate from an authenticated session; support policy for conflicts unresolved |
| Account-linking CSRF/confusion | Cross-site request creates challenge, or victim opens attacker's link | Wrong account linked | Challenge creation requires Bearer-authenticated API call (existing transport); token bound to requester `user_id`; explicit unlink before replacement; conflict refusal | If cookie transport is introduced later, CSRF protection must cover link/unlink endpoints |
| Telegram ID bound to another user | Attacker or user tries to link a Telegram account already linked to someone else | Account enumeration / denial | Unique `users.telegram_id`; `409 TELEGRAM_ALREADY_LINKED`/generic bot conflict; no auto-transfer or merge | Manual support verification policy is an owner decision |
| Privilege escalation via Telegram | Store user expects dealer/admin rights after linking, or bot command tries role changes | Cross-role access | Bot is an adapter; no role/membership/grant writes in Telegram flows; existing permission guards and company membership stay authoritative; Telegram link grants nothing | None beyond existing open authorization owner decisions (`SEC-006`) |
| Cross-company data leak / IDOR via deep links | Crafted `start_param` points to another company's offer/company | Unauthorized data access | Deep link is navigation only; API enforces membership, permissions, ownership, store region and public eligibility; invalid payloads fall back safely | Must be covered by tests in Phases 4/6 |
| Session theft / long-lived compromise | Stolen access/refresh tokens | Account access | 900 s Ed25519 access token, rotating refresh with reuse detection, persisted session check, memory-only browser storage in MVP | Memory-only reload UX issue; no per-request JTI denylist (existing accepted design) |
| Unlink/replacement leaves old Telegram sessions alive | Ex-linked Telegram continues using an issued session | Unauthorized access after unlink | Unlink transaction revokes all `auth_method='telegram'` sessions and refresh tokens; guard checks revocation immediately | Implement Telegram-only revocation method in `AuthModule`; test concurrency |
| Bot token compromise | Leaked token allows Bot API control and forged `initData` | High: impersonation/notification abuse | Backend-only secret, never in JS/logs/Git, startup validation, BotFather revoke/rotate, revoke Telegram sessions after rotation, monitor rejects | Alert channel open (`O-2`/`INF-004`); rotation drill required |
| Notification spam/phishing | Too many messages, wrong recipient, suspicious links | User distrust, report/block | Explicit opt-in after `/start`, linked+started+not-blocked eligibility, dedupe key, pacing, minimal templates, safe deep links, no marketing | Recipient/content/reporting policy owner decision |
| Notification PII disclosure | Message includes store phone/name or dealer pricing intended only in app | Privacy breach | Minimal message content; no store PII by default; payload validated; no raw payload in logs; recipient-only chat | Owner must approve any content change |
| Rate-limit / abuse bypass | Flood `/telegram/session`, challenge creation, bot commands; spoof `X-Forwarded-For` | DoS, OTP/session cost, abuse | Approved auth limits/fail-closed (`ODR-R03/R04`), trusted-proxy measurement (`ODR-R06`), bot reply throttle, body caps, edge protection | Per-IP limiter not usable in production until `ODR-R06` closes; webhook rate-limit policy open |
| Database outage/side-effect split | Webhook/business writes fail mid-flow; notification intent vs contact event | Lost/phantom notifications or inconsistent state | Notification intent in same transaction as business write; durable claim; fail-closed 5xx where retry is safe; no partial side effects | Worker/poller and cleanup must be verified under concurrency |
| Log redaction failure | Redactor throws or misses new field | Secret leakage | Existing fail-closed logger to `[REDACTION_FAILED]`; key-name and free-text scrubbing; add initData-specific rules/tests | Must port/merge unmerged redaction work to implementation baseline |
| Telegram rate limits / blocked bot | 429 flood control, `403` blocked, chat not found | Missed notifications | Pacing (<=1 msg/s per chat, <=30 msg/s overall free tier), respect `retry_after`, permanent failure state, mark chat unreachable, no paid broadcasts | Ambiguous send outcome policy (at-most-once vs at-least-once) needs owner choice |
| WebView attack surface | Malicious/compromised WebView or page script reads JS memory | Token/initData exposure | No tokens in persistent storage; `initData` used once; CSP/security headers for web (existing `SECURITY_ARCHITECTURE` proposal); avoid injecting untrusted HTML into bot | CSP/frame-ancestors policy for Telegram WebView needs implementation review; `initDataUnsafe` is never used |
| Unsupported/group updates | Bot added to a group receives group traffic | Privacy exposure / noise | MVP processes only private chat `message`/`callback_query`; `allowed_updates` limited; non-private ignored | Re-evaluate if group features are ever requested |
| Old Telegram draft contradictions | Implementer follows grammY/secret-path/broad-notification notes | Insecure or unimplemented behavior | This V1 doc records deviations; phase 0 reconciliation task; explicit non-goals | Existing docs remain unchanged until separate task |
| Reply keyboard launch has empty `initData` | User opens Mini App from reply keyboard, `initData` empty, client assumes Telegram identity or blocks login | Auth bypass or lockout | Official launch compatibility table (§10.4); empty/missing never authenticates; safe OTP fallback; reply keyboard not used for authenticated launch | Must be covered in web tests and manual Telegram checks |
| External message delivery ambiguity | Timeout or crash after Bot API accepted message | Duplicate reply or lost notification | DB transitions at most once per idempotency key; interactive replies at-least-once with duplicate risk; notifications at-most-once with `unknown` terminal state; no exactly-once message claim (§9.4) | Owner confirms trade-off (ODT-16) |

## 15. Failure scenarios

| Failure | Expected behavior | Protection / note |
|---|---|---|
| `initData` missing/empty in WebView | Normal web behavior (login), not authenticated by Telegram. | Never treat absence as auth. |
| `initData` tampered or wrong bot token | `401 TELEGRAM_INVALID_INIT_DATA`; Mini App shows reopen-from-Telegram message. | Constant-time HMAC compare; uniform error. |
| `initData` expired (`auth_date` old/future beyond skew) | Same `401`; no session. | Trusted clock; 300 s / 60 s skew proposal. |
| `initData` replayed within window (same or reordered parameters) | Same `401`; no session or link. | Canonical fingerprint, purpose key, atomic composite PK, TTL 600 s. |
| Mini App page reload | Memory session lost; same `initData` has already claimed its `session` marker and is rejected as replay; user sees reopen message. | Documented MVP limitation; no replay weakening; BFF/cookie decision needed for better UX. |
| Mini App opens for unlinked Telegram user | `409 TELEGRAM_LINK_REQUIRED`; no replay marker claimed; show existing OTP login. After OTP, authenticated link claims purpose `link`; then `/session` may claim purpose `session` once with same fresh data. If expired, reopen or use challenge link. | Purpose separation preserves one successful auth per `initData` (§6.4.1). |
| Mini App launched with missing/empty `initData` (including reply keyboard/inline mode) | Normal web behavior; existing phone OTP login; no Telegram session. | Empty/missing never authenticates; launch compatibility §10.4. |
| Link challenge expired/used/unknown | Generic localized bot message; no link. | Hash lookup, atomic consume, TTL, single-use. |
| Telegram account already linked to another XDealer user | `409 TELEGRAM_ALREADY_LINKED`/bot conflict message; no transfer. | Unique `users.telegram_id`; no account enumeration. |
| Linking Telegram already linked to same user | Idempotent success if challenge valid; otherwise generic invalid. | Prevent duplicate rows. |
| User blocked/deleted during flow | Session issuance rejected; existing guard rejects later requests. | Active user check. |
| Unlink then old Telegram opens Mini App | `409 TELEGRAM_LINK_REQUIRED`; old sessions revoked. | Transactional unlink + session revocation. |
| Bot token leaked | Attacker could forge `initData`; risk of impersonation. | Backend-only secret, rotate/revoke in BotFather, revoke Telegram sessions, monitor rejects, redaction. |
| Webhook wrong/missing secret | `401`, no processing, no detail. | Constant-time header compare; edge protection. |
| Webhook duplicate `update_id` | `200`, no duplicate side effects. | Durable unique claim. |
| Webhook out-of-order updates | No order assumptions; handlers state-based/idempotent. | `update_id` claim; no per-update ordering dependency. |
| Webhook processing slow/crash | Webhook acknowledgement occurs after durable acceptance, independently of worker completion; Telegram retries acceptance only on acceptance failure; expired processing lease reclaimed with attempt increment; terminal failed after cap. | Lease/fencing state machine (§9.3), attempt cap, safe logs. |
| Duplicate update arrives while first still processing | `200`; no second handler; the poller continues processing the accepted row. | Authenticated duplicate of a durably accepted row. |
| Crash after Telegram bot reply but before finalize | Retry can send duplicate bot reply; DB state transitions still at most once per idempotency key. | At-least-once interactive replies; atomic DB transitions (§9.4). |
| Telegram Bot API ambiguous transport failure on send (timeout, connection reset, 5xx) | Delivery marked terminal `unknown`; not reclaimed for automatic resend. | Definite pre-acceptance failures such as 429 with `retry_after`, DNS failure or connection refused may retry with backoff. |
| Telegram 429 (flood control) | Respect `parameters.retry_after`; schedule next attempt. | Pacing per chat; no broadcast bursts. |
| User blocked bot or deleted chat | Mark delivery permanently undeliverable; mark chat unreachable; stop future sends until `/start` re-enables. | `403`/chat-not-found handling. |
| Notification recipient unlinked/not started/opted out | Delivery skipped/not eligible; no Telegram call. | Eligibility check at send time, not only at intent time. |
| Duplicate notification intent (retry/domain double call) | Unique dedupe key prevents duplicate notification/delivery rows. | DB uniqueness. |
| Worker crash, timeout or expired sending lease after Telegram send attempt before DB mark | Delivery becomes terminal `unknown`; not reclaimed for automatic resend; one notification may be lost, no duplicate spam. | Chosen at-most-once notification trade-off, leased `sending` state, notification intent remains; owner confirms ODT-16. |
| Deep link points to foreign company/offer | API returns 403/404; UI shows access-denied. | Server-side authorization; never trust `start_param`. |
| Unsupported update type or group message | Ignored/not processed; 200 for unsupported to avoid retries; non-private messages dropped. | `allowed_updates`; chat type check. |
| Rate limit exceeded on `/telegram/session` or link endpoints | `429 RATE_LIMITED` with `Retry-After`; fail-closed for auth surfaces. | Limiter implementation + trusted proxy prerequisite (`ODR-R06`). |
| Trusted proxy not configured in production | `req.ip` may be proxy IP; IP rate limits unreliable. | Existing NO-GO; do not bypass; single-instance identity limits still apply where possible. |
| Database unavailable | Webhook cannot claim update; return 5xx so Telegram retries; session exchange fails 503; readiness fails. | Fail-closed; no partial side effects. |
| Log redaction failure | Payload withheld (`[REDACTION_FAILED]`); no raw secret logged. | Existing fail-closed logger; add initData-specific rules/tests. |
| Bot command abuse/spam | Throttle per chat; ignore unsupported commands; no business data in replies. | Rate limits; static responses; no auto-account creation. |

---

## 16. Testing architecture

No tests are added in this task. The implementation phases must add:

### 16.1 API unit tests (Vitest, existing patterns)

- `initData` verification: valid signature; tampered field; wrong token; missing/duplicate `hash`; duplicate parameter keys; malformed percent-encoding; invalid `user` JSON; oversized payload; `auth_date` missing/non-integer/expired/future beyond skew; boundary values; parse only after HMAC; constant-time comparison path.
- Canonical replay fingerprint: reordered query parameters and alternate raw encodings of the same signed field set produce the same fingerprint and are rejected as replay; different purpose produces a different key; raw input is never persisted or logged; `session` and `link` claims are independent but one-time each.
- Replay store: first claim accepted, second rejected, expiry cleanup, concurrent claims (PG test); unlinked `/telegram/session` `409` claims nothing; successful session claims `session` before issuance; link claims `link` inside link transaction; issuance failure leaves marker consumed.
- Linking flow: after OTP, `POST /users/me/telegram/link` claims `link` and links; post-link `/telegram/session` with same fresh data claims `session` and succeeds once; second `/telegram/session` rejected; expired data gives 401; link response does not issue tokens; old OTP session remains valid.
- Link challenge: creation hashes token; TTL; atomic single-use; concurrent consume has exactly one winner; conflict with other user's `telegram_id`; same-user replacement rejection; blocked/deleted user rejection; no raw token in logs.
- Telegram session exchange: linked user gets normal token envelope with `authMethod='telegram'`; unlinked gets `409 TELEGRAM_LINK_REQUIRED`; blocked user rejected; replay rejected; response headers `no-store`; no role/permission changes in DB.
- Unlink: clears `telegram_id`, revokes only `auth_method='telegram'` sessions and their refresh tokens in one transaction, leaves OTP sessions valid; idempotent behavior; foreign ownership impossible.
- Webhook/inbox: missing/wrong secret rejected constant-time; valid secret accepted; malformed JSON rejected; unsupported type ignored; authenticated duplicate `update_id` returns 200 no-op for every durably accepted status; expired processing lease reclaimed atomically; stale worker finalize affects zero rows; attempt cap produces terminal `failed` (poller-internal); crash before finalize converges; non-private chat ignored; body size limit; safe log output contains no raw update/token/initData.
- Bot handlers: `/start` welcome, `/help`, `/settings`, language switch, link payload handling, conflict messages, callback query answers, idempotent replay.
- Notifications: intent creation in same transaction as contact/moderation; dedupe key; eligibility checks (linked, started, opted in, not blocked); template rendering in `uz-Latn` and `ru` with no missing keys; retry/backoff/`retry_after` handling; permanent failures; expired sending lease becomes terminal `unknown` without automatic resend; payload privacy (no store phone/name unless approved).

### 16.2 PostgreSQL integration tests (existing `test:pg` harness with disposable DB)

- Unique constraints and partial indexes for challenges, replay markers `(purpose, fingerprint)`, update markers `(update_id)`, preferences, notifications/deliveries.
- Atomic challenge consumption under concurrency; atomic replay claims for `session` and `link`; inbox lease claim/reclaim with `FOR UPDATE SKIP LOCKED` or equivalent, duplicate in-flight, stale lease recovery, owner-fenced finalize, attempt cap, terminal failed; outbox lease/sending/unknown/retry state transitions; revocation transaction isolation; cleanup job bounded behavior.
- Remember: CI applies the committed migrations (`prisma migrate deploy` + `prisma migrate status`) to the disposable PostgreSQL service; production schema changes remain blocked by Database Freeze and target preflight.

### 16.3 Web tests (Vitest + Testing Library + Playwright mocked/integration)

- Telegram bootstrap: absent `Telegram.WebApp` or empty `initData` → normal web OTP login; present raw `initData` → exactly one `/telegram/session` call; unlinked 409 → OTP → explicit link → one post-link `/telegram/session`; 401 reopen state; never reads/sends `initDataUnsafe`; session established in memory; no token in storage/URL.
- `start_param` parser: valid payloads, malformed, foreign UUIDs, fallback; no route injection.
- Theme/viewport adapter: applies `themeParams` with fallback, handles missing params, BackButton visibility by route, safe-area CSS.
- Existing store search/compare/contact and dealer offer screens still pass in normal and Mini App modes.
- Playwright mocked Telegram launch with an injected fake `window.Telegram.WebApp` and mocked `/telegram/session`; a security test against a real/disposable API for invalid/expired/replayed `initData` (API tests cover cryptography; browser test covers integration and UI states).

### 16.4 Integration / E2E and security tests

- Disposable API + PostgreSQL + seeded users/companies/offers + a fake Bot API HTTP stub (proposal; used only in tests, never real Telegram).
- Full journey tests: bot `/start`; challenge link via simulated webhook; linked Mini App session; unlinked Mini App OTP + link + post-link session (Journey 3a); store search/offer/contact; notification creation/delivery to stub and `unknown` ambiguous-send path; dealer deep link; unlink revocation; conflict paths; reordered `initData` replay.
- Security tests: invalid webhook secrets, HTTP method/content-type/size, duplicate update flood including in-flight duplicate and stale lease, `initData` tampering/reordered-parameter replay from multiple processes, purpose separation, empty-`initData` launch fallback, cross-company access after Telegram login (403/404), no privilege escalation (store user cannot call dealer/admin endpoints after linking), logs scan for raw `initData`/token/secret, rate limit 429 + `Retry-After`, unlink reveals no further session use.
- Existing suites must stay green; `initData` redaction tests must be ported/merged from the unmerged production-readiness work if that is the chosen baseline.

### 16.5 Test environment constraints

- No real bot token, real webhook registration, live Telegram calls, production database, or DevSMS in tests.
- Bot API calls are mocked or pointed at a local stub via a test-only base URL configuration; production base URL is fixed HTTPS `api.telegram.org`.
- Rate-limit tests use the existing approved policy and must not claim distributed behavior.

---

## 17. Operational requirements

### 17.1 Secrets and configuration

- `TELEGRAM_BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET_TOKEN` are backend secrets in the protected runtime environment/secret store; never in Git, frontend bundles, logs, docs, URL paths or query strings. `.env.example` remains placeholders only.
- Startup validation must fail closed if Telegram is enabled but token/secret/username are missing or malformed; errors name keys only, never values (existing config pattern).
- Rotation runbooks (bot token, webhook secret) are required before pilot; bot token rotation also revokes Telegram sessions. BotFather token creation and webhook registration are operator actions, explicitly outside this task.
- `WEB_BASE_URL` must be the HTTPS public origin reachable inside Telegram; the Mini App URL is derived from it.

### 17.2 Deployment

- No new container in the MVP recommendation: existing `api`, `web`, `nginx`. The webhook uses the existing `/api/` Nginx route to `api:4000`.
- Nginx must pass the `X-Telegram-Bot-Api-Secret-Token` header unchanged and must not log it. Ensure no generic per-IP application/edge limit blocks Telegram retries on the webhook path; follow the existing trusted-proxy rules (`X-Forwarded-For` overwritten by Nginx; API trusts only `TRUSTED_PROXY_CIDRS`). Do not add `trust proxy = true`.
- Webhook body size limit should be set explicitly (proposal 64 KiB) in addition to Nginx `client_max_body_size`.
- Graceful shutdown (`app.enableShutdownHooks`) must stop the Telegram/inbox and notification pollers cleanly and finish or release in-flight work; container stop behavior must remain clean.
- Health/readiness stays database-only (`GET /api/v1/health`, `GET /health/ready`); Telegram Bot API is not a readiness dependency. Do not make readiness fail when Telegram is down.
- Production readiness gates from the remediation roadmap still apply; this feature does not waive `SEC-001`, `SEC-002`, `SEC-003`, `DB-001`, `INF-001`, `INF-003`, `INF-004`.

### 17.3 Database and retention

- New tables need owner approval, migration review and a clean migration drill (blocked by `DB-001`). Schema is currently not frozen.
- Cleanup jobs: expired replay markers, expired/consumed challenges, old update markers, old delivery records, stale chat rows. Jobs must be bounded, lock-safe and idempotent; can run as a CLI/periodic task (existing `cli/cleanup-otp.ts` pattern) or poller maintenance. Stale `processing` update rows must never be silently deleted before lease/attempt recovery or terminal failure is recorded.
- Backups/restore must include new tables; retention periods require owner/legal confirmation (Q-06).

### 17.4 Observability

- Counters/metrics (to be selected; alert channel is open `O-2` and monitoring is `INF-004` OPEN): webhook requests by status, secret rejections, duplicate updates, update processing failures/retries, challenge outcomes, session exchange outcomes, replay rejects, notification pending/sent/retry/failed-permanent, Telegram 429/403 counts, poller lag.
- No raw payload, no secrets, no `initData`, no phone numbers, no message text in logs/metrics labels. Use safe enumerated reason codes and request IDs.
- Webhook health verification: operator uses `getWebhookInfo` after `setWebhook` in staging; failures appear in logs/metrics and must not be silently ignored.

### 17.5 Rate limiting and abuse operations

- Implement `/telegram/session` and linking limits according to approved policy; auth surfaces fail closed (`ODR-R03`). Per-IP enforcement is gated by trusted-proxy readiness (`ODR-R06`); the pilot remains single-instance (`ODR-R01`). Distributed limiter is required before multi-instance (`ODR-R02`).
- Webhook rate-limit policy and edge exception are `[UNRESOLVED]`; do not add a blanket `/api/` edge limit that breaks Telegram retries.
- Bot reply throttling and Telegram broadcast pacing (conservative <=1 msg/s per chat design rule, <=30 msg/s overall default free tier verified in Bot API docs) are required for notifications; no paid broadcasts.

### 17.6 Support and privacy

- Support contact destination (operator/Telegram handle/email) is an owner input; `/help` must not invent a ticketing system.
- Telegram message content must be minimal and avoid store personal data; notification privacy rules need owner confirmation. Users must be able to opt out and unlink; `/settings` explains what is stored and links to unlink.
- Privacy notice/consent copy for Telegram linking is required before collecting Telegram IDs in production; legal review is open (`Q-06`).

---

## 18. Open items summary

The architecture is implementation-ready at the design level, but these items must close before the dependent phases:

1. Activate or keep deferring the Mini App (`ADR-004` status, MVP scope documents).
2. Approve ADR-1…ADR-7 or change decisions.
3. Approve schema proposal and migration path (`DB-001`) and retention values (`Q-06`).
4. Decide notification recipient rules and message privacy/content per event.
5. Decide notification worker model (in-process poller for pilot vs separate worker) and whether the Telegram module stays in `apps/api`.
6. Decide browser session transport for Mini App reload behavior (`SEC-007`/`FE-001`) — memory-only with reopen UX vs same-origin BFF cookies.
7. Close webhook rate-limit policy and trusted-proxy measurement (`ODR-R06`), and implement `/telegram/session` limiter.
8. Confirm `requestContact`/Telegram phone sharing remains out of scope (Q-04 default SMS only).
9. Confirm bot username, BotFather ownership, token custody, secret rotation procedure and support contact.
10. Approve `initData` redaction work (port the unmerged branch rules/tests) and Telegram audit event names/payloads.
11. Choose bot library/dependency or no-library HTTP client; grammY is not installed and adding it requires approval.
12. Confirm the external delivery trade-off (ODT-16): interactive replies at-least-once with rare duplicate replies; notifications at-most-once with terminal `unknown` on ambiguous send and possible missed message.

See `docs/planning/TELEGRAM_BOT_MVP_ROADMAP_V1.md` for phases, dependencies, acceptance criteria, risks and the owner decision table.

---

## 19. Document result

- This document is a proposal. It does not implement any Telegram feature and does not change existing authentication, authorization, schema, configuration, deployment, PR #1, or the production-readiness branch.
- No bot was created, no token was generated, no webhook was registered, no database was changed, and no production system was accessed.
