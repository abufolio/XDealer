# XDealer — Loyiha tahlili hisoboti

> Fayl: `hisobot.md` (loyiha ildiz papkasida; `docs/` dan tashqarida)
> Sana: 2026-12-19 (oldingi versiya: 2026-12-13); oxirgi yangilanish: 2026-12-19, Task 02.44-R3 — Identity
> schema delta proposal R3: company-scoped grant membership lock, named-index `23505` retry, chain-atomic
> refresh-token cleanup va hujjat sinxronizatsiyasi; Owner scope’i 14 model + 1 enum bo‘lib qoldi
> (documentation-only); schema, kod va migration o‘zgarmadi.
> Tarixiy qaydlar o‘z holida saqlandi.
> Tahlil manbasi: `docs/` hujjat to‘plami (75 ta markdown), `XDealer_Texnik_Topshiriq_TZ.pdf` (23 sahifa),
> `git` tarixi (7 ta commit), amaldagi kod (`apps/`, `packages/`, `scripts/`), 2026-12-04 arxitektura review
> va Owner Decision Register. 2026-12-13 da `build`, `typecheck`, `lint`, `test`, boundary check’lar qayta ishga tushirildi.

---

## 1. Ijro xulosasi

**XDealer** — O‘zbekistonda (ilk region: Namangan) FMCG tovarlari uchun B2B katalog platformasi. Do‘konlar
dilerlar bilan bir katalogda birlashadi: store mahsulotni qidiradi, dilerlarning narxlarini taqqoslaydi,
hudud bo‘yicha filtrlab, telefon/Telegram orqali to‘g‘ridan-to‘g‘ri bog‘lanadi. MVP’da buyurtma/to‘lov,
yetkazib berish, ombor, nasiya, diler-diler savdosi **yo‘q**; diler obunalari va manual to‘lov tasdiqi
MVP’da bor.

Loyiha avval **documentation-first** edi. Endi **birinchi kod bosqichi (Stage 1 — Backend Foundation) tugagan**:
pnpm monorepo, NestJS API skeleti, config validatsiyasi, structured logging, request id, yagona error
envelope, health/readiness endpointlari, dependency boundary qoidalari va CI workflow mavjud.

Holat bir qatorda: **arxitektura hujjatlari tayyor, backend poydevori ishlaydi, biznes modullari va DB
implementatsiyasi hali boshlanmagan.**

Arxitektura review (2026-12-04): 4 critical, 8 high, 11 medium, 3 low topilma. Critical topilmalar hujjat
darajasida yopilgan. Umumiy verdict: **conditionally ready**.

Owner Decision Register (2026-12-08; O-1 yangilanishi 2026-12-12; error contract va rate limiting yangilanishi 2026-12-13; Identity & Tenancy yangilanishi 2026-12-14):
**Database Freeze — NO-GO**. 54 ta owner qaror kartasi (57 ta ID) va 19 ta texnik qaror (D-04…D-08, TD-01…TD-14).
Tasdiqlangan owner qarorlari: O-1 (`ODR-A01`) — MVP bootstrap uchun cache/queue backend tanlanmaydi — HTTP
error contract qarorlari `ODR-E01`…`ODR-E08` (2026-12-13), rate limiting qarorlari `ODR-R01`…`ODR-R07` (2026-12-13)
va Identity & Tenancy qarorlari `Q-Identity-01`…`Q-Identity-04`, `Q-Identity-06`…`Q-Identity-09` (2026-12-14).
`Q-Identity-05` shartli: Dealer STIR scope’i tasdiqlangan, distribyutor scope’i ochiq. `ODR-E01`…`ODR-E07` runtime’da amalga oshirilgan
(02.18), `ODR-E08` nested object va nested array uchun test-only DTO fixture bilan isbotlangan (02.19), hujjatlar
mos (02.16, 02.17, 02.20). Production’da nested DTO hali yo‘q, shuning uchun production integratsiyasi ochiq.

---

## 2. Loyiha identifikatsiyasi

| Maydon | Qiymat |
|---|---|
| Mahsulot | XDealer |
| Turi | B2B FMCG katalog platformasi `[FROM_TZ]` |
| Bozor | O‘zbekiston `[FROM_TZ]` |
| Ishga tushirish regioni | Namangan viloyati `[FROM_TZ]` |
| Asosiy foydalanuvchilar | Oziq-ovqat do‘konlari, minimarketlar, chakana savdo nuqtalari `[FROM_TZ]` |
| Biznes model | Katalog + diler bilan to‘g‘ridan-to‘g‘ri aloqa; diler obunalari va reklama `[FROM_TZ]` |
| Tillar | O‘zbek (Latin), Rus; keyinchalik Ingliz `[FROM_TZ]` |
| Platformalar | Responsive web: Store, Dealer, Admin + bitta REST API `[FROM_TZ]`; Telegram Mini App ixtiyoriy/kechiktirilgan |
| Texnik holat | Hujjatlar baseline v1.2 + arxitektura review + **Stage 1 backend kodi** (2026-12-13) |

Manba truth: `docs/XDealer_Texnik_Topshiriq_TZ.pdf` (23 sahifa, to‘liq o‘qilgan).

---

## 3. Markaziy model: Product ≠ Dealer Offer

```
Product:        Coca-Cola 1.5 L        (bitta kanonik mahsulot, bitta ID)
Dealer A offer: 12,000 UZS, min 1 box
Dealer B offer: 11,800 UZS, min 3 boxes
Dealer C offer: 12,200 UZS, min 1 box
```

- Bitta kanonik mahsulot katalogi; takroriy mahsulot yaratish oldini olinadi `[FROM_TZ §21.1]`.
- Diler takliflari alohida; har diler o‘z taklifini egallaydi `[FROM_TZ §21.2]`.
- Narx yangiligi nazorat qilinadi va ko‘rinadi `[FROM_TZ §21.3]`.
- Excel import majburiy `[FROM_TZ §21.4]`.
- Hudud bo‘yicha qidiruv `[FROM_TZ §21.5]`.

Asosiy arxitektura riski: agar bu uchta mexanizm zaiflashsa, platforma oddiy Telegram guruhidan farqlanmaydi.

---

## 4. Texnologiya steki va qaror statusi

**Owner-approved:** Prisma ORM; Prisma ORM 7.x Stable; Node.js 24 LTS.

