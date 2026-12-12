# CI/CD

GitHub Actions is a `[PROPOSED]` Technical Lead candidate. The TZ does not explicitly require it. The choice remains
pending ADR/project-owner closure. The pipeline must prevent regressions and produce deployable artifacts.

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

Technical Lead selections, pending ADR/project-owner closure: pnpm 12 Workspace, Vitest, Supertest, Testcontainers
with PostgreSQL 18, Playwright, and Prisma Migrate with reviewed custom SQL. Prisma commands must invoke the locally
installed, pinned Prisma 7 CLI; do not use an unqualified `npx prisma` command. Exact package versions remain
unfrozen until repository bootstrap. Full dependency compatibility is unverified because no manifest/lockfile
exists. Prisma #31144 transaction regression approval is a separate production gate.

| Job | Command (example) | Blocking |
|---|---|---|
| `lint` | `pnpm -r lint` (target workspace command) | yes |
| `typecheck` | `pnpm -r typecheck` (target workspace command) | yes |
| `unit` | `pnpm --dir apps/api run test:unit` (Vitest; target script to define at bootstrap) | yes |
| `api` | `pnpm --dir apps/api run test:api` (Supertest; target script to define at bootstrap) | yes |
| `integration` | `pnpm --dir apps/api run test:integration` (Testcontainers + PostgreSQL 18; target script to define at bootstrap) | yes |
| `build` | `pnpm -r build` (target workspace command) | yes |
| `e2e` | `pnpm --dir apps/web run test:e2e` (Playwright; target script to define at bootstrap) | yes on main |
| `migrations` | `pnpm --dir apps/api run db:check` (target script; validate migrations against clean PostgreSQL 18) | yes |
| `security` | `pnpm audit --audit-level=high` (target command; verify workspace behavior at bootstrap) | yes |
| `swagger` | generate + `git diff --exit-code` | yes |
| `deploy` | SSH/runner deploy script | manual approval |

## 3. Branching

- `main` is production-ready.
- Feature branches → PR → review → squash merge `[PROPOSED]`.
- No direct pushes to `main`.
- Release tags `vX.Y.Z`.

## 4. Caching and speed

- Cache the pnpm 12 store and Next.js build cache after workspace bootstrap.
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
