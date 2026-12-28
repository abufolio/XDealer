# Telegram Phase 1B.6 verification report V1

## Scope and evidence

2026-12-28. Offline checks PASS. Phase 1B.6 remains open. Database Freeze remains NO-GO.

The clean local baseline on `fix/telegram-phase-1b-audit-corrections` was `1e594cdabb22404193f29d5e5c5aeda9ee85bb52`. It already contained the redactor and 37 tests described as local changes in the handover. Its parent was `4666542fba978dadf3250b48b7eae73bf934f8e1`. The delegated acceptance of 1B.4A through 1B.5B stands. The current task explicitly permits defensive logging corrections and test work. No subsequent phase or activation is approved here.

The handover's remote run 52290194412, PostgreSQL 16 and 18.7 results (241 each) and required SIGTERM result (one pass) are historical claims. No remote or database checks were made in this run. CI configuration still requires one passing SIGTERM test with no skips.

- Logging changes at `2f204b560cee708afcb9438cc10ce3a43671a47b`.
- Integration and recovery tests at `5ad9a7be24a8ea0a8462e53429413ac7597b985d`.

## Logging review

Six new cases failed against the original implementation with synthetic data. Bearer scrubbing consumed a numeric ID before token matching. Early truncation exposed fragments. Encoded separators, adjacent token runs, error names and diagnostic keys needed protection. The revised matcher runs before bearer scrubbing and recognizes Bot API paths, encoded separators and encoded hyphen/underscore. It covers common single URL encoding, without recursively decoding opaque data. The greedy secret quantifier has no upper bound. String scanning uses the first 2,000 code units plus at most 128 for a crossing token. Object keys are matched separately.

The original logger, webhook, stack, omitted-cause, sensitive-header, nested-object and safe-code tests remain. The 20-digit fixture preserves exact digits. Deterministic truncation and long-run assertions replace a machine-dependent elapsed-time threshold. No throughput claim follows.

## Required coverage matrix

Requirements come from the final specification sections 3–4 and 11, Owner decisions ODT-05/13/14, integration gate, UX localization contract, worker and poller reports, command handler report and CI workflow. Existing PostgreSQL tests listed here were reviewed only.

| Requirement | Existing evidence | Added check and environment | Current status |
|---|---|---|---|
| Minimal logging and payload | Real logger and loopback HTTP tests | Synthetic boundaries, long input, error keys and names | PASS offline |
| Webhook through ordered reply | Separate HTTP, repository, command and transport tests | Loopback Nest application, actual repositories, explicit worker cycles and mock transport for start, help, settings, callback, linking and ignored inputs | IMPLEMENTED BUT UNVERIFIED on PostgreSQL |
| Post-commit dispatch | Explicit none, legacy plans and transport outcomes | Gated help reply and 12 ambiguous acknowledgements with real handlers and repository doubles | PASS offline |
| Idempotency and fencing | Competing claims, concurrent first starts, reclaim, stale writes, attempt cap | Two 12-request bursts around terminalization, competing retry and completion, expiry injected after a chat write | IMPLEMENTED BUT UNVERIFIED on PostgreSQL |
| Language history | Receipt ordering, microseconds, missing evidence at 30 days | Unsupported-locale fallback offline, delayed callback via HTTP and just-inside cutoff on PostgreSQL | PASS offline, database pending |
| Transaction outcomes | Retry classification and processed reconciliation | Delayed adapter, confirmed rollback, changed owner, failed/ignored records and unavailable reconciliation | PASS simulated |
| Outage and shutdown | Idle, active, deadline, late drain and maintenance | Eight sweep failures, recovery, renewed failure, concurrent stop, no pending fake timers and abandoned-lease recovery | PASS simulated |
| Process shutdown | Required SIGTERM harness with real Nest, gated Prisma and synthetic inbox | Preserve CI and rerun with isolated database | SKIPPED locally |

The seven new webhook cases and three new repository cases use already registered PostgreSQL suites. The silent-plan and serialization cases inject handlers. Link challenges retain only the approved hash. No real Telegram transport is used.

## Executed offline verification

Node v24.24.0 and pnpm 12.29.0. API commands ran in `apps/api` using installed tools and the existing generated client. No Prisma command ran.

```sh
unset DATABASE_URL TELEGRAM_SIGTERM_REQUIRED
node_modules/.bin/vitest run --silent=true src/telegram/telegram-logging-redaction.test.ts src/logging
node_modules/.bin/vitest run --silent=true src/telegram
node_modules/.bin/vitest run --silent=true
node_modules/.bin/vitest list --filesOnly
node_modules/.bin/vitest list --filesOnly --config vitest.integration.config.ts
node_modules/.bin/tsc -p tsconfig.json --noEmit
node_modules/.bin/tsc -p tsconfig.build.json
```

| Suite | Passed | Skipped | Delta against handover |
|---|---:|---:|---:|
| Existing logging | 67 | 0 | 0 |
| Telegram redaction | 45 | 0 | +8 |
| Telegram | 332 | 1 | +19 |
| API | 1463 | 1 | +19 |

Counts overlap. Both skips refer to the same SIGTERM test. Discovery found 92 offline files with no PostgreSQL suites and 19 integration files including six Telegram suites. Typecheck and direct build passed. Local HTTP tests required loopback permissions. The boundary commands passed after a sandboxed subprocess returned empty JSON.

Workspace commands passed.

```sh
node_modules/.bin/eslint .
node scripts/check-boundaries.mjs
node scripts/verify-dependency-rules.mjs
node scripts/verify-manifest-rules.mjs
git diff --check
git diff --cached --check
```

400 modules, 1,706 dependencies, zero architecture violations. Four manifests clean. Fourteen negative dependency cases, nine legal fixtures and eleven manifest cases passed.

## Pending verification and limitations

BLOCKED pending separate authorization. Use a dedicated disposable database of each approved version with the existing schema already deployed, a compatible generated client, built shared package and compiled API. Supply DATABASE_URL through the approved test environment. Suites truncate data with CASCADE. Never target a shared database. From apps/api run only after authorization:

```sh
node_modules/.bin/vitest run --config vitest.integration.config.ts
TELEGRAM_SIGTERM_REQUIRED=1 node_modules/.bin/vitest run --config vitest.config.ts src/telegram/telegram-sigterm.subprocess.test.ts
```

Require one SIGTERM pass and zero skips. This harness checks process and pool lifecycle, while real inbox fencing is tested separately. Genuine connection loss, driver timeouts, commit ambiguity and isolated outage recovery require separately controlled infrastructure. Do not interrupt existing services.

The 5 s acquisition and 15 s execution settings leave a nominal 10 s within a renewed 30 s lease. The drain is 30 s. These are configured budgets, with no hard end-to-end guarantee. Atomicity relies on database-time fencing and rollback. Receipt order cannot establish tap order or restore prematurely deleted history. Delivery stays best effort with one poller. Extended soak and capacity testing are DEFERRED.