**Technical Lead tanlagan, ADR closure kutilmoqda:** NestJS 12, PostgreSQL 18, pnpm 12 + Workspace,
Vitest, Supertest, Testcontainers (PostgreSQL 18), Playwright, Prisma Migrate (reviewed custom SQL).
Redis/BullMQ — O-1 bo‘yicha kechiktirilgan.

**Haqiqiy o‘rnatilgan versiyalar (2026-12-13, `pnpm-lock.yaml`):**

| Komponent | Versiya |
|---|---|
| Node.js (CI) | 24.24.0 |
| pnpm | 12.29.0 |
| TypeScript | 6.0.3 |
| NestJS (`common`, `core`, `platform-express`) | 12.6.3 |
| Next.js / React | 16.5.1 / 19.3.1 |
| class-validator / class-transformer | 0.15.1 / 0.5.1 |
| pino | 10.4.0 |
| helmet | 8.3.1 |
| vitest | 5.1.2 |
| eslint / typescript-eslint | 10.17.0 / 8.75.0 |
| dependency-cruiser | 18.9.1 |

ADR-001…ADR-005 — **Proposed**, owner tasdig‘i kutilmoqda.

---

## 5. Repo tuzilmasi (2026-12-13)

```
XDealer/
├── apps/
│   ├── api/          NestJS 12 API (23 ta .ts fayl, ~3000 satr)
│   │   ├── prisma/schema.prisma   434 satr, 10 model — DRAFT, validatsiya qilinmagan
│   │   └── src/{common,config,health,logging}/
│   └── web/          Next.js 16 shell (bitta sahifa)
├── packages/
│   ├── shared/       Umumiy kontraktlar (health DTO), 2 test
│   └── config/       eslint + tsconfig baseline’lari
├── scripts/          boundary, manifest va dependency qoidalari (4 skript)
├── docs/             75 ta markdown hujjat
├── .github/workflows/ci.yml   Verify job (7 qadam)
├── tsconfig*.json, eslint.config.mjs, .dependency-cruiser.cjs, .env.example
└── hisobot.md
```

Jami `apps/`, `packages/`, `scripts/` bo‘yicha 49 ta fayl (`node_modules`, `dist`, `.next` dan tashqari).

---

## 6. Implementatsiya holati — Stage 1 (Backend Foundation)

### 6.1 Ishga tushish zanjiri

`main.ts` → `loadConfig(process.env)` → `createAppLogger(config)` → `createApplication(config, logger)` →
`app.listen(config.port, config.host)`.

- Config **ilova yaratilishidan oldin** tekshiriladi. Noto‘g‘ri env portni bog‘lamaydi.
- Xato matni faqat o‘zgaruvchi nomi va qoidani aytadi, **qiymatni chiqarmaydi**.
- `HOST` — faqat IP literal (`node:net` `isIP`), default `127.0.0.1`. Hostname rad etiladi.

### 6.2 Ilova qatlamlari (`app.factory.ts`)

Tartib: **security headers → request id → CORS → routes → validation pipe → logging interceptor → exception filter**.

- Global prefix `api/v1`; `health/ready` prefix’dan tashqarida (`/health/ready`).
- Helmet: HSTS faqat production’da (localhost’da http uchun o‘chirilgan).
- CORS: aniq allowlist, `credentials: false`, `X-Request-ID` expose qilinadi.

### 6.3 Runtime endpointlar

| Endpoint | Status | Javob |
|---|---|---|
| `GET /api/v1/health` | 200 | `{ status: 'ok', service: 'xdealer-api' }` |
| `GET /health/ready` | 503 (hozir) | `{ status: 'not_ready', dependencies: { database: 'not_configured', storage: 'not_configured' } }` |

Readiness 503 — DB client hali yo‘qligi uchun. Bu **passthrough** javob: envelope’ga o‘ralmaydi, LB uchun
barqaror mashina kontrakti.

### 6.4 Error envelope

```json
{ "error": { "code": "VALIDATION_FAILED", "message": "Request validation failed.",
  "details": [{ "field": "price", "issue": "min" }],
  "requestId": "req_...", "timestamp": "2026-12-13T09:34:06.944Z" } }
```

- Tasdiqlangan error contract (`ODR-E01`…`ODR-E07`, 2026-12-13) 02.18 dan boshlab runtime’da; bu misol joriy
  javobni ko‘rsatadi. Nested DTO qoidasi (`ODR-E08`) test-only fixture bilan isbotlangan, production DTO hali yo‘q
  (§10).
- 500 har doim generic matn beradi; stack va asl message faqat server logiga ketadi.
- Validation `details` faqat `field` va `issue` (constraint nomi) — `target`, `value` va validator matni
  client’ga chiqmaydi.
- Log va response bir xil `requestId` ni ishlatadi; 4xx/5xx uchun bitta log qatori yoziladi.

### 6.5 Logging

pino JSON, stdout’ga bitta qator. Ikki qatlamli redaction: (1) sezgir kalit nomlari (`password`, `token`,
`authorization`, `cookie`, `otp`, `apiKey` …) butunlay `[REDACTED]`; (2) matn ichidagi Bearer token, JWT,
`user:password@` va `key=value` juftliklari tozalanadi. Query string hech qachon logga tushmaydi.

### 6.6 Sifat darvozalari

- `check:boundaries` — dependency-cruiser, 46 modul / 91 dependency, **0 violation**.
- `test:boundaries` — 12 + 11 salbiy test (qoida buzilishini ushlaydi).
- CI: `pnpm install --frozen-lockfile` → boundary check → salbiy testlar → build → typecheck → lint → test.
  Actionlar commit SHA bilan qulflangan, `permissions: contents: read`.

---

## 7. Bajarilgan tasklar (02.x seriyasi)

