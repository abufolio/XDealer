# XDealer — Loyiha tahlili hisoboti

> Fayl: `hisobot.md` (loyiha ildiz papkasida; `docs/` dan tashqarida)
> Sana: 2026-12-10
> Tahlil manbasi: `docs/` hujjat to‘plami (75 ta markdown), `XDealer_Texnik_Topshiriq_TZ.pdf` (23 sahifa),
> `git` tarixi (5 ta commit), arxitektura review (2026-12-04) va Owner Decision Register (2026-12-08).

---

## 1. Ijro xulosasi

**XDealer** — O‘zbekistonda (ilk region: Namangan) FMCG tovarlari uchun B2B katalog platformasi. Do‘konlar
dilerlar bilan bir katalogda birlashadi: store mahsulotni qidiradi, dilerlarning narxlarini taqqoslaydi,
hudud bo‘yicha filtrlab, telefon/Telegram orqali to‘g‘ridan-to‘g‘ri bog‘lanadi. MVP’da buyurtma/to‘lov,
yetkazib berish, ombor, nasiya, diler-diler savdosi **yo‘q**; diler obunalari va manual to‘lov tasdiqi
MVP’da bor.

Loyiha **documentation-first**: hozirgacha hech qanday ilova kodi yozilmagan, faqat texnik hujjatlar va
TZ asosidagi analiz. DB schema loyihalangan, lekin implement qilinmagan.

Arxitektura review (2026-12-04) natijasi: **4 ta critical, 8 ta high, 11 ta medium, 3 ta low** topilma.
Barcha critical topilmalar remediation qilingan (hujjat darajasida). Umumiy verdict: **conditionally ready**
(schema implementation uchun shartli tayyor), 3 ta bloklovchi biznes qaror (Q-01/Q-02/Q-03) owner tasdig‘ini kutmoqda.

Owner Decision Register (2026-12-08) bo‘yicha: **Database Freeze — NO-GO**. 29 ta owner qaror kartasi va
16 ta texnik qaror. Faqat bitta owner qarori tasdiqlangan: O-1 (`ODR-A01`) — MVP bootstrap uchun cache/queue backend
tanlanmaydi. Boshqa owner qarorlari hali tasdiqlanmagan.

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
| Texnik holat | Hujjatlar baseline v1.2 + arxitektura review + P0 analiz (2026-12-04). Kod yo‘q. |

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

**Owner-approved:**
- ORM: Prisma
- Prisma ORM 7.x Stable
- Node.js 24 LTS

**Technical Lead tanlagan; ADR closure kutilmoqda:**
- NestJS 12
- PostgreSQL 18
- pnpm 12 + pnpm Workspace
- Vitest, Supertest, Testcontainers (PostgreSQL 18), Playwright
- Prisma Migrate (reviewed custom SQL)
- Redis/BullMQ — workload asoslangunga qadar kechiktirilgan

**Boshqa ADR’lar (ADR-001…ADR-005)** — Proposed holatida, owner tasdig‘i kutilmoqda.

---

## 5. Arxitektura tamoyillari

- Modular monolith (NestJS), SOLID, aniq modul chegaralari.
- DB integrity, xavfsiz authN/authZ, company-level isolation.
- API versioning (`/api/v1`), markazlashtirilgan xatolar, structured + audit logging.
- Background jobs (BullMQ) — import, notification, export.
- Testability, maintainability, premature complexity’siz scalability.

Modullar: 27 ta NestJS modul (qidiruv Products ichida service sifatida). Bitta Next.js app: `apps/web`
(public store `/`, store account `/account`, dealer `/dealer`, admin `/admin`).

---

## 6. Asosiy biznes entitilar

`users`, `companies`, `company_members`, `company_branches`, `stores`, `dealers`, `products`,
`product_barcodes`, `dealer_offers`, `offer_regions`, `offer_price_history`, `promotions`, `regions`,
`districts`, `contact_events`, `searches`, `plans`, `subscriptions`, `subscription_payments`,
`advertisements`, `complaints`, `notifications`, `audit_logs`, `system_settings`.

8 ta rol: Store, Dealer, Admin, Moderator + company-scoped rollar.

---

## 7. Kritik biznes qoidalari (hech qachon buzilmasin)

1. **Product ≠ Dealer Offer.** Bitta kanonik mahsulot; ko‘p takliflar.
2. **Takroriy mahsulot yo‘q.** Barcode/brand/size bo‘yicha moslashtirish; noaniq → moderator.
3. **Pul `DECIMAL(14,2)`** + alohida currency; FLOAT ishlatilmaydi.
4. **Faqat mos unitlarni taqqoslash.** Har mahsulot bitta `dimension` (count/mass/volume) + `base_unit` + `base_quantity`;
   box taklif `pack_quantity` base unitlarda. Mass va volume hech qachon taqqoslanmaydi.
