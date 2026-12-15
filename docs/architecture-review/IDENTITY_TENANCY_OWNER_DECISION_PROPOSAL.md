# Identity & Tenancy Owner Decision Proposal

- **Status:** Q-Identity-01, Q-Identity-02, Q-Identity-03, Q-Identity-04, Q-Identity-06, Q-Identity-07, Q-Identity-08 and Q-Identity-09 were **APPROVED** by the Owner on 2026-12-14 and are recorded in `OWNER_DECISION_REGISTER.md` §5. Q-Identity-05 was **CONDITIONALLY** approved: only the Dealer scope is recorded (TZ §5.1); the distributor scope stays **OPEN** pending business clarification.
- **Mode:** Documentation only. No decision is approved by this document.
- **Basis:** Task 02.38 (Identity & Tenancy Prisma schema draft), Task 02.39 (deep review), the current draft at `apps/api/prisma/schema.prisma`, and the documents listed in §9.
- **Boundary:** The Q3 draft scope (10 models: User, UserSession, RefreshToken, Role, Permission, Company, CompanyMember, CompanyBranch, Store, Dealer) is not changed by this proposal. No model, enum or relation is added here.

How to read this document:

- **Owner-approved** = already approved (see §2). This proposal does not re-decide them.
- **PROPOSED — OWNER APPROVAL REQUIRED** = this proposal's questions.
- **Technical recommendation** = a Technical Lead suggestion that is not an Owner decision.
- **Evidence** = a document, line or behaviour that can be checked directly.

---

## 1. Executive summary

The Identity & Tenancy draft is structurally sound for tenancy: `companies` is the root, membership is per company, and profiles are 1:1. Three things stop it from becoming a working identity system:

1. Role and Permission are not linked in the draft (`role_permissions` is outside the Q3 scope). Today every role resolves to no permissions.
2. There is no place to assign platform roles (`moderator`, `admin`, `super_admin`) — `user_roles` is outside the Q3 scope. The first Super Admin also has no bootstrap path.
3. Refresh token reuse policy says "revoke whole family", but no token family exists in the draft.

This proposal asks for nine Owner decisions (Q-Identity-01 … Q-Identity-09). Eight were approved on 2026-12-14 and are recorded in `OWNER_DECISION_REGISTER.md` §5. Q-Identity-05 is conditional: the Dealer scope is recorded and the distributor scope remains open. It also lists eight technical corrections (§5) that are not Owner business decisions.

Verdict of this proposal task: **documentation created; no decision taken; no implementation approved.**

---

## 2. Existing owner-approved decisions

These are already approved. This proposal keeps them unchanged.

| Decision | Content | Evidence |
|---|---|---|
| Prisma ORM, Prisma 7.x Stable, Node.js 24 LTS | Owner-approved technology selections | `OWNER_DECISION_REGISTER.md` header/§10 log; `BACKEND_ARCHITECTURE.md` §1 |
| O-1 / `ODR-A01` | No shared cache/queue in MVP bootstrap (Redis/BullMQ deferred) | Register; ADR-001 §C |
| `ODR-R01`…`ODR-R07` | Rate limiting policy: single-instance pilot (`ODR-R01`), Nginx edge + API identity-aware limiting (`ODR-R05`), trusted-proxy conditions (`ODR-R06`), HTTP 429 contract (`ODR-R07`) | Register lines 848–922 |
| TZ requirements (not decisions) | Roles from TZ §3, restrictions from TZ §3.1, dealer registration fields from TZ §5.1, 2FA wording from TZ §9.2 | `docs/XDealer_Texnik_Topshiriq_TZ.pdf` |

Not owner-approved (kept Proposed/Open, not decided here): ADR-001…ADR-005 as a whole, D-01…D-11, Q-01…Q-16. D-09/D-10/D-11 belong to the offer model and are not mixed with Identity decisions in this proposal (see §6 note).

---

## 3. Open Owner decisions

All items below are **PROPOSED — OWNER APPROVAL REQUIRED**.

### Q-Identity-01 — Refresh token family

**Status: APPROVED, 2026-12-14** — decision text recorded in `OWNER_DECISION_REGISTER.md` §5. The analysis below stays as the proposal record.

**Problem and evidence**

- `AUTHENTICATION.md` §4 requires: rotated family on login (§2), "if revoked → revoke whole family, 401 (reuse detected)", logout revokes "the current refresh token and its family" (§5), reuse returns `AUTH_REFRESH_REUSE` (§9).
- The draft has `RefreshToken.sessionId`, `userId`, `replacedBy` self-relation, but no family identifier. The draft comment marks this UNRESOLVED — DO NOT FREEZE.
- `AUTHENTICATION.md` does not define what a family is. Two readings are possible.

**Why a decision is needed**

Reuse detection needs a group to revoke. Without a definition, the service cannot implement §4 exactly: it does not know whether revoking a session is the same as revoking a family.

**Options**

