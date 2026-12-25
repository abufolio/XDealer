# Monitoring

Server monitoring, error logging and Sentry are required `[FROM_TZ §8.3, §14.6]`.

This document is a **design and acceptance specification**. It is not proof that monitoring is
implemented or verified. `INF-004` remains OPEN. No monitoring provider, agent, dashboard, alert
rule, or notification channel is implemented by this document.

## 1. Status classification

| Capability | Status |
|---|---|
| API liveness endpoint `GET /api/v1/health` | Implemented and verified locally |
| API readiness endpoint `GET /health/ready` (database only) | Implemented and verified locally |
| Nginx loopback health listener `127.0.0.1:8081/healthz` | Implemented and verified locally |
| Docker health checks for `api`, `web`, and `nginx` | Implemented; locally validated in a disposable topology |
| Structured JSON logging with pino and redaction | Implemented and verified locally |
| Log level control through `LOG_LEVEL` | Implemented |
| OTP rate-limit backend selection and production requirement | Implemented in configuration validation |
| DevSMS delivery result categories (`accepted`, `rejected`, `unknown`) | Implemented |
| Sentry integration | Documented only; not implemented |
| Centralized log collection | Documented only; not implemented |
| Metrics collection and storage | Documented only; not implemented |
| Alert manager and notification routing | Documented only; not implemented |
| Host and container metrics | Documented only; not implemented |
| PostgreSQL exporter or database metrics | Documented only; not implemented |
| Synthetic browser journey monitoring | Proposed only |
| Monitoring-system self-monitoring | Proposed only |

Never describe a proposed capability as implemented.

## 2. Existing implementation

### 2.1 Health endpoints

| Endpoint | Purpose | Behavior |
|---|---|---|
| `GET /api/v1/health` | Liveness | Process is alive. Returns `200` with `{ "status": "ok", "service": "xdealer-api" }`. Does not touch PostgreSQL. |
| `GET /health/ready` | Readiness | Checks PostgreSQL with a bounded 1000 ms ping. Returns `200` with `status: "ready"` when the database is reachable. Returns `503` with `status: "not_ready"` and `database: "unavailable"` when it is not. |
| Storage capability | Separate signal | Reported as `not_configured` until a storage client exists. It never blocks core readiness. |

Readiness sits outside the `/api/v1` global prefix. Nginx returns `404` for `/health/ready` on the public edge.
Readiness is consumed only by an authorized internal monitoring probe or infrastructure component over the approved private api-net path.
External uptime probes must never request readiness.
Public Nginx must continue returning `404` for `/health/ready`.
Do not imply a load balancer is configured unless verified in the repository.

### 2.2 Nginx health

- Container health uses `wget -q -O /dev/null http://127.0.0.1:8081/healthz`.
- The listener is bound to container loopback only.
- It is not published to the host.
- It is not reachable from other containers.
- It proxies to `http://api:4000/api/v1/health`.

### 2.3 Logging

- The API writes one JSON object per line to stdout.
- Fields include `level`, `time`, `service`, `env`, `msg`, `context`, `requestId`, and redacted structured fields.
- Redaction covers `req.headers.authorization`, `req.headers.cookie`, `password`, `token`, `accessToken`, `refreshToken`, `apiKey`, and `secret`.
- Redaction now classifies `initData` as a sensitive key at any depth. Matching is case-insensitive and covers separator and prefix variants (`initData`, `init_data`, `init-data`, `x-init-data`, `X-Telegram-Init-Data`, `telegramInitData`) and Telegram launch data keys (`tgWebAppData`).
- Adjacent authentication-sensitive keys are classified too: `otp`/`otpCode`, `sessionId`/`sessionSecret`/`sessionKey`/`sessionToken`, `signingKey`, `privateKey`, `providerCredential`, `jwt`, and `bearer`. Free text also scrubs `initData=` assignments, JSON-style `"initData":"..."` fields, and Telegram `hash=`/`signature=` values.
- Redaction fails closed. If a payload cannot be redacted (throwing getter, throwing enumeration, or another redaction error), the value becomes `[REDACTION_FAILED]` or the payload is withheld with a fixed marker line. Raw payloads are never forwarded.
- Request logging keeps `requestId`, normalized `code`, `method`, `route`, `status`, and `latencyMs`. Request bodies, query strings, and authentication payloads are not logged.
- `LOG_LEVEL` controls the level and defaults to `info`.
- No secrets, OTP values, `initData`, or passwords may be logged.
- IP addresses must be hashed where required by policy.
- Evidence for application-side redaction is unit tests only: `apps/api/src/logging/redaction.test.ts` and `apps/api/src/logging/logger.test.ts` capture real serialized pino output and assert that marker values are absent.

