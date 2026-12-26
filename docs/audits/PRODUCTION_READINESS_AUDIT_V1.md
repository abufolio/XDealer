# Production Readiness Audit V1

Date: 2026-12-23

Repository: `~/Projects/XDealer`

Audit scope: complete platform, including API, web, database schema, Docker, Nginx, CI, tests, and operational readiness.

Audit mode: read-only. No application source, schema, migration, infrastructure, production system, or provider was changed. The only artifact created is this report.

## 1. Executive summary

XDealer has a comparatively strong security-oriented codebase for an early-stage B2B platform. The API uses fail-closed authentication and authorization, trusted-proxy identity handling, durable OTP rate limiting, PostgreSQL persistence, and structured error responses. The web client keeps tokens in memory and disables credentialed cross-origin requests.

The platform is not ready for a production pilot in Namangan. The largest blockers are operational and infrastructure gaps rather than a single obvious application defect:

- Production infrastructure has not been verified. `TRUSTED_PROXY_CIDRS`, Nginx socket peer identity, firewall rules, and direct API-origin protection remain unverified.
- Live DevSMS delivery has not been verified. Only dummy-value validation and controlled fake-provider behavior have been tested.
- Database migrations and custom SQL constraints have not been verified in a production-like database. The schema is explicitly not frozen.
- No backup, restore, monitoring, alerting, or rollback procedure is documented or verified.
- The production CORS origin map is empty by default and must be populated before browser traffic.
- OTP ambiguous delivery can still result in duplicate SMS.
- CI does not run PostgreSQL integration tests.

Verdict summary:

- Security Readiness: CONDITIONAL PASS
- Backend Reliability: CONDITIONAL PASS
- Database Readiness: FAIL
- Infrastructure Readiness: NOT VERIFIED
- Frontend Acceptance: CONDITIONAL PASS
- Operational Readiness: FAIL
- Overall Production Readiness: FAIL

## 2. Architecture overview

### 2.1 Applications and packages

- `apps/api`: NestJS API, PostgreSQL via Prisma.
- `apps/web`: Next.js web application.
- `packages/shared`: framework-independent contracts.
- `packages/config`: TypeScript and ESLint tooling.

Evidence:

- `pnpm-workspace.yaml` declares `apps/*` and `packages/*`.
- `package.json` defines root scripts for build, typecheck, lint, test, and boundary checks.
- `.dependency-cruiser.cjs` enforces no cycles, no app-to-app imports, and no shared-to-app imports.

### 2.2 Backend modules

The API contains modules for:

- `auth`
- `companies`
- `company-members`
- `admin`
- `products`
- `dealer-offers`
- `store-search`
- `contact-events`
- `audit`
- `health`
- `prisma`

Evidence:

- `apps/api/src/app.module.ts`
- `apps/api/src/auth/auth.module.ts`
- `apps/api/src/companies/companies.module.ts`
- `apps/api/src/admin/admin.module.ts`

### 2.3 Database

The schema defines 24 models and one enum. It includes identity, tenancy, authorization, OTP, audit, products, dealer offers, and contact events.

Evidence:

- `apps/api/prisma/schema.prisma`
- Three migrations exist under `apps/api/prisma/migrations`.

### 2.4 Infrastructure

Production Docker Compose defines API, web, and Nginx services. PostgreSQL is external and is not part of the Compose stack.

Evidence:

- `docker/production/docker-compose.yml`
- `docker/production/Dockerfile.api`
- `docker/production/nginx/default.conf`

### 2.5 CI

CI runs dependency installation, Prisma generation, boundary checks, build, typecheck, lint, and unit tests. It does not run PostgreSQL integration tests.

Evidence:

- `.github/workflows/ci.yml`

## 3. Security findings

### SEC-001 — Production proxy trust is not verified on the real host

- Severity: P0
- Evidence: `docker/production/docker-compose.yml` sets `TRUSTED_PROXY_CIDRS: "${TRUSTED_PROXY_CIDRS:?...}"`; `apps/api/src/common/trusted-proxy.ts` implements socket-peer trust; `apps/api/src/common/trusted-proxy.test.ts`.
- Actual behavior: The API trusts `X-Forwarded-For` only when the TCP peer is in the configured CIDR list. The production value must be measured from the real Nginx socket peer.
- Expected behavior: `TRUSTED_PROXY_CIDRS` contains only the real Nginx peer address or CIDR.
- Failure scenario: An incorrect value can either reject all proxied traffic or trust an attacker-controlled peer.
- Business impact: Authentication identity and rate-limit identity can be spoofed or unavailable.
- Remediation: Measure the production Nginx socket peer and set the variable before enabling traffic.
- Required verification: Production proxy smoke test with forged headers.
- Owner approval: yes.
- Schema migration: no.
- External operator action: yes.