| Option | What it means | Security effect | Architecture effect | Operations effect |
|---|---|---|---|---|
| A. Family = UserSession | One login = one session = one family. All tokens ever issued for that session form the family. On reuse, revoke the whole session (`UserSession.revokedAt`) and all its tokens. | Simple and complete for that login. Parallel logins (phone + web + Telegram) stay separate: revoking one family does not log out the others. | No new column. `session_id` grouping already exists and is indexed. | No extra job. Session list in UI already shows devices/logins. |
| B. Separate `familyId` per login inside a session | A session can contain several families (e.g. after re-auth inside the same session, or a token chain restart). Reuse revokes only that family. | Finer control. A compromised sub-chain does not kill the whole session. But attackers may still hold other families of the same session. | New column `family_id` on `refresh_tokens` (+ index). Schema change beyond today's draft. | One more concept to explain in audit/support. |
| C. Family = user (all sessions) | Any reuse revokes every session and token of that user. | Strongest containment. One stolen token forces re-login everywhere. | No new column. Revocation is by `user_id` (already indexed). | Harsh for legitimate users with several devices; more support tickets. |
| D. No family; revoke only the presented token | Reuse detected, token rejected, nothing else revoked. | Does **not** meet `AUTHENTICATION.md` §4. A stolen token chain stays usable. | Smallest change. | None. **Not recommended** — contradicts documented requirement. |

**Parallel logins, rotation, replay — per option**

- Parallel logins: under A and B, each login is its own group; a reuse in one does not affect the others. Under C, it does.
- Rotation: `replaced_by` chain exists in all options. Option D keeps the chain but no group revoke.
- Replay detection: under A, reuse detection = "presented token already revoked/replaced" → revoke session. Under B, the same check revokes only the family. Under C, it revokes the user.

**Technical Lead recommendation (not a decision)**

Recommend **Option A (family = UserSession)** for the MVP: it satisfies §4's wording with today's columns, keeps other devices logged in, and avoids a new column before the Auth implementation stage. Option B is the better long-term shape if sub-session families are ever needed. Option C is acceptable only if the Owner wants maximum containment over usability.

**Owner approval question**

"Do you approve: refresh token family = one UserSession (Option A)? If reuse is detected, the whole session and all its tokens are revoked; other sessions of the same user stay valid."

**Blocked stage:** Authentication implementation (Stage 5 in Gate §11). Prisma draft impact: none for A/C/D; column added for B. Database Freeze impact: family definition must be frozen before first migration.

---

### Q-Identity-02 — First Super Admin bootstrap

**Status: APPROVED, 2026-12-14** — decision text recorded in `OWNER_DECISION_REGISTER.md` §5. The analysis below stays as the proposal record.

**Problem and evidence**

- The draft has no `user_roles` model (outside Q3 scope). There is no documented way to create the first `super_admin`. No seed script, CLI command, or environment bootstrap for an admin exists in the repository (checked: `docs/infrastructure/`, `MODULES.md`, `apps/api/src/` — no admin bootstrap found; `.env.example` has no admin bootstrap key).
- TZ §3 defines Super Admin ("system settings and administrator rights"). TZ §9.2 asks for extra admin protection, "2FA if possible".
- `DATABASE_RULES §13` requires audit in the same transaction for significant admin writes (Gate §9), but bootstrap is not described anywhere.

**Why a decision is needed**

Without a bootstrap path, the system cannot be administered at all. With a weak path, the first account can be hijacked or silently recreated.

**Options**

| Option | How the first Super Admin is created | Repeat-run risk | Audit | Production safety |
|---|---|---|---|---|
| A. Controlled one-time seed | A seed run creates the first Super Admin from provisioned input (phone + name), only if no platform admin exists. Seed refuses to run again once an admin exists. | Low if the "exists" check is in the same transaction and uses a lock/advisory lock. If the check is missing, seeds can duplicate privileges. | Seed writes an audit row (actor = "bootstrap") in the same transaction. | Seed code must never ship with a default credential. Input comes from the operator at deploy time, not from the repo. |
| B. Protected CLI command | An operator runs a CLI command on the server with shell access; it prompts for phone/name/OTP and creates the first Super Admin. Command fails if a platform admin already exists (unless an explicit, audited break-glass flag is used). | Low. Shell access is already a strong trust boundary. The risk is a forgotten script left enabled. | Command writes an audit row; shell history also records the action. | Strong: requires server access. Does not expose an HTTP surface. Needs runbook discipline. |
| C. Environment-based bootstrap | On startup, if a bootstrap phone is configured in env and no platform admin exists, the app creates that user as Super Admin (after OTP verification), then ignores the env value. | Medium: env values are often visible in process listings, CI logs, or backups. If the check is bypassed, anyone who can set env can mint an admin. | Must write an audit row; also needs a clear "bootstrap completed" marker. | Weakest of the three unless combined with OTP + one-time flag. Env alone is not a secret channel. |
| D. Manual SQL by operator (break-glass only) | Operator inserts rows directly (`users`, `user_roles`) during first deploy. No app code path. | Operator error can create inconsistent rows (missing audit, wrong scope). | No automatic audit unless the operator writes it. | Acceptable only as a one-time emergency path with a written runbook. Not repeatable. |

**Post-bootstrap protection (all options)**

- After the first Super Admin exists, bootstrap paths must refuse to run (idempotent guard: "platform admin exists → stop").
- Creating further admins goes through the normal audited admin flow (`role:manage` permission, see Q-Identity-07).
- Audit row for bootstrap itself (who, when, by which path) in `audit_logs`.

