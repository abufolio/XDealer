# Telegram Bot UX and Localization V1

Phase 1B.5A provides pure UX, localization, keyboard contracts, and mock transport compatibility. The Phase 1B.5B command handlers use these contracts for transactional handlers. Phase 1B.5A is implemented and locally verified on branch `fix/telegram-phase-1b-audit-corrections` at `06cf6302deba29ecfd0fd305dcf8359cdd9c944a`; it was ACCEPTED on 2026-12-28 through Akbarshox under delegated authority from the Project Owner (not a direct personal approval statement by Abdulaziz). Verification evidence is recorded in `docs/database/TELEGRAM_PHASE_1B_VERIFICATION_REPORT_V1.md`.

## Supported locales

- `uz-Latn`
- `ru`

## Message inventory

Phase 1B user-facing messages:

- first-time bilingual welcome
- returning-user welcome
- help
- settings
- language selection
- language changed confirmation
- language already selected
- stale callback acknowledgement
- safe generic unavailable response
- linking-disabled response

## Keyboard contract

Language buttons use callback data exactly:

- `lang:uz-Latn`
- `lang:ru`

## Locale resolution

1. Existing valid `telegram_chats.language`.
2. Linked user's supported preferred language when available through an approved caller.
3. Bilingual welcome for a first-time user with no language.
4. `uz-Latn` fallback for other missing-language responses.

## Reply plans

Bounded response plans support:

- no action
- one `sendMessage`
- one `answerCallbackQuery`
- `answerCallbackQuery` followed by one `sendMessage`

Only a successful callback acknowledgement permits the optional second action. Replies are best effort after commit. Transport failure never replays the inbox update.

## Privacy

No raw Telegram identifiers, account IDs, tokens, or provider errors appear in user-facing messages.

## Status and deferred scope

Phase 1B.5A bot UX and localization is implemented and locally verified and was accepted on 2026-12-28 through Akbarshox under delegated authority from the Project Owner. Phase 1B.5B command handlers are implemented on the same branch, locally verified and accepted on 2026-12-28 through the same delegated authority. See `docs/database/TELEGRAM_PHASE_1B_VERIFICATION_REPORT_V1.md`. Account linking, Mini App, notifications, and authentication remain unimplemented.

## Command handler reply behavior

- `/start`: A saved language takes precedence even on first start. Without a saved language, show the keyboard with a bilingual introduction on first start or an Uzbek welcome and prompt on repeat starts.
- `/help`: localized help; before start supported; no bot_started_at change.
- `/settings`: localized settings + language keyboard; no preference mutation.
- language callback: changed -> answerThenSend confirmation; already selected -> answer only; stale -> neutral answer in the persisted language, falling back to Uzbek.
- A linking request is ignored under the lease fence. Only confirmed terminalization permits a localized linking-disabled reply.
- `replyPlan.kind === 'none'` is authoritative: no transport and no legacy fallback.
