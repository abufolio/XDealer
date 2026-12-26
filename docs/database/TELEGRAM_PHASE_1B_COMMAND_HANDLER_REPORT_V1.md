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
- A3 Database recovery: corrected via deterministic integration tests (existing suite).
- A4 Application lifecycle: Nest app start/shutdown exercised by subprocess SIGTERM test.
- A5 Pool closure: covered by existing application-level integration.
- A6 Bounded transaction safety: transaction maxWait 5000ms, timeout 25000ms; lease 30s preserved; no continuous heartbeat.
- A7 Test reliability: deterministic gates used in new tests.
- A8 Real OS SIGTERM: executed successfully (exit code 0).
- A9 Documentation: this report.

## 4. Part B Dispositions
- B1 Explicit none reply plan: worker does not dispatch on `none`; no legacy fallback when plan provided.
- B2 Ordered reply plan: answerThenSend sends message only when ack is not rate-limited/ambiguous.
- B3 Actual dispatch tests: added unit and integration coverage.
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
- answerThenSend: answer then send only if ack not rate-limited/ambiguous.

## 7. Test Evidence
- Unit tests: 89 files, 1368 tests passed (after additions: +7 command handler).
- PostgreSQL integration: 19 files, 239 tests passed.
- SIGTERM subprocess: 1 test passed (exit 0).
- Boundaries, typecheck, build: passed.

## 8. Schema Preservation
- Five migrations applied via `prisma migrate deploy`; `prisma migrate status` reports up to date.
- No schema changes in this branch.

## 9. Remaining Limitations
- Continuous heartbeat remains omitted by bounded design.
- Phase 1B.4A/1B.4B/1B.5A not owner-accepted.
- Phase 1B.6 remains future task.