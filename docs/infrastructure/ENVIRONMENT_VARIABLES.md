# Environment Variables

`.env` is never committed; `.env.example` contains keys with placeholder values `[FROM_TZ §20]`. All environments
(local, staging, production) have separate values, and every secret differs between staging and production.

## 0. Status of a key

Every key in this document has one status.

| Status | Meaning |
|---|---|
| **Implemented** | The API reads and validates the key at startup. `apps/api/src/config/env.ts` is the source of truth. A missing required key or a bad value stops startup before the port is bound. |
| **Reserved** | The key is planned for a feature that is not built yet. No code reads it today. Startup ignores it and never requires it. |
| **Not configured** | The key is named in planning text only. It is not in the runtime schema and not in `.env.example`. Do not assume it exists. |
| **Container-only** | Docker Compose reads the key for the local PostgreSQL container or a future container. The API schema does not declare it, and the API does not require it. |

The runtime schema has 11 keys: `NODE_ENV`, `HOST`, `PORT`, `API_BASE_URL`, `WEB_BASE_URL`, `CORS_ORIGINS`,
`COMPANY_LOGO_ALLOWED_HOSTS`, `DATABASE_URL`, `SHADOW_DATABASE_URL`, `DATABASE_POOL_SIZE`, `LOG_LEVEL`. Every other
API key below is **Reserved**.
A reserved key joins the schema only in the task that implements its feature. Until then the API does not read
it, does not validate it and does not require it. Container-only keys are listed separately in §1.

The API does not load `.env` by itself. Pass the file to the process, for example
`node --env-file=.env dist/main.js`, or export the keys in the shell before the start command. A key that the
schema does not declare is ignored, so `PATH`, `CI` and shell variables never fail startup.

## 1. Backend (`apps/api`)

### Core — implemented

`HOST` is the interface address the API binds (`app.listen(config.port, config.host)`). The value must be an
IPv4 or IPv6 literal, not a hostname. The default is `127.0.0.1`, so a local run accepts connections from the
same machine only. A container deployment must set `HOST=0.0.0.0` explicitly, because Nginx in another
container reaches the API through the container network and not through the container loopback interface. The
default never changes to `0.0.0.0` on its own. Validation runs before the server listens; an invalid address
stops startup. An empty `HOST` is an error and does not fall back to the default.

| Key | Example | Required | Default | Rule |
|---|---|---|---|---|
| `NODE_ENV` | `production` | yes | none | `development`, `test` or `production` |
| `HOST` | `127.0.0.1` | no | `127.0.0.1` | IPv4 or IPv6 literal; a hostname is rejected |
| `PORT` | `4000` | yes | none | plain integer from 1 to 65535 |
| `API_BASE_URL` | `https://api.xdealer.uz` | yes | none | absolute http(s) URL; no credentials, query or fragment; https in production |
| `WEB_BASE_URL` | `https://xdealer.uz` | yes | none | same rules as `API_BASE_URL` |
| `CORS_ORIGINS` | `https://xdealer.uz,https://staging.xdealer.uz` | yes | none | comma separated origins only; no `*`, no path; https in production |
| `LOG_LEVEL` | `info` | no | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent` |
| `COMPANY_LOGO_ALLOWED_HOSTS` | `cdn.example.test,media.example.test` | no | none (empty allowlist) | comma separated bare hostnames only; no wildcard, scheme, port, path or credentials; missing/empty means no approved hosts (fail closed); see [`COMPANY_LOGO_URL_POLICY.md`](../architecture/COMPANY_LOGO_URL_POLICY.md) |

Who uses each value today:

- `main.ts` uses `host` and `port` for `app.listen` and writes them once to the startup log line.
- `app.factory.ts` uses `corsOrigins` for the CORS allowlist and `isProduction` for HSTS.
- `logging/logger.ts` uses `logLevel` and `nodeEnv` (the logger `env` field).
- `API_BASE_URL` and `WEB_BASE_URL` are validated and held in the config. No code builds a link or a redirect
  from them yet.
- `isProduction` also adds two rules: https for `API_BASE_URL`, `WEB_BASE_URL` and every CORS origin, and no
  loopback host in `DATABASE_URL`.
- `companyLogoAllowedHosts` is the parsed allowlist for `ODR-ADMIN-13`. The API provider in `AppConfigModule`
  exposes it as the logo URL policy. An unset or empty value stays valid and permits no logo URL. An invalid value
  stops startup. This key is a non-secret configuration setting; no production hostname is configured here.

### Database — implemented

Startup validates the format only. No database client exists yet, so no connection is opened and no query runs.

| Key | Example | Required | Default | Rule |
|---|---|---|---|---|
| `DATABASE_URL` | `postgresql://user:pass@host:5432/xdealer?schema=public` | yes | none | absolute `postgresql:` or `postgres:` URL with a host and a database name; not a loopback host in production |
| `SHADOW_DATABASE_URL` | `postgresql://user:pass@host:5432/xdealer_shadow?schema=public` | no | none | same format; must differ from `DATABASE_URL`; reserved for later Prisma migration and not used until separate permission |
| `DATABASE_POOL_SIZE` | `10` | no | `10` | plain integer from 1 to 1000 |

