# XDealer — Implementation Readiness Gate

- **Sana:** 2026-12-07
- **Rol:** Principal Software Architect / Senior Backend Engineer
- **Rejim (gate auditi):** faqat o'qish — audit paytida kod, schema, migration yoki konfiguratsiya o'zgartirilmagan. Ushbu hujjat keyinchalik owner tasdiqlagan ADR-001 texnologiya qarorlarini qayd etish uchun yangilandi; readiness verdict va DB blocker'lari o'zgarmadi.
- **Manbalar:** `docs/` dagi barcha hujjatlar (75 Markdown), `docs/decisions/ADR-001…005`, `docs/architecture-review/*`, `docs/database/*`, `docs/api/*`, `docs/backend/*`, `docs/infrastructure/*`
- **Asosiy savol:** backend development va database implementation'ni xavfsiz boshlash uchun barcha zarur qarorlar yetarlicha aniqlanganmi?
- **Yakuniy xulosa:** **CONDITIONAL GO** — repo bootstrap va identity/tenancy modelini boshlash mumkin; **Database Freeze va to'liq Prisma schema — NO-GO**

Owner ADR-001 doirasida Prisma, Prisma 7.x Stable va Node.js 24 LTS'ni tasdiqlagan. NestJS 12, PostgreSQL 18,
pnpm 12/Workspace, Vitest, Supertest, Testcontainers + PostgreSQL 18, Playwright va Prisma Migrate + reviewed
custom SQL — Technical Lead tanlovlari; Redis/BullMQ workload asosida keyinga qoldirilgan. Bular owner approval
emas, ADR closure pending. Hech bir ADR `Accepted` deb belgilanmagan. Stack hujjat qarorlarini yopish database
readiness, implementation readiness yoki Prisma production safety gate'ini yopmaydi.

### Technology decision reconciliation status

Stack hujjatlarida tanlovlar, tasdiq maqomi va Prisma workflow chegaralari moslashtirildi. pnpm workspace target
arxitektura (`apps/api`, `apps/web`, `packages/shared`, `packages/config`) sifatida hujjatlashtirildi; workspace
fayllari yaratilmagan. Package manifest/lockfile yo'qligi sabab dependency compatibility tekshirilmagan. NestJS 12
CLI/schematics uchun Node.js 24.15+ va TypeScript 6 tooling kerak; exact Node patch bootstrap vaqtida pin qilinadi.

Telegram Mini App MVP uchun majburiy emas, optional/deferred. TZdagi Telegram contact va notification scope saqlanadi.
Subscription manual payment confirmation MVP'da qoladi; automated provider integration keyingi bosqichda, goods
checkout/payment scope'dan tashqarida qoladi.

Prisma issue #31144 va exact patch tanlovi mustaqil production safety gate'dir. Ushbu reconciliation regression
test o'tkazgani yoki Prisma transaction safety tasdiqlanganini anglatmaydi.

**2026-12-19 scope update:** Project Owner Identity/Tenancy Prisma schema scope'ini 10 modeldan **14 model + 1 enum**
ga kengaytirishni tasdiqladi (`UserRole`, `RolePermission`, `UserPermission`, `AuditLog`, `AuditActorType`). Bu
faqat schema scope qarori. Database Freeze, initial migrations va boshqa gate statuslari o'zgarmadi.

**2026-12-19 R2 correction:** Task 02.44-R2 updates the proposal only for the `UserRole` revocation lifecycle,
membership-removal transaction handoff, grant/re-grant concurrency, and refresh-token cleanup batching. Scope, gate
verdicts and ownership decisions are unchanged.

**2026-12-19 R3 correction:** Task 02.44-R3 corrects the R2 audit conditions: company-scoped grant locks and
re-checks the active membership row `FOR SHARE`; `23505` retry is limited to named active partial unique indexes;
refresh-token cleanup is chain-atomic and the `ON DELETE SET NULL` no-block claim is withdrawn; stale
documentation is synced. Scope, gate verdicts and ownership decisions are unchanged. No ACL or protocol is
implemented or tested.

---

## 1. Executive Summary

XDealer arxitekturasi **konseptual jihatdan izchil va amalga oshirish mumkin**, lekin hozirgi holatda **to'liq implementatsiyaga GO berib bo'lmaydi**. Sabab texnologiya yoki dizayn yetishmasligi emas — uchta aniq to'siq:

1. **Hech bir ADR qabul qilinmagan.** ADR-001'da ORM, Prisma major va runtime egasi tomonidan tasdiqlangan; ADR-001 Proposed bo'lib qoladi. Boshqa ADR va D-01…D-11 Proposed. Shundan **3 tasi (D-09/D-10/D-11 = Q-01/Q-02/Q-03) bevosita birinchi migratsiyaga tegishli**.
2. **Sxema hujjatlari o'zaro ziddiyatli joylarda hali ham to'liq emas** — IR-03, IR-12 va ayrim owner qarorlari ochiq; IR-08/IR-09 uchun quyida hujjat darajasidagi tuzatish bor, lekin logical schema review va Prisma/migration tekshiruvi qolgan.
3. **Modul egaligi va dependency grafigi ichki zid** — 4 jadval ikki modulga tegishli deb yozilgan, 2 jadval egasi yo'q, 8 juft modul o'zaro circular dependency e'lon qilgan, holbuki ADR-002 va NFR-015 "no cycles" ni talab qiladi.

**Umumiy baho:** `CONDITIONAL GO` — faqat **repo bootstrap + identity/tenancy modelining qoralamasi** bilan boshlash mumkin; **Database Freeze va to'liq Prisma schema — NO-GO**. Prisma/Node approval bu gate'dagi DB blocker'larni yopmaydi; IR-03/IR-04/IR-08/IR-09 va boshqa tegishli schema topilmalari hamda qolgan biznes qarorlari ochiq.

---

## 2. Project Decision Status

| Kategoriya | Jami | Accepted | Proposed | Open (savol) |
|---|---|---|---|---|
| ADR | 5 | **0** | 5 | — |
| Architecture Decision (D-01…D-11) | 11 | **0** | 11 | — |
| Open Questions (Q-01…Q-16) | 16 | 0 | — | **16** |
| Remediation (RM-01…RM-13, doc-phase) | 13 | — | — | 13 Done |
| Remediation (RM-14…RM-16, owner decisions) | 3 | 0 | — | 3 Open |

Manbalar: `docs/decisions/ADR-001…005` ("Status: Proposed"), `docs/architecture-review/ARCHITECTURE_DECISIONS.md` (D-01–D-11), `OPEN_QUESTIONS.md` (Q-01–Q-16).

> Muhim: owner Prisma va Prisma 7.x Stable'ni tasdiqlagan. ADR-001 qolgan qarorlar sabab **Proposed** bo'lib qoladi. Avvalgi audit paytida Prisma schema va raw SQL migration chegarasi hujjatlashtirilmagan edi. Hozir migration tooling policy arxitektura darajasida hujjatlashtirilgan; uning implementatsiyasi va runtime xulqi tekshirilmagan. Mustaqil DB topilmalari sabab Database Freeze baribir NO-GO.

---

## 3. ADR-001 – ADR-005 Review

| ADR | Current Status | Decision Complete? | Implementation Blocker? | Required Action |
|---|---|---|---|---|
| **ADR-001 Technology Stack** | Proposed; Prisma, Prisma 7.x Stable, Node.js 24 LTS owner-approved; other choices Technical Lead-selected, closure pending | Technology selections recorded; exact patch/dependency compatibility unverified; database/schema blockers remain | Stack decision record updated; no package manifest/lockfile; DB findings remain | Owner/ADR closure process; never mark Accepted without approval |
| **ADR-002 Modular Monolith** | Proposed; recommended architecture, not strict TZ requirement | Conceptually documented; MODULES.md ownership/cycle findings remain (IR-04/IR-05) | **Yes** for module implementation/freeze | Preserve owner/architecture decision and resolve graph/ownership findings; do not assume resolved |
| **ADR-003 Database Design** | Proposed (2026-12-04 da amend qilingan) | **Ha** (model darajasida) — company ownership, partial unique, unit model, lifecycle | **Ha** — hujjatlararo bo'shliqlar (IR-03, IR-08, IR-09) | ADR-003 ni tasdiqlash **va** IR-03/08/09 ni yopish |
| **ADR-004 Telegram Mini App** | Proposed; optional/deferred extension, not MVP mandatory | Security direction documented for a future approved extension; Q-04 remains open if pursued | No MVP blocker | Keep Proposed; do not add Mini App to MVP; preserve Telegram contact/notifications |
| **ADR-005 Search Strategy** | Proposed | **Ha** — PostgreSQL FTS + pg_trgm, normalization, benchmark protokoli | **Yo'q** (foundation uchun) — search bosqichida SR-10 o'lchovi kerak | Tasdiqlash; benchmarkni o'lchash (RM-18) |

**Scope note:** The Mini App is not required by the authoritative TZ and is optional/deferred under current owner direction. ADR-004 remains Proposed and must not make it an MVP requirement.

---

## 4. D-01 – D-11 Decision Review

Barchasi `Proposed`. Jadval faqat hujjatdagi mazmunga tayanadi.

