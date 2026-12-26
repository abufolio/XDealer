# Production Remediation Roadmap V1

Date: 2026-12-23

Source audit: `docs/audits/PRODUCTION_READINESS_AUDIT_V1.md`

Purpose: convert every audit finding into an executable, dependency-aware remediation register. This is a planning document. It does not modify application source code, schema, migrations, infrastructure, or production systems.

## 1. Program objective

Move XDealer from overall Production Readiness FAIL to a safely deployable Namangan pilot. The program must close all P0 findings and all P1 findings that affect security, database integrity, infrastructure, or operations before any public pilot traffic.

## 2. Execution authority classes

- A. Engineering: can be implemented in the repository.
- B. Architecture decision: requires a documented technical decision.
- C. Owner approval: requires explicit project owner approval.
- D. Operator: requires actual infrastructure, provider, or account access.
- E. Production validation: can only be verified in the actual production topology.

A task may belong to more than one class. Operator and production tasks are never treated as completed by local or disposable tests.

## 3. Remediation register

### 3.1 Security findings

| Task | Audit ID | Title | Severity | Domain | Status | Evidence | Actual risk | Proposed remediation | Acceptance criteria | Required proof | Dependencies | Blocking | Owner | Schema | Operator | Production | Complexity |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| SEC-001 | SEC-001 | Production trusted proxy CIDRs are not verified | P0 | Security | NOT VERIFIED | `docker/production/docker-compose.yml`; `apps/api/src/common/trusted-proxy.ts`; `docs/architecture-review/TRUSTED_PROXY_DEPLOYMENT_PREREQUISITES.md` | Wrong trust boundary can spoof client identity | Measure real Nginx socket peer and set `TRUSTED_PROXY_CIDRS` | Only real Nginx peer is trusted | Forged-header smoke test in production topology | Production host access | None | YES | NO | YES | YES | M |
| SEC-002 | SEC-002 | Direct API-origin protection is not verified | P0 | Infrastructure | NOT VERIFIED | `docker/production/docker-compose.yml`; networks `api-net`, `data-net` | API or database may be reachable directly | Verify firewall and container exposure | No direct external API or DB access | External network scan | SEC-001 | None | YES | NO | YES | YES | M |
| SEC-003 | SEC-003 | Live DevSMS delivery is not verified | P0 | Security/Provider | NOT VERIFIED | `apps/api/src/auth/devsms-otp-delivery.provider.ts`; `apps/api/src/config/env.ts` lines 848-900 | Users may be unable to log in | One controlled live OTP request | Exactly one accepted delivery | Redacted provider log and user receipt | Valid production config | None | YES | NO | YES | YES | S |
| SEC-004 | SEC-004 | Ambiguous OTP delivery can cause duplicate SMS | P1 | Security/Reliability | OPEN | `apps/api/src/auth/otp.service.ts` lines 95-135; `apps/api/src/auth/otp.repository.ts`; `apps/api/prisma/schema.prisma` model `OtpCode` | Duplicate SMS and superseded OTP | Add delivery state or extend resend cooldown for unknown outcomes | No new SMS while an earlier delivery remains ambiguous | Integration test for unknown outcome | Owner decision, migration design | DB-005 | YES | YES | NO | NO | L |
| SEC-005 | SEC-005 | Production CORS origin map is empty by default | P1 | Security | OPEN | `docker/production/nginx/default.conf` lines 13-17 | Browser API calls fail | Add approved origins to Nginx map | Browser login works | Browser CORS smoke test | Approved origin list | None | YES | NO | YES | YES | S |
| SEC-006 | SEC-006 | Authorization owner decisions remain open | P1 | Security | OPEN | `apps/api/src/common/authorization.ts` lines 19-28; `apps/api/src/admin/admin.service.ts` lines 43-52, 160-175 | Privilege escalation risk | Close Q-Identity-07 and Q-Identity-08 and implement missing rules | Self-grant and grant boundaries enforced | Authorization tests | Owner decisions | None | YES | NO | NO | NO | M |
| SEC-007 | SEC-007 | Frontend session is memory-only | P2 | Frontend/Security | OPEN | `apps/web/src/providers/SessionProvider.tsx`; `apps/web/src/lib/api/client.ts` | Session lost on reload | Decide and implement browser token transport or document pilot limit | Documented and tested behavior | Browser reload test | Architecture decision | None | YES | NO | NO | NO | M |
| SEC-008 | SEC-008 | Access token signing key files need correct host permissions | P1 | Security | OPEN | `docker/production/docker-compose.yml` | API cannot start or key exposure | Verify UID/GID 1000 and mode 0400 | Container starts and file mode is correct | Container startup and permission check | Deployment access | None | YES | NO | YES | YES | S |

### 3.2 Reliability findings

| Task | Audit ID | Title | Severity | Domain | Status | Evidence | Actual risk | Proposed remediation | Acceptance criteria | Required proof | Dependencies | Blocking | Owner | Schema | Operator | Production | Complexity |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| REL-001 | REL-001 | PostgreSQL integration tests are not in CI | P1 | Reliability | COMPLETE | `.github/workflows/ci.yml` (`api-postgres` job with `@xdealer/shared` build, disposable `postgres:16`, `prisma db push`, `test:pg`); `apps/api/package.json`; `docs/backend/AUTHENTICATION.md`; local evidence §11-§13 (12 files, 130 tests); hosted CI run 51558947974 on commit f4619f4ac0aaeefbea36bde8f0516abae516e35e: API PostgreSQL integration job SUCCESS (12 files, 130 tests) | Database regressions reach production | Add disposable PostgreSQL service to CI | `test:pg` passes in CI | CI run | None | None | NO | NO | NO | NO | M |
| REL-002 | REL-002 | Refresh-token rotation concurrency is unproven | P1 | Reliability | COMPLETE | `apps/api/src/auth/refresh-token.repository.ts`; `apps/api/src/auth/refresh-token.pg.test.ts`; local evidence §11 and §14 (exactly one success and one `AUTH_REFRESH_REUSE` across 20 iterations; assertion hardening and 5 repeated local PostgreSQL runs) | Duplicate session or failed reuse detection | Run two parallel refresh requests on PostgreSQL | One success, one reuse result | Concurrent integration test | Disposable PostgreSQL | None | NO | NO | NO | NO | M |
| REL-003 | REL-003 | Contact rate limiting is in-memory only | P2 | Reliability | OPEN | `apps/api/src/contact-events/contact-rate-limiter.ts` lines 1-20 | Limits bypassed across instances | Implement durable or shared limiting before scaling | Multi-instance enforcement | Multi-instance test | Architecture decision | None | NO | MAYBE | NO | NO | L |
| REL-004 | REL-004 | Graceful shutdown is not verified | P2 | Reliability | COMPLETE | `apps/api/src/main.ts`; `apps/api/src/app.factory.ts`; `apps/api/src/prisma/prisma.service.ts`; `apps/api/src/graceful-shutdown.test.ts`; `docker/production/docker-compose.yml`; local evidence §11 | In-flight requests fail during deploy | Enable and test shutdown hooks | Clean container stop | Container stop test | None | None | NO | NO | NO | NO | S |
| REL-005 | REL-005 | Health readiness checks only the database | P2 | Reliability | COMPLETE | `apps/api/src/health/health.controller.ts`; `apps/api/src/health/health.controller.test.ts`; `apps/api/src/app.e2e.test.ts`; `docs/infrastructure/DEPLOYMENT.md` §6; `docs/infrastructure/MONITORING.md` §6; local evidence §11 | Traffic may route to unhealthy instance | Define readiness scope or add checks | Documented readiness contract | Probe tests | None | None | NO | NO | NO | NO | S |

### 3.3 Database findings

| Task | Audit ID | Title | Severity | Domain | Status | Evidence | Actual risk | Proposed remediation | Acceptance criteria | Required proof | Dependencies | Blocking | Owner | Schema | Operator | Production | Complexity |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| DB-001 | DB-001 | Database migration replay verified and owner-accepted (CLOSED) | P0 | Database | CLOSED (owner-accepted 2026-12-25; Database Freeze remains NO-GO) | `docs/database/DB_001_CLEAN_MIGRATION_DRILL_REPORT_V1.md` | Production migration may fail without owner acceptance | Database Freeze decision (separate) | Migrations apply cleanly to empty DB | Migration drill report (passed and owner-accepted) | Owner approval (recorded) | None | YES | YES | NO | NO | L |
| DB-002 | DB-002 | Custom CHECK constraints implemented and owner-accepted (CLOSED) | P1 | Database | CLOSED (owner-accepted 2026-12-26; Database Freeze remains NO-GO) | `apps/api/prisma/migrations/20261226120000_add_identity_company_audit_check_constraints` (6 constraints); 17 total migration-backed CHECK constraints; fixture fixes; 14 constraint tests; 13 PG files / 144 tests; CI run `51909649176`; report: `docs/database/DB_002_CHECK_CONSTRAINT_IMPLEMENTATION_REPORT_V1.md` | 6 identity/audit/company CHECK constraints not enforced (resolved) | Complete; target read-only preflight before any real deployment | All documented CHECK constraints exist (verified) | Preflight + constraint tests + replay (done; CI enforces migrate deploy) | DB-001 (closed), owner approval (recorded 2026-12-26) | None | YES | YES | NO | NO | M |
| DB-003 | DB-003 | Partial unique indexes verified; migration replay confirmed | P1 | Database | COMPLETE (migration replay confirmed under DB-001) | Migration replay via `prisma migrate deploy` on empty DB confirmed under DB-001 (owner-accepted 2026-12-25) | Constraint retry logic may fail | Verify index names in PostgreSQL | Documented names and predicates exist | Direct index inspection + migration replay (done) | None | None | NO | YES | NO | NO | M |
| DB-004 | DB-004 | Audit append-only is application-level only | P1 | Database/Security | OPEN | `apps/api/prisma/schema.prisma` audit notes; no role grants in migrations | Audit rows can be changed | Implement and verify database roles | Audit role has INSERT only | Permission test as audit role | DB-001, owner decision | None | YES | YES | NO | NO | M |
| DB-005 | DB-005 | OTP and grant tables lack delivery state | P1 | Database/Security | OPEN | `apps/api/prisma/schema.prisma` models `OtpCode`, `VerificationGrant`; `apps/api/src/auth/otp.service.ts` | Duplicate SMS and ambiguous verification | Design delivery-state migration | Delivery state persisted or lifecycle prevents duplicate SMS | Integration test | Owner approval, SEC-004 | SEC-004 | YES | YES | NO | NO | L |
| DB-006 | DB-006 | Required-field defaults remain unresolved | P2 | Database | OPEN | `apps/api/prisma/schema.prisma` comments for `User.status`, `Company.status`, `CompanyMember.status`, branch booleans | Inserts may fail at runtime | Close owner decisions or document app-side defaults | Creation tests pass | Entity creation tests | Owner decisions | None | YES | MAYBE | NO | NO | S |

### 3.4 Infrastructure findings

