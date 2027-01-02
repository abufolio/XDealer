# XDealer engineering

Help Namangan stores compare verified FMCG offers in the same unit and contact dealers. Follow docs/roadmap/MVP.md. Communicate with Abu in Uzbek.

## Resume and deliver

Read docs/project/PROJECT_STATUS.md and SESSION_HANDOFF.md in that directory, then ROADMAP.md and ENGINEERING_BACKLOG.md. Check nested AGENTS.md, Git status, history, branch, remote HEAD, PR and CI before editing. Preserve newer and unrelated work. “Davom et”, “Ishlayver” and equivalent requests resume the highest-priority authorized task. Continue independent work when blocked. Keep handoff and evidence current. Never claim background execution.

Use the typed modular monolith, shared contracts and module boundaries. Validate inputs, enforce tenant scope and permissions server-side, preserve atomicity and idempotency, redact sensitive data, and keep UI accessible. Read docs/decisions, docs/database/DATABASE_RULES.md, docs/architecture-review/OWNER_DECISION_REGISTER.md and docs/planning/TELEGRAM_OWNER_DECISIONS_V1.md. Working baselines and proposals do not grant approval.

Use focused regression tests, pnpm lint, pnpm check:boundaries, pnpm test:boundaries and applicable tests, builds and typechecks. Inspect scripts first. API wrappers invoke Prisma. Without permission use installed vitest run, tsc -p tsconfig.json --noEmit and tsc -p tsconfig.build.json from apps/api with existing generated artifacts, no database variables, synthetic fixtures and mocked external services. Report unexecuted checks. Review diffs and staged whitespace, commit intended files only, push normally to a verified feature branch, verify SHA and monitor hosted CI. Fix regressions. Keep PR #6 Draft until directed.

Routine implementation, tests, documentation, commits, pushes and PR maintenance are delegated. Obtain separate explicit Owner authorization for schema, migrations, restricted Prisma, DB access outside approved scope, live Telegram, protected secrets, payments, external costs, production infrastructure or deploys, destructive actions, protected merges, business or approved decision changes and gate promotion. Never force push. Record blockers and safe options. Database Freeze remains NO-GO.