### 2.4 Authentication and OTP observability

- OTP request failures return explicit HTTP error codes such as `OTP_DELIVERY_REJECTED` and `OTP_DELIVERY_OUTCOME_UNKNOWN`.
- Rate-limit failures return `RATE_LIMITED` or `OTP_RATE_LIMIT_BACKEND_UNAVAILABLE`.
- DevSMS results are categorized as `accepted`, `rejected`, or `unknown`, with a reason string.
- The API does not log OTP values, passwords, access tokens, refresh tokens, or signing keys.

### 2.5 What is not implemented

- No metrics endpoint or metrics library is present in the API or web application.
- No Sentry SDK is installed or configured.
- No centralized log shipper, metrics database, dashboard, or alert manager exists.
- No alert channel or escalation path is configured.
- No synthetic monitoring exists.

## 3. Monitoring architecture

### 3.1 Design goals

- Vendor-neutral.
- No commercial provider is selected by this document.
- Monitoring must not become a secondary secret-exfiltration channel.
- Every signal must be traceable to a source and a collection method.
- Proposed thresholds are initial candidates only and require load testing and owner approval.

### 3.2 Architecture diagram

```mermaid
flowchart TB
    U["Users / Browsers"] --> DNS["DNS + TLS"]
    DNS --> NG["Nginx (edge)"]
    NG --> WEB["Web container"]
    NG --> API["API container"]
    API --> PG[("External PostgreSQL")]

    subgraph Monitoring["Monitoring plane (proposed)"]
        COL["Monitoring collector"]
        METRICS["Metrics storage"]
        LOGS["Log storage"]
        ALERTS["Alert manager"]
        NOTIFY["Notification channel"]
        DASH["Dashboards"]
    end

    NG -. "access logs / health" .-> COL
    API -. "stdout JSON logs / health" .-> COL
    WEB -. "logs / health" .-> COL
    HOST["Host metrics"] -. "CPU, memory, disk, network" .-> COL
    PG -. "read-only metrics (proposed)" .-> COL
    COL --> METRICS
    COL --> LOGS
    METRICS --> DASH
    LOGS --> DASH
    METRICS --> ALERTS
    LOGS --> ALERTS
    ALERTS --> NOTIFY
    NOTIFY --> OP["Human operator"]

    EXT["External uptime probe (proposed)"] --> NG
    COL -. "readiness via private api-net" .-> API
    DOCKER["Docker Engine"] -. "container health status" .-> NG

    subgraph WatchdogDomain["Watchdog failure domain (separate)"]
        WD["Monitoring watchdog (proposed)"]
        DM["Dead-man receiver (proposed)"]
        WDNOTIFY["Watchdog notification route (proposed)"]
    end

    WD -. "self-check" .-> COL
    WD -. "self-check" .-> METRICS
    WD -. "self-check" .-> LOGS
    WD -. "self-check" .-> ALERTS
    WD -. "self-check" .-> NOTIFY
    WD --> WDNOTIFY
    WDNOTIFY --> OP
    WD -. "heartbeat" .-> DM
    DM --> WDNOTIFY
```

### 3.3 Component relationships