| Task | Audit ID | Title | Severity | Domain | Status | Evidence | Actual risk | Proposed remediation | Acceptance criteria | Required proof | Dependencies | Blocking | Owner | Schema | Operator | Production | Complexity |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| INF-001 | INF-001 | Production Nginx TLS paths are placeholders | P0 | Infrastructure | NOT VERIFIED | `docker/production/nginx/default.conf` lines 32-33 | No secure public access | Mount production certificate files | Valid TLS handshake | TLS test | SEC-005 | None | YES | NO | YES | YES | S |
| INF-002 | INF-002 | Nginx health check uses HTTPS on loopback | P2 | Infrastructure | COMPLETE | `docker/production/docker-compose.yml` (loopback HTTP `/healthz` probe); `docker/production/nginx/default.conf` (`127.0.0.1:8081` health listener); `scripts/production-compose-policy.mjs`; `scripts/verify-production-compose.mjs`; `scripts/verify-production-nginx-health.mjs`; local evidence §16 (9 policy negative cases and disposable Docker health status healthy/unhealthy checks passed; production Compose health status not measured) | False unhealthy or healthy status from coupling to public TLS | Use a loopback-only HTTP health endpoint | Correct health status | Compose health status | None (decoupled from INF-001) | None | NO | NO | YES | YES | S |
| INF-003 | INF-003 | Backup and restore procedure is documented but unverified | P0 | Operations | OPEN | `docs/infrastructure/BACKUP_AND_RECOVERY.md` exists, but a tested backup and a successful restore drill have not been demonstrated | Data loss without recovery | Verify a tested backup and a successful restore drill | Successful restore drill | Restore drill report | Production access | None | YES | NO | YES | YES | M |
| INF-004 | INF-004 | Monitoring and alerting are documented but unverified | P0 | Operations | OPEN | `docs/infrastructure/MONITORING.md` exists. Application-side log redaction now classifies `initData` and adjacent authentication-sensitive keys with fail-closed behavior and regression tests (§18.7). Actual monitoring implementation and alert delivery have not been verified | Outages go unnoticed | Verify monitoring implementation and alert delivery | Alerts fire in test | Alert test | Production access | None | YES | NO | YES | YES | M |
| INF-005 | INF-005 | No deployment or rollback procedure is documented | P1 | Operations | PARTIALLY COMPLETE | `docs/infrastructure/DEPLOYMENT.md` reconciled to actual Compose services, networks, health endpoints, and commands; production dry run still required | Failed deploy cannot be recovered | Add deployment and rollback runbook | Dry-run deployment succeeds | Dry-run report | Production access | None | YES | NO | YES | YES | M |
| INF-006 | INF-006 | Container resource limits are not defined | P2 | Infrastructure | COMPLETE | `docker/production/docker-compose.yml`; `scripts/production-compose-policy.mjs`; `scripts/verify-production-compose.mjs`; `package.json` (`test:compose`); local evidence §15 (api 1.00 CPU / 512 MiB, web 0.50 CPU / 512 MiB, nginx 0.25 CPU / 128 MiB; real Compose config plus 6 negative cases passed; Docker Engine 29.10.2 runtime inspection and cgroup v2 checks passed for all three profiles in §15.6). Production host sizing and production runtime enforcement are not measured | Resource exhaustion | Add CPU and memory limits | Limits present and validated | Compose config validation | None | None | NO | NO | YES | YES | S |

### 3.5 Frontend findings

| Task | Audit ID | Title | Severity | Domain | Status | Evidence | Actual risk | Proposed remediation | Acceptance criteria | Required proof | Dependencies | Blocking | Owner | Schema | Operator | Production | Complexity |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| FE-001 | FE-001 | Browser session does not survive reload | P2 | Frontend | OPEN | `apps/web/src/lib/api/client.ts`; `apps/web/src/providers/SessionProvider.tsx` | User friction | Decide production token transport or document limit | Documented and tested behavior | Browser reload test | Architecture decision | None | YES | NO | NO | NO | M |
| FE-002 | FE-002 | Web E2E tests are not in CI | P1 | Frontend/Testing | COMPLETE | `.github/workflows/ci.yml` (`web-e2e` job); `apps/web/playwright.config.ts`; `apps/web/package.json`; `apps/web/scripts/start-standalone.mjs`; `apps/web/e2e/mocked/auth-mocked.spec.ts`; local evidence §11-§14 (13 mocked E2E tests passed with the built standalone server); hosted CI run 51558947974 on commit f4619f4ac0aaeefbea36bde8f0516abae516e35e: Web E2E (mocked) job SUCCESS (13 tests) | UI regressions reach production | Add E2E job to CI | E2E passes in CI | CI run | None | None | YES | NO | NO | NO | M |
| FE-003 | FE-003 | Frontend API base URL uses public configuration only | P2 | Frontend | VERIFIED | `apps/web/src/lib/api/client.ts` lines 118-145 | None identified | No change required | No server secrets exposed | Build inspection | None | None | NO | NO | NO | NO | S |

### 3.6 Operations findings

| Task | Audit ID | Title | Severity | Domain | Status | Evidence | Actual risk | Proposed remediation | Acceptance criteria | Required proof | Dependencies | Blocking | Owner | Schema | Operator | Production | Complexity |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| OPS-001 | OPS-001 | Structured logging exists, but aggregation is not documented | P2 | Operations | OPEN | `apps/api/src/logging/logger.ts`; `apps/api/src/logging/redaction.ts` | Incidents cannot be investigated | Configure log collection and retention | Logs queryable | Log query test | Production access | None | YES | NO | YES | YES | M |
| OPS-002 | OPS-002 | No incident response runbook exists | P1 | Operations | PARTIALLY COMPLETE | `docs/infrastructure/INCIDENT_RESPONSE.md` draft covers SMS, PostgreSQL, auth/session, API outage, abuse, and deployment incidents; owner review and tabletop exercise still required | Slow incident response | Create incident response runbook | Runbook covers SMS, DB, and auth failures | Tabletop exercise | None | None | YES | NO | NO | NO | M |

## 4. Dependency graph

### 4.1 Critical path

1. `DB-001` must complete before `DB-002`, `DB-003`, and `DB-004`.
2. `SEC-001` must complete before `SEC-002`.
3. `SEC-005` and `INF-001` must complete before browser and TLS verification.
4. `SEC-003` must complete before live pilot authentication.
5. `INF-003` and `INF-004` must complete before operational readiness.
6. `SEC-004` and `DB-005` must complete together if duplicate SMS prevention is required for pilot.

### 4.2 Parallel work

- `REL-001`, `REL-002`, `REL-004`, and `REL-005` can run in parallel.
- `FE-002` can run in parallel with backend tasks.
- Documentation runbooks can be drafted while infrastructure access is pending.

### 4.3 Blocked by Database Freeze

- `DB-001`
- `DB-002`
- `DB-003`
- `DB-004`
- `DB-005`

These require owner approval and migration-stage permission. No schema change is allowed until that approval.

### 4.4 Requires owner decision

- `SEC-004`
- `SEC-006`
- `DB-001`
- `DB-002`
- `DB-004`
- `DB-005`
- `DB-006`
- `SEC-007`
- `FE-001`
- `REL-003`

### 4.5 Requires external provider access

- `SEC-003` requires DevSMS credentials and one controlled SMS.
- No other task may contact DevSMS.

### 4.6 Requires production infrastructure

- `SEC-001`
- `SEC-002`
- `SEC-005`
- `SEC-008`
- `INF-001`
- `INF-002`
- `INF-003`
- `INF-004`
- `INF-005`
- `INF-006`
- `OPS-001`

## 5. Execution waves

### Wave 0 — Evidence reconciliation and prerequisite decisions

Objective: reconcile the audit with source code and approved owner decisions before implementation.

Tasks:
- Map every audit finding to this register.
- Mark unverified infrastructure and provider items as NOT VERIFIED.
- Identify open owner decisions from the owner decision register.
- Confirm which findings are already implemented but not verified.

Dependencies:
- None.

Exit criteria:
- All audit findings have a register entry.
- Every unverified item is explicitly marked.

Required evidence:
- This roadmap.
- Source references for each finding.

Gate verdict criteria:
- PASS if all findings are mapped and no finding is marked verified without evidence.

### Wave 1 — Database integrity and security foundations

Objective: make database and security foundations safe for a pilot.

Tasks:
- `DB-001`
- `DB-002`
- `DB-003`
- `DB-004`
- `DB-005`
- `SEC-004`

Dependencies:
- Owner approval for Database Freeze and migration stage.
- Owner decision for OTP delivery-state design.

Exit criteria:
- Migrations apply to a clean PostgreSQL database.
- Custom constraints and audit roles are verified.
- OTP duplicate-SMS design is approved or explicitly accepted as a pilot risk.

Required evidence:
- Migration drill report.
- Constraint and index inspection.
- Audit role permission test.
- OTP delivery design note.

Gate verdict criteria:
- Database Readiness cannot pass while any of these tasks is open.

### Wave 2 — Authentication, authorization and transaction reliability

Objective: prove auth and authorization behavior under concurrency and failure.

Tasks:
- `SEC-006`
- `REL-002`
- `REL-004`
- `REL-005`
- `SEC-007` only if owner-approved for pilot.

Dependencies:
- Wave 1 database work for any schema-dependent auth change.

Exit criteria:
- Authorization rules are closed or explicitly accepted.
- Concurrent refresh rotation test passes.
- Graceful shutdown is verified.

Required evidence:
- Authorization tests.
- Concurrent PostgreSQL test.
- Container stop test.

Gate verdict criteria:
- Security Readiness and Backend Reliability remain conditional until these pass.

### Wave 3 — Infrastructure security and deployment foundations

Objective: secure the production edge and secret handling.

Tasks:
- `SEC-001`
- `SEC-002`
- `SEC-005`
- `SEC-008`
- `INF-001`
- `INF-002`
- `INF-005`
- `INF-006`

Dependencies:
- Production host access.
- Approved origin list.
- TLS certificate.

Exit criteria:
- Trusted proxy and direct-origin tests pass.
- TLS and CORS are configured.
- Signing key permissions are correct.
- Deployment dry run succeeds.

Required evidence:
- Production proxy smoke test.
- Network scan.
- TLS handshake test.
- Browser CORS test.
- Deployment runbook dry run.

Gate verdict criteria:
- Infrastructure Readiness cannot pass while any P0 item is open.

### Wave 4 — Observability, backup, recovery and operational readiness

Objective: make the pilot operable and recoverable.

Tasks:
- `INF-003`
- `INF-004`
- `OPS-001`
- `OPS-002`
- `REL-001`

Dependencies:
- Production access for backup and monitoring setup.

Exit criteria:
- Backup restore drill succeeds.
- Alerts fire in a test.
- Logs are queryable.
- Incident runbook exists.
- PostgreSQL tests run in CI.

Required evidence:
- Restore drill report.
- Alert test.
- Log query evidence.
- CI run.

Gate verdict criteria:
- Operational Readiness cannot pass while backup or monitoring is unverified.

### Wave 5 — Frontend acceptance and full pilot validation

Objective: validate the complete user journey and final pilot readiness.

Tasks:
- `FE-001`
- `FE-002`
- `SEC-003`
- `REL-003` if multi-instance is planned.

Dependencies:
- Waves 1-4 complete or explicitly accepted.
- Valid production configuration.

