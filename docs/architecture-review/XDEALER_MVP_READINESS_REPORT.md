# XDealer — MVP Readiness Audit Report

- **Sana:** 2026-12-16
- **Maqsad:** 20–25-dekabr 2026 oralig'idagi Namangan MVP pilotiga tayyorgarlik holatini aniqlash.
- **Rejim:** READ-ONLY audit. Source kod, Prisma schema, migration, dependency, manifest va lockfile o'zgartirilmagan. Commit yoki push qilinmagan.
- **Manbalar:** repository (`main`, HEAD `cbd3ed8`), `docs/` dagi 79 ta Markdown hujjat, `apps/`, `packages/`, `scripts/`, `.github/workflows/ci.yml`, `hisobot.md`, `git` tarixi.
- **Yozuv turi:** Har bir bo'limda **Fakt** (tekshirilgan dalil), **Taxmin** (dalildan chiqarilgan, tasdiqlanmagan) va **Tavsiya** (taklif, qaror emas) alohida belgilangan. Hujjatlarda yo'q qaror tasdiqlanmagan.

---

## 0. Overall verdict

**NOT READY.**

Namangan MVP piloti 2026-12-20…25 da boshlanishi uchun tayyor emas. Sabab: pilot MVP funksiyalarining deyarli barchasi implementatsiya qilinmagan (auth, katalog, offerlar, qidiruv, Excel import, admin panel, Telegram bot), Database Freeze **NO-GO**, Architecture Freeze **NO-GO**, va barcha ADR'lar **Proposed** holatida. Kodda faqat Stage 1 backend poydevori va public landing page mavjud.

---

## 1. Repository holati

### Fakt

