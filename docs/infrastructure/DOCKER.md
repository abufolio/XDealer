# Docker

Containerization is required `[FROM_TZ §8.3]`. This describes the proposed Compose layout `[PROPOSED]`. The target
workspace is pnpm Workspace with `apps/api` and `apps/web`; Redis/BullMQ is deferred until justified by workload.
Large Excel background processing remains required, and its durable job mechanism must be selected before
implementation.

## 1. Services

| Service | Image | Port | Purpose |
|---|---|---|---|
| `api` | Node.js 24 image (exact patch pinned at bootstrap) | 4000 | NestJS 12 API |
| `web` | Node.js 24 image (exact patch pinned at bootstrap) | 3000 | Next.js app: store, dealer and admin |
| `postgres` | postgres:18 | 5432 | Database; shadow database is separate from the migration target |
| `minio` | minio/minio | 9000/9001 | Local S3 |
| `nginx` | nginx:alpine | 80/443 | Reverse proxy |
| `mailhog` | mailhog/mailhog | 8025 | Local email `[PROPOSED]` |

## 2. Local `docker-compose.yml` (outline)

```yaml
services:
  postgres:
    image: postgres:18
    environment:
      POSTGRES_DB: xdealer
      POSTGRES_USER: xdealer
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
    volumes: [pgdata:/var/lib/postgresql/data]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U xdealer"]
      interval: 5s
      retries: 10

  minio:
    image: minio/minio
    command: ["server", "/data", "--console-address", ":9001"]
    environment:
      MINIO_ROOT_USER: ${S3_ACCESS_KEY_ID}
      MINIO_ROOT_PASSWORD: ${S3_SECRET_ACCESS_KEY}
    ports: ["9000:9000", "9001:9001"]

  api:
    build:
      context: .
      dockerfile: apps/api/Dockerfile # target path; this document does not create the Dockerfile
    env_file: [.env]
    depends_on:
      postgres: { condition: service_healthy }
    ports: ["4000:4000"]

  web:
    build:
      context: .
      dockerfile: apps/web/Dockerfile # target path; this document does not create the Dockerfile
    env_file: [.env]
    ports: ["3000:3000"]

  nginx:
    image: nginx:alpine
    volumes: ["./nginx/conf.d:/etc/nginx/conf.d:ro"]
    ports: ["80:80"]
    depends_on: [api, web]

volumes:
  pgdata:
```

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

- `docker compose up -d postgres minio`
- Run api/web locally for fast reload `[PROPOSED]`.
- Migrations run against local PostgreSQL 18. `prisma migrate dev` uses a dedicated shadow database, distinct
  from the migration target.
- Seed data: regions, districts, categories, brands, plans `[PROPOSED]`.

## 6. Volumes and data

- `pgdata` persists the database.
- MinIO data volume persists uploads.
- Backups are taken from the DB, not from the container filesystem.

## 7. Testing with Docker

- Testcontainers + PostgreSQL 18 for database integration tests (Technical Lead selected; ADR closure pending).
- Isolated DB per test run.
- Seed minimal fixtures.

## 8. Failure modes

| Failure | Behavior |
|---|---|
| DB container unhealthy | API fails readiness; restart policy |
| Shared rate-limit mechanism unavailable | Apply the documented fail-safe policy; production multi-instance rate limiting must not silently fall back to per-process state |
| Background-job mechanism unavailable | Preserve status and recover/retry by the mechanism selected before asynchronous imports are implemented |
| S3 down | Uploads fail with `DEPENDENCY_UNAVAILABLE` |
| Web crash | Nginx returns 502; container restarted |
