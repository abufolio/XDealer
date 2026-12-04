# Backend Architecture

## 1. Stack

| Concern | Choice | Status |
|---|---|---|
| Language | TypeScript | `[FROM_TZ §8.3]` |
| Framework | NestJS | `[FROM_TZ §8.3]` |
| API | REST, versioned `/api/v1` | `[FROM_TZ §8]` |
| ORM | Prisma | `[PROPOSED]` (TZ: Prisma or TypeORM) |
| Database | PostgreSQL | `[FROM_TZ §8.3]` |
| Cache/queue | Redis + BullMQ | `[ARCHITECTURE_DECISION]` |
| Files | S3-compatible storage | `[FROM_TZ §2.1]` |
| Docs | Swagger/OpenAPI generated from decorators | `[FROM_TZ §8.1]` |
| Logging | Structured JSON (pino) + Sentry | `[FROM_TZ §8.3]` |

See [ADR-001](../decisions/ADR-001-TECHNOLOGY-STACK.md) and [ADR-002](../decisions/ADR-002-MODULAR-MONOLITH.md).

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

## 3. Application structure (proposed)

```
server/
├── src/
│   ├── main.ts
│   ├── app.module.ts
│   ├── common/            # guards, interceptors, filters, pagination, errors
│   ├── config/            # env schema, validated at boot
│   ├── prisma/            # PrismaService, migrations
│   ├── modules/
│   │   ├── auth/
│   │   ├── users/
│   │   ├── companies/
│   │   ├── stores/
│   │   ├── dealers/
│   │   ├── catalog/       # products, categories, brands, barcodes, images
│   │   ├── offers/
│   │   ├── pricing/       # price history, freshness
│   │   ├── promotions/
│   │   ├── geography/
│   │   ├── search/
│   │   ├── favorites/
│   │   ├── contacts/
│   │   ├── imports/
│   │   ├── exports/
│   │   ├── notifications/
│   │   ├── subscriptions/
│   │   ├── payments/
│   │   ├── advertisements/
│   │   ├── complaints/
│   │   ├── analytics/
│   │   ├── admin/
│   │   ├── audit/
│   │   └── telegram/
│   └── workers/           # BullMQ processors
├── prisma/
│   ├── schema.prisma
│   └── migrations/
├── test/
└── docs/                  # generated OpenAPI
```

`[PROPOSED]` Exact folder names may be adjusted during implementation without changing module boundaries.

## 4. Cross-cutting concerns

| Concern | Implementation |
|---|---|
| Authentication | JWT guard; access + refresh token; Telegram initData guard for Mini App endpoints. |
| Authorization | Permission guard + company-scoped policy; see [SECURITY_ARCHITECTURE](SECURITY_ARCHITECTURE.md). |
| Validation | `class-validator` DTOs, `whitelist: true`, `forbidNonWhitelisted`. |
| Errors | Global exception filter producing a single error envelope. See [ERROR_HANDLING](../backend/ERROR_HANDLING.md). |
| Pagination | Shared `PageQueryDto` and `Paginated<T>` interceptor. |
| Logging | Request id, actor id, company id, latency; no secrets/PII. |
| Audit | Interceptor for significant mutations writing `audit_logs`. |
| Rate limiting | `@nestjs/throttler` backed by Redis. |
| Localization | `Accept-Language` for error messages; data translations stored in DB. |

## 5. Transaction boundaries

Multi-table writes are wrapped in a Prisma transaction:

1. Create offer + append price history + update freshness.
2. Merge products: re-point offers, history, images, barcodes, then archive source.
3. Import confirmation: create N offers atomically per batch, record job summary.
4. Subscription payment confirmation + plan activation.
5. Dealer approval: set status + create notification + audit entry.

## 6. Background workers

| Queue | Job | Trigger |
|---|---|---|
| `imports` | Parse/validate Excel, create offers | Dealer upload |
| `exports` | Build Excel/CSV files | Dealer/admin export |
| `freshness` | Recompute offer freshness hourly | Cron |
| `notifications` | Send SMS/Telegram | Domain events |
| `analytics` | Aggregate daily KPIs | Cron |
| `cleanup` | Expire OTP, old sessions, deactivate promotions | Cron |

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