| ID | Status | Biznes talabiga mosligi | DB uchun yetarliligi | BE uchun yetarliligi | Ochiq savol | Blocker |
|---|---|---|---|---|---|---|
| D-01 Offer ownership/uniqueness | Proposed | Ha — TZ §14.4, §5.4 | **Ha** — 2 partial unique + composite FK aniq | Ha | — | DB Freeze (owner tasdig'i) |
| D-02 Subscription/payment state machines | Proposed | Ha — TZ §11 | **Ha** — 6 status, one-live index | Ha — transition table | — | DB Freeze |
| D-03 Measurement (dimension/base/pack) | Proposed | Ha — TZ §4.5 | **Proposed contract documented; owner review and logical schema review pending** — §16 and `DATABASE_RULES` §§1–2 | Proposed formula | — | DB Freeze |
| D-04 X-Company-Id selector | Proposed | Ha — TZ §3.1 | N/A | **Ha** — norma bitta joyda | — | BE Foundation |
| D-05 Search on PostgreSQL + aliases | Proposed | Ha — TZ §4.2 | **Yo'q** — search ustunlari `products` da yo'q (IR-03) | Ha | — | Search bosqichi |
| D-06 Telegram initData | Proposed | Ha | Ha — `auth_method`, sessiya maydonlari | Ha | Q-04 | Telegram bosqichi |
| D-07 Lifecycle vs freshness | Proposed | Ha — TZ §5.4 | Ha — `status`/`freshness` ajratilgan | Ha — §3.1 predicate | Q-16 | DB Freeze |
| D-08 Soft delete per-table | Proposed | Ha — TZ §7.2 | Ha — jadval bo'yicha siyosat | Ha | — | DB Freeze |
| **D-09** Branch pricing optional | **Proposed** | **Taxminiy** — "zarur bo'lsa" = ruxsat, majburiyat emas (`[ASSUMPTION]`) | Ha — sxema o'zgarmaydi | Ha — D-11 resolver | **Q-01** | DB Freeze + Offers |
| **D-10** UZS-only | **Proposed** | **Taxminiy** — launch bozori UZS | **Qisman** — `CHECK (currency='UZS')` `[PROPOSED]` | Ha | **Q-02** | DB Freeze |
| **D-11** Precedence (eligible branch → fallback) | **Proposed** | **Taxminiy** — biznes qoidasi, TZ'da yo'q | Ha — yangi ustun kerak emas | Ha — yagona resolver | **Q-03, Q-15** | DB Freeze + Search test |

**Q-15** (branch-vs-branch tie-break) va **Q-16** (`out_of_stock` ko'rinishi) hujjatda `[PROPOSED]` javob bilan yopilgan, lekin **tasdiqlanmagan**; ikkalasi ham sxemaga ta'sir qilmaydi, faqat search/display testlariga.

---

## 5. Database Readiness

### 5.1 12 savolga javob

| # | Savol | Javob | Asos |
|---|---|---|---|
| 1 | Barcha entity'lar aniqlanganmi? | **Asosan ha** — 44 jadval; `export_jobs` bor, lekin egasi yo'q | `DATABASE_DESIGN` §2 |
| 2 | Relationship'lar aniqmi? | **Ha** — ER + `ENTITY_RELATIONSHIPS` izchil, OTP kardinalitet xatosi bundan mustasno | `ER_DIAGRAM` §1, `ENTITY_RELATIONSHIPS` §1 |
| 3 | FK / composite FK | **Ha** — `(branch_id, company_id) → company_branches(id, company_id)` aniq | `ENTITY_RELATIONSHIPS` §9 |
| 4 | Unique constraint'lar yetarlimi? | **Yo'q** — nullable unique'larda NULL-distinct teshigi (IR-09) | `DATA_DICTIONARY` search/ops bo'limlari |
| 5 | Partial unique kerakli joylar | **Ha, ko'rsatilgan** — offers, subscriptions, regions, barcode, `is_main`, `user_permissions` | `DATABASE_DESIGN` §5, `DATABASE_REVIEW` §4 |
| 6 | CHECK constraint'lar | **Ko'p qismi bor**, lekin 2 tasi SQL bilan ifodalanmaydi (company type, role scope) — qaysi layerda ekani yozilmagan | `DATABASE_DESIGN` §5, `DATABASE_REVIEW` §3 |
| 7 | Money/currency precision | **Ha** — DECIMAL(14,2), 6 dp compare, string transport, UZS CHECK `[PROPOSED]` | `DATABASE_RULES` §1 |
| 8 | Unit normalization | **Deyarli** — model to'g'ri, formula teshigi bor (IR-08) | `DATABASE_RULES` §2.4 |
| 9 | Branch/company offer resolution | **Ha** — D-11 algoritmi yagona | `BUSINESS_LOGIC` §3 |
| 10 | Lifecycle vs freshness | **Ha** — `status ∈ {active,archived}` | `DATABASE_RULES` §3/§9 |
| 11 | Price history modeli | **Ha** — append-only + `source`/`reason`/`source_ref` | `DATABASE_RULES` §4 |
| 12 | Multi-tenant isolation | **Ha** — `companies` tenancy root, composite FK | `DATABASE_DESIGN` §1, `DATABASE_RULES` §3.1 |

### 5.2 Database Area jadvali

| Database Area | Status | Blocker | Evidence | Required Decision |
|---|---|---|---|---|
| Identity (users/sessions/roles) | **Ready** | Yo'q | `DATA_DICTIONARY` Identity | — |
| Tenancy (companies/members/branches) | **Ready with ownership risk** | Ha (IR-04) | `DATABASE_DESIGN` §3, `MODULES` §3–5 | `company_members`/`company_branches` egasini tanlash |
| Catalog (`products`) | **Not ready** | **Ha (IR-03)** | `DATABASE_DESIGN` §3/§4; `SEARCH_ARCHITECTURE_REVIEW` §3.3 | Search ustunlarini rasmiylashtirish |
| Offers | **Ready — precision settled, semantics open** | Ha (IR-08) | `DATABASE_DESIGN` dealer_offers; `DATABASE_RULES` §2.6 | Base/pack/min-order quantity uchun `NUMERIC(12,3)`; promotion quantity precision va `min_order_qty` birlik semantikasi ochiq |
| Promotions | **Not ready** | Ha (IR-12) | `DEALER_ENDPOINTS` §5 vs `DATABASE_DESIGN` promotions | `offer_id` va `region_id` qarori |
| Billing | **Ready** (D-02 asosida) | Yo'q (owner tasdig'i) | `DATABASE_RULES` §11 | D-02 tasdig'i |
| Search support (`product_search_terms`, `search_synonyms`) | **Not fully ready** | Ha (IR-09) | `DATA_DICTIONARY` Search support | NULL-locale unique qoidasi |
| Ops (`import_jobs`, `export_jobs`) | **Partial** | Ha (IR-04) | `MODULES` §17 | `export_jobs` egasi |

### 5.3 Prisma ifodalay oladigan / olmaydigan constraint'lar — avvalgi audit holati

Quyidagi jadval avvalgi audit paytidagi hujjat holatini saqlaydi; u joriy tooling policy bayoni emas. Hozirgi arxitektura hujjatlari Prisma Migrate'ni yagona migration history/deployment mexanizmi deb belgilaydi, Prisma Schema Language'da qo'llab-quvvatlanadigan obyektlarni saqlaydi va qo'llab-quvvatlanmaydigan obyektlar uchun ko'rib chiqilgan SQL'ni Prisma migration ichida ishlatadi. Prisma 7 partial indexlari Preview bo'lib, predicate va round-trip xulqi tanlangan patch'da tekshirilishi kerak. Shadow database va explicit Prisma Client generation ham hujjatlashtirilgan. Implementatsiya yoki runtime xulqi bu bilan tasdiqlanmaydi.

**Avvalgi audit holati:** bu bo'linish o'sha paytda hujjatlarda yozilmagan edi — IR-01 ning audit-vaqtidagi mazmuni shu.

| Constraint turi | Misol | Prisma schema | Custom SQL migration | Hujjatda belgilanganmi? |
|---|---|---|---|---|
| Oddiy FK / composite FK | `(branch_id, company_id)` | ✅ `@@relation` | — | Ha |
| Oddiy UNIQUE | `(company_id, user_id)` | ✅ | — | Ha |
| **Partial unique index** | `WHERE branch_id IS NULL AND status<>'archived'` | ❌ | ✅ `CREATE UNIQUE INDEX` | Ha (SQL bilan), lekin migratsiya usuli yo'q |
| **CHECK constraint** | `price>0`, `(selling_unit='box')=(pack_quantity IS NOT NULL)` | ❌ | ✅ | Ha |
| **Cross-column enum CHECK** | `dimension`↔`base_unit` | ❌ | ✅ yoki trigger | Ha (qoida), mexanizm yo'q |
| **Cross-table shart** | `dealer_offers.company_id` faqat dealer/distributor | ❌ | ❌ (trigger yoki service) | Qisman (`DATABASE_REVIEW` §3) |
| **GIN / pg_trgm / tsvector** | `search_vector`, `normalized_name gin_trgm_ops` | ❌ | ✅ (+ `CREATE EXTENSION`) | Ha (SQL), ustunlar yo'q |
| **BRIN** | `searches(created_at)` | ❌ | ✅ | Ha |
| Generatsiya qilingan `tsvector` | trigger | ❌ | ✅ | Ha (`SEARCH` §3.4) |

**Avvalgi audit xulosasi:** o'sha paytda "Prisma schema" va "raw SQL migration" o'rtasidagi chegara hujjatlashtirilmagan edi. **Joriy hujjat holati:** ushbu siyosat yuqorida va ADR-001/BACKEND_ARCHITECTURE'da arxitektura darajasida yozilgan. **Qolgan tekshiruv:** Prisma config, migration, extension va Client generation workflow'lari implementatsiya qilinib, runtime'da tasdiqlanmagan; Prisma transaction safety ham mustaqil gate bo'lib qoladi.

### 5.4 Topilmalar

#### IR-03 — `products` search ustunlari indekslanadi, lekin jadvalda yo'q
- **Severity:** CRITICAL
- **Hujjat:** `database/DATABASE_DESIGN.md` §3 (`products`), §4 (Indexes); `database/DATA_DICTIONARY.md` Catalog; `architecture-review/SEARCH_ARCHITECTURE_REVIEW.md` §3.3/§3.4
- **Hozirgi holat:** indeks ro'yxatida `products(normalized_name) gin_trgm_ops` va `products USING gin (search_vector)` bor, lekin `products` jadvalida na `normalized_name`, na `search_vector`, na `search_text` ustuni mavjud. Ular faqat Search review'da "qo'shiladi" deb yozilgan; kanonik dizayn va data dictionary'ga kirmagan.
- **Nega muhim:** birinchi migratsiya mavjud bo'lmagan ustunga indeks yarata olmaydi; Prisma `Unsupported` maydonlar talab qiladi; search bosqichi qayta dizaynga majbur bo'ladi.
- **Talab:** `products` ga `search_vector tsvector`, `normalized_name text` (yoki yagona manba sifatida `product_translations.normalized_name` qoldirish) qarori; indekslar shu qarorga moslansin.
- **Bloklaydigan bosqich:** Database Freeze, Initial Migration.

#### IR-01 — Prisma schema va raw SQL chegarasi (hujjat holati)
- **Hujjat:** `architecture-review/IMPLEMENTATION_READINESS_GATE.md` §5.3; `backend/BACKEND_ARCHITECTURE.md`
- **Hozirgi holat:** chegara hujjatda yozilgan: Prisma Migrate — yagona migration history, PSL qo'llab-quvvatlaydigan obyektlar schema'da, qolganlari reviewed SQL migration ichida. Prisma 7 partial indexlari Preview; predicate va round-trip xulqi tanlangan patch'da tekshiriladi.
- **Nega muhim:** hujjat darajasidagi bo'shliq yopilgan, lekin config, migration, extension va Client generation workflow'i implementatsiya qilinmagan va runtime'da tasdiqlanmagan.
- **Bloklaydigan bosqich:** Prisma Schema Implementation (implementation/runtime verification); Database Freeze va Initial Migrations bloklovchilari ro'yxatiga kirmaydi.

#### IR-02 — Ta'riflanmagan topilma (evidence gap)
- **Hujjat:** `architecture-review/IMPLEMENTATION_READINESS_GATE.md` §12 (faqat matritsa); `architecture-review/OWNER_DECISION_REGISTER.md` §8.1
- **Hozirgi holat:** IR-02 §12 Database Freeze bloklovchilari ro'yxatida turadi, lekin repositoryda uning mavzusi, severity'si va bosqichi aniqlanmagan. Bu yozuv mavzuni taxmin qilmaydi.
- **Nega muhim:** mazmuni noma'lum bloklovchini yopish yoki yopilganini tekshirish mumkin emas; Database Freeze NO-GO bo'lib qoladi.
- **Qolgan ish:** topilma mavzusi, severity'si va tegishli bosqichi dalil bilan aniqlanishi kerak; ro'yxatni o'zgartirish vakolati UNDEFINED.
- **Bloklaydigan bosqich:** Database Freeze (§12 bo'yicha; o'zgarmaydi).

#### IR-08 — Quantity precision va formula nomuvofiqligi (avvalgi audit holati; §16 bilan superseded)
- **Severity:** HIGH
- **Hujjat:** `database/DATABASE_DESIGN.md` `dealer_offers`; `database/DATABASE_RULES.md` §2.4, §2.6
- **Hozirgi holat:** bu matn audit paytidagi ziddiyatni qayd etadi. Joriy proposed quantity/price contract `DATABASE_RULES` §§1–2 da; `offer_minor_quantity` ishlatilmaydi. Promotion quantity precision remains unresolved. Bu logical schema yoki runtime tasdig'i emas.
- **Ochiq savollar:** base/pack/min-order quantity uchun `NUMERIC(12,3)` — yagona qaror; promotion quantity precision va `min_order_qty` birlik semantikasi hali yozilmagan.
- **Nega muhim:** ustun tipi migratsiyada muzlatiladi; formula ikki xil o'qiladi.
- **Qolgan ish:** contractni owner/architect ko'rib chiqishi, logical schema review va keyinchalik alohida Prisma/migration verification.
- **Bloklaydigan bosqich:** Database Freeze.

#### IR-09 — NULL-distinct unique teshiklari (avvalgi audit holati; §16 bilan superseded)
- **Severity:** HIGH
- **Hujjat:** `database/DATA_DICTIONARY.md` (`search_synonyms`, `product_search_terms`, `import_job_errors`); `architecture-review/DATABASE_REVIEW.md` §4.3
- **Hozirgi holat:** issue nullable-key rules hujjatda to'liq birxillashtirilmaganidan kelib chiqqan. Joriy intended catalog `DATABASE_RULES` §13.1 da specified, not implemented. `import_job_errors.column_name` multiplicity unresolved; §16 ga qarang.
- **Nega muhim:** moderator synonym qo'shganda dublikat paydo bo'ladi; import xatolari takrorlanadi; keyin tozalash migratsiyasi kerak.
- **Qolgan ish:** owner `import_job_errors.column_name` semantikasini tanlaydi; Prisma 7 representation, custom SQL va replay/shadow verification implementatsiya bosqichida tekshiriladi.
- **Bloklaydigan bosqich:** Initial Migration.

#### IR-13 — Cross-table/enum constraint'larning bajarilish qatlami belgilanmagan
- **Severity:** MEDIUM
- **Hujjat:** `database/DATABASE_REVIEW.md` §3; `database/DATA_DICTIONARY.md` `dealer_offers`, `roles`
- **Hozirgi holat:** "company type ∈ dealer/distributor" va "role scope = company/platform" uchun SQL CHECK imkonsizligi tan olingan, "service check" deyilgan, lekin qaysi modul/guard buni majburlashi va testi yo'q.
- **Talab:** har bir cross-table invariant uchun egasi (service yoki trigger) + test case.
- **2026-12-19 izohi:** `IDENTITY_SCHEMA_DELTA_PROPOSAL.md` (02.44-R1/R2/R3) guard egalarini nomlaydi:
  `CompanyMembersModule` kompaniya rollari uchun, `AdminModule` platform rollari uchun. R2 membership removal uchun
  `AdminModule.revokeCompanyScopedGrants` transaction handoff'ini va grant/re-grant retry qoidasini belgiladi. R3
  company-scoped grant oldidan membership `FOR SHARE` lock/recheck, named-index `23505` retry va chain-atomic
  refresh-token cleanup qoidasini qo‘shdi; `ON DELETE SET NULL` no-block da’vosi qaytarib olindi. Guardlar va
  protokollar hali implementatsiya qilinmagan va test qilinmagan; chain-wide cleanup locking implementation blocker;
  IR-13 ochiq qoladi.
- **Bloklaydigan bosqich:** Backend Foundation (guard) / Offers.

---

## 6. Module Ownership Audit

### 6.1 Ownership matrix (`docs/backend/MODULES.md`)

| Table | E'lon qilingan egasi | Muammo |
|---|---|---|
| `users` | UsersModule | — |
| `otp_codes`, `refresh_tokens`, `user_sessions` | AuthModule | TelegramModule ham `user_sessions` ga yozadi ("through AuthModule") — ruxsat etilgan, lekin yozuv yo'li kodda ko'rsatilishi kerak |
| `companies` | CompaniesModule | — |
| **`company_members`** | **CompaniesModule §3 + CompanyMembersModule §4** | **Ikki egasi** |
| **`company_branches`** | **CompaniesModule §3 + BranchesModule §5** | **Ikki egasi** |
| `user_roles` | CompaniesModule (read); `AdminModule` (write, Q-Identity-06) | Yozuvchi `AdminModule`, Q-Identity-06 (2026-12-14) bilan belgilangan |
| `user_permissions` | CompaniesModule (read); `AdminModule` (write, Q-Identity-06) | Yozuvchi `AdminModule`, Q-Identity-06 (2026-12-14) bilan belgilangan |
| `roles`, `permissions`, `role_permissions` | rol/permission katalogi va matritsa; yozuvchi hali belgilanmagan | **TD-01 ochiq** — yozuvchi ixtiro qilinmaydi |
| `stores` | StoresModule | — |
| `dealers`, `dealer_service_regions` | DealersModule | — |
| `products`, barcodes, images, translations, match requests | ProductsModule | `product_search_terms`, `search_synonyms` ro'yxatda yo'q (matnda "owns search service") |
| `dealer_offers`, `offer_regions` | OffersModule | — |
| **`dealer_offers.freshness`** | **OffersModule (jadval) + PricingModule §12 ("freshness on offers")** | **Cross-module yozuv** |
| `offer_price_history` | PricingModule | — |
| `promotions` | PromotionsModule | OffersModule `promotion_state` ni derivatsiya qiladi — chegara noaniq |
| `plans`, `subscriptions` | SubscriptionsModule | — |
| `subscription_payments` | PaymentsModule | — |
| `import_jobs`, `import_job_errors` | ImportsModule | — |
| **`export_jobs`** | **hech kim** | **Egasi yo'q** |
| `searches` | AnalyticsModule (read model) | Yozuvchi `recordSearch` — Analytics ichida, izchil |
| `audit_logs` | AuditModule | "called by all" — yozuv service orqali, izchil |

`SYSTEM_ARCHITECTURE.md` §6 esa boshqacha guruhlaydi: "Companies, members, branches → Companies" va "Offers + Pricing". Ya'ni **uchta hujjat uch xil egalik modelini** tasvirlaydi.

### 6.2 Topilmalar

#### IR-04 — Modul egaligi ziddiyati va egasiz jadvallar
- **Severity:** CRITICAL
- **Hujjat:** `backend/MODULES.md` §3, §4, §5, §8, §12, §17; `architecture/SYSTEM_ARCHITECTURE.md` §6
- **Hozirgi holat:** `company_members` va `company_branches` ikki modulda "Entities" sifatida sanalgan; CompaniesModule `addMember`/`addBranch` operatsiyalarini e'lon qiladi; `export_jobs` hech bir modulda yo'q; `product_search_terms`/`search_synonyms` Products entities ro'yxatida yo'q. `user_roles` va `user_permissions` yozuvchisi 2026-12-19 da `AdminModule` sifatida hujjatlashtirildi (Q-Identity-06); `roles`/`permissions` katalogi va `role_permissions` yozuvchisi TD-01 bo'yicha ochiq qoladi. 02.44-R2 membership removal va company-scoped grant revocation uchun `CompanyMembersModule` → `AdminModule` public revoke transaction handoff'ini belgilaydi; `CompanyMembersModule` `user_permissions` jadvaliga bevosita yozmaydi. IR-04 ning qolgan egalik bandlari ochiq.
- **Nega muhim:** modular monolitda "module owns its table" — asosiy qoida (ADR-002, NFR-015). Egalik aniq bo'lmasa repository chegarasi buziladi va keyin ajratish qimmat.
- **Talab:** bitta qaror: `company_members` → CompanyMembersModule, `company_branches` → BranchesModule, CompaniesModule faqat o'qiydi; `export_jobs` → ImportsModule (yoki yangi Exports); search jadvallari → ProductsModule entities ro'yxatiga.
- **Bloklaydigan bosqich:** Backend Foundation (module skeleton).

---

## 7. Module Dependency Audit

### 7.1 Circular dependency'lar (MODULES.md dagi `Dependencies` satrlaridan)

| # | Juftlik | Dalil (satr) | Haqiqiy cycle? | Tavsiya |
|---|---|---|---|---|
| 1 | Auth ↔ Telegram | §1 (20) / §26 (310) | **Ha** — import darajasida | `TelegramVerifier` ni `common/` yoki shared contract'ga chiqarish; Telegram → Auth faqat bitta yo'nalishda |
| 2 | Telegram ↔ Notifications | §18 (218) / §26 (310) | **Ha** | Telegram xabar yuborish uchun `NotificationService` interfeysini ishlatadi, Notifications Telegram'ni to'g'ridan-to'g'ri import qilmaydi |
| 3 | Products ↔ Brands | §8 (102) / §10 (125) | **Ha** | Brands merge **event** orqali (`brand.merged`), Products faqat o'qiydi |
| 4 | Products ↔ Imports | §8 (102) / §17 (207) | **Ha** | Imports → Products (match servisi); Products Imports'ni import qilmasin |
| 5 | Offers ↔ Pricing | §11 (136) / §12 (151) | **Ha** | Pricing `recordChange`/`recomputeFreshness` ni Offers service interfeysi orqali; Offers Pricing'ni import qilmaydi |
| 6 | Offers ↔ Promotions | §11 (136) / §13 (163) | **Ha** | `promotion_state` event bilan yangilanadi (`promotion.created/expired`); Offers Promotions'ni import qilmaydi |
| 7 | Contacts ↔ Analytics | §16 (196) / §23 (276) | **Ha** | Analytics raw event'lardan o'qiydi; Contacts Analytics'ni chaqirmaydi |
| 8 | Subscriptions ↔ Payments | §19 (229) / §20 (243) | **Ha** | Payments → Subscriptions; Subscriptions payment natijasini event bilan oladi |
| 9 | Companies ↔ CompanyMembers/Branches | §3 (44) vs §4 (55)/§5 (66) | **Potensial** — agar `addMember`/`addBranch` Companies ichida qolsa | Companies'dan bu operatsiyalarni olib tashlash |

`MODULES.md` oxiridagi mermaid grafik faqat "downstream" strelkalarni ko'rsatadi (`Auth --> Telegram`, `Telegram --> Users`) va **teskari strelkalarni yashirgan**; shuning uchun grafik "no cycles" degan taassurot beradi, satrlar esa buni rad etadi.

#### IR-05 — Circular dependency'lar ADR-002 ni buzadi
- **Severity:** HIGH
- **Hujjat:** `backend/MODULES.md` §1–§27; `decisions/ADR-002-MODULAR-MONOLITH.md` ("No circular imports — dependency-cruiser"); `requirements/NON_FUNCTIONAL_REQUIREMENTS.md` NFR-015
- **Hozirgi holat:** 8 juftlik ikki tomonlama dependency e'lon qilgan; mermaid grafigida ko'rsatilmagan.
- **Nega muhim:** NestJS `imports:` massivida bu haqiqiy runtime cycle (forwardRef hack) yoki dizaynni buzishga olib keladi; CI'dagi `depcruise` gate birinchi kundan yiqiladi.
- **Talab:** har bir juftlik uchun yo'nalishni tanlash: **event** (side effect) yoki **owned service interface** (sinxron o'qish). Yangi abstraction qatlami kiritish shart emas.
- **Bloklaydigan bosqich:** Backend Foundation.

