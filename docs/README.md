# XDealer — Technical Documentation

> B2B FMCG catalog platform for Uzbekistan. Launch region: Namangan.
> This directory is the technical knowledge base of the project. See [current engineering status](project/PROJECT_STATUS.md) for implementation progress.

## What XDealer is

XDealer connects **retail stores** with **FMCG dealers/distributors** in one canonical product catalog.
A store searches a product, sees which dealers sell it, compares their offers, filters by its own region,
and contacts the dealer by phone or Telegram. Goods orders/payments, delivery, warehouse management and
dealer-to-dealer trading are **out of scope for the MVP** (TZ §15); dealer subscriptions and manual payment
confirmation remain in MVP scope.

The three mechanisms that define the product (TZ §21, §22):

1. **One canonical product catalog** — the same product is never re-created per dealer.
2. **Separate dealer offers** — each dealer owns its price, minimum order and service regions.
3. **Price freshness control** — stale prices are hidden or explicitly flagged.

## Documentation map

| Area | Start here | Purpose |
|---|---|---|
| Entry point | [AI_CONTEXT.md](AI_CONTEXT.md) | Compact context for an AI agent joining the project |
| Business | [PROJECT_OVERVIEW.md](PROJECT_OVERVIEW.md) | Product, market, users, business model |
| Requirements | [requirements/BUSINESS_REQUIREMENTS.md](requirements/BUSINESS_REQUIREMENTS.md) | BR-* business requirements |
| Functional | [requirements/FUNCTIONAL_REQUIREMENTS.md](requirements/FUNCTIONAL_REQUIREMENTS.md) | FR-* functional requirements |
| Non-functional | [requirements/NON_FUNCTIONAL_REQUIREMENTS.md](requirements/NON_FUNCTIONAL_REQUIREMENTS.md) | NFR-* performance, scale, legal |
| Roles | [requirements/USER_ROLES_AND_PERMISSIONS.md](requirements/USER_ROLES_AND_PERMISSIONS.md) | 8 roles and permission matrix |
| Scope | [requirements/MVP_SCOPE.md](requirements/MVP_SCOPE.md) | In / out / later |
| Acceptance | [requirements/ACCEPTANCE_CRITERIA.md](requirements/ACCEPTANCE_CRITERIA.md) | 15 test scenarios |
| System | [architecture/SYSTEM_ARCHITECTURE.md](architecture/SYSTEM_ARCHITECTURE.md) | End-to-end architecture |
| Backend | [architecture/BACKEND_ARCHITECTURE.md](architecture/BACKEND_ARCHITECTURE.md) | NestJS 12; modular monolith is recommended |
| Frontend | [architecture/FRONTEND_ARCHITECTURE.md](architecture/FRONTEND_ARCHITECTURE.md) | Next.js applications |
| Telegram | [architecture/TELEGRAM_ARCHITECTURE.md](architecture/TELEGRAM_ARCHITECTURE.md) | MVP bot notifications and dealer contact; Mini App optional/deferred |
| Data flow | [architecture/DATA_FLOW.md](architecture/DATA_FLOW.md) | Key flows |
| Security | [architecture/SECURITY_ARCHITECTURE.md](architecture/SECURITY_ARCHITECTURE.md) | AuthN/AuthZ, threats |
| Database | [database/DATABASE_DESIGN.md](database/DATABASE_DESIGN.md) | Schema and rules |
| ER model | [database/ER_DIAGRAM.md](database/ER_DIAGRAM.md) | Mermaid ER diagram |
| Modules | [backend/MODULES.md](backend/MODULES.md) | 27 NestJS modules (search is a service inside Products) |
| Identity key management | [backend/IDENTITY_KEY_MANAGEMENT_RUNBOOK.md](backend/IDENTITY_KEY_MANAGEMENT_RUNBOOK.md) | Ed25519 access-token key runbook: generation, storage, rotation, retention, recovery |
| API | [api/API_OVERVIEW.md](api/API_OVERVIEW.md) | `/api/v1` surface |
| Screens | [ui-ux/SCREEN_INVENTORY.md](ui-ux/SCREEN_INVENTORY.md) | Screen inventory |
| Flows | [ui-ux/USER_FLOWS.md](ui-ux/USER_FLOWS.md) | 12 user flows |
| Integrations | [integrations/TELEGRAM.md](integrations/TELEGRAM.md) | Telegram, SMS, storage, maps, payments |
| Infrastructure | [infrastructure/DEPLOYMENT.md](infrastructure/DEPLOYMENT.md) | Docker, CI/CD, backup |
| Testing | [testing/TESTING_STRATEGY.md](testing/TESTING_STRATEGY.md) | Strategy + cases + gates |
| Roadmap | [roadmap/DEVELOPMENT_ROADMAP.md](roadmap/DEVELOPMENT_ROADMAP.md) | 10 stages, 12–16 weeks |
| Decisions | [decisions/ADR-001-TECHNOLOGY-STACK.md](decisions/ADR-001-TECHNOLOGY-STACK.md) | ADR-001 … ADR-005 |
| Audit | [DOCUMENTATION_AUDIT.md](DOCUMENTATION_AUDIT.md) | Coverage and open issues |
| Architecture review | [architecture-review/REVIEW_REPORT.md](architecture-review/REVIEW_REPORT.md) | 2026-12-04 review: findings, decisions, remediation, open questions |
| Identity operational readiness | [architecture-review/IDENTITY_OPERATIONAL_READINESS_REVIEW.md](architecture-review/IDENTITY_OPERATIONAL_READINESS_REVIEW.md) | Identity readiness: keys, refresh tokens, rate limiting, PostgreSQL, test evidence |

