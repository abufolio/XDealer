# Telegram Phase 1B.2 Audit Corrections and Phase 1B.3A Ingress Foundation Report V1

- **Status:** Phase 1B.2 correction evidence and Phase 1B.3A ingress foundations are technically complete pending Project Owner acceptance. Phase 1B.2 final owner acceptance remains pending. This report does not mark all of Phase 1B complete and does not claim owner acceptance.
- **Date:** 2026-12-26
- **Branch:** `feat/telegram-phase-1b-ingress-foundation`
- **Verified baseline:** `origin/feat/telegram-phase-1b-repositories` at `953ea365978616431c7eb2522864a0c389103e9f`. No older main baseline used; no merge, rebase, force-push or branch deletion.
- **Authorization:** 2026-12-26 bounded Phase 1B.2 audit correction (REP-R01 through REP-R05) and Phase 1B.3A strict ingress foundations.
- **Verification type:** local verification only. No GitHub CI run was executed or claimed for this branch.

## 1. Independent audit dispositions

All findings were checked against source before modification.

| Finding | Disposition | Source evidence | Correction |
|---|---|---|---|
| REP-R01 timestamp precision | **CONFIRMED** | `telegram-chat.repository.ts` read `received_at` into `parseDateColumn` (JavaScript `Date`, millisecond precision) and passed it back as a `timestamptz` parameter. | Ordering now runs entirely in PostgreSQL: `(newer.received_at, newer.update_id) > (source.received_at, source.update_id)`. No JS timestamp conversion. |
| REP-R02 language provenance | **CONFIRMED** | `applyLanguagePreference` accepted caller-supplied `language` and optional transaction, checked only event type/chat, and allowed a standalone transaction path. | `completeWithDomain` locks and verifies the exact fenced processing source, passes an immutable snapshot, and registers a per-transaction completion binding. `applyLanguagePreference` requires that transaction/snapshot, derives language from the verified row, validates event type/schema/private chat/user/callback id/payload, and has no standalone path. |
| REP-R03 private identity | **CONFIRMED** | `acceptUpdate` validated positive safe integers but did not enforce `chatId === telegramUserId`. | Inbox projection now rejects accepted private identity mismatch before SQL. Direct ignored acceptance keeps nullable identity. |
| REP-R04 callback ID duplication | **CONFIRMED** | Language payload duplicated `callback_query_id` beside the dedicated column. | `callback_query_id` column is the single persisted identifier. Language payload is minimal `{ "kind": "language_callback", "language": "uz-Latn" | "ru" }`. Normalized input contract still carries `callbackQueryId`; mapping stores it only in the column. |
| REP-R05 retention ordering limitation | **CONFIRMED** | Prior report noted retention dependence, but did not state how unusually delayed updates should be handled or clearly separate receipt order from original user action order. | Specification and report now document native ordering, the 30-day history dependency, fail-closed handling of unprovable delayed callbacks within the existing schema, receipt-order versus action-order distinction, and the future durable per-chat marker option. No sixth migration created. |

## 2. Phase 1B.2 repository corrections and evidence

### 2.1 Native microsecond ordering (REP-R01)

`TelegramChatRepository.applyLanguagePreference` compares the tuple in SQL:

```sql
(newer."received_at", newer."update_id") > (source."received_at", source."update_id")
```

PostgreSQL regression evidence in `telegram-repositories.pg.test.ts`:
- Timestamps stored directly in PostgreSQL as `2026-12-26T10:00:00.123456+00` and `2026-12-26T10:00:00.123457+00` (same millisecond). `to_char(..., 'US')` asserted `123456` and `123457`.
- Older callback had a **larger** `update_id` but older `received_at`; it was rejected as `stale_update` after the newer language was processed. The old JavaScript Date path would truncate both to `.123` and mis-order by `update_id`.
- Identical `received_at` uses deterministic `update_id` tie-break; delayed older callback was rejected and the newer choice remained.
- Newer callback processed after an older processed callback was applied (not incorrectly classified as stale).
- Delayed older retry did not overwrite the newer language.