| Task | Mavzu | Natija |
|---|---|---|
| 02.1 – 02.5.2 | Monorepo, tsconfig/eslint baseline, config, logger, request id, error envelope, health, boundary qoidalari | Bajarilgan |
| 02.6 / 02.6.1 | Testlar va dependency qoidalarini mustahkamlash | Bajarilgan |
| 02.7 | CI workflow (`ci.yml`), actionlar SHA bilan qulflandi | Bajarilgan |
| 02.8 | Backend Foundation auditi | **CONDITIONAL GO** |
| 02.9 | `HOST` env validatsiyasi (`parseHost`, IP literal), 21 yangi test | **PASS** |
| 02.10 | Canonical health endpoint’lari (`/api/v1/health`, `/health/ready`), deployment/monitoring hujjatlari | **PASS** |
| 02.11 | `ENVIRONMENT_VARIABLES.md` ni runtime’ga moslashtirish, statuslar (Implemented/Reserved/Planned) | **PASS** |
| 02.12 | 4xx error contract auditi (9 holat, security probe) | **PASS WITH ISSUES** |
| 02.13 | Error contract uchun owner qaror paketi (D-1…D-8) | **PASS** — 8 masala owner uchrashuviga tayyorlandi |
| 02.14 | Error contract regressiya testlari (403/429/503) | **PASS** — api 131/131 test, typecheck 0, lint 0 (worktree, commit qilinmagan) |
| 02.15 | Repository holati va hujjat izchilligi auditi | CONSISTENT WITH EXPLANATION |
| 02.16 | `ODR-E01`…`ODR-E08` registerga kiritildi; `ERROR_HANDLING.md` va `API_CONVENTIONS.md` moslashtirildi | **PASS** — documentation alignment |
| 02.17 | `hisobot.md` ni error contract holatiga moslashtirish | **PASS** — documentation alignment |
| 02.18 | Error contract runtime implementatsiyasi (`ODR-E01`…`ODR-E07`) | **PASS** — api 149/149 test, shared 2/2, typecheck 0, lint 0, build 0, boundary 0 |
| 02.19 | Nested DTO validatsiyasi (`ODR-E08`) — nested object va array, test-only fixture | **PASS** — 4 yangi test; e2e 46/46, api 153/153 (02.19 dan keyingi jami); production nested DTO hali yo‘q |
| 02.20 | `ERROR_HANDLING.md` §2.4 va `hisobot.md` §§9–10 ni runtime holatiga moslashtirish | **PASS** — documentation alignment |
| 02.21 | Qolgan error contract hujjat izchilligi (`hisobot.md` §§1, 6.4, 20, 21, 23 va consistency sweep) | **PASS** — `git diff --check` 0; source va testlar tegilgan emas |
| 02.22 | Error contract hujjatlarining yakuniy izchilligi (`API_CONVENTIONS.md` §2.1, `OWNER_DECISION_REGISTER.md` ODR-E01…ODR-E08 implementatsiya annotatsiyalari, `hisobot.md` tarix va test sonlari) | **PASS** — documentation-only; `git diff --check` 0; source implementatsiyasi va test ishga tushirilmagan |
| 02.23 | Backend security regression auditi (strict read-only) | **PASS WITH ISSUES** — 12 topilma (F-01–F-12); API 153/153, shared 2/2, typecheck 0, lint 0, boundary 0, `pnpm audit --prod` 0 (build ishlatilmagan). Hozir ekspluatatsiya qilinadigan zaiflik topilmadi — ochiq yuzada faqat health route bor. Auth, authorization, tenant isolation va rate limiting tegishli biznes route’lar ochilishidan oldin bloker bo‘lib qoladi |
| 02.24 | Security hujjatlari izchilligi va audit topilmalarini moslashtirish (hujjat + comment-only) | **PASS WITH ISSUES** — 4 fayl: ODR-E04 izohi, `SECURITY_REVIEW.md` §§10–11 holati, `api-error.ts` comment-only (executable kod o‘zgarmagan), `hisobot.md` §7; `git diff --check` 0; schema va lockfile hash’i o‘zgarmagan. Ochiq qoldi: 02.22 qatori yo‘qligi va `SECURITY_REVIEW.md` §13–§14 dagi eski rate-limit gaplari |
| 02.41 | Identity & Tenancy qarorlari registerga kiritildi: `Q-Identity-01`, `-02`, `-06`, `-07`, `-08`, `-09` | **PASS** — documentation-only; 6 ta karta `Approved — 2026-12-14`; `git diff --check` 0 |
| 02.42 | `Q-Identity-03` (telefon qayta ishlatish), `Q-Identity-04` (refresh retention), `Q-Identity-05` (shartli) kartalari; proposal statuslari moslashtirildi | **PASS** — documentation-only; 53 karta, 56 ID, 70 item, 29 pending; `git diff --check` 0 |
| 02.43 | Identity & Tenancy Prisma draft’ining read-only schema auditi | **PASS WITH ISSUES** — 0 to‘liq mos, 4 qisman mos, 2 ifodalanmaydi, 2 texnik dizayn; C1–C3, H1–H4, M1–M3, L1; fayl o‘zgarmadi |
| 02.44 | Identity schema delta proposal (02.43 topilmalari bo‘yicha) | **PROPOSAL TAYYOR** — `docs/architecture-review/IDENTITY_SCHEMA_DELTA_PROPOSAL.md`; C1–C3, H1–H4, M1–M3, L1 uchun aniq delta; 4 model + 1 enum + custom SQL ro‘yxati; schema va kod o‘zgarmadi |
| 02.44-R1 | Mustaqil review R-01…R-14 bo‘yicha hujjat revisioni; Owner scope qarori (14 model + 1 enum) qayd etildi; gate, register, MODULES, DATABASE_RULES, DATA_DICTIONARY moslashtirildi | **PASS** — documentation-only; R-01…R-10, R-12 addressed, R-11/R-13/R-14 accepted; Q-Identity-02/Q-Identity-09 texnik deferral; Q-Identity-05/Q-06 ochiq; Database Freeze NO-GO; schema, kod, dependency, migration va DB tegilgan emas |
| 02.44-R2 | R1 audit tuzatishlari: `UserRole` `revoked_at`/`revoked_by` va active unique; membership removal `AdminModule.revokeCompanyScopedGrants` transaction handoff; grant/re-grant conflict retry; refresh-token cleanup batch; proposal, DATABASE_RULES, DATA_DICTIONARY, MODULES, gate, hisobot | **PASS** — documentation-only; scope 14 model + 1 enum o‘zgarmadi; TD-01/Q-Identity-06 saqlandi; IR-13 ochiq; Database Freeze va Initial Migrations NO-GO; schema, kod, dependency, migration, SQL va container tegilgan emas |
| 02.44-R3 | R2 audit tuzatishlari: company-scoped grant membership `FOR SHARE` lock/recheck; named-index `23505` retry; chain-atomic refresh-token cleanup; `ON DELETE SET NULL` no-block claim withdrawn; DATABASE_DESIGN §3 va hisobot §16 sync; proposal, DATABASE_RULES, DATA_DICTIONARY, MODULES, gate | **PASS** — documentation-only; scope 14 model + 1 enum o‘zgarmadi; TD-01/Q-Identity-06 saqlandi; Q-Identity-05/Q-06 ochiq; IR-13 ochiq; Database Freeze va Initial Migrations NO-GO; schema, kod, dependency, Prisma config, migration, SQL va container tegilgan emas |