### SEC-002 — Direct API-origin protection is not verified

- Severity: P0
- Evidence: `docker/production/docker-compose.yml` places API on `api-net`; `data-net` has `internal: false`; Nginx is the only service on `api-net` and `web-net`.
- Actual behavior: The intended isolation depends on Docker network rules and host firewall. This has not been verified on the production host.
- Expected behavior: Only Nginx can reach the API container port; PostgreSQL is reachable only from approved API hosts.
- Failure scenario: A misconfigured host firewall exposes the API or database directly.
- Business impact: Bypass of Nginx rate limits and trusted-proxy controls.
- Remediation: Verify host firewall and container port exposure.
- Required verification: Network scan from an external host.
- Owner approval: yes.
- Schema migration: no.
- External operator action: yes.

### SEC-003 — Live DevSMS delivery is not verified

- Severity: P0
- Evidence: `apps/api/src/auth/devsms-otp-delivery.provider.ts`; `apps/api/src/config/env.ts` lines 848-900; `apps/api/src/auth/devsms-otp-delivery.provider.test.ts`.
- Actual behavior: Configuration validation and response handling are tested with dummy values. No real SMS has been sent.
- Expected behavior: One controlled production OTP request results in exactly one accepted DevSMS delivery.
- Failure scenario: A provider response shape or credential issue prevents all logins.
- Business impact: Users cannot authenticate.
- Remediation: Have an operator perform one controlled live OTP request and inspect redacted logs.
- Required verification: Controlled live SMS test with one phone number.
- Owner approval: yes.
- Schema migration: no.
- External operator action: yes.

### SEC-004 — Ambiguous OTP delivery can cause duplicate SMS

- Severity: P1
- Evidence: `apps/api/src/auth/otp.service.ts` lines 95-135; `apps/api/src/auth/otp.repository.ts` lines 25-70; `apps/api/prisma/schema.prisma` model `OtpCode`.
- Actual behavior: On an `unknown` delivery outcome, the OTP row remains valid. After the 60-second resend cooldown, a new request supersedes it and sends a new SMS with a new idempotency key.
- Expected behavior: A delivery that may already have been accepted must not be followed by another SMS for the same phone.
- Failure scenario: DevSMS accepts the first request but returns an ambiguous response; the user then requests another code and receives two SMS messages.
- Business impact: User confusion, cost, and possible use of a superseded code.
- Remediation: Add delivery state to `otp_codes` and prevent retry while an earlier delivery is ambiguous, or extend the resend cooldown to the OTP TTL for ambiguous outcomes.
- Required verification: Integration test for unknown outcome followed by resend.
- Owner approval: yes.
- Schema migration: yes.
- External operator action: no.

### SEC-005 — Production CORS origin map is empty by default

- Severity: P1
- Evidence: `docker/production/nginx/default.conf` lines 13-17; `$allowed_origin` map defaults to empty.
- Actual behavior: No browser origin is allowed unless an operator edits the Nginx configuration.
- Expected behavior: Each approved production origin is explicitly listed.
- Failure scenario: Browser login and API calls fail in production.
- Business impact: Web application cannot call the API.
- Remediation: Add approved origins to the map before deployment.
- Required verification: Browser CORS smoke test.
- Owner approval: yes.
- Schema migration: no.
- External operator action: yes.

### SEC-006 — Authorization model still has open owner decisions

- Severity: P1
- Evidence: `apps/api/src/common/authorization.ts` lines 19-28; `apps/api/src/admin/admin.service.ts` lines 43-52 and 160-175.
- Actual behavior: The comments state that Q-Identity-07 and Q-Identity-08 rules are still open. Platform-role self-grant is not restricted.
- Expected behavior: Only a Super Admin may grant individual permissions, and self-grant policy is explicit.
- Failure scenario: An authorized operator with `role:manage` grants themselves or others excessive permissions.
- Business impact: Privilege escalation risk.
- Remediation: Close the owner decisions and implement the missing rules.
- Required verification: Authorization tests for self-grant and grant boundaries.
- Owner approval: yes.
- Schema migration: no.
- External operator action: no.

### SEC-007 — Frontend session is memory-only