## Source of truth

- Primary source: [`XDealer_Texnik_Topshiriq_TZ.pdf`](XDealer_Texnik_Topshiriq_TZ.pdf) — 23 pages, read in full.
- The PDF governs **business requirements**. Technical architecture may extend it, but must never silently change it.
- Telegram Mini App is **not mandatory for MVP** under the current project-owner scope direction. It remains a
  proposed/deferred extension in [ADR-004](decisions/ADR-004-TELEGRAM-MINI-APP.md). TZ-required Telegram dealer
  contact and notifications remain in scope.

## Requirement labels

Every non-obvious statement in this documentation carries one of these labels.

| Label | Meaning |
|---|---|
| `[FROM_TZ]` | Explicitly stated in the technical specification PDF. |
| `[FROM_TASK_BRIEF]` | Originated in a task brief; does not override later explicit project-owner scope decisions or the PDF. |
| `[ARCHITECTURE_DECISION]` | Technical decision made here to satisfy the requirements. |
| `[PROPOSED]` | Proposal awaiting project-owner approval. |
| `[ASSUMPTION]` | Filled in because the TZ lacks detail. Must be confirmed. |
| `[OPEN_QUESTION]` | Cannot be safely decided yet. |
| `[DEFERRED]` | Intentionally postponed to a later phase. |

## Status of this documentation set

- Version: 1.2 (documentation baseline + architecture review + P0 decision analysis, 2026-12-04).
- Application code: **not started**.
- Architecture decisions: proposed, not yet owner-approved.
- Readiness: conditionally ready for schema implementation — [REVIEW_REPORT.md](architecture-review/REVIEW_REPORT.md);
  Q-01, Q-02 and Q-03 have documented recommendations (D-09…D-11) but still need owner approval.
- Target for implementation readiness: this set is intended to be sufficient to start database schema implementation.

## Rules for working in this repository

1. Read [AI_CONTEXT.md](AI_CONTEXT.md) first.
2. Read the requirements and the relevant architecture document before changing anything.
3. Do not modify the PDF.
4. Do not start application implementation as part of a documentation task.
5. Record meaningful architectural changes in `decisions/` and update [CHANGELOG.md](CHANGELOG.md).
6. Never silently change a business rule: mark it `[PROPOSED]` or `[OPEN_QUESTION]`.
