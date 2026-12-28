# Telegram Phase 1B.5B Command Handler Report V1

## 1. Scope
This report covers the bounded lifecycle corrections (Part A), Phase 1B.5A UX corrections (Part B), and Phase 1B.5B transactional command handlers (Part C).

## 2. Baseline
- Source branch verified: `feat/telegram-phase-1b-bot-ux`
- Remote HEAD: `544cfda6261786a2276d1fbb2c7323d86c822099`
- Ancestor: `6f8d88d6f477e14ee62ca2764ad623d14a709b5c` confirmed.
- New branch: `feat/telegram-phase-1b-command-handlers`

## 3. Part A Dispositions
- A1 Shutdown timeout: CONFIRMED and corrected. `stop()` no longer reports `stopped` on drain timeout; `started` stays true to block restart; state remains `stopping`.
- A2 Result semantics: CONFIRMED and corrected. `lease_lost` excluded from successful cycle; infrastructure reset only after successful applicable cycle.
- A3 Database recovery: retry classification revised. PostgreSQL verification pending.
- A4 Application lifecycle: retest required for active transaction and pool ordering.
- A5 Pool closure: pending verification of the new shutdown assertions.
- A6 Bounded transaction safety: transaction maxWait 5000ms, timeout 15000ms, drain 30000ms, single fenced renewal before transaction, lease 30s preserved; no continuous heartbeat.
- A7 Test reliability: deterministic gates used in new tests.
- A8 Real OS SIGTERM: prior exit code 0 was inconclusive.
- A9 Documentation: this report.

## 4. Part B Dispositions
- B1 Explicit none reply plan: worker does not dispatch on `none`; no legacy fallback when plan provided.
- B2 Ordered reply plan: answerThenSend sends message only after callback_answered.
- B3 Dispatch tests: worker unit cases added. Integration evidence pending.
- B4 Typed localization values: `getPhase1bMessage` requires non-empty language when placeholder present.
- B5 Canonical keyboard type: single `TelegramInlineKeyboardButton` from `telegram.types.ts`.
- B6 Natural localization: updated Uzbek/Russian wording.
- B7 Regression coverage: added.

## 5. Part C Command Handlers
- Dispatcher: `createTelegramCommandHandler(chatRepository)` exhaustive switch on event kind.
- Transaction rules: all writes use provided tx; no nested transactions; no external HTTP.
- /start: `recordBotStartWithFirstStart` atomically detects first start using locked row.
- /help: `recordInteraction`, localized help, help before start supported.
- /settings: `recordInteraction`, localized settings + keyboard, no preference mutation.
- Language callback: `applyLanguagePreference`, changed/already/stale outcomes.
- Linking disabled: handled by worker before handler (`linking_disabled`).

## 6. Reply Dispatch Matrix
- none: no transport, no legacy fallback.
- sendMessage: one sendMessage.
- answerCallbackQuery: one answer.
- answerThenSend: answer then send only after callback_answered.

## 7. Historical test evidence before audit corrections

The previous SIGTERM harness suppressed failures and did not demonstrate active work. The revised test uses a gated worker transaction and observes Nest shutdown. The figures below describe previous runs and do not verify the revised code.
- Unit tests: audit run without DATABASE_URL reported 90 files passed, one skipped, 1368 tests passed and one skipped.
- PostgreSQL integration: 19 files, 239 tests passed.
- SIGTERM subprocess: included in unit discovery and skipped without DATABASE_URL. Do not count twice.
- Boundaries, typecheck, build: passed.

## 8. Schema Preservation
- The earlier implementation report recorded five migrations applied via `prisma migrate deploy`; `prisma migrate status` was reported up to date. No database state was checked during Stage 1.
- No schema changes in this branch.

## 9. Remaining Limitations
- Continuous heartbeat remains omitted by bounded design.
- Phase 1B.4A/1B.4B/1B.5A/1B.5B are implemented and locally verified. They were ACCEPTED on 2026-12-28 through Akbarshox under delegated authority from the Project Owner (not a direct personal approval statement by Abdulaziz). Original authorization history above is preserved unchanged.
- Phase 1B.6 integration testing was AUTHORIZED FOR TESTING on 2026-12-28 through the same delegated authority; Phase 1B.6.1 log-redaction regression tests were AUTHORIZED TO IMPLEMENT. Phase 1B.7 CI acceptance and Phase 1B.8 live connectivity remain pending separate authorization.

## 10. Stage 1 audit corrections on a5a17d3

The candidate keeps one in-process poller. Module wiring requires an injected transport before polling starts. Tests use mocks. No live transport is provided.

A single renewal precedes transaction acquisition. The 5 s acquisition and 15 s transaction settings leave a nominal 10 s margin within the renewed 30 s lease. Scheduling, connection delays, rollback and external waits can exceed this budget. PostgreSQL checks owner, token, processing status and expiry at locked entry and completion. Failed completion rolls back domain writes.

Nest drains the loop and maintenance before Prisma shutdown. A 30 s deadline rejects shutdown while work remains. Late completion updates poller state without converting the rejected shutdown into a success. The deadline covers neither total process lifetime nor pool closure.

Language changes compare receipt time and update ID in PostgreSQL after locking the chat. The same statement rejects sources at least 30 days old. This conservative receipt cutoff accounts for terminal history cleanup 30 days after terminalization. It cannot reconstruct tap order or protect against premature history deletion.

Linking stays disabled. Only a successful fenced ignore permits a best-effort localized response. No link payload enters the reply. Legacy intents and callbacks remain compatible. Explicit plans take priority.

### Offline evidence

With DATABASE_URL unset, API Vitest passed 1,407 tests across 90 files. The focused Telegram run passed 276 tests across 20 files, included in the API count. Both skipped the same single SIGTERM test. Direct API TypeScript checking and compilation used the existing generated client. ESLint and architecture checks passed.

PostgreSQL concurrency, timeout, retention, rollback and lifecycle verification were subsequently executed in an isolated disposable PostgreSQL 18.7 environment; results are recorded in `docs/database/TELEGRAM_PHASE_1B_VERIFICATION_REPORT_V1.md`. The Linux SIGTERM harness uses synthetic inbox operations with the real worker, a gated Prisma transaction, Nest hooks and pool closure. It does not establish real inbox fencing. The simulated sweep failure test does not demonstrate recovery from a real database outage.

Verification status update (2026-12-28): the offline run and isolated PostgreSQL run described above were completed in previous local verification tasks. A separate SIGTERM subprocess run passed in that verification and confirms active transaction, shutdown drain, commit, Prisma pool closure and expected process termination. The historical counts and caveats above are preserved. Remaining gaps are listed in `docs/database/TELEGRAM_PHASE_1B_VERIFICATION_REPORT_V1.md`.
