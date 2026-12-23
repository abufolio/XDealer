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
| REL-001 | REL-001 | PostgreSQL integration tests are not in CI | P1 | Reliability | OPEN | `.github/workflows/ci.yml`; `apps/api/package.json` | Database regressions reach production | Add disposable PostgreSQL service to CI | `test:pg` passes in CI | CI run | None | None | NO | NO | NO | NO | M |
| REL-002 | REL-002 | Refresh-token rotation concurrency is unproven | P1 | Reliability | OPEN | `apps/api/src/auth/refresh-token.repository.ts` lines 13-20, 155-175; `refresh-token.pg.test.ts` | Duplicate session or failed reuse detection | Run two parallel refresh requests on PostgreSQL | One success, one reuse result | Concurrent integration test | Disposable PostgreSQL | None | NO | NO | NO | NO | M |
| REL-003 | REL-003 | Contact rate limiting is in-memory only | P2 | Reliability | OPEN | `apps/api/src/contact-events/contact-rate-limiter.ts` lines 1-20 | Limits bypassed across instances | Implement durable or shared limiting before scaling | Multi-instance enforcement | Multi-instance test | Architecture decision | None | NO | MAYBE | NO | NO | L |
| REL-004 | REL-004 | Graceful shutdown is not verified | P2 | Reliability | OPEN | `apps/api/src/main.ts`; `docker/production/docker-compose.yml` | In-flight requests fail during deploy | Enable and test shutdown hooks | Clean container stop | Container stop test | None | None | NO | NO | NO | NO | S |
| REL-005 | REL-005 | Health readiness checks only the database | P2 | Reliability | OPEN | `apps/api/src/health/health.controller.ts` lines 20-35 | Traffic may route to unhealthy instance | Define readiness scope or add checks | Documented readiness contract | Probe tests | None | None | NO | NO | NO | NO | S |

### 3.3 Database findings

| Task | Audit ID | Title | Severity | Domain | Status | Evidence | Actual risk | Proposed remediation | Acceptance criteria | Required proof | Dependencies | Blocking | Owner | Schema | Operator | Production | Complexity |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| DB-001 | DB-001 | Database freeze and migration readiness are not verified | P0 | Database | NOT VERIFIED | `apps/api/prisma/schema.prisma` header; `apps/api/prisma/migrations` | Production migration may fail | Complete migration review and clean-database drill | Migrations apply cleanly to empty DB | Migration drill report | Owner approval | None | YES | YES | NO | NO | L |
| DB-002 | DB-002 | Custom CHECK constraints are not in migrations | P1 | Database | OPEN | `apps/api/prisma/schema.prisma` final custom SQL section | Invalid business data can be inserted | Add reviewed custom SQL in migration stage | Documented CHECK constraints exist | Constraint violation tests | DB-001 | None | YES | YES | NO | NO | M |
| DB-003 | DB-003 | Partial unique indexes are unverified | P1 | Database | OPEN | `apps/api/prisma/schema.prisma` partial unique indexes | Constraint retry logic may fail | Verify index names in PostgreSQL | Documented names and predicates exist | Direct index inspection | DB-001 | None | YES | YES | NO | NO | M |
| DB-004 | DB-004 | Audit append-only is application-level only | P1 | Database/Security | OPEN | `apps/api/prisma/schema.prisma` audit notes; no role grants in migrations | Audit rows can be changed | Implement and verify database roles | Audit role has INSERT only | Permission test as audit role | DB-001, owner decision | None | YES | YES | NO | NO | M |
| DB-005 | DB-005 | OTP and grant tables lack delivery state | P1 | Database/Security | OPEN | `apps/api/prisma/schema.prisma` models `OtpCode`, `VerificationGrant`; `apps/api/src/auth/otp.service.ts` | Duplicate SMS and ambiguous verification | Design delivery-state migration | Delivery state persisted or lifecycle prevents duplicate SMS | Integration test | Owner approval, SEC-004 | SEC-004 | YES | YES | NO | NO | L |
| DB-006 | DB-006 | Required-field defaults remain unresolved | P2 | Database | OPEN | `apps/api/prisma/schema.prisma` comments for `User.status`, `Company.status`, `CompanyMember.status`, branch booleans | Inserts may fail at runtime | Close owner decisions or document app-side defaults | Creation tests pass | Entity creation tests | Owner decisions | None | YES | MAYBE | NO | NO | S |

### 3.4 Infrastructure findings