5. **Freshness:** 0–3 kun yangi, 4–7 kun yangilash tavsiya, 8–14 kun eskirgan, 15+ kun chiqarilgan; sozlanadi.
6. **Tasdiqlanmagan dilerlar public qidiruvda ko‘rinmaydi.**
7. **Diler faqat o‘z takliflarini o‘zgartira oladi.** Store diler ma’lumotini o‘zgartira olmaydi.
8. **Har bir narx o‘zgarishi tarixga yoziladi.**
9. **Takliflari bor mahsulotlar arxivlanadi, hard-delete qilinmaydi.**
10. **Company isolation:** har bir company-scoped query `company_id` ni membership’dan oladi.

---

## 8. Arxitektura review topilmalari (2026-12-04)

Severity: CRITICAL (schema yoki TZ’ni buzadi), HIGH (xavfsizlik/ambiguous contract), MEDIUM (rework), LOW (hygiene).

### 8.1 Critical (4 ta)

| ID | Topilma | Tavsif |
|---|---|---|
| AR-01 | Offer uniqueness branch pricing’ni bloklaydi | `UNIQUE (dealer_id, product_id, price_type)` global — filial narxi imkonsiz. TZ §14.4 branch-linked price’ga ruxsat beradi. **Yechim:** partial unique indexes (company-wide va branch scope). |
| AR-02 | `dealer_id` conflates `companies` va `dealers`; `dealers.status` yo‘q | FK ikki jadvalga ishora qiladi; verification implement qilib bo‘lmaydi. **Yechim:** company owner bo‘lsin; `dealers` pure 1:1 profile. |
| AR-03 | Subscription lifecycle undefined; `pending_payment` subscription status emas | 3 ta flow `subscription(status=pending_payment)` yozadi, lekin enum’da yo‘q. **Yechim:** ikki state machine: subscription `pending_activation` + payment `pending`. |
| AR-04 | Measurement model multipack/volume’ni ifodalay olmaydi | `units_per_box` faqat box→piece; 12×1.5 L box normalizatsiya qilib bo‘lmaydi; mass/volume bir guruhga qo‘yilgan. **Yechim:** dimension/base_unit/base_quantity/pack_quantity, read-time normalize. |

### 8.2 High (8 ta)

| ID | Topilma |
|---|---|
| AR-05 | `X-Company-Id` uch xil ziddiyatli yo‘l bilan belgilangan (IDOR riski). Yechim: selector only, membership check. |
| AR-06 | Telegram `initData`: replay/revocation to‘liq emas; raw `initData` persist qilinmasligi kerak. |
| AR-07 | Search: normalization, synonym/alias storage, barcode normalization, measurable acceptance yo‘q. |
| AR-08 | `user_permissions` referenced lekin jadval yo‘q. |
| AR-09 | `dealer_service_regions` va `offer_regions` overlap, invariant yo‘q. |
| AR-10 | Barcode merge conflicts under-specified. |
| AR-11 | Offer state duplicated: `status` vs `freshness` ziddiyat. Yechim: `status ∈ {active, archived}`, `freshness` derived. |
| AR-12 | Soft delete global qo‘llanilgan; append-only jadvallarda noto‘g‘ri. Per-table policy. |

### 8.3 Medium (11 ta) va Low (3 ta)

Medium: money derived values (AR-13), plans.limits schema (AR-14), module count mismatch (AR-15, 27 vs 25),
audit redaction/retention (AR-16), notifications untyped (AR-17), promotions offer link (AR-18), missing
constraints/indexes (AR-19), API contract gaps (AR-20), document counts stale (AR-21), phantom `dealer_staff_invites`
va unused `cities` (AR-22), `recently_viewed` N undefined (AR-23).

Low: terminology drift (AR-24), glossary FTS as definition (AR-25), `updated_at` convention (AR-26).

---

## 9. Arxitektura qarorlari (D-01…D-11) — barchasi Proposed