### 7.2 Tavsiya etilgan dependency grafigi (mavjud modullar bilan)

```
Auth → Users
Auth → Telegram(verify, shared verifier)
Companies → Users, Geography
CompanyMembers → Companies, Users, Notifications
Branches → Companies, Geography
Stores → Companies, Geography
Dealers → Companies, Geography, Notifications, Audit
Catalog(Products) → Categories, Brands, Audit        (Imports YO'Q)
Offers → Products, Companies, Geography, Pricing(*)
Pricing → Offers(read via interface), SystemSettings
Promotions → Offers(interface), Products, Geography, Notifications
Imports → Products(interface), Offers(interface), Pricing, Storage
Contacts → Offers(interface), Companies
Analytics → read models (searches, contacts, favorites)
Subscriptions → Companies, SystemSettings
Payments → Subscriptions(interface), Audit
Notifications → Users, Telegram(outbound)
Telegram → Auth(session creation via interface), Users
Admin → admin-facing modules (orch.)
Audit → (chaqiriladi)
```
`(*)` Offers Pricing'ni **event** orqali chaqiradi (`offer.price_changed`), Pricing Offers jadvalini bevosita yozmaydi.

---

## 8. API Contract Readiness

Umumiy baho: **kontraktlar to'liq va izchil, birinchi implementatsiya qilinadigan modullarda 4 ta aniq blocker bor.**

