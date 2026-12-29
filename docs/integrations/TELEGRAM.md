# Telegram Integration

## 1. Phase 1B.8 controlled live test — proposed runbook

**Blocked. No authorization to provision, register, connect or deploy.** This proposal follows [ODT-11](../planning/TELEGRAM_OWNER_DECISIONS_V1.md) and the [final specification](../planning/TELEGRAM_PHASE_1B_FINAL_SPECIFICATION_V1.md). The earlier task brief proposed a secret path, an extra secret variable and a 404 response. Those conventions are obsolete. Keep account linking, Mini App, notifications and production outside this exercise.

### Owner actions and stop conditions

- The Owner must record 1B.6 closure, 1B.7 acceptance and separate approval for a named staging host, revision, operator, time window, credential provisioning, live webhook, smoke tests, rotation and rollback. Identify an emergency contact and who may stop the drill. Stop at window expiry or any failed prerequisite.
- Confirm control of the existing `@X_DealerBot` through the official BotFather account. Do not recreate or rename it. If absent, stop for an Owner decision. Only for an approved new bot, the Owner uses [BotFather creation](https://core.telegram.org/bots/features#botfather), selects /newbot, a recognizable display name and an available username ending in bot, then transfers the issued token directly to the backend secret store.
- ODT-11 assigns one bot to development and initial pilot. A separate test bot is deferred. Use one environment at a time. Never point a production webhook at staging. For future separation propose distinct names such as XDealer Staging and XDealer, distinct usernames, credentials, stores and endpoints under a new decision.
- The Owner supplies a verified numeric Telegram user ID privately to the approved access control, authorizes secret-store access and performs the private-chat actions and BotFather token replacement. Never send credentials or IDs in reports, tickets or AI chats.

### Engineering prerequisites before scheduling

[Application wiring](../../apps/api/src/app.module.ts) accepts an injected transport. The [Telegram module](../../apps/api/src/telegram/telegram.module.ts) requires it for handler availability. Phase 1B.8A implements the offline adapter and owner policy. Live bootstrap remains disconnected. Flags alone cannot run this drill. Obtain separate implementation and review authorization before resolving these gaps.

1. **LIVE-01 — Telegram transport.** Require a reviewed Node 24 fetch adapter for sendMessage and answerCallbackQuery with fixed Telegram origin, bounded timeouts, no redirects, safe error codes and no automatic replay of uncertain sends. Keep automated tests mocked. Prove replies occur after commit and only one HTTP poller processes work. Production activation requires a separate release decision.
2. **LIVE-02 — Owner-only allowlist.** Require default-deny enforcement after authenticated strict parsing, before actionable storage or dispatch. Check private chat, exact sender ID for messages and callback sender and matching private chat for callbacks. Reject missing, inconsistent and non-owner identity without business effects or replies. Test deny cases synthetically, including queued work and outbound destination checks. Use TELEGRAM_OWNER_USER_ID as described in section 11.
3. Require isolated staging data, current migrations, known queue state, restricted operator access, outbound HTTPS, public DNS and valid trusted TLS on port 443. Verify no competing bot consumer. Confirm rollback access and sanitized monitoring. Stop on unexpected pending work. Never use production data.

## 2. Controlled procedure after separate authorization

### Backend configuration

Use the [existing configuration contract](../../apps/api/src/config/env.ts). Inject through the backend secret manager at runtime. Never put secrets in Git, client bundles, shell arguments, history, command output, screenshots, URLs for ingress or logs. Suppress outbound Bot API URL paths, request bodies and headers in proxies, tracing and exception capture.

| Variable | Proposed staging usage |
|---|---|
| `TELEGRAM_ENABLED` | Default false. Enable only in the approved isolated deployment |
| `TELEGRAM_POLLER_ENABLED` | Default false. Requires Telegram enabled and a reviewed transport. Enable on one HTTP instance only |
| `TELEGRAM_BOT_TOKEN` | Owner-provisioned Bot API credential, numeric ID and 35-character suffix per validator |
| `TELEGRAM_WEBHOOK_SECRET` | Independent random value, 1–256 characters from A–Z, a–z, 0–9, underscore and hyphen. Propose 32 random bytes encoded as unpadded base64url |

Supply both credentials together when enabled. Keep distinct secret versions for audit. No frontend variable is required for this drill.

### Registration and verification

1. Check `GET /api/v1/health` for ok and internal `GET /health/ready` for ready. Neither proves Telegram delivery. Verify the approved host serves exactly `POST /api/v1/telegram/webhook` over HTTPS without redirects, query or secret path. Preserve duplicate headers through Nginx, enforce 64 KiB, JSON and no compression. Expect 401 for absent or duplicate secret, 413 for oversized body, no per-IP webhook limiter.
2. After authorization use a restricted backend operator tool with secret references. Check getMe against the Owner-confirmed bot and [getWebhookInfo](https://core.telegram.org/bots/api#getwebhookinfo) against the expected empty registration and queue. Stop on mismatch, unknown pending updates or an existing integration. Never overwrite another endpoint.
3. With the owner gate, transport and poller verified, submit [setWebhook](https://core.telegram.org/bots/api#setwebhook) via HTTPS POST JSON. Set url to the approved origin plus the exact path, secret_token to the independent secret, allowed_updates to message and callback_query, max_connections to 1 for the drill and drop_pending_updates to false. Filtering update types does not restrict senders.
4. Require API success and a true result. Recheck exact URL, allowed types, connection count, pending count trend and absence of new delivery errors. Verify the application accepts exactly one `X-Telegram-Bot-Api-Secret-Token` header through authenticated delivery. Webhook metadata alone cannot verify the secret. Never run getUpdates concurrently.

### Owner smoke checks and evidence

- In the private owner chat send /start without a payload. For a fresh chat expect an Uzbek welcome and language keyboard. Select Uzbek. For a returning chat with a saved language expect a localized welcome. Verify no linking. Check /help for available actions and /settings for current language and choices.
- Switch Uzbek to Russian and back, confirming callback acknowledgement, localized response and persistence through /settings and /help. Re-select the current language and verify unchanged state. Stop on unexpected recipient, disclosure or duplicate action.
- Before live registration, use the isolated mock harness for duplicate delivery of one synthetic update ID. Require two 200 responses, one inbox record, no counter reset and at most one domain effect. During live operation observe natural retries only. Two manual messages have different IDs. Never capture or replay real payloads.
- Record revision, window, safe request references, outcome codes, durations, aggregate counts, health and rotation results only. Exclude message text, raw updates, headers, identifiers, callback data, secrets and raw error strings. Inspect sanitized logs for leakage. Treat leaked credentials as compromised.

### Recovery, stop and rotation

1. On 401 check secret versions and header forwarding. On 413/415/400 check size, encoding and shape using synthetic fixtures. On 503 restore readiness and observe redelivery and deduplication. Respect retry_after. For uncertain commits reconcile stored status before any intervention. Never reset claims or resend ambiguous post-commit replies. Stop if backlog grows or errors persist.
2. For emergency containment block outbound bot traffic and close ingress at the edge, stop new claims and drain in-flight work within the 30-second budget. Keep a restricted control channel for removal. If compromised, the Owner revokes the token immediately and uses its replacement for control. Escalate drain timeout or unconfirmed removal. Preserve pending work. Complete removal and rollback in step 3 through the restricted control channel.
3. For planned teardown first call [deleteWebhook](https://core.telegram.org/bots/api#deletewebhook) with drop_pending_updates false. Confirm an empty URL via getWebhookInfo, drain approved work, disable all three flags, remove both runtime credentials and restore the prior inactive staging revision. Recheck health, no poller and no egress. Review pending counts before any future registration. Never discard updates or restore an unrelated webhook.
4. For the authorized rotation drill pause traffic, remove the webhook and confirm its empty URL before changing either credential. Keep ingress closed until the owner gate and current configuration are verified. Repeat the registration preflight and reopen only the approved route for each test. Generate a fresh webhook secret, update the backend and re-register with matching secret_token. Verify the old header fails in a controlled negative check and the new delivery succeeds. Quiesce again. The Owner revokes and replaces the BotFather token, updates the vault and retires old access. Reload both current values, confirm bot identity, registration, health and /start. Retire superseded secret versions and repeat teardown. On failure remain disabled, never restore compromised values.
5. Future automation may validate configuration, probe health and identity, compare registration, execute approved registration/removal, check queue trends and produce sanitized evidence. Keep approval, identity selection, BotFather actions, private UX confirmation and incident decisions under Owner control.

## 3. Historical task brief and future scope

Sections 3–10 are background only. They authorize no live actions, Mini App, linking or notifications.

### Mini App requirements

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

Use the Phase 1B ingress contract in section 2. The early secret-path proposal is superseded.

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
| Webhook secret wrong | 401, no processing |
| Duplicate update | Ignored |

## 9. Tests

- initData signature valid/invalid/tampered.
- `auth_date` expired.
- Unlinked account flow.
- Deep link to product/dealer.
- Notification retry.

## 10. Deferred

Advanced dealer management through the bot (phase 2) `[DEFERRED]`, admin bot console, broadcasts.

## 11. Phase 1B.8A offline implementation notes

Phase 1B.8A adds an offline Node 24 fetch transport and default-deny owner authorization.

### Configuration matrix

- `TELEGRAM_ENABLED` defaults to false.
- `TELEGRAM_POLLER_ENABLED` defaults to false and requires Telegram enabled.
- `TELEGRAM_LIVE_TRANSPORT_ENABLED` defaults to false.
- Live transport requires production runtime, Telegram enabled, poller enabled, valid bot token, valid webhook secret, and a valid canonical owner ID.
- Invalid combinations fail closed during configuration validation.
- CLI and ordinary application factory calls do not enable live transport.
- Owner authorization remains active when live transport is disabled and an owner ID is configured.

### Transport (LIVE-01)

- Fixed HTTPS origin: `https://api.telegram.org`.
- Methods: `sendMessage` and `answerCallbackQuery`.
- Redirects are rejected.
- Total request timeout is 5 seconds by default.
- Response consumption is limited to 64 KiB.
- `retry_after` must be a positive safe integer.
- There are zero automatic outbound retries.
- Explicit adapter shutdown cancels in-flight requests and blocks new calls. Inject both token and fetch explicitly. There is no environment or global network fallback.
- `sendMessage` validates the destination chat ID against the configured owner when owner-only mode is configured.
- `answerCallbackQuery` has no destination chat ID; authorization is enforced through trusted dispatch context.

### Owner authorization (LIVE-02)

- Default deny.
- Numeric owner ID only, within the 52-bit range.
- Private chat only.
- Sender and chat IDs must match.
- Bot senders are rejected.
- Missing or inline-only callback context is rejected.
- Unauthorized updates receive HTTP 200 `{ok:true}` without inbox writes, mutation, or replies.
- Worker, domain mutation, queued event, reply dispatch, and transport destination boundaries enforce authorization before mutation or outbound requests.
- Previously queued unauthorized events are terminated with the existing fenced failure semantics.

### Tests

- Dedicated unit scenarios: U01-U35 in `apps/api/src/telegram/telegram-phase-1b-8a.test.ts`.
- Dedicated HTTP scenarios: H01-H14 in `apps/api/src/telegram/telegram-phase-1b-8a-http.test.ts`.
- Registered PostgreSQL scenarios: P01-P14 in `apps/api/src/telegram/telegram-phase-1b-8a.pg.test.ts` (disposable integration suite only).
- All automated tests use synthetic credentials and injected fetch mocks. No real Telegram API call is made.

### Remaining limitations

- Live Telegram connectivity is not authorized.
- PR #6 remains draft.
- Database Freeze remains NO-GO.
