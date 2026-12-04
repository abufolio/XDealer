# ADR-004 — Telegram Mini App as an MVP Channel

- **Status:** Proposed (awaiting project-owner approval)
- **Date:** 2026-12-03
- **Related:** [TELEGRAM_ARCHITECTURE](../architecture/TELEGRAM_ARCHITECTURE.md),
  [integrations/TELEGRAM](../integrations/TELEGRAM.md), [SECURITY_ARCHITECTURE](../architecture/SECURITY_ARCHITECTURE.md)

## Context

The TZ includes Telegram in notifications `[FROM_TZ §2.1]`, a Telegram contact button `[FROM_TZ §4.7]`, and
defers "dealer management via Telegram bot" to phase 2 `[FROM_TZ §15]`. It does not mention a Mini App.

The task-owner brief that commissioned this documentation states that the Telegram Mini App **must be treated as
an MVP requirement**, and that the web app and Mini App must use the same backend and business logic, with no two
independent implementations.

This is therefore an **extension** of the TZ, not a silent change.

## Problem

Should XDealer ship a Telegram Mini App in the MVP, and if so, how can it avoid duplicating the web application?

## Considered alternatives

1. **Reuse the Next.js web app inside Telegram, verify `initData` on the backend (chosen).**
2. Build a separate Mini App frontend (React SPA) with its own logic.
3. Skip the Mini App in the MVP; bot notifications only.
4. Native bot UI only (no web view).

## Decision

1. The Mini App **reuses the Next.js store experience**; no separate frontend implementation.
2. The backend verifies Telegram `initData` (HMAC-SHA256 with the bot token, freshness window) and issues the same
   session as web login.
3. The bot handles notifications and deep links in the MVP.
4. Advanced dealer management through the bot remains **DEFERRED** to phase 2.
5. Identity is never trusted from the frontend alone.

## Rationale

- Telegram is a primary communication channel for Uzbek retailers; a Mini App reduces onboarding friction.
- Reusing the web frontend preserves the "one backend, one business logic" constraint.
- Backend `initData` verification prevents impersonation.
- The Mini App adds reach without adding a second product surface to maintain.

## Consequences

**Positive:** easy access for stores already in Telegram; no duplicate UI; consistent rules.

**Negative / trade-offs:**
- Telegram WebView constraints (viewport, safe areas, back button).
- Additional auth path to secure and test.
- The Mini App depends on Telegram availability.

## Security requirements

| Requirement | Detail |
|---|---|
| initData verification | Server-side HMAC with bot token |
| Freshness | Reject stale `auth_date` |
| No frontend trust | Resolve user from verified data |
| Rate limiting | `/telegram/session` |
| No token leakage | Bot token backend-only; no raw initData logs |

## Risks

| Risk | Mitigation |
|---|---|
| initData replay | Freshness window + session binding |
| Telegram account conflicts | Explicit link flow; refuse duplicates |
| WebView inconsistencies | Test on Android/iOS Telegram early |
| Scope creep (bot management) | Keep deferred; document |

## Open questions

- `[OPEN_QUESTION]` Can Telegram's `requestContact` replace SMS OTP for registration?
- `[OPEN_QUESTION]` Should the Mini App support dealer login in MVP, or store-only?