Exit criteria:
- Web E2E passes in CI.
- Live DevSMS delivery is verified.
- Browser session behavior is documented.
- Final pilot checklist passes.

Required evidence:
- CI E2E run.
- Controlled live SMS test.
- Browser session test.
- Final pilot checklist.

Gate verdict criteria:
- Overall Production Readiness requires all mandatory P0 gates to pass.

## 6. Specific remediation plans

### 6.1 Ambiguous OTP delivery and duplicate SMS

Design requirements:
- Track delivery outcome per OTP: `pending`, `accepted`, `rejected`, or `unknown`.
- Store delivery attempt count and last delivery time.
- Store the provider idempotency key if one is used.
- Do not assume DevSMS supports idempotency.
- On `unknown`, keep the OTP valid but block a new OTP until the original expires or delivery is reconciled.
- On `rejected`, delete or mark the OTP as failed and allow a new request subject to rate limits.
- On `accepted`, allow normal verification.
- Expiration must remain 5 minutes.
- Resend cooldown remains 60 seconds for normal accepted deliveries.
- Ambiguous deliveries use the full OTP TTL as the retry block.

Required decision:
- Owner approval is required because this changes OTP lifecycle semantics and requires a migration.

### 6.2 Production memory limiter rejection

Status:
- Implemented in `apps/api/src/config/env.ts`.
- `OTP_RATE_LIMIT_BACKEND=memory` is rejected in production.
- `auto` resolves to PostgreSQL in production.
- `postgres` explicitly selects PostgreSQL.
- No fallback to memory if PostgreSQL is unavailable.

Remaining proof:
- Production configuration validation test is already covered by unit tests.
- Production startup with real environment remains unverified.

### 6.3 JWT signing and refresh-token rotation

Current state:
- Access tokens use an Ed25519 keyring.
- Refresh tokens are hashed and rotated with compare-and-set.
- Reuse detection revokes the session family.

Remaining work:
- Prove concurrent rotation on PostgreSQL.
- Document key rotation procedure.
- Verify signing key file permissions in production.

### 6.4 Tenant isolation and privilege escalation

Current state:
- Authorization resolves permissions from persisted roles and grants.
- Company scope requires active membership.
- Route company scope comes from route parameters only.

Remaining work:
- Close Q-Identity-07 and Q-Identity-08.
- Implement self-grant restrictions if approved.
- Add automated cross-tenant tests for every company-scoped endpoint.

### 6.5 Append-only audit integrity and database grants

Current state:
- Audit writes occur in the same transaction as business writes.
- Redaction exists.
- Database roles are not implemented.

Remaining work:
- Implement audit write and read roles.
- Grant INSERT only to the application role.
- Verify grants in PostgreSQL.

### 6.6 Prisma migration reconciliation

Current state:
- Three migrations exist.
- Schema is not frozen.
- Custom CHECK constraints and audit roles are documented but not implemented.

Remaining work:
- Review all migrations.
- Run a clean-database migration drill.
- Verify partial unique index names.
- Verify constraint names used by retry logic.

### 6.7 Backup and restore verification

Current state:
- Backup and recovery architecture documentation exists.
- Restore procedure outline exists.
- No backup implementation or restore drill exists.

Remaining work:
- Architecture documentation: complete.
- Owner decisions: pending (RPO, RTO, destination, identity, key custody).
- Backup implementation: pending approved provider, destination, identity, and key custody.
- Restore drill: pending actual backup implementation and operator access.
- Production recovery verification: pending.

### 6.8 Trusted proxy and direct API-origin protection

Current state:
- Trusted-proxy logic is implemented and tested.
- Production CIDR is not measured.
- Direct API exposure is not verified.

Remaining work:
- Measure production Nginx socket peer.
- Set `TRUSTED_PROXY_CIDRS`.
- Verify firewall and container network exposure.
- Run forged-header smoke test.

### 6.9 TLS and secrets management

Current state:
- TLS paths are placeholders.
- Signing key files are mounted read-only.
- Secrets are injected through environment variables.

Remaining work:
- Mount production certificate files.
- Verify certificate renewal.
- Verify signing key ownership and permissions.
- Document rotation procedures.

### 6.10 Monitoring and alerting

Current state:
- Monitoring documentation exists.
- A vendor-neutral monitoring and alerting architecture is now documented in `docs/infrastructure/MONITORING.md`.
- No implementation or verification exists.

Remaining work:
- Implement metrics instrumentation for the API and web.
- Implement centralized log collection.
- Implement error tracking.
- Implement host, container, and PostgreSQL monitoring.
- Implement alert rules, routing, escalation, and recovery notifications.
- Test alert delivery in an approved environment.

Status: `INF-004` remains `OPEN`. Documentation work is not implementation or verification.

### 6.11 Production deployment and rollback

Current state:
- Deployment documentation exists.
- No dry run or rollback test exists.

Remaining work:
- Create deployment runbook.
- Create rollback runbook.
- Perform dry-run deployment.
- Document recovery steps.

### 6.12 Browser session security

Current state:
- Tokens are memory-only.
- Cookie transport is not implemented.

Remaining work:
- Decide production browser token transport.
- Document the pilot limitation if memory-only remains.
- Add browser session tests.

## 7. Program-level readiness gates

### Security Readiness

PASS requires:
- `SEC-001` through `SEC-008` closed or explicitly accepted by owner.
- Trusted proxy and direct-origin tests pass.
- Authorization owner decisions are closed.
- Live DevSMS delivery is verified.

### Backend Reliability

PASS requires:
- `REL-001` through `REL-005` closed or explicitly accepted.
- Concurrent refresh rotation test passes.
- Graceful shutdown is verified.

### Database Readiness

PASS requires:
- `DB-001` through `DB-006` closed.
- Migration drill passes.
- Custom constraints and audit roles are verified.

### Infrastructure Readiness

PASS requires:
- `INF-001` through `INF-006` closed.
- TLS and CORS are configured.
- Backup and monitoring are verified.
- Deployment dry run succeeds.

### Frontend Acceptance

PASS requires:
- `FE-001` through `FE-003` closed or accepted.
- Web E2E passes in CI.
- Browser session behavior is documented.

### Operational Readiness

PASS requires:
- `OPS-001` and `OPS-002` closed.
- Restore drill succeeds.
- Alert test passes.
- Incident runbook exists.

### Overall Production Readiness

PASS requires:
- All mandatory P0 gates pass.
- No P0 finding remains open.
- All P1 findings are either closed or explicitly accepted by the owner.
- No production infrastructure item is marked verified without production evidence.

## 8. First executable backlog

These tasks can begin without owner approval, schema changes, production access, real credentials, or external provider calls.

1. `REL-001` — Add PostgreSQL integration tests to CI.
   - Scope: Add a disposable PostgreSQL service to the GitHub Actions workflow and run `pnpm --filter @xdealer/api test:pg`.
   - Acceptance: CI run passes with 11 test files and 125 tests.

2. `REL-002` — Add concurrent refresh-token rotation test.
   - Scope: Create a PostgreSQL integration test that sends two parallel refresh requests for the same token.
   - Acceptance: One request succeeds and the other detects reuse.

3. `REL-004` — Verify graceful shutdown.
   - Scope: Enable NestJS shutdown hooks and test container stop behavior.
   - Acceptance: In-flight requests complete and database connections close.

4. `REL-005` — Define readiness scope.
   - Scope: Document whether readiness checks only the database or additional dependencies.
   - Acceptance: Readiness contract is explicit and tested.

5. `FE-002` — Add web E2E tests to CI.
   - Scope: Run Playwright E2E tests in GitHub Actions.
   - Acceptance: Critical login and search flows pass in CI.

Ranking by risk reduction and dependency value:
1. `REL-001`
2. `REL-002`
3. `FE-002`
4. `REL-004`
5. `REL-005`

## 9. Unresolved contradictions and evidence gaps

- The audit marks `SEC-004` as P1, but the earlier DevSMS audit described duplicate SMS as a production risk. The roadmap treats it as P1 until the owner decides whether duplicate SMS is acceptable for the pilot.
- `INF-003` and `INF-004` have documentation, but no implementation or verification exists. They remain OPEN, not VERIFIED.
- `FE-003` is verified and requires no change.
- No production infrastructure has been inspected. All infrastructure tasks remain NOT VERIFIED or OPEN.
- No live DevSMS delivery has been verified.
- The schema is not frozen. All database tasks remain blocked by owner approval.
- The audit report does not identify a specific production deployment runbook. `INF-005` remains OPEN.
- The roadmap `Owner` column for `DB-003` said `YES`, but the audit finding says `Owner approval: no`. The audit is the source of truth; the column is corrected to `NO` in §12. The `Schema migration: yes` audit label applies to migration replay (`DB-001`); index-name and predicate verification needed no schema change or migration.
- The `verify` CI job could not pass on the §12 baseline: `pnpm check:boundaries` failed with 4 violations in unchanged PostgreSQL test files, `pnpm typecheck` failed on an unchanged shared test, and `pnpm lint` reported 293 errors in unchanged web files. These failures were not hidden or changed by §12. Status update (§13): fixed locally; no real CI run yet.
- `DB-003` uncovered that Prisma 7 with the pg driver adapter exposes the violated index name at `meta.driverAdapterError.cause.constraint.index`, not at the top-level fields read before. The retry helper is fixed and covered by unit and PostgreSQL tests (§12).

## 10. Final program report

- Roadmap file created: `docs/planning/PRODUCTION_REMEDIATION_ROADMAP_V1.md`.
- Findings mapped: 30.
- Severity distribution: P0 = 7, P1 = 13, P2 = 10, P3 = 0.
- Owner decisions required: 10.
- Operator tasks: 11.
- Critical path: `DB-001` → `DB-002/DB-003/DB-004` → `SEC-004/DB-005`; `SEC-001` → `SEC-002`; `INF-001` → TLS verification; `INF-003` and `INF-004` → operational readiness.
- First five executable tasks: `REL-001`, `REL-002`, `FE-002`, `REL-004`, `REL-005`.
- Unresolved contradictions: duplicate SMS severity interpretation and documentation versus implementation gaps.
- Findings lacking sufficient evidence: all production infrastructure tasks and live DevSMS delivery.

## 11. Execution log — first executable backlog (2026-12-24)

Baseline: branch `main`, HEAD `8896f83c04efbe93f90d05a792c06bd1ae33600a`. Working tree was clean before this execution (no existing modified, untracked, or stashed work). No Prisma schema change, migration, production database access, production infrastructure change, real credential, DevSMS call, SMS delivery, Super Admin bootstrap, destructive database command, commit, or push was performed. PostgreSQL checks used only a disposable local `postgres:16` container.

### REL-001 — PostgreSQL integration tests in CI

- Status: `PARTIALLY COMPLETE`.
- Scope implemented: added the `api-postgres` GitHub Actions job with a disposable `postgres:16` service, schema provisioning with the existing Prisma schema via `prisma db push`, and `pnpm --filter @xdealer/api test:pg`. Updated `docs/backend/AUTHENTICATION.md` test instructions to include the schema provisioning step.
- Local equivalent executed: `DATABASE_URL=postgresql://xdealer_test:<redacted>@127.0.0.1:55432/xdealer_test?schema=public pnpm --filter @xdealer/api exec prisma db push` then `pnpm --filter @xdealer/api test:pg`.
- Result: 11 test files passed, 125 tests passed (exit 0). Workflow YAML parsed successfully with `python3` + PyYAML; jobs found: `verify`, `api-postgres`, `web-e2e`.
- Verification gap: the required CI run has not happened because this task forbids commit and push. Acceptance remains open until the workflow runs on GitHub Actions with 11 test files and 125 tests.