| ID | Qaror | Status |
|---|---|---|
| D-01 | Offer ownership & uniqueness: company-owned, optional branch, two partial unique indexes, drop `price_type` from key | Proposed |
| D-02 | Subscription & payment: two state machines, `pending_activation`, one-live-subscription index | Proposed |
| D-03 | Measurement: dimension/base_unit/base_quantity/pack_quantity, read-time normalize, 6 dp half-up | Proposed |
| D-04 | `X-Company-Id` selector, not auth source | Proposed |
| D-05 | Search PostgreSQL MVP; aliases/synonyms become data | Proposed |
| D-06 | Telegram `initData`: transient, `auth_method`, replay cache, revocation | Proposed |
| D-07 | Offer lifecycle vs freshness separate | Proposed |
| D-08 | Per-table deletion mechanics | Proposed |
| D-09 | Branch pricing optional (hybrid) — Q-01 | Proposed |
| D-10 | UZS-only MVP, currency column retained — Q-02 | Proposed |
| D-11 | Eligible branch first, company-wide fallback — Q-03/Q-16 | Proposed |

Hech biri Accepted emas; faqat owner qabul qila oladi.

---

## 10. Owner Decision Register (2026-12-08)

- **Database Freeze: NO-GO.**
- 29 ta owner qaror kartasi (18 legacy ID + 11 yangi ODR ID), 32 ta ID (3 juftlik bittadan kartada).
- **O-1 (`ODR-A01`) owner tasdiqlangan:** MVP bootstrap uchun cache/queue backend tanlanmaydi; Redis/BullMQ faqat alohida asoslangan qaror bilan qaytadi.
- 16 ta texnik qaror (D-04…D-08, TD-01…TD-11).
- 27 ta owner approval log qatori (barchasi bo‘sh).
- 16 ta texnik disposition log qatori (TD-06 va TD-08…TD-11 to‘ldirilgan; qolganlari bo‘sh).

**Owner qarorlari (asosiy):**
- D-01 (offer uniqueness cardinality), D-02 (paid activation), D-03 (price comparison), D-09/Q-01 (branch pricing),
  D-10/Q-02 (currency), D-11/Q-03/Q-16 (resolution + out-of-stock matrix), Q-04 (SMS vs Telegram), Q-05 (moderator conflict),
  Q-06 (personal data retention/legal), Q-07 (ad monetization), Q-08 (Free vs trial), Q-09 (RPO/RTO), Q-10 (price history retention),
  Q-11 (staff branch scope), Q-12 (public price history), Q-14 (freshness cadence), Q-15 (branch ranking),
  ODR-P01…P07 (promotions), ODR-B01 (min order basis), ODR-B02 (import errors), ODR-B03 (stale visibility).

**O-1 / Redis-BullMQ yangilanishi (2026-12-12):**

- Owner O-1 qarorini tasdiqladi; u `ODR-A01` sifatida `OWNER_DECISION_REGISTER.md` §3 da yozildi (boshqa qaror statusi o‘zgarmadi).
- `ADR-001` §A–§E bo‘limlariga ajratildi: approved, Technical Lead selections, deferred cache/queue, frontend baseline, future gates. Status `Proposed` qoldi.
- 12 hujjatdagi Redis/BullMQ matni deferral siyosatiga moslandi; readiness va monitoring endi Redis’ga bog‘liq emas.
- `BACKGROUND_JOBS.md` dagi noto‘g‘ri `[ARCHITECTURE_DECISION]` yorlig‘i olib tashlandi; durable job talablari saqlandi.
- Ochiq owner qarorlari: O-2 (Sentry), O-3 (storage vendor), O-4 (Technical Lead delegation).
- Bloklovchilar o‘zgarmadi: Database Freeze NO-GO, Prisma #31144 (TD-06), TD-03, migration va schema implementatsiyasi.

**Promotion dependency sequence:** `P01 → P02 → P06 → P07 → P03 → P04 → P05`.

**Database Freeze blocker’lar (whole logical schema):** IR-03 (search columns), IR-08 (quantity precision), IR-09 (NULL-distinct),
D-01/D-09, D-03, D-07, D-08/Q-06/Q-10, D-10, Q-11, search projection (D-05/TD-02).

---

## 11. Hujjatlar va tuzilma

- 75 ta markdown hujjat, 14 ta katalog (`docs/`).
- Asosiy hujjatlar: `README.md`, `AI_CONTEXT.md`, `PROJECT_OVERVIEW.md`, `GLOSSARY.md`, `DOCUMENTATION_AUDIT.md`,
  `CHANGELOG.md`, `XDealer_Texnik_Topshiriq_TZ.pdf`.
- Subkataloglar: requirements (6), architecture (6), database (5), backend (6), frontend (5), api (6), ui-ux (3),
  integrations (5), infrastructure (6), testing (3), roadmap (3), decisions (5), architecture-review (10).
