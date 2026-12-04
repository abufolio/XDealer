# Docker

Containerization is required `[FROM_TZ §8.3]`. This describes the proposed Compose layout `[PROPOSED]`.

## 1. Services

| Service | Image | Port | Purpose |
|---|---|---|---|
| `api` | node:22-alpine (built) | 4000 | NestJS API |
| `worker` | same as api | — | BullMQ processors |
| `web` | node:22-alpine (built) | 3000 | Next.js app |
| `postgres` | postgres:16 | 5432 | Database |
| `redis` | redis:7-alpine | 6379 | Cache/queues |
| `minio` | minio/minio | 9000/9001 | Local S3 |
| `nginx` | nginx:alpine | 80/443 | Reverse proxy |
| `mailhog` | mailhog/mailhog | 8025 | Local email `[PROPOSED]` |

## 2. Local `docker-compose.yml` (outline)

```yaml
services:
  postgres:
    image: postgres:16
    environment:
      POSTGRES_DB: xdealer
      POSTGRES_USER: xdealer
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
    volumes: [pgdata:/var/lib/postgresql/data]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U xdealer"]
      interval: 5s
      retries: 10

  redis:
    image: redis:7-alpine
    command: ["redis-server", "--appendonly", "yes"]
    volumes: [redisdata:/data]

  minio:
    image: minio/minio
    command: ["server", "/data", "--console-address", ":9001"]
    environment:
      MINIO_ROOT_USER: ${S3_ACCESS_KEY_ID}
      MINIO_ROOT_PASSWORD: ${S3_SECRET_ACCESS_KEY}
    ports: ["9000:9000", "9001:9001"]

  api:
    build: { context: ./server }
    env_file: [.env]
    depends_on:
      postgres: { condition: service_healthy }
      redis: { condition: service_started }
    ports: ["4000:4000"]

  worker:
    build: { context: ./server }
    command: ["node", "dist/workers.js"]
    env_file: [.env]
    depends_on: [api]

  web:
    build: { context: ./web }
    env_file: [.env]
    ports: ["3000:3000"]

  nginx:
    image: nginx:alpine
    volumes: ["./nginx/conf.d:/etc/nginx/conf.d:ro"]
    ports: ["80:80"]
    depends_on: [api, web]

volumes:
  pgdata:
  redisdata:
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
- Postgres/Redis may be managed services.
- Nginx handles TLS.
- Resource limits (CPU/memory) set.
- Restart policy `unless-stopped`.
- Logging driver with rotation.

## 5. Local development

- `docker compose up -d postgres redis minio`
- Run api/web locally for fast reload `[PROPOSED]`.
- Migrations run against local Postgres.
- Seed data: regions, districts, categories, brands, plans `[PROPOSED]`.

## 6. Volumes and data

- `pgdata` persists the database.
- `redisdata` persists AOF.
- MinIO data volume persists uploads.
- Backups are taken from the DB, not from the container filesystem.

## 7. Testing with Docker

- Testcontainers for integration tests `[PROPOSED]`.
- Isolated DB per test run.
- Seed minimal fixtures.

## 8. Failure modes

| Failure | Behavior |
|---|---|
| DB container unhealthy | API fails readiness; restart policy |
| Redis down | Rate limiting/cache degraded; queue jobs paused |
| S3 down | Uploads fail with `DEPENDENCY_UNAVAILABLE` |
| Web crash | Nginx returns 502; container restarted |