**Technical Lead recommendation (not a decision)**

Recommend **Option B (protected CLI)** or **Option A with a hard one-time guard**. Option C alone is not recommended. Option D only as documented break-glass.

**Owner approval question**

"How is the first Super Admin created: one-time seed with an exists-guard (A), protected server CLI (B), environment bootstrap (C), or manual SQL break-glass (D)? Who may run it, and where is the audit row recorded?"

**Blocked stage:** Backend foundation close-out and any admin/auth implementation. Prisma draft impact: none directly (needs `user_roles`, which is outside Q3). Database Freeze impact: bootstrap identity must be defined before first migration seeds anything.

---

### Q-Identity-03 — Deleted user phone reuse

**Status: APPROVED, 2026-12-14** — decision text recorded in `OWNER_DECISION_REGISTER.md` §5. The analysis below stays as the proposal record.

**Problem and evidence**

- `User.phone` is global `@unique`. Soft delete keeps the row (`status='deleted'` + `deleted_at`, per `DATABASE_RULES §8`). The phone of a deleted user therefore cannot be registered again while the row exists.
- `DATABASE_RULES §8`: deleted users — "Login must fail; row may stay queryable for support." No reuse rule is documented.
- `USER_ROLES_AND_PERMISSIONS.md §7` has an open question nearby: "Is one phone number allowed to create both a store and a dealer account?" — related but different (that is about two live accounts; this is about deleted rows).

**Why a decision is needed**

Phone numbers are recycled by carriers. A strict never-reuse rule locks out a new subscriber who legitimately owns the number. A loose rule can hand an old account's history to a stranger.

**Options**

| Option | Rule | Security effect | Audit/history effect | Data effect |
|---|---|---|---|---|
| A. Never reuse | Phone stays unique forever, including deleted rows. Deleted account must be restored or the number anonymized by a separate process. | Strongest against takeover: a recycled number never inherits an old account. | Full history preserved. | Soft-deleted rows accumulate; phone pool effectively shrinks. Needs a support path for "my old number, new SIM". |
| B. Partial unique (reuse only when deleted) | Unique index applies only where `deleted_at IS NULL`. A deleted user's number can register a brand-new account. Old row stays for audit/support. | New account starts empty — no data inheritance. Risk: attacker who once controlled the number may try to re-register and then claim support recovery. OTP ownership proof at registration mitigates this. | Old account history stays attached to the old row; new account is separate. Audit must distinguish rows by id, not phone. | Partial unique index = custom SQL (Prisma 7 Preview or migration SQL). Login must resolve phone → only the non-deleted row. |
| C. Account recovery / ownership transfer | Deleted account can be restored, or ownership transferred to a new registration, after strong verification (OTP + documented process). | Depends entirely on verification strength. Weakest link is the support process, not the database. | History can be linked to the new holder — good for continuity, bad if verification is wrong. | Needs explicit state machine (deleted → restored / transferred). More service code and support procedure. |

**Technical Lead recommendation (not a decision)**

Recommend **Option B** with these guards: (1) registration always proves phone ownership by OTP; (2) a reused number creates a **new** empty account — never restores companies, sessions, or grants; (3) the old deleted row remains queryable for support/audit by id; (4) any restore path (Option C) is a separate, documented support action, not automatic. Option A is acceptable if the Owner prefers maximum safety over number recycling.

**Owner approval question**

"After a user is deleted, may the same phone number register a new (empty) account (Option B), must it never be reused (Option A), or is there a verified recovery/transfer process (Option C)?"

**Blocked stage:** Authentication implementation (registration) and Database Freeze (partial unique index decision). Prisma draft impact: Option B needs a partial unique index (custom SQL at migration stage, not added now).

---

### Q-Identity-04 — Refresh token retention

**Status: APPROVED, 2026-12-14** — decision text recorded in `OWNER_DECISION_REGISTER.md` §5. The analysis below stays as the proposal record.

**Problem and evidence**

- `DATABASE_RULES.md`: "Retention: none by default; see Q-10. Deleting history is forbidden until a retention decision exists." §8 table: history/append-only tables are never deleted without a retention rule.
- Register Q-06 (personal-data retention and legal basis, Open, counsel input required) and Q-10 (offer price history retention, Open). Refresh tokens are not price history, but the same principle applies: no retention period is documented for them.
- `OPEN_QUESTIONS.md` Q-06 gives **proposed** values for other tables (`searches` 180 days, `contact_events` 24 months, `audit_logs` 5 years — all `[PROPOSED]`). No value is given for refresh tokens.

**Token classes to separate**

| Class | Meaning | Why keep it |
|---|---|---|
| Active | Not revoked, not expired, current in rotation chain | Needed for refresh. Never purge. |
| Expired | Past `expires_at`, never revoked by rotation | Short overlap for support/debugging; no security value after expiry. |
| Revoked (rotated out) | `revoked_at` set by rotation, `replaced_by` points to successor | Needed for reuse detection: if an attacker replays it, we must recognize the family. Keep while the family/session is alive, plus a window after. |
| Replaced chain history | Older links of `replaced_by` | Forensic reconstruction of a chain during an incident. |
| Security-incident history | Tokens involved in a detected reuse event | Investigation and audit evidence. Keep longer; may be exported to audit logs. |