| Component | Relationship |
|---|---|
| Nginx | Public edge. Produces access logs and health status. Must not expose readiness publicly. |
| API | Produces liveness, readiness, structured logs, and future metrics. |
| Web | Produces health and logs. |
| PostgreSQL (external) | Provides database metrics through read-only credentials only. |
| Monitoring collector | Collects logs, metrics, and health results. Runs with least privilege. |
| Metrics storage | Stores time-series metrics. |
| Log storage | Stores structured logs with retention rules. |
| Alert manager | Evaluates alert rules and routes notifications. |
| Notification channel | Delivers alerts to operators. Channel is an owner decision. |
| Human operator | Acknowledges, escalates, and resolves incidents. |
| External uptime probe | Checks public endpoints from outside the host. |
| Monitoring watchdog | Detects monitoring-plane failure. |

### 3.4 Log collection path

1. API writes structured JSON to stdout.
2. Container runtime captures stdout.
3. A log collector reads container logs.
4. Logs are parsed, redacted, and stored.
5. Alert rules evaluate log-derived signals.
6. Raw logs containing secrets or OTP values must never be forwarded.

### 3.5 Monitoring network boundaries

Probe placement is fixed by the existing deployment boundary. Monitoring must not bypass it.
Do not modify Compose, Nginx, or application code for these boundaries; they are already in place.

- External uptime probe (outside the host):
  - Checks Web `/` through public Nginx HTTPS.
  - Checks API `/api/v1/health` through public Nginx HTTPS.
  - Never accesses the API origin directly.
- Internal readiness probe (authorized internal monitoring probe or infrastructure component):
  - Checks `/health/ready` only through the explicitly approved private `api-net`.
  - No load balancer is implied unless verified in the repository.
  - Never exposes readiness through public ingress.
  - Preserves Nginx public `404` behavior for `/health/ready`.
- Nginx loopback health:
  - `127.0.0.1:8081/healthz` remains container-loopback-only.
  - Observe it through Docker Engine container health status.
  - Do not let a remote collector directly probe this loopback address.

### 3.6 Independent watchdog

The watchdog is an independent failure-domain component. It detects failure of the monitoring plane it
observes. It must not rely exclusively on that plane.

Watched components:

1. Monitoring collector.
2. Metrics storage.
3. Log storage.
4. Alert manager.
5. Notification delivery.
6. Watchdog itself.

Design rules:

- Run the watchdog in a separate failure domain from the monitoring plane where feasible (owner decision).
- Use success heartbeats only after meaningful checks complete. A heartbeat is not a simple liveness ping.
- Meaningful checks include, at minimum:
  - Collector: fetch a known collector health or heartbeat endpoint.
  - Metrics storage: query a known series or write and read a probe series.
  - Log storage: write a synthetic log event and read it back.
  - Alert manager: query alert manager health and active alert state.
  - Notification delivery: verify the delivery endpoint or channel health through a separate route.
- The watchdog must have a separate notification route. It must not depend solely on the monitored
  notification channel.
- Detect watchdog failure with a second independent dead-man mechanism:
  - A separate dead-man service expects periodic heartbeats from the watchdog.
  - If the watchdog stops heartbeating, the dead-man triggers an alert through its own route.
- No monitoring provider is selected by this document. Endpoints, channels, and owners are placeholders.
- Watchdog checks must not store or forward secrets.

## 4. Monitoring signals

All thresholds below are **initial candidates**. They require load testing, baseline measurement, and owner
approval before use.

### 4.1 API and HTTP