- Severity: P2
- Evidence: `apps/web/src/providers/SessionProvider.tsx` lines 16-24; `apps/web/src/lib/api/client.ts` lines 1-18 and 30-35.
- Actual behavior: Tokens are held in memory and cleared on page reload. Cookie transport is not implemented.
- Expected behavior: Production browser token transport is decided and implemented, or the limitation is accepted for the pilot.
- Failure scenario: Users lose their session on reload and must repeat OTP login.
- Business impact: Poor user experience; refresh-token rotation is not exercised by browser reload.
- Remediation: Decide and implement production browser token transport.
- Required verification: Browser E2E session persistence test.
- Owner approval: yes.
- Schema migration: no.
- External operator action: no.

### SEC-008 — Access token signing key files require correct host permissions

- Severity: P1
- Evidence: `docker/production/docker-compose.yml` mounts signing key and keyring read-only and states UID/GID 1000 mode 0400.
- Actual behavior: The application reads these files at startup. Incorrect ownership or mode will prevent startup.
- Expected behavior: Files are owned by UID/GID 1000 and mode 0400.
- Failure scenario: API fails to start or key material is readable by other users.
- Business impact: Authentication unavailable or secret exposure.
- Remediation: Verify file ownership and permissions during deployment.
- Required verification: Container startup and permission check.
- Owner approval: yes.
- Schema migration: no.
- External operator action: yes.

## 4. Reliability findings

### REL-001 — PostgreSQL integration tests are not in CI

- Severity: P1
- Evidence: `.github/workflows/ci.yml` runs `pnpm test` only; `apps/api/package.json` defines `test:pg`.
- Actual behavior: Database-dependent behavior is tested locally or manually, not in CI.
- Expected behavior: PostgreSQL integration tests run in CI with a disposable database.
- Failure scenario: A schema or SQL behavior regression reaches production.
- Business impact: Authentication, authorization, and OTP failures.
- Remediation: Add a CI job with a PostgreSQL service container.
- Required verification: CI run with `test:pg`.
- Owner approval: yes.
- Schema migration: no.
- External operator action: no.

### REL-002 — Refresh-token rotation concurrency is not proven on PostgreSQL

- Severity: P1
- Evidence: `apps/api/src/auth/refresh-token.repository.ts` lines 13-20 and 155-175; `apps/api/src/auth/refresh-token.pg.test.ts`.
- Actual behavior: The code uses an atomic compare-and-set predicate and documents that real-database proof is still required.
- Expected behavior: Two concurrent rotations of the same token result in one success and one reuse detection.
- Failure scenario: Both requests succeed or reuse detection fails.
- Business impact: Session hijacking or account lockout.
- Remediation: Run a concurrent PostgreSQL integration test.
- Required verification: Two parallel refresh requests in a disposable database.
- Owner approval: no.
- Schema migration: no.
- External operator action: no.

### REL-003 — Contact rate limiting is in-memory only

- Severity: P2
- Evidence: `apps/api/src/contact-events/contact-rate-limiter.ts` lines 1-20.
- Actual behavior: Distributed limiting is explicitly not implemented.
- Expected behavior: Rate limits work across multiple API instances.
- Failure scenario: A single user can exceed limits by hitting different instances.
- Business impact: Contact spam and database growth.
- Remediation: Implement durable or shared rate limiting before horizontal scaling.
- Required verification: Multi-instance test.
- Owner approval: no.
- Schema migration: maybe.
- External operator action: no.

### REL-004 — Graceful shutdown behavior is not verified

- Severity: P2
- Evidence: `apps/api/src/main.ts`; `docker/production/docker-compose.yml` sets `stop_grace_period: 30s`.
- Actual behavior: NestJS default shutdown hooks may not be enabled. This was not verified.
- Expected behavior: In-flight requests complete and database connections close cleanly.
- Failure scenario: Abrupt termination during deployment.
- Business impact: Failed user requests.
- Remediation: Enable and test shutdown hooks.
- Required verification: Container stop test.
- Owner approval: no.
- Schema migration: no.
- External operator action: no.

### REL-005 — Health readiness checks only the database

- Severity: P2
- Evidence: `apps/api/src/health/health.controller.ts` lines 20-35.
- Actual behavior: Readiness reports storage as `not_configured` and does not check OTP, authorization, or provider dependencies.
- Expected behavior: Readiness reflects all critical dependencies or clearly scopes its claim.
- Failure scenario: API reports ready while a critical dependency is unavailable.
- Business impact: Traffic routed to an unhealthy instance.
- Remediation: Either keep the documented scope or add dependency checks.
- Required verification: Readiness probe test with database outage.
- Owner approval: no.
- Schema migration: no.
- External operator action: no.

## 5. Database findings

### DB-001 — Database migration replay verified and owner-accepted (CLOSED)