**Options (periods are examples for the Owner/counsel to set — none is approved here)**

| Option | Rule shape | Security effect | Operational effect |
|---|---|---|---|
| A. Keep until session end + short tail | Purge revoked/expired tokens N days after session `expires_at`. Active tokens never purged. | Reuse detection works while it matters. Old chains disappear quickly. | Small table growth. Purge job needed. |
| B. Fixed retention per class | Active: until expiry. Revoked/replaced: keep M months. Expired: keep X days. Incident tokens: keep per audit policy. | Predictable forensics window. | Needs a scheduled purge job and monitoring. |
| C. Never purge (indefinite) | Keep all rows forever, like price history proposal. | Maximum forensic value. | Unbounded growth; personal-data minimisation risk (Q-06). |
| D. Purge on session delete only | Tokens die with their session. | Simple. But reuse evidence dies with the session — an attacker replaying after session purge goes unnoticed. | Minimal code. **Weaker forensics.** |

**Technical Lead recommendation (not a decision)**

Recommend **Option B** with periods set by the Owner with counsel input under Q-06: short for expired, longer for revoked/replaced (reuse evidence), longest for incident-tagged tokens. Do not implement any purge job until the period is approved; the schema already preserves the fields needed (`expires_at`, `revoked_at`, `replaced_by`, `created_at`).

**Owner approval question**

"What retention periods apply per token class (active / expired / revoked / replaced / incident), and may a purge job delete rows after those periods? Does this follow the Q-06 counsel matrix?"

**Blocked stage:** Production retention jobs and any deletion path. Does not block the draft schema (fields exist). Blocks Database Freeze only if the Owner wants retention encoded as constraints.

---

### Q-Identity-05 — Distributor STIR requirement

**Status: CONDITIONAL, 2026-12-14** — the Dealer scope is recorded in `OWNER_DECISION_REGISTER.md` §5. The distributor scope stays OPEN: TZ §5.1 requires STIR for dealer registration (Sahifa 7), but the TZ does not state whether a distributor is a dealer category or a separate company. The analysis below stays as the proposal record.

**Source evidence (checked directly)**

- TZ §5.1 ("Diler ro'yxatdan o'tishi" — dealer registration) requires: company name, **STIR**, legal address, activity region, responsible person, phone. This list is under dealer registration.
- `DATABASE_DESIGN.md` companies table: `stir ... Required for dealers [FROM_TZ §5.1]`.
- `DATA_DICTIONARY.md`: "Required for dealers `[FROM_TZ §5.1]`".
- `FUNCTIONAL_REQUIREMENTS.md` FR-011 (dealer registration captures STIR).
- No document found states that a **distributor** must provide STIR. The `companies.type` enum includes `distributor`, but the STIR requirement text names only dealers.

**Ambiguity**

TZ §5.1 could be read two ways: (1) STIR is a dealer-only field because §5.1 describes dealer registration; (2) the same registration block implicitly covers dealer-like companies including distributors. The documents follow reading (1) and mark distributor STIR as unspecified ("customer where business permits"). This proposal does not resolve the reading.

**Options**

| Option | Rule | Effect |
|---|---|---|
| A. Dealer only | STIR required when `type='dealer'`; optional for `store` and `distributor`. | Matches current documents literally. Distributor onboarding is lighter. |
| B. Dealer + distributor | STIR required for both `type IN ('dealer','distributor')`; optional for `store`. | Stronger verification for B2B sellers. Distributor registration must collect STIR. |
| C. All business types | STIR required for store, dealer, distributor. | Maximum uniformity. Store onboarding becomes heavier; may conflict with TZ store flow. |

**Technical Lead recommendation (not a decision)**

No recommendation between A and B is made from evidence alone — the TZ text supports A literally. If distributors behave like dealers commercially, B is the safer business rule. Pending the decision, the technical correction is drafted for dealer only (§5 item 6).

**Owner approval question**

"Is STIR required only for dealers (A), for dealers and distributors (B), or for all company types (C)?"

**Blocked stage:** Company verification rules and the STIR CHECK (technical correction §5.6). Prisma draft impact: none (column already nullable unique). Database Freeze impact: CHECK scope must be fixed before first migration.

---

### Q-Identity-06 — Roles and Permissions ownership

**Status: APPROVED, 2026-12-14** — decision text recorded in `OWNER_DECISION_REGISTER.md` §5. The analysis below stays as the proposal record.

**Problem and evidence**

- `MODULES.md` §3 lists CompaniesModule with `user_roles` (read-only) and `user_permissions` (read for resolution). Gate §6.1: "`user_roles` — yozuvchi modul yo'q; `user_permissions` — yozuvchi egasi yo'q." `roles` and `permissions` tables have no declared writer either.
- IR-04 (Gate §6.2, CRITICAL): `company_members` and `company_branches` have two declared owners; `user_permissions` writer missing. Required: one owner per table (`company_members` → CompanyMembersModule, `company_branches` → BranchesModule, CompaniesModule read-only).
- Seed ownership ≠ module ownership: a seed that inserts initial role/permission rows is a deploy-time script; the module that owns runtime writes is a different question. Both must be named.