### 2.2 Provenance and fenced transaction binding (REP-R02)

- `completeWithDomain(fence, (tx, source) => ...)` locks the inbox row `FOR UPDATE` with exact id, owner, fencing token, `status = 'processing'` and an unexpired lease before running the domain mutation. It passes a frozen source snapshot and registers the transaction in a private completion-binding map.
- Completion still checks the exact fence and lease; zero rows throws `TelegramLeaseLostError` and rolls back the full transaction.
- `applyLanguagePreference(identity, source, tx)` requires the registered transaction binding and matching snapshot. It re-queries the source row with exact id/update_id/owner/fencing token/processing/unexpired lease, validates `event_type = 'callback.language'`, `update_type = 'callback_query'`, `schema_version = 1`, private chat/user equality, callback id, payload kind, payload language and absence of duplicated `callback_query_id`; it derives language from the verified row.
- No standalone transaction or optional-tx language path remains. Regular `chat.transaction` calls fail with `TELEGRAM_LANGUAGE_COMPLETION_REQUIRED` before updating chat state.
- PostgreSQL tests verified wrong source, mismatched completion source, missing source row, wrong event type, wrong chat, wrong user, wrong requested/source language, invalid stored language, stale fence, expired lease, terminal source and standalone call. Each rollback left chat language unchanged and the processing source row still `processing`.

### 2.3 Private identity and callback storage (REP-R03, REP-R04)

- Unit and PG tests reject message and callback mismatch (`chatId !== telegramUserId`) before SQL.
- PG acceptance test confirms `ru` and `uz-Latn` payloads contain only `kind` and `language`; callback id exists only in `callback_query_id` column and is absent from JSON payload.
- Documentation updated. No migration or schema change.

### 2.4 Retention limitation wording (REP-R05)

Recorded in canonical specification Section 3.5 and updated repository report:
- Current guard reads retained processed language history (30-day retention).
- Receipt order is not always original user action order.
- Unusually delayed callbacks whose ordering cannot be proven should fail closed instead of overwriting chat state.
- Stronger guarantee requires a future authorized durable per-chat ordering field/migration. No such migration was created.

## 3. Phase 1B.3A ingress foundation implementation

Added independently testable modules without registering the webhook route or changing `AppModule`, `TelegramModule`, `app.factory.ts`, global body parsers or Nginx:
- `apps/api/src/telegram/telegram-strict-json.ts`
- `apps/api/src/telegram/telegram-webhook-body.ts`
- `apps/api/src/telegram/telegram-webhook-ingress.ts`
- corresponding unit/component test files.

### 3.1 Strict JSON decoder

- Maximum input 65,536 bytes counted before decoding; 65,537 returns `payload_too_large`.
- Fatal UTF-8 decoding (rejects invalid and truncated sequences).
- Leading BOM is rejected as malformed (`ignoreBOM: true` keeps U+FEFF, which JSON grammar rejects).
- Unpaired UTF-16 surrogate escapes are rejected; valid surrogate pairs are decoded.
- Full JSON grammar with trailing-data rejection; strict number grammar and finite numbers.
- Duplicate keys detected after escape decoding at every object depth, including `"\u0061"` vs `"a"` and escaped quote equivalents.
- Maximum container depth 32; maximum node count 4096 (`65,536 / 16`).
- Root must be an object (Telegram update). Parsed objects have a null prototype, so `__proto__`, `constructor`, `prototype` and inherited properties are not interpreted.
- Failures contain only fixed reason codes and never raw body text.

Test matrix in `telegram-strict-json.test.ts` (16 tests): valid update/nested objects/arrays; Uzbek/Russian/emoji; malformed/truncated UTF-8; malformed JSON; trailing data; duplicate root/nested/escaped keys; equal keys in separate objects; quotes/backslashes; braces/brackets/commas in strings; depth boundary and excessive nesting; large array/object node cap; malformed numbers; prototype-related names; invalid top-level values; BOM/surrogates; exact 65,535/65,536/65,537 byte boundaries.

