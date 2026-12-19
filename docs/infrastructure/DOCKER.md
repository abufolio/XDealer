# Docker

Containerization is required `[FROM_TZ §8.3]`. The approved development layout (`ODR-A02`, 2026-12-18) runs only
`postgres` in Docker; API and Web run on the Ubuntu host. A later production layout stays `[PROPOSED]`. The target
workspace is pnpm Workspace with `apps/api` and `apps/web`; Redis/BullMQ is deferred until justified by workload.
Large Excel background processing remains required, and its durable job mechanism must be selected before
implementation.

## 1. Services

The current development environment has one service. Redis, MinIO, Nginx and Mailhog are not part of it (`ODR-A02`).

| Service | Image | Host port | Purpose |
|---|---|---|---|
| `postgres` | `postgres:18.7-trixie` (TD-09) | `127.0.0.1:5432` | Database; shadow database is separate from the migration target |

Containerized API/Web, MinIO, Nginx and Mailhog remain later deployment options, not current development services.

## 2. Local `docker-compose.yml` (outline)

```yaml
services:
  postgres:
    image: postgres:18.7-trixie
    restart: unless-stopped
    environment:
      POSTGRES_DB: xdealer
      POSTGRES_USER: xdealer
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
    ports: ["127.0.0.1:5432:5432"]
    volumes:
      - pgdata:/var/lib/postgresql
      - ./docker/postgres/init:/docker-entrypoint-initdb.d:ro
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U xdealer -d xdealer"]
      interval: 5s
      timeout: 5s
      retries: 10
      start_period: 10s

volumes:
  pgdata:
```

- PostgreSQL 18 uses `/var/lib/postgresql` as the volume mount path (TD-12). The old `/var/lib/postgresql/data` path is not used.
- `.env` is the single local credential source and is not committed. `POSTGRES_PASSWORD` must equal the password in `DATABASE_URL` (TD-13). Host API `DATABASE_URL` uses `127.0.0.1`.
- `docker/postgres/init/10-create-shadow-db.sql` creates only `xdealer_shadow` owned by `xdealer`. It runs only when `pgdata` is empty. That SQL creates no schema, extension or migration (TD-14).
- Shadow database is not used until separate Prisma migration permission. `SHADOW_DATABASE_URL` stays inactive/commented.
- A separate environment file for a future container API is reserved and is not created now (TD-13).

## 3. Dockerfile rules

| Rule | Reason |
|---|---|
| Multi-stage build | Small runtime image |
| Non-root user | Security |
| `NODE_ENV=production` | Performance |
| `.dockerignore` | No `node_modules`/secrets |
| Pin base image versions | Reproducibility |
| Healthcheck | Orchestration |
| No secrets in image | Security |

## 4. Production compose differences

- No `minio` if managed S3 is used.
- PostgreSQL may be a managed service. Redis is added only if a later workload decision selects it.
- Nginx handles TLS.
- Resource limits (CPU/memory) set.
- Restart policy `unless-stopped`.
- Logging driver with rotation.

## 5. Local development

- Start only PostgreSQL in Docker: `docker compose up -d postgres`.
- Run API and Web on the Ubuntu host for fast reload. The API does not load `.env` by itself; pass it explicitly.
- Host API keeps `HOST=127.0.0.1` and uses `DATABASE_URL` with host `127.0.0.1`.
- Migrations are not part of the current minimal environment. When Prisma migration is separately permitted,
  `prisma migrate dev` uses the separate `xdealer_shadow` database; it is not used before that permission.
- Seed data: regions, districts, categories, brands, plans `[PROPOSED]`.

## 6. Volumes and data

- `pgdata` is a named volume mounted at `/var/lib/postgresql` for PostgreSQL 18. It persists the database.
- MinIO and its upload volume are not part of the current development environment.
- Backups are taken from the DB, not from the container filesystem.

## 7. Testing with Docker

- Testcontainers + PostgreSQL 18 for database integration tests (Technical Lead selected; ADR closure pending).
- Isolated DB per test run.
- Seed minimal fixtures.

## 8. Failure modes

Rows below apply to the later containerized/production layout; in the current minimal development environment only the PostgreSQL container exists.

| Failure | Behavior |
|---|---|
| DB container unhealthy | API fails readiness; restart policy |
| Shared rate-limit mechanism unavailable | Apply the documented fail-safe policy; production multi-instance rate limiting must not silently fall back to per-process state |
| Background-job mechanism unavailable | Preserve status and recover/retry by the mechanism selected before asynchronous imports are implemented |
| S3 down | Uploads fail with `DEPENDENCY_UNAVAILABLE` |
| Web crash | Nginx returns 502; container restarted |