**What must be owned (six items)**

1. Role catalog (`roles` rows: store, dealer_owner, dealer_manager, dealer_operator, moderator, admin, super_admin).
2. Permission catalog (`permissions` rows: 30 codes in `USER_ROLES_AND_PERMISSIONS.md` §2).
3. Role→permission matrix (`role_permissions` rows — table outside Q3 draft).
4. Platform role assignment (`user_roles` — outside Q3 draft).
5. Company role assignment (`company_members.role_id` — in draft; writer per IR-04).
6. Individual grants (`user_permissions` — outside Q3 draft; see Q-Identity-07 for who grants).

**Options**

| Option | Ownership shape | Effect |
|---|---|---|
| A. AdminModule owns 1–4 + 6; CompanyMembersModule owns 5; catalogs seeded by AuthModule/Admin seed at bootstrap | Follows module responsibilities: admin surfaces manage platform grants; membership module manages company roles. CompaniesModule keeps read-only resolution. | Matches IR-04 direction. AdminModule already orchestrates admin operations (MODULES §24) but owns no tables today — this gives it explicit write ownership for grant tables. |
| B. CompaniesModule owns 4–6 as well (becomes writer, not only reader) | One module owns all membership/grant reads and writes. | Simpler mental model, but contradicts IR-04's required split (`company_members` already has two owners; adding more to CompaniesModule deepens the conflict). |
| C. New dedicated Identity/RBAC module owns 1–4 and 6 | Clean boundary, new module. | Most refactor now; module skeleton stage must add/change a module; conflicts with existing 27-module plan unless Owner approves the change. |

**Technical Lead recommendation (not a decision)**

Recommend **Option A**, aligned with IR-04: CompanyMembersModule writes `company_members`; BranchesModule writes `company_branches`; CompaniesModule reads for resolution only; AdminModule (or a named platform-admin service) writes `user_roles`/`user_permissions` and maintains catalogs; bootstrap seed writes initial catalog rows and is owned by the same admin path. Exact module naming for 1–4/6 is part of the decision.

**Owner approval question**

"Who owns writes for: role catalog, permission catalog, role-permission matrix, platform role assignment, company role assignment, and individual grants? Is the IR-04 split (CompanyMembersModule / BranchesModule write; CompaniesModule read-only) approved?"

**Blocked stage:** Backend foundation module skeleton (IR-04 blocks it, Gate §11 Stage 1). Prisma draft impact: none (ownership is code/docs, not columns). RBAC implementation impact: direct — no writer, no feature.

---

### Q-Identity-07 — Moderator permission exception (individual grants)

**Status: APPROVED, 2026-12-14** — decision text recorded in `OWNER_DECISION_REGISTER.md` §5. The analysis below stays as the proposal record.

**Problem and evidence**

- TZ §3.1: "Moderator tariflar va to'lov sozlamalarini o'zgartira olmaydi, agar unga alohida ruxsat berilmagan bo'lsa" (Moderator cannot change tariffs/payment settings unless separately granted).
- `USER_ROLES_AND_PERMISSIONS.md` §3 matrix: Moderator has no `plan:manage` by default; the assumption note models a per-user grant (`user_permissions`).
- `AUTHORIZATION.md` §4: rule is explicit — company-scoped grant can never contain a platform-reserved permission (`settings:manage`, `role:manage`, `user:manage`, `plan:manage`, `analytics:platform`, `audit:read`). Deny wins by default.
- `DATABASE_DESIGN.md` / `DATABASE_RULES §7`: `user_permissions(user_id, permission_id, company_id NULL, granted_by, reason, expires_at, created_at)`; resolution: user grant → role permissions → deny. Grants audited, may expire.
- Gate §6.1: no writer module for `user_permissions` (see Q-Identity-06).

**Questions inside this decision**

1. Who may grant? (e.g. only Super Admin / only `role:manage` holders / AdminModule service)
2. Who may revoke? (same actor, or also self-revoke on expiry)
3. Scope: global (`company_id NULL`) or per-company only for company permissions?
4. Reserved-permission guard: company-scoped grants must never carry platform-reserved codes (documented rule — confirm, not re-decide).
5. Expiry: mandatory or optional? TZ/§4 say grants "may expire" — is an expiry-less grant allowed?
6. Audit: every grant/revoke in `audit_logs` in the same transaction, with `reason` required.

**Options**

| Option | Grantor | Expiry | Effect |
|---|---|---|---|
| A. Super Admin only, mandatory expiry + reason | Narrowest trust. | Every exception is time-boxed; renewal is explicit. | Safest. More admin work for long-lived exceptions. |
| B. `role:manage` holders, optional expiry + reason | Follows permission model ("Controllers reference permissions, not roles"). | Flexible; risk of forgotten permanent grants. | Matches documented permission philosophy. |
| C. AdminModule service grants; expiry optional but alerted | Service enforces reason + audit; expiry recommended. | Balanced. | Needs the service from Q-Identity-06 Option A. |

All options keep: audit in same transaction, deny-by-default, reserved-permission ban for company scope.

**Technical Lead recommendation (not a decision)**