Har bir taskda `prisma/schema.prisma` va `pnpm-lock.yaml` hash’i o‘zgarmagan; migration va DB ulanish
ishlatilmagan.

---

## 8. Sifat o‘lchovlari (2026-12-13)

| Tekshiruv | Natija |
|---|---|
| `pnpm build` | 0 (shared + api + web; web static prerender) |
| `pnpm typecheck` | 0 |
| `pnpm lint` | 0 |
| `pnpm test` | 0 — **shared 2/2, api 153/153** (02.14–02.19 testlari worktree’da; commit qilinmagan) |
| `pnpm check:boundaries` | 0 — 46 modul, 91 dependency, 0 violation |
| `pnpm test:boundaries` | 0 — 12 + 11 salbiy test |
| CI (GitHub Actions) | ilgari ishlamagan — `git push` 403; 2026-12-15 da push muvaffaqiyatli bo‘ldi (`b3104b2`); CI natijasi hali tekshirilmagan |

Izoh: `pnpm build` ni `NODE_ENV=development` bilan ishga tushirish mumkin emas — `next build` buni rad etadi.
Bu loyiha xatosi emas, muhit sozlamasi.

---

## 9. Xavfsizlik auditi natijalari

| Mavzu | Holat |
|---|---|
| Log redaction | Bor va testlangan (14 test). Token, password, authorization, query secret logga tushmaydi |
| Request id | `req_` + UUID; noto‘g‘ri client qiymati almashtiriladi; javob sarlavhasida qaytadi |
| CORS | Aniq allowlist, wildcard yo‘q, `credentials: false` |
| Security headers | `nosniff`, `no-referrer`, CSP `default-src 'self'`, `X-Powered-By` yo‘q; HSTS faqat production |
| 5xx javobi | Stack, SQL, path, secret chiqmaydi (probe bilan tasdiqlangan) |
| Validation details | `target`/`value` yo‘q, faqat `field` + `issue` |
| **4xx message** | **Yopilgan (02.18 dan keyin)**: ilgari exception matni o‘zgarishsiz client’ga ketardi. Probe: `BadRequestException('Reset failed for token=marker-leak-secret')` → secret javobda ko‘rindi. Endi client faqat server message catalog’i matnini oladi (`ODR-E03`/`ODR-E04`, 2026-12-13); testlar `marker-*` qiymatlar javobda va logda yo‘qligini tekshiradi. Tarixiy probe natijasi shu qatorda saqlanadi |
| Error contract noaniqliklari | **Yopilgan (02.18 dan keyin)**: ilgari 409/422 `HTTP_409`/`HTTP_422` fallback berardi va har 400 `VALIDATION_FAILED` edi. Endi `ODR-E01`/`ODR-E02`/`ODR-E05` runtime’da: `CONFLICT`, `UNPROCESSABLE_ENTITY`, oddiy 400 uchun `BAD_REQUEST`; feature code ustun. Nested DTO (`ODR-E08`) object va array uchun test fixture bilan isbotlangan (02.19); production nested DTO hali yo‘q |

---

## 10. Error contract — 8 ta owner qarori (tasdiqlangan, 2026-12-13)

Bu sakkiz masala 02.13 da owner uchrashuviga tayyorlandi. Project Owner ularni **2026-12-13** da tasdiqladi va
ular rasmiy ravishda `docs/architecture-review/OWNER_DECISION_REGISTER.md` §5 ga kiritildi — register-only oila
`ODR-E01`…`ODR-E08`. Owner suhbatda `D-1`…`D-8` yorliqlarini ishlatdi; bu yorliqlar registerdagi
`D-01`…`D-11` IDlari **emas**, ular faqat shu jadvalda uchraydi.

| Owner yorlig‘i | Register ID | Masala | Eski runtime (02.18 gacha) | Tasdiqlangan qaror | Status |
|---|---|---|---|---|---|
| D-1 | `ODR-E01` | 409 code | `HTTP_409` | `CONFLICT` + feature code override | Approved |
| D-2 | `ODR-E02` | 422 code | `HTTP_422` | `UNPROCESSABLE_ENTITY` + override; 422 faqat biznes qoidasi, DTO 400 bo‘lib qoladi | Approved |
| D-3 | `ODR-E03` | 4xx message | exception matni | Server message catalog; localizable; arbitrary matn yo‘q | Approved |
| D-4 | `ODR-E04` | 4xx secret | arbitrary matn chiqadi | Arbitrary matn yuborilmaydi; redaction ikkinchi qatlam; `details` ham secret chiqarmaydi | Approved |
| D-5 | `ODR-E05` | 400 classification | DTO va oddiy 400 bir xil code | `VALIDATION_FAILED` faqat DTO; boshqa 400 — `BAD_REQUEST` | Approved |
| D-6 | `ODR-E06` | 404 message | `Cannot GET /path` | `Resource not found.` | Approved |
| D-7 | `ODR-E07` | 503 message | `Internal server error.` | `Service unavailable.`; o‘lik `MESSAGE_BY_STATUS[503]` yozuvi tuzatilgan (02.18) | Approved |
| D-8 | `ODR-E08` | Nested DTO | valid nested rad etiladi | `@ValidateNested()` + `@Type()` majburiy; nested object va array test bilan qoplanadi | Approved |

- **Approval date:** 2026-12-13 (barcha sakkiz qaror uchun bir xil).
- **Register:** qarorlar `OWNER_DECISION_REGISTER.md` §5 da kartalar va `D-1`…`D-8` → `ODR-E*` mapping jadvali
  bilan yozilgan; §10 owner approval logi 27 qatorda qoladi, chunki bu qarorlar biznes natija emas.
- **Documentation alignment — Task 02.16 — PASS:** `ERROR_HANDLING.md` §§2–2.4 va `API_CONVENTIONS.md` §§2.1, 7
  tasdiqlangan contract’ga moslashtirildi.
- **Status report alignment — Task 02.17 — PASS:** shu bo‘lim va §1, §7, §9, §16, §20, §21, §23 yangilandi.
- **Runtime implementation — Task 02.18 — PASS:** `ODR-E01`…`ODR-E07` runtime’da. Default code’lar `CONFLICT`,
  `UNPROCESSABLE_ENTITY`, oddiy 400 uchun `BAD_REQUEST` (DTO uchun `VALIDATION_FAILED`); 4xx matni server message
  catalog’idan olinadi; 404 — `Resource not found.`, 503 — `Service unavailable.` Thrown exception matni client’ga
  chiqmaydi.