#### IR-06 — Product DTO'lari olib tashlangan unit modelini ishlatadi
- **Severity:** HIGH
- **Hujjat:** `api/DEALER_ENDPOINTS.md` §4; `api/ADMIN_ENDPOINTS.md` §3
- **Hozirgi holat:** `POST /dealer/product-requests` body: `{proposedName, brandId, barcode, volumeValue, volumeUnit, unit, packagingType}`; `POST /admin/products` body: `{..., volumeValue, volumeUnit, unit, unitsPerBox, ...}`. Bu maydonlar AR-04 bo'yicha **o'chirilgan** (`products.unit`, `volume_*`, `units_per_box`); yangi model `dimension`, `base_unit`, `base_quantity`.
- **Nega muhim:** DTO'dan schema'ga map qilib bo'lmaydi; moderator/dealer birinchi ekranlari noto'g'ri kontrakt ustida quriladi.
- **Talab:** ikkala endpoint DTO'sini `dimension`/`baseUnit`/`baseQuantity` ga o'tkazish.
- **Bloklaydigan bosqich:** Catalog/Products implementation.

#### IR-07 — Branch CRUD API yo'q
- **Severity:** HIGH
- **Hujjat:** `api/API_OVERVIEW.md` §3; `api/DEALER_ENDPOINTS.md` (barcha bo'limlar); `requirements/FUNCTIONAL_REQUIREMENTS.md` FR-015
- **Hozirgi holat:** FR-015 "kompaniyaning bir nechta filiali bo'lishi mumkin" talab qiladi; `dealer_offers.branchId` mavjud; ammo `GET/POST/PATCH /dealer/branches` hech qayerda yo'q. `SCREEN_INVENTORY.md`da ham filial ekrani yo'q.
- **Nega muhim:** D-09 (hybrid) tanlansa, filial yaratishning yagona yo'li bo'lmasa `branchId` hech qachon ishlatilmaydi yoki qo'lda DB orqali kiritiladi.
- **Talab:** BranchesModule uchun kontrakt (FR-015) yoki D-09 Variant A qabul qilinishi (u holda branch maydoni olib tashlanadi).
- **Bloklaydigan bosqich:** Offers (branch scope).

#### IR-12 — Promotions kontrakti va sxemasi mos emas
- **Severity:** MEDIUM
- **Hujjat:** `api/DEALER_ENDPOINTS.md` §5; `database/DATABASE_DESIGN.md` `promotions`; `backend/BUSINESS_LOGIC.md` §11
- **Hozirgi holat:** API `regionId` qabul qiladi va biznes qoidasi regionni tekshiradi, lekin `promotions` jadvalida `region_id` ustuni yo'q; `offer_id` `[PROPOSED]` deb belgilangan (AR-18 hal qilinmagan); `promotion_state` "derived" deyilgan, derivatsiya qoidasi/trigger yo'q.
- **Talab:** `promotions.region_id` (yoki promotion-region jadvali) + `offer_id` qarori + `promotion_state` yangilanish mexanizmi.
- **Bloklaydigan bosqich:** Promotions module.

#### IR-15 — Kontrakt nomuvofiqliklari
- **Severity:** LOW/MEDIUM
- **Hujjat:** `api/API_OVERVIEW.md` §5; `requirements/NON_FUNCTIONAL_REQUIREMENTS.md` NFR-003; `architecture/DATA_FLOW.md` §1, §7; `ui-ux/SCREEN_INVENTORY.md` S-09/S-10
- **Hozirgi holat:** (a) pagination response `data`+`meta` (API) vs `items` (NFR-003); (b) `POST /companies` va `/companies/me` faqat UI/DATA_FLOW'da, API hujjatida yo'q; (c) DATA_FLOW `/auth/register`, `/auth/verify-otp`, `POST /subscriptions` ishlatadi, API esa `/auth/register/start|verify|complete`, `/dealer/subscription`; (d) `GET /offers?dealerId=`, `POST /contact-events {dealerId}` — tenancy `company_id` bo'lsa ham eski nom.
- **Talab:** bitta endpoint nomenklaturasi; company registration kontraktini yozish (aks holda store/dealer onboarding implementatsiya qilinmaydi).
- **Bloklaydigan bosqich:** Auth + Companies.

**Qolgan API jihatlar:** versioning `/api/v1` ✅, error envelope ✅, DTO validation qoidalari ✅, rate limit policy tasdiqlangan (`ODR-R04`, 2026-12-13), enforcement yo'q ⚠️, OpenAPI generatsiyasi ✅, idempotency `[PROPOSED]` ⚠️.

---

## 9. Security & Multi-Tenancy Readiness

| # | Talab | Holat | Severity | Asos |
|---|---|---|---|---|
| 1 | Authentication flow | **Ready** — OTP, JWT, refresh rotation, reuse detection | — | `AUTHENTICATION` §1–§5 |
| 2 | Company membership validation | **Ready** — `X-Company-Id` selector normasi | — | `AUTHORIZATION` §3 |
| 3 | Role/permission enforcement | **Ready** — 30 permission, deny-default, `user_permissions` | — | `USER_ROLES_AND_PERMISSIONS` §2/§3 |
| 4 | Tenant data isolation | **Ready** — repository `companyId` + 404 | — | `AUTHORIZATION` §6 |
| 5 | Cross-tenant access (IDOR) | **Specified, not tested** | **High** | `SECURITY_REVIEW`, RM-19 Open |
| 6 | Platform admin vs company admin | **Ready** — `scope` + reserved permissions | — | `DATABASE_RULES` §7 |
| 7 | Audit logging | **Ready** — redaction list, INSERT-only role | Medium (redaction ro'yxati testi yo'q) | `SECURITY_ARCHITECTURE` §9 |
| 8 | Rate limiting | **Specified, not implemented** — 429 error envelope tayyor; kodda limiter, guard yoki edge qoidasi yo'q; limit qiymatlari tasdiqlangan (`ODR-R04`, 2026-12-13) lekin qo'llanmaydi; trusted proxy va deployment shartlari hal qilinmagan; multi-instance production'dan oldin distributed limiting hal qilinishi shart (`ODR-A01`) | **High** (auth abuse), Medium (catalog) | `SECURITY_ARCHITECTURE` §8; `API_CONVENTIONS` §9 |
| 9 | Session/token lifecycle | **Ready**, **bitta ziddiyat** | **High (IR-10)** | `AUTH_ENDPOINTS` §4 vs `AUTHENTICATION` §6.6 |
| 10 | File upload security | **Ready** — magic-byte, allowlist, formula-injection | — | `SECURITY_ARCHITECTURE` §5 |

> **Rate limiting izohi (Task 02.28/02.30, 2026-12-13):** 429 javob qobig'i implementatsiya qilingan, lekin bu limiter ishlayotganini anglatmaydi. Limit qiymatlari va failure policy owner tomonidan tasdiqlangan (`ODR-R01`…`ODR-R07`, 2026-12-13), ammo runtime'da qo'llanmaydi va `Retry-After` yuborilmaydi. Bu holat backend foundation ishlarini umumiy NO-GO qilmaydi: rate limiting auth/first public endpoint va multi-instance production gate'larida alohida shart sifatida yopiladi. Ochiq savollar `RATE_LIMITING_OWNER_DECISION_PROPOSAL.md` da — u proposal, qaror emas.

#### IR-10 — Telegram unlink qoidasi ikki xil
- **Severity:** HIGH
- **Hujjat:** `api/AUTH_ENDPOINTS.md` §4 (`DELETE /users/me/telegram/link`); `backend/AUTHENTICATION.md` §6 qoida 6; `architecture/SECURITY_ARCHITECTURE.md` §2
- **Hozirgi holat:** endpoint hujjati "sessions from Mini App remain valid until expiry `[PROPOSED]`" deydi; autentifikatsiya va xavfsizlik hujjatlari "unlink revokes all `auth_method='telegram'` sessions" deydi. Bu AR-06 tuzatishining qoldig'i.
- **Nega muhim:** noto'g'ri variant tanlansa, Telegram akkauntidan uzilgan sessiya 30 kungacha yashaydi — account takeover oynasi.
- **Talab:** AUTH_ENDPOINTS'ni revoke varianti bilan tuzatish (yoki ataylab qoldirilsa, ADR bilan asoslash).
- **Bloklaydigan bosqich:** Auth/Telegram implementation.

#### IR-11 — Admin plan o'zgartirish billing state machine'ni chetlab o'tadi
- **Severity:** HIGH
- **Hujjat:** `api/ADMIN_ENDPOINTS.md` §2 (`PATCH /admin/dealers/:id/plan`); `database/DATABASE_RULES.md` §11; `backend/BUSINESS_LOGIC.md` §10
- **Hozirgi holat:** qoida "faqat verified payment subscription'ni `active` qiladi, bitta tirik subscription" deydi; admin endpoint `planId` oladi, audit yozadi, limit qo'llaydi — lekin `subscription`/`payment` yaratilishi, mavjud obuna bilan munosabati, period hisobi tasvirlanmagan.
- **Nega muhim:** bir kompaniyada ikki xil "plan" manbai paydo bo'ladi; one-live index buziladi yoki admin amali Payment'ni chetlab o'tadi (audit va revenue hisoboti buziladi).
- **Talab:** admin plan o'zgartirish ham `pending_activation → active` yo'lidan (yoki `subscription_payments.provider='manual'` bilan) o'tishi; yoki alohida "plan override" maydoni sifatida rasmiylashtirilishi.
- **Bloklaydigan bosqich:** Subscriptions/Payments.

---

## 10. Infrastructure Readiness

| Savol | Javob | Dalil |
|---|---|---|
| Development environment uchun ma'lumot yetarlimi? | **Ha** — approved minimal layout `ODR-A02`: only `postgres` in Docker, API/Web on host; Compose file not created | `DOCKER.md` §1–§2, §5–§6; `ENVIRONMENT_VARIABLES.md` §5–§6 |
| PostgreSQL configuration | **Documented**: PostgreSQL 18; `postgres:18.7-trixie` (TD-09); loopback port, named volume, healthcheck, restart (TD-12); shadow DB via init SQL, not used until migration permission (TD-14) | `DOCKER.md` §2, `ENVIRONMENT_VARIABLES.md` §1/§5 |
| Redis/BullMQ configuration | **Deferred**; not an initial dependency. Add only after workload decision | `ADR-001`, `DOCKER.md`, `ENVIRONMENT_VARIABLES.md` |
| Env var ro'yxati | **Ha**, 60+ kalit, 3 muhit qoidasi | `ENVIRONMENT_VARIABLES.md` §1–§3 |
| Docker Compose local dev | **Ha** | `DOCKER.md` §2 |
| Health check | **Ha** — liveness va readiness alohida. Core readiness faqat database mavjudligiga bog'liq; Redis keyinchalik tanlansa qo'shiladi (O-1 approved deferral). S3-compatible storage — alohida capability/dependency signal: storage ishlamasa core catalog/search/offer-comparison readiness buzilmaydi, upload `DEPENDENCY_UNAVAILABLE` qaytaradi. O-3 open; production storage vendor tanlanmagan | DEPLOYMENT.md §6; MONITORING.md §6 |
| Logging/error monitoring | **Ha** — pino JSON, Sentry, redaction | `MONITORING.md` §3/§4 |
| Backup/recovery | **Ha**, lekin RPO/RTO `[ASSUMPTION]` (Q-09) | `BACKUP_AND_RECOVERY.md` §1 |
| CI quality gate'lar | **Ha** — 10 blocking gate | `CI_CD.md` §2, `QUALITY_GATES.md` §1 |

**Development-environment decision (2026-12-18):** `ODR-A02` records only PostgreSQL in Docker and API/Web on the
Ubuntu host. TD-09 records the image tag; TD-12…TD-14 record container controls, credential/env rules and the shadow
DB bootstrap gate. No `docker-compose.yml`, init SQL, Docker container or `.env` was created. Stage 2 implementation
remains outstanding. These decisions do not change any verdict or Database Freeze status.

**Infra to'siqlari (kichik):**

- **IR-19 (LOW, documentation status updated):** target paths and decisions are now documented as `apps/api`,
  `apps/web`, `packages/shared`, `packages/config`, pnpm 12 Workspace and PostgreSQL 18. No workspace or package
  files were created, so repository bootstrap remains outstanding. `SHADOW_DATABASE_URL` and the separate shadow
  DB requirement are documented, not implemented.
- **IR-17 (MEDIUM):** seed ma'lumot spetsifikatsiyasi yo'q — `DOCKER.md` §5 "regions, districts, categories, brands, plans" deydi, `system_settings` defaultlari bor, ammo Free plan limitlari Q-08 da ochiq, ya'ni `plans` seed'i yozilmaydi.
- Prisma schema/custom SQL ownership and generation workflow are documented as a selected policy, but remain subject
  to ADR closure and implementation. Existing database findings (IR-01 etc.) are not thereby resolved.

---

## 11. Implementation Dependency Order

Har bir bosqich faqat oldingisi bergan narsaga tayanadi.

### 0. Repo va monorepo foundation
- **Dependencies:** yo'q
- **Prerequisites:** Technical Lead selections await ADR closure; IR-19 bootstrap remains open
- **Proposed deliverables:** pnpm 12 Workspace with `apps/api`, `apps/web`, `packages/shared` (framework-independent
  contracts/types/utilities) and `packages/config` (shared tooling configuration), lint/format/tsconfig and CI skeleton
- **Acceptance:** tanlangan package manager bilan build va lint buyruqlari bo'sh repo'da o'tadi; CI birinchi PR'da ishlaydi
- **Blockers:** ADR-001

### 1. Backend application foundation
- **Dependencies:** 0
- **Prerequisites:** IR-04 (egalik), IR-05 (dependency yo'nalishlari)
- **Deliverables:** `app.module.ts`, config validatsiyasi, error filter, `requestId`, health/ready, logger, PrismaService (ulanishsiz)
- **Acceptance:** `/api/v1/health` va `/health/ready`; xato formati `ERROR_HANDLING` §1 ga mos; depcruise 0 cycle
- **Blockers:** IR-04, IR-05 (module skeleti uchun)

### 2. PostgreSQL development environment
- **Dependencies:** 0
- **Prerequisites:** yo'q
- **Deliverables:** `docker-compose.yml` with only the `postgres` service; PostgreSQL 18 (`postgres:18.7-trixie`, TD-09); `.env.example` with container-only keys; init SQL that creates `xdealer_shadow`; the local env contract from TD-12…TD-14. Extension migration strategy remains with the later migration stage.
- **Acceptance:** Compose config is valid; only `127.0.0.1:5432` is published; healthcheck uses `pg_isready -U xdealer -d xdealer` with approved timing; restart policy is `unless-stopped`; `pgdata:/var/lib/postgresql` persists data; `xdealer_shadow` exists and is distinct; the shadow database is not used until Prisma migration permission; extension creation remains reproducible from migration history at the migration stage.
- **Status (2026-12-18):** documentation only. No `docker-compose.yml`, init SQL, Docker container or `.env` was created.
- **Blockers:** yo'q

### 3. Prisma configuration
- **Dependencies:** 0, 1
- **Prerequisites:** ADR-001, IR-01 (raw SQL chegarasi), IR-19 (shadow DB)
- **Selected policy / prerequisites:** NestJS 12 ESM, Node.js 24.15+ tooling floor (exact patch pinned at bootstrap),
  API-owned `apps/api/prisma` schema/migrations/client output with the config at `apps/api/prisma.config.ts`,
  `@prisma/adapter-pg`, datasource URL via Prisma config, separate shadow DB, explicit client generation, Prisma
  Migrate with reviewed custom SQL. Partial-index
  predicates need selected-patch verification; not all partial indexes require SQL. Existing DB blockers remain.
- **Deliverables:** `schema.prisma` skeleti, `prisma migrate` skriptlari, extension/enum strategiyasi va tanlangan custom SQL chegarasi
- **Acceptance:** migration va generation workflow'i hujjatlashtiriladi; Prisma CLI local/pinned ishlatiladi; `migrate diff` CI'da o'tadi
- **Blockers:** ADR-001, IR-01

### 4. Database schema va initial migration
- **Dependencies:** 3, qarorlar D-01…D-03, D-07, D-08, D-09…D-11
- **Prerequisites:** IR-03, IR-08, IR-09, IR-13
- **Deliverables:** identity → tenancy → catalog → offers → billing jadvallari; supported schema features in PSL,
  unsupported constraints/indexes/extensions in reviewed SQL migrations
- **Acceptance:** `DATABASE_RULES` §13/§15 bo'yicha migratsiya; 2 filial bir mahsulotga offer qo'ya oladi; `dealer_offers` foreign branch rad etadi
- **Blockers:** D-09/D-10/D-11 tasdig'i yoki aniq vaqtinchalik default; IR-03/08/09
- **Izoh:** hozirda tasdiqlangan vaqtinchalik default yo'q. Vaqtinchalik default e'lon qilish vakolati hujjatlarda belgilanmagan (UNDEFINED); bu gate bunday vakolat yaratmaydi.

### 5. Authentication
- **Dependencies:** 4 (users, sessions), 1, 2
- **Prerequisites:** Q-04 (SMS provider) — faqat kanal; IR-10
- **Deliverables:** OTP start/verify/complete, JWT+refresh rotation, sessions
- **Acceptance:** refresh reuse 401; OTP limitlari; cookie flag'lari
- **Blockers:** Q-04 (SMS kaliti), IR-10 (Telegram keyingi bosqichda)

### 6. Authorization va multi-tenancy
- **Dependencies:** 5, `company_members`
- **Prerequisites:** IR-04 (membership egasi), IR-13
- **Deliverables:** guards, `@CurrentCompany`, permission resolution, 403/404 matritsasi
- **Acceptance:** `AUTHORIZATION` §9 dagi 10 test; IDOR suite
- **Blockers:** IR-04

### 7. Company va membership
- **Dependencies:** 6
- **Prerequisites:** IR-15 (`POST /companies` kontrakti)
- **Deliverables:** company create/update, members invite/role/remove, verification status
- **Acceptance:** ikki kompaniya izolyatsiyasi; owner himoyasi
- **Blockers:** IR-15

### 8. Branch management
- **Dependencies:** 7
- **Prerequisites:** **IR-07** (kontrakt), D-09 tasdig'i
- **Deliverables:** branch CRUD + `is_main` partial unique
- **Acceptance:** cross-company branch 404; `(id, company_id)` unique
- **Blockers:** IR-07

### 9. Product catalog
- **Dependencies:** 4, 7
- **Prerequisites:** **IR-03**, **IR-06**
- **Deliverables:** products/measurement model, translations, barcodes, match requests, admin create
- **Acceptance:** box 12×1.5L → 13 333.33 UZS/L; barcode unique; archive offerlarni saqlaydi
- **Blockers:** IR-03, IR-06

### 10. Dealer offers
- **Dependencies:** 8, 9
- **Prerequisites:** D-09/D-11, IR-08
- **Deliverables:** offer CRUD, regions subset, partial unique, availability, freshness snapshot
- **Acceptance:** 2 filial + 1 company-wide offer; `OFFER_DUPLICATE`; `OFFER_REGION_NOT_SERVED`
- **Blockers:** D-09/D-11 tasdig'i

### 11. Search va pricing resolution
- **Dependencies:** 9, 10
- **Prerequisites:** IR-03 (search ustunlari), IR-09 (synonyms), D-11/Q-15
- **Deliverables:** normalize(), FTS+trigram, resolver, lowest price + basis
- **Acceptance:** SR-01…SR-11; SR-10 benchmark o'lchanadi
- **Blockers:** D-11, IR-03

### 12. Telegram Mini App (optional/deferred)
- **Scope:** Not required for MVP; this stage is not an MVP prerequisite and has no delivery commitment.
- **Dependencies:** 5, 6
- **Prerequisites:** IR-10, Q-04 (agar requestContact)
- **Deliverables:** `/telegram/session`, webhook, link/unlink, replay cache
- **Acceptance:** replay rad etiladi; unlink sessiyalarni bekor qiladi; `initData` logga tushmaydi
- **Blockers:** IR-10

**Nega bu tartib:** har bir jadval `companies`/`users` ga FK qiladi (4 dan oldin 5–7 mumkin emas); offer normalizatsiyasi unit modeliga bog'liq (10 → 9); search offer visibility predicate'iga bog'liq (11 → 10); branch scope offer scope'idan oldin (8 → 10).

---

## 12. Final Readiness Matrix

**Matritsa o'qilishi:** "Blockers" ustuni faqat verdict bloklovchilarini sanaydi. Topilmaning birinchi migratsiyaga aloqasi (masalan §1 dagi D-09/D-10/D-11) uni avtomatik verdict bloklovchisi qilmaydi — bu ikki alohida narsa.

| Stage | GO / NO-GO | Blockers | Required Actions |
|---|---|---|---|
| **Architecture Freeze** | **NO-GO** | ADR-001…005 Proposed (ADR-001 partially owner-approved); IR-04; IR-05; D-09…D-11 | ADR remaining decisions, 11 D qarorlari, egalik va dependency masalalari |
| **Database Freeze** | **NO-GO** | IR-02, IR-03, IR-08, IR-09, IR-12, IR-13 | 6 ta tuzatish + D-09/D-10/D-11 tasdig'i |
| **Prisma Schema Implementation** | **CONDITIONAL GO** | IR-01 implementation/runtime verification; existing DB blockers | Identity/tenancy scope: **14 model + 1 enum** (`UserRole`, `RolePermission`, `UserPermission`, `AuditLog`, `AuditActorType`), 2026-12-19 owner scope approval bilan. Faqat identity/tenancy modeli bilan boshlash; documented schema/SQL policy'ni implementatsiya va runtime'da tekshirish; Database Freeze NO-GO qoladi |
| **Initial Database Migrations** | **NO-GO** | IR-03, IR-08, IR-09, D-10 | Database Freeze bajarilishi |
| **Backend Foundation** | **CONDITIONAL GO** | IR-04, IR-05 | Bootstrap/config/health/error envelope darhol; module skeleti egalik qaroridan keyin |

**Eslatma — IR-13:** IR-13 Database Freeze verdict bloklovchisi bo'lib qoladi. §11 da u 4- va 6-bosqichlarning prerequisite'i sifatida ham turadi; bu eslatma verdict bloklovchilari ro'yxatini o'zgartirmaydi va Backend Foundation bloklovchilari (IR-04, IR-05) o'zgarmaydi.

---

## 13. Top 5 Implementation Risks

| # | Risk | Nega eng katta | Bog'liq |
|---|---|---|---|
| 1 | **Offer/unit modelining keyin o'zgarishi** | `dealer_offers` + `offer_price_history` eng katta jadval; noto'g'ri normalizatsiya "eng arzon narx"ni buzadi va migratsiya tarixni qayta yozishni talab qiladi | IR-03, IR-08, D-09 |
| 2 | **Tenancy identity va modul egaligi** | `company_members`/`branches` egaligi noto'g'ri tanlansa cross-tenant guard noto'g'ri joyga o'rnatiladi → IDOR yoki katta refactor | IR-04, IR-05 |
| 3 | **Prisma schema ↔ raw SQL chegarasi** | Unsupported features/custom SQL must remain in migration history and synchronized; partial indexes may use Prisma 7 Preview if the selected predicate round-trips; DB findings remain | IR-01, IR-09 |
| 4 | **Billing state machine va admin plan yo'li** | Ikki manba paydo bo'lsa one-live index buziladi, revenue hisoboti noto'g'ri; keyin obuna tarixini tiklab bo'lmaydi | IR-11, D-02 |
| 5 | **Offer precedence (D-11) tasdiqlanmasdan kod yozilishi** | Resolver 5 joyda ishlatiladi (card, list, comparison, search, dealer count); qoida o'zgarsa hammasi qayta yoziladi | D-09, D-11, Q-15 |

---

## 14. Project Owner Decisions Required

| # | Qaror | Bloklaydi | Hujjatdagi tavsiya |
|---|---|---|---|
| 1 | ADR-001: record/close Technical Lead selections (NestJS 12, PostgreSQL 18, pnpm 12 Workspace, Vitest/Supertest/Testcontainers/Playwright, Prisma Migrate + reviewed SQL, Redis/BullMQ deferral) | Repo foundation; database schema policy | Node.js 24 LTS, Prisma and Prisma 7.x Stable owner-approved; the O-1 cache/queue deferral is owner-approved (`ODR-A01`); other selections are not owner-approved yet |
| 2 | ADR-002…ADR-005 tasdig'i (arxitektura freeze) | Architecture Freeze | — |
| 3 | **D-09 / Q-01** — filial narxi ixtiyoriymi? | Offers, schema | Variant C (hybrid) |
| 4 | **D-10 / Q-02** — MVP faqat UZS? | Schema CHECK, pricing | Variant A |
| 5 | **D-11 / Q-03** — umumiy vs filial offer ustunligi | Search resolver | "most specific eligible wins + fallback" |
| 6 | Q-15 — filial vs filial tie-break | Search testi | eng past normalized price → `last_price_updated_at` → `id` |
| 7 | Q-16 — `out_of_stock` ko'rinishi | Search/display | ko'rsatish + label |
| 8 | Q-04 — SMS provayder / `requestContact` | Auth implementation | SMS only |
| 9 | Q-08 — Free plan limitlari va trial | Seed (`plans`) | trial 14 kun + `{products:10, staff:1, import:false}` |
| 10 | Q-06/Q-09 — retention va RPO/RTO | Backup, deletion jobs | 24h/4h, `[ASSUMPTION]` |

Q-05, Q-07, Q-10…Q-14, Q-16 — implementatsiya davomida yopilishi mumkin.

---

## 15. Final GO / NO-GO Recommendation

**1. XDealer backend development'ni boshlashga tayyormi?**
**Shartli — ha.** Repo bootstrap, config, health, error envelope, CI va logging bugun boshlanishi mumkin. Modul skeleti va biznes modullari uchun IR-04/IR-05 yopilishi kerak.

**2. Database Freeze qilishga tayyormi?**
**Yo'q.** 6 ta hujjat teshigi (IR-03, IR-08, IR-09, IR-12, IR-13, IR-02) va D-09/D-10/D-11 tasdig'i kerak. Vaqtinchalik default e'lon qilish vakolati UNDEFINED; hozirda tasdiqlangan default yo'q.

**3. Prisma schema yozishni boshlash mumkinmi?**
**Shartli — ha, faqat identity/tenancy qismi.** Project Owner 2026-12-19 da scope'ni **14 model + 1 enum** ga
tasdiqladi: `users`, `user_sessions`, `refresh_tokens`, `roles`, `permissions`, `companies`, `company_members`,
`company_branches`, `stores`, `dealers` hamda `user_roles`, `role_permissions`, `user_permissions`, `audit_logs` va
`AuditActorType`. Shartlar: 02.44-R3 proposal hujjati bo'yicha schema delta qo'llanadi; Database Freeze va Initial
Migrations **NO-GO** bo'lib qoladi; token hash algorithm/encoding (M1), TD-01 katalog yozuvchisi, Q-Identity-05
distributor scope'i, audit role design (INSERT-only write role + SELECT-only read role) va Prisma 7 Preview predicate
support'i ochiq. Catalog/offer/billing modellari IR-03/08/09/12 yopilmaguncha yozilmasin; unsupported
constraint/index/extension SQL migration strategy amal qilishi kerak.

**4. Initial migrations yaratish mumkinmi?**
**Yo'q.** IR-03/08/09 tuzatilmaguncha birinchi migratsiya keyinchalik qayta yoziladi.

**5. Backend Foundation'ni boshlash mumkinmi?**
**Ha — shartli.** Bootstrap qatlami (0–2 bosqichlar) hech qanday ochiq qarorga bog'liq emas. Modul skeleti esa IR-04/IR-05 dan keyin.

**6. Hozir loyiha egasidan qanday qarorlar talab qilinadi?**
5 ta ADR tasdig'i (avvalo ADR-001), D-09/D-10/D-11 (=Q-01/02/03), Q-15, Q-16, Q-04, Q-08, Q-06/Q-09 — 14-bo'limdagi jadval bo'yicha.

### Agar bugun development boshlanganida eng katta refactoring/migratsiya xavfi

1. **Unit/offer modeli** — `products` measurement + `dealer_offers.pack_quantity`/`min_order_qty` noto'g'ri muzlatilsa, `offer_price_history` bilan birga qayta yozish.
2. **Tenancy/egalik** — `company_members`/`branches` ikki modulda qolsa, guard va repository chegaralari keyin ko'chiriladi.
3. **Prisma chegarasi** — partial unique/CHECK keyin qo'shilsa, `CONCURRENTLY` + `NOT VALID` validatsiya bilan jonli jadvalga migratsiya.
4. **Billing** — admin plan yo'li bilan ikkinchi "haqiqat manbai" paydo bo'lsa, obunalar tarixini tiklab bo'lmaydi.
5. **Search ustunlari** — `search_vector` keyin qo'shilsa, 50k+ mahsulotda to'liq reindex va indeks qayta qurish.

---

## Appendix A — Oxirgi audit (2026-12-04) natijalarining qisqa tahlili

Bu bo'lim shu chatda berilgan audit xulosasini takrorlaydi; asosiy manba — `REVIEW_REPORT.md`, `REMEDIATION_PLAN.md`, `REVIEW_CHANGELOG.md`, `ARCHITECTURE_DECISIONS.md`, `OPEN_QUESTIONS.md`.

### A.1 Umumiy ko'rsatkichlar

| Ko'rsatkich | Qiymat |
|---|---|
| Topilmalar | **26 ta** (AR-01 … AR-26) |
| Kritik | 4 |
| Yuqori (High) | 8 |
| O'rta (Medium) | 11 (hisobot sarlavhasida "8" yozilgan — jadval bilan mos emas) |
| Past (Low) | 3 |
| Hujjat bosqichidagi tuzatishlar | RM-01 … RM-13 — **hammasi Done** |
| Kod bosqichidagi ishlar | RM-17…RM-25 — asosan **Open** |
| Ochiq savollar | 16 ta (Q-01…Q-16), shundan **3 tasi bloklovchi** |
| Verdikt | **"Conditionally ready"** — P0 qarorlar tasdiqlansa, sxema yozish mumkin |

Asosiy xulosa: muammo **hujjat yetishmasligida emas, hujjatlar orasidagi qarama-qarshilikda**. Ular hozir arzon, migratsiyadan keyin qimmat.

### A.2 To'rtta kritik topilma

1. **AR-01 — Offer unikalligi filial narxini yo'q qiladi.** `UNIQUE (dealer_id, product_id, price_type)` tufayli bitta distribyutorning ikki filiali bir mahsulotga narx qo'ya olmaydi — holbuki TZ §14.4 buni aniq ruxsat beradi. Yechim: ikki qismli (partial) unique index + `branch_id` uchun composite FK.
2. **AR-02 — `dealer_id` ikki xil jadvalga ishora qiladi.** Ba'zi joyda `companies(id)`, ER diagrammada `dealers(id)`; `dealers.status` ustuni umuman yo'q, lekin qoida unga tayanadi. Yechim: **tenancy ildizi — `companies`**, `dealers` esa 1:1 profil.
3. **AR-03 — Obuna hayot sikli aniqlanmagan.** `pending_payment` uchta hujjatda obuna statusi sifatida ishlatiladi, lekin enumda bunday qiymat yo'q; ikki marta sotib olishni to'sadigan constraint yo'q. Yechim: ikki alohida state machine + `pending_activation` + bitta tirik obuna indexi.
4. **AR-04 — O'lchov modeli noto'g'ri.** `units_per_box` "12 × 1.5 L quti"ni ifodalay olmaydi; kg va litr bir "mass/volume" guruhiga qo'shilgan; yaxlitlash qoidasi yo'q. Ya'ni **"eng arzon narx" noto'g'ri chiqishi mumkin**.

### A.3 Eng xavfli risklar

- **Cross-tenant ma'lumot sizib chiqishi** — `X-Company-Id` uchta hujjatda uch xil talqin qilingan (AR-05); to'g'ridan-to'g'ri IDOR xavfi.
- **Telegram orqali account takeover** — `initData` replay himoyasi, uzishda sessiyani bekor qilish yozilmagan (AR-06).
- **Qidiruv ishlamasligi** — kirill/lotin, sinonim, typo uchun jadval ham, o'lchanadigan mezon ham yo'q; "300–500 ms" hech qachon o'lchanmagan (AR-07, AR-18).
- **Moliyaviy/analitik tarix yo'qolishi** — global soft-delete append-only jadvallarga ham qo'llangan (AR-12).

### A.4 Nima yaxshi qilingan

Hujjatlar bazasi kod yozishdan oldingi loyiha uchun juda to'liq: talablar TZ ga traceable, "mahsulot ≠ offer" modeli hamma joyda saqlangan, MVP chegaralari aniq, 27 modulli modular monolit va PostgreSQL-asosli qidiruv to'g'ri tanlov. Audit metodikasi ham kuchli — har bir qoida uchun "buni qaysi constraint/test majburlaydi?" deb so'ralgan.

### A.5 Hozirgi holat

Hujjat bosqichidagi P0 (RM-01…RM-13) **bajarilgan**, ya'ni sxemadagi ziddiyatlar matnda tuzatilgan. Lekin: 3 ta biznes qarori (D-09/D-10/D-11) tasdiqlanmagan; IDOR/Telegram/benchmark testlari kod yo'qligi sababli yozilmagan. Amaliy xulosa: **avval D-09/D-10/D-11 ni tasdiqlang**, keyin RM-01→RM-05 tartibida Prisma sxemasini yozish mumkin.

---

## 16. Documentation correction status (2026-12-08)

### Current status note

This section supersedes stale statements in §§1, 4, 5, 6, 8, and Appendix A about quantity normalization, nullable
uniqueness, and transaction enforcement. Those earlier audit notes are retained as historical findings, not current
implementation claims. In particular, §6.1's ownership matrix and §8's API examples are historical snapshots, not current
module ownership or API definitions. `D-03` remains Proposed.

- **IR-08:** the current proposed contract is in `database/DATABASE_RULES.md` §§1–2 and `backend/BUSINESS_LOGIC.md` §2.
  `offer_minor_quantity` is not a field; `piece` uses product `base_quantity`; box `pack_quantity` is total base units.
  Established quantity precision is 12,3 for base, pack and minimum-order quantities. Promotion quantity precision,
  basis and unit remain unresolved. Minimum-order unit semantics also remain unresolved. No runtime verification is claimed.
- **IR-09:** `DATABASE_RULES.md` §13.1 is the nullable uniqueness catalog, specified only, not implemented. The
  multiplicity of `import_job_errors.column_name IS NULL` remains unresolved. Any old text saying an index is
  “implemented” is superseded by the catalog and must not be read as implementation evidence.
- **IR-13:** proposed READ COMMITTED lock/transaction protocols are in `DATABASE_RULES.md` §13; no protocol has been
  implemented or concurrency-tested. CompanyMembersModule and BranchesModule own their tables; DealersModule owns
  dealer service-region assignments while GeographyModule owns geographic reference tables; PricingModule owns
  `offer_price_history`; OffersModule owns `dealer_offers` and its projection. `user_roles` and `user_permissions`
  writers are assigned to `AdminModule` by Q-Identity-06 (2026-12-14; documented 2026-12-19); the role/permission
  catalog and `role_permissions` writer remains TD-01 open. 02.44-R1/R2/R3 names guard owners for `Role.scope`
  (`CompanyMembersModule`, `AdminModule`) and documents membership locking on company-scoped grants, the
  membership-removal transaction handoff, named-index `23505` retry and chain-atomic refresh-token cleanup. None is
  implemented or tested; chain-wide cleanup locking is an implementation blocker until verified. IR-13 stays open. Provider
  event receipts and application idempotency receipts are not modeled or implemented.
- **Promotions:** Model A (offer-level) is a recommended MVP proposal and Model B (product-level) remains an
  alternative. Target, minimum quantity unit/eligibility, region cardinality, `new_product` semantics, and invalidation
  on offer changes require owner decisions. No business scope was changed.
- **Gate:** Database Freeze remains **NO-GO**. No schema, migration, Prisma behavior, database behavior, or integration
  behavior was verified by these documentation edits.
- Older §5.3 Prisma/index comparisons and §6/§8 module/API findings are retained as audit history, not implementation
  evidence. Prisma partial-index behavior remains unverified.

## Appendix B — Tekshiruv chegaralari

- Tahlil faqat hujjatlar bo'yicha: hech qanday kod, test, benchmark yoki migratsiya ishga tushirilmagan (ular mavjud emas).
- O'sha paytdagi auditda `git status` toza deb qayd etilgan; bu joriy correction turn'dagi Git holati haqida xulosa emas.
- Hujjatlar o'zaro matn darajasida solishtirildi; semantik to'liqlik isbotlanmagan.
- Search latency, IDOR va replay testlari — **o'lchanmagan/reja darajasida**, "Pass" deb ko'rsatilmagan.

