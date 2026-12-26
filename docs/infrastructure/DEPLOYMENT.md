# Deployment

Target: Ubuntu Server + Nginx reverse proxy + Docker `[FROM_TZ §2.1, §8.3]`. Production and staging are
strictly separated `[FROM_TZ §14.6]`.

## 0. Approved deployment decision (2026-12-21, ODR-D01)

- **Selected variant:** Variant B — Docker Compose with Nginx, API, and Web containers.
- **Trust-boundary assumptions (approved):**
  1. Docker host and Docker administrators are inside the trusted boundary.
  2. The dedicated API proxy network contains only Nginx and API.
  3. Other application containers must not join the API proxy network.
  4. API must not publish its port to the host or external networks.
  5. Public traffic enters through Nginx.
  6. Nginx must safely overwrite client-supplied `X-Forwarded-For`.
  7. Blanket Express `trust proxy = true` remains prohibited.
  8. Exact trusted proxy IP/CIDR and proxy hop count are determined from actual measurements, never guessed.
- Production readiness (ODR-R06) remains NO-GO until production network and socket peer are measured, production CIDR derived,
  API exposure and firewall verified, production Nginx deployed and inspected, and real topology tests pass. Local test CIDRs
  must not be copied into production configuration.

## 0.1 Production deployment foundation (implemented, not production-ready)

- **Compose file:** `docker/production/docker-compose.yml`.
- **API image:** `docker/production/Dockerfile.api`.
- **Nginx config:** `docker/production/nginx/default.conf`.
- **Nginx image:** `nginx:1.30.9-alpine@sha256:83cc137be6094da4a311e2882a048eb15d463ff06250f4c05dd611d27468bdce` (stable 1.30.9, Alpine). Update only after checking the official Nginx release page and Docker Hub tag, then updating and validating the digest.
- **Environment template:** `docker/production/.env.production.example`.
- **Services:** `api`, `web`, and `nginx`.
- **Networks:** `xdealer-production-edge-net` is public and contains only Nginx. `xdealer-production-web-net` is internal and contains Nginx and Web. `xdealer-production-api-net` is internal and contains Nginx and API. `xdealer-production-data-net` is a bridge for reaching the separately hosted PostgreSQL; it contains no database service in this Compose stack.
- **Ports:** Nginx publishes `80` and `443` on the edge network. The API publishes no host port and is reachable only as `api:4000` on the internal proxy network.
- **Security:** containers run with `no-new-privileges`; the API drops all capabilities and runs as UID/GID `1000`; Nginx drops all capabilities and adds only the capabilities needed to bind and manage its process. Read-only root filesystems are used with tmpfs for writable paths.
- **Health:** API liveness is `GET /api/v1/health` and is independent of PostgreSQL. API readiness is `GET /health/ready` and reports PostgreSQL. Nginx depends on API and Web health.
- **TLS:** certificate and key paths are deployment inputs. The committed config contains placeholder paths and must not be used unchanged.
- **Packaging:** the Docker build uses `pnpm deploy --filter @xdealer/api --prod --frozen-lockfile /deploy`. It creates a self-contained production directory with production dependencies and the built `@xdealer/shared` package. `pnpm prune --prod` is not used because it is not a reliable monorepo deployment boundary.
- **Trusted proxy:** `TRUSTED_PROXY_CIDRS` remains a required, unresolved production input until the real Nginx socket peer is measured. The validation CIDR `172.18.0.3` is not used.
- **ODR-R06 remains NO-GO.**
- A future production database must use a separately designed data network. That network is not implemented now.

## 1. Environments

| Environment | Domain example | Purpose |
|---|---|---|
| Local | `localhost` | Development |
| Staging | `staging.xdealer.uz` | Pre-prod, test data, sandbox payments |
| Production | `xdealer.uz` | Real users, Namangan launch |

## 2. Topology (single server, MVP)

```mermaid
flowchart TB
    U["Users / Browsers"] --> DNS["DNS + TLS"]
    DNS --> NG["Nginx (edge)"]
    NG -->|"/"| WEB["web container :3000"]
    NG -->|"/api/*"| API["api container :4000"]
    API --> PG[("External PostgreSQL")]
    NG --> HZ["Loopback health :8081/healthz"]
```