| Signal | Source | Measurement | Collection method | Candidate threshold | Severity | Alert condition | Operator response |
|---|---|---|---|---|---|---|---|
| Liveness | API process | `GET /api/v1/health` status | HTTP probe | 3 consecutive failures | SEV-1 | API process unavailable | Restart or investigate process; check container health |
| Readiness | API + PostgreSQL | `GET /health/ready` status | HTTP probe | 2 consecutive failures | SEV-1 | Database dependency unavailable | Check PostgreSQL, network, credentials |
| HTTP 5xx rate | Nginx / API | Percentage of 5xx responses | Log or metrics aggregation | > 2% for 5 minutes (candidate) | SEV-2 | Elevated server errors | Inspect logs and recent deploys |
| Request latency p50/p95/p99 | API or Nginx | Response time percentiles | Metrics or log aggregation | p95 > 800 ms for 10 minutes (candidate) | SEV-2 | Slow API responses | Check database, upstream, resource usage |
| Request volume | Nginx / API | Requests per minute | Log or metrics aggregation | Sudden drop or spike (owner decision) | SEV-3 | Traffic anomaly | Check DNS, clients, incidents |
| Upstream failures | Nginx | 502/503/504 responses | Nginx access logs | > 1% for 5 minutes (candidate) | SEV-2 | Upstream unavailable | Check API container and network |
| Nginx 502/503/504 | Nginx | Count by status code | Access log aggregation | Any sustained 502/503/504 (candidate) | SEV-2 | Gateway failure | Check API and Web health |

### 4.2 PostgreSQL

PostgreSQL is external to the Compose stack. Metrics require read-only credentials and owner approval.

| Signal | Source | Measurement | Collection method | Candidate threshold | Severity | Alert condition | Operator response |
|---|---|---|---|---|---|---|---|
| Connectivity | API readiness | `GET /health/ready` database field | HTTP probe | Unavailable for 2 minutes | SEV-1 | Database unreachable | Check host, network, PostgreSQL |
| Connection pool saturation | API / PostgreSQL | Active vs configured connections | PostgreSQL metrics | > 80% of pool for 5 minutes (candidate) | SEV-2 | Pool exhaustion risk | Check slow queries and pool size |
| Connection failures | API / PostgreSQL | Failed connection count | Logs or metrics | Any sustained failure (candidate) | SEV-2 | Connection instability | Check credentials and network |
| Query latency | PostgreSQL | Slow query duration | PostgreSQL metrics | p95 > owner-defined value (candidate) | SEV-3 | Slow database | Review queries and indexes |
| Storage capacity | PostgreSQL host | Used disk space | Host metrics | > 80% used (candidate) | SEV-2 | Disk pressure | Free space or expand storage |
| Long-running transactions | PostgreSQL | Transaction duration | PostgreSQL metrics | > 5 minutes (candidate) | SEV-3 | Lock or bloat risk | Inspect and terminate if safe |
| Backup freshness | Backup system | Time since last successful backup | Backup job status | No successful backup in 25 hours (candidate) | SEV-2 | Backup missed | Investigate backup job |

Backup freshness applies only after a real backup mechanism exists. `INF-003` remains OPEN.

### 4.3 Authentication and security

| Signal | Source | Measurement | Collection method | Candidate threshold | Severity | Alert condition | Operator response |
|---|---|---|---|---|---|---|---|
| OTP request failures | API logs / responses | Count of failed OTP requests | Application logs | > 20 in 10 minutes (candidate) | SEV-3 | OTP request failures | Check validation and client behavior |
| OTP delivery failures | API / DevSMS provider | Count of `rejected` or `unknown` outcomes | Application logs | Any rejected; > 5 unknown in 10 minutes (candidate) | SEV-2 | SMS delivery problem | Check DevSMS status and credentials |
| Rate-limit activations | API / Nginx | Count of 429 responses | Logs | > 100 in 5 minutes (candidate) | SEV-3 | Possible abuse or misconfiguration | Review traffic and limits |
| Repeated authentication failures | API logs | Failed login count by IP or phone hash | Application logs | > 10 failures per IP in 5 minutes (candidate) | SEV-3 | Brute-force pattern | Review and block if needed |
| Refresh-token reuse or revocation | API logs | Security event count | Application logs | Any reuse event (candidate) | SEV-2 | Possible token theft | Revoke sessions and investigate |
| Suspicious activity patterns | API / Nginx logs | Anomaly in traffic or auth patterns | Log analysis | Owner-defined rule (candidate) | SEV-3 | Suspicious pattern | Review security logs |