- Hech qanday bo‘sh fayl; ilova kodi, `package.json`, migration yoki dependency yo‘q.

---

## 12. Nofunksional talablar (NFR)

- Qidiruv: 300–500 ms (target, lekin benchmark dataset/protokol hali yo‘q — AR-07).
- Masshtab: Namangan → butun O‘zbekiston.
- Xavfsizlik: initData verification, OTP limitlar, refresh rotation, cross-company access 404, audit logging,
  rate limiting, secrets env’da, HTTPS, CSRF/CORS.
- Testlar: Unit (Vitest), API (Supertest), DB integration (Testcontainers + PG18), E2E (Playwright) — selected,
  ADR closure kutilmoqda. Prisma issue #31144 alohida production safety gate.

---

## 13. Integratsiyalar

- Telegram: diler kontakti va TZ talab qilgan notification’lar MVP’da. Mini App optional/deferred.
- SMS: provider tanlanmagan (open question).
- Map: 2GIS/Yandex/Google tanlanmagan (open question).
- To‘lov: manual tasdiq MVP’da; avtomatik provider phase 2 (TZ §11.2 schema/backend readiness talab qiladi).
- Storage, maps — hujjatlarda qamrab olingan.

---

## 14. Readiness (tayyorlik)

| Dimension | Before review | After remediation |
|---|---|---|
| Business requirement fidelity | Ready | Ready |
| Entity identity | Not ready | Ready |
| Constraints & indexes | Not ready | Ready (D-09…D-11 pending) |
| Measurement & financial precision | Not ready | Ready |
| Subscription lifecycle | Not ready | Ready |
| Authorization model | Ready with contradiction | Ready |
| Telegram security | Partial | Ready with test cases |
| Search | Not verifiable | Ready with benchmark protocol |
| Operability/observability | Adequate | Adequate |

**Verdict:** arxitektura bitta developer + AI yordamida implement qilishga yaroqli, **P0 item’lar hal qilingandan keyin**.
Production-ready emas: kod, migration, measurement yo‘q.

Database implementation uchun exit criteria:
1. RM-01…RM-13 Done (hujjat).
2. RM-14/RM-15/RM-16 owner tomonidan javob berilgan, yoki documented `[PROPOSED]` default’lar aniq qabul qilingan.
3. Consistency grep check’lar o‘tgan.
4. ADR-003 va ADR-005 qayta ko‘rib chiqilgan.

---

## 15. Tavsiya etilgan keyingi qadamlar

1. Owner uchrashuvini o‘tkazish va qolgan 28 ta owner qaror kartasini (D-01…D-03, D-09…D-11, Q-04…Q-12, Q-14…Q-16,
   ODR-P01…P07, ODR-B01…B03) hal qilish — `OWNER_DECISION_REGISTER.md` §9 sequence bo‘yicha.
2. Promotion qarorlarini `P01 → P02 → P06 → P07 → P03 → P04 → P05` tartibida yopish.
3. P0 bloklovchilarni (D-01/D-09, D-03, D-07, D-08/Q-06/Q-10, D-10, Q-11, search projection) hal qilish.
4. ADR-001 closure va Prisma #31144 gate’ni yopish (TD-06).
5. Shundan keyin DB schema implementatsiyasini boshlash (Prisma migrate + custom SQL replay + shadow DB verification).
6. IDOR + company-scope test suite (RM-19) va Telegram verification tests (RM-20) ni implementatsiya qilish.
7. Search normalization pipeline + 14-case corpus (RM-17) va benchmark (RM-18).

---

## 16. Tahlil cheklovlari

- Loyiha kod yo‘q; tahlil faqat hujjatlar va TZ asosida.
- Legal, SMS/map provider, RPO/RTO hali tanlanmagan.
- Performance raqamlari target, o‘lchov yo‘q.
- Hech qanday test ishga tushirilmagan (kod mavjud emas).

---

## 17. Xulosa

XDealer — hujjat darajasida puxta tayyorlangan, arxitektura review orqali ichki ziddiyatlar tozalangan B2B FMCG
katalog platformasi. Asosiy texnik model (Product ≠ Offer, unit normalization, subscription state machine,
company isolation, search) aniq va implement qilishga yaroqli. Qolgan ish: owner biznes qarorlarini qabul qilish
(29 ta karta, shundan 1 tasi — O-1 — tasdiqlangan), ADR closure va Prisma safety gate, shundan keyin DB schema va kod implementatsiyasi. Hozirgi
holat: **conditionally ready for schema implementation; Database Freeze — NO-GO**.
