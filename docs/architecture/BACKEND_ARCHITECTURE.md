# Backend Architecture

## 1. Stack

| Concern | Choice | Status |
|---|---|---|
| Language | TypeScript | `[FROM_TZ §8.3]` |
| Framework | NestJS 12 | Technical Lead selected; ADR closure pending |
| API | REST, versioned `/api/v1` | `[FROM_TZ §8]` |
| ORM | Prisma 7.x Stable | **Owner-approved** |
| Runtime | Node.js 24 LTS | **Owner-approved** |
| Database | PostgreSQL 18 | Technical Lead selected; ADR closure pending |
| Package manager/workspace | pnpm 12 + pnpm Workspace | Technical Lead selected; ADR closure pending |
| Cache/queue | None selected for MVP bootstrap; Redis + BullMQ deferred | **Owner decision O-1 (`ODR-A01`)**; deferral approved |
| Files | S3-compatible storage | `[FROM_TZ §2.1]` |
| Docs | Swagger/OpenAPI generated from decorators | `[FROM_TZ §8.1]` |
| Logging | Structured JSON (pino) + Sentry | `[FROM_TZ §8.3]` |

See [ADR-001](../decisions/ADR-001-TECHNOLOGY-STACK.md) and [ADR-002](../decisions/ADR-002-MODULAR-MONOLITH.md).

### Prisma 7 configuration considerations

These document the selected workflow and implementation prerequisites. The exact package patch versions remain
unfrozen, and Prisma transaction production safety remains a separate gate.

- NestJS 12 packages are ESM-only. Use ESM-compatible package and TypeScript configuration. NestJS 12
  CLI/schematics require Node.js 24.15+ and TypeScript 6 tooling; pin an exact Node.js patch during bootstrap.
- API owns the `prisma-client` generator and its required `output` path under `apps/api`; generated client is not a
  shared package API.
- Direct PostgreSQL connections require a driver adapter; use `@prisma/adapter-pg` with the `pg` driver.
- Configure the Prisma CLI datasource URL in the Prisma config file; do not rely on the Prisma 6 schema-level URL
  configuration.
- Prisma Migrate is the sole migration history/deployment mechanism. Review generated SQL; commit necessary custom
  SQL inside migration directories for features Prisma Schema Language cannot faithfully represent.
- Use Prisma schema for supported models, fields, enums, relations, ordinary unique constraints and indexes.
  Prisma 7 partial indexes use a Preview feature; verify predicate and round-trip support at the selected patch.
  Prisma supports selected PostgreSQL access methods such as GIN/BRIN. Expression indexes and unsupported
  PostgreSQL objects require reviewed SQL; CHECK constraints not expressible in the schema and extensions such
  as `pg_trgm` are migration-managed. Keep SQL-managed objects synchronized where Prisma can represent them.
- `prisma migrate dev` requires a dedicated shadow database URL distinct from the target database. Required
  extensions must be reproducible from migration history.
- Prisma 7 `migrate dev` does not automatically run Prisma Client generation; invoke generation explicitly after
  schema/migration changes where required.
- A complete package compatibility claim is not possible until package manifests and a lockfile exist.

## 2. Layering

Each NestJS module follows the same internal layering:

```
Controller  →  DTO/validation  →  Service  →  Repository  →  Prisma  →  PostgreSQL
                                   ↓
                              Domain rules / events
```

Rules `[ARCHITECTURE_DECISION]`:

- Controllers do HTTP concerns only (auth, DTO, status codes).
- Services own business rules and transactions.
- Repositories are the only place Prisma is used; they always receive `companyId` where data is tenant-scoped.
- No module imports another module's repository.
- Cross-module communication uses a service interface or a domain event.

## 3. Target workspace structure (documentation target; no files created)