Recommend **Option A for platform-reserved permissions** (e.g. granting `plan:manage` to a moderator) and Option B/C mechanics for ordinary company-scoped grants. Mandatory `reason`; expiry mandatory for reserved permissions.

**Owner approval question**

"Who may grant and revoke individual permissions (user_permissions), is expiry mandatory (always / only for reserved permissions / optional), and is a written reason always required?"

**Blocked stage:** RBAC implementation and `user_permissions` table (outside Q3 draft). Prisma draft impact: none now; table design follows this decision. Database Freeze impact: grant table cannot freeze until grantor/expiry rules are set.

---

### Q-Identity-08 — Moderator and dealer conflict

**Status: APPROVED, 2026-12-14** — decision text recorded in `OWNER_DECISION_REGISTER.md` §5. The analysis below stays as the proposal record.

**Problem and evidence**

- `USER_ROLES_AND_PERMISSIONS.md` §7 open question: "Can a Moderator also own a dealer company? (conflict of interest)"
- TZ §3.1 hard restrictions: a dealer can never update another dealer's offer/price; a store can never modify dealer products/offers; moderator cannot change plans without explicit permission; admin actions audited.
- Moderator duties (TZ §3 / USER_ROLES §1): review dealers and products, merge duplicates, handle complaints. `dealer:moderate` and `product:moderate` are in the Moderator column of the matrix.

**Options**

| Option | Rule | Security/integrity effect | Business effect |
|---|---|---|---|
| A. Prohibited | A user with a platform moderator role cannot be owner/member of a dealer (or distributor) company. Enforced at assignment/verification time. | Strongest moderation integrity. No self-review. | Sponsor/partner staff cannot also moderate. May slow early operations when the team is tiny. |
| B. Allowed with recusal | Moderator may own a dealer company, but moderation actions on that company (approve/reject/suspend, product merge involving its offers) are blocked for that user and routed to another moderator/admin. | Integrity preserved by action-level separation. Audit must prove recusal. | Flexible for small teams. Needs explicit recusal checks in services. |
| C. Allowed, audit only | No restriction; all moderator actions on own company are audited. | Weakest. Audit detects after the fact; does not prevent biased decisions. | Simplest. Conflicts with the spirit of TZ §3.1 separation. |

**Technical Lead recommendation (not a decision)**

Recommend **Option B** if team size requires it, otherwise **Option A**. Option C is not recommended for a marketplace where moderators approve competitors.

**Owner approval question**

"May a Moderator own or belong to a dealer/distributor company: prohibited (A), allowed with recusal from moderating that company (B), or allowed with audit only (C)?"

**Blocked stage:** RBAC rules and verification flows. Prisma draft impact: none (service rule). Database Freeze impact: none directly; enforcement is service-level.

---

### Q-Identity-09 — Super Admin 2FA

**Status: APPROVED, 2026-12-14** — decision text recorded in `OWNER_DECISION_REGISTER.md` §5. The analysis below stays as the proposal record.

**Problem and evidence**

- TZ §9.2: "Admin kabinetiga qo'shimcha himoya, imkon bo'lsa 2FA qo'shilsin" — add extra protection to the admin cabinet, 2FA **if possible**.
- `USER_ROLES_AND_PERMISSIONS.md` §7 open question: "Does Super Admin require 2FA without exception?"
- `AUTHENTICATION.md` documents OTP (phone), JWT, refresh rotation. No TOTP/WebAuthn design exists in repo docs for admins. The only second factor present in the design is phone OTP (login itself is OTP/password/Telegram).

**Options**

| Option | Rule | Security effect | Operational effect |
|---|---|---|---|
| A. Mandatory 2FA for Super Admin (and Admin) from day one | Password/OTP alone is never enough for platform admin login; a second factor (TOTP app or WebAuthn/security key) is required without exception. | Strongest. A stolen password/OTP is not enough. | Needs a factor to implement and enrol (TOTP needs secret storage, recovery codes, support process). MVP cost is real. |
| B. Phased: MVP = strong password + OTP login, rate limits, audit; 2FA added in a named follow-up stage before production admin use | MVP ships with documented compensating controls; 2FA becomes mandatory before production admins are used. | Medium at MVP (no external admins yet, presumably). Gap closes before real exposure. | Lowest MVP cost. Requires discipline: the follow-up must be a gate, not a wish. |
| C. Optional 2FA (user choice) | Admins may enrol; not required. | Weak for the highest-privilege account: the least careful admin sets the level. | Minimal friction. Recovery simpler. |
| D. No 2FA; rely on OTP login + audit + IP allowlist | Phone OTP is the second channel; admin access additionally restricted by network/IP where possible. | Depends on deployment (trusted-proxy/per-IP limiting still open, single-instance pilot). | No new factor. IP allowlists are brittle for a small team. |

**Technical Lead recommendation (not a decision)**

Recommend **Option B with a hard gate**: if any production Super Admin account exists, 2FA (Option A) becomes mandatory before that account is used on production data. TZ wording ("if possible") supports phasing, not permanent omission. Option C is not recommended for Super Admin.

**Owner approval question**

"Is 2FA mandatory for Super Admin/Admin from day one (A), phased with a pre-production gate (B), optional (C), or replaced by OTP + network controls (D)? Which factor: TOTP app, WebAuthn, or other?"