### Local PostgreSQL container — container-only

Status: **Container-only**. These keys are read by Docker Compose. They are not in the API runtime schema and do not
change the 10-key runtime schema. Local values come from `.env`, which is the single local credential source and is
not committed.

| Key | Example | Required for Compose | Rule |
|---|---|---|---|
| `POSTGRES_PASSWORD` | `placeholder-password` | yes | Local database owner password; must equal the password in `DATABASE_URL` |
| `POSTGRES_USER` | `xdealer` | yes | Local database user; host API URL uses the same user |
| `POSTGRES_DB` | `xdealer` | yes | Main database name; shadow database is `xdealer_shadow` |

- Host API `DATABASE_URL` uses `127.0.0.1`; host API keeps `HOST=127.0.0.1`.
- Shadow database `xdealer_shadow` is created only by init SQL. It is not used until separate Prisma migration permission.
- A separate environment configuration for a future container API is reserved. It is not created now. That future configuration will use its own env file, `HOST=0.0.0.0` and database host `postgres`.

### Redis / queues — reserved

Status: **Reserved**. No code reads these keys and `.env.example` does not list them.

Redis/BullMQ is not required at bootstrap. Add these variables only if a workload decision selects Redis/BullMQ.
The durable background-processing mechanism for Excel imports must be selected before that feature is implemented.

| Key | Example | Required (if selected) |
|---|---|---|
| `REDIS_URL` | `redis://host:6379` | conditional |
| `QUEUE_PREFIX` | `xdealer` | no |

OTP and API rate limiting remain required. Production uses the durable PostgreSQL `otp_rate_limit_attempts`
table with a dedicated `OTP_RATE_LIMIT_HMAC_KEY`; in-memory limiting is development/test only.

### Trusted proxy — implemented (fail-closed)

Status: **Implemented.** Key `TRUSTED_PROXY_CIDRS` (aliases `TRUST_PROXY`, `TRUSTED_PROXIES`) is validated at startup.
Owner decision `ODR-R06` (approved 2026-12-13) and deployment decision ODR-D01 (2026-12-21) require the application to
trust only the exact trusted Nginx proxy IP/CIDR and prohibit a blanket `trust proxy = true`. The runtime uses an
explicit allowlist of IP/CIDR entries; trust is decided from the actual socket peer only. The list is required in
production and optional (fail-closed default: no trust) otherwise. IPv4-mapped IPv6 addresses are normalized before
use. Blanket `trust proxy = true` is never used.

The exact CIDR, Docker network address and hop count remain unresolved production inputs (ODR-R06). Local validation
measurements must not be copied into production configuration.

The production Compose file requires `TRUSTED_PROXY_CIDRS` at startup. It has no default and no placeholder value, so an unset value stops the API before it listens.

### Auth — reserved

