# Environment Variables

`.env` is never committed; `.env.example` contains keys with placeholder values `[FROM_TZ §20]`. All environments
(local, staging, production) have separate values, and every secret differs between staging and production.

## 1. Backend (server)

### Core
| Key | Example | Required |
|---|---|---|
| `NODE_ENV` | `production` | yes |
| `PORT` | `4000` | yes |
| `API_BASE_URL` | `https://api.xdealer.uz` | yes |
| `WEB_BASE_URL` | `https://xdealer.uz` | yes |
| `CORS_ORIGINS` | `https://xdealer.uz,https://staging.xdealer.uz` | yes |

### Database
| Key | Example | Required |
|---|---|---|
| `DATABASE_URL` | `postgresql://user:pass@host:5432/xdealer?schema=public` | yes |
| `DATABASE_POOL_SIZE` | `10` | no |

### Redis / queues
| Key | Example | Required |
|---|---|---|
| `REDIS_URL` | `redis://host:6379` | yes |
| `QUEUE_PREFIX` | `xdealer` | no |

### Auth
| Key | Example | Required |
|---|---|---|
| `JWT_ACCESS_SECRET` | `__change__` | yes |
| `JWT_ACCESS_TTL` | `15m` | yes |
| `JWT_REFRESH_SECRET` | `__change__` | yes |
| `JWT_REFRESH_TTL` | `30d` | yes |
| `OTP_TTL_MINUTES` | `5` | yes |
| `OTP_MAX_ATTEMPTS` | `5` | yes |
| `OTP_RESEND_SECONDS` | `60` | yes |
| `COOKIE_DOMAIN` | `.xdealer.uz` | yes |
| `COOKIE_SECURE` | `true` | yes |

### Storage
| Key | Example | Required |
|---|---|---|
| `S3_ENDPOINT` | `https://s3.example.com` | yes |
| `S3_REGION` | `us-east-1` | no |
| `S3_BUCKET_PUBLIC` | `xdealer-public` | yes |
| `S3_BUCKET_PRIVATE` | `xdealer-private` | yes |
| `S3_ACCESS_KEY_ID` | `__change__` | yes |
| `S3_SECRET_ACCESS_KEY` | `__change__` | yes |
| `S3_PUBLIC_BASE_URL` | `https://cdn.xdealer.uz` | yes |

### Telegram
| Key | Example | Required |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | `__change__` | yes |
| `TELEGRAM_WEBHOOK_SECRET` | `__change__` | yes |
| `TELEGRAM_WEBHOOK_SECRET_TOKEN` | `__change__` | no |
| `TELEGRAM_INITDATA_MAX_AGE_SECONDS` | `300` | no |

### SMS
| Key | Example | Required |
|---|---|---|
| `SMS_PROVIDER` | `eskiz` | yes |
| `SMS_API_KEY` | `__change__` | yes |
| `SMS_SENDER_NAME` | `XDealer` | yes |
| `SMS_BASE_URL` | `https://notify.eskiz.uz` | no |

### Payments (phase 2)
| Key | Example | Required |
|---|---|---|
| `PAYME_MERCHANT_ID` | `__change__` | no |
| `PAYME_KEY` | `__change__` | no |
| `CLICK_SERVICE_ID` | `__change__` | no |
| `CLICK_MERCHANT_ID` | `__change__` | no |
| `CLICK_SECRET` | `__change__` | no |
| `UZUM_MERCHANT_ID` | `__change__` | no |
| `UZUM_SECRET` | `__change__` | no |

### Observability
| Key | Example | Required |
|---|---|---|
| `SENTRY_DSN` | `https://...` | no |
| `LOG_LEVEL` | `info` | yes |
| `METRICS_ENABLED` | `true` | no |

## 2. Frontend (web)

Only public values with the `NEXT_PUBLIC_` prefix.

| Key | Example | Required |
|---|---|---|
| `NEXT_PUBLIC_API_BASE_URL` | `https://api.xdealer.uz/api/v1` | yes |
| `NEXT_PUBLIC_TELEGRAM_BOT_USERNAME` | `xdealer_bot` | yes |
| `NEXT_PUBLIC_DEFAULT_LOCALE` | `uz-Latn` | yes |
| `NEXT_PUBLIC_MAP_PROVIDER` | `2gis` | yes |
| `NEXT_PUBLIC_MAP_API_KEY` | `__public__` | yes |
| `NEXT_PUBLIC_SENTRY_DSN` | `https://...` | no |

## 3. Rules

1. No secret may use a `NEXT_PUBLIC_` prefix.
2. `.env.example` lists every key with a fake value.
3. Missing required keys fail startup (config validation at boot).
4. Staging and production secrets differ.
5. Secrets are rotated on exposure.
6. No secrets in logs or error responses.

## 4. Validation at boot

- Use a config schema (e.g. zod/joi) validated at startup.
- Fail fast if a required key is missing or malformed.
- Log only key names, never values.

## 5. Local defaults

Local `.env` uses Docker services (Postgres on `localhost:5432`, Redis `6379`, MinIO `9000`) and non-secret
development keys. Never reuse local keys in production.

## 6. Example `.env.example`

```dotenv
NODE_ENV=development
PORT=4000
API_BASE_URL=http://localhost:4000
WEB_BASE_URL=http://localhost:3000

DATABASE_URL=postgresql://xdealer:xdealer@localhost:5432/xdealer?schema=public
REDIS_URL=redis://localhost:6379

JWT_ACCESS_SECRET=change-me-access
JWT_REFRESH_SECRET=change-me-refresh
OTP_TTL_MINUTES=5

S3_ENDPOINT=http://localhost:9000
S3_BUCKET_PUBLIC=xdealer-public
S3_BUCKET_PRIVATE=xdealer-private
S3_ACCESS_KEY_ID=minio
S3_SECRET_ACCESS_KEY=minio-secret

TELEGRAM_BOT_TOKEN=000000:change-me
TELEGRAM_WEBHOOK_SECRET=change-me

NEXT_PUBLIC_API_BASE_URL=http://localhost:4000/api/v1
NEXT_PUBLIC_TELEGRAM_BOT_USERNAME=xdealer_bot
NEXT_PUBLIC_DEFAULT_LOCALE=uz-Latn
```