- **Nested validation — Task 02.19 — PASS:** `ODR-E08` nested object va nested array uchun test-only DTO fixture
  bilan isbotlangan; array index (`branches.1.city`) saqlanadi. Production’da nested DTO hali yo‘q, shuning uchun
  production DTO integratsiyasi ochiq — yangi feature DTO qo‘shilganda qoida qo‘llanishi kerak.
- Tasdiqlangan qarorlar ADR statusini, readiness gate verdictini va Database Freeze statusini o‘zgartirmaydi.
- Batafsil tahlil va variantlar: 02.13 hisoboti (tarixiy hujjat).

Hujjat va runtime endi bir xil contract’ni yozadi. Ochiq qism faqat production nested DTO integratsiyasi
(`ODR-E08`).

---

## 11. Arxitektura tamoyillari

- Modular monolith (NestJS), SOLID, aniq modul chegaralari.
- DB integrity, xavfsiz authN/authZ, company-level isolation.
- API versioning (`/api/v1`), markazlashtirilgan xatolar, structured + audit logging.
- Background jobs — durable execution talabi saqlanadi; backend O-1 bo‘yicha kechiktirilgan.
- Testability, maintainability, premature complexity’siz scalability.

Modullar: 27 ta NestJS modul (qidiruv Products ichida service sifatida). Bitta Next.js app: `apps/web`
(public store `/`, store account `/account`, dealer `/dealer`, admin `/admin`).

---

## 12. Asosiy biznes entitilar

`users`, `companies`, `company_members`, `company_branches`, `stores`, `dealers`, `products`,
`product_barcodes`, `dealer_offers`, `offer_regions`, `offer_price_history`, `promotions`, `regions`,
`districts`, `contact_events`, `searches`, `plans`, `subscriptions`, `subscription_payments`,
`advertisements`, `complaints`, `notifications`, `audit_logs`, `system_settings`.

8 ta rol: Store, Dealer, Admin, Moderator + company-scoped rollar.

---

## 13. Kritik biznes qoidalari (hech qachon buzilmasin)

1. **Product ≠ Dealer Offer.** Bitta kanonik mahsulot; ko‘p takliflar.
2. **Takroriy mahsulot yo‘q.** Barcode/brand/size bo‘yicha moslashtirish; noaniq → moderator.
3. **Pul `DECIMAL(14,2)`** + alohida currency; FLOAT ishlatilmaydi.
4. **Faqat mos unitlarni taqqoslash.** Har mahsulot bitta `dimension` (count/mass/volume) + `base_unit` +
   `base_quantity`; box taklif `pack_quantity` base unitlarda. Mass va volume hech qachon taqqoslanmaydi.
5. **Freshness:** 0–3 kun yangi, 4–7 kun yangilash tavsiya, 8–14 kun eskirgan, 15+ kun chiqarilgan; sozlanadi.
6. **Tasdiqlanmagan dilerlar public qidiruvda ko‘rinmaydi.**
7. **Diler faqat o‘z takliflarini o‘zgartira oladi.** Store diler ma’lumotini o‘zgartira olmaydi.
8. **Har bir narx o‘zgarishi tarixga yoziladi.**
9. **Takliflari bor mahsulotlar arxivlanadi, hard-delete qilinmaydi.**
10. **Company isolation:** har bir company-scoped query `company_id` ni membership’dan oladi.

---

## 14. Arxitektura review topilmalari (2026-12-04)

### 14.1 Critical (4 ta — hujjat darajasida yopilgan)

| ID | Topilma | Yechim |
|---|---|---|
| AR-01 | Offer uniqueness branch pricing’ni bloklaydi | Partial unique indexes (company-wide + branch scope) |
| AR-02 | `dealer_id` `companies` va `dealers` ni aralashtiradi; `dealers.status` yo‘q | Company owner; `dealers` — 1:1 profile |
| AR-03 | Subscription lifecycle aniqlanmagan | Ikki state machine: subscription `pending_activation` + payment `pending` |
| AR-04 | Measurement model multipack/volume’ni ifodalay olmaydi | `dimension`/`base_unit`/`base_quantity`/`pack_quantity`, read-time normalize |

### 14.2 High (8 ta)

AR-05 `X-Company-Id` IDOR riski → selector only; AR-06 Telegram `initData` replay/revocation;
AR-07 search normalization va o‘lchanadigan acceptance; AR-08 `user_permissions` jadvali yo‘q;
AR-09 region jadvallari overlap; AR-10 barcode merge conflicts; AR-11 `status` vs `freshness` ziddiyati;
AR-12 global soft delete.

### 14.3 Medium (11 ta) va Low (3 ta)

Medium: money derived values (AR-13), `plans.limits` (AR-14), modul soni (AR-15, 27 vs 25),
audit redaction/retention (AR-16), notifications (AR-17), promotions-offer link (AR-18), constraint/index
(AR-19), API contract gaps (AR-20), hujjat soni (AR-21), phantom jadval (AR-22), `recently_viewed` (AR-23).
Low: terminology drift (AR-24), glossary FTS (AR-25), `updated_at` (AR-26).

---

## 15. Arxitektura qarorlari (D-01…D-11) — barchasi Proposed

Bu bo‘limdagi `D-01`…`D-11` — arxitektura qarorlari. Ular §10 dagi owner yorliqlari `D-1`…`D-8` (error contract,
registerda `ODR-E01`…`ODR-E08`) bilan bir xil narsa emas.

| ID | Qaror | Status |
|---|---|---|
| D-01 | Offer ownership & uniqueness: company-owned, optional branch, partial unique indexes | Proposed |
| D-02 | Subscription & payment: ikki state machine, one-live-subscription index | Proposed |
| D-03 | Measurement: dimension/base unit/pack quantity, read-time normalize, 6 dp half-up | Proposed |
| D-04 | `X-Company-Id` — selector, auth source emas | Proposed |
| D-05 | Search PostgreSQL MVP; alias/synonym — data | Proposed |
| D-06 | Telegram `initData`: transient, replay cache, revocation | Proposed |
| D-07 | Offer lifecycle va freshness ajratilgan | Proposed |
| D-08 | Per-table deletion mechanics | Proposed |
| D-09 | Branch pricing optional (hybrid) — Q-01 | Proposed |
| D-10 | UZS-only MVP, currency column saqlanadi — Q-02 | Proposed |
| D-11 | Eligible branch first, company-wide fallback — Q-03/Q-16 | Proposed |