Never collect OTP values, passwords, access tokens, refresh tokens, signing keys, or raw secret values.

### 4.4 Infrastructure

| Signal | Source | Measurement | Collection method | Candidate threshold | Severity | Alert condition | Operator response |
|---|---|---|---|---|---|---|---|
| CPU utilization | Host / containers | CPU percentage | Host metrics | > 80% for 10 minutes (candidate) | SEV-3 | High CPU | Scale or optimize |
| Memory utilization | Host / containers | Memory percentage | Host metrics | > 85% for 10 minutes (candidate) | SEV-2 | Memory pressure | Restart or scale |
| Disk utilization | Host | Used disk percentage | Host metrics | > 80% used (candidate) | SEV-2 | Disk pressure | Free space or expand |
| Container restarts | Docker | Restart count | Docker events | Any unexpected restart (candidate) | SEV-2 | Container instability | Inspect logs and limits |
| Container health | Docker | Health status | Docker health checks | Unhealthy for 2 minutes | SEV-1 | Container down | Restart and investigate |
| Host availability | External probe | Ping or HTTP check | External probe | 2 consecutive failures | SEV-1 | Host down | Failover or recovery |
| Network failures | Host / containers | Packet loss or connection errors | Host metrics | Sustained errors (candidate) | SEV-3 | Network issue | Check firewall and DNS |

### 4.5 Web

| Signal | Source | Measurement | Collection method | Candidate threshold | Severity | Alert condition | Operator response |
|---|---|---|---|---|---|---|---|
| Availability | Web container / Nginx | HTTP status for `/` | HTTP probe | 2 consecutive failures | SEV-2 | Web unavailable | Check container and build |
| HTTP errors | Web / Nginx | 4xx/5xx responses | Access logs | > 5% 5xx for 5 minutes (candidate) | SEV-3 | Frontend errors | Inspect logs |
| Frontend-to-API failures | Browser / API logs | Failed API calls from web | Logs or synthetic probe | > 5% for 5 minutes (candidate) | SEV-3 | Integration failure | Check API and CORS |
| Critical user journey failures | Synthetic test (proposed) | Journey completion | Approved synthetic runner | Any failure (candidate) | SEV-2 | User flow broken | Investigate and fix |

Synthetic browser journey monitoring requires owner approval before implementation.

### 4.6 Observability classification: existing evidence vs missing instrumentation

This table records verified source facts. It does not invent baselines or claim instrumentation that does not exist.