### REL-002 — Concurrent refresh-token rotation proof

- Status: `COMPLETE`.
- Scope implemented: strengthened the existing PostgreSQL concurrency test to assert exactly one successful rotation and exactly one rejected request with HTTP 401 and code `AUTH_REFRESH_REUSE` for the same token over 20 iterations. It also asserts the successful response carries a rotated token, the rotated row has `replacedBy`, the session is revoked, and zero active tokens remain. Updated the stale repository comment that said real-database proof was still required.
- No new test file was added; the PostgreSQL suite remains 11 files and 125 tests.
- Executed: `pnpm --filter @xdealer/api test:pg` against the disposable PostgreSQL container.
- Result: `refresh-token.pg.test.ts` passed (11 tests, including `allows exactly one of two concurrent rotations and reports reuse for the other`), total 11 files and 125 tests passed (exit 0).
- Acceptance criteria verified: one request succeeds; the other detects reuse.

### FE-002 — Web E2E tests in CI

- Status: `PARTIALLY COMPLETE`.
- Scope implemented: added the `web-e2e` GitHub Actions job that builds `@xdealer/shared` and `@xdealer/web`, installs Playwright Chromium with dependencies, and runs `pnpm test:e2e:mock`. Added an explicit mocked login flow test (`apps/web/e2e/mocked/auth-mocked.spec.ts`) covering OTP request, OTP verification, session completion, and company selection. Set Playwright `reuseExistingServer` to `!process.env.CI` so CI starts a fresh web server.
- Executed: `pnpm --filter @xdealer/shared build`, `pnpm --filter @xdealer/web build`, `pnpm test:e2e:mock`, and `pnpm --filter @xdealer/web test`.
- Result: mocked E2E 13 tests passed (exit 0), including login and store search flows; web unit tests 14 files / 138 tests passed (exit 0).
- Verification gap: the required CI run has not happened because commit and push are forbidden. Acceptance remains open until the E2E job passes on GitHub Actions.

### REL-004 — Graceful shutdown verification

- Status: `COMPLETE`.
- Scope implemented: shutdown hooks were already enabled through `app.enableShutdownHooks()` in `apps/api/src/app.factory.ts`. Fixed the lifecycle order so database connections close after HTTP drain by moving `PrismaService` cleanup from `onModuleDestroy` to `onApplicationShutdown`. Updated Prisma lifecycle tests and added `apps/api/src/graceful-shutdown.test.ts`.
- New test verifies: shutdown hooks are registered for `SIGTERM` and `SIGINT`; an in-flight `/health/ready` request finishes with 200 while `app.close()` is waiting; Prisma disconnect and pool end run after the response; hooks are unregistered after close.
- Focused result: `vitest run src/graceful-shutdown.test.ts src/health/health.controller.test.ts src/prisma/prisma.service.test.ts src/prisma/prisma.module.test.ts` — 4 files, 14 tests passed (exit 0). Full API unit suite: 70 files, 1076 tests passed (exit 0).
- Container stop check: built the API and started a disposable `node:24-alpine` container running `node apps/api/dist/main.js` against the disposable PostgreSQL container. Liveness returned 200 and readiness returned 200 with `{"status":"ready","dependencies":{"database":"ok","storage":"not_configured"}}`. `docker stop -t 30` completed in 163 ms with exit code 0 and `OOMKilled=false`. The temporary container was removed.
- Acceptance criteria verified locally: in-flight request completed, database connections closed after drain, clean disposable container stop. Production container stop remains outside this local verification.

### REL-005 — Explicit readiness contract

- Status: `COMPLETE`.
- Scope implemented: documented the full readiness contract in `docs/infrastructure/DEPLOYMENT.md` §6 (liveness vs readiness, database-only blocking dependency, 1000 ms timeout, fixed 200/503 bodies, optional `storage`, external providers not probed, probe routing semantics). Corrected stale readiness status text in `docs/infrastructure/MONITORING.md` §6. Added contract comments to `HealthController`. Added a contract test in `apps/api/src/health/health.controller.test.ts` that binds database as the only core dependency and storage as an optional separate signal.
- Executed: focused health/prisma/graceful tests (4 files, 14 tests passed); full API unit suite (70 files, 1076 tests passed); API `typecheck` passed; changed-file ESLint passed.
- Existing HTTP probe tests in `apps/api/src/app.e2e.test.ts` also pass (54 tests), covering readiness 503 body, 200 recovery, liveness independence, and timeout behavior.
- Acceptance criteria verified: readiness contract is explicit and tested.

### Quality and boundary notes

- `pnpm --filter @xdealer/api typecheck`: passed.
- `pnpm --filter @xdealer/web typecheck`: passed.
- `pnpm --filter @xdealer/shared build`, `pnpm --filter @xdealer/web build`, `pnpm --filter @xdealer/api build`: passed.
- Changed-file ESLint: passed.
- Repository-wide `pnpm typecheck` still fails on an unchanged test in `packages/shared/src/contracts/authorization-catalog.test.ts`; repository-wide `pnpm lint` still reports 293 pre-existing errors in unchanged web files. These are not caused by this execution and were not modified.
- No production readiness verdict is changed by local test evidence. All production infrastructure, provider, database-freeze, and owner-decision items remain open as recorded in §3.

## 12. CI verification and second execution wave (2026-12-24)

Baseline: branch `main`, HEAD `8896f83c04efbe93f90d05a792c06bd1ae33600a`. All changes from the first wave were preserved. No Prisma schema change, migration, production database access, production infrastructure change, real credential, DevSMS call, SMS delivery, Super Admin bootstrap, role assignment, destructive database command, commit, or push was performed. PostgreSQL checks used only a disposable local `postgres:16` container on `127.0.0.1:55433`.

### 12.1 CI workflow assessment

- Triggers: `push` to `main` and `pull_request` to `main`. Permissions are read-only (`contents: read`). Concurrency cancels an older run for the same ref. No secrets or artifacts are used.
- Jobs: `verify`, `api-postgres`, and `web-e2e` have no `needs` constraints and run independently in parallel on both events.
- `api-postgres`: uses a disposable `postgres:16` service with `pg_isready` health check (5 s interval, 5 s timeout, 10 retries) and a job-level `DATABASE_URL`. `prisma db push` provisions the existing Prisma schema in the disposable CI service only. There is no production database, migration step, or schema change.
- `api-postgres` dependency-order defect found and fixed: the PostgreSQL tests import `@xdealer/shared`, whose exports point to `dist`, but the job did not build that package. A fresh checkout would fail before tests. Added `pnpm --filter @xdealer/shared build` to the job and to `docs/backend/AUTHENTICATION.md`.
- `web-e2e`: builds `@xdealer/shared` and `@xdealer/web`, installs Playwright Chromium with system dependencies (`playwright install --with-deps chromium`), and runs `pnpm test:e2e:mock`. Mocked tests need no API, credentials, or external service. `reuseExistingServer` is false when `CI` is set, so the job starts a fresh web server. It ran locally: 13 tests passed.
- `actionlint` is not installed. Static validation used Python `yaml.safe_load`; the workflow parsed with jobs `verify`, `api-postgres`, `web-e2e` and the expected steps. No real GitHub Actions run was performed because commit and push are prohibited.
- `verify` job baseline failures (all in unchanged files, not hidden or changed by this wave):
  - `pnpm check:boundaries` fails with 4 rule violations: `authorization-catalog.provisioning.pg.test.ts` and `company-verification.pg.test.ts` import `audit.repository.ts`, triggering `audit-internal-private` and `audit-repository-private`. The `verify` job stops at this step.
  - `pnpm typecheck` fails because `packages/shared/src/contracts/authorization-catalog.test.ts(42,47)` has error `TS2367`.
  - `pnpm lint` reports 293 errors in unchanged web files.
  - `pnpm test` passes: API 70 files / 1079 tests, web 14 files / 138 tests, shared 2 files / 6 tests.
  - `pnpm build` and the package typechecks for `@xdealer/api` and `@xdealer/web` pass. `pnpm test:boundaries` passes. `pnpm install --frozen-lockfile` passes.
- No CI job can be called green until a real GitHub Actions run exists. `REL-001` and `FE-002` remain `PARTIALLY COMPLETE`.

### 12.2 Review of the seven open P0 findings

All seven remain genuine P0 before a public or customer-facing pilot. No severity is changed.

| Task | Requirement | Owner approval | Schema / migration | Production access | Repository-only fix possible | Decision |
|---|---|---|---|---|---|---|
| SEC-001 | Measure the real Nginx socket peer and set only that CIDR in `TRUSTED_PROXY_CIDRS`; forged-header smoke test | Yes | No | Yes | No; proxy logic exists and is tested | Remain `NOT VERIFIED`; needs host access |
| SEC-002 | Verify firewall and container exposure; external network scan must show no direct API or database access | Yes | No | Yes | No | Remain `NOT VERIFIED`; depends on SEC-001 and host access |
| SEC-003 | One controlled live DevSMS OTP request with redacted log and user receipt | Yes | No | Yes (provider credentials and production config) | No; DevSMS and SMS are prohibited in this phase | Remain `NOT VERIFIED`; needs owner and provider action |
| DB-001 | Complete migration review and clean-database migration drill; confirm Database Freeze | Yes | Yes | No production access needed for a local drill, but Database Freeze is NO-GO | No; migrations are prohibited and owner approval is missing | Remain `NOT VERIFIED`; owner approval is the first step |
| INF-001 | Mount real production TLS certificate and key; valid TLS handshake | Yes | No | Yes | No; real certificates and paths are deployment inputs | Remain `NOT VERIFIED`; needs certificate and host |
| INF-003 | Tested backup and restore procedure with a restore drill report | Yes | No | Yes (production backup source and environment; Q-09 RPO/RTO open) | No; no production data or backup environment is available | Remain `OPEN`; needs operator access and owner targets |
| INF-004 | Configure monitoring, alerts, error tracking and log collection; prove an alert fires | Yes | No | Yes; logging/alert channel (`O-2`) is open | No | Remain `OPEN`; needs production access and alert channel decision |

No P0 task is safely executable within the current boundaries. The highest-priority eligible P1 task is `DB-003`.

### 12.3 Selected task — DB-003 (partial unique indexes)

