# Telegram Owner Decisions V1

- **Status:** Readiness document. No decision is approved.
- **Branch:** `feat/telegram-bot-mvp`
- **Purpose:** Prepare owner decisions required for Phase 1B and later phases.
- **Rule:** Architecture approval is not authorization for schema changes, migrations, database operations, real Telegram calls or deployment.

## Phase 1B canonical decision package

The consolidated Phase 1B owner decision package (ODT-03 scope, ODT-11 custody and rotation, retention, poller defaults, ingress contract, final two-table schema) is in `docs/planning/TELEGRAM_PHASE_1B_FINAL_SPECIFICATION_V1.md` Section 11. Those items remain proposed, not approved. ODT-03 and ODT-11 stay unresolved.

## Approval status recorded 2026-12-25

Approved:

- ODT-01, ODT-02, ODT-04, ODT-05, ODT-06, ODT-07, ODT-08, ODT-09, ODT-10, ODT-12, ODT-13, ODT-14, ODT-15, ODT-16.

Unresolved:

- ODT-03: database schema, migrations and durable storage authorization.
- ODT-11: BotFather ownership, bot username, token custody, rotation and operational connectivity.

Architecture approval does not authorize schema changes, migrations, database operations, dependency installation, real Telegram requests, secrets or deployment.

DB-001 is CLOSED — owner-accepted 2026-12-25; Database Freeze remains NO-GO.
DB-002 is CLOSED — owner-accepted 2026-12-26 (six CHECK constraints added; 17 total; CI migration replay Variant B accepted).
DB-003 is COMPLETE — migration replay confirmed.
DB-004, DB-005 and DB-006 remain OPEN.
No production-readiness gate is waived.

## Confirmed operational decisions (partial; ODT-11 remains unresolved)

Recorded on 2026-12-25 by the Project Owner. These confirm only the bot
identity and topology. They do not approve token custody, rotation or
operational connectivity.

Confirmed:

- Bot username: `@X_DealerBot`.
- Bot ownership: Project Owner.
- One Telegram bot for the current development and initial pilot period.
- A separate test bot is deferred.

ODT-11 stays in the unresolved list. Token custody, rotation procedure and
operational connectivity remain open and block real Telegram use.

## Proposed operational safeguards (not approved)

Documented as proposals only. None is approved or implemented.

- Backend-only secret storage.
- No credentials in source control.
- No credentials in AI conversations.
- Token rotation procedure.
- Owner-only Telegram ID allowlist during initial live testing.
- No public activation before readiness review.

## Decision categories

- Product and architecture decisions.
- Security decisions.
- Database and migration decisions.
- Operational decisions.
- Routine engineering choices.

## ODT-01 through ODT-16

| ID | Category | Decision | Current proposal | Dependencies | Consequences | Blocks Phase 1B? |
|---|---|---|---|---|---|---|
| ODT-01 | Product and architecture | Activate Mini App or keep deferred | Activate after Phase 2, with bot-only fallback | ODT-02, ODT-07 | Determines Mini App scope and fallback UX | No for API Phase 1B; yes for Phase 3+ |
| ODT-02 | Product and architecture | Approve ADR-1 to ADR-7 | Approve as proposed | None | Defines module placement, auth, webhook, notifications and launch | Yes |
| ODT-03 | Database and migration | Approve proposed schema and migration path | Approve minimal tables after DB-001 | DB-001, migration review | Enables durable inbox, linking, replay and notifications | Yes |
| ODT-04 | Product and architecture | Notification recipients and content | Contact requests to dealer members with `analytics:dealer`; moderation to primary user/dealer_owner; no store PII | ODT-02, ODT-16 | Limits notification scope and data exposure | No for Phase 1B; yes for Phase 5 |
| ODT-05 | Operational | Notification worker model | In-process DB poller, single instance | ODT-02 | Keeps topology simple; shared failure domain | No for Phase 1B; yes for Phase 5 |
| ODT-06 | Security and operational | Webhook rate-limit policy and edge exception | Authenticate by secret; no generic per-IP block on webhook | ODT-02, INF-001 | Prevents Telegram retry blocking and spoofing | No for Phase 1B implementation; yes for production |
| ODT-07 | Security | Mini App session transport for reload | Memory-only for MVP | ODT-01 | Avoids auth transport change; limits reload UX | No for API; yes for Mini App UX |
| ODT-08 | Product | `requestContact` / shared phone | Keep SMS OTP only | None | Preserves existing OTP flow | No |
| ODT-09 | Security | Telegram ID already linked to another user | Refuse with generic conflict; no transfer | ODT-02, ODT-03 | Prevents account takeover and enumeration | Yes for Phase 2 tests |
| ODT-10 | Security | Bot block revokes Telegram sessions | No automatic session revocation | ODT-02 | Limits blast radius; leaves sessions active | No hard block |
| ODT-11 | Operational | Bot username, BotFather ownership, token custody, rotation and support contact | Owner/operator owns BotFather; backend secret store; rotation runbook; static support link | ODT-02 | Operational prerequisite for real Telegram use | Yes for real Telegram connectivity |
| ODT-12 | Routine engineering | Bot library choice | Minimal HTTP client with Node 24 fetch | ODT-02 | Lowest dependency and control | Yes for Phase 1 implementation start |
| ODT-13 | Routine engineering | Audit event names and payloads | Safe logs only until approved | ODT-02 | Avoids unapproved audit schema | No |
| ODT-14 | Security | `initData` redaction source | Port or merge existing redaction rules and tests | ODT-02 | Prevents secret and PII leakage | Yes |
| ODT-15 | Product and architecture | Dealer journey in Mini App | Include existing dealer flows | ODT-01, ODT-02 | Reuses existing permissions | Yes for Phase 4 scope |
| ODT-16 | Product and architecture | External Telegram delivery trade-off | Accept at-most-once notifications; terminal `unknown` for ambiguous sends | ODT-02, ODT-04 | Avoids duplicate spam; may lose one notification | Yes for Phase 5 and 6 |

## Security decisions

- ODT-06, ODT-07, ODT-09, ODT-10 and ODT-14 are security decisions.
- They control spoofing, session transport, account conflicts, revocation and redaction.
- None is approved.

## Database and migration decisions

- ODT-03 is the database and migration decision.
- DB-001 must close or be explicitly accepted before durable inbox work.
- Schema approval, migration review, clean migration drill and retention approval are separate from architecture approval.

## Operational decisions

- ODT-05, ODT-06, ODT-11 and ODT-16 are operational decisions.
- They control worker topology, webhook limits, token custody and delivery semantics.
- Real Telegram connectivity and production deployment remain blocked until these close.

## Routine engineering choices

- ODT-12 and ODT-13 are routine engineering choices.
- They do not by themselves authorize schema or production changes.

## Authorization boundary

- Approving an architecture decision does not authorize schema changes.
- Approving an architecture decision does not authorize migrations.
- Approving an architecture decision does not authorize database operations.
- Approving an architecture decision does not authorize real Telegram API calls.
- Approving an architecture decision does not authorize deployment.
- DB-001, migration review and operational approvals remain separate.