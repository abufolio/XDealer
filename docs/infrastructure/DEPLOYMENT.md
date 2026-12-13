# Deployment

Target: Ubuntu Server + Nginx reverse proxy + Docker `[FROM_TZ §2.1, §8.3]`. Production and staging are
strictly separated `[FROM_TZ §14.6]`.

## 1. Environments

| Environment | Domain example | Purpose |
|---|---|---|
| Local | `localhost` | Development |
| Staging | `staging.xdealer.uz` | Pre-prod, test data, sandbox payments |
| Production | `xdealer.uz` | Real users, Namangan launch |

## 2. Topology (single server, MVP)

```mermaid
flowchart TB
    U["Users / Telegram"] --> CF["DNS + TLS"]
    CF --> NG["Nginx (reverse proxy)"]
    NG -->|"/"| WEB["web container :3000"]
    NG -->|"/api/*"| API["api container :4000"]
    API --> PG[("PostgreSQL :5432")]
    API --> S3[("S3 / MinIO")]
    WRK["worker container"] --> PG
    WRK --> S3
    NG --> ST["Static assets (cached)"]
```

`[PROPOSED]` The MVP can run on one server with Docker Compose; scaling uses a managed DB when needed. A cache or queue service is added only if a later decision selects it.

Binding: the API container sets `HOST=0.0.0.0`, so Nginx reaches it on the container network. The same value
listens on every interface of the container, so the published port stays behind Nginx and the firewall. A run on
the server host itself keeps the default `HOST=127.0.0.1`. See
[ENVIRONMENT_VARIABLES.md](./ENVIRONMENT_VARIABLES.md) for the key rules.

Nginx is the trusted public entry point (`ODR-R06`, approved 2026-12-13). The API origin must not be directly
reachable from an external network; requests enter through Nginx.

## 3. Server prerequisites

- Ubuntu 22.04/24.04 LTS `[ASSUMPTION]`.
- Docker Engine + Compose plugin.
- Nginx or a containerized Nginx `[PROPOSED]`.
- UFW/firewall: 22, 80, 443 only.
- Non-root deploy user; SSH key auth only.
- Automatic security updates.

## 4. Nginx responsibilities

| Concern | Setting |
|---|---|
| TLS | Certbot/Let's Encrypt; HTTP→HTTPS redirect; HSTS |
| Web | `proxy_pass` to `web:3000` |
| API | `proxy_pass` to `api:4000` |
| Uploads | `client_max_body_size` for Excel (e.g. 25m) |
| Rate limits | General per-IP edge protection; approved limits in `API_CONVENTIONS.md` §9 (`ODR-R04`, `ODR-R05`); no Nginx rule exists yet |
| Static | Cache immutable assets |
| Headers | `X-Forwarded-For` overwritten by Nginx (client-supplied values are not trusted); `X-Forwarded-Proto` |

### Client IP and trusted proxy (`ODR-R06`)

Owner decision `ODR-R06`, approved 2026-12-13, requires:

- Trust only the exact trusted Nginx proxy IP/CIDR. The application must not trust forwarded headers from any other source.
- A blanket `trust proxy = true` setting is prohibited.
- Nginx overwrites or safely rewrites `X-Forwarded-For`; client-supplied values are not trusted.
- The API origin is not directly reachable from an external network; requests enter through Nginx.
- Actual `req.ip` behavior is verified by an integration test in the real Docker/Nginx/API topology.
- IPv4-mapped IPv6 addresses are normalized before use.
- Proxy hop count comes from the actual topology; it is never guessed.

Not established yet: the exact trusted proxy CIDR, the Docker network/subnet and the proxy hop count. No value is
stated here.

Implementation status (2026-12-13): the API has no trust-proxy setting and no environment key for it. `req.ip` is not
verified in the deployed topology. Rate limiting is approved policy (`ODR-R01`…`ODR-R07`) and is not enforced: Nginx
does general per-IP protection and the API does identity-aware limits only after a limiter is built; the same limit is
not enforced twice. The MVP pilot runs one API instance (`ODR-R01`).

## 5. Release procedure

```bash
# 1. Pull release
git fetch --tags && git checkout vX.Y.Z
# 2. Build
docker compose -f docker-compose.prod.yml build
# 3. Backup DB before migrations
./scripts/backup.sh
# 4. Migrate with the locally installed, pinned Prisma 7 CLI.
# Exact package-manager/workspace invocation is pending; do not use unqualified npx.
docker compose -f docker-compose.prod.yml run --rm api prisma migrate deploy
# 5. Start
docker compose -f docker-compose.prod.yml up -d
# 6. Health check
curl -fsS https://api.xdealer.uz/api/v1/health
```

- Zero/low-downtime target: rolling restart of api with health checks `[PROPOSED]`.
- Rollback: redeploy previous tag + restore migration plan (forward-only migrations require care).

## 6. Health checks

| Endpoint | Checks |
|---|---|
| `GET /api/v1/health` | Process alive |
| `GET /health/ready` | Database reachable. Redis is checked only if later selected. |

`/health/ready` is used by the load balancer and monitoring. It is the one route outside the `/api/v1` global
prefix, so the path has no version segment. Core readiness needs the database only.

Core catalog, search and offer-comparison readiness must not fail when upload storage is unavailable. Report the
S3-compatible storage as a separate dependency capability, not as part of core readiness. When storage is
unavailable, upload operations return `DEPENDENCY_UNAVAILABLE` (503, `backend/ERROR_HANDLING.md` §3).

`[PROPOSED]` S3-compatible is the interface baseline from the TZ. It is not an approved vendor: the storage vendor
decision (O-3) remains open and no production provider is selected. Local development may use MinIO.

Runtime status: `GET /api/v1/health` answers `200` today. `GET /health/ready` answers `503` with
`{"status":"not_ready","dependencies":{"database":"not_configured","storage":"not_configured"}}` until the
database client exists. A probe must not count this `503` as a broken deployment yet.

## 7. Secrets

- Injected via environment/secret store, not in the repository.
- Separate secrets per environment.
- Rotation procedure documented `[PROPOSED]`.

## 8. Domain and HTTPS

- Apex + `www` (redirect to apex or vice versa) `[PROPOSED]`.
- API subdomain `api.xdealer.uz`.
- Staging subdomains with separate certificates.
- Renewal automated and monitored.

## 9. What is not deployed in the MVP

- No separate mobile app backends.
- No microservices.
- No in-platform order/payment/delivery services.

## 10. Delivery checklist `[FROM_TZ §20]`

- Source code, DB schema, API docs, admin/dealer guides.
- Deployment and backup docs.
- `.env.example`, migrations, test results.
- Code, domain, server and DB in client-controlled accounts.