- Selection reason: P1; audit lists `Owner approval: no`; no owner approval, schema change, migration, production access, real credentials, or external calls are needed for verification. Other open P1 tasks need owner approval, schema/migration work, production access, or a real CI run.
- Roadmap discrepancy: the register `Owner` column for `DB-003` said `YES`, but the audit says `Owner approval: no`. Corrected to `NO`. The roadmap `DB-001` dependency remains for full migration replay; this task verified the Prisma-generated schema in a disposable database without migration or schema change.
- Scope implemented:
  - Added `apps/api/src/database/partial-unique-indexes.pg.test.ts` and registered it in `apps/api/vitest.integration.config.ts`.
  - Direct index inspection asserts all 5 documented partial unique indexes exist with exact names, tables, columns, uniqueness, and predicates: `users_phone_active_unique`, `user_roles_active_unique`, `user_permissions_global_unique`, `user_permissions_company_unique`, `dealer_offers_company_product_active_unique`.
  - Behaviour checks prove active-only semantics: duplicate active rows fail, while deleted user phones, revoked role assignments, revoked grants, and archived offers can coexist.
  - Fixed `apps/api/src/admin/admin.service.ts`: `violatedUniqueIndex` now reads the Prisma 7 pg driver-adapter error path `meta.driverAdapterError.cause.constraint.index` in addition to explicit top-level name fields. Before this, real PostgreSQL `P2002` errors returned no recognized index name, so named-index retry never triggered. `meta.target` is still ignored.
  - Added unit test coverage in `apps/api/src/admin/admin.service.test.ts` for the driver-adapter metadata path and for unknown nested metadata that must not retry.
- Evidence:
  - `DATABASE_URL=postgresql://xdealer_test:<redacted>@127.0.0.1:55433/xdealer_test?schema=public pnpm --filter @xdealer/api exec prisma db push`: passed.
  - `pnpm --filter @xdealer/api test:pg`: 12 files, 130 tests passed (exit 0), including the new 5-test index file.
  - `pnpm --filter @xdealer/api exec vitest run src/admin/admin.service.test.ts`: 94 tests passed (exit 0).
  - Changed-file ESLint passed. `git diff --check` passed.
- Acceptance criteria verified: documented index names and predicates exist and are enforced in PostgreSQL; required proof is the direct index inspection and `test:pg`. Migration replay and production migration behavior remain under `DB-001`.

### 12.4 Files changed in this wave

- `.github/workflows/ci.yml`: added `@xdealer/shared` build step to `api-postgres`.
- `apps/api/src/admin/admin.service.ts`: read nested Prisma driver-adapter constraint index name.
- `apps/api/src/admin/admin.service.test.ts`: added retry and non-retry metadata tests.
- `apps/api/src/database/partial-unique-indexes.pg.test.ts`: new PostgreSQL verification test.
- `apps/api/vitest.integration.config.ts`: registered the new PostgreSQL test file.
- `docs/backend/AUTHENTICATION.md`: added shared build step and CI reference.
- `docs/planning/PRODUCTION_REMEDIATION_ROADMAP_V1.md`: this section, `DB-003` status/evidence, updated `REL-001`/`FE-002` evidence, and §9 notes.

### 12.5 Quality results and remaining blockers

- Passed: `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm --filter @xdealer/api typecheck`, `pnpm --filter @xdealer/web typecheck`, `pnpm test` (API 70/1079, web 14/138, shared 2/6), `pnpm test:boundaries`, `pnpm test:e2e:mock` (13), `test:pg` (12/130), changed-file ESLint, `git diff --check`.
- Failed on unchanged baseline: `pnpm check:boundaries` (4 violations), `pnpm typecheck` (shared `TS2367`), `pnpm lint` (293 errors). These block the existing `verify` CI job and are not fixed in this task.
- Blocked: real GitHub Actions runs for `REL-001` and `FE-002` (commit/push prohibited); all seven P0 findings; migration replay (`DB-001`); all other owner, schema, production, and provider tasks in §3.
- Overall Production Readiness remains FAIL.
- Status update (2026-12-24, §13): the three baseline failures above are fixed locally; the `verify` job inputs now pass. The historical results in §12 describe the §12 baseline.

## 13. CI verification baseline restoration (2026-12-24)

Baseline: branch `main`, HEAD `8896f83c04efbe93f90d05a792c06bd1ae33600a`. All prior work-tree changes from §11 and §12 were preserved. No Prisma schema change, migration, production access, real credential, external provider call, SMS, role assignment, Super Admin bootstrap, destructive database operation, commit, or push was performed. PostgreSQL checks used only a new disposable local `postgres:16` container.

### 13.1 Root causes and long-term fixes

- `pnpm check:boundaries` (4 violations: 2 files, 2 rules each):
  - Root cause: `authorization-catalog.provisioning.pg.test.ts` and `company-verification.pg.test.ts` imported private `AuditRepository` from `../audit/audit.repository.js` to compose `new AuditService(new AuditRepository())`. This bypassed the audit module public surface and triggered `audit-internal-private` and `audit-repository-private`.
  - Classification: test design issue plus module encapsulation gap.
  - Fix: added public `createAuditService()` composition helper in `apps/api/src/audit/audit.module.ts`. The repository stays private inside the audit module. Both PostgreSQL tests now use the helper and import only the `AuditService` type. No boundary rule, allowlist, warning, or file move was used.
- `pnpm typecheck` (TS2367 at `packages/shared/src/contracts/authorization-catalog.test.ts(42,47)`):
  - Root cause: `AUTHORIZATION_ROLES` has a literal union type that excludes the removed legacy role code `'store_user'`. The comparison `role.code === 'store_user'` therefore had no type overlap, so TypeScript reported TS2367.
  - Classification: typing defect in the assertion, not in production code.
  - Fix: map role codes to `readonly string[]` before asserting `not.toContain('store_user')`. The test still proves the legacy role is absent. No cast, `@ts-ignore`, relaxed compiler setting, or weakened assertion was added.
- `pnpm lint` (293 errors):
  - `@typescript-eslint/no-explicit-any` (212): test doubles, DTO literals, query objects, and some service code used `as any`. Fixed with proper Prisma types, generated enums (`ProductStatus`, `OfferStatus`, etc.), `Prisma.TransactionClient`, typed mock helpers, and narrow `as unknown as` only for deliberate runtime test doubles or invalid fixtures. Production services and repositories no longer use `as any`.
  - `@typescript-eslint/no-unused-vars` (43): unused imports, variables, parameters, and stale comments across API, web, and Hallmark skill scripts. Removed dead code and imports without changing behavior. In `products.service.test.ts`, the list-row fixture now uses `Prisma.Decimal` and preserves the PostgreSQL `Decimal(12,3)` string format with `toFixed(3)`.
  - `@typescript-eslint/consistent-type-imports` (34): false positives in NestJS decorated classes because ESLint parsed without a TypeScript project and could not see `experimentalDecorators` / `emitDecoratorMetadata`. TypeScript emits runtime `design:paramtypes` from value imports; changing those to `import type` would break DI and DTO validation. Fixed `packages/config/eslint/base.mjs` to use `projectService` with the workspace `tsconfigRootDir`, plus a narrow five-file `allowDefaultProject` list for config files and tooling fixtures outside package tsconfigs. Non-decorated type-only imports were converted to `import type`. No lint rule was disabled or weakened.
  - `react-hooks/exhaustive-deps` (4): stale `// eslint-disable-next-line react-hooks/exhaustive-deps` comments referenced a plugin that is not installed or configured. Removed the stale comments while keeping explanatory prose. No active rule was disabled.
  - Classification: lint/tooling configuration defect, dead code, and overly broad `any` in tests; no rule suppression or broad ignore was used.

### 13.2 Changes

- Boundary: public `createAuditService()` factory; tests use the public audit module entry.
- TypeScript: widened mapped role codes to `readonly string[]` for the negative catalog assertion.
- ESLint: project-aware parser configuration for decorated NestJS files; narrow `allowDefaultProject` entries for five files outside package tsconfigs.
- Lint cleanup: removed unused code, replaced `as any` with real types or narrow runtime test-double casts, removed stale unmounted React hook disable comments, and corrected stale test fixture typing.
- Docs: updated this roadmap with §13 and status notes for `REL-001` and `FE-002`. `REL-001` and `FE-002` remain `PARTIALLY COMPLETE` because no real GitHub Actions run occurred. All finding severities and the overall `FAIL` status are unchanged.

### 13.3 Test evidence

- `pnpm check:boundaries`: exit 0; 4 workspace packages, 0 manifest violations; 343 modules, 1446 dependencies; boundary rules 0 violations; check passed.
- `pnpm typecheck`: exit 0; `packages/shared`, `apps/api`, and `apps/web` all Done.
- `pnpm lint`: exit 0; repository-wide ESLint passed with no errors.
- `pnpm test`: exit 0; shared 2 files / 6 tests; web 14 files / 138 tests; API 70 files / 1079 tests (86 files / 1223 tests total).
- `pnpm build`: exit 0; shared, API, and web production builds passed.
- `pnpm test:boundaries`: exit 0; 14 negative cases across 12 rules passed, 16 violations detected; legal baseline and manifest cases passed.
- `pnpm test:e2e:mock`: exit 0; 13 mocked Playwright tests passed.
- Disposable local PostgreSQL 16 on `127.0.0.1:55434` (`xdealer_test` database, local test credential, removed after the run): `prisma db push` exit 0; `pnpm --filter @xdealer/api test:pg` exit 0; 12 files / 130 tests passed.
- `git diff --check`: exit 0. No schema or migration changes. Container removed after the run.

### 13.4 Acceptance criteria

- Boundary rules stay active and `pnpm check:boundaries` passes: met.
- `pnpm typecheck` passes with existing strict compiler configuration and no suppression: met.
- `pnpm lint` passes repository-wide with no disabled rules, broad ignores, or weakened config: met.
- Existing behavior and prior work-tree changes are preserved: met by unit, mock E2E, build, boundary, and PostgreSQL regression results.
- Roadmap records root causes, changes, evidence, acceptance criteria, and remaining failures: this section.
- `REL-001` and `FE-002` are not closed without a real GitHub Actions run: preserved as `PARTIALLY COMPLETE`.
- No finding severity changed merely because code changed; Production Readiness remains `FAIL`: preserved.

### 13.5 Files changed in this wave