| Task | Audit ID | Title | Severity | Domain | Status | Evidence | Actual risk | Proposed remediation | Acceptance criteria | Required proof | Dependencies | Blocking | Owner | Schema | Operator | Production | Complexity |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| INF-001 | INF-001 | Production Nginx TLS paths are placeholders | P0 | Infrastructure | NOT VERIFIED | `docker/production/nginx/default.conf` lines 32-33 | No secure public access | Mount production certificate files | Valid TLS handshake | TLS test | SEC-005 | None | YES | NO | YES | YES | S |
| INF-002 | INF-002 | Nginx health check uses HTTPS on loopback | P2 | Infrastructure | OPEN | `docker/production/docker-compose.yml` healthcheck | False unhealthy containers | Review health check against TLS | Correct health status | Compose health status | INF-001 | None | NO | NO | YES | YES | S |
| INF-003 | INF-003 | No backup or restore procedure is documented | P0 | Operations | OPEN | `docs/infrastructure/BACKUP_AND_RECOVERY.md` exists but no tested script or runbook | Data loss without recovery | Create and test backup/restore runbook | Successful restore drill | Restore drill report | Production access | None | YES | NO | YES | YES | M |
| INF-004 | INF-004 | No monitoring or alerting is documented | P0 | Operations | OPEN | `docs/infrastructure/MONITORING.md` exists but implementation unverified | Outages go unnoticed | Configure monitoring, alerts, and logging | Alerts fire in test | Alert test | Production access | None | YES | NO | YES | YES | M |
| INF-005 | INF-005 | No deployment or rollback procedure is documented | P1 | Operations | OPEN | `docs/infrastructure/DEPLOYMENT.md` | Failed deploy cannot be recovered | Add deployment and rollback runbook | Dry-run deployment succeeds | Dry-run report | Production access | None | YES | NO | YES | YES | M |
| INF-006 | INF-006 | Container resource limits are not defined | P2 | Infrastructure | OPEN | `docker/production/docker-compose.yml` | Resource exhaustion | Add CPU and memory limits | Limits present and validated | Compose config validation | None | None | NO | NO | YES | YES | S |

### 3.5 Frontend findings

| Task | Audit ID | Title | Severity | Domain | Status | Evidence | Actual risk | Proposed remediation | Acceptance criteria | Required proof | Dependencies | Blocking | Owner | Schema | Operator | Production | Complexity |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| FE-001 | FE-001 | Browser session does not survive reload | P2 | Frontend | OPEN | `apps/web/src/lib/api/client.ts`; `apps/web/src/providers/SessionProvider.tsx` | User friction | Decide production token transport or document limit | Documented and tested behavior | Browser reload test | Architecture decision | None | YES | NO | NO | NO | M |
| FE-002 | FE-002 | Web E2E tests are not in CI | P1 | Frontend/Testing | OPEN | `.github/workflows/ci.yml`; `package.json` scripts | UI regressions reach production | Add E2E job to CI | E2E passes in CI | CI run | None | None | YES | NO | NO | NO | M |
| FE-003 | FE-003 | Frontend API base URL uses public configuration only | P2 | Frontend | VERIFIED | `apps/web/src/lib/api/client.ts` lines 118-145 | None identified | No change required | No server secrets exposed | Build inspection | None | None | NO | NO | NO | NO | S |

### 3.6 Operations findings

| Task | Audit ID | Title | Severity | Domain | Status | Evidence | Actual risk | Proposed remediation | Acceptance criteria | Required proof | Dependencies | Blocking | Owner | Schema | Operator | Production | Complexity |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| OPS-001 | OPS-001 | Structured logging exists, but aggregation is not documented | P2 | Operations | OPEN | `apps/api/src/logging/logger.ts`; `apps/api/src/logging/redaction.ts` | Incidents cannot be investigated | Configure log collection and retention | Logs queryable | Log query test | Production access | None | YES | NO | YES | YES | M |
| OPS-002 | OPS-002 | No incident response runbook exists | P1 | Operations | OPEN | No incident response document found | Slow incident response | Create incident response runbook | Runbook covers SMS, DB, and auth failures | Tabletop exercise | None | None | YES | NO | NO | NO | M |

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
- Backup and recovery documentation exists.
- No tested script or restore drill exists.

Remaining work:
- Create backup script.
- Create restore runbook.
- Run a restore drill in a disposable database.
- Document results.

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
- No implementation or verification exists.

Remaining work:
- Configure uptime monitoring.
- Configure structured log collection.
- Configure error tracking.
- Configure database and HTTP alerts.
- Test alert delivery.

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
EOF
echo done