### 3.2 Raw secret-header validation

- Reads Node `rawHeaders` ordered pairs and counts `X-Telegram-Bot-Api-Secret-Token` case-insensitively before framework normalization.
- Requires exactly one occurrence; passes value unchanged to existing Phase 1A `validateTelegramWebhookSecret` (no trimming, lowercasing or normalization; constant-time comparison preserved).
- Rejects missing, empty, malformed, incorrect, comma-combined, wrong length/alphabet, duplicate identical/different and mixed-case duplicate headers.
- All authentication failures map to the same safe 401 response. Results contain only safe error codes, never configured or provided secret values.
- Limitation documented: API cannot recover duplicate headers already merged/discarded by an upstream proxy. Real Nginx duplicate-header verification belongs to Phase 1B.3B.

### 3.3 Content-Type, Content-Encoding and body limits

- Content-Type: exactly one header; `application/json` with optional UTF-8 charset (case-insensitive, quoted charset supported); rejects missing, malformed, conflicting/duplicate, extra parameters and unsupported types with 415.
- Content-Encoding: absent or single `identity`; rejects gzip, deflate, br, empty, combined and duplicate headers with 415.
- Bounded body reader counts bytes for declared-length, chunked and multi-byte split input; 65,535 and 65,536 accepted; 65,537 rejected.
- Valid declared Content-Length > 65,536 rejected before attaching stream listeners or reading.
- Handles aborted requests, stream errors, short declared-length input and early close; removes all registered listeners; settled guard prevents multiple completions.
- On overflow reader pauses and drops buffered bytes without destroying the stream/socket, allowing a reliable 413 response and caller-side drain.
- Tests in `telegram-webhook-body.test.ts` (10 tests) and ingress/loopback tests cover boundaries and failures.

### 3.4 Ingress orchestration and response contracts

`validateTelegramWebhookIngress({ rawHeaders, body, configuredSecret })` returns discriminated results:
- `accepted` with normalized event and 200 response.
- `ignored` with directly ignored normalized update and 200 response.
- `rejected` with 400/401/413/415 status, safe reason and response contract.

Precedence: 401 authentication → 415 media/encoding → 413 body size → 400 strict JSON/normalization. It performs no DB writes and does not perform duplicate DB acceptance. HTTP 200 is a future contract: Phase 1B.3B must emit it only after successful durable acceptance.

Exact safe response contracts defined and tested:
- 200 `{"ok":true}`
- 400 `TELEGRAM_UPDATE_INVALID` / `Invalid update.`
- 401 `TELEGRAM_WEBHOOK_UNAUTHORIZED` / `Unauthorized.`
- 413 `TELEGRAM_PAYLOAD_TOO_LARGE` / `Payload too large.`
- 415 `TELEGRAM_UNSUPPORTED_MEDIA_TYPE` / `Unsupported media type.`
- 503 `TELEGRAM_ACCEPTANCE_UNAVAILABLE` / `Service unavailable.`

No parser internals, raw payloads, exceptions, tokens, callback identifiers or provider errors are placed in response bodies. Invalid update IDs and numeric identifiers are rejected by existing normalizer.

### 3.5 Environment configuration

`AppConfig.telegram` added using existing config validation:
- `TELEGRAM_ENABLED` defaults to `false`; only `true`/`false` accepted.
- Disabled mode works without credentials; partial credential pairs are rejected when disabled.
- Enabled mode requires both valid credentials.
- Bot token format: numeric Bot API ID (1–20 digits, no leading zero), colon, 35 characters `A-Za-z0-9_-`.
- Webhook secret reuses Phase 1A format: 1–256 characters `A-Za-z0-9_-`.
- Bot token and webhook secret must differ.
- Invalid config throws `ConfigValidationError` with key names and static reasons only; no values in errors.
- Logger redaction replaces both fields when `config.telegram` is logged (verified with pino capture test).
- `.env.example` updated with commented empty placeholders only. No real `.env` files created or modified.
- Disabled-by-default means existing startup, tests and CLI bootstrap continue without Telegram credentials. Configuration support does not authorize live activation.