- Severity: P0
- Evidence: `apps/api/prisma/schema.prisma` header states schema is not frozen; `apps/api/prisma/migrations` contains three migrations. Isolated disposable PostgreSQL 16 drill (report: `docs/database/DB_001_CLEAN_MIGRATION_DRILL_REPORT_V1.md`) applied all three migrations cleanly to an empty database; all inventory counts matched; `pnpm test:pg` passed (12 files, 130 tests); second deployment was a no-op. Owner acceptance recorded 2026-12-25.
- Actual behavior: Migration reproducibility is verified and owner-accepted. Database Freeze remains NO-GO and is separate from migration replay.
- Expected behavior: A reviewed migration set applies cleanly to an empty production database.
- Failure scenario: Production deployment fails during migration.
- Business impact: No Database Freeze or production deployment authorization granted by this closure.
- Remediation: Complete (owner-accepted 2026-12-25). Database Freeze decision remains separate and NO-GO.
- Required verification: Disposable migration drill (completed and owner-accepted).
- Owner approval: yes (recorded 2026-12-25).
- Schema migration: yes.
- External operator action: no.

### DB-002 — Custom CHECK constraints implemented and owner-accepted (CLOSED)

- Severity: P1
- Evidence: `apps/api/prisma/schema.prisma` final section lists 14 CHECK constraints as custom SQL only. The first migration (`20261221102741_add_mvp_business_models`) creates 8 of them for `products` and `dealer_offers`; the third migration (`20261223120000_add_otp_rate_limit_attempts`) creates 3 for `otp_rate_limit_attempts`. The remaining 6 (users deleted_at/status, user_roles and user_permissions revoke pairs, user_permissions no-self-grant, companies dealer STIR, audit_logs actor type) are not created by any migration.
- Actual behavior: 17 of 17 documented CHECK constraints are enforced in PostgreSQL. Migration `20261226120000_add_identity_company_audit_check_constraints` adds the six remaining identity/audit/company constraints. Compatibility review, implementation report and CI verification are recorded. Corrected 2026-12-26: DB-002 CLOSED — owner-accepted; 13 PG test files / 144 tests pass; CI run `51909649176` successful.
- Expected behavior: All documented CHECK constraints exist in the database.
- Failure scenario: Invalid business data can be inserted for the 6 unconstrained identity/audit/company cases.
- Business impact: Data integrity failures.
- Remediation: Complete (owner-accepted 2026-12-26). The six constraints were added in one additive migration with 14 constraint tests. Target-database read-only preflight is still mandatory before any real deployment.
- Required verification: Preflight data checks, constraint violation tests for each constraint, disposable migration replay (all completed in disposable PostgreSQL 16; CI applies all four migrations).
- Owner approval: yes (implementation and closure accepted 2026-12-26).
- Schema migration: yes.
- External operator action: no.

### DB-003 — Partial unique indexes verified (migration replay confirmed; COMPLETE)

- Severity: P1
- Evidence: `apps/api/prisma/schema.prisma` uses `where: raw(...)` partial unique indexes; the first migration creates 5 partial unique indexes (`users_phone_active_unique`, `user_roles_active_unique`, `user_permissions_global_unique`, `user_permissions_company_unique`, `dealer_offers_company_product_active_unique`). Disposable PostgreSQL verification (`test:pg`) inspected all 5 index names and predicates. DB-001 migration replay (2026-12-25, owner-accepted) confirmed all 5 indexes exist with exact names, columns and predicates in a freshly migrated database; duplicate rejection and Prisma P2002 index-name exposure verified.
- Actual behavior: Partial unique indexes are implemented in migration SQL, verified by name and predicate in a disposable PostgreSQL 16 database, and migration replay is confirmed. PostgreSQL 23505 and Prisma P2002 behavior with exact index-name exposure is recorded.
- Expected behavior: Partial indexes exist with the documented names and predicates.
- Failure scenario: Unique-constraint retry logic fails because constraint names differ.
- Business impact: Duplicate permission or offer rows.
- Remediation: Complete. No further action required.
- Current status (2026-12-26): COMPLETE — migration replay confirmed. CI now applies all four committed migrations with `prisma migrate deploy` and verifies `prisma migrate status`.
- Required verification: `test:pg` plus direct index inspection (done); migration replay (DB-001, done).
- Owner approval: no.
- Schema migration: yes (replay verification only; no schema change).
- External operator action: no.

### DB-004 — Audit append-only is application-level only