| Signal | Existing log evidence | Verified source fact | Missing instrumentation | Classification |
|---|---|---|---|---|
| API request latency percentiles | Partial: one log line per successful request with `latencyMs`; one log line per failure with `latencyMs` | `RequestLoggingInterceptor` emits latency for successful requests; `AllExceptionsFilter` emits latency, code, route, method, and status for failures | Metrics endpoint/exporter and percentile aggregation | Log evidence exists; metrics missing |
| API traffic/status counts | Partial: status and code in request/failure logs | Same as above | Centralized aggregation and time-series metrics | Log evidence exists; metrics missing |
| Public Nginx traffic/status counts | Missing: no explicit structured public access-log format | Nginx config has no explicit structured public access-log format | Structured access log plus aggregation | Missing instrumentation |
| OTP accepted/rejected/unknown outcomes | Partial: rejected and unknown become normalized exception codes | `OTP_DELIVERY_REJECTED` and `OTP_DELIVERY_OUTCOME_UNKNOWN` are logged as exception codes | Accepted OTP outcome is not emitted as its own category event | Partial; accepted outcome missing |
| Authentication failures | Partial: failed requests logged with code, route, method, status, latency | `AllExceptionsFilter` emits code, route, method, status, and latency | Hashed-identifier aggregation and metrics | Log evidence exists; metrics missing |
| Rate-limit activations | Partial: `RATE_LIMITED` and `OTP_RATE_LIMIT_BACKEND_UNAVAILABLE` logged; Nginx returns 429 | Exception filter logs rate-limit failures; Nginx `limit_req` returns 429 | Aggregation and thresholds | Log evidence exists; metrics missing |
| Refresh-token reuse | Partial: `AUTH_REFRESH_REUSE` represented as a normalized exception code | `AUTH_REFRESH_REUSE` is logged by the exception filter | Security-event aggregation and alerting | Log evidence exists; alerting missing |
| Frontend-to-API failures | Missing | Web API client has no central telemetry event | Client-side telemetry and aggregation | Missing instrumentation |
| PostgreSQL active connections vs application pool saturation | Missing | No host/container or PostgreSQL exporter exists | PostgreSQL exporter and API pool metrics | Missing instrumentation |
| Query latency | Missing | No PostgreSQL exporter exists | PostgreSQL metrics | Missing instrumentation |
| Container restarts | Missing | No Docker event collection exists | Docker event collection | Missing instrumentation |
| Host CPU, memory, disk, network | Missing | No host/container exporter exists | Host and container exporter | Missing instrumentation |

## 5. Alert severity and escalation

### 5.1 Severity model

| Severity | Meaning |
|---|---|
| SEV-1 | Critical service outage or major security incident. |
| SEV-2 | Significant degradation or critical subsystem failure. |
| SEV-3 | Warning requiring timely investigation. |
| SEV-4 | Informational event. |

### 5.2 Incident lifecycle

| Step | Requirement |
|---|---|
| Detection | Alert fires from a defined rule with a clear condition. |
| Acknowledgement | Owner acknowledges within an agreed time (candidate: 15 minutes for SEV-1/SEV-2). |
| Escalation | Unacknowledged alerts escalate to a secondary owner. |
| Incident ownership | One named incident owner is responsible until resolution. |
| Communication | Status updates go to the approved channel. |
| Resolution | Alert clears and service returns to normal. |
| Post-incident review | Required for SEV-1 and SEV-2. |

### 5.3 Alert hygiene

- Deduplicate repeated alerts.
- Group related alerts.
- Apply cooldown windows to prevent alert storms.
- Send recovery notifications when an alert clears.
- Avoid noisy alerts by tuning thresholds after measurement.
- Use separate rules for symptoms and root causes where possible.

### 5.4 Placeholders

The following are owner/operator decisions and must not be invented here:

- On-call primary owner: `<on-call-primary>`
- On-call secondary owner: `<on-call-secondary>`
- Incident commander: `<incident-commander>`
- Escalation contacts: `<escalation-contacts>`
- Notification channel: `<notification-channel>`
- Acknowledgement target: `<acknowledgement-target>`
- Escalation delay: `<escalation-delay>`

### 5.5 PostgreSQL alert deduplication

PostgreSQL connectivity failure is the primary dependency incident. Related signals must correlate to one
incident instead of producing duplicate SEV-1 pages.

- Stable logical fingerprint: `db-connectivity:<environment>:<logical-database-id>`.
  The logical database id is a stable name, not a host, port, or secret.
- Correlated signals:
  - Internal readiness `503` with `database: "unavailable"`.
  - PostgreSQL exporter failure.
  - Dependent API failures (connection errors, 5xx, pool timeouts).
- Do not emit duplicate SEV-1 pages for the same underlying outage. Group correlated signals by the
  fingerprint within an incident window or cooldown (owner-defined duration).
- An exporter failure alone is not proof of a PostgreSQL outage. If readiness passes and API traffic is
  healthy, treat exporter failure as a monitoring-plane issue, not a database incident.