- Boundary and type fixes: `apps/api/src/audit/audit.module.ts`, `apps/api/src/admin/authorization-catalog.provisioning.pg.test.ts`, `apps/api/src/admin/company-verification.pg.test.ts`, `packages/shared/src/contracts/authorization-catalog.test.ts`.
- ESLint config: `packages/config/eslint/base.mjs`.
- API source: `apps/api/src/admin/authorization-catalog.provisioning.ts`, `apps/api/src/auth/devsms-otp-delivery.provider.ts`, `apps/api/src/auth/otp.service.ts`, `apps/api/src/company-members/company-members.service.ts`, `apps/api/src/dealer-offers/dealer-offers.repository.ts`, `apps/api/src/dealer-offers/dealer-offers.service.ts`, `apps/api/src/dealer-offers/dto/list-offers-query.dto.ts`, `apps/api/src/products/products.service.ts`.
- API tests: `apps/api/src/admin/admin.company-verification.test.ts`, `apps/api/src/admin/authorization-catalog.provisioning.pg.test.ts`, `apps/api/src/admin/company-verification.pg.test.ts`, `apps/api/src/admin/platform-operator.bootstrap.pg.test.ts`, `apps/api/src/admin/platform-operator.bootstrap.test.ts`, `apps/api/src/auth/otp-audit.test.ts`, `apps/api/src/auth/otp-cleanup.service.test.ts`, `apps/api/src/auth/otp-delivery-outcomes.test.ts`, `apps/api/src/auth/otp-rate-limiter.test.ts`, `apps/api/src/auth/otp.pg.test.ts`, `apps/api/src/cli/cli-context.test.ts`, `apps/api/src/companies/companies.pg.test.ts`, `apps/api/src/contact-events/contact-events.pg.test.ts`, `apps/api/src/contact-events/contact-events.service.test.ts`, `apps/api/src/dealer-offers/dealer-offers.pg.test.ts`, `apps/api/src/dealer-offers/dealer-offers.service.test.ts`, `apps/api/src/e2e/harness-security.test.ts`, `apps/api/src/products/products.controller.test.ts`, `apps/api/src/products/products.pg.test.ts`, `apps/api/src/products/products.service.test.ts`, `apps/api/src/store-search/store-context.resolver.test.ts`, `apps/api/src/store-search/store-search.controller.test.ts`, `apps/api/src/store-search/store-search.pg.test.ts`, `apps/api/src/store-search/store-search.service.test.ts`.
- Web: `apps/web/src/features/dealer-offers/DealerOfferCreateScreen.tsx`, `apps/web/src/features/dealer-offers/DealerOfferDetailScreen.tsx`, `apps/web/src/features/dealer-offers/DealerOffersScreen.tsx`, `apps/web/src/features/dealer-offers/DealerOffersScreen.test.tsx`, `apps/web/src/features/store-search/OfferComparisonCard.tsx`, `apps/web/src/features/store-search/ProductOffersScreen.tsx`, `apps/web/src/features/store-search/ProductOffersScreen.test.tsx`, `apps/web/src/features/store-search/StoreSearchScreen.tsx`, `apps/web/src/lib/api/client.test.ts`, `apps/web/src/lib/contact-links.ts`, `apps/web/e2e/mocked/dealer-mocked.spec.ts`, `apps/web/e2e/mocked/store-mocked.spec.ts`.
- Skill tooling: `.agents/skills/hallmark/scripts/capture.mjs`, `.agents/skills/hallmark/scripts/sloplint-render.mjs`, `.agents/skills/hallmark/scripts/sloplint.mjs`.
- Roadmap: `docs/planning/PRODUCTION_REMEDIATION_ROADMAP_V1.md`.
- Pre-existing working-tree changes from §11 and §12 were preserved unchanged.

### 13.6 Remaining failures and blockers

- Local repository checks: no remaining failures in `check:boundaries`, `typecheck`, `lint`, `test`, `build`, `test:boundaries`, `test:e2e:mock`, or PostgreSQL `test:pg`.
- No real GitHub Actions run occurred because commit/push is prohibited. `REL-001` and `FE-002` remain `PARTIALLY COMPLETE` until the workflow runs successfully on GitHub Actions.
- All seven P0 findings remain open and NOT VERIFIED. Migration replay (`DB-001`), owner approvals, production infrastructure checks, provider verification, and other tasks in §3 remain blocked.
- Overall Production Readiness remains `FAIL`.

## 14. Post-lint semantic review follow-up (2026-12-24)

Baseline: branch `main`, HEAD `8896f83c04efbe93f90d05a792c06bd1ae33600a`. All previous work was preserved. No Prisma schema change, migration, production access, real credential, external provider call, SMS, commit, or push occurred. PostgreSQL checks used a new disposable local `postgres:16` container, removed after the run.

### 14.1 Root causes and changes

- F-01 — Next.js standalone E2E startup:
  - Root cause: `apps/web/next.config.mjs` sets `output: 'standalone'` with the workspace root as `outputFileTracingRoot`. The build emits `.next/standalone/apps/web/server.js`. Next.js docs state standalone `server.js` is the supported runtime and does not copy `.next/static` or `public`. The previous `pnpm start` used unsupported `next start` and emitted a warning.
  - Change: `apps/web/package.json` now starts `node scripts/start-standalone.mjs`. The helper copies `.next/static` into `.next/standalone/apps/web/.next/static`, copies `public` only if present, forces `NODE_ENV=production`, `HOSTNAME=127.0.0.1`, `PORT=3000`, and imports the standalone `server.js`. `apps/web/playwright.config.ts` still calls `pnpm start`, which now matches the actual build mode. No CI YAML change was needed; the Docker image already copies standalone output and `.next/static`.
  - Verification: `required-server-files.json` reports `relativeAppDir: "apps/web"`; no `apps/web/public` directory exists; after `pnpm build`, `CI=1 pnpm test:e2e:mock` passed 13 tests with exit 0 and no Next start warning; static assets were present under `.next/standalone/apps/web/.next/static` after startup.
- F-02 — Refresh-token assertion:
  - Root cause: `expect(oldRow?.replacedBy).not.toBeNull()` passes when `oldRow` is missing. The same optional-chain pattern existed for `session?.revokedAt`.
  - Change: `apps/api/src/auth/refresh-token.pg.test.ts` now asserts `oldRow` and `session` are not null, `replacedBy` is a string, and `revokedAt` is a `Date`. Reuse and session-revocation semantics are unchanged.
- F-03 — PostgreSQL fixture typing:
  - Root cause: `seedUser` in `apps/api/src/database/partial-unique-indexes.pg.test.ts` spread untyped overrides and used `as never`.
  - Change: removed `as never`. The helper now uses `SeedUserOverrides = Partial<Pick<Prisma.UserUncheckedCreateInput, 'status' | 'deletedAt'>>` and `UserStatus.active`. Test guarantees are unchanged.

### 14.2 Files changed in this follow-up

- `apps/web/package.json`
- `apps/web/scripts/start-standalone.mjs` (new)
- `apps/api/src/auth/refresh-token.pg.test.ts`
- `apps/api/src/database/partial-unique-indexes.pg.test.ts`
- `docs/audits/POST_LINT_SEMANTIC_REVIEW_V1.md`
- `docs/planning/PRODUCTION_REMEDIATION_ROADMAP_V1.md`

### 14.3 Test evidence

- `pnpm typecheck`: exit 0; shared, API, and web Done.
- `pnpm build`: exit 0; shared, API, and web builds passed.
- `pnpm lint`: exit 0.
- `CI=1 pnpm test:e2e:mock`: exit 0; 13 mocked tests passed; web server command logged as `node scripts/start-standalone.mjs`; no Next standalone warning.
- `pnpm test:boundaries`: exit 0; 14 negative cases across 12 rules passed, 16 violations detected.
- Disposable PostgreSQL 16 on `127.0.0.1:55435`: `prisma db push` exit 0; focused `refresh-token.pg.test.ts` plus `partial-unique-indexes.pg.test.ts` run 5 times, each 2 files / 16 tests passed, exit 0; full `pnpm --filter @xdealer/api test:pg` passed 12 files / 130 tests, exit 0.
- `git diff --check`: exit 0.
- Hosted GitHub Actions was not run. No claim is made that hosted CI passed.

### 14.4 Acceptance and remaining blockers

- F-01, F-02, and F-03 are resolved locally. F-04 and F-05 remain low advisories from `docs/audits/POST_LINT_SEMANTIC_REVIEW_V1.md`.
- `REL-001` and `FE-002` remain `PARTIALLY COMPLETE` until a real GitHub Actions run succeeds.
- All seven P0 findings remain open and NOT VERIFIED. `DB-001` migration replay remains blocked. Overall Production Readiness remains `FAIL`.

## 15. Container resource limits — INF-006 (2026-12-24)

Baseline: branch `main`, HEAD `8896f83c04efbe93f90d05a792c06bd1ae33600a`. All prior working-tree changes were preserved. The working tree remains uncommitted; no staged changes existed at inspection. No Prisma schema change, migration, production access, real credential, external provider call, SMS, Super Admin bootstrap, role assignment, commit, or push occurred. The Compose check used placeholder-only local values in a temporary file that was removed after the run. PostgreSQL tests were not run because this task changed no database or API behavior.

### 15.1 Selected finding and rationale

- Current state at selection: all seven P0 findings and the open P1 findings require production access, schema or migration work, an owner decision, or a real hosted CI run. `REL-001` and `FE-002` are `PARTIALLY COMPLETE` only because no commit/push and no GitHub Actions run occurred. `REL-002`, `REL-004`, `REL-005`, and `DB-003` are already complete.
- Eligible P2 comparison: `SEC-007`, `FE-001`, `DB-006`, and `OPS-001` need owner, architecture, or production input; `REL-003` depends on an architecture decision and possibly schema; `INF-002` depends on `INF-001` TLS and production Compose health status. `INF-006` needs no owner approval, schema change, migration, external operator action, or real credential. The audit lists owner approval: no, schema migration: no, external operator action: no.
- Risk: without CPU and memory limits, one production container can exhaust host CPU or memory and destabilise the API, web, or Nginx services.
- Acceptance criteria: every service in `docker/production/docker-compose.yml` has positive CPU and memory limits under `deploy.resources.limits`; Compose configuration validation succeeds (operators use `config --quiet`; CI uses placeholder-only values via `pnpm test:compose`); negative policy tests fail for missing or invalid limits.
- Why local: the change is repository configuration plus a config validation test. It does not start production services, use production secrets, or change runtime application behavior.

### 15.2 Root cause and implementation

- Root cause: `api`, `web`, and `nginx` in `docker/production/docker-compose.yml` had no `deploy.resources.limits`. Containers could consume unbounded host resources.
- Change: added baseline limits to all three services:
  - `api`: `cpus: "1.00"`, `memory: 512M`.
  - `web`: `cpus: "0.50"`, `memory: 512M`.
  - `nginx`: `cpus: "0.25"`, `memory: 128M`.
- Added `scripts/production-compose-policy.mjs`: checks that required services exist and every service has a positive CPU limit and a positive memory limit. It accepts normalized Compose values such as bytes or unit strings and rejects missing, zero, negative, or invalid values.
- Added `scripts/verify-production-compose.mjs` and root script `pnpm test:compose`: runs the real `docker compose --env-file <temporary-placeholder-file> -f docker/production/docker-compose.yml config --format json`, validates the real output, and runs 6 negative cases: missing service, missing limits block, missing CPU limit, missing memory limit, zero CPU limit, and invalid memory value.
- Updated `docs/infrastructure/DOCKER.md` with the baseline limit table and the validation command.
- Updated `docs/audits/PRODUCTION_READINESS_AUDIT_V1.md` INF-006 with the completion note and evidence limits.

### 15.3 Files changed in this task

- `docker/production/docker-compose.yml`
- `scripts/production-compose-policy.mjs` (new)
- `scripts/verify-production-compose.mjs` (new)
- `package.json`
- `docs/infrastructure/DOCKER.md`
- `docs/audits/PRODUCTION_READINESS_AUDIT_V1.md`
- `docs/planning/PRODUCTION_REMEDIATION_ROADMAP_V1.md`

### 15.4 Validation evidence