**Blocked stage:** Admin authentication implementation. Prisma draft impact: factor storage (e.g. TOTP secret) would be a later schema addition — not in Q3 ten. Database Freeze impact: none now; factor columns come with the Auth stage schema work.

---

## 4. Technical corrections (separate from Owner decisions)

These are engineering fixes. They are **not** Owner business decisions. They are listed so they are not confused with §3. None is applied by this task.

| # | Correction | Class | Where it lands |
|---|---|---|---|
| 1 | `RefreshToken(userId, sessionId)` composite FK to `UserSession(id, userId)` — requires `@@unique([id, userId])` on UserSession. Prevents a token bound to another user's session. | DB constraint (Prisma composite FK) | Prisma schema (later task) |
| 2 | `RefreshToken.replacedBy` nullable unique — one token has at most one successor; rotation chain cannot fork. | DB constraint (nullable unique) | Prisma schema (later task) |
| 3 | Refresh rotation concurrency: lock token row (`SELECT … FOR UPDATE`) in the rotation transaction; re-check `revoked_at IS NULL` after lock; retry only deadlock victims after rollback. | Service transaction | Auth service (later) |
| 4 | `CompanyMember.roleId` scope validation: role must have `scope='company'`; platform role assignment checks the inverse. Service guard + test (IR-13). Trigger only if Owner/DB review chooses it. | Service transaction (+ test) | CompanyMembers / admin service |
| 5 | Store/Dealer ↔ `Company.type` consistency: Store profile only for `type='store'`; Dealer profile only for dealer(-like) types per Q-Identity-05 outcome. Cross-table rule — service check in the creating transaction (company row locked first, per `DATABASE_RULES §13`). | Service transaction | Companies/Stores/Dealers services |
| 6 | Dealer STIR CHECK: `CHECK (type NOT IN ('dealer') OR stir IS NOT NULL)` (scope depends on Q-Identity-05). Single-table CHECK — expressible as reviewed custom SQL in migration history (Prisma 7 CHECK support to verify at selected patch). | Custom SQL | Migration (later stage) |
| 7 | `CompanyBranch.isMain` partial unique: at most one main branch per company — `UNIQUE (company_id) WHERE is_main`. Prisma 7 partial indexes are a Preview feature; verify predicate/round-trip at selected patch, else migration SQL. | Custom SQL or Prisma Preview | Migration (later stage) |
| 8 | `Company.primaryUserId` ↔ membership consistency: creating a company also creates the owner's active `CompanyMember` row in the same transaction; owner row cannot be removed by non-owner (existing MODULES rule). | Service transaction | Companies service |

---

## 5. Decision dependency matrix

Impact key: **Direct** = decision changes design/code of that area. **None** = no direct effect. Freeze = Database Freeze.

| Decision | Prisma draft | Database Freeze | Authentication impl. | RBAC impl. | Backend foundation |
|---|---|---|---|---|---|
| Q-Identity-01 Token family | Direct if B (new column); None if A/C | Direct | Direct | None | Indirect (Auth module design) |
| Q-Identity-02 First Super Admin | None (needs `user_roles`, outside Q3) | Direct (bootstrap identity) | Direct (admin login) | Direct | Direct (bootstrap step) |
| Q-Identity-03 Phone reuse | Direct if B (partial unique) | Direct | Direct (registration) | None | Indirect |
| Q-Identity-04 Token retention | None (fields exist) | Indirect (only if encoded as constraints) | Direct (purge job later) | None | Indirect (jobs) |
| Q-Identity-05 Distributor STIR | None | Direct (CHECK scope) | None | None | Indirect (Companies rules) |
| Q-Identity-06 Roles/Permissions ownership | None | Indirect | Indirect | Direct | Direct (IR-04 blocks skeleton) |
| Q-Identity-07 Moderator grant exception | None now (table outside Q3) | Direct (grant table design) | None | Direct | Indirect |
| Q-Identity-08 Moderator/dealer conflict | None | None | None | Direct (service rule) | Indirect |
| Q-Identity-09 Super Admin 2FA | Later Auth schema (factor storage) | Indirect | Direct (admin auth) | Indirect | Indirect |

Note on D-09/D-10/D-11: they govern the **offer model** (branch pricing scope, currency policy, offer precedence/fallback). They do not change any Identity decision above and are not re-decided here. They remain Proposed/Open in the Register and block Database Freeze for offers, not for identity columns.

---

## 6. Recommended decision order

Order respects dependencies. Earlier decisions unblock later implementation stages; technical corrections (§4) can proceed in parallel once their linked Owner item is answered where marked.

1. **Q-Identity-06** (ownership) — unblocks Backend Foundation skeleton (IR-04). First, because every RBAC writer depends on it.
2. **Q-Identity-02** (first Super Admin) — needs a writer from step 1 for bootstrap.
3. **Q-Identity-01** (token family) — before Auth implementation; §4 items 1–3 depend on the chosen option.
4. **Q-Identity-03** (phone reuse) — before registration implementation; decides the partial unique index.
5. **Q-Identity-05** (distributor STIR) — small; unblocks §4 item 6.
6. **Q-Identity-07** (moderator grants) — needs Q-Identity-06 (who writes grants).
7. **Q-Identity-08** (moderator/dealer conflict) — service rule; any time before moderation flows are built.
8. **Q-Identity-09** (Super Admin 2FA) — before production admin use; can phase with MVP if Option B.
9. **Q-Identity-04** (token retention) — needs counsel/Q-06 input; does not block schema, blocks purge jobs.

