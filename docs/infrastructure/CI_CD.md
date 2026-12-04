# CI/CD

GitHub Actions `[FROM_TZ §8.3]`. The pipeline must prevent regressions and produce deployable artifacts.

## 1. Pipeline stages

```mermaid
flowchart LR
    PR["Pull request"] --> L["Lint"]
    L --> T["Typecheck"]
    T --> U["Unit tests"]
    U --> I["Integration tests"]
    I --> B["Build"]
    B --> M["Migration check"]
    M --> S["Security audit"]
    S --> A["Swagger drift check"]
    A --> D["Deploy (on main)"]
```

## 2. Jobs

| Job | Command (example) | Blocking |
|---|---|---|
| `lint` | `pnpm lint` | yes |
| `typecheck` | `pnpm typecheck` | yes |
| `unit` | `pnpm test --coverage` | yes |
| `integration` | `pnpm test:integration` | yes |
| `build` | `pnpm build` | yes |
| `e2e` | `pnpm test:e2e` (staging) | yes on main |
| `migrations` | `prisma migrate diff --exit-code` | yes |
| `security` | `pnpm audit --audit-level=high` | yes |
| `swagger` | generate + `git diff --exit-code` | yes |
| `deploy` | SSH/runner deploy script | manual approval |

## 3. Branching

- `main` is production-ready.
- Feature branches → PR → review → squash merge `[PROPOSED]`.
- No direct pushes to `main`.
- Release tags `vX.Y.Z`.

## 4. Caching and speed

- Cache `pnpm` store and Next.js build cache.
- Run jobs in parallel where independent.
- Fail fast on lint/typecheck.

## 5. Migration safety

- Check that migrations apply cleanly on a copy of the schema.
- Destructive migrations require an explicit approval label `[PROPOSED]`.
- Migrations run before the new app version starts.

## 6. Secrets in CI

- GitHub encrypted secrets per environment.
- No secrets in PR logs.
- Deploy secrets limited to the deploy job.

## 7. Deployment trigger

| Event | Action |
|---|---|
| PR opened/updated | lint, typecheck, tests, build |
| Merge to `main` | full pipeline → staging deploy |
| Tag `v*` | production deploy (manual approval) |
| Schedule nightly | dependency audit, e2e |

## 8. Rollback

- Keep previous image tags.
- Rollback = redeploy previous tag.
- Forward-only migrations: a down migration is not assumed; restore from backup if needed.

## 9. Quality gates in CI

- Coverage threshold `[PROPOSED]` (e.g. 70% lines on changed code).
- No TypeScript errors.
- No new high/critical vulnerabilities.
- OpenAPI spec committed and current.

See [testing/QUALITY_GATES.md](../testing/QUALITY_GATES.md).

## 10. Artifacts

- Docker images tagged with commit SHA and version.
- Test reports and coverage.
- Generated OpenAPI file.
