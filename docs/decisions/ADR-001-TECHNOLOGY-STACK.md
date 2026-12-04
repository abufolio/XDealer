# ADR-001 — Technology Stack

- **Status:** Proposed (awaiting project-owner approval)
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
- Cache: Redis
- ORM: Prisma or TypeORM
- Storage: S3-compatible
- API docs: Swagger
- Deployment: Docker
- Monitoring: Sentry + server monitoring

The team must also support a Telegram Mini App reusing the web frontend `[FROM_TASK_BRIEF]`, background Excel
processing, and 300–500 ms search `[FROM_TZ §4.2]`.

## Problem

Which concrete technologies should XDealer use at the MVP stage, given a small team, a 12–16 week estimate, and
requirements that will grow from one region to all of Uzbekistan?

## Considered alternatives

1. **Next.js + NestJS + PostgreSQL + Prisma + Redis + BullMQ + S3 + Docker** (proposed).
2. Next.js + NestJS + TypeORM.
3. Next.js + Laravel/Django monolith.
4. Next.js + serverless functions + managed DB.
5. Microservices (rejected at MVP).

## Decision

Adopt option 1 as the baseline:

| Layer | Choice |
|---|---|
| Frontend | Next.js (App Router), React, TypeScript, Tailwind, shadcn/ui, Lucide |
| Backend | NestJS, TypeScript, REST, Prisma |
| Database | PostgreSQL 16 |
| Cache/queues | Redis 7 + BullMQ |
| Storage | S3-compatible |
| API docs | Swagger generated from decorators |
| Runtime | Docker, Nginx, Ubuntu Server |
| CI/CD | GitHub Actions |
| Monitoring | Sentry + server/metrics |
| Testing | Vitest + Supertest + Playwright |
| Bot | grammY |

## Rationale

- One language (TypeScript) across frontend/backend lowers context-switching and enables shared DTO types.
- NestJS's module system maps directly to the required modular-monolith boundaries.
- Prisma gives type-safe queries and migration tooling; the TZ explicitly allows it.
- PostgreSQL satisfies relational integrity, DECIMAL money, UUIDs, and FTS/`pg_trgm` for search.
- Redis + BullMQ satisfy "large Excel processed in the background" `[FROM_TZ §17.1]`.
- Next.js App Router supports server rendering for catalog SEO and can be embedded as a Mini App.
- The stack is mainstream and easy to staff in Uzbekistan.

## Consequences

**Positive:** fast iteration, strong typing, modular boundaries, easy Mini App reuse, good hosting options.

**Negative / trade-offs:**
- Prisma's raw-SQL escape hatch is needed for some ranking/search queries.
- Next.js + NestJS means two deployables and a shared type strategy must be maintained.
- Vitest is less common with NestJS than Jest; some NestJS testing utilities assume Jest `[ASSUMPTION]`.

## Risks

| Risk | Mitigation |
|---|---|
| Prisma limitations on complex search | Use `$queryRaw` with parameterized SQL; keep repository boundary |
| Type drift between web and api | Shared types package or generated OpenAPI client |
| Team unfamiliar with NestJS | Stage 2 onboarding; conventions documented |

## Status note

Marked **Proposed**, not Accepted: the TZ allows technology changes, and the project owner has not formally
approved Prisma over TypeORM or the testing runner. Alternatives 2–4 remain valid.