- `pnpm test:compose`: exit 0. Real Compose output reported `api(cpus=1, memory=536870912)`, `web(cpus=0.5, memory=536870912)`, `nginx(cpus=0.25, memory=134217728)`. Policy baseline and all 6 negative cases passed.
- `pnpm check:boundaries`: exit 0; 4 workspace packages, 0 manifest violations; 343 modules, 1446 dependencies, 0 build-output modules; 0 boundary rule violations.
- `pnpm test:boundaries`: exit 0; 14 bad cases across 12 rules, 16 violations detected; 11 manifest negative cases passed.
- `pnpm typecheck`: exit 0; shared, API, and web Done.
- `pnpm lint`: exit 0.
- `pnpm build`: exit 0; shared, API, and web builds passed.
- `git diff --check`: exit 0.
- PostgreSQL integration tests were not run: no database schema, migration, query, repository, or API code changed. Prior disposable PostgreSQL evidence in §12 and §14 remains historical.

### 15.5 Status and remaining limitations

- `INF-006` status: **COMPLETE** for repository implementation, local Compose configuration validation, and local Docker Engine runtime limit verification. Evidence classes: **Implemented**, **Locally validated**, and **Docker Engine runtime limits verified (local development host only)**. It is not CI verified and not production verified.
- Production host sizing and actual production runtime enforcement were not measured. The limits are baseline pilot values and need review on the production host before launch. This limitation does not change the audit requirement of Compose config validation.
- No P0 or P1 finding was closed. `REL-001` and `FE-002` remain `PARTIALLY COMPLETE`. All seven P0 findings remain open and NOT VERIFIED. Overall Production Readiness remains `FAIL`.
- Next recommended action: obtain owner approval and operator input for the remaining P1 runbooks (`OPS-002` incident response tabletop and `INF-005` deployment/rollback dry run), or owner approval for `DB-001` migration readiness. No remaining P0/P1 task is locally executable under the current boundaries.

### 15.6 Docker Engine runtime enforcement verification (2026-12-24)

- Scope: local Docker Engine only. Did not start the production stack, pull images, use production environment files or secrets, or run CPU/memory stress tests.
- Environment: Docker Client/Server `29.10.2`; Docker Compose `v5.8.1`; cgroup v2 (`cgroup2fs`, `CgroupVersion=2`, `CgroupDriver=systemd`); local image `node:24.24.0-alpine` (`sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f`), already present locally.
- Fixture: isolated Compose project `xdealer-inf006-runtime-1798099910-44114` in a temporary directory. The fixture used limits extracted from `docker compose --env-file <placeholder-only temp file> -f docker/production/docker-compose.yml config --format json`. Services `api`, `web`, and `nginx` used the local Node image, a harmless `setInterval` process, and `network_mode: none`. Start command: `docker compose -p <project> -f <fixture> up -d --no-build --pull never`.
- Observed runtime values:
  - `api`: `HostConfig.Memory=536870912`, `NanoCpus=1000000000`, `CpuQuota=0`, `CpuPeriod=0`; cgroup `memory.max=536870912`; cgroup `cpu.max=100000 100000`.
  - `web`: `HostConfig.Memory=536870912`, `NanoCpus=500000000`, `CpuQuota=0`, `CpuPeriod=0`; cgroup `memory.max=536870912`; cgroup `cpu.max=50000 100000`.
  - `nginx`: `HostConfig.Memory=134217728`, `NanoCpus=250000000`, `CpuQuota=0`, `CpuPeriod=0`; cgroup `memory.max=134217728`; cgroup `cpu.max=25000 100000`.
- Result: all 12 checks passed (HostConfig memory, HostConfig NanoCpus, cgroup `memory.max`, and cgroup `cpu.max` for each service). Docker Engine inspection and active cgroup values agree with the configured limits.
- Cleanup: `docker compose -p <project> -f <fixture> down --remove-orphans --volumes` removed the three containers. Post-cleanup project container count: `0`; project network count: `0`; temporary directory and placeholder env file removed. No image was pulled and unrelated containers/networks were not changed.
- Evidence class: **Docker Engine runtime limits verified on the local development host only**. Production host sizing and production runtime enforcement are not verified.

## 16. Nginx health check — INF-002 (2026-12-24)

Baseline: branch `main`, HEAD `8896f83c04efbe93f90d05a792c06bd1ae33600a`. All prior working-tree changes were preserved. No Prisma schema change, migration, production access, real credential, external provider call, SMS, privileged bootstrap, role assignment, commit, or push occurred. The runtime verification used a disposable local Docker network, generated temporary self-signed certificate, and fake local Node upstreams; all temporary resources were removed.

### 16.1 P2 reconciliation and selection

- `REL-004`, `REL-005`, `INF-006`, and `FE-003` were already complete or verified. `SEC-007` and `FE-001` need an architecture decision about browser token transport. `DB-006` needs owner decisions and possibly schema changes. `OPS-001` needs production log collection and an owner/operator decision. `REL-003` needs a shared rate-limit design decision and possibly schema changes. `INF-002` needs no owner approval, schema change, migration, production access, real credentials, or external provider call.
- Selected finding: `INF-002`, because it affects container health and operational resilience and is fully testable locally with a disposable Docker topology.
- Reconciliation note: the pre-change healthcheck already used `wget --no-check-certificate`, so the certificate-hostname failure did not reproduce with the pinned BusyBox image. The check still depended on loopback HTTPS and relied on certificate-verification bypass, so it did not decouple container health from public TLS configuration. The fix removes that dependency rather than relying on the bypass.

### 16.2 Root cause and implementation

- Root cause: the Nginx container healthcheck probed `https://127.0.0.1/api/v1/health`. That path requires the public TLS listener and a certificate-verification bypass because the production certificate does not cover `127.0.0.1`. It couples internal container health to the public certificate identity and TLS behavior.
- Change: added a loopback-only Nginx listener on `127.0.0.1:8081` with `location = /healthz`, which proxies to `http://api:4000/api/v1/health`. The listener is not published to the host and is not reachable from other containers.
- Change: the Nginx Compose healthcheck now runs `wget -q -O /dev/null http://127.0.0.1:8081/healthz`. It still fails when Nginx cannot reach the API liveness endpoint, but it does not use TLS or certificate-verification bypass.
- Added Compose policy rules for the Nginx healthcheck: required healthcheck, reject loopback HTTPS or `--no-check-certificate`, and require the `http://127.0.0.1:8081/healthz` target. Added three negative cases to the Compose validation.
- Added `scripts/verify-production-nginx-health.mjs`: it reads the real healthcheck test from `docker compose config --format json`, starts a disposable Docker topology with a temporary certificate that does not cover `127.0.0.1`, and checks that Docker health status becomes `healthy`; direct loopback HTTPS rejects the mismatched certificate; the health listener is not reachable from another container; and Docker health status becomes `unhealthy` after the API upstream stops.

### 16.3 Files changed in this task

- `docker/production/nginx/default.conf`
- `docker/production/docker-compose.yml`
- `scripts/production-compose-policy.mjs`
- `scripts/verify-production-compose.mjs`
- `scripts/verify-production-nginx-health.mjs` (new)
- `package.json`
- `docs/infrastructure/DEPLOYMENT.md`
- `docs/infrastructure/DOCKER.md`
- `docs/audits/PRODUCTION_READINESS_AUDIT_V1.md`
- `docs/planning/PRODUCTION_REMEDIATION_ROADMAP_V1.md`

### 16.4 Validation evidence

- `pnpm test:compose`: exit 0. Real Compose config validated; 6 resource-limit cases and 3 Nginx healthcheck negative cases passed (9 negative cases total). Runtime disposable Docker check printed: `Docker health status becomes healthy with a certificate that does not cover 127.0.0.1`, `direct loopback HTTPS probe rejects the mismatched certificate as expected`, `loopback health listener is not reachable from another container`, `Docker health status becomes unhealthy when the API upstream is unavailable`.
- `pnpm exec eslint scripts/production-compose-policy.mjs scripts/verify-production-compose.mjs scripts/verify-production-nginx-health.mjs`: exit 0.
- `git diff --check`: exit 0.
- Project-wide checks were run after the change; see §16.6 for exact results.
- Evidence class: **Implemented and locally validated**. The Docker Engine health status check used a disposable local topology only. Production Compose health status and production certificate behavior are not verified.

### 16.5 Status and remaining limitations

- `INF-002` status: **COMPLETE for repository implementation and local validation**. Evidence classes: **Implemented** and **Locally validated (disposable local Docker topology)**. It is not CI verified and not production verified.
- The internal health listener on `127.0.0.1:8081` is not published and does not change public ports. Public TLS certificate validity and expiry monitoring remain outside the container healthcheck; see `docs/infrastructure/MONITORING.md`.
- No P0 or P1 finding was closed. `REL-001` and `FE-002` remain `PARTIALLY COMPLETE`. All seven P0 findings remain open and NOT VERIFIED. Overall Production Readiness remains `FAIL`.
- Next recommended action: obtain owner approval and operator input for the remaining P1 runbooks (`OPS-002`, `INF-005`) and owner approval for `DB-001` migration readiness. No remaining open P0/P1 task is locally executable under the current boundaries.

### 16.6 Project-wide check results

- `pnpm lint`: exit 0.
- `pnpm check:boundaries`: exit 0; 4 workspace packages, 0 manifest violations; 343 modules, 1446 dependencies, 0 build-output modules; 0 boundary rule violations.
- `pnpm test:boundaries`: exit 0; 14 bad cases across 12 rules, 16 violations total; 9 legal files stayed clean; 11 manifest negative cases passed.
- `pnpm typecheck`: exit 0; shared, API, and web Done.
- `git diff --check`: exit 0.
- `git status --porcelain -- apps/api/prisma`: empty output; no schema or migration changes.
- PostgreSQL integration tests were not run: no database schema, migration, query, repository, or API code changed.

## 14. Hosted CI verification (2026-12-24)

- Branch: `chore/production-readiness-remediation`
- Run: https://github.com/abufolio/XDealer/actions/runs/51558947974
- Commit: `f4619f4ac0aaeefbea36bde8f0516abae516e35e`
- `verify`: SUCCESS
- `api-postgres`: SUCCESS (12 test files, 130 tests)
- `web-e2e`: SUCCESS (13 mocked E2E tests)
- Overall run: SUCCESS
- PR #1 remains open and unmerged.
- `REL-001` and `FE-002` are now COMPLETE based on hosted CI evidence.
- All seven P0 findings remain open or NOT VERIFIED. Overall Production Readiness remains FAIL.

## 17. P0 evidence acquisition matrix (2026-12-24)

This matrix is a planning artifact. It is not proof that any finding is complete. No finding may be marked COMPLETE without the required evidence listed below. Responsible parties are role classes, not named individuals. No real person, approval, credential, or production value is assigned here.

Authority classes used below: Owner decision (C), Infrastructure operator (D), Application engineering (A), Production-only verification (E).

