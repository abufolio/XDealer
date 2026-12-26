# Telegram Bot UX and Localization V1

Phase 1B.5A provides pure UX, localization, keyboard contracts, and mock transport compatibility. It does not implement command handlers.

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

Callback acknowledgement precedes the optional message. Maximum two actions.

## Privacy

No raw Telegram identifiers, account IDs, tokens, or provider errors appear in user-facing messages.

## Deferred

Phase 1B.5B command handlers, account linking, Mini App, notifications, and authentication remain unimplemented.
