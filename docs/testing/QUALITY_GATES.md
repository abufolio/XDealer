# Quality Gates

Gates apply in CI and before each release. A gate is either **blocking** (must pass) or **advisory**.

## 1. Pull request gates

Commands shown here are provisional examples. Package manager/workspace and test tools are pending owner approval.
Prisma invocations must use the locally installed, pinned Prisma 7 CLI; do not use an unqualified `npx prisma`.

| Gate | Command | Blocking |
|---|---|---|
| Typecheck | `<workspace package manager> typecheck` (provisional) | ✅ |
| Lint | `<workspace package manager> lint` (provisional) | ✅ |
| Unit tests | `<workspace package manager> test --coverage` (runner pending) | ✅ |
| Integration tests | `<workspace package manager> test:integration` (tools pending) | ✅ |
| Build | `<workspace package manager> build` (provisional) | ✅ |
| Migration apply check | `<workspace package manager> exec prisma migrate diff --exit-code` (provisional) | ✅ |
| Dependency audit (high/critical) | `<workspace package manager> audit --audit-level=high` (provisional) | ✅ |
| Dependency boundaries | `<workspace package manager> depcruise` (provisional) | ✅ |
| OpenAPI drift | regenerate + `git diff --exit-code` | ✅ |
| Secret scan | gitleaks | ✅ |
| Bundle size | advisory | ➖ |
| Accessibility spot check | advisory | ➖ |

## 2. Merge-to-main gates

- All PR gates.
- E2E suite against staging.
- Staging deploy succeeds and `/health/ready` passes.
- Smoke tests: home, search, product detail, login.
- No new high/critical vulnerabilities.

## 3. Release gates `[FROM_TZ §18.1]`

- All main functions work.
- Mobile and desktop verified.
- Admin panel works fully.
- Migrations delivered and applied.
- Swagger delivered and current.
- Test results delivered.
- Backup and restore tested.
- No critical security defects.
- Code/deploy documentation delivered.
- The 15 acceptance scenarios pass.

## 4. Coverage policy `[PROPOSED]`

| Scope | Target |
|---|---|
| Changed lines | ≥ 70% |
| Business logic services | ≥ 80% |
| Auth and offers services | ≥ 90% |

Coverage below target blocks unless justified in the PR description (e.g. generated code, config).

## 5. Security gates

- No critical/high dependency vulnerability.
- IDOR test suite passes.
- Auth and authorization changes require review by a second engineer `[PROPOSED]`.
- No secrets in the repository (secret scan passes).
- No raw PII in logs (spot check + lint rule `[PROPOSED]`).

## 6. Performance gates (before production)

| Gate | Measurement |
|---|---|
| Search p95 | ≤ 500 ms at agreed load |
| Home LCP | within stage-1 defined target |
| API p95 (list endpoints) | ≤ 300 ms `[PROPOSED]` |
| Import of 5,000 rows | completes in background, no request timeout |

## 7. Documentation gates

- [ ] README and AI_CONTEXT are current.
- [ ] New endpoints documented in Swagger and the API docs.
- [ ] Schema changes reflected in the data dictionary.
- [ ] Architectural decisions recorded in ADRs.
- [ ] CHANGELOG updated.

## 8. Failure handling

- A failing gate blocks merge.
- Skipping a gate is a documented decision with an owner and an expiry date.
- Tests are never weakened to pass a gate; the cause is fixed or the gate is justified.