- Severity: P1
- Evidence: `apps/api/prisma/schema.prisma` audit model notes; no database role grants in migrations.
- Actual behavior: Audit writes are expected to use a write-only role, but role grants are not implemented.
- Expected behavior: Database roles enforce append-only audit behavior.
- Failure scenario: A compromised application credential can update or delete audit rows.
- Business impact: Loss of audit integrity.
- Remediation: Implement and verify database roles in the migration stage.
- Required verification: Permission test as audit role.
- Owner approval: yes.
- Schema migration: yes.
- External operator action: no.

### DB-005 — OTP and grant tables lack delivery and attempt-state columns

- Severity: P1
- Evidence: `apps/api/prisma/schema.prisma` models `OtpCode` and `VerificationGrant`; `apps/api/src/auth/otp.service.ts`.
- Actual behavior: There is no delivery status column. Rejected delivery deletes the OTP, but unknown delivery leaves it valid.
- Expected behavior: Delivery state is persisted or the lifecycle prevents duplicate SMS.
- Failure scenario: Duplicate SMS and ambiguous verification state.
- Business impact: User confusion and SMS cost.
- Remediation: Design and migrate delivery-state columns before changing OTP lifecycle semantics.
- Required verification: Integration test for ambiguous delivery.
- Owner approval: yes.
- Schema migration: yes.
- External operator action: no.

### DB-006 — Several required-field defaults remain unresolved

- Severity: P2
- Evidence: `apps/api/prisma/schema.prisma` comments for `User.status`, `Company.status`, `CompanyMember.status`, and `CompanyBranch` booleans.
- Actual behavior: These fields have no documented defaults.
- Expected behavior: Defaults are either approved or explicitly supplied by application code.
- Failure scenario: An insert omits a required field and fails.
- Business impact: Runtime errors during company or user creation.
- Remediation: Close owner decisions or document application-side defaults.
- Required verification: Creation tests for each entity.
- Owner approval: yes.
- Schema migration: maybe.
- External operator action: no.

## 6. Infrastructure findings

### INF-001 — Production Nginx TLS paths are placeholders

- Severity: P0
- Evidence: `docker/production/nginx/default.conf` lines 32-33 and comments.
- Actual behavior: Certificate paths must be replaced by mounted production files.
- Expected behavior: Valid TLS certificate and key are mounted.
- Failure scenario: Nginx fails to start or serves invalid TLS.
- Business impact: No secure public access.
- Remediation: Mount production certificate files.
- Required verification: TLS handshake test.
- Owner approval: yes.
- Schema migration: no.
- External operator action: yes.

### INF-002 — Nginx health check uses HTTPS on loopback

- Severity: P2
- Evidence: `docker/production/docker-compose.yml` Nginx healthcheck calls `https://127.0.0.1/api/v1/health`.
- Actual behavior: The check may fail if the certificate does not cover localhost or if TLS is misconfigured.
- Expected behavior: Health check matches the deployed TLS configuration.
- Failure scenario: Container marked unhealthy despite running service.
- Business impact: Unnecessary restarts.
- Remediation: Review and adjust the health check.
- Required verification: Compose health status.
- Owner approval: no.
- Schema migration: no.
- External operator action: no.
- Remediation status (2026-12-24): **COMPLETE (implemented and locally validated; production Compose health status not verified)**. The health check no longer uses loopback HTTPS or `--no-check-certificate`. `docker/production/nginx/default.conf` now has a loopback-only listener on `127.0.0.1:8081` with `location = /healthz` proxying to `http://api:4000/api/v1/health`. `docker/production/docker-compose.yml` now runs `wget -q -O /dev/null http://127.0.0.1:8081/healthz`. `scripts/production-compose-policy.mjs` and `scripts/verify-production-compose.mjs` reject missing healthchecks, loopback HTTPS or certificate-bypass flags, and wrong targets with three negative cases. `scripts/verify-production-nginx-health.mjs` verified on a disposable local Docker topology that Docker health status becomes `healthy` with a certificate that does not cover `127.0.0.1`, the listener is not reachable from another container, and health status becomes `unhealthy` when the API upstream stops. Evidence is local repository and disposable local Docker only; see roadmap §16.

### INF-003 — No backup or restore procedure is documented

- Severity: P0
- Evidence: Repository search found no backup or restore scripts or runbooks.
- Actual behavior: PostgreSQL is external and no backup process is documented in the repository.
- Expected behavior: Scheduled backups and a tested restore procedure exist.
- Failure scenario: Data loss with no recovery path.
- Business impact: Business interruption and data loss.
- Remediation: Create backup and restore runbooks and test them.
- Required verification: Restore drill in a disposable database.
- Owner approval: yes.
- Schema migration: no.
- External operator action: yes.