Hech biri Accepted emas; faqat owner qabul qila oladi.

---

## 16. Owner Decision Register

- **Database Freeze: NO-GO.**
- 54 ta owner qaror kartasi, 57 ta ID; 19 ta texnik qaror (D-04…D-08, TD-01…TD-14); jami 74 item, 29 pending.
- Tasdiqlangan: **O-1 (`ODR-A01`)** — cache/queue backend tanlanmaydi (2026-12-12); **`ODR-E01`…`ODR-E08`** —
  HTTP error contract (2026-12-13); **`ODR-R01`…`ODR-R07`** — rate limiting (2026-12-13);
  **`Q-Identity-01`…`Q-Identity-04` va `Q-Identity-06`…`Q-Identity-09`** — Identity & Tenancy (2026-12-14).
  `Q-Identity-05` faqat Dealer scope’ida shartli tasdiqlangan; distribyutor scope’i ochiq.
- Ochiq: O-2 (Sentry), O-3 (storage vendor), O-4 (Technical Lead delegation).
- 27 ta owner approval log qatori (barchasi bo‘sh), 19 ta texnik disposition qatori.
- Promotion dependency sequence: `P01 → P02 → P06 → P07 → P03 → P04 → P05`.

**Database Freeze blocker’lar:** IR-03 (search columns), IR-08 (quantity precision), IR-09 (NULL-distinct),
D-01/D-09, D-03, D-07, D-08/Q-06/Q-10, D-10, Q-11, search projection (D-05/TD-02).
**Open issues:** IR-04, IR-05 (modul egaligi va dependency grafigi).

---

## 17. Hujjatlar

- 75 ta markdown hujjat, 14 ta katalog (`docs/`).
- Asosiy: `README.md`, `AI_CONTEXT.md`, `PROJECT_OVERVIEW.md`, `GLOSSARY.md`,
  `DOCUMENTATION_AUDIT.md`, `CHANGELOG.md`, `XDealer_Texnik_Topshiriq_TZ.pdf`.
- Subkataloglar: requirements (6), architecture (6), database (5), backend (6), frontend (5), api (6),
  ui-ux (3), integrations (5), infrastructure (6), testing (3), roadmap (3), decisions (5),
  architecture-review (10).
- `docs/AI_CONTEXT.md` §1 va §21 hali “kod yo‘q” deb yozadi — Stage 1 dan keyin bu jumlalar yangilanishi kerak (ochiq hujjat qarzi).

---

## 18. Nofunksional talablar va integratsiyalar

- Qidiruv: 300–500 ms target; benchmark dataset/protokol hali yo‘q (AR-07).
- Masshtab: Namangan → butun O‘zbekiston.
- Xavfsizlik: OTP limitlar, refresh rotation, cross-company access 404, audit logging, rate limiting,
  secrets env’da, HTTPS, CORS.
- Testlar: Unit (Vitest) ✅ ishlaydi; API (Supertest), DB integration (Testcontainers), E2E (Playwright)
  hali yo‘q. Prisma issue #31144 — alohida production safety gate.
- Integratsiyalar: Telegram (contact + notification MVP’da), SMS provider (tanlanmagan), Map (tanlanmagan),
  to‘lov (manual MVP’da), storage (O-3 ochiq).

---

## 19. Readiness

| Dimension | Holat |
|---|---|
| Business requirement fidelity | Ready |
| Entity identity | Ready |
| Constraints & indexes | Ready (D-09…D-11 pending) |
| Measurement & financial precision | Ready |
| Subscription lifecycle | Ready |
| Authorization model | Ready |
| Telegram security | Ready with test cases |
| Search | Ready with benchmark protocol |
| Operability/observability | Adequate |
| **Backend foundation kodi** | **Stage 1 bajarilgan** (config, logging, error envelope, health, CI config, boundaries) |
| **Business modules** | Yo‘q — IR-04/IR-05 va owner qarorlarini kutadi |
| **DB implementation** | Yo‘q — schema draft (434 satr, 10 model), migration yo‘q; Identity auditi (02.43) verdict: PASS WITH ISSUES; 02.44-R3 proposal scope’i 14 model + 1 enum, lekin schema o‘zgarmagan |

**Verdict:** arxitektura va poydevor implementatsiyaga yaroqli. **Database Freeze — NO-GO**, biznes modullari
boshlanmagan. Production-ready emas.

---

## 20. Bloklovchilar va ochiq masalalar

1. **Database Freeze NO-GO** — IR-03/IR-08/IR-09 va P0 owner qarorlari yopilmagan.
2. **Architecture Freeze NO-GO** — IR-04/IR-05: modul egaligi va dependency grafigi ziddiyati.
3. **ADR-001…005 `Proposed`** — owner tasdig‘i kerak.
4. **`git push` 403 — yopildi (2026-12-15).** Ilgari: `remote: Permission to abufolio/XDealer.git denied to MuhammadKarimov45.`
   2026-12-15 da push muvaffaqiyatli bo‘ldi; remote CI natijasi hali tekshirilmagan.
5. **Nested DTO production integratsiyasi (`ODR-E08`)** — qoida test-only DTO fixture bilan isbotlangan (02.19),
   lekin production’da nested DTO hali yo‘q. Birinchi feature DTO qo‘shilganda `@ValidateNested()` + `@Type()`
   qo‘llanishi va test bilan qoplanishi kerak. Error contract runtime’i (`ODR-E01`…`ODR-E07`) 02.18 da bajarilgan.
6. **Hujjat qarzi** — `docs/AI_CONTEXT.md` va `hisobot.md` dagi “kod yo‘q” jumlalari.
7. **Kichik nuqsonlar** — `.env.example` boshidagi `[TEMPLATE]` qatori,
   production’da loopback `HOST` taqiqi yo‘qligi, IPv6 zone index (`fe80::1%eth0`) qabul qilinishi.
