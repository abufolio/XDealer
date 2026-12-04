# Changelog

All notable documentation changes. Format based on Keep a Changelog. This project is pre-implementation.

## [1.2.0] — 2026-12-04

### Added — P0 business decision analysis

- `architecture-review/ARCHITECTURE_DECISIONS.md` — **D-09** optional (hybrid) branch pricing, **D-10** UZS-only with
  the `currency` column retained, **D-11** offer precedence and scope-limited fallback. All remain **Proposed**.
- `architecture-review/OPEN_QUESTIONS.md` — Q-01, Q-02 and Q-03 now carry a recommendation, alternatives and
  acceptance criteria; **Q-15** (branch-vs-branch tie-break) and **Q-16** (`out_of_stock` visibility) opened.

### Changed — consistency

- `database/DATABASE_RULES.md` — visibility predicate now also checks `price_valid_until`; MVP currency `CHECK`
  cites D-10; precedence points to D-11.
- `backend/BUSINESS_LOGIC.md` — §3 resolution rule states eligibility, scope-limited fallback and the Q-15 tie-break.
- `database/DATABASE_DESIGN.md`, `database/DATA_DICTIONARY.md` — Q-01/Q-02/Q-03 and currency notes cite D-09…D-11.
- `architecture-review/REVIEW_REPORT.md` — §7/§8 updated: 16 questions, three P0 recommendations, owner approval
  still required.
- `README.md`, `AI_CONTEXT.md` — version 1.2 and the current decision status.

### Notes

- No decision was marked Accepted. No code, migration, dependency or configuration was created or modified.

## [1.1.0] — 2026-12-04

### Added — architecture review

- `architecture-review/REVIEW_REPORT.md` — review scope, findings AR-01…AR-26, risk classification, readiness verdict.
- `architecture-review/DATABASE_REVIEW.md` — entity, constraint, index, precision and lifecycle review.
- `architecture-review/SECURITY_REVIEW.md` — authN/authZ, company isolation, Telegram, upload, logging, retention.
- `architecture-review/SEARCH_ARCHITECTURE_REVIEW.md` — normalization, transliteration, ranking, benchmark protocol.
- `architecture-review/ARCHITECTURE_DECISIONS.md` — D-01…D-08, all **Proposed**, with alternatives and consequences.
- `architecture-review/REMEDIATION_PLAN.md` — RM-01…RM-38 in P0–P3 with acceptance criteria.
- `architecture-review/OPEN_QUESTIONS.md` — Q-01…Q-14 with defaults and blocked work.
- `architecture-review/REVIEW_CHANGELOG.md` — per-file change record and consistency checklist.

### Changed — remediation of existing documents

- Database: company-owned FKs, partial unique indexes per offer scope, offer lifecycle vs. derived freshness,
  dimension/base-unit/packaging model, subscription `pending_activation`, `user_permissions`, region invariant,
  merge algorithm, missing constraints and indexes, phantom table removal.
- Backend: module corrections, session `auth_method` instead of `telegram_init`, one `X-Company-Id` rule,
  subscription/payment state machines, plan-limit enforcement, error-code wording.
- Architecture, API, requirements and integrations aligned with the above; Telegram verification, replay and
  revocation rules completed; search acceptance criteria made measurable.

### Notes

- No application code, migrations, dependencies or configuration were created or modified.
- ADR-003 and ADR-005 were re-read against the review; their status remains Proposed.
- Three owner decisions block the first migration: branch pricing (Q-01), currency (Q-02), offer precedence (Q-03).

## [1.0.0] — 2026-12-03

### Added — documentation baseline

**Root**
- `README.md` — documentation index, labels, project summary.
- `AI_CONTEXT.md` — project memory for AI agents.
- `PROJECT_OVERVIEW.md` — product, market, users, model.
- `GLOSSARY.md` — domain and technical vocabulary.
- `CHANGELOG.md` — this file.
- `DOCUMENTATION_AUDIT.md` — coverage audit and open issues.

**Requirements**
- `BUSINESS_REQUIREMENTS.md` — BR-001…BR-049 + conflict register.
- `FUNCTIONAL_REQUIREMENTS.md` — FR-001…FR-101.
- `NON_FUNCTIONAL_REQUIREMENTS.md` — NFR-001…NFR-020.
- `USER_ROLES_AND_PERMISSIONS.md` — 8 roles, permission matrix.
- `MVP_SCOPE.md` — in / later / excluded.
- `ACCEPTANCE_CRITERIA.md` — AC-01…AC-15 + delivery conditions.

**Architecture**
- `SYSTEM_ARCHITECTURE.md`, `BACKEND_ARCHITECTURE.md`, `FRONTEND_ARCHITECTURE.md`,
  `TELEGRAM_ARCHITECTURE.md`, `DATA_FLOW.md`, `SECURITY_ARCHITECTURE.md`.

**Database**
- `DATABASE_DESIGN.md`, `ENTITY_RELATIONSHIPS.md`, `ER_DIAGRAM.md`, `DATABASE_RULES.md`,
  `DATA_DICTIONARY.md`.

**Backend**
- `MODULES.md` (27 modules), `BUSINESS_LOGIC.md`, `AUTHENTICATION.md`, `AUTHORIZATION.md`,
  `BACKGROUND_JOBS.md`, `ERROR_HANDLING.md`.

**Frontend**
- `APPLICATION_STRUCTURE.md`, `ROUTING.md`, `COMPONENT_ARCHITECTURE.md`, `STATE_MANAGEMENT.md`,
  `RESPONSIVE_DESIGN.md`.

**API**
- `API_OVERVIEW.md`, `API_CONVENTIONS.md`, `AUTH_ENDPOINTS.md`, `PRODUCT_ENDPOINTS.md`,
  `DEALER_ENDPOINTS.md`, `ADMIN_ENDPOINTS.md`.

**UI/UX**
- `SCREEN_INVENTORY.md` (41 screens), `USER_FLOWS.md` (12 flows), `NAVIGATION_MAP.md`.

**Integrations**
- `TELEGRAM.md`, `STORAGE.md`, `SMS.md`, `MAPS.md`, `PAYMENT_PROVIDERS.md`.

**Infrastructure**
- `DEPLOYMENT.md`, `DOCKER.md`, `ENVIRONMENT_VARIABLES.md`, `CI_CD.md`, `BACKUP_AND_RECOVERY.md`,
  `MONITORING.md`.

**Testing**
- `TESTING_STRATEGY.md`, `TEST_CASES.md`, `QUALITY_GATES.md`.

**Roadmap**
- `DEVELOPMENT_ROADMAP.md`, `MVP.md`, `FUTURE_PHASES.md`.

**Decisions**
- `ADR-001-TECHNOLOGY-STACK.md`, `ADR-002-MODULAR-MONOLITH.md`, `ADR-003-DATABASE-DESIGN.md`,
  `ADR-004-TELEGRAM-MINI-APP.md`, `ADR-005-SEARCH-STRATEGY.md`.

### Notes
- All ADRs are **Proposed**, pending project-owner approval.
- The Telegram Mini App is documented as an MVP extension from the task-owner brief (`[FROM_TASK_BRIEF]`).
- No application code, dependencies, migrations or configuration were created or modified.
- The original PDF was not modified.

## Unreleased

### Planned
- Project-owner decisions on open questions.
- ADR status updates from Proposed to Accepted.
- Implementation of the database schema (stage 2).