The Compose stack contains `api`, `web`, and `nginx` only. PostgreSQL, object storage, queues, and workers are not part of this stack. Object storage and queues remain reserved or proposed and are not deployed by this Compose file.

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
| Rate limits | Coarse edge guard for `/api/v1/auth/*` in `docker/production/nginx/default.conf`; application remains authoritative for per-phone and per-IP limits |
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

Production deployment is NO-GO until `SEC-001`, `SEC-002`, `SEC-003`, `DB-001`, `INF-001`, `INF-003`, and `INF-004` are verified. The commands below are repository-supported Compose invocations for a future approved release. They are not a tested production procedure.

Compose file: `docker/production/docker-compose.yml`. This repository does not contain `docker-compose.prod.yml`.

Repository checks before any release discussion:

```bash
pnpm check:boundaries
pnpm test:boundaries
pnpm typecheck
pnpm lint
pnpm build
pnpm test
pnpm test:compose
```

Database migration to any real environment is blocked. `DB-001` and `DB-002` are CLOSED — owner-accepted (2026-12-25 and 2026-12-26), and Database Freeze remains NO-GO. Do not run `prisma migrate deploy`, `prisma db push`, or any schema-changing command against production until Database Freeze approval, target-database read-only preflight, and separate deployment authorization are complete. `SHADOW_DATABASE_URL` remains commented and unused.

Approved release outline (operator-owned; every step requires approval):

1. Confirm the release commit and image tags.
2. Confirm backup and restore verification is complete (`INF-003`).
3. Confirm monitoring and alerting are active (`INF-004`).
4. Confirm TLS files, CORS origins, trusted proxy CIDR, and signing-key permissions (`INF-001`, `SEC-005`, `SEC-001`, `SEC-008`).
5. Build images:

   ```bash
   docker compose --env-file <protected-env-file> -f docker/production/docker-compose.yml build
   ```

6. Start or update services:

   ```bash
   docker compose --env-file <protected-env-file> -f docker/production/docker-compose.yml up -d
   ```

7. Validate the Compose configuration without printing the resolved model:

   ```bash
   docker compose --env-file <protected-env-file> -f docker/production/docker-compose.yml config --quiet
   ```

   `config --quiet` checks the configuration and exits without rendering interpolated values. Do not use plain `docker compose config` in a terminal or CI log: it renders the resolved Compose model and can expose production secrets. Do not save resolved Compose output to files and do not paste resolved environment values into reports.

   For safe non-secret inspection, use narrow outputs only:

   ```bash
   docker compose --env-file <protected-env-file> -f docker/production/docker-compose.yml config --services
   docker compose --env-file <protected-env-file> -f docker/production/docker-compose.yml config --images
   docker compose --env-file <protected-env-file> -f docker/production/docker-compose.yml config --networks
   docker compose --env-file <protected-env-file> -f docker/production/docker-compose.yml ps
   ```

   Do not use `--environment` when it could expose secrets.

8. Verify:
   - Nginx container health is healthy.
   - `GET <API_BASE_URL>/api/v1/health` returns `200`.
   - Browser and API smoke tests pass.

No backup script exists in this repository. `./scripts/backup.sh` is not present. The backup and restore commands in `docs/infrastructure/BACKUP_AND_RECOVERY.md` are an outline only and are not verified. Do not treat them as an approved production procedure.

Rollback decision points:

- Keep the previous image tag available.
- If smoke tests fail, stop and assess before changing data.
- Do not roll back database state unless an approved and tested restore procedure exists.
- No forward or reverse migration may be attempted while `DB-001` is OPEN.

Health check URL: use the configured `API_BASE_URL` plus `/api/v1/health`. Do not assume `https://api.xdealer.uz/api/v1/health`.

## 6. Health checks

| Endpoint | Checks |
|---|---|
| `GET /api/v1/health` | Process alive |
| `GET /health/ready` | Database reachable. Redis is checked only if later selected. |

`/health/ready` is used by the load balancer and monitoring. It is the one route outside the `/api/v1` global
prefix, so the path has no version segment. Core readiness needs the database only.