### INF-004 — No monitoring or alerting is documented

- Severity: P0
- Evidence: No monitoring, alerting, or error-tracking configuration found in the repository.
- Actual behavior: Operational visibility is not defined.
- Expected behavior: Logs, metrics, alerts, and error tracking are configured.
- Failure scenario: Outages or SMS failures go unnoticed.
- Business impact: Extended downtime and poor user experience.
- Remediation: Define monitoring and alerting before pilot.
- Required verification: Alert test.
- Owner approval: yes.
- Schema migration: no.
- External operator action: yes.

### INF-005 — No deployment or rollback procedure is documented

- Severity: P1
- Evidence: No deployment or rollback runbook found in the repository.
- Actual behavior: Operators must infer deployment steps.
- Expected behavior: Documented build, deploy, verify, and rollback steps exist.
- Failure scenario: Failed deployment cannot be recovered quickly.
- Business impact: Extended downtime.
- Remediation: Add an operational runbook.
- Required verification: Dry-run deployment.
- Owner approval: yes.
- Schema migration: no.
- External operator action: yes.

### INF-006 — Container resource limits are not defined

- Severity: P2
- Evidence: `docker/production/docker-compose.yml` has no `deploy.resources.limits`.
- Actual behavior: Containers can consume unbounded host resources.
- Expected behavior: CPU and memory limits are set.
- Failure scenario: One service exhausts host resources.
- Business impact: Platform instability.
- Remediation: Add resource limits.
- Required verification: Compose config validation.
- Owner approval: no.
- Schema migration: no.
- External operator action: no.
- Remediation status (2026-12-24): **COMPLETE (implemented, locally validated, and Docker Engine runtime limits verified on the local development host)**. `docker/production/docker-compose.yml` now sets positive CPU and memory limits under `deploy.resources.limits` for `api` (1.00 CPU, 512 MiB), `web` (0.50 CPU, 512 MiB), and `nginx` (0.25 CPU, 128 MiB). `pnpm test:compose` validates the real `docker compose config --format json` output with placeholder-only environment values and 6 negative cases. A separate temporary fixture using the extracted limits and the local `node:24.24.0-alpine` image verified Docker `HostConfig.Memory`/`NanoCpus` and cgroup v2 `memory.max`/`cpu.max` for all three services on Docker Engine 29.10.2 (Compose v5.8.1, cgroup v2). Evidence is local repository, local Compose configuration validation, and local Docker Engine runtime verification only; production host sizing and production runtime enforcement are not measured. See roadmap §15.

## 7. Frontend findings

### FE-001 — Browser session does not survive reload

- Severity: P2
- Evidence: `apps/web/src/lib/api/client.ts` lines 1-18; `apps/web/src/providers/SessionProvider.tsx`.
- Actual behavior: Tokens are memory-only.
- Expected behavior: Production browser token transport is decided.
- Failure scenario: Reload requires a new OTP login.
- Business impact: User friction.
- Remediation: Decide production transport or document pilot limitation.
- Required verification: Browser E2E reload test.
- Owner approval: yes.
- Schema migration: no.
- External operator action: no.

### FE-002 — E2E tests are not in CI

- Severity: P1
- Evidence: `.github/workflows/ci.yml`; `package.json` scripts `test:e2e` and `test:e2e:mock`.
- Actual behavior: Web E2E tests are not part of CI.
- Expected behavior: Critical user flows are tested in CI.
- Failure scenario: UI regression reaches production.
- Business impact: Broken login or dealer workflows.
- Remediation: Add E2E job to CI.
- Required verification: CI E2E run.
- Owner approval: yes.
- Schema migration: no.
- External operator action: no.

### FE-003 — Frontend API base URL uses public configuration only

- Severity: P2
- Evidence: `apps/web/src/lib/api/client.ts` lines 118-145.
- Actual behavior: Only `NEXT_PUBLIC_API_BASE_URL` is used. This is appropriate for browser code.
- Expected behavior: No server secrets are exposed.
- Failure scenario: None identified.
- Business impact: None.
- Remediation: None.
- Required verification: Build inspection.
- Owner approval: no.
- Schema migration: no.
- External operator action: no.

## 8. Operations findings

### OPS-001 — Structured logging exists, but log aggregation is not documented

- Severity: P2
- Evidence: `apps/api/src/logging/logger.ts`; `apps/api/src/logging/redaction.ts`.
- Actual behavior: Logs are structured and redact sensitive keys.
- Expected behavior: Logs are collected and retained.
- Failure scenario: Incidents cannot be investigated after the fact.
- Business impact: Slow incident response.
- Remediation: Configure log collection and retention.
- Required verification: Log query test.
- Owner approval: yes.
- Schema migration: no.
- External operator action: yes.

