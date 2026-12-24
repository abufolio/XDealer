# Incident Response Runbook

Status: **Draft for owner review.** This runbook is repository documentation only. It has not been used in a real incident, and it does not mark `OPS-002` COMPLETE. Owner review and a tabletop exercise are still required.

## 1. Scope and boundaries

This runbook covers incidents that affect the XDealer API, web application, PostgreSQL database, authentication, and DevSMS delivery.

It does not:

- Change application code, schema, migrations, or production configuration.
- Execute a deployment, rollback, restore, or provider operation.
- Disable authentication guards, rate limits, or other security controls.
- Assume that live DevSMS delivery, production infrastructure, backup restore, or migration replay has been verified.

Production readiness remains `FAIL` while the mandatory P0 findings remain open or unverified.

## 2. Health endpoints

Use these endpoints exactly as implemented:

| Endpoint | Meaning | Dependency |
|---|---|---|
| `GET /api/v1/health` | Liveness only. Returns `200` with `{ "status": "ok", "service": "xdealer-api" }` while the process can serve requests. | None. A database outage does not fail liveness. |
| `GET /health/ready` | Readiness. Returns `200` with `status: "ready"` when PostgreSQL responds within the bounded timeout. Returns `503` with `status: "not_ready"` and `database: "unavailable"` when it does not. | PostgreSQL only. |
| Nginx loopback `http://127.0.0.1:8081/healthz` | Container-local Nginx health probe. It proxies to API liveness. | Nginx and API process. |

Distinguish these signals:

- API process down: `/api/v1/health` fails.
- Database down: `/api/v1/health` can still pass while `/health/ready` fails.
- Nginx down: public traffic fails, but API and database may still be healthy.
- Web down: public pages fail, while API health may still pass.

## 3. Secret and evidence handling

Never collect, log, print, copy, or share:

- OTP codes
- Passwords
- Access tokens
- Refresh tokens
- JWT signing keys or keyring contents
- DevSMS API tokens
- Database passwords
- HMAC keys
- Environment files containing secrets

Safe evidence includes:

- Request IDs
- Route names
- HTTP status codes
- Redacted structured logs
- Timestamps
- Affected phone numbers only when required for provider support and handled under the provider's process
- Container names and health status
- Database availability status, not query results containing user data

## 4. Escalation placeholders

Replace these placeholders before any real use. Do not commit real identities or contact details.

| Role | Placeholder |
|---|---|
| Incident commander | `[OWNER_OR_ONCALL_NAME]` |
| Backend owner | `[BACKEND_OWNER]` |
| Database operator | `[DATABASE_OPERATOR]` |
| Infrastructure operator | `[INFRASTRUCTURE_OPERATOR]` |
| Product owner | `[PRODUCT_OWNER]` |
| Security contact | `[SECURITY_CONTACT]` |
| Escalation channel | `[ESCALATION_CHANNEL]` |
| Status page or user communication channel | `[USER_COMMUNICATION_CHANNEL]` |

Escalation rule: if a critical incident is not acknowledged within 15 minutes, escalate to the next role in the table.

## 5. Common triage steps

1. Record the incident start time and reporter.
2. Check `/api/v1/health`.
3. Check `/health/ready`.
4. Check Nginx container health.
5. Check Web container health.
6. Check recent structured logs for request IDs and error rates.
7. Check whether the change followed an approved deployment.
8. Do not restart, restore, or migrate anything until impact is assessed.

## 6. Scenario: SMS / DevSMS delivery outage

Detection signals:

- Users report missing OTP SMS.
- OTP verification failures increase.
- DevSMS provider errors appear in redacted logs.
- Registration or login completion rates drop.

Initial triage:

1. Confirm whether `/api/v1/health` and `/health/ready` pass.
2. Determine whether OTP requests are accepted by the API.
3. Check whether DevSMS configuration is present and valid according to `docs/infrastructure/ENVIRONMENT_VARIABLES.md`.
4. Check provider status and rate limits outside the application, if available.

Impact assessment:

- New registrations and OTP-based logins may fail.
- Existing sessions are not affected by SMS outage.
- Password or Telegram login paths, if enabled later, may provide an alternative.

Evidence to collect:

- Redacted API logs for OTP request and delivery outcomes.
- Provider response status categories, without tokens or message bodies.
- Affected time range.
- Count of failed OTP verifications.

Containment:

- Do not disable authentication guards or rate limits.
- Do not blindly retry ambiguous SMS deliveries. `SEC-004` is open: an unknown delivery outcome leaves the OTP valid, and a later resend can produce a second SMS.
- If the provider is unavailable, communicate the outage instead of forcing retries.
- Keep OTP resend cooldown and rate limits in place.

Recovery decision points:

- Resume normal operation only after a controlled OTP request succeeds end to end.
- If duplicate SMS occurred, document it and follow the provider's reconciliation process.
- A permanent fix for ambiguous delivery requires schema and owner approval (`SEC-004`, `DB-005`).

Escalation:

- Escalate to `[PRODUCT_OWNER]` if login is unavailable for users.
- Escalate to `[SECURITY_CONTACT]` if abuse or credential compromise is suspected.

User communication:

- Tell users that SMS delivery is delayed.
- Do not ask users to share OTP codes with support.

Post-incident review:

- Record provider response patterns.
- Decide whether delivery-state columns and retry rules are needed.

## 7. Scenario: PostgreSQL / database outage

Detection signals:

- `/health/ready` returns `503` with `database: "unavailable"`.
- `/api/v1/health` may still return `200`.
- Database connection errors appear in logs.
- Read or write operations fail.

Initial triage:

1. Confirm liveness and readiness separately.
2. Check database host, network, and credentials through approved operational channels.
3. Check whether the database is reachable from approved API hosts only.
4. Check recent changes to database configuration or network rules.

Impact assessment:

- Authentication, authorization, company, product, offer, and search operations that need PostgreSQL fail.
- Liveness remains green, so container restart is not automatically required.
- No migration or schema change may be attempted.

Evidence to collect:

- Readiness response.
- Redacted connection error category.
- Database host and network state from approved monitoring.
- Time of first failure.

Containment:

- Do not run migrations, `prisma db push`, or schema changes.
- Do not restore a database without an approved and tested restore procedure.
- Do not expose the database port publicly as a workaround.
- Keep API running if it can serve safe static or cached responses; otherwise remove it from routing.

Recovery decision points:

- Restore service only through an approved database recovery procedure.
- If failover or restore is used, verify row counts and application smoke tests in staging first when possible.
- `INF-003` remains open until backup and restore are verified.

Escalation:

- Escalate immediately to `[DATABASE_OPERATOR]` and `[INCIDENT_COMMANDER]`.

User communication:

- Report service degradation.
- Avoid technical details about database internals.

Post-incident review:

- Record root cause and recovery time.
- Update backup and restore documentation if gaps were found.

## 8. Scenario: Authentication and session failures

Detection signals:

- Increase in `401` or `409` responses on auth routes.
- Users cannot complete login or refresh.
- Session revocation or logout failures.

Initial triage:

1. Check `/api/v1/health` and `/health/ready`.
2. Check whether the failure affects all users or a subset.
3. Check signing key and keyring file permissions and mount status.
4. Check trusted proxy configuration if client IP or rate limiting is involved.
5. Check DevSMS delivery if OTP is involved.

Impact assessment:

- Login and session refresh may fail.
- Protected routes reject requests.
- Existing unexpired sessions may continue to work depending on the failure.

Evidence to collect:

- Redacted auth failure codes and counts.
- Affected routes and time range.
- Signing key permission status, without key contents.
- Trusted proxy configuration status, without secrets.

Containment:

- Do not bypass `AuthGuard`.
- Do not disable rate limits.
- Do not log tokens or OTP codes.
- Do not rotate signing keys without the key management runbook.

Recovery decision points:

- Restore the previous known-good signing key configuration only through approved key management.
- If trusted proxy CIDRs are wrong, correct them from measured values, not guessed values.
- `SEC-001`, `SEC-006`, and `SEC-008` may require owner decisions.

Escalation:

- Escalate auth-wide failures to `[BACKEND_OWNER]` and `[SECURITY_CONTACT]`.

User communication:

- Tell users to retry later if appropriate.
- Do not ask for OTP codes or tokens.

Post-incident review:

- Confirm no token or OTP material was exposed.
- Update authorization owner decisions if needed.

## 9. Scenario: API outage or elevated 5xx errors

Detection signals:

- `/api/v1/health` fails.
- Elevated 5xx rate.
- Container restarts or unhealthy status.
- Nginx returns 502 or 504.

Initial triage:

1. Check API container health and logs.
2. Check Nginx container health.
3. Check Web container health if pages are affected.
4. Check resource usage and recent deployments.
5. Check database readiness.

Impact assessment:

- All API-dependent user flows fail.
- Readiness may fail if PostgreSQL is unavailable.

Evidence to collect:

- Container status and restart counts.
- Redacted error logs and request IDs.
- Deployment or configuration change timeline.
- Resource usage summary.

Containment:

- Do not remove security controls to reduce errors.
- If a recent deployment caused the outage, consider rolling back only to a previous approved image tag.
- Do not change schema or run migrations during the incident.

Recovery decision points:

- Restart the API only if the process is unhealthy and the cause is known.
- Roll back the image only if the previous tag is available and approved.
- Verify `/api/v1/health` and `/health/ready` before returning traffic.

Escalation:

- Escalate to `[INCIDENT_COMMANDER]` and `[INFRASTRUCTURE_OPERATOR]`.

User communication:

- Report outage and expected update time.

Post-incident review:

- Record whether rollback was needed.
- Update deployment documentation if steps were unclear.

## 10. Scenario: Suspicious authentication activity or abuse

Detection signals:

- Repeated OTP requests from one IP or phone.
- Repeated refresh-token reuse detection.
- Unusual 401 or 429 patterns.
- Reports of unauthorized access.

Initial triage:

1. Confirm that auth guards and rate limits are active.
2. Review redacted logs for request IDs, routes, status codes, and rate-limit events.
3. Identify affected accounts or sessions without exposing tokens.
4. Check whether signing keys or trusted proxy settings changed.

Impact assessment:

- Possible account takeover or abuse.
- Service degradation for legitimate users if rate limits trigger.

Evidence to collect:

- Redacted request metadata.
- Rate-limit event counts.
- Affected user and session identifiers, not tokens.
- Timeline of suspicious activity.

Containment:

- Do not disable rate limits or auth guards.
- Revoke affected sessions through approved session management if needed.
- Block or throttle abusive sources at the approved network or application boundary.
- Preserve evidence for security review.

Recovery decision points:

- Restore normal access only after the source is contained.
- Reset credentials or sessions through approved user-management procedures.
- `SEC-006` owner decisions may affect authorization response.

Escalation:

- Escalate immediately to `[SECURITY_CONTACT]`.

User communication:

- Follow the approved security communication process.
- Do not disclose investigation details prematurely.

Post-incident review:

- Record indicators of compromise.
- Update detection and alerting rules.

## 11. Scenario: Deployment-related incident and rollback decision

Detection signals:

- Failure after a deployment or configuration change.
- Health checks fail after release.
- Error rate rises after release.

Initial triage:

1. Identify the release commit, image tag, and changed configuration.
2. Compare current behavior with the previous release.
3. Check whether the failure is in API, Web, Nginx, or database connectivity.
4. Check whether any migration or schema command was run. It should not have been run while `DB-001` is OPEN.

Impact assessment:

- New release may be unusable.
- Database state may be affected only if an unapproved migration was run.

Evidence to collect:

- Release identifier.
- Redacted deployment logs.
- Health endpoint results.
- Configuration diff without secrets.

Containment:

- Stop further changes.
- Do not run additional migrations or restore commands.
- Keep the previous image tag available.

Recovery decision points:

- Roll back the application image only if the previous tag is available and approved.
- Do not roll back database state unless an approved restore procedure exists and is tested.
- If the failure is configuration-only, correct the configuration through the approved change process.
- `INF-005` remains PARTIALLY COMPLETE until a dry run is completed.

Escalation:

- Escalate to `[INCIDENT_COMMANDER]`, `[BACKEND_OWNER]`, and `[INFRASTRUCTURE_OPERATOR]`.

User communication:

- Report degraded service if users are affected.

Post-incident review:

- Record whether the documented release procedure was sufficient.
- Update `docs/infrastructure/DEPLOYMENT.md` if steps were wrong or missing.

## 12. Post-incident review template

Record:

- Incident ID and date.
- Severity.
- Detection method.
- Timeline.
- Affected components.
- Root cause.
- Actions taken.
- What worked.
- What failed.
- Follow-up tasks with owners.
- Whether any secret, token, or OTP was exposed. If yes, follow credential rotation and disclosure procedures.

## 13. Related documents

- `docs/infrastructure/MONITORING.md`
- `docs/infrastructure/BACKUP_AND_RECOVERY.md`
- `docs/infrastructure/DEPLOYMENT.md`
- `docs/infrastructure/ENVIRONMENT_VARIABLES.md`
- `docs/backend/AUTHENTICATION.md`
- `docs/audits/PRODUCTION_READINESS_AUDIT_V1.md`
- `docs/planning/PRODUCTION_REMEDIATION_ROADMAP_V1.md`
"}