```
apps/
├── api/
│   ├── src/
│   │   ├── main.ts
│   │   ├── app.module.ts
│   │   ├── common/         # guards, interceptors, filters, pagination, errors
│   │   ├── config/         # env schema, validated at boot
│   │   ├── modules/        # auth, users, companies, catalog, offers, etc.
│   │   └── workers/        # optional workers; execution technology TBD
│   ├── prisma.config.ts    # Prisma CLI configuration, at the API package root
│   ├── prisma/             # schema, migrations, generated client (target: prisma/generated)
│   └── test/
└── web/                    # main Next.js Web app: store, dealer and admin
packages/
├── shared/                 # framework-independent contracts/types/utilities only
└── config/                 # shared TypeScript/lint/tooling configuration
```

Dependency direction is apps → shared/config; no app-to-app imports or shared-package cycles. Shared packages do
not own persistence or API domain logic. Admin has separate routes/layouts/authorization inside `apps/web`, not a
separate MVP application. Modular monolith remains a recommended architecture, not a strict TZ requirement; see
[ADR-002](../decisions/ADR-002-MODULAR-MONOLITH.md).

```text
apps/api ─────┐
              ├──> packages/shared
apps/web ─────┘

apps/api ─────────> packages/config
apps/web ─────────> packages/config
```

## 4. Cross-cutting concerns

| Concern | Implementation |
|---|---|
| Authentication | JWT guard; access + refresh token. Mini App `initData` guard only if that optional extension is approved. |
| Authorization | Permission guard + company-scoped policy; see [SECURITY_ARCHITECTURE](SECURITY_ARCHITECTURE.md). |
| Validation | `class-validator` DTOs, `whitelist: true`, `forbidNonWhitelisted`. |
| Errors | Global exception filter producing a single error envelope. See [ERROR_HANDLING](../backend/ERROR_HANDLING.md). |
| Pagination | Shared `PageQueryDto` and `Paginated<T>` interceptor. |
| Logging | Request id, actor id, company id, latency; no secrets/PII. |
| Audit | Interceptor for significant mutations writing `audit_logs`. |
| Rate limiting | OTP and API abuse protection are required. Initial deployment must choose an explicit strategy. An in-memory limiter is only a development/single-process option; multi-instance production needs a shared/distributed mechanism. Redis is deferred unless justified. |
| Localization | `Accept-Language` for error messages; data translations stored in DB. |

## 5. Transaction boundaries

Multi-table writes are wrapped in a Prisma transaction:

1. Create offer + append price history + update freshness.
2. Merge products: re-point offers, history, images, barcodes, then archive source.
3. Import confirmation: create N offers atomically per batch, record job summary.
4. Subscription payment confirmation + plan activation.
5. Dealer approval: set status + create notification + audit entry.

## 6. Background processing (required work; mechanism deferred)

The TZ requires large Excel files to be processed in the background. Before implementing imports, select durable
job storage/execution, retry and idempotency rules, status tracking, failure recovery, monitoring and operational
requirements. Redis/BullMQ is not an initial bootstrap dependency; if selected later, add it to runtime and
infrastructure documentation.

| Queue | Job | Trigger |
|---|---|---|
| `imports` | Parse/validate Excel, create offers; durable execution mechanism to be selected before implementation | Dealer upload |
| `exports` | Build Excel/CSV files; execution mechanism to be selected if asynchronous workload requires it | Dealer/admin export |
| `freshness` | Recompute offer freshness hourly; scheduler mechanism to be selected | Schedule |
| `notifications` | Send SMS/Telegram; delivery/retry mechanism to be selected | Domain events |
| `analytics` | Aggregate daily KPIs if required | Schedule |
| `cleanup` | Expire OTP, old sessions, deactivate promotions | Schedule |

See [background/BACKGROUND_JOBS.md](../backend/BACKGROUND_JOBS.md).

## 7. API versioning and compatibility

- All routes under `/api/v1`.
- Breaking changes go to `/api/v2`; additive changes stay in v1.
- Deprecation is announced in Swagger with a sunset note.

## 8. Explicitly not built

- No order/checkout module (MVP exclusion).
- No delivery/route/warehouse module.
- No credit ledger.
- No dealer-to-dealer trading.
- No microservices split before measured need.
