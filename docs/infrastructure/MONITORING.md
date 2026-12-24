# Monitoring

Server monitoring, error logging and Sentry are required `[FROM_TZ §8.3, §14.6]`.

## 1. Signals

| Layer | Signal | Tool |
|---|---|---|
| Uptime | HTTP health endpoints | Uptime monitor / Nginx |
| Server | CPU, RAM, disk, load | Node exporter + Prometheus `[PROPOSED]` |
| App errors | Exceptions, stack traces | Sentry |
| Logs | Structured JSON logs | Loki/ELK or provider `[PROPOSED]` |
| Database | Connections, slow queries, size | Postgres exporter `[PROPOSED]` |
| Queues | Depth, failures, latency | only after a queue backend is selected (ADR-001) |
| HTTP | p50/p95 latency, 5xx rate | Nginx logs / APM |

## 2. Required alerts

| Alert | Condition | Severity |
|---|---|---|
| API down | Health check fails 3× | Critical |
| DB down | Readiness fails | Critical |
| Error rate | 5xx > 2% for 5 min | High |
| Search latency | p95 > 800 ms for 10 min | High |
| Queue backlog | imports > 50 for 15 min | Medium |
| Notification failures | failed > 20 in 1 h | Medium |
| Disk | > 80% used | High |
| Backup failure | daily job failed | High |
| Certificate expiry | < 14 days | Medium |

## 3. Structured logging

Every log line includes:

```json
{
  "level": "info",
  "requestId": "req_...",
  "route": "GET /api/v1/search",
  "actorId": "uuid|null",
  "companyId": "uuid|null",
  "status": 200,
  "latencyMs": 142,
  "timestamp": "2026-12-03T10:15:30Z"
}
```

Rules: no secrets, no OTP, no `initData`, no passwords; hash IPs.

## 4. Sentry

- Backend and frontend projects separate.
- Releases tagged with version/SHA.
- Source maps uploaded for the frontend.
- PII scrubbing enabled.
- Alerts routed to the on-call channel.

## 5. Business monitoring (not just infra)

The seven KPIs `[FROM_TZ §13.3]` are computed daily and visible on the admin dashboard:

1. Active Stores
2. Active Dealers
3. Fresh Offers share
4. Contact Conversion
5. Repeat Stores
6. Paid Dealer Conversion
7. Dealer Retention

Anomaly alerts (e.g. fresh-offer share drops sharply) are `[PROPOSED]`.

## 6. Health endpoints

| Endpoint | Purpose |
|---|---|
| `GET /api/v1/health` | Liveness |
| `GET /health/ready` | Readiness (database only). Redis is not part of readiness while deferred. |
| Storage capability | Separate signal for the S3-compatible interface. It does not affect core readiness. |

A storage outage must not mark the API unready. Upload operations return `DEPENDENCY_UNAVAILABLE`. S3-compatible is
an interface recommendation, not an approved vendor; the storage vendor decision (O-3) remains open.

Readiness sits outside the `/api/v1` global prefix. Do not add a version segment to the readiness path.
Both endpoints exist today. With a reachable database, `GET /health/ready` returns `200` with
`status: "ready"`; when the database is unreachable or the 1000 ms ping times out, it returns `503` with
`status: "not_ready"` and `database: "unavailable"`. `storage` stays `not_configured` until a storage client exists
and never blocks core readiness. The complete readiness contract is in [DEPLOYMENT.md](./DEPLOYMENT.md) §6.

## 7. Dashboards

- API latency and error rate.
- Database connections and slow queries.
- Queue depth and job failures.
- Business KPIs.

## 8. On-call and escalation `[PROPOSED]`

- Primary and secondary on-call.
- Escalation after 15 minutes unacknowledged.
- Post-incident review for critical incidents.

## 9. Retention

- Logs: 30 days `[PROPOSED]`.
- Metrics: 90 days `[PROPOSED]`.
- Alerts history: 1 year `[PROPOSED]`.
