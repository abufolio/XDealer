# Non-Functional Requirements

These are measurable targets from the TZ `[FROM_TZ §17]`. They are **not** claims about the current system (nothing
is implemented). Each defines how it will be verified.

## NFR-001 — Home page load
- Target: home page loads quickly on a normal internet connection `[FROM_TZ §17.1]`.
- Verification: Lighthouse / WebPageTest in staging, p75 LCP target defined during stage 1 `[ASSUMPTION]`.
- Measurement: repeatable load test on a throttled 4G profile.

## NFR-002 — Search response time
- Target: p95 300–500 ms for search under normal load `[FROM_TZ §4.2, §17.1]`.
- Verification: k6/Artillery load test against staging with realistic catalog size.
- Risk: full-text search on 100k offers may need `pg_trgm` indexes and query tuning; a dedicated search service
  is a later option, not a default (`ADR-005`).

## NFR-003 — API pagination
- Every list endpoint must paginate `[FROM_TZ §17.1]`. Default page size 20, maximum 100.
- Verification: API contract tests assert `page`, `limit`, `total`, `items`.

## NFR-004 — Image optimization
- Images stored in optimized formats (WebP/AVIF) and served at responsive sizes `[FROM_TZ §17.1]`.
- Verification: storage policy check + `srcset` presence in built pages.

## NFR-005 — Large Excel in background
- Large Excel files are processed in a background job, not in the request cycle `[FROM_TZ §17.1]`.
- Verification: an import of 5,000 rows returns `202 Accepted` with a job id, and the job completes asynchronously.

## NFR-006 — Scalability targets
Architecture must be ready for `[FROM_TZ §17.2]`:
| Dimension | Target |
|---|---|
| Stores | 20,000+ |
| Dealers | 1,000+ |
| Product offers | 100,000+ |
| Geography | All regions of Uzbekistan |
| Concurrency | Many simultaneous users |

These are **design targets, not load guarantees**. The TZ states explicitly they are not a load guarantee but
architecture goals `[FROM_TZ §17.2]`.
- Verification: index strategy reviewed; load test at 10% then 100% of targets in staging.

## NFR-007 — Legal and privacy
- Consent for data collection; privacy policy and terms of use `[FROM_TZ §17.3]`.
- Dealer accepts responsibility terms for published product/price data.
- Advertising and sponsored placement are clearly labeled.
- Personal data storage/processing designed per Uzbek law.
- Legal review of e-commerce and personal-data requirements before launch `[FROM_TZ §17.3]`.
- `[OPEN_QUESTION]` Which exact law/regulator requirements apply (e.g. personal data law, advertising law) is not
  named in the TZ; requires legal confirmation.

## NFR-008 — Availability and backup
- Daily automatic backup; restore test `[FROM_TZ §14.6]`.
- Verification: documented restore drill in staging; RPO ≤ 24h, RTO target `[ASSUMPTION]`.

## NFR-009 — Monitoring
- Server monitoring, error logging, Sentry `[FROM_TZ §8.3, §14.6]`.
- Verification: a deliberately thrown error appears in Sentry and alerting fires.

## NFR-010 — DDoS and bot protection
- Basic DDoS/bot protection and rate limits on important API endpoints `[FROM_TZ §14.6]`.
- Verification: rate-limit tests return `429`; Nginx/WAF rules reviewed.

## NFR-011 — Environment separation
- Production and test environments separated `[FROM_TZ §14.6]`.
- Verification: separate databases, secrets and domains; checklist in [infrastructure/DEPLOYMENT.md](../infrastructure/DEPLOYMENT.md).

## NFR-012 — Security baseline
- No critical security defects at acceptance `[FROM_TZ §18.1]`.
- Verification: OWASP Top 10 review, dependency audit, IDOR tests (see [SECURITY_ARCHITECTURE.md](../architecture/SECURITY_ARCHITECTURE.md)).

## NFR-013 — Accessibility and mobile
- Convenient mobile navigation, search on first screen, compact product cards, easy-to-press phone/Telegram buttons,
  mobile-friendly filters and tables `[FROM_TZ §16.3]`.
- Verification: manual mobile review at 360px and 390px widths; `[ASSUMPTION]` target WCAG 2.1 AA where feasible.

## NFR-014 — Localization
- Uzbek (Latin) and Russian UI; language choice stored in the user profile; product names searchable in several
  languages `[FROM_TZ §16.2]`. English can be added later.
- Verification: all UI strings externalized in i18n catalogs; no hard-coded text.

## NFR-015 — Maintainability
- Modular monolith with clear boundaries, no circular dependencies `[FROM_TZ §8.2 + ARCHITECTURE_DECISION]`.
- Verification: dependency-cruiser / madge check in CI; lint and typecheck must pass.

## NFR-016 — API documentation currency
- OpenAPI/Swagger must be generated from code and stay consistent with the implementation `[FROM_TZ §8.1]`.
- Verification: CI fails if generated spec is out of date.

## NFR-017 — Data integrity
- No cross-company data leakage; no duplicate barcodes; no FLOAT money `[FROM_TZ §7.2]`.
- Verification: DB constraints + integration tests for tenant isolation.

## NFR-018 — Testability
- Every module has unit tests; critical flows have integration and E2E tests `[FROM_TZ §18]`.
- Verification: coverage thresholds in [testing/QUALITY_GATES.md](../testing/QUALITY_GATES.md).

## NFR-019 — Observability of business metrics
- Seven business KPIs computed from stored events, not estimated `[FROM_TZ §13.3]`.
- Verification: KPI queries reviewed and scheduled.

## NFR-020 — No premature microservices
- Do not introduce microservices at the MVP stage `[ARCHITECTURE_DECISION]`.
- Verification: architecture review of any new deployable unit.
