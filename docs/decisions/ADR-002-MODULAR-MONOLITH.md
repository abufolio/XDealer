# ADR-002 — Modular Monolith

- **Status:** Proposed (awaiting project-owner approval)
- **Date:** 2026-12-03
- **Related:** [BACKEND_ARCHITECTURE](../architecture/BACKEND_ARCHITECTURE.md),
  [MODULES](../backend/MODULES.md), [SYSTEM_ARCHITECTURE](../architecture/SYSTEM_ARCHITECTURE.md)

## Context

XDealer's MVP is estimated at 12–16 weeks for a small team `[FROM_TZ §19]` and covers multiple functional areas.
The TZ requires Store, Dealer and Admin web experiences backed by one REST API; Telegram Mini App is optional and
not an MVP requirement.

The TZ requires clear separation of concerns, and warns against over-complicating the MVP `[FROM_TZ §15]`.

## Problem

How should the backend be structured so that it is maintainable and scalable, without introducing distributed
system complexity the MVP does not need?

## Considered alternatives

1. **Modular monolith** — one deployable, strict internal module boundaries.
2. Microservices from day one — separate catalog/offers/billing services.
3. Unstructured monolith — one NestJS app with no enforced boundaries.
4. Serverless functions per domain.

## Decision

Recommend a **modular monolith** for the initial implementation (subject to project-owner approval):

- One NestJS application and one PostgreSQL database.
- Modules own their tables; cross-module calls go through services or domain events.
- No circular dependencies.
- Background work may run in a worker within the same codebase; the queue/storage technology is undecided and
  Redis/BullMQ is deferred until justified by workload.
- Extraction to services is allowed later only with measured justification.

## Rationale

- A modular monolith delivers the MVP faster and with fewer failure modes than distributed services.
- It still enforces boundaries, so future extraction is possible.
- One database keeps transactional integrity for critical flows (offer + price history + freshness; product merge;
  import confirmation).
- One deployment matches the 12–16 week timeline and small team.
- It keeps one API and business-rule implementation for the required Web clients; it does not make Mini App MVP
  scope mandatory.

## Consequences

**Positive:** simple deploys, ACID transactions, easy local development, shared types, lower ops cost.

**Negative / trade-offs:**
- A single process can become a bottleneck at high scale.
- Boundaries are conventions, not network calls — they require discipline and automated checks.

## Enforcement

| Rule | Enforcement |
|---|---|
| Module owns its tables | Code review + repository pattern |
| No circular imports | `dependency-cruiser` in CI |
| No cross-module table writes | Repository access restricted to the owning module |
| Events for side effects | Domain event bus (in-process) |

## Risks

| Risk | Mitigation |
|---|---|
| Boundaries erode over time | CI dependency rules; architecture review |
| Single point of failure | Health checks, restarts, vertical scaling |
| Background work competes with API | Separate worker container |

## When to revisit

Revisit only if measured load shows a module needs independent scaling, or a compliance boundary requires
isolation. "We might need it later" is not sufficient.