Status: **Reserved**. No auth code exists yet, so startup does not read, validate or require these keys. A
missing JWT key does not stop the API today. The Required column states the rule for the task that implements
auth; it does not bind the current runtime.

| Key | Example | Required (at implementation) |
|---|---|---|
| `JWT_ACCESS_SECRET` | `__change__` | yes |
| `JWT_ACCESS_TTL` | `15m` | yes |
| `JWT_REFRESH_SECRET` | `__change__` | yes |
| `JWT_REFRESH_TTL` | `30d` | yes |
| `OTP_TTL_MINUTES` | `5` | yes |
| `OTP_MAX_ATTEMPTS` | `5` | yes |
| `OTP_RESEND_SECONDS` | `60` | yes |
| `OTP_RATE_LIMIT_HMAC_KEY` | `__32_byte_base64url__` | yes (production) |
| `OTP_RATE_LIMIT_HMAC_KEY_VERSION` | `1` | yes (production) |
| `OTP_DELIVERY_PROVIDER` | `devsms` | yes (production) |
| `DEVSMS_API_TOKEN` | `__token__` | yes (when provider is devsms) |
| `DEVSMS_SERVICE_NAME` | `XDealer` | yes (when provider is devsms) |
| `COOKIE_DOMAIN` | `.xdealer.uz` | yes |
| `COOKIE_SECURE` | `true` | yes |

### OTP delivery and rate limiting

Status: **Implemented**. These keys control OTP delivery and the durable OTP rate limiter.

| Key | Example | Required |
|---|---|---|
| `OTP_RATE_LIMIT_BACKEND` | `auto` | no; defaults to `auto` |
| `OTP_RATE_LIMIT_HMAC_KEY` | `__32_byte_base64url__` | yes in production; yes when backend resolves to PostgreSQL |
| `OTP_RATE_LIMIT_HMAC_KEY_VERSION` | `1` | yes in production; yes when backend resolves to PostgreSQL |
| `OTP_DELIVERY_PROVIDER` | `devsms` | yes in production |
| `DEVSMS_API_TOKEN` | `__token__` | yes when `OTP_DELIVERY_PROVIDER=devsms` |
| `DEVSMS_SERVICE_NAME` | `XDealer` | yes when `OTP_DELIVERY_PROVIDER=devsms` |

`OTP_RATE_LIMIT_BACKEND` accepts `auto`, `memory`, or `postgres`.
- `auto` uses PostgreSQL in production and in-memory storage otherwise.
- `memory` is for development and tests only. It is rejected when `NODE_ENV=production`.
- `postgres` always uses PostgreSQL. It requires `OTP_RATE_LIMIT_HMAC_KEY` and `OTP_RATE_LIMIT_HMAC_KEY_VERSION`.
- PostgreSQL is never replaced by memory when it is unavailable. Startup fails instead.

`OTP_DELIVERY_PROVIDER` accepts `disabled`, `devsms`, or `fake`.
- `disabled` is for development only. Production requires `devsms`.
- `devsms` sends SMS through DevSMS and requires `DEVSMS_API_TOKEN` and `DEVSMS_SERVICE_NAME`.
- `fake` is test-only. It records OTPs without sending SMS and is rejected in production.
- Invalid values fail validation before the API starts.

Never put real tokens, OTP secrets, or HMAC keys in documentation or source control.

### Storage — reserved

Status: **Reserved**. Upload features are not built. No code reads these keys, so a missing storage key cannot
fail startup. `.env.example` lists them as comments only.

S3-compatible is an interface recommendation, not an approved vendor; the storage vendor decision (O-3) remains open.
These keys are required only when upload features are enabled in a deployed environment. A missing storage key must not
fail startup while upload features are disabled. Core API readiness needs `DATABASE_URL` only; storage is a separate
dependency capability. When storage is unavailable, upload operations return `DEPENDENCY_UNAVAILABLE`. Local
development may use MinIO.