---

## 7. Questions requiring Owner approval

Each question is PROPOSED — OWNER APPROVAL REQUIRED. Answering one does not approve the others. Items 1, 2, 3, 4, 6, 7, 8 and 9 were answered and approved on 2026-12-14 (see `OWNER_DECISION_REGISTER.md` §5). Item 5 is answered only for dealers; its distributor scope stays open.

1. **Q-Identity-01:** Token family = UserSession (A), separate `familyId` (B), user-wide (C), or none (D)?
2. **Q-Identity-02:** First Super Admin via one-time seed (A), protected CLI (B), env bootstrap (C), or manual SQL (D)? Who may run it?
3. **Q-Identity-03:** Deleted user's phone: never reused (A), reusable for a new empty account (B), or verified recovery/transfer (C)?
4. **Q-Identity-04:** Retention periods per token class, and may purge jobs delete after them (with Q-06 counsel)?
5. **Q-Identity-05:** STIR required for dealers only (A), dealers + distributors (B), or all types (C)?
6. **Q-Identity-06:** Who owns writes for role catalog, permission catalog, role-permission matrix, `user_roles`, `company_members`, `user_permissions`? Is the IR-04 split approved?
7. **Q-Identity-07:** Who grants/revokes individual permissions, is expiry mandatory, is `reason` always required?
8. **Q-Identity-08:** Moderator owning a dealer company: prohibited (A), allowed with recusal (B), or audit-only (C)?
9. **Q-Identity-09:** Super Admin 2FA: mandatory now (A), phased with pre-production gate (B), optional (C), or OTP + network controls (D)? Which factor?

---

## 8. Sources and evidence

| Source | What was used |
|---|---|
| `apps/api/prisma/schema.prisma` | 10-model draft; `RefreshToken` (no family), `Role`/`Permission` (no link), `CompanyMember`, `Company` (STIR nullable unique), soft-delete fields |
| `docs/XDealer_Texnik_Topshiriq_TZ.pdf` §3, §3.1, §5.1, §7, §9.2 | Role list, hard restrictions, dealer STIR, table list incl. `user_roles`, 2FA wording ("imkon bo'lsa") |
| `docs/backend/AUTHENTICATION.md` §2, §4, §5, §8, §9 | Rotated family, whole-family revoke, reuse 401, session revoke rules |
| `docs/backend/AUTHORIZATION.md` §3, §4, §7 | Permission resolution formula, reserved permissions, company selector rule |
| `docs/requirements/USER_ROLES_AND_PERMISSIONS.md` §1–§5, §7 | 8 roles, 30 permissions, matrix, hard restrictions, open questions (moderator/dealer, Super Admin 2FA, phone reuse) |
| `docs/database/DATABASE_DESIGN.md` | Role/permission/`user_roles`/`user_permissions` shapes, seed role list, companies STIR note |
| `docs/database/DATABASE_RULES.md` §7, §8, §13, §13.1 | Role storage decision, soft-delete policy, lock order, nullable uniqueness catalog, retention line |
| `docs/architecture-review/DATABASE_REVIEW.md` §2 | `user_permissions` missing (AR-08), `role_permissions` scope note, refresh token finding (AR-19) |
| `docs/backend/MODULES.md` §3, §4, §24 | CompaniesModule read-only grants; CompanyMembersModule; AdminModule (owns no tables) |
| `docs/architecture-review/IMPLEMENTATION_READINESS_GATE.md` §6.1, §6.2 (IR-04), §11, §14, §15 | Ownership matrix, IR-04 CRITICAL, stage order, Q-06/Q-09 line, conditional-go wording |
| `docs/architecture-review/OWNER_DECISION_REGISTER.md` | Approved items (Prisma, O-1, ODR-R01…R07); Q-06 and Q-10 cards; D-08/D-09/D-10/D-11 cards |
| `docs/architecture-review/OPEN_QUESTIONS.md` Q-06, Q-10 | Proposed retention values (other tables), price-history retention options |
| Task 02.38 / 02.39 reports (this conversation) | Draft structure, RBAC gaps R1–R6, token gaps T1–T5, tenant gaps TN1–TN6 |

Documents searched but **not found** in the repo (not claimed as evidence): a dedicated "bootstrap/runbook" document for the first admin; a refresh-token retention table; a distributor STIR requirement statement. Their absence is itself evidence for Q-Identity-02/04/05.

---

## 9. What this document does not do

- Does not approve any decision. Approval is recorded in `OWNER_DECISION_REGISTER.md` §5; only the distributor scope of Q-Identity-05 stays open.
- Does not change the Prisma schema, the Owner Decision Register, or any ADR status.
- Does not create `role_permissions`, `user_roles`, or `user_permissions` (outside Q3 draft scope).
- Does not implement authentication, RBAC, bootstrap, or retention jobs.
- Does not re-decide D-09, D-10, D-11 (offer model) or any already owner-approved item in §2.