### OPS-002 — No incident response runbook exists

- Severity: P1
- Evidence: No incident response document found in the repository.
- Actual behavior: Incident handling is undefined.
- Expected behavior: A runbook covers SMS outage, database outage, and auth failures.
- Failure scenario: Slow or inconsistent incident response.
- Business impact: Extended downtime.
- Remediation: Create an incident response runbook.
- Required verification: Tabletop exercise.
- Owner approval: yes.
- Schema migration: no.
- External operator action: no.

## 9. Test coverage assessment

Implemented and locally tested:

- Environment configuration validation.
- OTP rate-limiter unit and PostgreSQL integration tests.
- DevSMS provider unit tests.
- Authentication, authorization, company, product, dealer offer, store search, contact event, and admin tests.
- Frontend component and flow tests.

Not verified:

- PostgreSQL integration tests in CI.
- Live DevSMS delivery.
- Production infrastructure.
- Database migration replay.
- Concurrent refresh-token rotation on PostgreSQL.
- Browser E2E in CI.

Evidence:

- `apps/api/src/auth/otp-rate-limit.pg.test.ts`
- `apps/api/src/auth/otp.pg.test.ts`
- `apps/api/src/auth/refresh-token.pg.test.ts`
- `.github/workflows/ci.yml`

## 10. Production blockers

P0 blockers:

1. `SEC-001`: Production trusted proxy CIDRs are not verified.
2. `SEC-002`: Direct API-origin protection is not verified.
3. `SEC-003`: Live DevSMS delivery is not verified.
4. `DB-001`: Database migration and schema readiness are not verified.
5. `INF-001`: Production TLS files are placeholders.
6. `INF-003`: No backup or restore procedure.
7. `INF-004`: No monitoring or alerting.

P1 blockers:

1. `SEC-004`: Ambiguous OTP delivery can cause duplicate SMS.
2. `SEC-005`: Empty production CORS origin map.
3. `SEC-006`: Open authorization owner decisions.
4. `SEC-008`: Signing key file permissions.
5. `REL-001`: PostgreSQL tests not in CI.
6. `REL-002`: Concurrent refresh rotation unproven.
7. `DB-002`: Custom CHECK constraints missing — CLOSED, owner-accepted 2026-12-26 (all 17 constraints now enforced).
8. `DB-003`: Partial unique indexes unverified — COMPLETE (migration replay confirmed).
9. `DB-004`: Audit append-only not database-enforced.
10. `DB-005`: No delivery state for OTP.
11. `INF-005`: No deployment or rollback procedure.
12. `FE-002`: Web E2E not in CI.
13. `OPS-002`: No incident response runbook.

## 11. Prioritized remediation roadmap

Phase 1 — Production infrastructure and secrets:

1. Measure production Nginx socket peer and set `TRUSTED_PROXY_CIDRS`.
2. Verify firewall and direct API-origin protection.
3. Mount production TLS certificate and key.
4. Verify signing key ownership and permissions.
5. Populate Nginx CORS origin map.
6. Configure monitoring, alerting, logging, and backups.

Phase 2 — Database readiness:

1. Complete migration review.
2. Run a clean-database migration drill.
3. Verify partial unique indexes and constraint names.
4. Add reviewed CHECK constraints and audit role grants.
5. Design OTP delivery-state migration if duplicate SMS must be prevented.

Phase 3 — Provider and security verification:

1. Perform one controlled live DevSMS OTP request.
2. Inspect redacted logs for secrets and OTP codes.
3. Close authorization owner decisions.
4. Add concurrent refresh-token rotation test.

Phase 4 — CI and operations:

1. Add PostgreSQL integration tests to CI.
2. Add web E2E tests to CI.
3. Create deployment, rollback, and incident response runbooks.
4. Perform a restore drill.

## Final readiness gates

- Security Readiness: CONDITIONAL PASS
- Backend Reliability: CONDITIONAL PASS
- Database Readiness: FAIL
- Infrastructure Readiness: NOT VERIFIED
- Frontend Acceptance: CONDITIONAL PASS
- Operational Readiness: FAIL
- Overall Production Readiness: FAIL

The platform may be suitable for a controlled internal test after Phase 1 and Phase 2 are complete. It is not suitable for a public or customer-facing pilot until all P0 items are closed and verified.

## 12. Verification addendum (2026-12-24)

This addendum preserves the historical audit above and records later verification evidence. It does not erase or rewrite the original findings.