| Finding | Required evidence | Responsible party | Prerequisite | Verification method |
|---|---|---|---|---|
| SEC-001 | Measured real Nginx socket peer IP/CIDR; `TRUSTED_PROXY_CIDRS` set to that value only; forged-header smoke test in the production topology showing client identity and rate-limit identity cannot be spoofed | Owner decision + Infrastructure operator + Production-only verification | Production host access; approved Nginx deployment; no guessed or local CIDRs | Production proxy smoke test with forged `X-Forwarded-For` from an untrusted peer; inspect API `req.ip` and rate-limit identity |
| SEC-002 | Host firewall rules; container port exposure review; external network scan showing the API port is not reachable; database reachable only from approved API hosts | Owner approval + Infrastructure operator + Production-only verification | Production host access; SEC-001 for proxy boundary alignment | External network scan from an approved external host; review of Docker networks and firewall configuration |
| SEC-003 | One controlled production OTP request; redacted provider log showing an accepted delivery; user receipt of exactly one SMS | Owner approval + Infrastructure operator (credentials) + Application engineering (log review) + Production-only verification | Valid production DevSMS configuration and credentials; approved test phone number | Controlled live SMS test with one phone number; inspect redacted logs for secrets or OTP codes |
| DB-001 | Approved schema freeze; migration review record; clean-database migration drill report; constraint and index verification | Owner decision (schema freeze) + Application engineering (migration review and drill) + Production-only verification for the production database | Owner approval for schema freeze and migration stage; disposable database for the drill | Apply all migrations to an empty PostgreSQL database; run tests; inspect constraints and indexes |
| INF-001 | Valid production TLS certificate and key mounted; TLS handshake test; certificate validity and expiry monitoring | Owner approval + Infrastructure operator (mount files) + Production-only verification | Approved certificate; Nginx configuration; SEC-005 for browser verification | TLS handshake test against the production hostname; certificate chain and expiry check |
| INF-003 | Approved RPO/RTO; approved backup destination and access model; successful restore drill report in a disposable database | Owner decision (RPO/RTO, destination, access model) + Infrastructure operator (backup and restore execution) + Application engineering (drill procedure) + Production-only verification | Owner-approved targets and access model; approved environment for the drill | Restore drill in a disposable database; verify data integrity and timing |
| INF-004 | Alert-channel and monitoring ownership decisions; defined thresholds and escalation responsibilities; verified alert firing in an approved test environment | Owner decision (channel, ownership, thresholds) + Infrastructure operator (setup) + Application engineering (instrumentation) + Production-only verification | Owner decisions; approved test environment | Trigger test conditions and confirm alerts fire and route to the correct owners |

### Dependencies between P0 findings

- SEC-001 must complete before SEC-002.
- SEC-005 and INF-001 must complete before browser and TLS verification.
- SEC-003 must complete before live pilot authentication.
- DB-001 must complete before DB-002, DB-003, and DB-004.
- INF-003 and INF-004 must complete before operational readiness.
- INF-005 acceptance depends on INF-001, SEC-001, SEC-002, SEC-005, and SEC-008 for a full production deployment.
- OPS-002 acceptance depends on owner review and a tabletop exercise; it has no code or schema dependency.

This matrix does not change any finding status. All seven P0 findings remain open or NOT VERIFIED. Overall Production Readiness remains FAIL.

## 18. Monitoring architecture design milestone (2026-12-24)

This milestone is documentation only. It does not change `INF-004` status.

### 18.1 Scope

- `docs/infrastructure/MONITORING.md` now defines a vendor-neutral monitoring and alerting architecture.
- It separates implemented and locally verified behavior from proposed architecture.
- It defines a monitoring signal matrix for API/HTTP, PostgreSQL, authentication/security, infrastructure, and web.
- It defines a four-level alert severity model and an incident lifecycle.
- It defines security and privacy controls for monitoring.
- It defines 11 testable acceptance criteria for `INF-004`.
- It now defines monitoring network boundaries: public probes through Nginx, internal readiness through
  private `api-net`, and Docker health status for Nginx loopback health.
- It now defines an independent watchdog with a separate notification route and a second dead-man mechanism.
- It now classifies existing log evidence against missing instrumentation using verified source facts.
- It now documents two-stage log redaction, including the verified `initData` gap in
  `apps/api/src/logging/redaction.ts`.
- It now defines PostgreSQL connectivity alert deduplication by stable logical fingerprint.

### 18.2 Status preservation

- `INF-004` remains `OPEN`.
- No implementation, provider configuration, alert test, or production verification exists.
- `INF-004` may not be marked `PARTIALLY COMPLETE` or `COMPLETE` on documentation alone.
- P0 statuses are unchanged.

### 18.3 Actual source findings recorded

- `RequestLoggingInterceptor` emits latency for successful requests; `AllExceptionsFilter` emits latency,
  code, route, method, and status for failures.
- OTP rejected and unknown outcomes become normalized exception codes; accepted OTP outcome is not
  emitted as its own category event.
- `AUTH_REFRESH_REUSE` is represented as a normalized exception code.
- Web API client has no central telemetry event.
- Nginx config has no explicit structured public access-log format.
- No host, container, or PostgreSQL exporter exists.
- `apps/api/src/logging/redaction.ts` does not explicitly classify `initData` as a sensitive key. This finding was recorded at design time; it is addressed by the application telemetry phase in §18.7. The historical record is preserved.
- Readiness is excluded from the public prefix and Nginx returns `404` for `/health/ready`.
- Nginx loopback health on `127.0.0.1:8081/healthz` is container-loopback-only.

### 18.4 New acceptance requirements

- Public probes must run through Nginx for Web `/` and API `/api/v1/health`; never direct API origin.
- Internal readiness must run through approved private `api-net`; public `404` behavior is preserved.
- Nginx loopback health must be observed through Docker Engine health status, not remote probing.
- PostgreSQL connectivity must produce one deduplicated SEV-1 page per fingerprint.
- 5xx and resource thresholds must produce alerts.
- OTP failure alerts must contain no OTP values.
- Notification, escalation, and recovery must be verified.
- Independent watchdog must detect monitoring-plane failure and watchdog self-failure.
- A controlled incident drill must be completed and documented.

### 18.5 Remaining INF-004 acceptance work

1. Instrument the API and web for metrics or define a metrics source.
2. Implement centralized log collection with two-stage redaction.
3. Implement host, container, and PostgreSQL monitoring.
4. Implement uptime probes for public and internal endpoints.
5. Implement PostgreSQL connectivity deduplication by fingerprint.
6. Implement alert rules with candidate thresholds.
7. Implement alert routing, acknowledgement, escalation, and recovery notifications.
8. Implement the independent watchdog and its dead-man mechanism.
9. Run controlled test incidents and collect evidence.
10. Obtain owner approval for provider, channel, owners, retention, and thresholds.

### 18.6 Evidence required to close INF-004

- Alert firing evidence for each acceptance criterion in `docs/infrastructure/MONITORING.md` §7.
- Recovery notification evidence.
- Escalation evidence.
- Monitoring-system self-check evidence.
- Redacted log review showing no secret leakage, including `initData` handling.
- Independent watchdog and dead-man evidence.
- Owner approval of thresholds and ownership.

### 18.7 Application telemetry and sensitive-data protection phase (2026-12-25)

This phase is implementation work in the repository only. It does not change `INF-004` status. `INF-004`
remains `OPEN` and `P0`. Overall Production Readiness remains `FAIL`.

Implemented changes:

- `apps/api/src/logging/redaction.ts`: `initData` is classified as a sensitive key at any depth.
  Matching is case-insensitive and covers separator, prefix, and Telegram launch data variants
  (`initData`, `init_data`, `init-data`, `x-init-data`, `X-Telegram-Init-Data`, `telegramInitData`,
  `tgWebAppData`). Adjacent authentication-sensitive keys are covered: `otp`, `otpCode`, `sessionId`,
  `sessionSecret`, `sessionKey`, `sessionToken`, `signingKey`, `privateKey`, `providerCredential`,
  `jwt`, and `bearer`. Free text also scrubs `initData=` assignments, JSON-style `"key":"value"`
  fields, and Telegram `hash=`/`signature=` values.
- `apps/api/src/logging/redaction.ts`: redaction fails closed. A value that cannot be redacted becomes
  `[REDACTION_FAILED]`; an invalid `Date` becomes `[Invalid Date]`.
- `apps/api/src/logging/logger.ts`: the logger wraps redaction in a fail-closed guard. If redaction
  throws, the payload is withheld and only a fixed safe marker line is written. Context strings are
  redacted. Pino redact paths include `otp`, `otpCode`, `initData`, wildcard `initData` paths, and
  `tgWebAppData` as a safety net. Request IDs, normalized error codes, route, method, status, and
  latency are preserved.
- Regression tests: `apps/api/src/logging/redaction.test.ts` and `apps/api/src/logging/logger.test.ts`
  cover nested objects, arrays, mixed-case keys, adjacent authentication fields, error paths,
  free-text forms, and fail-closed behavior. Logger tests parse the real serialized pino output
  and assert that marker values are absent.

Web and Nginx inspection in this phase:

- Web API client and error handling keep only status, code, server message, details, request ID,
  timestamp, and Retry-After. They emit no telemetry and include no tokens, OTP values, or `initData`.
- Nginx uses the default combined access log with no structured format. The request line can include a
  query string. No Nginx or production infrastructure change was made.
- Deferred to a later phase: web client telemetry with an approved allowlist, structured Nginx access
  logging without query strings or headers, the stage 2 collector allowlist and second redaction pass,
  and all monitoring, metrics, alerting, and provider work. These items need owner decisions and, for
  Nginx, approved production configuration validation.

No database, schema, provider, SMS configuration, credential, key, or production infrastructure was
changed or accessed. No acceptance criterion in `docs/infrastructure/MONITORING.md` §7 is marked passed.

## 19. Backup and recovery architecture design milestone (2026-12-24)

This milestone is documentation only. It does not change `INF-003` status.

### 19.1 Scope

- `docs/infrastructure/BACKUP_AND_RECOVERY.md` now defines a vendor-neutral backup and disaster recovery architecture.
- It separates implemented, documented, proposed, and unverified capabilities.
- It defines RPO and RTO and marks all current targets as unapproved assumptions.
- It compares logical, physical, WAL/PITR, provider-managed, and hybrid backup strategies.
- It defines backup security, encryption, key custody, restore workflow, failure scenarios, and restore-drill acceptance criteria.
- It preserves the PGPASSFILE-based connection guidance and marks all commands as unverified.

### 19.2 Verified current backup capabilities

- PostgreSQL is external to the production Compose stack.
- No backup script exists in the repository.
- No production backup provider or destination is selected.
- No successful restore drill has been demonstrated.
- Production backup credentials and encryption keys are not configured by this task.
- Prisma schema and migrations exist; `DB-001` blocks production migration execution.
- Object storage is not implemented in source; it is reserved or proposed only.

### 19.3 Remaining INF-003 implementation work

1. Obtain owner approval for RPO, RTO, retention, and drill frequency.
2. Select a PostgreSQL hosting model and confirm supported backup capabilities.
3. Select a backup destination and access model.
4. Implement a dedicated least-privilege backup identity.
5. Implement protected PGPASSFILE handling and encryption.
6. Implement backup creation and integrity verification.
7. Implement independent key custody and recovery.
8. Implement restore into an isolated database.
9. Run a restore drill and measure actual RPO and RTO.
10. Obtain owner sign-off on the drill report.

### 19.4 Remaining INF-003 acceptance and evidence requirements

- Approved RPO and RTO.
- Approved backup destination and access model.
- Successful restore drill in a disposable database.
- Encryption and decryption verification.
- Independent key recovery evidence.
- Database, application, and smoke-test verification.
- Actual RPO and RTO measurements.
- Signed recovery report and owner approval.

`INF-003` remains OPEN. No backup or restore operation has been executed.