| Maydon | Qiymat |
|---|---|
| Branch | `main` (tracking `origin/main`) |
| HEAD | `cbd3ed8 fix(web): resolve landing page visual QA findings` |
| Working tree | Toza (`git status --short` bo'sh; `git diff --stat` bo'sh) |
| Remote | `https://github.com/abufolio/XDealer.git` |
| Oxirgi 5 commit | `cbd3ed8`, `b53f07f`, `7711108`, `c8f4721`, `b3104b2` |
| Jami commit | 14 ta (log ko'rinishida) |
| Monorepo | pnpm 12 workspace: `apps/api`, `apps/web`, `packages/shared`, `packages/config` |
| Root engines | `node >=24.15.0`, `pnpm >=12.29.0`; `engineStrict: true` |
| CI | `.github/workflows/ci.yml` — Node 24.24.0, pnpm 12.29.0, 7 qadam (install, boundary, boundary tests, build, typecheck, lint, test) |

**Package holati:**

| Package | Stack | Kod hajmi / holat |
|---|---|---|
| `apps/api` | NestJS 12.6.3, TypeScript 6.0.3, pino, helmet, class-validator | 23 ta `.ts` fayl. Faqat foundation: `main.ts`, `app.factory.ts`, `app.module.ts`, config, logging/redaction, request-id, error envelope, health/ready. **Biznes modul yo'q. Prisma Client ulanmagan.** |
| `apps/web` | Next.js 16.5.1, React 19.3.1 | Faqat public landing page (`/`) — 23 komponent, uz-Latn/ru, static demo ma'lumotlar. Auth, `/account`, `/dealer`, `/admin` yo'q. |
| `packages/shared` | TypeScript | Faqat health contract (`health.ts`) + 2 test. |
| `packages/config` | — | ESLint va tsconfig baseline'lari. |

**API route'lar (runtime):** faqat `GET /api/v1/health` (200) va `GET /health/ready` (hozir 503, `database: not_configured`). Boshqa route yo'q; testdagi `probe` controller'lar production kodiga kirmaydi.

**Prisma:** `apps/api/prisma/schema.prisma` — 434 satr, 10 model (User, UserSession, RefreshToken, Role, Permission, Company, CompanyMember, CompanyBranch, Store, Dealer). Fayl o'zi **DRAFT, NOT FROZEN** deb belgilangan. Migration yo'q, `prisma` package o'rnatilmagan, `prisma.config.ts` yo'q.

### Fakt — joriy tekshiruv natijalari (2026-12-16, read-only)

| Tekshiruv | Natija |
|---|---|
| `pnpm lint` | PASS (exit 0) |
| `pnpm check:boundaries` | PASS — 4 package, 77 modul, 198 dependency, 0 violation |
| `pnpm test:boundaries` | PASS — 12 + 11 salbiy test |
| `pnpm typecheck` / `pnpm test` (pnpm orqali) | FAIL — `ERR_PNPM_UNSUPPORTED_ENGINE`: lokal Node `24.13.0` < talab `24.15.0` (muhit cheklovi, kod xatosi emas) |
| To'g'ridan-to'g'ri vitest: shared | PASS — 2/2 test |
| To'g'ridan-to'g'ri vitest: api | PASS — 153/153 test (7 fayl) |
| To'g'ridan-to'g'ri tsc: shared | PASS |
| To'g'ridan-to'g'ri tsc: web | PASS |
| To'g'ridan-to'g'ri tsc: api | FAIL — `Cannot find module '@xdealer/shared'` (`health.controller.ts:2`). Sabab: `packages/shared/dist` qurilmagan; build read-only auditda ishga tushirilmadi. `pnpm build` CI'da shared'ni avval quradi. |

### Taxmin

- `pnpm build` toza holatda o'tadi deb taxmin qilish mumkin (CI shunday tartibda, `hisobot.md` §8 2026-12-13 da 0 natija qayd etgan), lekin bu auditda build ishga tushirilmadi.
- Remote GitHub Actions CI natijasi 2026-12-15 push'dan keyin tekshirilmagan (`hisobot.md` §8, §22).

### Tavsiya

- Pilot muhitida Node 24.15+ (afzal 24.24.0, CI bilan bir xil) ishlatilsin.
- `pnpm typecheck` ni build'siz mustaqil ishlatish uchun shared uchun project references yoki path mapping qo'shilishi alohida task sifatida ko'rilsin (qaror emas).

---

## 2. Documentation holati

### Fakt

| Hujjat guruhi | Holat |
|---|---|
| Texnik topshiriq | `docs/XDealer_Texnik_Topshiriq_TZ.pdf` mavjud (23 sahifa, 120 KB). O'zgartirilmagan. |
| ADR | 5 ta ADR mavjud (`ADR-001…005`). **Barchasi `Proposed`**; hech biri `Accepted` emas. ADR-001'da faqat Prisma, Prisma 7.x Stable, Node.js 24 LTS va O-1 cache/queue deferrali owner-approved. |
| Owner Decision Register | `docs/architecture-review/OWNER_DECISION_REGISTER.md` — 53 owner kartasi / 56 ID / 70 item / **29 pending owner qarori**, 16 technical item. **Database Freeze — NO-GO.** 27 qatorli owner approval logi bo'sh. |
| Implementation task tracking | Alohida task-tracking fayli yo'q. Task tarixi `hisobot.md` §7 jadvalida va git commit'larda. `hisobot.md` jadvali `02.24` dan `02.41` ga sakraydi; `02.25–02.40` yozuvi yo'q (hujjat bo'shlig'i). Task `02.43` oxirgi qayd etilgan; `02.44` keyingi qadam sifatida ochiq. |
| Identity hujjatlari | `IDENTITY_TENANCY_OWNER_DECISION_PROPOSAL.md` + Register §5. 8 ta qaror approved (2026-12-14), `Q-Identity-05` shartli (Dealer scope approved, distribyutor scope open). 2026-12-15 schema auditi (`02.43`): **PASS WITH ISSUES** — C1–C3, H1–H4, M1–M3, L1; tuzatishlar taklif holida. |
| Database hujjatlari | 5 ta hujjat: `DATABASE_DESIGN.md`, `DATA_DICTIONARY.md`, `DATABASE_RULES.md`, `ENTITY_RELATIONSHIPS.md`, `ER_DIAGRAM.md`. Murakkab, lekin ochiq topilmalar bor (IR-03, IR-08, IR-09, IR-12, IR-13, IR-02). |
| API contract hujjatlari | 6 ta hujjat: `API_OVERVIEW.md`, `API_CONVENTIONS.md`, `AUTH_ENDPOINTS.md`, `PRODUCT_ENDPOINTS.md`, `DEALER_ENDPOINTS.md`, `ADMIN_ENDPOINTS.md`. Ochiq nomuvofiqliklar: IR-06 (DTO eski unit modeli), IR-07 (branch CRUD yo'q), IR-10 (Telegram unlink qoidasi), IR-11 (admin plan billing'ni chetlab o'tadi), IR-12, IR-15. |
| API docs (Swagger/OpenAPI) | Faqat hujjatdagi `OpenAPI generatsiyasi ✅` yozuvi bor; kodda Swagger moduli yo'q, runtime OpenAPI fayl yo'q. |

**Hujjat izchilligi muammolari (fakt):**
- `docs/AI_CONTEXT.md` §1 va §21 hali "No application code exists yet" deb yozadi — Stage 1 va web landing'dan keyin eskirgan.
- `docs/README.md` ham "no application code exists yet" deb yozadi.
- `docs/` da 79 Markdown fayl bor; `DOCUMENTATION_AUDIT.md` va `hisobot.md` 75 deb yozadi (yangi review/QA hujjatlari qo'shilgandan keyin yangilanmagan).
- `docs/decisions/` 5 ADR — holati o'zgargan bo'lsa ham barchasi Proposed.

---

## 3. Task inventory

### Fakt — manba: `hisobot.md` §7 va §24, `IMPLEMENTATION_READINESS_GATE.md`, `OWNER_DECISION_REGISTER.md`

### Bajarilgan (Done)

| Task | Natija |
|---|---|
| 02.1–02.23 | Monorepo, tsconfig/eslint, config validatsiyasi, logger + redaction, request-id, error envelope, health/ready, boundary qoidalari, CI workflow, error contract audit va owner qaror paketi, error contract runtime (`ODR-E01…E07`), nested DTO test-fixture (`ODR-E08`), regression testlar, security regression auditi |
| 02.24, 02.41–02.43 | Security hujjat izchilligi, Identity qarorlarini registerga kiritish (8 approved + 1 shartli), Identity Prisma draft read-only auditi (PASS WITH ISSUES) |
| Landing page | `7711108`, `b53f07f`, `cbd3ed8` — uz-Latn/ru landing, visual QA va tuzatishlar (C-1 va H-1…H-4 fixed) |

### Qisman bajarilgan

| Task / soha | Bajarilgan qism | Qolgan qism |
|---|---|---|
| Identity Prisma schema draft (`02.43` / `02.44`) | 10 model drafti mavjud | C1–C3, H1–H4, M1–M3 tuzatishlari taklif holida; `user_roles`, `role_permissions`, `user_permissions`, `otp_codes`, `audit_logs` draftda yo'q; `prisma validate` ishlamagan |
| Error contract (`ODR-E08`) | Runtime + test fixture isbotlangan | Production nested DTO integratsiyasi hali yo'q |
| Rate limiting (`ODR-R01…R07`) | Qarorlar approved, 429 error code mavjud | Limiter, `Retry-After` header, trusted proxy, edge qoidalari implementatsiya qilinmagan |
| Frontend | Public landing page | Auth, store account, dealer cabinet, admin panel — yo'q |
| CI | Workflow config mavjud | Remote CI natijasi tekshirilmagan |

### Ochiq (Open)

- Barcha biznes modullar: Auth, Users, Companies, CompanyMembers, Branches, Stores, Dealers, Products, Categories, Brands, Offers, Pricing, Promotions, Geography, Favorites, Contacts, Imports, Notifications, Subscriptions, Payments, Advertisements, Complaints, Analytics, Admin, Audit, Telegram, SystemSettings.
- Database schema va initial migration.
- Telegram bot (contact + notifications).
- Excel import pipeline.
- Search implementatsiyasi (FTS + pg_trgm, normalize).
- Deployment artefaktlari: Dockerfile, `docker-compose.yml`, Nginx config, staging/production muhit.
- Swagger/OpenAPI runtime generatsiyasi.
- Testlar: DB integration (Testcontainers), API E2E (Supertest), Playwright E2E, IDOR suite, search benchmark.
- Hujjat qarzi: `AI_CONTEXT.md`/`README.md` "kod yo'q" jumlalari.

### Bloklangan (Blocked)

| Ish | Blocker |
|---|---|
| Database Freeze | IR-02 (ta'riflanmagan topilma), IR-03, IR-08, IR-09, IR-12, IR-13; D-01, D-03, D-07, D-09/D-10/D-11; search projection (D-05/TD-02); Q-11; Q-06/Q-10 |
| Initial Migration | Yuqoridagi Database Freeze blokerlari (xususan IR-03, IR-08, IR-09, D-10) |
| Backend module skeleton | IR-04 (modul egaligi ziddiyati), IR-05 (8 ta circular dependency) |
| Auth implementatsiyasi | Q-04 (SMS provider tanlanmagan), IR-10 (Telegram unlink qoidasi), IR-04 |
| Companies/Membership API | IR-15 (`POST /companies` kontrakti yo'q), IR-04 |
| Branches | IR-07 (branch CRUD API yo'q), D-09 tasdig'i |
| Catalog/Products | IR-03, IR-06 |
| Offers | D-09/D-11 tasdig'i, IR-08, IR-07 |
| Search | D-11, IR-03, D-05/TD-02, Q-15 |
| Promotions | IR-12, ODR-P01…P07 |
| Subscriptions/Payments | D-02, IR-11, Q-08 |
| Notifications/Telegram | Q-04, Q-14, ODR-B03 |
| Architecture Freeze | ADR-001…005 Proposed, D-01…D-11 Proposed, IR-04, IR-05 |
| Repo bootstrap (ADR closure) | ADR-001 remaining decisions (technical Lead selections closure pending) |
| Prisma production safety | TD-06 / Prisma issue #31144 — alohida gate, ochiq |

### Dependency'lar (asosiy zanjir)

```
Owner qarorlari (D-01/D-03/D-07/D-09/D-10/D-11, Q-04, Q-06, Q-08, Q-10, Q-11, Q-15, Q-16)
        ↓
IR-03 / IR-08 / IR-09 / IR-12 / IR-13 yopilishi
        ↓
Database Freeze → Initial Migration
        ↓
Backend Foundation modul skeleti (IR-04, IR-05 ham kerak)
        ↓
Auth (03) → Authorization/Multi-tenancy (06) → Companies (07) → Branches (08) → Catalog (09) → Offers (10) → Search/Pricing (11)
        ↓
Excel import + Promotions (12) → Admin (13) → Telegram/Notifications (14) → Testing/Security (15) → Launch (16)
```

---

## 4. Technical readiness

### 4.1 Database Freeze holati

**Fakt: NO-GO.** Register (§12) va Gate (§12) buni tasdiqlaydi.

- Schema draft: 10 model, 434 satr, muallif izohida "NOT FROZEN, NOT VALIDATED". `prisma validate` ishlamagan; `prisma` package yo'q.
- Migration yo'q.
- **Database Freeze preconditions (hujjatlardan):**
  1. **IR-02** — mavzusi/severity'si noma'lum topilma aniqlanishi (evidence gap).
  2. **IR-03** — `products` search ustunlari (`normalized_name`, `search_vector`, `search_text`) qarori va indekslarga moslashtirish.
  3. **IR-08** — quantity precision va formula kontrakti; promotion quantity precision va `min_order_qty` birligi.
  4. **IR-09** — NULL-distinct unique teshiklari (`search_synonyms`, `product_search_terms`, `import_job_errors`).
  5. **IR-12** — promotions `region_id` va `offer_id` qarori.
  6. **IR-13** — cross-table/enum invariantlar uchun guard egasi va testi.
  7. **D-01/D-09** (offer uniqueness/branch pricing), **D-03** (measurement), **D-07** (lifecycle/freshness), **D-10** (UZS-only), **Q-11** (branch-scoped staff), **Q-06/Q-10** (retention), **D-05/TD-02** (search projection).
- Identity/tenancy 10 modeli hujjatga ko'ra barqarorroq, lekin 02.43 auditi 10 ta muammo qayd etdi (C1–C3, H1–H4, M1–M3, L1) va ular hali tuzatilmagan.

### 4.2 Identity readiness

**Fakt: hujjat qarorlari yopilgan, implementatsiya va schema mosligi yo'q.**

- 8 ta Identity qarori approved (2026-12-14): refresh token oilasi = UserSession, Super Admin bootstrap, deleted phone reuse, refresh retention, RBAC ownership, moderator individual grant, moderator/dealer conflict, Super Admin 2FA. `Q-Identity-05` distribyutor STIR scope'i open.
- Prisma draft audit (02.43): **0 to'liq mos, 4 qisman mos, 2 ifodalanmaydi, 2 texnik dizayn**; C1–C3, H1–H4, M1–M3, L1 ochiq taklif holida.
- Auth kodi yo'q: OTP, JWT, refresh rotation, session, RBAC guard, password hash — hech biri implementatsiya qilinmagan. `env.ts` da JWT/OTP/COOKIE sxemasi yo'q (`hisobot.md` §21).
- SMS provider (Q-04) tanlanmagan.
- Task 02.44 (Identity schema delta proposal) hali bajarilmagan.

### 4.3 API readiness

**Fakt: faqat foundation tayyor; biznes API yo'q.**

- Mavjud: `/api/v1/health`, `/health/ready` (503 `database: not_configured`), error envelope (ODR-E01…E07), request-id, pino logging + redaction, config validatsiyasi, CORS allowlist, helmet, validation pipe.
- Yo'q: auth endpointlari, dealer/store/admin endpointlari, Swagger, rate limiter, idempotency, Prisma service.
- API contract hujjatlari to'liq, lekin 6+ ochiq blocker (IR-06, IR-07, IR-10, IR-11, IR-12, IR-15).

### 4.4 Frontend readiness

**Fakt: faqat public landing page tayyor.**

- `/` sahifasi: uz-Latn/ru, responsive (320–2560 px tekshirilgan), demo ma'lumotlar bilan search/filter/comparison UI.
- Visual QA: conditional pass; C-1 va H-1…H-4 `cbd3ed8` da tuzatilgan; L-4 (kichik matn) qisman tuzatilgan; ba'zi low-severity polish qoldiqlari bor.
- Auth, store account (`/account`), dealer cabinet (`/dealer`), admin panel (`/admin`) sahifalari yo'q.
- Backend API bilan hech qanday integratsiya yo'q (barcha ma'lumot static demo).

### 4.5 Telegram bot readiness

**Fakt: boshlanmagan.**

- Bot kodi, webhook, xabar yuborish, kontakt/notification oqimi yo'q.
- Telegram Mini App owner qarori bo'yicha **optional/deferred**, MVP majburiy emas (ADR-004 Proposed).
- TZ talab qiladigan Telegram contact va notifications MVP scope'da, lekin implementatsiya yo'q.
- Ochiq qarorlar: Q-04 (SMS vs Telegram `requestContact`), Q-14 (notification cadence), IR-10.

### 4.6 Deployment readiness

**Fakt: deyarli yo'q.**

- Mavjud: CI workflow (GitHub Actions), `.env.example`, health/ready endpointlar, deployment/backup/monitoring hujjatlari (`docs/infrastructure/`).
- Yo'q: `Dockerfile`, `docker-compose.yml` (PostgreSQL 18), Nginx konfiguratsiyasi, staging/production muhit, deploy pipeline, Prisma migrate deploy, seed skriptlar, monitoring integratsiyasi (Sentry — O-2 open), storage vendor (O-3 open), trusted proxy sozlamasi, backup/restore amaliyoti.
- Q-09 (RPO/RTO) open; Q-06/Q-08/Q-10 seed va retention qarorlari open.

### 4.7 Testing readiness

**Fakt**

| Tekshiruv | Holat |
|---|---|
| Unit/API test (Vitest) | 155 test PASS: shared 2, api 153 |
| E2E browser (Playwright) | Landing uchun qo'lda/audit skriptlari ishlatilgan; loyiha test suite'ida yo'q |
| DB integration (Testcontainers) | Yo'q — DB va Prisma Client ulanmagan |
| IDOR / security testlari | Yo'q (RM-19 open) |
| Search benchmark | O'lchanmagan (RM-18 open) |
| Boundary/manifest testlari | PASS — 12 + 11 salbiy test |
| Lint | PASS |
| Typecheck | Shared/web PASS; api build'siz FAIL (shared dist yo'q); pnpm orqali engine xatosi (lokal Node 24.13) |

**Taxmin:** DB integratsiya va Playwright suite'lari alohida sozlash ishi talab qiladi; hozirgi `vitest` konfiguratsiyasi faqat source-level testlarni qoplaydi.

---

## 5. MVP scope

### 5.1 MVP uchun majburiy funksiyalar (manba: `docs/requirements/MVP_SCOPE.md`, TZ §15)

| # | Funksiya | Holat |
|---|---|---|
| 1 | Store va dealer ro'yxatdan o'tishi | Yo'q |
| 2 | Admin tomonidan dealer verification | Yo'q |
| 3 | Kanonik mahsulot katalogi | Yo'q (schema draft qismi bor, migration yo'q) |
| 4 | Mahsulot qidirish va filtrlash | Landing'da faqat demo UI; backend yo'q |
| 5 | Diler narxlari va offerlar | Yo'q |
| 6 | Telefon va Telegram orqali diler bilan bog'lanish | Yo'q |
| 7 | Excel orqali mahsulot yuklash | Yo'q |
| 8 | Promotions moduli | Yo'q |
| 9 | Hudud filtri | Landing'da demo; backend yo'q |
| 10 | Dealer cabinet | Yo'q |
| 11 | Admin panel | Yo'q |
| 12 | Contact statistikasi | Yo'q |
| 13 | Narx yangiligi nazorati (freshness) | Yo'q |
| 14 | Responsive web dizayn | Landing qismi bor; qolgan sahifalar yo'q |

Shuningdek MVP scope'da diler obunalari va manual to'lov tasdiqi bor — ikkalasi ham yo'q.

### 5.2 Hali implementatsiya qilinmagan funksiyalar

Yuqoridagi 14 ta majburiy funksiyaning 14 tasi to'liq emas: faqat #14 (responsive landing) va qisman #4/#9 (faqat demo UI) mavjud. Backend'da biznes funksiya umuman yo'q.

### 5.3 MVP'ni bloklaydigan muammolar

1. **Database Freeze NO-GO** — schema drafti muzlatilmagan, migration yo'q; 29 owner qarori pending.
2. **Architecture Freeze NO-GO** — IR-04 (modul egaligi) va IR-05 (8 circular dependency).
3. **Barcha ADR'lar Proposed** — texnologiya qarorlari rasman yopilmagan.
4. **Auth/Identity implementatsiyasi yo'q** — barcha protected funksiyalarning asosi yo'q.
5. **Biznes modullar yo'q** — katalog, offer, qidiruv, import, admin, obuna, Telegram.
6. **Deployment artefaktlari yo'q** — Docker/Nginx/staging/backup yo'q.
7. **Ochiq biznes qarorlari** — Q-04 (SMS), Q-08 (Free plan), Q-06/Q-10 (retention), Q-09 (RPO/RTO), ODR-P/B oilalari.

---

## 6. 20–25-dekabr muddatiga realistik baho

### Fakt

- Bugun 2026-12-16. Pilotgacha **4–9 kun** qolgan.
- Hozircha 0 ta MVP biznes funksiyasi ishlaydi; 14 ta majburiy funksiyadan hech biri end-to-end tayyor emas.
- Database Freeze NO-GO; Initial Migration NO-GO; Backend module skeleton bloklangan.
- `DEVELOPMENT_ROADMAP.md` MVP uchun 12–16 hafta (10 bosqich) deb baholaydi; hozirgacha faqat Stage 1 (poydevor) va landing bajarilgan.

### Taxmin

- Qolgan ish hajmi (DB schema + migration + auth + RBAC + catalog + offers + search + import + promotions + admin + subscriptions + Telegram + deployment + testing) 9 kun ichida bajarilmaydi. Mavjud hujjat va kod holatiga ko'ra 2026-12-20…25 piloti **texnik jihatdan amalga oshirib bo'lmaydi**.
- 29 ta owner qarori va 2 ta freeze gate yopilmaguncha biznes kod yozish ham rasman boshlanmaydi.

### Tavsiya

- Pilot sanasi qayta rejalashtirilsin yoki pilot doirasi aniq toraytirilib, alohida owner qarori bilan qayta belgilansin (bu auditda qaror qabul qilinmaydi).
- Eng qisqa yo'l: freeze blokerlarini yopish → DB migration → Auth + Companies/Branches → Catalog + Offers + Search → minimal read-only store katalog + dealer offer kiritish + admin verification → Telegram contact. Bu ham bir necha hafta talab qiladi.
- Agar 20–25 dekabrda faqat demo/pitch bo'lsa, landing + hujjatlar ko'rsatilishi mumkin, lekin u MVP pilot emas.

---

## 7. MVP uchun critical path

1. **Owner qarorlari** — D-01, D-03, D-07, D-09/D-10/D-11, Q-06/Q-10/Q-11, search projection (D-05/TD-02), promotions ODR-P oilasi (pilot scope uchun minimal).
2. **Freeze blokerlarini yopish** — IR-02, IR-03, IR-08, IR-09, IR-12, IR-13; IR-04, IR-05; ADR closure.
3. **Identity schema delta (02.44)** — C1–C3, H1–H4, M1–M3 tuzatishlari; Prisma config, `prisma validate`, shadow DB.
4. **Database Freeze → Initial Migration** — barcha MVP jadvallari, partial indexlar, CHECK'lar, extensionlar.
5. **Backend foundation modul skeleti** + Auth (OTP, JWT, refresh rotation, session) + Authorization/RBAC (`X-Company-Id`, deny-default).
6. **Companies → Branch → Catalog → Offers → Search/Pricing** — MVP yadrosi.
7. **Excel import + Promotions + Subscriptions (manual payment)**.
8. **Admin panel + Dealer cabinet + Store account** frontend.
9. **Telegram contact/notifications bot**.
10. **Deployment + backup + monitoring + security/IDOR/E2E testlari**.

---

## 8. Keyingi 3 ta eng muhim task

1. **Owner qarorlar paketini yopish va Database Freeze preconditions'ni bajarish** (D-01, D-03, D-07, D-09/D-10/D-11, IR-02/03/08/09/12/13). Bu barcha keyingi DB va backend ishlarining kirish eshigi.
2. **IR-04 va IR-05 ni yopish** — modul egaligini (company_members, company_branches, export_jobs, user_permissions) va circular dependency yo'nalishlarini qaror bilan belgilash; keyin modul skeletonini boshlash.
3. **Task 02.44 — Identity schema delta va Prisma foundation** — 02.43 audit topilmalarini (C1–C3, H1–H4, M1–M3) schema draftiga qo'llash, `prisma.config.ts`, `prisma validate` va migration workflow'ni sozlash. Bu Initial Migration va Auth implementatsiyasining bevosita oldi.

---

## 9. Audit cheklovlari

- Read-only rejim: build, `prisma validate`, migration yoki DB ulanish ishga tushirilmadi. `apps/api` typecheck natijasi shared `dist` yo'qligi sababli build'siz tekshirildi.
- Lokal Node versiyasi (24.13.0) repo talabidan (>=24.15.0) past bo'lgani uchun `pnpm typecheck`/`pnpm test` pnpm darajasida to'xtadi; testlar va typecheck to'g'ridan-to'g'ri binary orqali tekshirildi.
- Remote CI natijasi, staging/production muhit va tashqi servislar (SMS, Telegram, storage) tekshirilmadi — ular hali sozlanmagan.
- Hujjatlarda mavjud bo'lmagan qarorlar tasdiqlanmadi; barcha baholar hujjat va repository daliliga asoslanadi.