- A database incident requires readiness failure plus corroborating dependency or exporter failure.
- Recovery conditions:
  - Readiness returns `200` with `status: "ready"`.
  - Exporter recovers (if it was part of the incident).
  - Dependent API error rate returns to normal.
- Send one recovery notification when all recovery conditions hold. Do not reopen the incident unless a
  new failure occurs.

## 6. Monitoring security and privacy

### 6.1 Credentials and access

- Monitoring credentials must be read-only.
- PostgreSQL monitoring credentials must have no write, schema, or migration permissions.
- Secrets must be stored in the approved protected environment or secret store.
- Monitoring agents must run with least privilege.
- Access to monitoring data must be role-based and auditable.

### 6.2 Transport and storage

- Telemetry transport must use TLS.
- Logs and metrics must be stored with access control.
- Retention periods are owner decisions.
- Candidate retention: logs 30 days, metrics 90 days, alert history 1 year. These are proposals only.

### 6.3 Redaction rules

- Never log or forward OTP values.
- Never log passwords.
- Never log access tokens, refresh tokens, or signing keys.
- Never log `initData`.
- Never log raw `DATABASE_URL` or other connection strings.
- Hash IP addresses where policy requires.
- Redact authorization and cookie headers.
- Do not print protected environment files or resolved Compose configuration.

### 6.4 Security alert access

- Security alerts must be restricted to authorized operators.
- Alert payloads must not contain secrets or OTP data.
- Failed authentication and token-reuse alerts must use hashed identifiers only.

### 6.5 Monitoring as a security boundary

Monitoring must not become a secondary secret-exfiltration channel. Any new metric, log field, or alert
payload must be reviewed for secret leakage before implementation.

### 6.6 Two-stage log redaction

Stage 1 — application source-level redaction before stdout:

- The existing API Pino implementation performs redaction before the stream.
- Implementation reference: `apps/api/src/logging/redaction.ts` and `apps/api/src/logging/logger.ts`.
- No request bodies or query strings are logged.
- No credentials or secret values are logged.
- `initData` is classified as a sensitive key at any depth, including case and separator variants and Telegram launch data keys. Regression tests are in `apps/api/src/logging/redaction.test.ts` and `apps/api/src/logging/logger.test.ts`.
- Redaction failure fails closed: the value becomes `[REDACTION_FAILED]` or the payload is withheld with a fixed safe line. Raw payloads are never forwarded.
- Previously recorded gap: `apps/api/src/logging/redaction.ts` did not explicitly classify `initData` as a sensitive key before the 2026-12-25 application telemetry phase. That gap is now addressed by source change and regression tests. Historical audit and design records are preserved.
- Web and Nginx logs do not have API Pino's protection. Do not claim they do.

Web and Nginx boundaries (inspected; changes deferred):

- Web: `apps/web/src/lib/api/client.ts` and `apps/web/src/lib/api/errors.ts` emit no console or log telemetry. `ApiError` holds status, code, server message, details, request ID, timestamp, and Retry-After only. It does not include tokens, OTP values, `initData`, or raw bodies.
- Browser telemetry is deferred to a later phase because no client telemetry design, sink, or allowlist is approved. Any future event must pass an allowlist and must not include tokens, OTP values, `initData`, phone numbers, or raw request or response bodies.
- Nginx: `docker/production/nginx/default.conf` uses the default combined access log and default error log. It has no structured log format, no request ID, no upstream or latency fields, and the request line can include a query string. That is a sensitive-data risk if a query string carries sensitive values.
- Nginx log changes are deferred to a later phase because they change production infrastructure configuration. They need an approved structured format that omits query strings and headers, plus configuration validation in an approved environment. No production Nginx, Compose, health-routing, or network-boundary change was made in this phase.
- Centralized log collection and the stage 2 collector allowlist and second redaction pass are not implemented.

Stage 2 — collector schema allowlist and second redaction pass:

- The collector applies a schema allowlist and a second redaction pass inside the trusted boundary.
- Fail-closed forwarding: if redaction fails or the schema is unknown, the event is dropped or
  quarantined. It is never forwarded raw.