| Key | Example | Required (when uploads are enabled) |
|---|---|---|
| `S3_ENDPOINT` | `https://s3.example.com` | when upload features are enabled |
| `S3_REGION` | `us-east-1` | no |
| `S3_BUCKET_PUBLIC` | `xdealer-public` | when upload features are enabled |
| `S3_BUCKET_PRIVATE` | `xdealer-private` | when upload features are enabled |
| `S3_ACCESS_KEY_ID` | `__change__` | when upload features are enabled |
| `S3_SECRET_ACCESS_KEY` | `__change__` | when upload features are enabled |
| `S3_PUBLIC_BASE_URL` | `https://cdn.xdealer.uz` | when upload features are enabled |

### Telegram — reserved

Status: **Reserved**. No notification code exists. No key below is read at startup. `.env.example` lists the
first two keys as comments; `TELEGRAM_WEBHOOK_SECRET_TOKEN` and `TELEGRAM_INITDATA_MAX_AGE_SECONDS` are
planning text only (**Not configured**).

Telegram bot notifications are an MVP capability, independent of the optional/deferred Mini App. In a deployed
environment where Telegram notifications are enabled, the bot token is required. Local development may omit it
when notifications are disabled or safely mocked. A missing token must not fail unrelated startup when the
deployment configuration has notifications disabled. Mini App-specific credentials, if any, remain conditional
on that extension being approved.
| Key | Example | Required (when notifications are enabled) |
|---|---|---|
| `TELEGRAM_ENABLED` | `false` | no; enables Telegram webhook processing |
| `TELEGRAM_POLLER_ENABLED` | `false` | no; requires Telegram enabled and a reviewed transport |
| `TELEGRAM_BOT_TOKEN` | `__change__` | when Telegram notifications are enabled in the deployed environment |
| `TELEGRAM_WEBHOOK_SECRET` | `__change__` | if Telegram webhook is implemented |
| `TELEGRAM_LIVE_TRANSPORT_ENABLED` | `false` | no; live outbound transport remains disabled by default |
| `TELEGRAM_OWNER_USER_ID` | numeric owner id | required when live transport is enabled |
| `TELEGRAM_WEBHOOK_SECRET_TOKEN` | `__change__` | no |
| `TELEGRAM_INITDATA_MAX_AGE_SECONDS` | `300` | no |

### SMS — reserved

Status: **Reserved**. No SMS client exists and the provider is not selected (Q-04 stays open). Startup does not
read these keys. `.env.example` lists them as comments.

| Key | Example | Required (at implementation) |
|---|---|---|
| `SMS_PROVIDER` | `eskiz` | yes |
| `SMS_API_KEY` | `__change__` | yes |
| `SMS_SENDER_NAME` | `XDealer` | yes |
| `SMS_BASE_URL` | `https://notify.eskiz.uz` | no |

### Automated payment providers — reserved (manual subscription payment is MVP)

Status: **Reserved**. No payment client exists. `UZUM_MERCHANT_ID` and `UZUM_SECRET` are **Not configured**:
`.env.example` does not list them.

MVP dealer subscriptions may be confirmed manually by an admin. These provider credentials are only needed if
automated payment integration is later approved. Goods checkout/payment remains out of scope.
| Key | Example | Required (later) |
|---|---|---|
| `PAYME_MERCHANT_ID` | `__change__` | no |
| `PAYME_KEY` | `__change__` | no |
| `CLICK_SERVICE_ID` | `__change__` | no |
| `CLICK_MERCHANT_ID` | `__change__` | no |
| `CLICK_SECRET` | `__change__` | no |
| `UZUM_MERCHANT_ID` | `__change__` | no |
| `UZUM_SECRET` | `__change__` | no |

### Observability — mixed

`LOG_LEVEL` is **Implemented** and is listed in Core. `SENTRY_DSN` and `METRICS_ENABLED` are **Reserved**: no
Sentry client and no metrics endpoint exist, and `.env.example` does not list them.

| Key | Example | Required | Status |
|---|---|---|---|
| `SENTRY_DSN` | `https://...` | no | reserved |
| `LOG_LEVEL` | `info` | no; default `info` | implemented (Core) |
| `METRICS_ENABLED` | `true` | no | reserved |

## 2. Frontend (web) — reserved

