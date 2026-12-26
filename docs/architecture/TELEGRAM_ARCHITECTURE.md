# Telegram Architecture

> **Superseded for Phase 1B contracts (2026-12-26):** The webpage header-based authentication, canonical two-table schema, lifecycle, SQL and owner decisions are defined in `docs/planning/TELEGRAM_PHASE_1B_FINAL_SPECIFICATION_V1.md`. The legacy secret-path design and `404` response below are obsolete. This document is kept for early architectural context.

## 1. Four distinct things

| Thing | What it is | MVP? |
|---|---|---|
| Telegram Bot | Bot that sends notifications and deep links | Yes |
| Telegram Mini App | Web app opened inside Telegram, reusing Next.js store experience | Yes `[FROM_TASK_BRIEF]` |
| Main Web Application | The public responsive site | Yes |
| Backend API | The single NestJS backend shared by all clients | Yes |

All of these use **one backend** and **one business logic layer** `[FROM_TASK_BRIEF]`. There must be no second
implementation of search, offers, or auth.

## 2. Library and platform

- Bot framework: **none**. ODT-12 approves a native Node.js fetch-based Bot API transport.
- Bot API: official Telegram Bot API.
- Mini Apps: Telegram Web Apps JS.
- Bot runs inside the API as a NestJS module (ODT-05 in-process poller). No separate bot process and no bot framework.

## 3. Identity flow — Telegram login

```mermaid
sequenceDiagram
    participant U as Telegram user
    participant TG as Telegram client
    participant MA as Mini App (Next.js)
    participant API as NestJS API
    participant DB as PostgreSQL

    U->>TG: opens Mini App
    TG->>MA: launch URL (initData signed)
    MA->>API: POST /api/v1/telegram/session { initData }
    API->>API: verify HMAC per bot token
    API->>API: check auth_date freshness
    API->>DB: find/link user by telegram_id
    DB-->>API: user + memberships
    API-->>MA: access token (httpOnly cookie) + profile
    MA-->>U: authorized store experience
```

**Rules** `[FROM_TASK_BRIEF + PROPOSED]`:

1. `initData` is verified on the backend using the bot token:
   `secret = HMAC_SHA256("WebAppData", bot_token)`, then HMAC over the sorted data-check-string, compared in constant
   time. `user` is parsed only after the signature is valid.
2. `auth_date` must be fresh (≤ `TELEGRAM_INITDATA_MAX_AGE_SECONDS`, default 300) and not more than 60 s in the
   future.
3. Replay: the payload hash is stored with an atomic set-if-absent marker for 600 s (the store is not selected; ADR-001); a second use is rejected
   (`TELEGRAM_INIT_DATA_REPLAY`). The Mini App sends `initData` once at bootstrap, so this has no UX cost.
4. Never trust `user.id`, name, or phone supplied only by the frontend.
5. Linking strategy: if `telegram_id` is linked → log in. If not linked but a verified phone exists → require an
   explicit link step. If neither exists → create account after phone OTP (optional) or guest. A `telegram_id`
   already linked to another user → `409 TELEGRAM_ALREADY_LINKED`.
6. A Telegram user without a XDealer account may browse as guest.
7. `[OPEN_QUESTION]` Q-04: whether Telegram's shared phone number (`requestContact`) can replace SMS OTP for account
   creation requires an owner decision and Telegram-side testing.

## 4. Bot responsibilities (MVP)

- Send notifications (dealer verified/rejected, price going stale, stale price, promotion ending, subscription
  expiry, payment success).
- Deep links into the Mini App: `t.me/<bot>?startapp=<payload>`.
- Deep links to specific products/dealers: `?startapp=product_<id>`.
- `/start` onboarding and help.
- `[DEFERRED]` Advanced dealer management via the bot (phase 2) `[FROM_TZ §15]`.

## 5. Webhook architecture

```mermaid
flowchart LR
    TG["Telegram Bot API"] -->|"HTTPS POST update + X-Telegram-Bot-Api-Secret-Token"| WH["POST /api/v1/telegram/webhook"]
    WH --> AUTH["Constant-time secret header check (401 on failure)"]
    AUTH --> PARSE["Strict JSON + normalization"]
    PARSE --> INBOX["Durable PostgreSQL inbox"]
    INBOX --> POLLER["In-process poller (ODT-05)"]
    POLLER --> SERVICES["API services"]
```

- No secret in URL, path or query string. Authentication uses the `X-Telegram-Bot-Api-Secret-Token` header only (ODT-06). Missing, malformed, duplicate or wrong secret returns `401`.
- Updates are idempotent by `update_id`.
- Webhook is registered on deployment; a health check confirms it.
- Canonical contract: `docs/planning/TELEGRAM_PHASE_1B_FINAL_SPECIFICATION_V1.md` Section 2.

## 6. Mini App integration details

| Concern | Approach |
|---|---|
| Launch | Bot menu button + deep links; store experience in a viewport ≤ 100vh. |
| Theme | Respect Telegram theme params; fall back to brand theme. |
| Back button | Use Telegram BackButton for in-app navigation. |
| Main button | Use Telegram MainButton only for the primary action on a screen (e.g. "Call"). |
| Safe area | Respect insets; avoid content under the Telegram header. |
| Auth bootstrap | Verify `initData` before rendering personalized data. |
| Session | Same JWT cookie flow as web; no separate token store. |
| Logout | Unlink session; the Mini App closes or returns to guest. |

## 7. Security

- Verify `initData` with the bot token; reject if missing, tampered or stale.
- Do not persist `initData`. The session stores `auth_method='telegram'` only; there is no
  `user_sessions.telegram_init` column (AR-06).
- Do not log raw `initData`, its fields, or the URL that carried it.
- Rate-limit `/telegram/session` and keep the replay cache active for the freshness window.
- Never expose the bot token to the frontend. Rotate it via BotFather on suspicion and restart the bot.
- Unlinking or blocking revokes all `auth_method='telegram'` sessions.
- See [SECURITY_ARCHITECTURE.md](SECURITY_ARCHITECTURE.md) and
  [SECURITY_REVIEW](../architecture-review/SECURITY_REVIEW.md) §5.

## 8. Failure modes

| Failure | Behavior |
|---|---|
| Telegram unreachable | Notifications retried with backoff; not lost silently. |
| `initData` invalid | `401`, Mini App shows a "reopen from Telegram" message. |
| Account not linked | Show link/registration step; allow guest browsing. |
| Webhook secret wrong | `401`, no processing. |

## 9. Deferred

- Dealer product/price management inside the bot.
- Broadcasting campaigns and admin bot console.
- Mini App admin dashboard.
- Telegram payments/Stars.
