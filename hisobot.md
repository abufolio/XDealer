# XDealer — Loyiha tahlili hisoboti

> Fayl: `hisobot.md` (loyiha ildiz papkasida; `docs/` dan tashqarida)
> Sana: 2026-12-13 (oldingi versiya: 2026-12-10)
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

Owner Decision Register (2026-12-08, O-1 yangilanishi 2026-12-12): **Database Freeze — NO-GO**.
29 ta owner qaror kartasi va 16 ta texnik qaror. Tasdiqlangan yagona owner qarori: O-1 (`ODR-A01`) —
MVP bootstrap uchun cache/queue backend tanlanmaydi.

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
│   │   ├── prisma/schema.prisma   429 satr, 10 model — DRAFT, validatsiya qilinmagan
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
| 02.13 | Error contract uchun owner qaror paketi (D-1…D-8) | **PASS** |

Har bir taskda `prisma/schema.prisma` va `pnpm-lock.yaml` hash’i o‘zgarmagan; migration va DB ulanish
ishlatilmagan.

---

## 8. Sifat o‘lchovlari (2026-12-13)

| Tekshiruv | Natija |
|---|---|
| `pnpm build` | 0 (shared + api + web; web static prerender) |
| `pnpm typecheck` | 0 |
| `pnpm lint` | 0 |
| `pnpm test` | 0 — **shared 2/2, api 127/127** |
| `pnpm check:boundaries` | 0 — 46 modul, 91 dependency, 0 violation |
| `pnpm test:boundaries` | 0 — 12 + 11 salbiy test |
| CI (GitHub Actions) | **hech qachon ishlamagan** — `git push` 403 |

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
| **4xx message** | **Ochiq risk**: exception matni o‘zgarishsiz client’ga ketadi. Probe: `BadRequestException('Reset failed for token=marker-leak-secret')` → secret javobda ko‘rindi |
| Error contract noaniqliklari | 409/422 uchun umumiy code yo‘q (`HTTP_409`/`HTTP_422` fallback) |

---

## 10. Error contract — owner qarorini kutayotgan 8 masala

| ID | Masala | Runtime | Tavsiya |
|---|---|---|---|
| D-1 | 409 code | `HTTP_409` | `CONFLICT` + feature code override |
| D-2 | 422 code | `HTTP_422` | `UNPROCESSABLE_ENTITY` + override |
| D-3 | 4xx message | exception matni | Allowlist: faqat server matni |
| D-4 | 4xx secret | arbitrary matn chiqadi | Arbitrary matnni yubormaslik (+ redaction ikkinchi qatlam) |
| D-5 | 400 classification | DTO va oddiy 400 bir xil code | Ajratish |
| D-6 | 404 message | `Cannot GET /path` | Generic `Resource not found.` |
| D-7 | 503 message | `Internal server error.` | `Service unavailable.`; o‘lik `MESSAGE_BY_STATUS[503]` yozuvi bor |
| D-8 | Nested DTO | valid nested rad etiladi | `@ValidateNested` + `@Type` majburiy qoidasi |

Batafsil tahlil va variantlar: 02.13 hisoboti (owner uchrashuvi uchun tayyor).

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
- 29 ta owner qaror kartasi, 32 ta ID; 16 ta texnik qaror (D-04…D-08, TD-01…TD-11).
- Tasdiqlangan: **O-1 (`ODR-A01`)** — cache/queue backend tanlanmaydi (2026-12-12).
- Ochiq: O-2 (Sentry), O-3 (storage vendor), O-4 (Technical Lead delegation).
- 27 ta owner approval log qatori (barchasi bo‘sh), 16 ta texnik disposition qatori.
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
| **DB implementation** | Yo‘q — schema draft (429 satr, 10 model), migration yo‘q |

**Verdict:** arxitektura va poydevor implementatsiyaga yaroqli. **Database Freeze — NO-GO**, biznes modullari
boshlanmagan. Production-ready emas.

---

## 20. Bloklovchilar va ochiq masalalar

1. **Database Freeze NO-GO** — IR-03/IR-08/IR-09 va P0 owner qarorlari yopilmagan.
2. **Architecture Freeze NO-GO** — IR-04/IR-05: modul egaligi va dependency grafigi ziddiyati.
3. **ADR-001…005 `Proposed`** — owner tasdig‘i kerak.
4. **`git push` 403** — `remote: Permission to abufolio/XDealer.git denied to MuhammadKarimov45.`
   Shu sabab remote CI hech qachon ishlamagan.
5. **Error contract** — D-1…D-8 owner qarori kutilmoqda.
6. **Hujjat qarzi** — `docs/AI_CONTEXT.md` va `hisobot.md` dagi “kod yo‘q” jumlalari.
7. **Kichik nuqsonlar** — `MESSAGE_BY_STATUS[503]` o‘lik yozuvi, `.env.example` boshidagi `[TEMPLATE]` qatori,
   production’da loopback `HOST` taqiqi yo‘qligi, IPv6 zone index (`fe80::1%eth0`) qabul qilinishi.

---

## 21. Keyingi qadamlar

1. **Error contract bo‘yicha owner qarorlari** (D-1…D-8) — auth modulidan oldin, chunki keyin o‘zgartirish qimmat.
2. **`JWT_*` / `OTP_*` / `COOKIE_*` env sxemasini `env.ts` ga qo‘shish** — auth taskining birinchi qadami.
3. **Owner qarorlari:** Q-01/Q-02/Q-03 (D-09…D-11), keyin Q-04…Q-16 va ODR-P/B kartalari.
4. **Architecture Freeze:** IR-04/IR-05 ni yopish (modul egaligi, circular dependency).
5. **ADR-001 closure** va Prisma #31144 gate (TD-06).
6. **Hujjat qarzini yopish:** `AI_CONTEXT.md` §1/§21 ni Stage 1 holatiga moslashtirish.
7. Shundan keyin biznes modullari va DB schema implementatsiyasi (Prisma migrate + custom SQL replay +
   shadow DB verification).

---

## 22. Tahlil cheklovlari

- Business modullar, auth va DB implementatsiyasi yo‘q; shu qismlar faqat hujjat asosida baholandi.
- DB ulanmagan; readiness doim 503 (DB client yo‘q).
- Remote CI ishlamagan (push 403), ya’ni CI faqat lokal skelet sifatida tekshirilgan.
- Performance raqamlari target, o‘lchov yo‘q.
- Legal, SMS/map provider, RPO/RTO hali tanlanmagan.

---

## 23. Xulosa

XDealer hujjat darajasida puxta, arxitektura review orqali ichki ziddiyatlar tozalangan B2B FMCG katalog
platformasi. 2026-12-13 holatiga **birinchi kod bosqichi — backend poydevori — ishlaydi**: monorepo, config
validatsiyasi, structured logging va redaction, request id, yagona error envelope, health/readiness,
dependency boundary qoidalari va CI workflow. 129 ta test o‘tadi, build/typecheck/lint/boundary check’lar
toza.

Qolgan ish: error contract bo‘yicha 8 ta owner qarori, qolgan biznes qarorlar, Architecture va Database
Freeze bloklarini yopish, shundan keyin modullar va DB implementatsiyasi.

Hozirgi holat: **backend foundation tayyor; biznes implementatsiyasi boshlanmagan; Database Freeze — NO-GO.**