Status: **Reserved**. `apps/web` does not read environment variables yet: it has no config module and no
`process.env` call. `.env.example` lists these keys as comments. A key that is not public must never use the
`NEXT_PUBLIC_` prefix.

Only public values with the `NEXT_PUBLIC_` prefix. The main Web application at `apps/web` includes store, dealer and
admin experiences. Mini App deep-link settings are optional/deferred.

| Key | Example | Required (at implementation) |
|---|---|---|
| `NEXT_PUBLIC_API_BASE_URL` | `https://api.xdealer.uz/api/v1` | yes |
| `NEXT_PUBLIC_TELEGRAM_BOT_USERNAME` | `xdealer_bot` | optional Mini App integration |
| `NEXT_PUBLIC_DEFAULT_LOCALE` | `uz-Latn` | yes |
| `NEXT_PUBLIC_MAP_PROVIDER` | `2gis` | yes |
| `NEXT_PUBLIC_MAP_API_KEY` | `__public__` | yes |
| `NEXT_PUBLIC_SENTRY_DSN` | `https://...` | no |

## 3. Rules

1. No secret may use a `NEXT_PUBLIC_` prefix.
2. `.env.example` lists every implemented key with a placeholder value and repeats every reserved key as a
   comment. A key named here but missing from `.env.example` is planning text only.
3. A missing or malformed **implemented** required key stops startup. A reserved key never stops startup.
4. Staging and production secrets differ.
5. Secrets are rotated on exposure.
6. No secrets in logs or error responses.

## 4. Validation at boot

- The schema is plain TypeScript in `apps/api/src/config/env.ts`. No validation library (for example zod or
  joi) is used and no dependency is added for it.
- `loadConfig(process.env)` runs in `main.ts` before `createApplication` and before `app.listen`. Fail fast:
  one error lists every failed key.
- The error text names the key and the static rule only. A value never appears, so a password inside
  `DATABASE_URL` cannot reach the log.
- An optional key that is set but empty is an error, not a fallback to the default.
- An undeclared key is ignored and never logged.
- The validated result is stored once. `AppConfigModule` injects it and never re-reads `process.env`.

## 5. Local defaults

Local `.env` is the single credential source for the local PostgreSQL container and the host API. The current
development environment runs only PostgreSQL in Docker on `127.0.0.1:5432`; MinIO, Redis and Nginx are not part of it.
API and Web run on the Ubuntu host. Never reuse local keys in production. Keep `HOST=127.0.0.1` for a run on the host
machine. Use `HOST=0.0.0.0` only inside a container, where the address is reachable from the container network.
A separate future container API environment configuration is not created now.

## 6. `.env.example` sample

The real template is `.env.example` in the repository root. The eleven implemented API keys are active. The three
`POSTGRES_*` keys are container-only and are read by Docker Compose, not by the API schema:

```dotenv
NODE_ENV=development
HOST=127.0.0.1
PORT=4000
API_BASE_URL=http://localhost:4000
WEB_BASE_URL=http://localhost:3000
CORS_ORIGINS=http://localhost:3000
# COMPANY_LOGO_ALLOWED_HOSTS=cdn.example.test
LOG_LEVEL=info

POSTGRES_PASSWORD=placeholder-password
POSTGRES_USER=xdealer
POSTGRES_DB=xdealer

DATABASE_URL=postgresql://xdealer:placeholder-password@127.0.0.1:5432/xdealer?schema=public
# SHADOW_DATABASE_URL=postgresql://xdealer:placeholder-password@127.0.0.1:5432/xdealer_shadow?schema=public
DATABASE_POOL_SIZE=10
```

`POSTGRES_PASSWORD` must equal the password in `DATABASE_URL`. `SHADOW_DATABASE_URL` and `DATABASE_POOL_SIZE` are
optional; the shadow URL stays commented until separate Prisma migration permission. `.env.example` repeats the
reserved keys (auth, storage, Telegram, SMS, payments, web) as comments, so the API ignores them until their task adds
them to the schema. Never point the shadow database at the migration target.',