- Unsafe events are quarantined or dropped inside the trusted boundary.
- Redaction-failure notifications must be safe and must not include raw payloads.
- Monitoring must not become a secondary secret-exfiltration channel.

## 7. Acceptance criteria for INF-004

No criterion is marked passed. Evidence is required for each. Application-side redaction unit tests
do not satisfy any criterion below. `INF-004` remains OPEN and P0.

| # | Criterion | Test method | Expected result | Evidence required | Responsible party | Production access needed? |
|---|---|---|---|---|---|---|
| 1 | Public probes through Nginx work | Run the external probe against public Nginx HTTPS for Web `/` and API `/api/v1/health`; confirm the API origin is never probed directly | Both probes return expected status through Nginx | Probe logs and probe configuration | Infrastructure operator | Yes |
| 2 | Internal readiness works through the private network | Probe `/health/ready` through approved private `api-net`; confirm public Nginx returns `404` for `/health/ready` | Readiness returns `200` or `503` as appropriate; public edge returns `404` | Probe output and Nginx response | Infrastructure operator + Application engineering | Yes |
| 3 | Nginx loopback health is observed through Docker health status | Inspect Docker Engine health status for the Nginx container; do not remote-probe `127.0.0.1:8081` | Health status reflects API liveness through `127.0.0.1:8081/healthz` | `docker inspect` health status output | Infrastructure operator | Yes |
| 4 | PostgreSQL connectivity incident is deduplicated | Controlled database outage in an approved test environment | One SEV-1 page with fingerprint `db-connectivity:<environment>:<logical-database-id>`; correlated signals grouped; no duplicate pages | Alert records and incident timeline | Infrastructure operator + Application engineering | Yes |
| 5 | HTTP 5xx threshold creates an alert | Generate controlled 5xx responses | Alert fires after threshold | Alert record and request log | Application engineering + Infrastructure operator | Yes for production |
| 6 | Resource threshold creates an alert | Apply controlled CPU or memory load | Alert fires after threshold | Alert record and metric graph | Infrastructure operator | Yes |
| 7 | OTP delivery failure creates a safe alert | Trigger a controlled DevSMS failure | Alert fires; no OTP value in logs or alert payload | Alert record and redacted log review | Application engineering + Infrastructure operator | Yes for production |
| 8 | Notification delivery and escalation work | Trigger a test alert and leave it unacknowledged | Notification received in the approved channel; escalation occurs after delay | Notification record and incident timeline | Operations owner + Infrastructure operator | Yes |
| 9 | Recovery notification works | Restore the failed condition | Recovery notification sent | Notification record | Infrastructure operator | Yes |
| 10 | Independent watchdog detects plane failure and self-failure | Stop or isolate a monitoring component; then stop the watchdog | Watchdog reports component failure; dead-man reports watchdog failure | Watchdog alert record and dead-man alert record | Infrastructure operator | Yes |
| 11 | A controlled test incident is completed and documented | Run a full controlled incident drill | Detection, response, and resolution documented | Incident report | Operations owner | Yes |

## 8. Owner decisions required

- Monitoring provider or self-hosted stack.
- Metrics instrumentation approach for API and web.
- Log shipper and storage.
- Alert channel and recipients.
- On-call owners and escalation contacts.
- Retention periods.
- Thresholds and severity mapping.
- Synthetic monitoring approval.
- Backup freshness alerting after a backup mechanism exists.
- Monitoring budget and hosting.

## 9. Production verification requirements

Before INF-004 can close, the following must exist:

- Implemented monitoring and alerting infrastructure.
- Verified alert firing in an approved environment.
- Alert routing and escalation evidence.
- Recovery notification evidence.
- Monitoring-system self-check evidence.
- Redacted log review showing no secret leakage.
- Owner approval of thresholds and ownership.

None of these exist yet. `INF-004` remains OPEN.