8. **Identity schema delta (02.43 audit)** — draft `schema.prisma` tasdiqlangan Identity qarorlariga to‘liq mos emas.
   Tuzatishlar taklif holida (C1–C3, H1–H4, M1–M3, L1); schema o‘zgartirilmagan. 02.44-R1 R-01…R-10, R-12 bo‘yicha
   qayta ko‘rildi; 02.44-R2 `UserRole` revocation lifecycle, membership-removal transaction handoff, grant/re-grant
   concurrency va refresh-token cleanup batch qoidalarini qo‘shdi. 02.44-R3 company-scoped grant membership lock,
   named-index `23505` retry, chain-atomic refresh-token cleanup va hujjat sinxronizatsiyasini qo‘shdi. Owner
   2026-12-19 da scope’ni 14 model + 1 enum ga
   tasdiqladi. Keyingi qadam — alohida schema-only task; Database Freeze va Initial Migrations NO-GO.
9. **`Q-Identity-05` distribyutor scope’i** — TZ distribyutorni Dealer toifasimi yoki alohida entity deb ko‘rsatmaydi.
   Owner/biznes aniqlashtirishi kerak.

---

## 21. Keyingi qadamlar

1. **Nested DTO production integratsiyasi** (`ODR-E08`) — birinchi feature DTO’da `@ValidateNested()` + `@Type()`
   qo‘llash va object/array testlarini yozish. Error contract runtime’i (`ODR-E01`…`ODR-E07`, 02.18) va test-fixture
   isboti (`ODR-E08`, 02.19) bajarilgan. Keyingi yaxshilanishlar (owner qarori emas): localization
   (`Accept-Language`) va code→status izchilligini tekshirish.
2. **`JWT_*` / `OTP_*` / `COOKIE_*` env sxemasini `env.ts` ga qo‘shish** — auth taskining birinchi qadami.
3. **Identity schema delta (Task 02.44-R3 tayyor)** — 14 model + 1 enum scope’i Owner tomonidan 2026-12-19 da
   tasdiqlangan; R3 company-scoped grant membership lock, named-index `23505` retry, chain-atomic refresh-token
   cleanup va hujjat sinxronizatsiyasini belgilaydi. Keyingi xavfsiz qadam — alohida schema-only task
   (`schema.prisma`, `prisma.config.ts`, `prisma validate`), migration yo‘q; cleanup uchun chain-wide locking
   implementation blocker sifatida qayd etilgan. Q-Identity-05 va Q-06 ochiq.
4. **Owner qarorlari:** Q-01/Q-02/Q-03 (D-09…D-11), keyin Q-04…Q-16, ODR-P/B kartalari va `Q-Identity-05` distribyutor scope’i.
5. **Architecture Freeze:** IR-04/IR-05 ni yopish (modul egaligi, circular dependency).
6. **ADR-001 closure** va Prisma #31144 gate (TD-06).
7. **Hujjat qarzini yopish:** `AI_CONTEXT.md` §1/§21 ni Stage 1 holatiga moslashtirish.
8. Shundan keyin biznes modullari va DB schema implementatsiyasi (Prisma migrate + custom SQL replay +
   shadow DB verification).

---

## 22. Tahlil cheklovlari

- Business modullar, auth va DB implementatsiyasi yo‘q; shu qismlar faqat hujjat asosida baholandi.
- DB ulanmagan; readiness doim 503 (DB client yo‘q).
- Remote CI ilgari ishlamagan (push 403); 2026-12-15 da push muvaffaqiyatli bo‘ldi, lekin CI natijasi bu hisobotda ko‘rsatilmagan.
- Performance raqamlari target, o‘lchov yo‘q.
- Legal, SMS/map provider, RPO/RTO hali tanlanmagan.

---

## 23. Xulosa

XDealer hujjat darajasida puxta, arxitektura review orqali ichki ziddiyatlar tozalangan B2B FMCG katalog
platformasi. 2026-12-13 holatiga **birinchi kod bosqichi — backend poydevori — ishlaydi**: monorepo, config
validatsiyasi, structured logging va redaction, request id, yagona error envelope, health/readiness,
dependency boundary qoidalari va CI workflow. 155 ta test o‘tadi (shared 2 + api 153),
build/typecheck/lint/boundary check’lar toza.

Error contract bo‘yicha 8 ta qaror 2026-12-13 da tasdiqlangan (`ODR-E01`…`ODR-E08`). `ODR-E01`…`ODR-E07` runtime’da
(02.18 — PASS), `ODR-E08` test-only fixture bilan isbotlangan (02.19 — PASS), hujjatlar mos (02.16, 02.17, 02.20 —
PASS). Ochiq qism — production nested DTO integratsiyasi. Qolgan ish: shu integratsiya, qolgan biznes qarorlar,
Architecture va Database Freeze bloklarini yopish, shundan keyin modullar va DB implementatsiyasi.

2026-12-14 da Identity & Tenancy bo‘yicha 8 ta qaror tasdiqlandi (`Q-Identity-01`…`Q-Identity-09`; `Q-Identity-05` shartli).
2026-12-15 read-only audit (02.43) draft schema bu qarorlarga to‘liq mos emasligini ko‘rsatdi: verdict
**PASS WITH ISSUES**, tuzatishlar hali taklif holida va schema o‘zgarmagan.

Hozirgi holat: **backend foundation tayyor; biznes implementatsiyasi boshlanmagan; Database Freeze — NO-GO.**

---

## 24. Identity & Tenancy qarorlari va schema auditi (2026-12-14 / 2026-12-15)

### 24.1 Tasdiqlangan qarorlar

Project Owner 2026-12-14 da Identity & Tenancy bo‘yicha 8 ta qarorni tasdiqladi; `Q-Identity-05` shartli.
Qarorlar `OWNER_DECISION_REGISTER.md` §5 da kartalar bilan yozilgan (IDlar proposal hujjatidan olingan, yangi ID
ixtiro qilinmagan). Bu qarorlar §10 logida alohida qator olmaydi — log 27 qatorda qoladi.

| ID | Mavzu | Status |
|---|---|---|
| `Q-Identity-01` | Refresh token oilasi: bitta `UserSession` = bitta oila, reuse’da butun session bekor qilinadi | Approved (2026-12-14) |
| `Q-Identity-02` | Birinchi Super Admin bootstrap’i | Approved (2026-12-14) |
| `Q-Identity-03` | O‘chirilgan foydalanuvchi telefon raqamini qayta ishlatish | Approved (2026-12-14) |
| `Q-Identity-04` | Refresh token retention | Approved (2026-12-14) |
| `Q-Identity-05` | Distribyutor uchun STIR talabi | Shartli — Dealer scope’i TZ §5.1 bilan tasdiqlangan; distribyutor scope’i ochiq |
| `Q-Identity-06` | Role va permission modul egaligi | Approved (2026-12-14) |
| `Q-Identity-07` | Moderatorga individual permission grantlari | Approved (2026-12-14) |
| `Q-Identity-08` | Moderator va dealer manfaatlar to‘qnashuvi | Approved (2026-12-14) |
| `Q-Identity-09` | Super Admin uchun ikki bosqichli autentifikatsiya | Approved (2026-12-14) |