## 4. Validation evidence (local only)

Commands executed locally on the final code:
- `git diff --check`: pass.
- `pnpm check:boundaries`: pass; manifest policy 4 packages 0 violations; source graph 368 modules, 1527 dependencies, 0 violations.
- `pnpm test:boundaries`: pass; 14 dependency cases and 11 manifest cases.
- `pnpm --filter @xdealer/api typecheck`: pass.
- `pnpm --filter @xdealer/api build`: pass.
- Targeted ESLint on every changed TypeScript file: pass after removing one unused local variable.
- API unit tests: **1254 passed in 78 files**, 0 failed, 0 skipped. Baseline was 1173 in 75 files; **81 tests added** (16 strict JSON + 10 body + 47 ingress/loopback + 7 Telegram config + 1 logger redaction). Repository unit test count remains 3 with added assertions.
- PostgreSQL integration tests: **198 passed in 15 files**, 0 failed, 0 skipped. Baseline was 192 in 15 files; **6 new repository tests** added (25 → 31 in `telegram-repositories.pg.test.ts`).
- Fresh disposable PostgreSQL 16 database: all five already-committed migrations applied with `prisma migrate deploy`; `prisma migrate status` reported up to date. No `db push`, no new migration.
- Schema and migration preservation: `schema.prisma` and all five migration files have empty diff from baseline `953ea36`. SHA-256 checksums unchanged:
  - `67483976f046f4ba25626f66ea1ee5d0212a0605293c27b055e6341269a3b388`
  - `ade81207016152654df6a3374cd8e0c684c8a907feeb6c616cab3e2dbefad682`
  - `edbf168cc33ac5149c4a950f1e23cebafac65accbe093f31c7f0edd1785c654b`
  - `3bda4663fe819e05f746ac01f079b250ec0929834b15c6aa75be4ed4c474238b`
  - `08b115af11635cc159189b0aa1f576dd1dcbf47da6aa7fd21631285da4886af1`
- No existing assertions removed or weakened.

## 5. Strict exclusions preserved

No changes to `schema.prisma`, migrations, package manifests/lockfiles, dependencies, GitHub Actions, `app.factory.ts`, global body parsers, `AppModule`, `TelegramModule` registration, webhook controller/route, Nginx, poller/scheduler/handlers, linking, notifications, deployment or Database Freeze. No external Telegram API calls, webhook registration or real credentials. Phase 1B.3B is outside this task.

## 6. Disposable resources and cleanup

Used one fresh dedicated PostgreSQL 16 container with tmpfs storage, unique temporary credentials, loopback-only random port and explicit URL. Inherited `SHADOW_DATABASE_URL` and `DIRECT_URL` were unset. Temporary environment/credential file and logs were removed; the dedicated container was removed. No existing development, staging or production database or secret file was accessed.

## 7. Remaining limitations and readiness

- Phase 1B.2 final owner acceptance waits for review of this correction evidence.
- Phase 1B.3A owner acceptance is pending.
- Real Nginx duplicate-header forwarding, Nginx 413 JSON response, HTTP route registration and DB acceptance/503 handling remain Phase 1B.3B.
- Delayed language ordering remains dependent on retained processed inbox history; durable per-chat marker needs a future authorized migration.
- Webhook route is deliberately inactive; returning the 200 contract is not durable acceptance until 1B.3B integrates the repository.
- Live Telegram connectivity, credentials, webhook registration, poller, handlers, deployment and Database Freeze remain not authorized; Database Freeze remains NO-GO.
- Local verification only; no GitHub CI run evidence exists for this branch.