### Hosted CI reconciliation

- Branch: `chore/production-readiness-remediation`
- Run: https://github.com/abufolio/XDealer/actions/runs/51558947974
- Commit: `f4619f4ac0aaeefbea36bde8f0516abae516e35e`
- `verify`: SUCCESS
- `api-postgres`: SUCCESS (12 PostgreSQL test files, 130 tests)
- `web-e2e`: SUCCESS (13 mocked E2E tests)
- Overall run: SUCCESS

### Updated finding status

- REL-001 (PostgreSQL integration tests in CI): now COMPLETE. Hosted `api-postgres` job passed.
- FE-002 (Web E2E tests in CI): now COMPLETE. Hosted `web-e2e` job passed.
- The CI workflow now runs three jobs: `verify`, `api-postgres`, and `web-e2e`. The `verify` job passes after the §13 baseline restoration. PostgreSQL and mocked web E2E run in disposable environments and require no production access.

### Findings that remain open or not verified

- All seven P0 findings remain open or NOT VERIFIED: SEC-001, SEC-002, SEC-003, DB-001, INF-001, INF-003, INF-004.
- P1 findings remain open except REL-001, REL-002, and FE-002, which are now COMPLETE.
- P2 findings remain open except REL-004, REL-005, INF-002, and INF-006, which are COMPLETE.
- OPS-002 now has a repository draft runbook (`docs/infrastructure/INCIDENT_RESPONSE.md`), but it remains PARTIALLY COMPLETE because owner review and a tabletop exercise are still required.
- INF-005 now has a reconciled deployment document (`docs/infrastructure/DEPLOYMENT.md`), but it remains PARTIALLY COMPLETE because an approved non-production deployment dry run is still required.
- No production infrastructure, provider, backup, monitoring, migration, or owner-decision item is marked verified without production evidence.

### Overall verdict

Overall Production Readiness remains FAIL. Hosted CI success for REL-001 and FE-002 does not close any P0 finding.

### Ranked next-wave engineering plan (repo-only, no owner/production/schema/secrets)

The documentation drafts for OPS-002 and INF-005 now exist. The remaining work below is acceptance and verification work, not drafting.

1. OPS-002 (P1) — Incident response runbook acceptance.
   - Status: PARTIALLY COMPLETE.
   - Remaining acceptance work:
     - Owner review of `docs/infrastructure/INCIDENT_RESPONSE.md`.
     - Assign incident commander and escalation contacts through the owner process.
     - Conduct a tabletop exercise.
     - Record exercise results and unresolved gaps.
   - Do not mark COMPLETE until the required evidence exists.
   - Validation: documentation review; tabletop exercise record; no code or schema change.
   - Owner/operator approval: required for final acceptance.

2. INF-005 (P1) — Deployment and rollback acceptance.
   - Status: PARTIALLY COMPLETE.
   - Remaining acceptance work:
     - Review the deployment procedure with the infrastructure operator.
     - Perform an approved non-production deployment dry run.
     - Verify health checks and rollback decision points.
     - Record the dry-run evidence.
   - Do not claim production deployment verification.
   - Validation: dry-run report; no production execution.
   - Owner/operator approval: required for the dry run.

3. INF-003 (P0) — Backup and restore verification.
   - Status: OPEN.
   - Remaining acceptance work:
     - Confirm RPO/RTO with the owner.
     - Select and approve the backup destination and access model.
     - Execute a disposable restore drill when an approved environment exists.
   - Keep OPEN until the required restore evidence exists.
   - Validation: restore drill report; no production backup source until approved.
   - Owner/operator approval: required for targets and production backup source.

4. INF-004 (P0) — Monitoring and alerting verification.
   - Status: OPEN.
   - Remaining acceptance work:
     - Resolve the alert-channel and monitoring ownership decisions.
     - Define operational thresholds and escalation responsibilities.
     - Verify that required alerts actually fire in an approved test environment.
   - Keep OPEN until evidence exists.
   - Validation: alert test record; no production configuration in this step.
   - Owner/operator approval: required for channel and production setup.

5. Optional CI hardening (non-finding): upload Playwright traces and reports as CI artifacts.
   - Risk: harder diagnosis of future E2E failures.
   - Scope: add artifact upload steps to `.github/workflows/ci.yml`.
   - Dependencies: none.
   - Acceptance: failed `web-e2e` run exposes trace and report.
   - Validation: CI run after change.
   - Owner/operator approval: no.

No task in this wave changes schema, migrations, production systems, secrets, or provider behavior. Production Readiness remains FAIL until P0 items are verified.