Container health for Nginx uses a loopback-only HTTP listener on `127.0.0.1:8081` at `/healthz`. It proxies to the
API liveness endpoint `http://api:4000/api/v1/health`, is not published to the host, and is not reachable from other
containers. It does not depend on the public TLS certificate identity. Public certificate validity and expiry stay in
external monitoring.

Core catalog, search and offer-comparison readiness must not fail when upload storage is unavailable. Report the
S3-compatible storage as a separate dependency capability, not as part of core readiness. When storage is
unavailable, upload operations return `DEPENDENCY_UNAVAILABLE` (503, `backend/ERROR_HANDLING.md` §3).

`[PROPOSED]` S3-compatible is the interface baseline from the TZ. It is not an approved vendor: the storage vendor
decision (O-3) remains open and no production provider is selected. Local development may use MinIO.

### Readiness contract

The probe contract is explicit and covered by unit and HTTP tests (`REL-005`).

- `GET /api/v1/health` is liveness only. It returns `200` with `{ "status": "ok", "service": "xdealer-api" }`
  while the process can serve requests. It never checks a dependency, so a database outage does not fail
  liveness. Orchestrators use it to decide whether to restart the process.
- `GET /health/ready` is readiness. It is public, sits outside the `/api/v1` global prefix, and is used by the load
  balancer and monitoring to decide traffic routing. A `503` means "remove this instance from routing", not
  "restart the process".
- Blocking dependency: PostgreSQL only. The probe runs `SELECT 1` with a bounded 1000 ms timeout. A query error or a
  timeout fails closed and reports `not_ready`.
- Response contract:
  - `200` with `{ "status": "ready", "dependencies": { "database": "ok", "storage": "not_configured" } }`
  - `503` with `{ "status": "not_ready", "dependencies": { "database": "unavailable", "storage": "not_configured" } }`
  - The `503` body is a fixed machine contract and is not wrapped in the error envelope.
- Non-blocking and optional dependencies: `storage` is reported separately and never changes core readiness status.
  Redis is not part of readiness while deferred. OTP delivery (DevSMS), Telegram, and other external services are not
  probed by readiness.
- Recovery is automatic: the probe becomes ready again when the next bounded database ping succeeds.

## 7. Secrets and protected environment file

- Injected via environment/secret store or a protected environment file, not in the repository.
- Separate secrets per environment.
- Rotation procedure documented `[PROPOSED]`.

### 7.1 Compose interpolation environment

Compose reads its interpolation variables (`${...}` in `docker/production/docker-compose.yml`) from an environment file supplied on the command line. The repository contains only the example template `docker/production/.env.production.example`. A populated environment file is never committed.

Supported command pattern (use the same Compose file and environment-file flag for every operation):

```bash
docker compose --env-file <protected-env-file> -f docker/production/docker-compose.yml <command>
```

- `<protected-env-file>` is a placeholder path. Replace it with the real protected file path chosen by the operator. Never paste a real secret path into documentation, logs, or reports.
- The actual environment file must remain outside Git. Do not commit a populated `.env.production` or any populated `.env` file.
- Keep the example template and the deployable environment file distinct: `docker/production/.env.production.example` is a template with placeholders only; the deployable file is a protected copy created by the operator from that template.
- Store the deployable file outside the repository tree when possible (for example under a protected operator directory such as `/secure/xdealer/`), readable only by the deployment operator.
- Set filesystem permissions so only the operator can read it: mode `0600` (read/write owner only) and ownership by the deployment operator account. Do not make it group- or world-readable.
- Restrict operator access: only the approved deployment operator may read or change the file. Do not print, paste, or log resolved secret values. Compose error messages that echo missing-variable hints are acceptable; resolved values are not.
- Do not suggest committing a populated `.env.production`. The `.gitignore` must keep `.env*` files with real values out of the repository; only the `*.example` template is tracked.
- Build, start, and inspection commands must all use the same pattern shown above (`build`, `up -d`, `config --quiet`, `ps`).
- If `logs` is used for diagnosis, treat its output as sensitive: require redacted output, avoid printing secret values, and do not share raw logs containing credentials, tokens, connection strings, or signing-key material.

The example template documents every required variable and its placeholder. Do not invent missing environment variables or credentials; add a variable only when the Compose file or application requires it.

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
