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
- Cache: Redis (TZ recommendation; owner approved O-1: MVP bootstrap selects no shared cache or queue backend)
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
Deferral is now an owner-approved decision (O-1, `ODR-A01`); the ADR itself remains Proposed.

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

### A. Owner-approved technology decisions

Record the following owner approvals:

| Decision | Selected technology | Status |
|---|---|---|
| ORM | Prisma | **APPROVED** |
| ORM major | Prisma 7.x Stable | **APPROVED** |
| Runtime | Node.js 24 LTS | **APPROVED** |

### B. Technical Lead selections and unassigned rows

The table records the baseline and approval state. Technical Lead selections below are **not** owner approvals and
remain subject to the ADR closure process. O-4 is an unresolved governance question about delegation and authority.
No documented rule currently makes O-4 a prerequisite for recording these selections or for closing individual rows.
Only the project owner can mark this ADR `Accepted`.

| Layer | Choice | Status |
|---|---|---|
| Frontend | Next.js (App Router), React, TypeScript, Tailwind, shadcn/ui, Lucide | Existing baseline retained; no new approval claimed (section D) |
| Backend | NestJS 12, TypeScript, REST, Prisma 7.x Stable | Technical Lead selected; closure pending |
| Database | PostgreSQL 18 | Technical Lead selected; closure pending |
| Package manager/workspace | pnpm 12 + pnpm Workspace | Technical Lead selected; closure pending |
| Testing | Vitest; Supertest; Testcontainers + PostgreSQL 18; Playwright | Technical Lead selected; closure pending |
| Migrations | Prisma Migrate + reviewed custom SQL | Technical Lead selected; closure pending |
| Cache/queues | None selected for MVP bootstrap; Redis/BullMQ deferred | **Owner decision O-1 / ODR-A01**; deferral approved (section C) |
| Storage | S3-compatible | TZ-recommended `[FROM_TZ §2.1, §8.3]`; owner decision open (O-3) |
| API docs | Swagger generated from decorators | TZ-recommended; Technical Lead candidate; O-4 open (delegation question) |
| Runtime/deployment | Node.js 24 LTS; Docker, Nginx, Ubuntu Server | Node.js 24 LTS **APPROVED**; Docker/Nginx/Ubuntu are Technical Lead candidates; O-4 open (delegation question) |
| CI/CD | GitHub Actions | Technical Lead candidate; **not a TZ requirement**; O-4 open (delegation question) |
| Monitoring | Sentry + server/metrics | TZ-recommended `[FROM_TZ §8.3]`; Sentry owner decision open (O-2) |
| Bot | grammY | Proposed; TZ requires a Telegram notification channel `[FROM_TZ §8.3]`; O-4 open (delegation question) |

### C. Deferred cache/queue backend

The project owner approved O-1 (`ODR-A01`) on 2026-12-12. MVP bootstrap selects no shared cache backend and no
queue backend. Redis/BullMQ may return only through a separately justified decision that documents workload,
operational requirements and cost. This ADR records the deferral, not a technology selection.

Mandatory requirements stay. Before Excel import/export implementation the project must define and implement durable
job execution, retries, idempotency, persisted job status and failure recovery. Distributed rate limiting must be
resolved before multi-instance production. Telegram and Mini App features that use a shared store remain conditional
on their own scope and architecture decisions. Monitoring and readiness checks must not require Redis while it is
deferred.

### D. Existing frontend baseline

The frontend stack in the table above is the current baseline. It is retained. No new approval is claimed or required.

### E. Future implementation gates

ADR-001 closure or acceptance would not authorize any of the following. Each stays a separate gate: Database Freeze;
migration execution; production transaction-safety acceptance (Prisma #31144, TD-06); Excel import/export
implementation; Redis/BullMQ deployment; general module implementation.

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

Prisma, Prisma 7.x Stable, Node.js 24 LTS and the O-1 cache/queue deferral (`ODR-A01`) are owner-approved. NestJS 12,
PostgreSQL 18, pnpm 12/workspace, Vitest, Supertest, Testcontainers, Playwright and Prisma Migrate + reviewed custom
SQL are Technical Lead selections, recorded for closure. O-4 is an open governance question about delegation and is not
a documented prerequisite for recording selections or closing individual rows. Sentry (O-2), the storage vendor (O-3)
and that delegation question (O-4) are open owner decisions. The overall ADR remains **Proposed**, not Accepted. The
exact Prisma patch remains subject to the independent production transaction safety gate. No package manifest or
lockfile exists, so dependency compatibility is unverified.
