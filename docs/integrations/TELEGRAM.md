# Telegram Integration

Architecture and flows: [TELEGRAM_ARCHITECTURE.md](../architecture/TELEGRAM_ARCHITECTURE.md). This page covers setup
and operations.

## 1. Bot setup `[FROM_TASK_BRIEF]`

1. Create a bot with BotFather; store the token in the backend secret store only.
2. Set the Mini App URL via BotFather (`/newapp` or Menu Button) to the web app URL.
3. Register the webhook:
   `POST https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://api.xdealer.uz/api/v1/telegram/webhook/<SECRET>&secret_token=<SECRET_TOKEN>`
4. Verify with `getWebhookInfo`.
5. Set commands: `/start`, `/help`, `/dealer`.

## 2. Required configuration

| Key | Scope | Purpose |
|---|---|---|
| `TELEGRAM_BOT_TOKEN` | backend only | Bot API + initData HMAC |
| `TELEGRAM_WEBHOOK_SECRET` | backend only | Secret path |
| `TELEGRAM_WEBHOOK_SECRET_TOKEN` | backend only | Header check |
| `NEXT_PUBLIC_TELEGRAM_BOT_USERNAME` | frontend | Deep links |

## 3. Mini App requirements

- Launch URL: `https://xdealer.uz/?tg=1` (or the store path).
- The app detects `window.Telegram.WebApp.initData`; if empty, it renders the normal web experience.
- The frontend sends `initData` to `POST /api/v1/telegram/session` **once** at bootstrap.
- The backend verifies the hash with the bot token and `auth_date` freshness.
- On success, the backend sets the same session cookies as web login.
- The Mini App reuses store screens; it does not have a separate build `[FROM_TASK_BRIEF]`.

## 4. Verification rules (must)

| Rule | Reason |
|---|---|
| HMAC-SHA256 over sorted `key=value` with `WebAppData` key | Telegram spec |
| Reject if `auth_date` older than window (e.g. 5 min `[PROPOSED]`) | Replay defense |
| Do not trust `user.id` from the frontend alone | Spoofing |
| Rate-limit `/telegram/session` | Abuse |
| Never log raw `initData` | Secrets |

## 5. Webhook handling

- Verify secret path and, if configured, `X-Telegram-Bot-Api-Secret-Token`.
- Respond 200 quickly; process asynchronously.
- Idempotent by `update_id` (store processed ids briefly in a shared store; the store is not selected, ADR-001).
- Unknown update types are ignored, not errored.

## 6. Notifications and deep links

| Event | Message purpose |
|---|---|
| Dealer verified | "Your company is verified" |
| Dealer rejected | Reason |
| Price nearing stale | Update reminder |
| Price stale | Visibility warning |
| Promotion ending | Reminder |
| Subscription expiring | Renewal CTA |
| Payment success | Confirmation |

Deep links: `t.me/<bot>?startapp=product_<id>`, `...=dealer_<id>`, `...=search_<encoded>`.
Payloads are validated against access rights before showing data.

## 7. Account linking

- Linked `telegram_id` → direct login.
- Unlinked → link flow (verified phone / explicit link step).
- Conflict: Telegram account already linked to another user → refuse and require support `[PROPOSED]`.

## 8. Failure handling

| Failure | Behavior |
|---|---|
| Invalid `initData` | 401, show "open from Telegram" message |
| `auth_date` too old | 401, ask to reopen |
| Bot API unreachable | Retry notifications with backoff |
| Webhook secret wrong | 404, no processing |
| Duplicate update | Ignored |

## 9. Tests

- initData signature valid/invalid/tampered.
- `auth_date` expired.
- Unlinked account flow.
- Deep link to product/dealer.
- Notification retry.

## 10. Deferred

Advanced dealer management through the bot (phase 2) `[DEFERRED]`, admin bot console, broadcasts.