Qarorlar hech qanday implementatsiyani tasdiqlamaydi: Prisma schema, migration, kod va readiness gate statusi
o‘zgarmadi. ADR statusi ham o‘zgarmadi.

### 24.2 Read-only schema auditi — Task 02.43

`apps/api/prisma/schema.prisma` draft’i (10 model) sakkizta tasdiqlangan qarorga qarshi tekshirildi. Verdict:
**PASS WITH ISSUES**. 8 qarorning hech biri to‘liq mos emas: 4 ta qisman mos, 2 ta draft’da ifodalanmaydi,
2 ta texnik dizayn talab qiladi.

Asosiy topilmalar (tuzatishlar faqat taklif — hali tasdiqlanmagan yoki bajarilmagan):

- **C1** — `user_roles` jadvali yo‘q; `Q-Identity-02`, `-08`, `-09` shunga tayanadi.
- **C2** — `User.phone` global `@unique`; bu `Q-Identity-03` (telefon qayta ishlatish) bilan zid.
- **C3** — `RefreshToken.userId` va `sessionId` bir-biriga bog‘lanmagan.
- **H1** — `user_permissions` jadvali yo‘q (`Q-Identity-07`).
- **H2** — Dealer STIR CHECK yo‘q; `stir @unique` global unikallikni bildiradi.
- **H3** — eski “family identifier yo‘q” izohi tasdiqlangan modelga (oila = `UserSession`) zid.
- **H4** — retention bo‘yicha index yo‘q (`Q-Identity-04`).
- **M1–M3** — `tokenHash @db.Text @unique`, `Role.scope` cheklanmagan, `audit_logs` yo‘q.
- **L1** — `MODULES.md` hali IR-04 ziddiyatini ko‘rsatadi.

Audit read-only bo‘ldi: hech bir fayl o‘zgarmadi, Prisma CLI yoki migration ishlatilmadi. Keyingi taklif —
Task 02.44: Identity schema delta proposal (partial unique phone index, `RefreshToken` session-owner composite FK,
retention index, dealer STIR CHECK, yetishmayotgan `user_roles`/`role_permissions`/`user_permissions` jadvallari).
2026-12-18 da proposal tayyorlandi: `docs/architecture-review/IDENTITY_SCHEMA_DELTA_PROPOSAL.md`. Proposal 02.43 ning
barcha 10 topilmasini qamraydi, qo‘shimcha `audit_logs` modelini va custom SQL ro‘yxatini beradi. Schema, migration,
kod va boshqa hujjatlar o‘zgartirilmadi.

2026-12-19 da Project Owner scope’ni **14 model + 1 enum** (`UserRole`, `RolePermission`, `UserPermission`,
`AuditLog`, `AuditActorType`) ga kengaytirishni tasdiqladi. Task 02.44-R1 proposue phone index, `RefreshToken` session-owner composite FK,
retention index, dealer STIR CHECK, yetishmayotgan `user_roles`/`role_permissions`/`user_permissions` jadvallari).
2026-12-18 da proposal tayyorlandi: `docs/architecture-review/IDENTITY_SCHEMA_DELTA_PROPOSAL.md`. Proposal 02.43 ning
barcha 10 topilmasini qamraydi, qo‘shimcha `audit_logs` modelini va custom SQL ro‘yxatini beradi. Schema, migration,
kod va boshqa hujjatlar o‘zgartirilmadi.

2026-12-19 da Project Owner scope’ni **14 model + 1 enum** (`UserRole`, `RolePermission`, `UserPermission`,
`AuditLog`, `AuditActorType`) ga kengaytirishni tasdiqladi. Task 02.44-R1 proposalni mustaqil review R-01…R-10,
R-12 bo‘yicha qayta ko‘rdi; R-11, R-13, R-14 qabul qilindi. `Q-Identity-02` bootstrap mexanizmi va `Q-Identity-09`
2FA factor storage texnik deferral sifatida yozildi. Gate, register, MODULES, DATABASE_RULES va DATA_DICTIONARY
moslashtirildi. Schema, kod, dependency, migration va DB tegilgan emas; Database Freeze — NO-GO.

2026-12-19 da Task 02.44-R2 yakuniy R1 audit tuzatishlarini hujjatlashtirdi: `UserRole` ga `revoked_at`/`revoked_by`
va active-row partial unique; membership removal uchun `CompanyMembersModule` → `AdminModule.revokeCompanyScopedGrants`
bitta transaction handoff; grant/re-grant unique-conflict retry; refresh-token cleanup uchun bounded transactional
`FOR UPDATE SKIP LOCKED` batch. 14 model + 1 enum scope, TD-01, Q-Identity-06 va IR-13 holati o‘zgarmadi.

2026-12-19 da Task 02.44-R3 R2 audit tuzatishlarini hujjatlashtirdi: company-scoped grant oldidan active
`company_members` row `FOR SHARE` lock va status recheck; `23505` retry faqat expected active partial unique index
nomlari uchun; refresh-token cleanup chain-atomic (whole chain past window, oldest-first lock, predecessor-first
delete), `ON DELETE SET NULL` no-block da’vosi qaytarib olindi; chain-wide locking tekshirilmaguncha implementation
blocker. DATABASE_DESIGN §3 va hisobot §16 sinxronlashtirildi. 14 model + 1 enum scope, TD-01, Q-Identity-06,
Q-Identity-05/Q-06 va IR-13 holati o‘zgarmadi.

**Ochiq savollar:** `Q-Identity-05` distribyutor STIR scope’i (business answer) va `Q-06` audit-log retention —
ikkovi ochiq, javob ixtiro qilinmagan.

### 24.3 Gate holati

| Gate | Holat |
|---|---|
| Database Freeze | NO-GO |
| Prisma Schema Implementation | CONDITIONAL GO (faqat identity/tenancy 14 model + 1 enum; 2026-12-19 owner scope) |
| Initial Migrations | NO-GO |
| Backend Foundation | CONDITIONAL GO (IR-04/IR-05 modul skeletini bloklaydi) |
