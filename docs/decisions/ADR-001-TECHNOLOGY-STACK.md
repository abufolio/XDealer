# ADR-001 — Technology Stack

- **Status:** Proposed — awaiting resolution of remaining decisions; not Accepted.
- **Date:** 2026-12-03
- **Deciders:** Project owner, Principal Architect
- **Related:** [SYSTEM_ARCHITECTURE](../architecture/SYSTEM_ARCHITECTURE.md),
  [BACKEND_ARCHITECTURE](../architecture/BACKEND_ARCHITECTURE.md),
  [FRONTEND_ARCHITECTURE](../architecture/FRONTEND_ARCHITECTURE.md)

## Context

The TZ recommends a stack `[FROM_TZ §8.3]` but explicitly allows the team to change technologies as long as
functional and security requirements are preserved:

- Frontend: Next.js + TypeScript, Tailwind CSS
- Backend: NestJS
- Database: PostgreSQL
- Cache: Redis (TZ recommendation; Technical Lead recommends deferring Redis/BullMQ until workload justification)
- ORM: Prisma (owner-approved; see decision record below)
- Storage: S3-compatible
- API docs: Swagger
- Deployment: Docker
- Monitoring: Sentry + server monitoring

The project owner has approved Prisma, Prisma ORM 7.x Stable, and Node.js 24 LTS. The remaining stack choices in
this ADR are still pending and are not implied by those approvals.

The TZ lists Redis as its cache recommendation and permits technology changes when functional and security
requirements are preserved. Deferring Redis/BullMQ means no shared cache or queue backend is selected for bootstrap;
the project must verify any concrete cache, rate-limit and async-processing need before implementation. This
Technical Lead recommendation remains subject to ADR closure.

The MVP requires background Excel processing and targets 300–500 ms search `[FROM_TZ §4.2, §17.1]`.
Telegram Mini App is optional/deferred under the current project-owner scope direction; TZ-required Telegram
contact and notifications remain in scope.

## Problem

Which concrete technologies should XDealer use at the MVP stage, given a small team, a 12–16 week estimate, and
requirements that will grow from one region to all of Uzbekistan?

## Considered alternatives

1. **Next.js + NestJS + PostgreSQL + Prisma + S3 + Docker** (selected baseline; Redis/BullMQ deferred until
   justified by workload).
2. Next.js + Laravel/Django monolith.
3. Next.js + serverless functions + managed DB.
4. Microservices (rejected at MVP).

## Decision

Record the following owner approvals:

| Decision | Selected technology | Status |
|---|---|---|
| ORM | Prisma | **APPROVED** |
| ORM major | Prisma 7.x Stable | **APPROVED** |
| Runtime | Node.js 24 LTS | **APPROVED** |

The table records the baseline and approval state. Technical Lead selections below are **not** owner approvals and
remain subject to the ADR closure process:

| Layer | Choice | Status |
|---|---|---|
| Frontend | Next.js (App Router), React, TypeScript, Tailwind, shadcn/ui, Lucide | Existing baseline; ADR-001 remains Proposed |
| Backend | NestJS 12, TypeScript, REST, Prisma 7.x Stable | Technical Lead selected; closure pending |
| Database | PostgreSQL 18 | Technical Lead selected; closure pending |
| Package manager/workspace | pnpm 12 + pnpm Workspace | Technical Lead selected; closure pending |
| Testing | Vitest; Supertest; Testcontainers + PostgreSQL 18; Playwright | Technical Lead selected; closure pending |
| Migrations | Prisma Migrate + reviewed custom SQL | Technical Lead selected; closure pending |
| Cache/queues | Redis + BullMQ deferred until workload justification | Technical Lead recommendation; closure pending |
| Storage | S3-compatible | Per TZ recommendation |
| API docs | Swagger generated from decorators | Per TZ recommendation |
| Runtime/deployment | Node.js 24 LTS; Docker, Nginx, Ubuntu Server | Node.js 24 LTS **APPROVED**; remaining deployment baseline retained |
| CI/CD | GitHub Actions | Per TZ recommendation |
| Monitoring | Sentry + server/metrics | Per TZ recommendation |
| Bot | grammY | Proposed |

### Decision boundaries and prerequisites

- NestJS 12 is ESM-only. Its CLI/schematics require Node.js 24.15+ and TypeScript 6 tooling; pin an exact Node.js
  patch during repository bootstrap, without selecting a patch in this ADR.
- Target workspace: `apps/api`, `apps/web`, `packages/shared`, `packages/config`. The API owns Prisma schema,
  Prisma config, migrations, Client generation and runtime database access.
- Prisma 7 partial indexes use a Preview feature; verify predicate and round-trip support at the selected patch.
  Prisma schema supports selected access methods including GIN/BRIN; expression indexes and unsupported objects
  require reviewed SQL in Prisma Migrate history.
- `prisma migrate dev` requires a dedicated shadow database distinct from its target. Required PostgreSQL
  extensions must be reproducible from migration history. Client generation must be explicit after relevant schema
  changes; generated output belongs under `apps/api`.
- Redis/BullMQ is deferred from bootstrap. Before Excel background processing is implemented, decide durable job
  execution/storage, retries, idempotency, status, recovery, monitoring and operations.
- No package manifest or lockfile exists, so full dependency compatibility and exact versions are unverified.
  The exact Prisma patch remains subject to the separate transaction safety gate.

## Rationale

- One language (TypeScript) across frontend/backend lowers context-switching and enables shared DTO types.
- NestJS 12 is the selected backend framework. Modular monolith is a recommended architecture (ADR-002), not a
  strict product TZ requirement.
- Prisma gives type-safe queries and migration tooling; the TZ explicitly allows it.
- PostgreSQL satisfies relational integrity, DECIMAL money, UUIDs, and FTS/`pg_trgm` for search.
- A durable background-processing mechanism must satisfy the Excel requirement; the TZ does not mandate Redis or
  BullMQ.
- Next.js App Router supports the Web application; Mini App embedding is optional/deferred.
- The stack is mainstream and easy to staff in Uzbekistan.

## Consequences

**Positive:** fast iteration, strong typing, modular boundaries, possible later Mini App reuse, good hosting options.

**Negative / trade-offs:**
- Prisma's raw-SQL escape hatch is needed for some ranking/search queries.
- Next.js + NestJS means two deployables and a shared type strategy must be maintained.
- Technical Lead technology selections await the ADR/project-owner closure process.

## Risks

| Risk | Mitigation |
|---|---|
| Prisma limitations on complex search | Use `$queryRaw` with parameterized SQL; keep repository boundary |
| Type drift between web and api | Shared types package or generated OpenAPI client |
| Team unfamiliar with NestJS | Stage 2 onboarding; conventions documented |

## Status note

Prisma, Prisma 7.x Stable, and Node.js 24 LTS are owner-approved. NestJS 12, PostgreSQL 18, pnpm 12/workspace,
Vitest, Supertest, Testcontainers, Playwright, Prisma Migrate + reviewed custom SQL, and Redis/BullMQ deferral are
Technical Lead selections/recommendations pending the ADR/project-owner closure process. The overall ADR remains
**Proposed**, not Accepted. The exact Prisma patch remains subject to the independent production transaction safety
gate. No package manifest or lockfile exists, so dependency compatibility is unverified.
