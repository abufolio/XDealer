# XDealer — Owner Decision Register

- **Maqsad:** biznes egasi ko‘rib chiqishi kerak bo‘lgan qarorlarni texnik qarorlar va keyinga qoldirilgan scope’dan ajratish.
- **Holat:** O-1 (`ODR-A01`), PostgreSQL development muhiti arxitekturasi (`ODR-A02`), HTTP error contract qarorlari `ODR-E01`…`ODR-E08`, rate limiting qarorlari `ODR-R01`…`ODR-R07`, Identity & Tenancy qarorlari `Q-Identity-01`…`Q-Identity-04` hamda `Q-Identity-06`…`Q-Identity-09`, Admin Panel qarorlari `ODR-ADMIN-01`…`ODR-ADMIN-13` va Telegram authentication qarorlari `ODR-TGAUTH-01`…`ODR-TGAUTH-06` owner tomonidan tasdiqlangan; `Q-Identity-05` faqat Dealer scope’ida shartli tasdiqlangan. 2027-01-02: D-03, D-09/Q-01, D-10/Q-02, D-11/Q-03/Q-16, Q-12, Q-14 va ODR-B03 owner tomonidan tasdiqlandi. Bu hujjat boshqa hech bir qarorni `Accepted` deb belgilamaydi. **2026-12-19:** Project Owner Identity/Tenancy Prisma schema scope'ini 10 modeldan 14 model + 1 enum ga kengaytirishni tasdiqladi; bu schema scope qarori, Database Freeze yoki boshqa gate statusini o'zgartirmaydi.
- **Sana:** 2026-12-08; oxirgi owner tasdig‘i 2027-01-02 (`ODR-TGAUTH-02`…`ODR-TGAUTH-06`).
- **Database Freeze:** **NO-GO**.

## Delegated MVP working baseline (cross-reference)

A delegated MVP working baseline exists in
`docs/architecture-review/MVP_DOMAIN_BASELINE.md`. It is **not** a set of formally owner-approved ODR decisions and does
not change the status of any entry in this register. Unresolved entries (including ODR-B01, ODR-B03, Q-16 and others)
remain unresolved here; the baseline records the delegated working choices used for documentation and implementation
planning. Do not read the baseline as formal owner approval.

## 1. Ijro xulosasi

Quyidagi owner bo‘limida **73 ta qaror kartasi** bor. Ular ikkiga bo‘linadi:

- **18 ta legacy manba-ID kartasi:** D-01…D-03, D-09…D-11, Q-04…Q-12, Q-14…Q-16.
- **55 ta yangi register kartasi:** ODR-A01 (approved), ODR-A02 (approved, 2026-12-18), ODR-P01…P07, ODR-B01…B03, ODR-E01…E08 (approved, 2026-12-13), ODR-R01…R07 (approved, 2026-12-13), Q-Identity-01…Q-Identity-04 va Q-Identity-06…Q-Identity-09 (approved, 2026-12-14), Q-Identity-05 (shartli, 2026-12-14 — distribyutor scope’i ochiq), ODR-ADMIN-01…ODR-ADMIN-12 (approved, 2026-12-31), ODR-ADMIN-13 (approved, 2027-01-01), ODR-TGAUTH-01…ODR-TGAUTH-06 (approved, 2027-01-02).

Kartalar **76 ta IDni** ifodalaydi: D-09/Q-01, D-10/Q-02 va D-11/Q-03 juftliklari bittadan kartada yuritiladi, shu sababli
kartalar soni IDlar sonidan 3 ta kam. “33” hech qachon mavjud bo‘lgan legacy owner kartalari soni emas va bu hujjatda
shunday raqam sifatida ishlatilmaydi. D-04…D-08 texnik qarorlar sifatida boshqa bo‘limga o‘tkazilgan, Q-13 esa TZ §15’da
allaqachon MVP’dan tashqarida belgilangan. Texnik qarorlar bo‘limida 19 ta item bor: D-04…D-08, TD-01…TD-14.

Karta, manba ID va log qatori — uch xil o‘lchov; ular teng bo‘lishi shart emas:

| O‘lchov | Soni | Izoh |
|---|---:|---|
| Owner kartalari | 73 | 18 legacy + 33 ODR + 9 Q-Identity + 13 ODR-ADMIN + 6 ODR-TGAUTH |
| Kartalardagi IDlar | 76 | 21 manba ID + 33 ODR ID + 9 Q-Identity ID + 13 ODR-ADMIN ID + 6 ODR-TGAUTH ID |
| §10 owner approval log qatorlari | 27 | Q-16 alohida qator emas, `D-11 / Q-03 / Q-16` qatoriga birlashtirilgan |

Q-16 o‘z kartasiga ega, lekin logda D-11 qatorida yuritiladi; qator sonini tenglashtirish uchun takroriy Q-16 qatori
qo‘shilmaydi.

Owner uchrashuvida birinchi navbatda MVP scope o‘zgarishi bor-yo‘qligi, branch offer siyosati, price-comparison ma’nosi,
offer visibility va promotions qarorlari ko‘riladi. Uchrashuv yakunida faqat owner qarorlari logi to‘ldiriladi. Technical
Lead/Architect o‘z qarorlarini alohida disposition log’da yuritadi.

### Qarorlar inventari

| Toifa | Soni | Tarkibi |
|---|---:|---|
| Jami register item/card | 93 | 73 owner + 19 technical + Q-13 bo‘yicha 1 scope qaydi |
| Haqiqiy pending owner qarorlari | 22 | D-01, D-02; Q-04…Q-11, Q-15, Q-16; ODR-P01…P07; ODR-B01, ODR-B02; Q-Identity-05 (faqat distribyutor scope’i). O-1 (`ODR-A01`), ODR-A02, `ODR-E01`…`ODR-E08`, `ODR-R01`…`ODR-R07`, `Q-Identity-01`…`Q-Identity-04`, `Q-Identity-06`…`Q-Identity-09`, `ODR-ADMIN-01`…`ODR-ADMIN-13` va `ODR-TGAUTH-01`…`ODR-TGAUTH-06` approved, pending emas |
| Yangi register owner IDs | 55 | ODR-A01, ODR-A02, ODR-P01…P07, ODR-B01…B03, ODR-E01…E08, ODR-R01…R07, Q-Identity-01…Q-Identity-09, ODR-ADMIN-01…ODR-ADMIN-13 va ODR-TGAUTH-01…ODR-TGAUTH-06; register-only IDs |
| Owner kartalaridagi manba/register IDlari | 76 | 21 manba ID (D/Q) + 33 ODR ID + 9 Q-Identity ID + 13 ODR-ADMIN ID + 6 ODR-TGAUTH ID; 3 juftlik bittadan kartada |
| Technical Lead / Architecture qarorlari | 19 | D-04…D-08; TD-01…TD-14 |
| Kechiktirilgan ish oqimlari | 2 | Mini App authentication (D-06 doirasidagi keyingi scope); avtomatik provider webhook/receipt (TD-05) |
| TZ’da oldindan belgilangan scope item | 1 | Q-13: MVP’da goods ordering/payment yo‘q (TZ §15) |
| Legal yoki tashqi ekspert input’i zarur bo‘lgan owner kartalari | 3 | Asosiy basis legal bo‘lganlar: Q-05, Q-06, Q-10. Q-07 advertising/legal ko‘rigini talab qiladi, TD-05 provider fiscalization esa keyingi bosqichda legal/accounting ko‘rigini talab qiladi |

Counts are cards/items, not a claim that all source IDs are separate owner decisions. Q-01…Q-03 mos ravishda D-09…D-11
bilan bitta owner qarori sifatida yuritiladi. D-07/D-08 technical model va deletion mechanics; owner-facing stale visibility
qarori ODR-B03, retention esa Q-06/Q-10 ostida yuritiladi. §10 log 27 qator, chunki Q-16 D-11 qatoriga birlashgan —
bu yo‘qolgan qaror emas, birlashtirilgan yozuv.

`Q-Identity-03` va `Q-Identity-04` 2026-12-14 da tasdiqlangan. `Q-Identity-05` bo‘yicha owner shartli tasdiq bergan,
lekin TZ distribyutorni alohida subyekt deb ham, Dealer kategoriyasi deb ham aniq belgilamaydi (5-karta). Shu sababli
uning faqat Dealer scope’i hujjatlashtirilgan va distribyutor scope’i **open** bo‘lib qoladi; pending owner qarorlari
soni (29) shu bitta ochiq scope’ni sanaydi.

## 2. Dalil va status qoidalari

Manba ustuvorligi: `docs/XDealer_Texnik_Topshiriq_TZ.pdf` → owner tasdiqlagan qaror → amaldagi arxitektura/database/API
hujjatlari → Proposed ADR/review → Technical Lead tavsiyasi. TZ’da bo‘lmagan semantics texnik tavsiya bilan talabga
aylantirilmaydi.

- **Owner-approved:** amaldagi repository hujjatida tasdiq aniq qayd etilgan.
- **Proposed / Open / Unresolved:** hali owner tomonidan qabul qilinmagan yoki manbalar javobi yetarli emas.
- **Deferred:** tegishli funksiya hozirgi MVP scope’ida emas.
- **Recommendation:** qarorni yengillashtiruvchi fikr; approval emas.

Owner-approved decisions: Prisma ORM, Prisma 7.x Stable, Node.js 24 LTS, O-1 cache/queue deferrali (`ODR-A01`),
PostgreSQL development muhiti arxitekturasi (`ODR-A02`, 2026-12-18), HTTP error contract qarorlari `ODR-E01`…`ODR-E08` (2026-12-13), rate limiting siyosati `ODR-R01`…`ODR-R07` (2026-12-13), Identity & Tenancy qarorlari `Q-Identity-01`…`Q-Identity-04` va `Q-Identity-06`…`Q-Identity-09` (2026-12-14) va Admin Panel qarorlari `ODR-ADMIN-01`…`ODR-ADMIN-12` (2026-12-31), `ODR-ADMIN-13` (2027-01-01) va Telegram authentication qarorlari `ODR-TGAUTH-01`…`ODR-TGAUTH-06` (2027-01-02);
`Q-Identity-05` faqat Dealer scope’ida, shartli (2026-12-14).
Sentry (O-2), storage vendor (O-3) va Technical Lead delegation (O-4) hali open. NestJS 12, PostgreSQL 18, pnpm 12/Workspace,
Prisma Migrate va test stack ADR-001 bo‘yicha formal closure kutadi. Prisma issue #31144 alohida production safety gate.
Manbalar: `docs/decisions/ADR-001-TECHNOLOGY-STACK.md` — Context/Decision boundaries;
`docs/architecture-review/IMPLEMENTATION_READINESS_GATE.md` §§2–3, 16.

**Hech bir D-series Proposed statusi yoki Q-series Open statusi o‘zgartirilmaydi.** Ushbu registerdagi yangi `ODR-*` va
`TD-01`…`TD-14` IDlari faqat shu register uchun kuzatuv IDlaridir.

## 3. Owner qarorlari

Quyidagi kartalarda owner biznes natijani tanlaydi. Schema, index, API header, decimal encoding va transaction mexanikasini
Technical Lead/Architect alohida hujjatlashtiradi.

### ODR-A01 — MVP cache/queue backend siyosati (O-1)

- **Category:** Architecture / Operations / Cost.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-12 (yagona yozuv shu karta).
- **Source references:** `docs/decisions/ADR-001-TECHNOLOGY-STACK.md` §C; `docs/backend/BACKGROUND_JOBS.md`; TZ §§2.1, 8.3 (Redis — tavsiya, majburiyat emas).
- **Owner decision:** MVP bootstrap uchun umumiy cache backend ham, navbat (queue) backend ham tanlanmaydi. Redis/BullMQ faqat alohida asoslangan qaror bilan qaytishi mumkin; u qaror workload, operatsion talablar va xarajatni hujjatlashtiradi.
- **Mandatory requirements (saqlanadi):** durable job execution, retries, idempotency, persisted job status va failure recovery — Excel import/export implementatsiyasidan oldin. Distributed rate limiting multi-instance production’dan oldin hal qilinadi.
- **Scope:** bu qaror texnologiya tanlovi emas — deferral. Redis/BullMQ deployment, monitoring yoki readiness talabiga kirmaydi.
- **Consequences:** monitoring va readiness Redis’ga bog‘lanmaydi; Telegram/Mini App Redis’ga bog‘liq funksiyalar o‘z scope va architecture qarorlariga shartli qoladi.
- **Not:** bu qaror ADR-001 statusini `Accepted` qilmaydi va Database Freeze, migration yoki Prisma #31144 gate’larini ochmaydi.
- **Owner approval question:** yopilgan — javob yuqoridagi “Owner decision” bandi.

### ODR-A02 — PostgreSQL development muhiti arxitekturasi

- **Category:** Architecture / Development infrastructure.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-18 (yagona yozuv shu karta).
- **Decision authority:** Project Owner.
- **Source references:** Project Owner’s explicit direction, 2026-12-18; `docs/infrastructure/DOCKER.md` §1–§2, §5–§6;
  `docs/infrastructure/ENVIRONMENT_VARIABLES.md` §0–§1, §5–§6; `docs/architecture-review/IMPLEMENTATION_READINESS_GATE.md` §11.2;
  technical parameters in TD-09 and TD-12…TD-14.
- **Owner decision:** Development muhitida Docker ichida faqat PostgreSQL ishlaydi; API va Web Ubuntu host tizimida
  ishga tushiriladi. PostgreSQL faqat `127.0.0.1:5432` orqali ochiladi. Redis, MinIO, Nginx va boshqa qo‘shimcha
  servislar hozirgi development muhitiga kiritilmaydi. Asosiy database — `xdealer`; shadow database — `xdealer_shadow`.
  Shadow database faqat init SQL orqali yaratiladi va Prisma migration uchun alohida ruxsat berilmaguncha
  ishlatilmaydi. `.env` yagona local credential manbasi bo‘lib, Git’ga kiritilmaydi.
- **Technical parameters:** Image `postgres:18.7-trixie`, named volume `pgdata:/var/lib/postgresql`, port, healthcheck,
  restart policy va env fayl qoidalari TD-09 va TD-12…TD-14 da yozilgan.
- **Scope:** faqat local development muhiti. Production deployment, ADR statuslari, Database Freeze va Prisma migration
  ruxsati bu qaror bilan o‘zgarmaydi.
- **Consequences:** minimal local muhit faqat PostgreSQL container’dan iborat; API/Web hostda ishlaydi; shadow database
  mavjud bo‘lsa ham migration ruxsatigacha ishlatilmaydi.
- **Not:** bu karta ADR-001, ADR-003 yoki ADR-005 statusini `Accepted` qilmaydi; Database Freeze **NO-GO** bo‘lib qoladi;
  implementation yoki Compose faylini yaratish ruxsatini bermaydi.
- **Owner approval question:** yopilgan — javob yuqoridagi “Owner decision” bandi.

### D-01 — Offer uniqueness qoidasi

- **Category:** Data model / biznes cardinality.
- **Status:** Proposed; owner tasdig‘i kutilmoqda.
- **Source references:** `docs/architecture-review/ARCHITECTURE_DECISIONS.md` §D-01; `docs/database/DATABASE_RULES.md` §13.1;
  `docs/database/DATABASE_DESIGN.md` §3 `dealer_offers`; `docs/database/DATA_DICTIONARY.md` `dealer_offers`; TZ §§5.4, 14.4.
- **Business question:** bitta kompaniya/product/scope uchun nechta amaldagi offer bo‘lishi mumkin?
- **Current documented position:** bitta faol company-wide offer/company/product va bitta faol offer/branch/product taklif qilingan;
  uniqueness partial index’lari **Specified, not implemented**. Selling unit uniqueness key’iga kiritilmagan.
- **Options:** (1) bitta offer/scope/product; (2) bir necha offer, masalan selling unit bo‘yicha; (3) bitta offer, lekin narx pog‘onalari alohida modelda.
- **Technical consequences:** unique key va import duplicate handling tanlangan cardinality’ga moslanadi. Indexlarni Prisma 7’da ifodalash/SQL replay hali verify qilinmagan.
- **Business consequences:** bir dealerning qadoq yoki narx variantlari bitta offermi yoki alohida taklifmi — store list va dealer boshqaruviga ta’sir qiladi.
- **Technical Lead recommendation:** joriy one-offer-per-scope/product qoidasi MVP’da sodda; turli qadoq sotuvlari kerak bo‘lsa, alohida narx pog‘onasi modeli ko‘rib chiqilsin.
- **Dependencies:** avval D-09 branch scope’ini tanlash; D-11 public resolution’ga ta’sir qiladi.
- **Risk of postponement:** offer uniqueness va import duplicate prevention’ni ushbu feature uchun yakunlab bo‘lmaydi.
- **Owner approval question:** “Bir company/product uchun har bir tanlangan scope’da bitta amaldagi offer bo‘lsinmi, yoki selling unit/package bo‘yicha bir necha offerga ruxsat berilsinmi?”

### D-02 — Paid subscription qachon faollashadi?

- **Category:** Business / Billing.
- **Status:** Proposed; Q-08 bilan bog‘liq.
- **Source references:** `docs/architecture-review/ARCHITECTURE_DECISIONS.md` §D-02; `docs/database/DATABASE_RULES.md` §11;
  `docs/architecture-review/OPEN_QUESTIONS.md` §Q-08; `docs/integrations/PAYMENT_PROVIDERS.md` §§1–2; TZ §§11, 11.2, 15.
- **Business question:** MVP’da paid plan uchun qaysi holat access’ni faollashtiradi?
- **Current documented position:** manual payment MVP’da; hujjatlardagi proposal’da paid subscription `pending_activation`, payment `pending`, admin tasdig‘idan keyin active. Free/trial policy ochiq.
- **Options:** verified manual payment’dan keyin activation; bepul/trial access alohida; yoki owner belgilaydigan boshqa activation event.
- **Technical consequences:** alohida payment/subscription state machine va transaction — proposed implementation; bu biznes activation event’ini o‘zgartirmaydi.
- **Business consequences:** dilerning xizmatga qachon kirishi, trial’dan keyingi access va payment kutilayotgan holati.
- **Technical Lead recommendation:** manual payment verified bo‘lgandagina paid subscription’ni active qilish; technical state machine’ni alohida qaror sifatida saqlash.
- **Dependencies:** Q-08 Free/trial; D-10 currency. Provider webhook activation deferred.
- **Risk of postponement:** billing entitlement/API contract’ni MVP uchun to‘liq belgilab bo‘lmaydi.
- **Owner approval question:** “MVP’da paid subscription faqat admin manual payment’ni tasdiqlagandan keyin active bo‘lsinmi?”

### D-03 — Narxlarni mos o‘lchovda solishtirish

- **Category:** Business / Product data.
- **Status:** **Approved** — Owner selected base-quantity comparison (dona/kg/L with box content). Recorded 2027-01-02.
- **Source references:** `docs/architecture-review/ARCHITECTURE_DECISIONS.md` §D-03; `docs/database/DATABASE_RULES.md` §§1–2;
  `docs/backend/BUSINESS_LOGIC.md` §2; `docs/api/DEALER_ENDPOINTS.md` §3; TZ §§4.5, 5.3–5.4, 14.1.
- **Business question:** store turli qadoqdagi offer’larni qanday umumiy birlikda taqqoslaydi?
- **Current documented position:** proposed product model `dimension/base_unit/base_quantity`; offer `selling_unit`, box uchun `pack_quantity`. Box quantity jami base units; `piece` mass/volume productida `base_quantity` ishlatadi. Taqqoslash birligi dimension bo‘yicha piece/kg/L.
- **Options:** documented base-quantity comparison; eski `units_per_box` modeli; normalized price’ni saqlash va sinxronlash. TZ faqat qadoq miqdorini hisobga olib, bir xil o‘lchovda solishtirishni talab qiladi.
- **Technical consequences:** precision, scale, rounding, incompatible unit validation, import va API encoding — Technical Lead logical-schema/API review’da belgilaydi. Current proposal exact decimal va 6 fractional digits/half-up; bu owner tasdig‘i emas.
- **Business consequences:** “eng arzon” qiymat bir dona, kg yoki L narxini anglatadi; noto‘g‘ri qadoq kiritish store solishtirishini buzadi.
- **Technical Lead recommendation:** proposed base-quantity modelini qabul qilish; numeric precision/rounding’ni `docs/database/DATABASE_RULES.md` money policy bilan tekshirib, technical review’da yopish.
- **Dependencies:** D-01 uniqueness; ODR-B01 minimum-order basis mustaqil; search/import shu contract’ga bog‘liq.
- **Risk of postponement:** mahsulot/offer DTO, Excel import va store comparison bir xil ma’noda bo‘lmaydi.
- **Owner approval question:** “Store narxlarni mahsulot dimension’iga mos ravishda dona, kilogramm yoki litr narxida ko‘rsin va box tarkibini hisobga olsinmi?”

### D-09 / Q-01 — Branch-specific pricing scope

- **Category:** Business / Data model.
- **Status:** **Approved** — Owner selected hybrid (company-wide always allowed; branch-specific optional override). Recorded 2027-01-02.
- **Source references:** `docs/architecture-review/ARCHITECTURE_DECISIONS.md` §D-09; `docs/architecture-review/OPEN_QUESTIONS.md` §Q-01;
  `docs/database/DATABASE_RULES.md` §13.1; TZ §§5.4, 14.4.
- **Business question:** diler company-wide price, branch price, yoki ikkalasini ham ishlata oladimi?
- **Current documented position:** Variant C/hybrid Proposed: `branch_id IS NULL` company-wide; branch ID bo‘lsa branch offer. TZ §14.4 branch-linked price’ga “zarur bo‘lsa” ruxsat beradi, majburiy demaydi.
- **Options:** company-only; branch-mandatory; hybrid optional branch override.
- **Technical consequences:** `branch_id`, composite FK, partial unique indexes va API/import shape; barcha indexlar **Specified, not implemented**, Prisma behavior verify qilinmagan.
- **Business consequences:** hybrid single-location dealerga branch yaratmasdan sotish, distributor’ga filial narxi farqlash imkonini beradi.
- **Technical Lead recommendation:** hybrid, chunki branch pricing capability saqlanadi, lekin barcha dealerga branch majbur qilinmaydi.
- **Dependencies:** D-01 uniqueness rule; D-11 resolution. Q-01 shu qarorning manba IDsi.
- **Risk of postponement:** branch offer schema/API va store resolver’ni final qilib bo‘lmaydi.
- **Owner approval question:** “MVP’da company-wide offer har doim mumkin bo‘lib, branch-specific offer faqat ixtiyoriy narx override sifatida ishlatiladimi?”

### D-10 / Q-02 — MVP currency policy

- **Category:** Business / Pricing policy.
- **Status:** **Approved** — Owner selected UZS-only MVP. Recorded 2027-01-02. (API omitted/null/empty behavior remains technical contract.)
- **Source references:** `docs/architecture-review/ARCHITECTURE_DECISIONS.md` §D-10; `docs/architecture-review/OPEN_QUESTIONS.md` §Q-02;
  `docs/database/DATABASE_RULES.md` §1; TZ §7.2.
- **Business question:** MVP offer narxi qaysi valyutada qabul qilinadi?
- **Current documented position:** UZS-only, currency column retained va FX yo‘q — Proposed.
- **Contradiction location (aniq):** ziddiyat registerda emas, `docs/architecture-review/ARCHITECTURE_DECISIONS.md` §D-10
  matnida: “Recommended decision” 3-bandi “No silent conversion to UZS and no defaulting a missing currency” deydi,
  “Backend consequences” esa “omitting it defaults to `UZS` on the server and is recorded explicitly” deydi, va
  acceptance criterion 2 “rejected or defaulted consistently (one documented behaviour)” deb ikkalasini ochiq qoldiradi.
  `docs/database/DATABASE_RULES.md` §1 faqat UZS check/FX holatini belgilaydi, API omitted/null/empty behavior’ni emas.
- **Responsibility split:**
  - **Owner qarori:** MVP UZS-only bo‘ladimi (Q-02).
  - **Technical/API qarori:** omitted, null, empty va invalid currency qiymatlari uchun xatti-harakat — bitta hujjatlashtirilgan
    behaviour; bu owner siyosati emas va server-side default sifatida taxmin qilinmaydi.
  - **Database qarori:** `currency` ustuni va `CHECK (currency = 'UZS')` oqibatlari, `[PROPOSED]` holati saqlanadi.
- **Options:** UZS-only; UZS va USD cross-currency comparison’siz; yoki FX qoidali multi-currency. TZ’da currency alohida saqlanishi ko‘rsatilgan, MVP currency policy aniq emas.
- **Technical consequences:** currency column va format/check, DTO/import validation — Technical Lead. Missing, null, empty alohida input holatlari API contract’da ajratiladi.
- **Business consequences:** dealer USD price kiritishi mumkinmi; store mixed-currency narxni qanday tushunadi. FX yo‘q bo‘lsa mixed comparison yaroqsiz.
- **Technical Lead recommendation:** UZS-only MVP; currency column va no-silent-conversion policy. Omitted/null/empty’ni API’da rad etish ma’qul technical default, lekin source D-10 contradiction tuzatilmaguncha implementatsiya qilinmaydi.
- **Dependencies:** D-03 comparison; D-02 payment/plan currency; import/API contract.
- **Risk of postponement:** currency check va mixed-price guard’ni yakunlab bo‘lmaydi.
- **Owner approval question:** “MVP’da dealer offer narxlarini faqat UZS’da kiritishga ruxsat berilsinmi?”

### D-11 / Q-03 — Offer resolution va fallback policy

- **Category:** Business / Search / API.
- **Status:** **Approved** — Owner selected eligible branch first, then eligible region-matching company-wide fallback; out-of-stock branch shown with label and does not suppress fallback; expired branch not public with fallback allowed; region mismatch falls back to company; no branch falls back to company. Recorded 2027-01-02.
- **Source references:** `docs/architecture-review/ARCHITECTURE_DECISIONS.md` §D-11; `docs/architecture-review/OPEN_QUESTIONS.md` §§Q-03, Q-16;
  `docs/backend/BUSINESS_LOGIC.md` §3; `docs/database/DATABASE_RULES.md` §§3.1, 10; TZ §§4.5–4.6, 5.4, 14.3.
- **Business question:** store region’ida branch offer’lar mos kelmasa, company-wide fallback qachon ko‘rsatiladi?
- **Current documented position:** Proposed rule: eligible branch offer prioritet; u yo‘q bo‘lsa eligible, region-matching company-wide offer fallback. Q-16 availability behavior ochiq.
- **Options:** most-specific eligible; company-wide always; branch and company both; out-of-stock branch shown/hidden with fallback choice.
- **Technical consequences:** bitta resolver, region/freshness/expiry/availability filter, count-after-resolution. Technical eligibility predicate owner policy’dan keyin belgilanadi.
- **Business consequences:** store qaysi filial narxini ko‘radi, dealer bir marta sanaladimi, out-of-stock branch borligi fallback’ni to‘sadimi.
- **Technical Lead recommendation:** eligible branch first, eligible company fallback; availability decision’ni Q-16 bilan birga owner tasdiqlasin.
- **Dependencies:** D-09; Q-15 branch ranking; Q-16 stock visibility; D-03/D-10 comparison.
- **Risk of postponement:** product card, result list, dealer count va fallback bir-biriga zid bo‘lishi mumkin.
- **Owner approval question:** quyidagi scenario matrix’dagi visibility va fallback policy’ni tasdiqlash. D-11 va Q-16 bu matrix to‘liq hal bo‘lmaguncha Open/Proposed qoladi.

#### D-11/Q-16 owner scenario matrix

“Eligible” bu yerda business policy tasdig‘idan keyingi technical query natijasi; jadval hech qanday outcome’ni oldindan qabul qilmaydi.

| Scenario | Branch visibility | Branch eligibility | Company-wide fallback | Owner hal qilishi kerak | Technical resolution rule |
|---|---|---|---|---|---|
| Branch offer eligible: active, valid, region mos, stale emas | Ko‘rsatish policy’si tasdiqlansin | Current proposal: eligible | Branch yutsa fallback yo‘q; boshqa precedence ham tanlanishi mumkin | Branch offer company-wide’ni override qiladimi? | Tanlangan policy’ni bir resolver’da qo‘llash |
| Branch offer `out_of_stock` | Label bilan ko‘rsatish / hide / filter bilan ko‘rsatish — ochiq | Owner availability’ni eligibility gate qiladimi? | Agar branch ko‘rsatilsa fallback odatda talab qilinmaydi; hide bo‘lsa fallback to‘sadimi — ochiq | Visibility va fallback suppression’ni tanlash | Availability visibility’dan mustaqilmi yoki candidate predicate’ning qismimi |
| Branch offer expired | Public ko‘rinmasligi — current proposal | Current proposal: ineligible | Eligible company offer bo‘lsa fallback mumkin; owner tasdig‘i kerak | Expired branch fallback’ni to‘sadimi? | Validity check va fallback ketma-ketligi |
| Branch offer stale | Warning bilan ko‘rsatish yoki yashirish — owner siyosati **ODR-B03** da | Current proposal: stale `hide_stale` ga qarab candidate | Yashirilsa fallback ochiladimi — **ODR-B03** bilan birga tasdiqlansin | Stale branch override bo‘lib qoladimi va stale ko‘rinsinmi? (ODR-B03) | Freshness filter/fallback order; threshold qiymatlari D-07 texnik konfiguratsiyasi |
| Branch offer store region’dan tashqarida | Store uchun ko‘rinmasligi — current proposal | Ineligible | Region’i mos eligible company offer fallback bo‘lishi mumkin | Region mismatch fallback’ni to‘smasligini tasdiqlash | `offer_regions` bo‘yicha filter |
| Branch offer yo‘q | N/A | N/A | Company offer eligible va region-matching bo‘lsa ko‘rsatish — proposed | Company-wide offer fallback bo‘lishi mumkinmi? | Candidate existence va scope resolver |
| Company offer mavjud va eligible | Scope policy’ga qarab | Eligible | Branch eligible bo‘lsa fallback emas; branch yaroqsiz/yo‘q bo‘lsa fallback varianti | Hybrid priority va fallback’ni tasdiqlash | Branch candidates’dan so‘ng company candidate |
| Company offer unavailable (out-of-stock, expired, archived, region mismatch yoki stale-hide) | Tanlangan policy bo‘yicha | Sababga bog‘liq | Mavjud branch offer eligible bo‘lsa ko‘rsatish mumkin; aks holda natija yo‘q — policy kerak | Qaysi unavailable holat fallback’ni bekor qiladi? | Har unavailable sababini aniq predicate’da farqlash |

### Q-04 — SMS va Telegram contact verification

- **Category:** Business / Security / Integration.
- **Status:** Open.
- **Source references:** `docs/architecture-review/OPEN_QUESTIONS.md` §Q-04; `docs/architecture-review/ARCHITECTURE_DECISIONS.md` §§D-06;
  TZ §§9.1–9.2, 10, 15–16.
- **Business question:** Telegram `requestContact` SMS verification o‘rnini bosadimi?
- **Current documented position:** SMS OTP asosiy registration; Telegram Mini App optional/deferred. `requestContact` web parity bermaydi.
- **Options:** SMS only; SMS + verified Telegram contact; Telegram-only path. SMS provider vendor selection alohida procurement/technical item.
- **Technical consequences:** phone verification va authenticated Telegram contact ownership check.
- **Business consequences:** SMS cost/friction, web/Telegram parity.
- **Technical Lead recommendation:** SMS registration’ni saqlash; Telegram contact’ni faqat Mini App scope tasdiqlansa qo‘shimcha yo‘l qilish.
- **Dependencies:** Mini App scope (D-06/ADR-004); vendor contract.
- **Risk of postponement:** auth integration provider tanlovini kutadi; whole DB schema’ni bloklamaydi.
- **Owner approval question:** “MVP’da Telegram `requestContact` SMS OTP o‘rniga ishlatiladimi, SMS bilan birga qo‘shimcha kanal bo‘ladimi yoki MVP’dan chiqariladimi?”

### Q-05 — Moderatorning dealer company bilan manfaatlar to‘qnashuvi

- **Category:** Security / Legal / Business.
- **Status:** Open.
- **Source references:** `docs/architecture-review/OPEN_QUESTIONS.md` §Q-05; `docs/architecture-review/SECURITY_REVIEW.md` §§3, 6;
  TZ §§3.1, 6.2, 17.3.
- **Business question:** moderator dealer company owner/member bo‘la oladimi?
- **Current documented position:** enforcement yo‘q; conflict-of-interest risk qayd etilgan.
- **Options:** prohibit; allow with audit/independent second approver for selected actions; allow without restriction.
- **Technical consequences:** role guard, audit, conflict check; owner siyosatidan keyin implement qilinadi.
- **Business consequences:** moderation xolisligi va appeal ishonchliligi.
- **Technical Lead recommendation:** owner/legal policy’siz dual-role’ni taxmin qilmaslik; ruxsat berilsa, action-specific review policy kerak.
- **Dependencies:** platform role va staff membership.
- **Risk of postponement:** moderator authorization va conflict-of-interest review noaniq qoladi.
- **Owner approval question:** “Moderator dealer company owner/member bo‘lishi mumkinmi? Ha bo‘lsa, qaysi moderation action’lari mustaqil ikkinchi approver talab qiladi?”

### Q-06 — Personal data retention va legal basis

- **Category:** Legal / Data governance.
- **Status:** Open; legal counsel input zarur.
- **Source references:** `docs/architecture-review/OPEN_QUESTIONS.md` §Q-06; `docs/database/DATABASE_RULES.md` §8;
  TZ §§14.6, 17.3.
- **Business question:** data class bo‘yicha lawful basis, saqlash muddati va deletion/anonymization talabi nima?
- **Current documented position:** TZ consent/privacy va Uzbekistan law compliance talab qiladi, lekin muddat bermaydi. Hujjatdagi muddatlar Proposed.
- **Options:** texnik variant emas; counsel data-class retention matrix tayyorlaydi, owner/legal tasdiqlaydi.
- **Technical consequences:** retention jobs, FK, audit va soft-delete mechanics matrix’dan kelib chiqadi.
- **Business consequences:** privacy, legal compliance va analitika/history mavjudligi.
- **Technical Lead recommendation:** aniq muddatni counsel ko‘rib chiqmaguncha tasdiqlangan legal talab sifatida ishlatmaslik.
- **Dependencies:** D-08 mechanics; Q-10 offer price history; legal counsel.
- **Risk of postponement:** production legal/privacy release va purge policy tasdiqlanmaydi.
- **Owner approval question:** “Counsel tayyorlagan data-class matrix’da qaysi personal-data lawful basis, retention muddati va deletion/anonymization qoidalarini tasdiqlaysiz?”

### Q-07 — Advertisement monetization

- **Category:** Business / Reporting.
- **Status:** Open.
- **Source references:** `docs/architecture-review/OPEN_QUESTIONS.md` §Q-07; `docs/requirements/BUSINESS_REQUIREMENTS.md` §BR-032;
  TZ §§4.6, 6.5, 11, 17.3.
- **Business question:** MVP ad inventory sotiladimi?
- **Current documented position:** har sponsored placement aniq label qilinishi shart; `is_paid` va no-MVP billing hozir Proposed.
- **Options:** paid; house/barter; mixed. Label requirement har variantda saqlanadi.
- **Technical consequences:** payment linkage/reporting faqat paid billing tanlansa.
- **Business consequences:** monetization, advertising transparency va user trust.
- **Technical Lead recommendation:** labelni barcha variantda saqlash; billing’ni faqat owner paid placement tanlasa qo‘shish.
- **Dependencies:** advertising/legal review; admin workflow.
- **Risk of postponement:** ad booking va reporting modelini final qilib bo‘lmaydi.
- **Owner approval question:** “MVP’da sponsored placement pullik sotiladimi, house/barter inventory bo‘ladimi yoki ikkalasi ham bo‘ladimi?”

### Q-08 — Free plan va trial policy

- **Category:** Business / Billing.
- **Status:** Open; joriy limit/trial qiymatlari Proposed.
- **Source references:** `docs/architecture-review/OPEN_QUESTIONS.md` §Q-08; `docs/architecture-review/ARCHITECTURE_DECISIONS.md` §D-02;
  TZ §§11, 11.1, 11.2.
- **Business question:** Free plan va time-limited trial alohida takliflarmi?
- **Current documented position:** TZ Free plan’ni cheklangan deb aytadi; trial frequency/duration va limit raqamlari belgilanmagan.
- **Options:** Free only; trial then Free; both independently. Trial duration/frequency va Free limits keyingi alohida qiymat qarorlari.
- **Technical consequences:** plan seed va entitlement transition’lari tanlangan siyosatga moslanadi.
- **Business consequences:** onboarding, conversion va free foydalanish chegarasi.
- **Technical Lead recommendation:** Free va trial’ni bitta statusga aralashtirmaslik; limit/duration qiymatlarini owner alohida tasdiqlasin.
- **Dependencies:** D-02 activation policy.
- **Risk of postponement:** plan seed va billing acceptance tayyor bo‘lmaydi; butun DB freeze shart emas.
- **Owner approval question:** “MVP’da time-limited trial Free plan’dan tashqari mavjud bo‘lsinmi yoki faqat Free plan taklif qilinsinmi?”

### Q-09 — Recovery maqsadlari (RPO/RTO)

- **Category:** Operations.
- **Status:** Open; schema blocker emas.
- **Source references:** `docs/architecture-review/OPEN_QUESTIONS.md` §Q-09; TZ §14.6.
- **Business question:** outage’da qancha data loss va tiklash kutish vaqti maqbul?
- **Current documented position:** TZ daily backup/restore testing talab qiladi; raqamli RPO/RTO bermaydi.
- **Options:** Q-09 dagi misollar yoki service/business continuity ehtiyojiga mos boshqa qiymat.
- **Technical consequences:** backup cadence, WAL, storage, monitoring va restore drill.
- **Business consequences:** outage’da yo‘qoladigan updates va xizmat tiklanish vaqti.
- **Technical Lead recommendation:** cost/recovery exercise bilan maqsad tanlash; TZ daily backup talabini saqlash.
- **Dependencies:** hosting/recovery platform, Q-06 retention.
- **Risk of postponement:** operational SLA va backup design tasdiqlanmaydi.
- **Owner approval question:** “MVP uchun maksimal data loss (RPO) va tiklanish vaqti (RTO) necha soat bo‘lishi kerak?”

### Q-10 — Offer price history retention

- **Category:** Legal / Data retention.
- **Status:** Open; TZ oldingi narx saqlanishini talab qiladi, muddatni emas.
- **Source references:** `docs/architecture-review/OPEN_QUESTIONS.md` §Q-10; `docs/database/DATABASE_RULES.md` §§4, 8;
  TZ §14.2; D-08.
- **Business question:** oldingi narxlar qancha muddat va qaysi shaklda saqlanadi?
- **Current documented position:** append-only/forever proposed; TZ §14.2 tarixiy narx saqlashni talab qiladi, forever demaydi.
- **Options:** doimiy queryable; muddatdan so‘ng archive; eski ma’lumot aggregation. Exact retention counsel ko‘rigi talab qilishi mumkin.
- **Technical consequences:** archive/purge/partition/query design; original row’i yo‘qotilsa append-only talqini bilan ziddiyat yuzaga keladi.
- **Business consequences:** price dynamics, market analysis va storage/retention majburiyati.
- **Technical Lead recommendation:** TZ talab qilgan tarixni saqlash; queryable muddat va archive’dagi original row’lar siyosatini aniq tanlash.
- **Dependencies:** D-08; Q-06; Q-12 endpoint visibility.
- **Risk of postponement:** history retention va deletion mexanikasini final qilib bo‘lmaydi.
- **Owner approval question:** “Narx tarixi qancha muddat queryable bo‘lsin va undan keyin original row’lar saqlanadimi, archive qilinadimi yoki aggregate qilinadimi?”

### Q-11 — Staff permissions branch scope’i

- **Category:** Security / Business / Data model.
- **Status:** Open; company-wide model current proposal.
- **Source references:** `docs/architecture-review/OPEN_QUESTIONS.md` §Q-11; `docs/requirements/BUSINESS_REQUIREMENTS.md` §BR-027;
  TZ §5.8.
- **Business question:** staff company’ning barcha branch’lariga kira oladimi yoki faqat tanlangan branch’largami?
- **Current documented position:** company-scoped membership. TZ §5.8 faqat rollarni (Owner/Manager/Operator) va har bir
  xodim harakati qayd etilishini belgilaydi; branch-scope talab qilmaydi (`docs/architecture-review/OPEN_QUESTIONS.md`
  §Q-11 ham shu xulosani beradi).
- **Options:** company-wide; membership’da optional branch; alohida branch membership.
- **Technical consequences:** faqat branch isolation tanlansa membership schema/authorization query kengayadi; permissions table writer alohida TD-01.
- **Business consequences:** branch manager boshqa branch narxini o‘zgartira oladimi.
- **Technical Lead recommendation:** MVP’da company-wide, agar branch isolation launch requirement bo‘lmasa; limitation’ni ko‘rsatish.
- **Dependencies:** D-09 branch offer scope; CompanyMembersModule.
- **Risk of postponement:** branch isolation talab qilinsa, permission API va schema qayta ko‘riladi.
- **Owner approval question:** “MVP staff member kompaniyaning barcha branch’larida ishlay oladimi yoki faqat egasi belgilagan branch’larda cheklansinmi?”

### Q-12 — Public price history visibility

- **Category:** Business / Privacy / API.
- **Status:** **Approved** — Owner selected public aggregate price history; dealer-identifying history restricted to dealer/admin. Recorded 2027-01-02.
- **Source references:** `docs/architecture-review/OPEN_QUESTIONS.md` §Q-12; `docs/api/PRODUCT_ENDPOINTS.md` `GET /products/:id/price-history`;
  TZ §§4.5, 13.1, 14.2, 17.3.
- **Business question:** store narx dinamikasini kimning identifikatori bilan ko‘ra oladi?
- **Current documented position:** dealer-identifying history’ni dealer/admin bilan cheklash; public aggregate optional Proposed.
- **Options:** no public history; public aggregate; full dealer-specific public history.
- **Technical consequences:** endpoint authorization va aggregation.
- **Business consequences:** store transparency va dealer price-scraping/privacy risk.
- **Technical Lead recommendation:** public aggregate, individual dealer history faqat dealer/admin.
- **Dependencies:** Q-10 retention; D-08 policy.
- **Risk of postponement:** price-history endpoint contract yakunlanmaydi.
- **Owner approval question:** “Store public API’da aggregate price history ko‘rsinmi, dealer-identifying history ko‘rsinmi yoki history umuman public bo‘lmasinmi?”

### Q-14 — Freshness notification cadence

- **Category:** Product / Operations.
- **Status:** **Approved** — Owner selected threshold-crossing single notification; digest only if later required. Recorded 2027-01-02.
- **Source references:** `docs/architecture-review/OPEN_QUESTIONS.md` §Q-14; `docs/backend/BACKGROUND_JOBS.md` §3;
  TZ §§5.4, 10.
- **Business question:** dealerga narx yangilash ogohlantirishi qanchalik tez-tez yuboriladi?
- **Current documented position:** TZ offer freshness va dealer notification talab qiladi, cadence aniq emas.
- **Options:** threshold crossing’da bir marta; daily digest; ikkisi.
- **Technical consequences:** scheduler va notification dedup key.
- **Business consequences:** narxni yangilash imkoni va xabar spam’i.
- **Technical Lead recommendation:** threshold crossing’da bir martadan boshlash; digest’ni faqat talab bo‘lsa.
- **Dependencies:** ODR-B03 stale visibility policy; notification preferences/provider.
- **Risk of postponement:** notification UX/job contract ochiq qoladi; DB freeze blocker emas.
- **Owner approval question:** “Freshness ogohlantirishi threshold kesilganda bir marta yuborilsinmi, daily digest bo‘lsinmi yoki ikkalasi ham ishlatilsinmi?”

### Q-15 — Bir region’ga mos bir nechta branch offer

- **Category:** Business / Search.
- **Status:** Open; ranking default Proposed.
- **Source references:** `docs/architecture-review/OPEN_QUESTIONS.md` §Q-15; `docs/architecture-review/ARCHITECTURE_DECISIONS.md` §D-11;
  `docs/backend/BUSINESS_LOGIC.md` §3; TZ §§4.5–4.6, 14.4.
- **Business question:** bir company’dan qaysi branch offer store’ga ko‘rsatilishi kerak?
- **Current documented position:** Proposed lowest normalized price; tie: latest `last_price_updated_at`, then offer ID. Company bir marta sanaladi.
- **Options:** lowest price; nearest branch; branch’larni alohida ko‘rsatish. Nearest branch’ga masofa/logistics ma’lumoti kerak.
- **Technical consequences:** architect tanlangan business rule uchun stable sort, pagination va deterministic tie-break belgilaydi.
- **Business consequences:** eng arzon branch uzoqroq bo‘lishi mumkin; bir kompaniyani takror ko‘rsatish dealer count’ni o‘zgartiradi.
- **Technical Lead recommendation:** eng past normalized price’ni business default qilish; timestamp/ID tie-break’ni technical rule sifatida belgilash.
- **Dependencies:** D-09, D-11, D-03, D-10.
- **Risk of postponement:** search ranking va offer-card acceptance testlari noaniq.
- **Owner approval question:** “Bir company’ning bir nechta eligible branch offer’i bo‘lsa, store uchun eng past narxni ko‘rsatamizmi yoki boshqa branch tanlash policy’si kerakmi?”

### Q-16 — Out-of-stock visibility

- **Category:** Business / Search / API.
- **Status:** Open; D-11 bilan birga hal qilinadi.
- **Source references:** `docs/architecture-review/OPEN_QUESTIONS.md` §Q-16; `docs/architecture-review/ARCHITECTURE_DECISIONS.md` §D-11;
  `docs/database/DATABASE_RULES.md` §3.1; `docs/backend/BUSINESS_LOGIC.md` §3; TZ §§4.5–4.6, 5.4, 21.
- **Business question:** out-of-stock offer store search’da ko‘rinsinmi va fallback’ni to‘sadimi?
- **Current documented position:** D-11 proposed behavior shows labeled branch offer and suppresses company fallback; Q-16 open.
- **Options:** show with label; hide except explicit availability filter; always hide. Hide behavior’s fallback effect must also be chosen in D-11 matrix.
- **Technical consequences:** visibility predicate, ranking, count and resolver order follow the owner matrix.
- **Business consequences:** inventory signal’ning aniqligi versus available offer list completeness.
- **Technical Lead recommendation:** out-of-stock label bilan ko‘rsatish; branch-declared stock yo‘qligini company price bilan yashirmaslik. Owner approval is required.
- **Dependencies:** D-11 scenario matrix; Q-15 count/resolution.
- **Risk of postponement:** public search va fallback turlicha narx/availability ko‘rsatadi.
- **Owner approval question:** D-11 matrix’dagi out-of-stock row uchun visibility hamda company-wide fallback suppression’ni tasdiqlang.

### ODR-B03 — Stale offer visibility

- **Category:** Product behavior / Trust.
- **Status:** **Approved** — Owner selected warning shown in public search; stale kept distinct from out-of-stock. Recorded 2027-01-02.
- **Source references:** TZ §5.4 (4-band), TZ §21-03, TZ §14.3;
  `docs/architecture-review/ARCHITECTURE_DECISIONS.md` §D-07; `docs/database/DATABASE_RULES.md` §§3, 3.1;
  `docs/backend/BUSINESS_LOGIC.md` §4; `docs/architecture-review/OPEN_QUESTIONS.md` §§Q-14, Q-16.
- **Business question:** stale price public search’da qanday ko‘rsatiladi?
- **TZ evidence (verbatim):**
  - **TZ §5.4(4):** “Eskirgan taklif foydalanuvchiga alohida ogohlantirish bilan ko‘rsatiladi yoki sozlamaga muvofiq
    qidiruvdan chiqariladi.” Ya’ni TZ ikkala variantni ham ochiq qoldiradi — tanlov owner’niki.
  - **TZ §21-03:** “Eskirgan narxlar yashirilishi yoki aniq ogohlantirilishi kerak.”
  - **TZ §14.3:** platforma kiritilgan narxni avtomatik haqiqat deb tasdiqlamaydi; taklifning faol yoki eskirganligi
    ko‘rsatiladi.
- **TZ baseline (default, owner tanlovi emas):** 0–3 kun — yangi narx; 4–7 kun — yangilash tavsiya etiladi;
  8–14 kun — eskirgan narx; 15+ kun — avtomatik ravishda faol qidiruvdan chiqarish. TZ: “Bu muddatlar admin paneldan
  o‘zgartiriladigan bo‘lsin” — shuning uchun qiymatlar `system_settings` konfiguratsiyasi, yangi owner threshold qarori
  emas va bu karta ularni qayta tasdiqlatmaydi.
- **Current documented position:** stale warning yoki settings bo‘yicha hide qilish Proposed; TZ warning/hide qilishni talab qiladi, lekin qaysi variantni tanlamaydi. Baseline qiymatlar TZ’dan olingan, ixtiro qilinmagan.
- **Options:** warning bilan ko‘rsatish; default yashirish; explicit filter bilan ko‘rsatish.
- **Technical consequences:** technical team status/freshness representation va query filter’ni tanlaydi; bu karta schema field tanlamaydi.
- **Business consequences:** store’ning stale price’ga ishonchi va diler offer’ining ko‘rinishi.
- **Technical Lead recommendation:** warning bilan ko‘rsatish; stale’ni out-of-stock’dan alohida tutish.
- **Dependencies:** D-11 eligibility/fallback; Q-14 notification cadence; Q-16 availability boshqa business attribute.
- **Risk of postponement:** public freshness UX va search visibility yakunlanmaydi.
- **Owner approval question:** “Stale offer warning bilan public search’da ko‘rinsinmi yoki yashirilsinmi?”

## 4. Promotion owner qarorlari — dependency order

TZ §5.6 promotion turlarini va product/price/date/region/minimum-quantity maydonlarini tilga oladi. TZ target cardinality,
`new_product` pricing, `min_quantity` basis/unit, region cardinality yoki offer-price-change outcomes’ni belgilamaydi.
FR-066…FR-069 (`docs/requirements/FUNCTIONAL_REQUIREMENTS.md` §8) qo‘shimcha joriy requirement’lar; FR-069 narx
validatsiyasining qaysi promo type’lariga qo‘llanishi noaniq. Model A/B ikkalasi ham ochiq.

### ODR-P01 — Promotion target

- **Status:** Unresolved. **Sources:** TZ §5.6; `docs/requirements/BUSINESS_REQUIREMENTS.md` §BR-025;
  `docs/requirements/FUNCTIONAL_REQUIREMENTS.md` §8 (FR-066–069); `docs/database/DATA_DICTIONARY.md` `promotions`;
  `docs/api/DEALER_ENDPOINTS.md` §5.
- **Business question/options:** Model A — bitta offer target; Model B — product target, eligible offers keyin aniqlanadi. TZ/FR product deydi, FR-069 offer price’ga ishora qiladi.
- **Consequences:** FK, API `offerId/productId`, region, validation va store display.
- **Recommendation:** Model A is technically simpler for price validation, but may change product-target wording; no selection without owner.
- **Dependencies:** first promotion decision; P02/P06/P07 depend on target.
- **Owner question:** “Aksiya bitta dealer offer’ga tegishlimi yoki product’ga tegishli bo‘lib mos offer’lar keyin topiladimi?”

### ODR-P02 — `new_product` semantics

- **Status:** Unresolved. **Sources:** TZ §5.6; `docs/requirements/FUNCTIONAL_REQUIREMENTS.md` §8 FR-066–069;
  `docs/database/DATA_DICTIONARY.md` `promotions`; `docs/api/DEALER_ENDPOINTS.md` §5.
- **Business question/options:** katalog announcement’mi yoki offer/discount talab qiluvchi promotion’mi? TZ bu farqni belgilamaydi.
- **Consequences:** target, `new_price` requiredness, offer FK va visibility.
- **Recommendation:** announcement’ga narxni avtomatik majbur qilmaslik; owner semantics tanlasin.
- **Dependencies:** P01 target; P06 pricing; P07 active offer.
- **Owner question:** “`new_product` chegirmasiz katalog announcement bo‘lishi mumkinmi?”

### ODR-P06 — Price-bearing promotion types / FR-069

- **Status:** Unresolved; current FR-069 requirement preserved.
- **Sources:** TZ §5.6; `docs/requirements/FUNCTIONAL_REQUIREMENTS.md` §8 FR-069;
  `docs/database/DATA_DICTIONARY.md` `promotions`; `docs/api/DEALER_ENDPOINTS.md` §5.
- **Business question/options:** qaysi types `new_price` oladi; FR-069’s “below offer price” which types applies to. Percent calculation is not specified by TZ.
- **Consequences:** nullability, validations, UI savings display, percent calculation if requested.
- **Recommendation:** FR-069 applies only where a promotion price exists, pending owner’s per-type mapping; no unconditional DB check.
- **Dependencies:** P01, P02; D-03 money comparison.
- **Owner question:** “Quyidagi types’dan qaysilari promotional price olib, regular offer price’dan past bo‘lishi shart: percent, special, qty_discount, limited, `new_product`? Percent discount hisobi bo‘yicha alohida formula kerakmi?”

### ODR-P07 — Active offer: create eligibility versus public visibility

- **Status:** Unresolved. **Sources:** TZ §§5.4, 5.6, 15; `docs/database/DATA_DICTIONARY.md` `promotions`;
  `docs/backend/MODULES.md` §13; `docs/api/DEALER_ENDPOINTS.md` §5.
- **Business question:** active offer promotion create vaqtida shartmi; offer keyin archived/inactive bo‘lsa promo ko‘rinadimi?
- **Consequences:** FK/state validation and public search behavior.
- **Recommendation:** creation validation and later visibility are separate rules; do not infer one from target FK.
- **Dependencies:** P01/P02 target/type; P05 transitions; D-11 resolver.
- **Owner question:** “Promotion yaratishda active offer majburiymi? Agar bog‘langan offer keyin inactive/archive bo‘lsa, promotion public ko‘rinishda qolsinmi?”

### ODR-P03 — `min_quantity` basis and unit

- **Status:** Unresolved; precision/scale deliberately not selected. **Sources:** TZ §5.6;
  `docs/requirements/BUSINESS_REQUIREMENTS.md` §BR-025; `docs/requirements/FUNCTIONAL_REQUIREMENTS.md` §8 FR-067;
  `docs/database/DATA_DICTIONARY.md` `promotions.min_quantity`; `docs/database/DATABASE_RULES.md` §2.6.
- **Business question/options:** offer selling-unit/package count; product base units; or type-specific threshold. TZ says “minimum quantity” only.
- **Consequences:** API/unit label, eligibility, import and data type. No precision assigned until meaning/unit is known.
- **Recommendation:** decide basis per applicable promotion type before numeric precision.
- **Dependencies:** P01 target; D-03; ODR-B01.
- **Owner question:** “Har promotion type uchun minimum threshold offer selling unit’da (masalan box)mi yoki product base unit’da (piece/g/kg/L)mi? Store qaysi unit label’ni ko‘radi?”

### ODR-P04 — Promotion region scope and cardinality

- **Status:** Unresolved. **Sources:** TZ §§5.6–5.7; `docs/database/DATA_DICTIONARY.md` `promotions`;
  `docs/api/DEALER_ENDPOINTS.md` §5; `docs/database/DATABASE_RULES.md` §10.
- **Business question/options:** one region, many regions, inherit target offer regions; TZ says region but not cardinality/inheritance.
- **Consequences:** relation cardinality, geographic filter and API contract.
- **Recommendation:** decide target relation first; do not assume inherited scope means same/narrower scope.
- **Dependencies:** P01 target; D-09, D-11.
- **Owner question:** “Promotion target’ning region’larini inherit qiladimi yoki alohida region set’i bo‘ladimi? Alohida bo‘lsa, bitta regionmi yoki bir nechtami?”

### ODR-P05 — Offer change transition matrix

- **Status:** Unresolved. **Sources:** `docs/database/DATA_DICTIONARY.md` `promotions`;
  `docs/database/DATABASE_RULES.md` §13; `docs/backend/BUSINESS_LOGIC.md` §11;
  `docs/architecture-review/DATABASE_REVIEW.md` §4; TZ §§5.4, 5.6, 14.2.
- **Business question:** offer state/price change promotion’ni qanday o‘zgartiradi? No automatic revalidation/invalidation rule is selected.
- **Dependencies:** P01/P02/P06/P07; technical transaction protocol follows the chosen outcomes.
- **Owner decision matrix:**

| Trigger | Keep active | Revalidate | Pause/review | Invalidate/cancel | Owner result |
|---|---|---|---|---|---|
| Offer price changed | Option | Option | Option | Option | Unresolved |
| Offer archived | Option | N/A or option | Option | Option | Unresolved |
| Offer suspended/inactive | Option | Option | Option | Option | Unresolved |
| Offer becomes unavailable (`out_of_stock`/`on_order`) | Option | Option | Option | Option | Unresolved |

`out_of_stock` as an offer availability field and offer `active/archived` lifecycle are different inputs; no combined rule is assumed.
- **Recommendation:** owner fills one outcome per trigger; Technical Lead makes each selected transition atomic with price/state write.
- **Owner question:** “Har bir trigger uchun jadvaldagi bitta outcome’ni tanlang; agar promo type’lar orasida farq bo‘lsa, type bo‘yicha alohida belgilang.”

### Promotion dependency sequence

`P01 → P02 → P06 → P07 → P03 → P04 → P05` is the review order requested to avoid choosing target-dependent rules early.
P03 and P04 can be developed in parallel after P01 if the owner confirms they do not inherit type-specific semantics.
Source evidence suggests another useful dependency: P05 technical locking depends on target/outcome semantics, while
P07 creation eligibility and P05 later transitions are separate decisions. No outcome is inferred here.

## 5. Additional owner decisions

### ODR-B01 — `min_order_qty` and `min_order_unit`

- **Status:** Unresolved. **Sources:** TZ §§4.5, 5.4–5.5; `docs/database/DATABASE_RULES.md` §§2.3–2.5;
  `docs/database/DATA_DICTIONARY.md` `dealer_offers`; `docs/architecture-review/OPEN_QUESTIONS.md` §Q-01.
- **Source note:** Q-01 documents branch pricing, not minimum-order units; it is retained only as an offer-scope dependency and is not evidence for the quantity basis.
- **Business question:** minimum order is expressed in offer selling units or product base units?
- **Current position:** TZ requires showing minimum quantity, but does not define basis. It is separate from normalized-price denominator.
- **Options:** offer unit/package count (e.g. 2 boxes); product base units (e.g. 24 pieces); another explicitly named order unit.
- **Consequences:** dealer input, store display, import and minimum-order filter.
- **Recommendation:** owner chooses meaning; Technical Lead defines storage, conversion and validation from that answer.
- **Dependencies:** D-03 unit vocabulary; D-09 offer scope.
- **Risk:** stored minimum values cannot be interpreted consistently.
- **Owner question:** “Minimum buyurtma offer sotiladigan unit/package count’da kiritiladimi yoki product base units’da kiritiladimi?”

### ODR-B02 — Generic import errors where `column_name IS NULL`

- **Status:** Unresolved. **Sources:** `docs/database/DATABASE_RULES.md` §13.1;
  `docs/database/DATABASE_DESIGN.md` §3 `import_job_errors`; `docs/database/DATA_DICTIONARY.md` `import_job_errors`;
  `docs/architecture-review/DATABASE_REVIEW.md` §4.3; `docs/architecture-review/SEARCH_ARCHITECTURE_REVIEW.md` §3.3.
- **Business question:** one import row uchun bir nechta column-less generic error userga ko‘rsatilishi mumkinmi?
- **Current position:** NULL ma’nosi/multiplicity unresolved; PostgreSQL ordinary UNIQUE bir nechta NULL row’ga ruxsat beradi.
- **Options:** one generic error per job/row; multiple generic errors; another user-visible grouping. Do not choose a unique key here.
- **Scope boundary:** owner faqat **user-visible multiplicity**’ni tanlaydi — `IMPLEMENTATION_READINESS_GATE.md` IR-09
  ham `import_job_errors.column_name` semantikasini owner qarori deb ko‘rsatadi. Error identity, unique key/index va
  duplicate-suppression da’vosi texnik; ular owner savoli emas va bu karta ularni tanlamaydi. Tasnif: feature-specific
  (import), whole-schema blocker emas.
- **Consequences:** import result cardinality and duplicate-error experience.
- **Recommendation:** owner confirms displayed error multiplicity; architect defines error identity/index after that.
- **Dependencies:** import review UI/error contract; Prisma/index choice later.
- **Risk:** error uniqueness and duplicate suppression cannot be promised.
- **Owner question:** “Bir import job va row uchun `column_name=NULL` bo‘lgan bir nechta alohida umumiy xato userga ko‘rsatilishi kerakmi?”

### HTTP error contract — ODR-E01…ODR-E08 (approved 2026-12-13)

Project Owner shu sakkiz qarorni 2026-12-13 sanasida suhbatda aniq tasdiqladi. **Source:** Project Owner’s explicit
approval in conversation. Qaror mazmuni owner authorization matniga aynan mos; hech qanday scope qo‘shilmagan.

**ID izohi:** owner suhbatda qisqa `D-1`…`D-8` yorliqlarini ishlatdi. Bu yorliqlar registerdagi `D-01`…`D-08` IDlari
**emas**: `D-01`…`D-03` va `D-09`…`D-11` biznes kartalari, `D-04`…`D-08` texnik kartalar. Kollisionni oldini olish
uchun register-only oila `ODR-E01`…`ODR-E08` ishlatiladi; `D-1`…`D-8` yorliqlari faqat shu jadvalda uchraydi, boshqa
hujjat va bo‘limlar faqat `ODR-E*` ID bilan havola qiladi.

| Owner yorlig‘i (suhbat) | Register ID | Qaror |
|---|---|---|
| D-1 | `ODR-E01` | HTTP 409 canonical code |
| D-2 | `ODR-E02` | HTTP 422 canonical code va biznes-qoida doirasi |
| D-3 | `ODR-E03` | 4xx message siyosati |
| D-4 | `ODR-E04` | 4xx secret leakage |
| D-5 | `ODR-E05` | HTTP 400 classification |
| D-6 | `ODR-E06` | HTTP 404 message |
| D-7 | `ODR-E07` | HTTP 503 message |
| D-8 | `ODR-E08` | Nested DTO konvensiyalari |

Bu sakkiz qaror biznes natija emas — API contract, xavfsizlik va konvensiya siyosati. Shuning uchun `ODR-A01`
pretsedenti bo‘yicha ular §10 owner approval logida alohida qator olmaydi va log 27 qatorda qoladi.

Har bir kartadagi `Implementation status` qatori — 2026-12-13 sanali **texnik holat yozuvi**, yangi owner qarori
emas. U qaror matnini, approval sanasini, `Approved` statusini va manba yozuvlarini o‘zgartirmaydi; u faqat qaror
qabul qilingan paytdagi tavsifni amaldagi runtime holatidan ajratadi. `Consequences` yozuvlari qaror qabul
qilingan paytdagi holat sifatida belgilangan va o‘chirilmagan.

#### ODR-E01 — HTTP 409 canonical code

- **Category:** API contract / Error handling.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-13 (owner yorlig‘i D-1).
- **Source:** Project Owner’s explicit approval in conversation, 2026-12-13.
- **Source references:** `docs/backend/ERROR_HANDLING.md` §§2, 2.1; `docs/api/API_CONVENTIONS.md` §2.1.
- **Owner decision:** default code `CONFLICT`. Feature-specific code mavjud bo‘lsa, u umumiy code o‘rniga ishlatiladi.
- **Scope:** faqat 409 statusi. Message siyosati `ODR-E03` da.
- **Consequences (qaror qabul qilingan paytdagi holat):** bugungi runtime 409 uchun `HTTP_409` fallback beradi;
  tasdiqlangan qiymat contract o‘zgarishi, additive emas. Runtime implementatsiyasi alohida task.
- **Implementation status (2026-12-13):** `ODR-E01` Task 02.18 da runtime’da — 409 uchun `CONFLICT`, feature-specific
  code ustun.
- **Not:** ADR statusi, readiness gate verdicti va schema o‘zgarmaydi.
- **Owner approval question:** yopilgan — javob yuqoridagi “Owner decision” bandi.

#### ODR-E02 — HTTP 422 canonical code va biznes-qoida doirasi

- **Category:** API contract / Error handling.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-13 (owner yorlig‘i D-2).
- **Source:** Project Owner’s explicit approval in conversation, 2026-12-13.
- **Source references:** `docs/backend/ERROR_HANDLING.md` §§2, 2.1; `docs/api/API_CONVENTIONS.md` §2.1.
- **Owner decision:** default code `UNPROCESSABLE_ENTITY`. Feature-specific code mavjud bo‘lsa, u umumiy code o‘rniga
  ishlatiladi. 422 biznes qoidalari bilan bog‘liq xatolar uchun ishlatiladi; DTO validation 400 bo‘lib qoladi.
- **Scope:** faqat 422 statusi va uning DTO validation’dan chegarasi.
- **Consequences (qaror qabul qilingan paytdagi holat):** `HTTP_422` fallback o‘rniga tasdiqlangan default keladi;
  noto‘g‘ri formatdagi maydon 422 bo‘lmaydi. Bu contract transition, additive emas; runtime implementatsiyasi
  alohida task.
- **Implementation status (2026-12-13):** `ODR-E02` Task 02.18 da runtime’da — 422 uchun `UNPROCESSABLE_ENTITY`;
  DTO validation 400 bo‘lib qoladi.
- **Not:** DTO validation’ning 400 qarori `ODR-E05` da; message siyosati `ODR-E03` da.
- **Owner approval question:** yopilgan.

#### ODR-E03 — 4xx message siyosati

- **Category:** API contract / Security.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-13 (owner yorlig‘i D-3).
- **Source:** Project Owner’s explicit approval in conversation, 2026-12-13.
- **Source references:** `docs/backend/ERROR_HANDLING.md` §§2.2, 5; `docs/api/API_CONVENTIONS.md` §2.1.
- **Owner decision:** client faqat server boshqaradigan, oldindan ruxsat berilgan message catalog’dan olingan matnni
  oladi. Message’lar localizable bo‘lishi kerak. Arbitrary exception message client’ga yuborilmaydi.
- **Scope:** barcha 4xx statuslari; 5xx uchun amaldagi generic message qoidasi saqlanadi.
- **Consequences (qaror qabul qilingan paytdagi holat):** filter exception matnini to‘g‘ridan-to‘g‘ri uzatmaydi;
  har `code` uchun catalog yozuvi talab qilinadi. Bugungi runtime 4xx da thrown matnni yuboradi — bu tasdiqlangan
  siyosatga zid va alohida runtime taskda tuzatiladi.
- **Implementation status (2026-12-13):** `ODR-E03` Task 02.18 da runtime’da — 4xx matni faqat server catalog’idan
  olinadi, thrown matn client’ga chiqmaydi. Localization hali yo‘q.
- **Not:** 404 va 503 canonical matnlari `ODR-E06` va `ODR-E07` da.
- **Owner approval question:** yopilgan.

#### ODR-E04 — 4xx secret leakage

- **Category:** Security / API contract.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-13 (owner yorlig‘i D-4).
- **Source:** Project Owner’s explicit approval in conversation, 2026-12-13.
- **Source references:** `docs/backend/ERROR_HANDLING.md` §§2.2, 2.3.
- **Source reference note (2026-12-13, Task 02.24 — texnik yozuv, qaror emas):** `SECURITY_REVIEW.md` §7 — “Rate limiting”
  bo‘limi; u 4xx response-body qoidasini tasdiqlamaydi. Bu qoidaning bevosita hujjat manbasi `docs/backend/ERROR_HANDLING.md`
  §2.3. `SECURITY_REVIEW.md` ichida qoidani bevosita tasdiqlovchi boshqa bo‘lim topilmadi.
- **Source reference correction (2026-12-13, Task 02.25 — texnik yozuv, qaror emas):** Task 02.24 noto‘g‘ri locator’ni
  (`SECURITY_REVIEW.md` §7) aniqladi; Task 02.25 uni olib tashladi. Tekshirilgan manbalar: `ERROR_HANDLING.md` §2.2 —
  client faqat server-managed catalog matnini oladi va arbitrary exception message client’ga chiqarilmaydi;
  `ERROR_HANDLING.md` §2.3 — `details` secret, token, password, OTP va `initData`ni chiqarmaydi. Bu havolalar qarorning
  texnik manbasi, owner approval manbasi emas: approval manbasi yuqoridagi “Source” bandi bo‘lib qoladi.
- **Owner decision:** arbitrary exception message client response’ga chiqarilmaydi. Redaction qo‘shimcha himoya
  qatlami bo‘lib qoladi, yagona himoya emas. `details` maydoni ham secret, token, password, OTP, `initData` va boshqa
  maxfiy qiymatlarni chiqarmasligi kerak.
- **Scope:** 4xx response body, shu jumladan `details`.
- **Consequences:** redaction logging uchun qoladi, lekin client body’si allowlist orqali quriladi. `details` faqat
  `field` + stable `issue` juftligini oladi.
- **Implementation status (2026-12-13):** `ODR-E04` Task 02.18 da runtime’da — arbitrary matn va secret client’ga
  chiqmaydi; `details` faqat `field` + `issue`.
- **Not:** bu qaror mavjud security audit xulosalarini qayta yozmaydi; ularni kuchaytiradi.
- **Owner approval question:** yopilgan.

#### ODR-E05 — HTTP 400 classification

- **Category:** API contract / Error handling.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-13 (owner yorlig‘i D-5).
- **Source:** Project Owner’s explicit approval in conversation, 2026-12-13.
- **Source references:** `docs/backend/ERROR_HANDLING.md` §2.1; `docs/api/API_CONVENTIONS.md` §§2.1, 7.
- **Owner decision:** `VALIDATION_FAILED` faqat DTO validation xatolari uchun. Boshqa oddiy 400 xatolar uchun default
  `BAD_REQUEST`. Feature-specific code ishlatilishi mumkin.
- **Scope:** 400 statusi va uning ikkita sinfi.
- **Consequences (qaror qabul qilingan paytdagi holat):** bugungi runtime har 400 uchun `VALIDATION_FAILED` beradi;
  bu qiymat contract o‘zgarishi, additive emas. `BAD_REQUEST` yangi default code sifatida hujjatlashtirildi,
  runtime’da hali yo‘q edi.
- **Implementation status (2026-12-13):** `ODR-E05` Task 02.18 da runtime’da — oddiy 400 uchun `BAD_REQUEST`, DTO
  validation uchun `VALIDATION_FAILED`.
- **Not:** 422 chegarasi `ODR-E02` da.
- **Owner approval question:** yopilgan.

#### ODR-E06 — HTTP 404 message

- **Category:** API contract / Security.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-13 (owner yorlig‘i D-6).
- **Source:** Project Owner’s explicit approval in conversation, 2026-12-13.
- **Source references:** `docs/backend/ERROR_HANDLING.md` §2.2; `docs/api/API_CONVENTIONS.md` §2.1.
- **Owner decision:** canonical message — `Resource not found.` Framework path yoki ichki route tafsilotlari client’ga
  qaytarilmaydi.
- **Scope:** 404 statusi, `RESOURCE_NOT_FOUND` code bilan birga.
- **Consequences (qaror qabul qilingan paytdagi holat):** bugungi framework javobi (`Cannot GET /path`)
  almashtiriladi; bu contract transition va alohida runtime taskda bajariladi.
- **Implementation status (2026-12-13):** `ODR-E06` Task 02.18 da runtime’da — 404 `Resource not found.`
- **Not:** 404 code’i (`RESOURCE_NOT_FOUND`) o‘zgarmaydi.
- **Owner approval question:** yopilgan.

#### ODR-E07 — HTTP 503 message

- **Category:** API contract / Operations.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-13 (owner yorlig‘i D-7).
- **Source:** Project Owner’s explicit approval in conversation, 2026-12-13.
- **Source references:** `docs/backend/ERROR_HANDLING.md` §2.2; `docs/infrastructure/DEPLOYMENT.md` §6.
- **Owner decision:** `DEPENDENCY_UNAVAILABLE` uchun canonical message — `Service unavailable.`
- **Scope:** 503 statusi va uning canonical matni. Readiness `503` javobi alohida: u error envelope emas, o‘z
  `{"status":"not_ready","dependencies":{…}}` body’sini saqlaydi.
- **Consequences (qaror qabul qilingan paytdagi holat):** bugungi runtime 5xx uchun `Internal server error.` beradi
  va `MESSAGE_BY_STATUS[503]` yozuvi ishlatilmaydi; tasdiqlangan qiymat alohida runtime taskda tatbiq qilinadi.
- **Implementation status (2026-12-13):** `ODR-E07` Task 02.18 da runtime’da — 503 `Service unavailable.`;
  readiness body o‘zgarmagan.
- **Not:** bu qaror status code’ni yoki readiness gate’ni o‘zgartirmaydi.
- **Owner approval question:** yopilgan.

#### ODR-E08 — Nested DTO konvensiyalari

- **Category:** API contract / Validation convention.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-13 (owner yorlig‘i D-8).
- **Source:** Project Owner’s explicit approval in conversation, 2026-12-13.
- **Source references:** `docs/api/API_CONVENTIONS.md` §7; `docs/backend/ERROR_HANDLING.md` §4.
- **Owner decision:** nested DTO’larda `@ValidateNested()` va `@Type(() => NestedDto)` majburiy. Nested object va
  nested array holatlari test bilan qoplanishi kerak.
- **Scope:** barcha nested DTO’lar; nested array uchun `@ValidateNested({ each: true })` ham talab qilinadi.
- **Consequences (qaror qabul qilingan paytdagi holat):** nested qoidalar ishlamay qolgan DTO endi konvensiya
  buzilishi hisoblanadi; har ikki holat uchun valid va invalid payload testi kerak. Test yozish alohida runtime
  task.
- **Implementation status (2026-12-13):** `ODR-E08` Task 02.19 da nested object va nested array uchun test-only DTO
  fixture bilan isbotlangan (e2e 46/46, `branches.1.city` kabi index yo‘llari saqlanadi). Production’da nested DTO
  hali yo‘q — production integratsiyasi ochiq.
- **Not:** bu qaror error code yoki message qiymatlarini o‘zgartirmaydi.
- **Owner approval question:** yopilgan.

### Rate limiting policy — ODR-R01…ODR-R07 (approved 2026-12-13)

Project Owner yettita rate limiting qarorini 2026-12-13 sanasida suhbatda aniq tasdiqladi. **Decision authority:** Project
Owner. **Source:** Project Owner’s explicit approval in conversation, 2026-12-13. Asos hujjat:
`docs/architecture-review/RATE_LIMITING_OWNER_DECISION_PROPOSAL.md` — u **proposal**, qaror manbasi emas; qaror manbasi
yuqoridagi owner tasdig‘i.

**ID izohi:** owner suhbatda `Q-1`…`Q-7` yorliqlarini ishlatdi. Bu yorliqlar registerdagi `Q-04`…`Q-16` IDlari **emas**.
Kollisionni oldini olish uchun register-only oila `ODR-R01`…`ODR-R07` ishlatiladi; `Q-1`…`Q-7` yorliqlari faqat shu
bobdagi jadvalda uchraydi, boshqa hujjat va bo‘limlar `ODR-R*` ID bilan havola qiladi. `ODR-R` prefiksi ilgari
ishlatilmagan va mavjud IDlar o‘zgartirilmagan.

| Owner yorlig‘i (suhbat) | Register ID | Qaror |
|---|---|---|
| Q-1 | `ODR-R01` | MVP pilot arxitekturasi: edge + application + bitta API instance |
| Q-2 | `ODR-R02` | Multi-instance production va distributed limiting |
| Q-3 | `ODR-R03` | Failure policy: fail-closed va fail-open yuzalar |
| Q-4 | `ODR-R04` | MVP pilotning 7 ta boshlang‘ich limit qiymati |
| Q-5 | `ODR-R05` | Edge va application vazifalari taqsimoti |
| Q-6 | `ODR-R06` | Trusted proxy xavfsizlik preconditions (7 ta) |
| Q-7 | `ODR-R07` | HTTP 429 kontrakt: `Retry-After` va error code |

Bu yetti qaror texnologiya, xavfsizlik va API contract siyosati — biznes natija emas. Shu sababli `ODR-A01` va
`ODR-E01`…`ODR-E08` pretsedenti bo‘yicha ular §10 owner approval logida alohida qator olmaydi; log 27 qatorda qoladi.

Bu bob rate limiter implementatsiyasi emas: kod, Nginx, Docker, env, dependency va readiness gate statusi o‘zgarmaydi.

#### ODR-R01 — MVP pilot rate-limiting arxitekturasi

- **Category:** Architecture / Security / Operations.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-13 (owner yorlig‘i Q-1).
- **Decision authority:** Project Owner.
- **Source:** Project Owner’s explicit approval in conversation, 2026-12-13.
- **Source references:** `RATE_LIMITING_OWNER_DECISION_PROPOSAL.md` §Q-1, §Q-5; `docs/architecture/SECURITY_ARCHITECTURE.md`
  §8; `docs/architecture/SYSTEM_ARCHITECTURE.md`; `docs/infrastructure/DEPLOYMENT.md`; `ODR-A01`.
- **Owner decision:** Hybrid arxitektura qabul qilinadi. Nginx edge umumiy per-IP rate limiting bajaradi. API application
  limiteri identity-aware cheklovlarni bajaradi. MVP pilotda bitta API instance ishlatiladi. In-process counterlar process
  restart paytida yo‘qolishi — pilot uchun qabul qilingan cheklov.
- **Scope:** MVP pilot, bitta API instance. Vazifa taqsimoti `ODR-R05` da aniqlashtiriladi; Q-1 dagi “faqat auth/OTP”
  scope‘i alohida saqlanmaydi.
- **Consequences:** pilot bitta instansiyada ishlaydi; restart counterlarni yo‘qotadi va limitlar qisqa vaqt yumshaydi.
  Bu qabul qilingan pilot cheklovi, yashirilgan nosozlik emas.
- **Not:** bu qaror multi-instance production’ga ruxsat bermaydi (`ODR-R02`). Redis yoki boshqa shared store
  tanlanmaydi; `ODR-A01` saqlanadi.
- **Open technical items:** window/algoritm tanlovi, IPv6 prefix, HMAC rotation, alert kanali, Telegram webhook limiti —
  `ODR-R04` da ochiq qoldirilgan.
- **Owner approval question:** yopilgan.

#### ODR-R02 — Multi-instance production va distributed limiting

- **Category:** Architecture / Operations.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-13 (owner yorlig‘i Q-2).
- **Decision authority:** Project Owner.
- **Source:** Project Owner’s explicit approval in conversation, 2026-12-13.
- **Source references:** `RATE_LIMITING_OWNER_DECISION_PROPOSAL.md` §Q-2, §9; `ODR-A01`.
- **Owner decision:** Multi-instance production’dan oldin distributed rate limiting majburiy. Texnologiya keyingi texnik
  baholashda tanlanadi. Redis majburiy emas. PostgreSQL counter, edge + DB yoki boshqa yechimlar keyinchalik dalillar
  asosida baholanadi.
- **ODR-A01 muvofiqligi:** `ODR-A01` distributed rate limiting talabini saqlaydi va hech qanday store nomini aytmaydi. Bu
  qaror ham store tanlamaydi; ziddiyat yo‘q.
- **Scope:** multi-instance production. Bitta instansiya piloticheklovi `ODR-R01` da.
- **Consequences:** multi-instance production gate texnik baholash va alohida qarorgacha yopilmaydi. Bugungi topologiya
  (bitta API container) o‘zgarmaydi.
- **Not:** bu qaror texnologiya tanlovi emas va readiness gate verdictini o‘zgartirmaydi.
- **Owner approval question:** yopilgan.

#### ODR-R03 — Failure policy (fail-closed va fail-open)

- **Category:** Security / Operations / Reliability.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-13 (owner yorlig‘i Q-3).
- **Decision authority:** Project Owner.
- **Source:** Project Owner’s explicit approval in conversation, 2026-12-13.
- **Source references:** `RATE_LIMITING_OWNER_DECISION_PROPOSAL.md` §Q-3 (F-14); `docs/architecture/SECURITY_ARCHITECTURE.md` §8.
- **Owner decision:**
  - Auth / OTP — **fail-closed**.
  - Excel import — **fail-closed**.
  - Catalog / Search — **fail-open**.
  - Contact-events — pilotda Nginx edge limitiga tayanadi.
- **Scope:** yuqoridagi to‘rt yuza. Limiter yoki counter store ishlamay qolgan holat.
- **Consequences:** limiter yoki counter store ishlamasa, auth va import so‘rovni rad etadi; catalog/search ishlashda davom
  etadi va edge per-IP limitiga tayanadi.
- **Not:** “fail-open with alert” deb yozilmaydi — alert kanali tanlanmagan (`O-2` Sentry open). Contact-events uchun
  fail-open yoki fail-closed yorlig‘i berilmaydi: u edge limitiga tayanadi.
- **Owner approval question:** yopilgan.

#### ODR-R04 — MVP pilot limit qiymatlari

- **Category:** Product / Operations / Security.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-13 (owner yorlig‘i Q-4).
- **Decision authority:** Project Owner.
- **Source:** Project Owner’s explicit approval in conversation, 2026-12-13.
- **Source references:** `RATE_LIMITING_OWNER_DECISION_PROPOSAL.md` §Q-4 (L-1…L-7); `docs/api/API_CONVENTIONS.md` §9.
- **Owner decision:** quyidagi yetti boshlang‘ich qiymat tasdiqlangan.

| # | Operatsiya | Limit |
|---|---|---:|
| 1 | Auth — phone | 5/min |
| 2 | Auth — IP | 20/min |
| 3 | Search | 60/min |
| 4 | Contact-events | 30/min |
| 5 | Excel import | 5/hour |
| 6 | Telegram session | 20/min |
| 7 | Admin | 300/min |

- **Scope:** Namangan MVP pilotining boshlang‘ich limitlari. Pilot metrikalari asosida qayta ko‘rib chiqilishi mumkin.
- **Consequences:** qiymatlar endi owner tasdig‘i bilan boshlang‘ich limit; ular runtime’da hali qo‘llanmaydi, chunki limiter
  yo‘q.
- **Not (owner tasdiqlamagan, ochiq texnik masalalar):** sliding window yoki token bucket algoritmi; fixed window
  algoritmi; IPv6 prefix tanlovi; HMAC rotation siyosati; alert kanali; Telegram webhook limit siyosati; qo‘shimcha global
  limitlar. Ular texnik aniqlashtirish uchun ochiq qoladi va `Approved` deb yozilmaydi.
- **Consistency note (hujjat tuzatilmadi):** `API_CONVENTIONS.md` §9 da beshta guruh bor va hammasi `[PROPOSED]` deb
  belgilangan; admin `300/min` qatori u yerda yo‘q. Bu farq alohida consistency taskda tuzatiladi, bu bobda hujjat
  o‘zgartirilmaydi.
- **Owner approval question:** yopilgan.

#### ODR-R05 — Edge va application vazifalari taqsimoti

- **Category:** Architecture / Security.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-13 (owner yorlig‘i Q-5).
- **Decision authority:** Project Owner.
- **Source:** Project Owner’s explicit approval in conversation, 2026-12-13.
- **Source references:** `RATE_LIMITING_OWNER_DECISION_PROPOSAL.md` §Q-5; `docs/infrastructure/DEPLOYMENT.md`;
  `docs/architecture/SECURITY_ARCHITECTURE.md` §8; `ODR-R01`.
- **Owner decision:**
  - **Nginx edge:** umumiy per-IP himoya; qo‘pol IP-based trafik cheklovi.
  - **API application:** telefon bo‘yicha auth/OTP limitlari; user bo‘yicha admin va contact-events limitlari; dealer
    bo‘yicha Excel import limiti; zarur joylarda IP va identity limitlari birgalikda.
- **Additional conditions:**
  - Bir xil limit ikki qatlamda takroran bajarilmaydi.
  - Company identifikatoridan faqat membership tekshirilgandan keyin foydalaniladi.
  - Application limiter faqat auth/OTP bilan cheklanmaydi; u `ODR-R04` dagi identity-based limitlarni qamrab oladi.
  - Redis yoki boshqa shared cache majburiy emas.
- **ODR-R01 bilan munosabat:** bu karta Q-1 ni bekor qilmaydi, uni to‘ldiradi va aniqlashtiradi. Q-1 dagi “faqat
  auth/OTP” scope‘i qabul qilinmagan deb hisoblanadi.
- **Consequences:** har bir so‘rov uchun bitta hisob qatlami javobgar; company kaliti membership tekshiruvisiz ishlamaydi.
- **Not:** bu vazifa taqsimoti Nginx konfiguratsiyasini yoki kodni o‘zgartirmaydi.
- **Owner approval question:** yopilgan.

#### ODR-R06 — Trusted proxy xavfsizlik preconditions

- **Category:** Security / Infrastructure.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-13 (owner yorlig‘i Q-6).
- **Decision authority:** Project Owner.
- **Source:** Project Owner’s explicit approval in conversation, 2026-12-13.
- **Source references:** `RATE_LIMITING_OWNER_DECISION_PROPOSAL.md` §Q-6 (P-1…P-7); `docs/infrastructure/DEPLOYMENT.md`;
  `docs/infrastructure/DOCKER.md`.
- **Owner decision:** quyidagi yetti shart majburiy.

1. Faqat aniq trusted proxy IP/CIDR ishonchli hisoblanadi.
2. Global `trust proxy = true` taqiqlanadi.
3. Nginx `X-Forwarded-For` qiymatini xavfsiz qayta yozadi.
4. API origin tashqi tarmoqdan to‘g‘ridan-to‘g‘ri ochiq bo‘lmaydi.
5. Real deployment topologiyasida `req.ip` integratsion test qilinadi.
6. IPv4-mapped IPv6 manzillar normalizatsiya qilinadi.
7. Proxy hop soni taxmin qilinmaydi; real topologiyadan aniqlanadi.

- **Scope:** barcha edge orqali keladigan so‘rovlar va `req.ip` hisobi.
- **Consequences:** per-IP limit noto‘g‘ri IP ustida ishlamaydi; `X-Forwarded-For` soxta qiymati ishonchli manbadan
  boshqa joydan qabul qilinmaydi.
- **Not:** aniq CIDR, Docker network manzili va hop soni hali belgilanmagan. Ular owner qarori sifatida yozilmaydi;
  ularni texnik baholash aniqlaydi. Bugungi kodda `TRUST_PROXY` kaliti va `trust proxy` sozlamasi yo‘q — implementatsiya
  alohida task.
- **Owner approval question:** yopilgan.

#### ODR-R07 — HTTP 429 kontrakt

- **Category:** API contract / Security.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-13 (owner yorlig‘i Q-7).
- **Decision authority:** Project Owner.
- **Source:** Project Owner’s explicit approval in conversation, 2026-12-13.
- **Source references:** `RATE_LIMITING_OWNER_DECISION_PROPOSAL.md` §Q-7; `docs/api/API_CONVENTIONS.md` §9;
  `docs/backend/ERROR_HANDLING.md` §§2, 3; `ODR-E01`…`ODR-E08`.
- **Owner decision:**
  - `Retry-After` majburiy response header, sekundlarda.
  - Umumiy rate-limit code: `RATE_LIMITED`.
  - OTP urinish chegarasi: `AUTH_TOO_MANY_ATTEMPTS`.
  - Boshqa rate-limit holatlari: `RATE_LIMITED`.
  - `X-RateLimit-*` headerlari MVP uchun talab qilinmaydi.
- **Scope:** 429 javobi va uning header/code qoidalari. Mavjud error envelope saqlanadi; bu qaror envelope’ni
  almashtirmaydi.
- **Consequences (2026-12-13 holati):** `RATE_LIMITED` va `AUTH_TOO_MANY_ATTEMPTS` codlari runtime’da mavjud, lekin 429
  javobiga `Retry-After` header qo‘shilmaydi va u CORS `exposedHeaders`da yo‘q; limiter yo‘q, shuning uchun bu qoida hali
  runtime’da bajarilmaydi.
- **Implementation status (2026-12-13 — texnik yozuv, qaror emas):** `Retry-After` va CORS `exposedHeaders` ishi alohida
  runtime taskda. Bu yozuv approval sanasini, `Approved` statusini yoki qaror matnini o‘zgartirmaydi.
- **Not:** `AUTH_TOO_MANY_ATTEMPTS` faqat OTP urinishlar chegarasi uchun; HTTP so‘rov tezligi limiti uchun ishlatilmaydi.
- **Owner approval question:** yopilgan.

#### ODR-D01 — Deployment Variant B (Docker Compose with Nginx and API)

- **Category:** Infrastructure / Deployment / Security.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-21.
- **Decision authority:** Project Owner.
- **Source:** Project Owner’s explicit approval, 2026-12-21.
- **Source references:** `docs/architecture-review/TRUSTED_PROXY_DEPLOYMENT_PREREQUISITES.md` (ODR-R06);
  `docs/infrastructure/DEPLOYMENT.md`; `docs/infrastructure/DOCKER.md`; `docs/infrastructure/ENVIRONMENT_VARIABLES.md`.

- **Owner decision:** Deployment Variant B is selected: Docker Compose with Nginx and API containers.

Approved trust-boundary assumptions:
1. Docker host and Docker administrators are inside the trusted boundary.
2. The dedicated API proxy network is restricted to exactly two services: Nginx and API.
3. Other application containers must not join the API proxy network.
4. API must not publish its port to the host or external networks.
5. Public traffic enters through Nginx.
6. Nginx must safely overwrite client-supplied `X-Forwarded-For`.
7. Blanket Express `trust proxy = true` remains prohibited.
8. The exact trusted proxy IP/CIDR and proxy hop count must be determined from actual measurements, never guessed.

- **Scope:** deployment topology and trust boundary for the MVP pilot. This decision does not by itself establish production
  ODR-R06 readiness.
- **Consequences:** Variant A and Variant C are not selected for this deployment. API exposure must be verified by Operations.
  The exact trusted proxy CIDR, Docker network subnet, Nginx-to-API socket peer, proxy hop count, firewall evidence and TLS
  termination details remain unresolved inputs.
- **Not:** this decision does not approve any particular IP, CIDR, subnet or proxy hop count. It does not change Database Freeze
  or Initial Migrations status. It does not implement rate limiting.
- **Owner approval question:** yopilgan — javob yuqoridagi “Owner decision” bandi.

### Identity & Tenancy qarorlari — Q-Identity-01…Q-Identity-09 (approved 2026-12-14; Q-Identity-05 shartli)

Project Owner Identity & Tenancy qarorlarini 2026-12-14 sanasida tasdiqladi. **Decision authority:** Project Owner.
**Source:** Project Owner’s explicit approval, 2026-12-14. Asos hujjat:
`docs/architecture-review/IDENTITY_TENANCY_OWNER_DECISION_PROPOSAL.md` — u **proposal**, qaror manbasi emas; qaror manbasi
yuqoridagi owner tasdig‘i. Qaror mazmuni tasdiqlangan matnga aynan mos; hech qanday scope qo‘shilmagan.

**ID izohi:** `Q-Identity-01`…`Q-Identity-09` ID oilasi proposal hujjatida berilgan. To‘qqizta ID registerda birinchi
marta shu bobda yuritiladi; mavjud IDlar o‘zgartirilmagan va yangi ID ixtiro qilinmagan. Sakkizta ID approved holatda.
`Q-Identity-05` shartli: uning Dealer scope’i TZ bilan tasdiqlangan, distribyutor scope’i ochiq qoladi.

Bu qarorlar xavfsizlik, biznes va ma’lumot saqlash siyosati natijasi. `ODR-A01`, `ODR-E01`…`ODR-E08` va `ODR-R01`…`ODR-R07`
pretsedenti bo‘yicha ular §10 owner approval logida alohida qator olmaydi; log 27 qatorda qoladi.

Bu bob hech qanday implementatsiyani tasdiqlamaydi: Prisma schema, migration, kod, konfiguratsiya va readiness gate
statusi o‘zgarmaydi.

#### Q-Identity-01 — Refresh token oilasi

- **Category:** Security / Authentication / Data model.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-14.
- **Decision authority:** Project Owner.
- **Source:** Project Owner’s explicit approval, 2026-12-14.
- **Source references:** `IDENTITY_TENANCY_OWNER_DECISION_PROPOSAL.md` §Q-Identity-01; `docs/backend/AUTHENTICATION.md`
  §§2, 4, 5, 9.
- **Owner decision:**
  - Bitta `UserSession` bitta refresh-token oilasini ifodalaydi.
  - Refresh-token reuse/replay aniqlansa, shu session’ga tegishli barcha refresh tokenlar bekor qilinishi shart.
  - Alohida `familyId` talab qilinmaydi.
- **Scope:** oila tushunchasi va reuse/replay oqibati. Bu karta column, index yoki transaction mexanikasini tanlamaydi.
- **Consequences:** bitta login — bitta session — bitta oila; parallel loginlar alohida qoladi; reuse bir session’ni
  to‘liq bekor qiladi.
- **Not:** implementation, schema o‘zgarishi va migration bu qaror bilan tasdiqlanmaydi.
- **Owner approval question:** yopilgan.

#### Q-Identity-02 — Birinchi Super Admin bootstrap’i

- **Category:** Security / Operations / Governance.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-14.
- **Decision authority:** Project Owner.
- **Source:** Project Owner’s explicit approval, 2026-12-14.
- **Source references:** `IDENTITY_TENANCY_OWNER_DECISION_PROPOSAL.md` §Q-Identity-02; TZ §§3, 9.2;
  `docs/database/DATABASE_RULES.md` §13.
- **Owner decision:**
  - Birinchi Super Admin himoyalangan CLI bootstrap jarayoni orqali yaratilishi shart.
  - Bootstrap bir martalik bo‘lishi shart.
  - Birinchi Super Adminni oddiy API endpoint yoki ochiq berilgan environment variable orqali yaratish taqiqlanadi.
  - Xavfsizlik tekshiruvlari va takroriy ishga tushishdan himoya texnik dizayn jarayonida belgilanishi shart.
- **Scope:** bootstrap kanali va bir martalik qoida. CLI nomi, flag’lari, audit qatori joyi va boshqa mexanika texnik
  dizayn savoli bo‘lib qoladi.
- **Consequences:** birinchi admin faqat himoyalangan, bir martalik yo‘l bilan yaratiladi; API va env orqali yaratish yo‘li
  yopiq qoladi.
- **Not:** bu karta `user_roles` modelini yoki seed/CLI implementatsiyasini tasdiqlamaydi.
- **Owner approval question:** yopilgan.

#### Q-Identity-03 — O‘chirilgan foydalanuvchi telefon raqamini qayta ishlatish

- **Category:** Security / Identity / Data governance.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-14.
- **Decision authority:** Project Owner.
- **Source:** Project Owner’s explicit approval, 2026-12-14.
- **Source references:** `IDENTITY_TENANCY_OWNER_DECISION_PROPOSAL.md` §Q-Identity-03;
  `docs/database/DATABASE_RULES.md` §8; `docs/requirements/USER_ROLES_AND_PERMISSIONS.md` §7; TZ §9.1.
- **Owner decision:**
  - Telefon raqamlari account o‘chirilgandan keyin qayta ishlatilishi mumkin.
  - Yangi da’vogar telefon egaligini OTP orqali muvaffaqiyatli tasdiqlashi shart.
  - Unikallik faol (active) foydalanuvchilarga taalluqli.
  - Eski foydalanuvchining sessionlari va autentifikatsiya credential’lari bekor qilinishi shart.
  - Kompaniya membership’lari, rollari va permission’lari hech qachon yangi accountga o‘tmaydi.
  - Tarixiy yozuvlar va audit ma’lumotlari o‘zining alohida retention siyosatiga bo‘ysunadi.
- **Scope:** qayta ishlatish sharti va yangi accountning bo‘sh boshlanishi. Accountni tiklash (restoration) yoki
  ma’lumotni o‘chirish qoidalari bu kartada tanlanmagan.
- **Consequences:** yangi account eski accountning kompaniyalari, sessionlari yoki grantlarini meros olmaydi; eski yozuv
  tarix uchun alohida qoladi.
- **Not:** partial unique index, migration va kod o‘zgarishi texnik ish bo‘lib qoladi; bu karta ularni tanlamaydi.
- **Owner approval question:** yopilgan.

#### Q-Identity-04 — Refresh token retention

- **Category:** Security / Data retention.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-14.
- **Decision authority:** Project Owner.
- **Source:** Project Owner’s explicit approval, 2026-12-14.
- **Source references:** `IDENTITY_TENANCY_OWNER_DECISION_PROPOSAL.md` §Q-Identity-04;
  `docs/database/DATABASE_RULES.md` §8; register kartasi Q-06.
- **Owner decision:**
  - Raw refresh token hech qachon saqlanmaydi; faqat hash va zarur metadata saqlanadi.
  - Faol va muddati o‘tmagan tokenlar session faol bo‘lguncha qoladi.
  - Revoked yoki expired token yozuvlari tokenning dastlabki `expiresAt` qiymatidan keyin 30 kun qoladi.
  - Shu muddatdan keyin cleanup ularni olib tashlashi mumkin.
  - Cleanup davriy, idempotent va cheklangan (bounded) batch’da bo‘lishi shart.
  - Audit-log retention mustaqil.
- **Scope:** refresh token sinflari uchun saqlash muddati va cleanup sharti.
- **Consequences:** reuse/replay tekshiruvi uchun 30 kunlik oyna saqlanadi; aktiv tokenlar muddatidan oldin o‘chirilmaydi.
- **Not:** scheduler, queue, jadval shakli va cleanup implementatsiyasi bu kartada tanlanmagan. Audit-log muddati Q-06
  bo‘yicha ochiq.
- **Owner approval question:** yopilgan.

#### Q-Identity-05 — Distribyutor uchun STIR talabi

- **Category:** Business / Verification / Data model (feature-specific).
- **Status:** **Shartli (partly recorded)** — owner 2026-12-14 da shartli tasdiq berdi. Dealer scope’i TZ §5.1 bilan
  tasdiqlangan; distribyutor scope’i **open**.
- **Decision authority:** Project Owner (shartli tasdiq, 2026-12-14).
- **Source:** Project Owner’s conditional approval, 2026-12-14; TZ §5.1.
- **Source references:** `IDENTITY_TENANCY_OWNER_DECISION_PROPOSAL.md` §Q-Identity-05; TZ §5.1 (Sahifa 7);
  `docs/database/DATA_DICTIONARY.md` `companies`; `docs/requirements/FUNCTIONAL_REQUIREMENTS.md` FR-011.
- **TZ evidence (checked in the PDF):**
  - **TZ §5.1 “Diler ro‘yxatdan o‘tishi”, Sahifa 7:** ro‘yxat maydonlari qatorida “STIR” bor. Bu TZ’dagi yagona
    kompaniya ro‘yxatdan o‘tish bloki; alohida distribyutor ro‘yxatdan o‘tish bo‘limi yo‘q.
  - **TZ §1, Sahifa 2:** platforma “dilerlar, distribyutorlar va chakana savdo do‘konlarini” birlashtiradi.
  - **TZ §3 rollar jadvali, Sahifa 3:** distribyutor roli yo‘q; Dealer Owner/Manager/Operator bor.
  - **TZ §9.1, 5-qadam, Sahifa 15:** foydalanuvchi turi faqat “do‘kon yoki diler”.
  - **TZ §11 tarif jadvali, Sahifa 16:** Enterprise qatori “Katta distribyutorlar” deb izohlanadi.
  - **TZ §14.4, Sahifa 18:** “Bitta distribyutorning bir nechta filiallari bo‘lishi mumkin”; filial modeli bitta
    kompaniya sifatida tavsiflanadi.
- **Owner decision (verified scope):** TZ §5.1 bo‘yicha Dealer kompaniya ro‘yxatdan o‘tishida STIR maydoni majburiy.
- **Open scope:** TZ distribyutorni alohida kompaniya/subyekt deb ham, Dealer kategoriyasi deb ham aniq belgilamaydi.
  Shu sababli distribyutor uchun STIR majburiyligi qaror qilinmagan. Yangi majburiy talab qo‘shilmagan.
- **Missing business clarification:** distribyutor TZ ma’nosida Dealer kompaniyaning kategoriyasi (type) mi yoki alohida
  kompaniya/subyekt mi? Javobgacha distribyutor STIR talabi open qoladi.
- **Not:** STIR’ning huquqiy validatsiya qoidalari, global unikalligi va verification-provider talabi bu kartada
  tanlanmagan; ular uchun TZ’da asos yo‘q.
- **Owner approval question:** distribyutor Dealer kategoriyasi bo‘lsa — yopilgan; aks holda ochiq.

#### Q-Identity-06 — Role va permission modul egaligi

- **Category:** Architecture / Security / Ownership.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-14.
- **Decision authority:** Project Owner.
- **Source:** Project Owner’s explicit approval, 2026-12-14.
- **Source references:** `IDENTITY_TENANCY_OWNER_DECISION_PROPOSAL.md` §Q-Identity-06; `docs/backend/MODULES.md` §§3, 24;
  `docs/architecture-review/IMPLEMENTATION_READINESS_GATE.md` §6 (IR-04); `docs/database/DATABASE_RULES.md` §7.
- **Owner decision:**
  - `CompanyMembersModule` kompaniya membership va kompaniya-scoped rollarni boshqaradi.
  - `AdminModule` platform rollari va individual permission grantlarini boshqaradi.
  - `CompaniesModule` bu sohada faqat o‘qiydi (read-only).
- **Scope:** yozuvchi modul egaligi. Role/permission katalogi va `role_permissions` matritsasi egaligi bu kartada alohida
  tanlanmagan; u texnik dizayn savoli bo‘lib qoladi.
- **Consequences:** `company_members` yozuvchisi — `CompanyMembersModule`; platform grantlar yozuvchisi — `AdminModule`;
  `CompaniesModule` resolution uchun o‘qiydi.
- **Not:** bu karta jadval, kod yoki migration yaratmaydi va `TD-01` texnik savolini yopmaydi.
- **Owner approval question:** yopilgan.

#### Q-Identity-07 — Moderatorga individual permission grantlari

- **Category:** Security / Authorization.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-14.
- **Decision authority:** Project Owner.
- **Source:** Project Owner’s explicit approval, 2026-12-14.
- **Source references:** `IDENTITY_TENANCY_OWNER_DECISION_PROPOSAL.md` §Q-Identity-07; TZ §3.1;
  `docs/backend/AUTHORIZATION.md` §4; `docs/database/DATABASE_RULES.md` §7;
  `docs/requirements/USER_ROLES_AND_PERMISSIONS.md` §§2–3.
- **Owner decision:**
  - Moderatorga individual permission’ni faqat Super Admin bera oladi.
  - Har bir grant majburiy sabab (reason) bilan bo‘lishi shart.
  - Har bir grant majburiy amal qilish muddatiga (expiration) ega bo‘lishi shart.
  - Muddati tugagan grant endi access bermaydi.
  - Grant va bekor qilish (revocation) operatsiyalari audit qilinishi shart.
  - Moderator o‘ziga permission bera olmaydi.
- **Scope:** grantor, majburiy reason, majburiy expiry, expired grantning kuchi, audit va self-grant taqiqi.
- **Consequences:** muddatsiz yoki sababsiz grant yo‘l qo‘yilmaydi; self-grant taqiqlanadi; grant/revoke auditga tushadi.
- **Not:** `user_permissions` jadvali shakli, index va transaction mexanikasi texnik ish bo‘lib qoladi; bu karta ularni
  tanlamaydi va `TD-01` ni yopmaydi.
- **Owner approval question:** yopilgan.

#### Q-Identity-08 — Moderator va dealer manfaatlar to‘qnashuvi

- **Category:** Security / Business integrity.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-14.
- **Decision authority:** Project Owner.
- **Source:** Project Owner’s explicit approval, 2026-12-14.
- **Source references:** `IDENTITY_TENANCY_OWNER_DECISION_PROPOSAL.md` §Q-Identity-08; TZ §§3, 3.1;
  `docs/requirements/USER_ROLES_AND_PERMISSIONS.md` §7.
- **Owner decision:**
  - Moderator o‘zi egalik qiladigan Dealer kompaniyasini moderatsiya qila olmaydi.
  - Moderator Dealer kompaniyaning egasi yoki a’zosi bo‘la olmaydi.
  - Agar Dealer kompaniya a’zoligi zarur bo‘lsa, avval moderator imtiyozlari bekor qilinishi shart.
  - Bu cheklovlar server tomonda bajarilishi va audit nazorati bilan qoplanishi shart.
- **Scope:** moderator rolini Dealer kompaniya egaligi/a’zoligi bilan birga tutish taqiqlanadi.
- **Consequences:** ruxsat beradigan exception yo‘li yo‘q; a’zolik kerak bo‘lsa moderator imtiyozlari avval bekor qilinadi.
- **Not:** tekshiruv qayerda va qanday bajarilishi (guard, service, test) texnik dizayn savoli bo‘lib qoladi.
- **Owner approval question:** yopilgan.

#### Q-Identity-09 — Super Admin uchun ikki bosqichli autentifikatsiya

- **Category:** Security / Authentication.
- **Status:** **Approved** — owner tasdiqladi, 2026-12-14.
- **Decision authority:** Project Owner.
- **Source:** Project Owner’s explicit approval, 2026-12-14.
- **Source references:** `IDENTITY_TENANCY_OWNER_DECISION_PROPOSAL.md` §Q-Identity-09; TZ §9.2;
  `docs/backend/AUTHENTICATION.md`.
- **Owner decision:**
  - Production’da Super Admin accountlari uchun ikki bosqichli autentifikatsiya (2FA) majburiy.
  - 2FA sozlanmagan Super Admin accounti production’da Super Admin imtiyozlarini ishlata olmaydi.
  - Bajarilish (enforcement) server tomonda bo‘lishi shart.
  - 2FA recovery jarayoni xavfsiz va audit qilinadigan bo‘lishi shart.
  - Aniq 2FA usuli, enrollment oqimi va recovery implementatsiyasi texnik dizayn savoli bo‘lib qoladi.
- **Scope:** production talabi va server-side enforcement. Metod, enrollment va recovery — texnik dizayn.
- **Consequences:** 2FA’siz Super Admin production’da imtiyoz ishlata olmaydi; recovery tartibi auditlanadi.
- **Not:** bu karta 2FA usulini tanlamaydi va schema/kod o‘zgarishini tasdiqlamaydi.
- **Owner approval question:** yopilgan.

### Admin Panel qarorlari — ODR-ADMIN-01…ODR-ADMIN-13 (ODR-ADMIN-01…12 approved 2026-12-31; ODR-ADMIN-13 approved 2027-01-01)

Project Owner Admin Panel arxitekturasi va avtorizatsiyasi bo‘yicha qarorlarni 2026-12-31 sanasida tasdiqladi. **Decision authority:** Project Owner. **Source:** Project Owner’s explicit approval in the ADMIN-02 task, 2026-12-31. Asosiy texnik hujjat: [`ADMIN_PANEL_ARCHITECTURE_V1.md`](ADMIN_PANEL_ARCHITECTURE_V1.md); kirish auditi: ADMIN-01 read-only audit (2026-12-31).

Bu qarorlar xavfsizlik, API contract va arxitektura siyosati natijasi; `Q-Identity-*` va `ODR-E*`/`ODR-R*` pretsedenti bo‘yicha §10 owner approval logida alohida qator olmaydi; log 27 qatorda qoladi. Bu bob runtime implementatsiyani, katalog o‘zgarishini, provisioningni, schema/migration yoki DB accessni tasdiqlamaydi. **Database Freeze NO-GO** va boshqa readiness verdictlari o‘zgarmaydi.

#### ODR-ADMIN-01 — Dealer permission separation va role mapping (D1)

- **Status:** **Approved** — owner tasdiqladi, 2026-12-31.
- **Owner decision:** `dealer:read` va `dealer:moderate` mustaqil, platform-scoped permissionlar. `dealer:read` faqat tasdiqlangan dealer kompaniya list/detail o‘qishiga; `dealer:moderate` mavjud approve/reject/suspend/restore/reconsider amallariga ruxsat beradi. Hech biri ikkinchisini implicit bermaydi. Ikkalasi company-scoped grantlar orqali berilmaydi. Tasdiqlangan mapping: `dealer_moderator` — `dealer:read` va `dealer:moderate`; `catalog_moderator`, `dealer_owner`, `store` va oddiy authenticated foydalanuvchilar qo‘shimcha dealer admin permission olmaydi. Mavjud moderator access o‘zgarishlari controlled va audited provisioning orqali bo‘ladi; jimgina grant taqiqlanadi.
- **Not:** katalog kodi, provisioning yoki DB o‘zgarishi bu qaror bilan bajarilmaydi.

#### ODR-ADMIN-02 — Super Admin dealer permissions (D2)

- **Status:** **Approved** — owner tasdiqladi, 2026-12-31.
- **Owner decision:** `super_admin` rolida `role:manage` va `settings:manage` saqlanadi va unga `dealer:read` hamda `dealer:moderate` aniq qo‘shiladi. Super Admin uchun cheksiz avtorizatsiya bypass yo‘q: permission enforcement, self-moderation, manfaatlar to‘qnashuvi, audit, production 2FA, account va session validity talablari saqlanadi. Wildcard permission ishlatilmaydi.

#### ODR-ADMIN-03 — Admin API route architecture (D3)

- **Status:** **Approved** — owner tasdiqladi, 2026-12-31.
- **Owner decision:** `GET /api/v1/admin/companies` va `GET /api/v1/admin/companies/:companyId` — platform `dealer:read`, faqat dealer company type. Mavjud `POST /api/v1/admin/companies/:companyId/{approve,reject,suspend,restore,reconsider}` — platform `dealer:moderate`. Read endpointlar uchun alohida `AdminCompaniesReadController` kerak; mavjud controller class-level `dealer:moderate` meros qilib olinmasin. Modul egaligi va boundarylar saqlanadi. `/admin/dealers` va `PATCH status` kabi eski rejalashtirilgan hujjatlar kod bilan moslashtiriladi; implemented va planned endpointlar ajratiladi.

#### ODR-ADMIN-04 — Data minimization va field visibility (D4)

- **Status:** **Approved** — owner tasdiqladi, 2026-12-31.
- **Owner decision:** Admin list allowlist: company ID, name, type, status, region information, created/updated timestamp, approved logo information. Detail qo‘shimcha: masked phone, masked STIR, faqat asoslangan bo‘lsa responsible person, faqat asoslangan bo‘lsa legal address. Conditional maydonlar business necessity va exact disclosure rules belgilanmaguncha excluded. Default excluded: raw phone, full STIR, Telegram username/identifier, internal moderation notes, sensitive rejection/suspension details, `primaryUserId`, `verifiedBy`, auth/session information, audit metadata, keraksiz DB maydonlari. Kelajakdagi full-sensitive access alohida authorization va audit qarorini talab qiladi. Explicit allowlisted DTO ishlatiladi; raw Prisma `Company` entity admin HTTP javoblarida ko‘rinmaydi. Bu talab read va moderation mutation javoblariga ham tegishli.

#### ODR-ADMIN-05 — Audit history access (D5)

- **Status:** **Approved** — owner tasdiqladi, 2026-12-31.
- **Owner decision:** `dealer:read` audit tarixiga ruxsat bermaydi; `dealer:moderate` ham audit tarixini avtomatik bermaydi. Audit history alohida kelajakdagi capability. `audit:read` alohida katalog va implementation milestone talab qiladi; audit history UI hozirgi MVPdan tashqarida. `audit:read` ADMIN-02 da yaratilmaydi.

#### ODR-ADMIN-06 — Non-dealer company handling (D6)

- **Status:** **Approved** — owner tasdiqladi, 2026-12-31.
- **Owner decision:** Dealer admin endpointlari faqat `type = dealer` kompaniyalar bilan ishlaydi. Authenticated va authorized so‘rovlar uchun non-dealer, mavjud bo‘lmagan va soft-deleted kompaniyalar tegishli joyda generic HTTP 404 `RESOURCE_NOT_FOUND` qaytaradi; non-dealer kompaniya mavjudligi oshkor qilinmaydi. Qoida list filter, detail va barcha besh moderation actionga tegishli. Auth/authz xatolari semantikasi saqlanadi. `transitionCompany` va `lockCompanyById` projection tuzatishi alohida implementation milestone (ADMIN-02A) ishi.

#### ODR-ADMIN-07 — Administrative read va mutation audit policy (D7)

- **Status:** **Approved** — owner tasdiqladi, 2026-12-31.
- **Owner decision:** Oddiy dealer list/filter/search/standard detail read — sanitized operational request logging, har read uchun majburiy DB audit row yo‘q, raw sensitive search qiymatlari loglanmaydi. Privileged sensitive-data disclosure — majburiy audit event va alohida authorization talablari. Administrative mutationlar — majburiy audit event, transaction atomicity va redaction saqlanadi. Permission grant/revoke — majburiy audit event. Operational va audit loglarda keraksiz PII bo‘lmasin; mavjud retention siyosati saqlanadi.

#### ODR-ADMIN-08 — Administrative rate limiting (D8)

- **Status:** **Approved** — owner tasdiqladi, 2026-12-31.
- **Owner decision:** `ODR-R04` admin limiti saqlanadi: authenticated admin user uchun 300 requests/minute. Developmentda in-memory limiter, unit testlarda deterministic in-memory limiter ruxsat etiladi. Productionda barcha API instance’lar bo‘ylab shared enforcement majburiy; bir nechta replica effective per-user limitni ko‘paytirmaydi. Approved hybrid edge/application rate-limiting arxitekturasi, HTTP 429 va `Retry-After` contractlari saqlanadi. Redis qabul qilinmaydi; yangi DB jadvali, migration yoki storage texnologiyasi tasdiqlanmaydi. Storage tanlovi alohida engineering prerequisite sifatida hujjatlashtiriladi.

#### ODR-ADMIN-09 — Oldindan tasdiqlangan security qarorlarini saqlash (D9)

- **Status:** **Approved** — owner tasdiqladi, 2026-12-31; yangi mustaqil siyosat emas, mavjud qarorlarni saqlash bayoni.
- **Owner decision:** `Q-Identity-07`, `Q-Identity-08` va `Q-Identity-09` qayta ochilmaydi va takrorlanmaydi. Ularning tasdiqlangan siyosati to‘liq saqlanadi: individual grantlarni faqat Super Admin beradi, reason/expiry mandatory, expired grant access bermaydi, grant/revoke auditlanadi, self-grant taqiqlanadi; moderator va dealer manfaatlar to‘qnashuvi siyosati role assignment va dealer membership o‘zgarishlarida concurrency-safe enforcement bilan qo‘llanadi, self-moderation denial saqlanadi; production Super Admin 2FA majburiy va readiness gate saqlanadi. Tasdiqlangan siyosat bilan tugallanmagan implementatsiya ajratiladi; implementation gap yopilgan deb belgilanmaydi.

#### ODR-ADMIN-10 — Frontend permission discovery (D10)

- **Status:** **Approved** — owner tasdiqladi, 2026-12-31.
- **Owner decision:** Kelajakdagi authenticated `GET /api/v1/auth/me` faqat joriy foydalanuvchining zarur identity ma’lumoti va frontendga kerakli effective platform permissionlarini qaytaradi. Valid authenticated session talab qiladi; joriy authorization holati, revoked/expired grantlar hisobga olinadi; cross-user/shared cache yo‘q; protected internal data va keraksiz company permissionlar chiqmaydi. `Q-19` va `M1` authentication dizayni saqlanadi; rol yoki permissionlar JWT ichiga joylanmaydi. Frontend permissionlari UX uchun; backend har protected so‘rovda authoritative. Frontend refresh, session expiry, revocation, 401 va 403 handling hujjatlashtiriladi.

#### ODR-ADMIN-11 — Moderation mutation response minimization (D11)

- **Status:** **Approved** — owner tasdiqladi, 2026-12-31.
- **Owner decision:** Barcha besh mavjud moderation mutation endpointi explicit minimal allowlisted DTO qaytaradi. `dealer:moderate` bor, lekin `dealer:read` yo‘q caller mutation javobi orqali aloqasiz dealer kompaniya tafsilotlarini olmaydi. Minimal response shape hujjatlashtiriladi; operation confirmation, error contractlar va transaction behavior saqlanadi. Response contractni o‘zgartirishdan oldin mavjud consumerlar tekshiriladi va compatibility talablari hujjatlashtiriladi. ADMIN-02 da runtime o‘zgarishi yo‘q.

#### ODR-ADMIN-12 — Admin Panel MVP scope (D12)

- **Status:** **Approved** — owner tasdiqladi, 2026-12-31.
- **Owner decision:** MVP: secure authenticated admin access, permission-aware navigation, admin layout/sidebar, dealer moderation queue, dealer company listing, search, status filters, pagination, dealer company details, approve/reject/suspend/restore/reconsider, confirmation dialogs, loading/empty/error states, Uzbek va Russian localization, responsive desktop/mobile, keyboard accessibility, authorization va E2E verification. Deferred: dashboard statistics, user administration, store administration, role/permission management UI, audit history UI, Telegram administration, Excel monitoring, system settings, additional admin product management UI. Frontend UI deferred bo‘lgani uchun mavjud backend capabilitylar olib tashlanmaydi.

#### ODR-ADMIN-13 — Company Logo URL Security and Media Allowlist Policy (approved 2027-01-01)

- **Status:** **Approved** — Project Owner tasdiqladi, 2027-01-01. **Decision authority:** Project Owner.
- **Title:** Company Logo URL Security and Media Allowlist Policy.
- **Owner decision:** Company logo URL uchun quyidagilar tasdiqlangan: (1) HTTPS URL faqat approved storage/CDN host allowlist’iga mos bo‘lsa ruxsat etiladi; (2) productionda HTTP URL taqiqlanadi; (3) `javascript:`, `data:`, `file:` va `blob:` sxemalari saqlangan company logo URL uchun taqiqlanadi; (4) noma’lum va tasdiqlanmagan tashqi domenlar taqiqlanadi; (5) storage/CDN domenlari aniq konfiguratsiya qilinadi; (6) mavjud unsafe yoki invalid saqlangan logo URL’lar public va admin API javoblarida `null` sifatida qaytariladi; (7) logo yo‘q yoki `null` bo‘lishi qo‘llab-quvvatlanadi; (8) kelajakdagi frontend consumer’lar valid logo bo‘lmaganda tegishli placeholder ko‘rsatadi; (9) siyosat company creation, company update, company read, admin read API va Store Search logo exposure’ga bir xil qo‘llanadi; (10) bu qaror storage provider tanlamaydi; (11) hech qanday production domeni implicit tasdiqlanmaydi.
- **Implementation status:** Policy utility, configuration (`COMPANY_LOGO_ALLOWED_HOSTS`) va company/admin/Store Search integraciyasi ADMIN-05 scope’ida; production storage/CDN domeni va provider hali konfiguratsiya qilinmagan va tanlanmagan. Batafsil: [`COMPANY_LOGO_URL_POLICY.md`](../architecture/COMPANY_LOGO_URL_POLICY.md) va [`ADMIN_05_BACKEND_ACCEPTANCE.md`](ADMIN_05_BACKEND_ACCEPTANCE.md).
- **Not:** Bu qaror schema, migration, yangi dependency, real production hostname yoki tashqi media fetch’ni tasdiqlamaydi. Database Freeze **NO-GO** va production readiness verdict’lari o‘zgarmaydi.

## 6. Technical Lead / Architecture decisions

These are not owner approvals. Responsible roles make and record technical dispositions, escalating only if the result changes a business requirement. D-series status remains as recorded in the source ADR.

### 6.0 Status vocabulary and approval authority

- `docs/architecture-review/ARCHITECTURE_DECISIONS.md` glossary: **Proposed** — “recommended by this review, awaiting
  project-owner approval”; **Accepted** — “approved explicitly by the project owner”; va “no decision may be marked
  Accepted by an agent. Only the project owner can do that”.
- Demak ikki xil authority bor: **mazmun/tavsiya disposition’i** — Technical Lead/Architect (D-04…D-08, TD-01…TD-14);
  **status acceptance** — faqat project owner. §11 texnik disposition’ni yozadi; hech bir status `Accepted` ga
  o‘tkazilmaydi va bu registerda `Accepted` so‘zi holat sifatida ishlatilmaydi.
- Yuqoridagi “These are not owner approvals” iborasi “D-series Architect tomonidan yopilgan” degani **emas**: u faqat
  §11 logiga owner biznes qarori yozilmasligini bildiradi. Shuning uchun bu ikki gap ziddiyat emas.
- **ADR governance:** `docs/architecture-review/IMPLEMENTATION_READINESS_GATE.md` §14 (1–2 bandlar) ADR-001 closure
  va ADR-002…ADR-005 tasdiqini owner authority deb sanaydi. Bu to‘g‘ri — ADR statusini faqat owner `Accepted` qila
  oladi. Lekin ADR mazmuni texnik arxitektura tanlovi: owner uni biznes siyosati sifatida emas, governance akti
  sifatida tasdiqlaydi. Shu bois ADR closure §10 biznes logiga qator bo‘lib qo‘shilmaydi (log 27 qator bo‘lib qoladi)
  va **TD-06** orqali §11 da yuritiladi.
- **Joriy ADR holati (o‘zgartirilmaydi):** ADR-001 qisman owner-approved (Prisma, Prisma 7.x Stable, Node.js 24 LTS);
  qolgan stack tanlovlari Technical Lead va formal closure kutmoqda; ADR-002…ADR-005 tasdiqlanmagan.

### D-04 — Company context selector and authorization

- **Status:** Proposed. **Sources:** `docs/architecture-review/ARCHITECTURE_DECISIONS.md` §D-04;
  `docs/backend/AUTHORIZATION.md` §3; TZ §§3.1, 9.2.
- **Responsible role:** Backend Architect / Security Lead.
- **Technical question:** choose header selector, URL company path, or JWT claim with revocation semantics.
- **Recommendation:** current per-request membership-checked `X-Company-Id`; it limits stale access after membership revocation.
- **Dependencies:** CompanyMembersModule ownership and authorization protocol.
- **Required evidence/gate:** threat/authorization review, cross-company denial cases, membership revocation test. Owner escalation only if company-switch or revocation UX changes materially.

### D-05 — MVP search architecture

- **Status:** Proposed; IR-03 projection details unresolved. **Sources:** `docs/architecture-review/ARCHITECTURE_DECISIONS.md` §D-05;
  `docs/architecture-review/SEARCH_ARCHITECTURE_REVIEW.md` §§3–5; `docs/database/DATABASE_RULES.md` §14; TZ §§4.2, 14.1, 17.1.
- **Responsible role:** Database/Search Architect.
- **Technical question:** PostgreSQL MVP implementation and source/projection/update/index strategy.
- **Recommendation:** PostgreSQL MVP; translation/alias source of truth plus rebuildable projection if logical review confirms it. Do not claim benchmark performance.
- **Dependencies:** D-03 product model; ADR-005; search requirements.
- **Required evidence/gate:** logical schema review; extension/index migration replay plan; language and benchmark acceptance against TZ. Escalate if product search requirements cannot be met.

### D-06 — Telegram `initData` handling

- **Status:** Proposed; Mini App optional/deferred. **Sources:** `docs/architecture-review/ARCHITECTURE_DECISIONS.md` §D-06;
  `docs/backend/AUTHENTICATION.md` §6; `docs/architecture/TELEGRAM_ARCHITECTURE.md` §7; TZ §§9.1–9.2, 15–16.
- **Responsible role:** Security Architect / Auth Lead.
- **Technical question:** if Mini App is enabled, what authenticated data is persisted?
- **Recommendation:** transient signature/freshness verification; do not persist raw `initData`; persist only the session authentication method as documented.
- **Dependencies:** Mini App scope (ADR-004), Q-04 contact-registration policy.
- **Required evidence/gate:** security review of HMAC/freshness/replay controls; auth integration tests before enabling Mini App. Mini App itself remains deferred unless scope changes.

### D-07 — Offer lifecycle and freshness representation

- **Status:** Proposed. **Sources:** `docs/architecture-review/ARCHITECTURE_DECISIONS.md` §D-07;
  `docs/database/DATABASE_RULES.md` §§3, 3.1; `docs/backend/BUSINESS_LOGIC.md` §4; TZ §§5.4, 14.3, 21.
- **Responsible role:** Database/Backend Architect.
- **Technical question:** represent offer lifecycle (`active/archived`) separately from price freshness (`fresh/.../excluded`).
- **Recommendation:** keep separate state dimensions; availability and freshness remain distinct attributes.
- **Configuration boundary (TZ §5.4):** boshlang‘ich freshness baseline — 0–3 kun yangi narx, 4–7 kun yangilash tavsiya
  etiladi, 8–14 kun eskirgan, 15 kundan ortiq avtomatik faol qidiruvdan chiqarish — TZ bergan default qiymatlar; TZ
  “Bu muddatlar admin paneldan o‘zgartiriladigan bo‘lsin” deydi. Shuning uchun ular `system_settings` orqali
  boshqariladigan texnik konfiguratsiya, owner approval savoli emas. `docs/database/DATABASE_RULES.md` §3 shu
  parametrlarni `system_settings` da saqlaydi.
- **Owner-level policy:** stale offerni ogohlantirish bilan ko‘rsatish yoki yashirish tanlovi — ODR-B03. D-07 faqat
  representation, filter va query mexanikasini beradi: konfiguratsiya owner siyosatini **bajaradi**, uni tanlamaydi.
- **Retention / deletion split:** saqlash muddatlari legal/expert input (Q-06, Q-10); o‘chirish mexanikasi texnik (D-08).
- **Owner approval question:** yo‘q — bu karta owner qarori ochmaydi.
- **Dependencies:** owner visibility policies ODR-B03 and Q-16; D-11 resolver.
- **Required evidence/gate:** enum/state transition review and query behavior test cases; stale visibility configuration must implement owner policy, not decide it.

### D-08 — Per-table deletion mechanics

- **Status:** Proposed; retention policies are owner decisions under Q-06/Q-10. **Sources:**
  `docs/architecture-review/ARCHITECTURE_DECISIONS.md` §D-08; `docs/database/DATABASE_RULES.md` §8;
  `docs/database/DATA_DICTIONARY.md` conventions; `docs/architecture-review/OPEN_QUESTIONS.md` §§Q-06, Q-10;
  TZ §§7.2, 14.2, 17.3.
- **Responsible role:** Database Architect / Security & Privacy reviewer.
- **Technical question:** select per-table archive, soft-delete, hard-delete, or append-only mechanics that implement approved retention requirements.
- **Recommendation:** per-table mechanics rather than global `deleted_at`; preserve FK integrity, audit provenance, and feasible deletion/anonymization. This does not set retention periods.
- **Boundary:** o‘chirish mexanikasi (qaysi jadval `status`/`is_active`/`deleted_at`/append-only ishlatadi) — texnik
  qaror, owner approval savoli emas. Saqlash muddatlari va lawful basis — legal/expert input (Q-06, Q-10), D-08 ularni
  belgilamaydi, faqat bajariladigan mexanizm qoldiradi.
- **Dependencies:** Q-06 legal matrix; Q-10 price-history retention; table lifecycle rules.
- **Required evidence/gate:** table-by-table deletion/FK matrix; counsel review before production purge jobs; schema must preserve a feasible legal deletion/anonymization path.

### TD-01 — role/permission catalog and `role_permissions` writer ownership

- **Status:** Resolved by delegated technical decision on 2026-12-21 (not explicit owner approval). **Sources:**
  `docs/backend/MODULES.md` §§3, 24; `docs/database/DATABASE_RULES.md` §§7, 13;
  `docs/architecture-review/OWNER_DECISION_REGISTER.md` `Q-Identity-06`;
  `docs/architecture-review/IMPLEMENTATION_READINESS_GATE.md` §§6, 16.
- **Responsible role:** Modular-monolith Architect.
- **Technical question:** assign the module that owns writes to the `roles` catalog, the `permissions` catalog and the
  `role_permissions` matrix.
- **Resolved part (not TD-01):** `Q-Identity-06` (approved 2026-12-14) assigns `user_roles` and `user_permissions`
  grant writes to `AdminModule`. `CompanyMembersModule` owns company membership and company roles; `CompaniesModule`
  is read-only. TD-01 does not reopen these assignments.
- **Delegated resolution:** `AdminModule` is the sole writer for `roles`, `permissions` and `role_permissions`, in
  addition to the already assigned `user_roles` and `user_permissions`. Reads remain through
  `AuthorizationResolutionService` and `PersistedAuthorizationProvider`. Catalog mutations run in a caller-owned
  transaction through `AuditService.record`. No second authorization system is created. This resolution is a
  technical disposition by the Modular-monolith Architect; it is not an explicit owner approval of TD-01.
- **Implementation:** `AuthorizationCatalogProvisioningService` provides idempotent, transactional, audited
  provisioning of the platform-scoped `catalog_moderator` role and the `catalog:create`, `catalog:update` and
  `catalog:archive` permissions. It requires `role:manage`, does not assign any role to any user, and supports
  dry-run reporting. Execution is explicit through `npm run provision:catalog -- --actor-user-id=<uuid> [--dry-run]`.
- **Remaining operational blocker:** no user currently holds `role:manage`; therefore catalog administration is not
  operational until an explicitly authorized platform user receives that permission through the protected process.
- **Dependencies:** membership lifecycle and authorization resolution policy; `Q-Identity-06`; protected Super Admin
  bootstrap remains unchanged.
- **Required evidence/gate:** MODULES ownership entry for catalogs and `role_permissions`, seed/update responsibility,
  and tests before a catalog-write endpoint. Does not alone block whole DB schema freeze.

### TD-02 — Search projection and indexes (IR-03)

- **Status:** Unresolved; schema-specific. **Sources:** `docs/architecture-review/SEARCH_ARCHITECTURE_REVIEW.md` §§3.3–4;
  `docs/database/DATABASE_DESIGN.md` §§3–4; `docs/database/DATA_DICTIONARY.md` Catalog/Search support;
  `docs/architecture-review/IMPLEMENTATION_READINESS_GATE.md` §§5, 16.
- **Responsible role:** Database/Search Architect.
- **Technical question:** direct translation query vs dedicated projection vs searchable product fields; update and rebuild path; FTS/trigram indexes.
- **Recommendation:** translations/aliases as source; PostgreSQL rebuildable projection, subject to schema review.
- **Dependencies:** D-03 product model; D-05 search platform choice; ADR-005.
- **Required evidence/gate:** field mapping, language normalization, refresh/rebuild consistency, exact index definitions; all **Specified, not implemented** until implementation is authorized and verified.

### TD-03 — Prisma 7 index/migration mapping

- **Status:** Unverified implementation gate. **Sources:** `docs/decisions/ADR-001-TECHNOLOGY-STACK.md` §Decision boundaries;
  `docs/database/DATABASE_RULES.md` §§13.1, 15; `docs/architecture-review/IMPLEMENTATION_READINESS_GATE.md` §§5.3, 16.
- **Responsible role:** Prisma/Database Architect.
- **Technical question:** how selected Prisma 7 stable patch represents required PostgreSQL indexes/constraints and replays custom SQL/shadow DB.
- **Recommendation:** verify only after implementation authorization; custom SQL is an option, not verified support.
- **Dependencies:** logical schema/index definitions; ADR-001 closure; separate Prisma issue #31144 safety gate.
- **Required evidence/gate:** actual schema round-trip, migration replay and shadow-database validation; no runtime compatibility claim before evidence.

### TD-04 — Client command idempotency

- **Status:** Proposed contract; scope/header/retention unresolved. **Sources:** `docs/api/API_CONVENTIONS.md` §8;
  `docs/backend/ERROR_HANDLING.md` §8; `docs/database/DATABASE_RULES.md` §13;
  `docs/api/DEALER_ENDPOINTS.md` `PATCH /dealer/offers/:id`.
- **Responsible role:** API Architect / OffersModule owner.
- **Technical question:** define endpoint coverage, header, tenant/actor scope, unique receipt key and retention for retried price commands.
- **Current proposal:** same scope/key + same payload replays committed result; same key + different payload conflicts without write. This is specified, not implemented.
- **Recommendation:** retain payload fingerprint and atomic receipt/result if the API promises replay; ask owner only to set a user-facing replay-retention guarantee.
- **Dependencies:** price update transaction, D-03, Q-06/Q-10 retention policy; D-08 deletion mechanics.
- **Required evidence/gate:** concurrency integration tests for simultaneous duplicate requests and same-key/different-payload conflict; unique key strategy and response replay behavior.

### TD-05 — Automated payment provider event identity/receipt

- **Status:** Deferred for webhook processing; technical extension points unresolved. **Sources:** `docs/integrations/PAYMENT_PROVIDERS.md` §§1–5, 9;
  `docs/database/DATABASE_RULES.md` §13; `docs/architecture-review/OPEN_QUESTIONS.md` §Q-13;
  `docs/backend/MODULES.md` §20; TZ §§11.2, 15.
- **Responsible role:** Payments/Database Architect; legal/accounting for fiscalization.
- **Technical question:** once a provider is selected, what stable event identity and transactional receipt are required to deduplicate webhook delivery?
- **Current evidence/conflict:** TZ §15 defers automated payments, lekin **TZ §11.2** o‘zi “ma’lumotlar bazasi va backend
  keyinchalik avtomatik to‘lov integratsiyasiga tayyor bo‘lishi shart” deb talab qiladi — bu talabnining manbasi TZ,
  `PAYMENT_PROVIDERS.md` emas. Hujjatlar orasidagi haqiqiy nomuvofiqlik `PAYMENT_PROVIDERS.md` ichida: §4 “The schema
  does not change to add a provider” deydi, §5 esa event-id va receipt schema “unresolved and not implemented” deb
  yozadi. `external_id` provider transaction’ni bildiradi, har bir event’ni emas; `(provider,event_id)` receipt
  unresolved va unimplemented.
- **Recommendation:** do not implement webhook receipt processing in MVP solely for future extensibility; do not call current design provider-ready until the minimum extension points are documented.
- **Dependencies:** D-02 payment/subscription contract; D-10 currency; future provider contract.
- **Required evidence/gate:** provider-specific event ID guarantees, signature rules, replay semantics, and legal receipt requirements before webhook implementation. MVP event receipt processing remains deferred.

### TD-06 — ADR closure and Prisma #31144 gate

- **Status:** ADR closure pending; #31144 separate unresolved production safety gate. **Sources:**
  `docs/decisions/ADR-001-TECHNOLOGY-STACK.md` §§Decision, Decision boundaries;
  `docs/architecture-review/IMPLEMENTATION_READINESS_GATE.md` §§2–3, 16.
- **Responsible role:** ADR decision authority / Technical Lead for evidence.
- **Technical question:** record formal disposition of selected stack and independent production acceptance criteria for #31144.
- **Recommendation:** keep ADR closure and Prisma safety disposition separate; no status change without authorized decision. ADR statusini faqat project owner `Accepted` qiladi; TD-06 evidence va disposition yozuvini yuritadi, ruxsatni o‘zi bermaydi.
- **Dependencies:** implementation authorization and selected stack patch.
- **Required evidence/gate:** signed/recorded ADR outcome; issue-specific reproducible safety evidence before production. No runtime verification is claimed.

### TD-07 — Provider-ready extension boundary

- **Status:** Unresolved technical question; not an owner business decision.
- **Sources:** `docs/integrations/PAYMENT_PROVIDERS.md` §§1–5; `docs/backend/MODULES.md` §20;
  TZ §§11.2, 15; `docs/database/DATABASE_RULES.md` §13.
- **Responsible role:** Technical Lead / Payments Architect.
- **Technical question:** define minimum extension points for provider future support while MVP remains manual.
- **Recommendation:** write a narrow compatibility note covering payment provider enum/transaction reference, currency/amount, event identity/receipt addition point, webhook API boundary, and idempotency; do not presume existing schema already satisfies it.
- **Dependencies:** D-02 and D-10 business outcomes; provider selection is phase 2.
- **Required evidence/gate:** reviewed future-extension contract and proof that no MVP webhook receipt processing is implied. Provider-specific receipt design waits for provider selection.

## 7. Deferred and already-defined scope

### Q-13 — In-platform goods ordering/payment

- **Status:** Already defined as outside MVP; not pending owner approval.
- **Source references:** `docs/architecture-review/OPEN_QUESTIONS.md` §Q-13; TZ §15.
- **Scope:** MVP excludes platform goods orders, goods payment, delivery management, inventory automation, credit, and dealer-to-dealer sales.
- **Governance:** do not include in owner approval log. Reopen only through an explicit owner-requested MVP scope change and a new impact review.

### Mini App deferral

- **Status:** Mini App is optional/deferred in current architecture proposal; no enabled-MVP approval is recorded.
- **Source references:** `docs/architecture-review/ARCHITECTURE_DECISIONS.md` §D-06;
  `docs/decisions/ADR-004-TELEGRAM-MINI-APP.md`; TZ §§9.1–9.2, 15–16.
- **Governance:** D-06 technical security decision applies if Mini App is later enabled. Q-04 separately asks whether Telegram `requestContact` changes SMS registration. Do not count the deferred Mini App work as an owner approval already made.

### Automated subscription payment

- **Status:** Provider webhook integration is phase 2; manual subscription payment is MVP.
- **Source references:** TZ §§11.2, 15; `docs/integrations/PAYMENT_PROVIDERS.md` §§1–5.
- **Governance:** future provider extensibility is a technical design question (TD-05/TD-07), not permission to build webhook processing now. TZ §11.2 does require schema/backend readiness for later automation, so the unresolved part is the **minimum extension boundary** (§4 vs §5 inconsistency), not whether the requirement exists. MVP manual confirmation, future provider extensibility, provider event identity/receipt, and client command idempotency remain four separate concerns.

## 8. Database Freeze dependency map

Classification applies to the relevant feature/schema; it does not imply every open item blocks the entire database.
Har bir ochiq item aynan **bitta** kategoriyaga tushadi:

| Kategoriya | Ma’nosi |
|---|---|
| **Whole logical schema blocker** | Bir nechta jadvalga ta’sir qiladigan umumiy kontrakt yopilmaguncha to‘liq model muzlatilmaydi |
| **Feature-specific schema blocker** | Faqat bitta feature/modul jadvallarini muzlatishga to‘sqinlik qiladi; umumiy modelni emas |
| **Module/API behavior blocker** | Schema shakli emas, endpoint/guard/query xatti-harakati aniqlanmagan |
| **Implementation/production gate** | Kod yozilgandan keyin o‘lchanadigan/tekshiriladigan gate; logical schema’ni bloklamaydi |
| **Deferred work** | MVP scope’ida emas; faqat scope o‘zgarsa qayta ochiladi |

### 8.1 Required before whole logical Database Freeze

**Readiness-gate IR topilmalari (`IMPLEMENTATION_READINESS_GATE.md` §12) — kategoriya xaritasi.** Har biri gate’dagi
haqiqiy ta’rifga ko‘ra tasniflandi; hammasi avtomatik ravishda whole-schema blocker emas.

**Izoh:** jadval topilmaning turini ko‘rsatadi; u Gate §12 verdict bloklovchilari ro‘yxatiga ID qo‘shmaydi va olib tashlamaydi. Karta darajasidagi tasnif va gate verdict a’zoligi alohida narsa.

| IR | Gate severity / bosqich | Kategoriya | Asos |
|---|---|---|---|
| IR-02 | **UNDEFINED** — mavzu, severity va bosqich hujjatlarda yozilmagan; topilma §12 matritsasi va §5.4 dagi qisqa yozuvda uchraydi | **Evidence gap — tasniflanmagan** | Gate IR-02 ni Database Freeze blocker deb sanaydi, lekin mavzusi, severity’si va bosqichi repositoryda aniqlanmagan. Kategoriyani taxmin qilmasdan aniqlab bo‘lmaydi; Database Freeze ro‘yxatidagi o‘rni o‘zgarmaydi |
| IR-03 | CRITICAL; Database Freeze + Initial Migration | Whole logical schema blocker | `products` indekslari `normalized_name`, `search_vector`, `search_text` ustunlariga tayanadi, ular kanonik jadvalda yo‘q |
| IR-08 | HIGH; Database Freeze (§16 bilan superseded izohi) | Whole logical schema blocker | Quantity precision/formula kontrakti birinchi migratsiyada muzlaydi; qolgan ish — kontrakt review va logical schema review |
| IR-09 | HIGH; Initial Migration | Whole logical schema blocker (unique keylar) | `search_synonyms`, `product_search_terms`, `import_job_errors` da NULL-distinct teshiklari; indeks migratsiyada tanlanadi |
| IR-12 | MEDIUM; Promotions module | Feature-specific schema blocker | API `regionId` qabul qiladi, `promotions.region_id` yo‘q; `offer_id` `[PROPOSED]`; `promotion_state` derivatsiyasi aniqlanmagan |
| IR-13 | MEDIUM; Backend Foundation (guard) / Offers | Module/API behavior blocker | Cross-table/enum invariantlar SQL CHECK bo‘la olmaydi; ularni majburlaydigan modul/guard va test ko‘rsatilmagan |

**Whole-schema bloklovchilari (yuqoridagi xarita bo‘yicha).** Joriy verdict **NO-GO** bo‘lib qoladi: to‘liq model
freeze’ini e’lon qilishdan oldin bir nechta jadvalga ta’sir qiladigan umumiy kontraktlar yopilishi kerak.

- **D-01/D-09:** owner selects offer scope, then architect derives exact uniqueness and branch-company FK contract.
- **D-03:** product/offer dimensions and comparison meaning must be consistent across catalog, offers, imports and search.
- **D-07:** lifecycle/freshness representation is a technical schema contract; ODR-B03 decides only the user-visible stale policy.
- **D-08/Q-06/Q-10:** exact legal retention values may be deferred only if schema preserves required deletion/anonymization and append-only-history options; legal matrix is required before production retention jobs.
- **D-10:** choose currency policy and define the UZS constraint/API behavior. The column itself is in TZ schema language; omitted/null/empty validation is an API contract, not a reason alone to block every schema table.
- **Q-11:** only if branch-scoped staff access is an MVP requirement; otherwise record company-wide scope as the selected constraint.
- **Search projection (D-05/TD-02):** search is MVP scope; search fields/indexes must be logically reviewed before whole schema freeze, though the choice is technical.

### 8.2 Required before a specific feature schema is frozen

- **D-02:** subscription/payment status and activation records before billing schema; manual payment is MVP. Q-08’s seed limits can be decided separately.
- **ODR-P01…P07:** promotions are MVP (TZ §15). Target, type/price applicability, active-offer relation, quantity basis and region scope drive promotion columns/FKs/constraints. P05 application transitions follow those semantics.
- **ODR-B01:** minimum-order basis before offer DTO/import/storage meaning is finalized.
- **ODR-B02:** nullable error uniqueness can remain unspecified only if the system does not claim duplicate suppression; multiplicity behavior is needed before the import error API/UX contract.
- **TD-01:** writer ownership for the role/permission catalogs and `role_permissions` matrix before a catalog-write API; `user_roles`/`user_permissions` grant writes are already assigned to `AdminModule` by `Q-Identity-06`. Catalog writer naming is not necessarily needed before table shape review.
- **TD-04:** idempotency receipt schema only if the price-command API promises replay; key contract must precede that API guarantee.
- **TD-05/TD-07:** future provider receipt schema is not an MVP webhook requirement; extension point note needed to resolve provider-ready claim.

### 8.3 Required before a specific module/API is implemented

- **D-04:** company-context selector and membership revocation protocol before protected company write APIs.
- **D-07/ODR-B03/Q-14:** freshness representation is a technical schema choice; owner visibility and notification policies precede their respective search/notification behavior. ODR-B03 D-07 dan faqat offers freshness ifodalash bog‘liqligini meros oladi; D-07 ning whole-Freeze tasnifini meros olmaydi va o‘zi schema field tanlamaydi.
- **D-11/Q-15/Q-16:** branch resolution, ranking and stock/fallback policy before public offer resolver and search acceptance tests; these are not intrinsically new schema fields.
- **Q-04/Q-05/Q-07/Q-08/Q-12:** registration channel, moderation conflict policy, ad monetization, subscription limits/trial, and public history before their respective endpoints/workflows.
- **Q-09:** recovery SLA before production backup/restore service design, not logical schema.
- **ODR-B02:** import error multiplicity before duplicate-error UX and index selection.

### 8.4 Safe to defer

- **Q-13:** already excluded from MVP by TZ §15; reopen only through explicit scope change.
- **Mini App (D-06):** defer authentication implementation unless owner changes scope; preserve secure transient verification if later enabled.
- **Automated payment event receipt (TD-05):** defer webhook processing to phase 2; do not claim provider-ready schema until TD-07 answers the extension question.
- **Q-09 numeric targets:** can wait until operations SLA decision; backup requirement in TZ remains.
- **Exact legal retention durations:** may wait for counsel, but the initial schema must retain stable identifiers, audit provenance and a feasible deletion/anonymization path.

### 8.5 Technical implementation gates

- **TD-03:** Prisma 7 schema/index representation, custom SQL, shadow DB and migration replay are unverified.
- **TD-06:** ADR closure and Prisma #31144 production safety criteria remain independent gates.
- No proposed indexes or behaviors are implemented or runtime-verified by this register.

## 9. Owner approval sequence

1. **Confirm MVP scope and changes:** Q-13 stays excluded per TZ §15. Explicitly list any owner-requested scope change before reconsidering orders, goods payments, Mini App, or automated provider webhooks.
2. **Offer scope and uniqueness:** decide D-09 first; then D-01’s offer cardinality. These two can be discussed together, but require separate recorded answers.
3. **Quantity/comparison:** decide D-03 business meaning and ODR-B01 minimum-order basis. Independent choices; technical conversion/precision follows each answer.
4. **Visibility/freshness/fallback:** decide ODR-B03, then D-11/Q-16 scenario matrix, then Q-15 ranking preference. Q-14 notification cadence can be approved independently.
5. **Promotions:** follow P01 → P02 → P06 → P07 → P03 → P04 → P05. P03/P04 may be parallel after P01 only if their meaning is not type-dependent.
6. **Currency and subscription:** decide D-10 currency policy and D-02 paid activation independently; Q-08 Free/trial is related but should receive its own answer.
7. **Security/legal/operations and remaining policy:** Q-04, Q-05, Q-06, Q-07, Q-09, Q-10, Q-11, Q-12. Q-05/Q-06/Q-10 require legal/security expert input as noted; no need to wait on unrelated decisions.
8. **Technical disposition outside owner agenda:** Technical Lead/Architect closes D-04…D-08 and TD-01…TD-14 after business dependencies. TD-03/TD-06 implementation gates remain before migration/production, not owner business approvals.

Independent in parallel: D-10 currency policy and Q-07 ad monetization; Q-09 RPO/RTO and Q-14 cadence; Q-12 public history and Q-05 dual-role policy. D-09 precedes D-01; P01 precedes target-dependent promotion decisions; D-11/Q-16 must be resolved as a combined visibility/fallback contract.

## 10. Owner approval log

Owner fills only business/product/legal/operational outcomes. No technical disposition is recorded here. Q-01…Q-03 are mapped under D-09…D-11 and are not duplicate rows. Rows filled 2027-01-02 for D-03, D-09/Q-01, D-10/Q-02, D-11/Q-03/Q-16, Q-12, Q-14, ODR-B03; other rows remain blank.

Qatorlar soni 27: 29 kartadan Q-16 alohida qator emas, `D-11 / Q-03 / Q-16` qatorida yuritiladi. ADR-001…005 tasdiqi
owner authority bo‘lsa ham, u biznes natija emas — shu sababli bu logda qator olmaydi va TD-06 orqali §11 da yuritiladi.
O-1 (`ODR-A01`) ham texnologiya/operatsion siyosat qarori, biznes natija emas: u §3 da yozilgan va bu logda alohida qator
olmaydi. `ODR-A02` development infratuzilmasi qarori ham xuddi shu sabab bilan §3 da yozilgan va bu logda qator olmaydi. Shu sababli log 27 qator bo‘lib qoladi. `ODR-E01`…`ODR-E08` ham API contract, xavfsizlik va konvensiya siyosati —
biznes natija emas; ular §5 da yozilgan va bu logda qator olmaydi. `Q-Identity-01`, `Q-Identity-02`, `Q-Identity-06`…
`Q-Identity-09` va `Q-Identity-03`…`Q-Identity-05` ham xuddi shu pretsedent bo‘yicha §5 da yozilgan va bu logda alohida
qator olmaydi; `ODR-ADMIN-01`…`ODR-ADMIN-13` ham xavfsizlik, API contract va arxitektura siyosati bo‘lgani uchun §5 da
yozilgan va bu logda alohida qator olmaydi; log 27 qatorda qoladi.

| Decision ID | Decision | Owner answer | Status | Approval date | Notes |
|---|---|---|---|---|---|
| D-01 | Offer uniqueness cardinality |  |  |  |  |
| D-02 | Paid subscription activation policy |  |  |  |  |
| D-03 | Price-comparison business contract | Base-quantity comparison (dona/kg/L with box content) | Approved | 2027-01-02 | Owner selected recommended |
| D-09 / Q-01 | Branch-specific pricing scope | Hybrid: company-wide always; branch-specific optional override | Approved | 2027-01-02 | Owner selected recommended |
| D-10 / Q-02 | MVP currency policy | UZS-only MVP | Approved | 2027-01-02 | Owner selected recommended |
| D-11 / Q-03 / Q-16 | Offer resolution and out-of-stock matrix | Eligible branch first, then company fallback; out-of-stock shown with label; expired not public | Approved | 2027-01-02 | Owner selected recommended |
| Q-04 | SMS versus Telegram contact channel |  |  |  |  |
| Q-05 | Moderator/dealer conflict policy |  |  |  |  |
| Q-06 | Personal-data retention/legal matrix |  |  |  |  |
| Q-07 | Ad inventory monetization |  |  |  |  |
| Q-08 | Free plan versus trial |  |  |  |  |
| Q-09 | RPO/RTO targets |  |  |  |  |
| Q-10 | Offer price-history retention |  |  |  |  |
| Q-11 | Staff branch permission scope |  |  |  |  |
| Q-12 | Public price-history visibility | Public aggregate; dealer-identifying restricted | Approved | 2027-01-02 | Owner selected recommended |
| Q-14 | Freshness notification cadence | Threshold crossing single notification | Approved | 2027-01-02 | Owner selected recommended |
| Q-15 | Branch offer business ranking policy |  |  |  |  |
| ODR-P01 | Promotion target |  |  |  |  |
| ODR-P02 | `new_product` semantics |  |  |  |  |
| ODR-P06 | Promotion price applicability by type |  |  |  |  |
| ODR-P07 | Active-offer requirement |  |  |  |  |
| ODR-P03 | Promotion minimum quantity basis/unit |  |  |  |  |
| ODR-P04 | Promotion region scope/cardinality |  |  |  |  |
| ODR-P05 | Offer change promotion transitions |  |  |  |  |
| ODR-B01 | Minimum-order quantity basis |  |  |  |  |
| ODR-B02 | Multiple generic import errors |  |  |  |  |
| ODR-B03 | Stale offer visibility | Warning shown in public search | Approved | 2027-01-02 | Owner selected recommended |

## 11. Technical disposition log

Technical Lead/Architect records disposition and evidence. Rows are not owner approvals. TD-06 and TD-08…TD-14 carry
recorded technical dispositions; every other field remains blank.

**ID allocation rule (owner-approved, 2026-12-12):** new TD IDs are allocated sequentially from the highest existing TD
ID + 1, only after a search of the complete documentation set for duplicate IDs, collisions, reserved IDs and existing
references. The `OWNER_DECISION_REGISTER` document owner formalizes the allocation. TD IDs are register tracking
identifiers only. Technical decision content stays with the responsible Technical Lead/Architect role, and owner
approval of decision status stays with the project owner; allocating an ID does not approve a decision or change any
governance status.

**Stage A status wording (2026-12-12):** technical selections recorded; implementation remains separately gated. This is
a technical disposition, not ADR-001 governance acceptance. ADR-001 stays `Proposed` and no owner decision status changes.

| Technical ID | Decision | Responsible role | Disposition | Evidence/reference | Date | Notes |
|---|---|---|---|---|---|---|
| D-04 | Company context and authorization selector | Backend Architect / Security Lead |  |  |  |  |
| D-05 | MVP search platform and architecture | Database/Search Architect |  |  |  |  |
| D-06 | Telegram `initData` security handling | Security Architect / Auth Lead |  |  |  |  |
| D-07 | Offer lifecycle/freshness representation | Database/Backend Architect |  |  |  |  |
| D-08 | Per-table deletion mechanics | Database Architect / Privacy reviewer |  |  |  |  |
| TD-01 | Role/permission catalog and `role_permissions` writer module | Modular-monolith Architect |  |  |  |  |
| TD-02 | Search projection and indexes | Database/Search Architect |  |  |  |  |
| TD-03 | Prisma 7 index/migration mapping | Prisma/Database Architect |  |  |  |  |
| TD-04 | Client command idempotency | API Architect / OffersModule owner |  |  |  |  |
| TD-05 | Automated payment event identity/receipt | Payments/Database Architect |  |  |  |  |
| TD-06 | ADR closure and Prisma #31144 evidence gate | ADR authority / Technical Lead | **Issue gate recorded; ADR acceptance not given.** Issue #31144 stays open: production transaction-safety acceptance is deferred until a verified fix is released and tested. No transaction-safety claim is made and no workaround is adopted. `7.10.1` is only the version on which the issue was reproduced, not a decision of this row. The separate development-only version pin is recorded as TD-11 in §11. | Stage A research pack, 2026-12-12: #31144 open, no merge and no release; reproduced on 7.10.1 and `v7`; npm `latest` for `prisma` is an 8.0.0 release candidate. | 2026-12-12 | Does not close ADR-001 and does not change any gate verdict. |
| TD-07 | Provider-ready extension boundary | Technical Lead / Payments Architect |  |  |  |  |
| TD-08 | Node.js `24.24.0` version pin | Technical Lead | **Proposed technical selection; not an owner decision.** Pin `24.24.0` in `engines.node`, `.nvmrc` or `.node-version`, Docker base image and CI. No file created or changed. | Stage A research pack, 2026-12-12: Node 24.24.0 'Krypton' LTS security release, 2026-12-09; NestJS 12 CLI needs Node 24.15+ | 2026-12-12 | Does not change ADR-001 or any gate verdict; not a production deployment approval. |
| TD-09 | PostgreSQL `postgres:18.7-trixie` image pin | Technical Lead | **Technical Lead approved, 2026-12-18; not an owner decision.** Version-tag pin `postgres:18.7-trixie`; version-tag only, not a digest pin; the same string for Compose and Testcontainers. No image pulled and no Compose/Testcontainers file changed. | Stage A research pack, 2026-12-12: PostgreSQL 18.7 released 2026-11-12; 2026-12-18: official tag availability checked for linux/amd64, linux/arm64 and other platforms; no pull. | 2026-12-18 | Not a production deployment approval; a version tag is not an immutable reference. ADR-001 and gate verdicts unchanged. |
| TD-10 | Prisma configuration contract | Prisma/Database Architect | **Proposed technical contract; not an owner decision.** Config at `apps/api/prisma.config.ts`; schema `prisma/schema.prisma`; migrations `prisma/migrations`; `DATABASE_URL` and `SHADOW_DATABASE_URL` in the config datasource; generator output `./generated` resolving to `apps/api/prisma/generated`. Config file not created; `prisma validate` and every other Prisma command not run and not permitted by the gate. | Stage A research pack, 2026-12-12: Prisma config file reference (config at package root, paths relative to the config file) | 2026-12-12 | Not permission to create the config or run Prisma; does not change TD-03 scope; no gate verdict changes. |
| TD-11 | Prisma 7.10.1 development-only version pin | Prisma/Database Architect | **Development-only pin proposal; not an owner decision.** `prisma`, `@prisma/client` and `@prisma/adapter-pg` at `7.10.1`; recheck the latest stable 7.x at installation time. `pg` comes from the future lockfile (adapter declares `^8.16.3`) and is not fixed here. | Stage A research pack, 2026-12-12: npm `latest` for `prisma` points to an 8.0.0 release candidate, so unpinned `prisma@latest` is not allowed | 2026-12-12 | Not a production transaction-safety acceptance; the #31144 gate stays open under TD-06; not installed. |
| TD-12 | Local PostgreSQL development topology and container controls | Technical Lead | **Technical Lead approved, 2026-12-18; not an owner decision.** Implements ODR-A02: only `postgres` runs in Docker; API and Web run on the Ubuntu host; port `127.0.0.1:5432:5432`; named volume `pgdata:/var/lib/postgresql` (PostgreSQL 18 mount path); healthcheck `pg_isready -U xdealer -d xdealer`; interval `5s`, timeout `5s`, retries `10`, start period `10s`; restart policy `unless-stopped`; Redis, MinIO, Nginx and other services excluded from current development. No Compose file created and no container started. | 2026-12-18 owner direction plus Technical Lead approval; `DOCKER.md` §1–§2, §5–§6; `ENVIRONMENT_VARIABLES.md` §5–§6 | 2026-12-18 | Documentation only; not a production deployment approval; no gate verdict changes. |
| TD-13 | Local PostgreSQL credential and environment-file contract | Technical Lead | **Technical Lead approved, 2026-12-18; not an owner decision.** `.env` is the single local credential source and is not committed. `POSTGRES_PASSWORD` must equal the password in `DATABASE_URL`; host API uses `127.0.0.1`. A separate container API environment configuration is reserved for later and is not created now. `.env.example` stays the committed template. | 2026-12-18 Technical Lead approval; `ENVIRONMENT_VARIABLES.md` §0–§1, §5–§6; `.env.example`; `.gitignore` | 2026-12-18 | Documentation only; no secret committed; no container API config created. |
| TD-14 | Shadow database bootstrap and migration gate | Technical Lead | **Technical Lead approved, 2026-12-18; not an owner decision.** `xdealer_shadow` is created only by init SQL. That SQL creates no schema, extension or migration. `SHADOW_DATABASE_URL` stays inactive/commented and the shadow database is not used until separate Prisma migration permission. | 2026-12-18 Technical Lead approval; `DOCKER.md` §2, §5; `ENVIRONMENT_VARIABLES.md` §1; `IMPLEMENTATION_READINESS_GATE.md` §11.2 | 2026-12-18 | Documentation only; no init SQL created; Database Freeze remains NO-GO. |

### 11.1 Pending technical entries

No entry is pending as of 2026-12-18. TD-12…TD-14 are the recorded 2026-12-18 development-environment dispositions.
TD-08…TD-11 remain Stage A recorded proposals, not owner approvals, not ADR acceptance and not implementation
permission.

## 12. Evidence gaps and final status

- **D-10:** manba ziddiyati (`ARCHITECTURE_DECISIONS.md` §D-10: “no defaulting a missing currency” vs “defaults to `UZS`”) shu manbada aniq **unresolved** bayonot bilan almashtirildi; endi hech qanday xatti-harakat implied emas va server-side default o‘qilmaydi. Owner savoli faqat UZS-only siyosatiga tegishli; API omitted/null/empty xatti-harakati hal qilinmagan texnik kontrakt bo‘lib qoladi va taxmin qilinmaydi.
- **D-11/Q-16:** no final outcome until owner completes relevant scenario rows. Hidden out-of-stock offer’s effect on fallback is expressly unresolved.
- **Promotions:** TZ §5.6 and FR-066…069 do not settle target, type-to-price mapping, `new_product`, quantity basis/unit, region cardinality or change transitions. No `min_quantity` precision is assigned.
- **`import_job_errors`:** column NULL meaning/multiplicity and duplicate-error key need the owner’s user-visible error decision before technical index choice.
- **`user_permissions`:** writer ownership is resolved by `Q-Identity-06` (`AdminModule`, approved 2026-12-14). TD-01 applies only to the role/permission catalog and `role_permissions` writer.
- **Payment readiness:** TZ §11.2 requires schema/backend readiness for later automation while MVP confirms payments manually. The documentation inconsistency is internal to `PAYMENT_PROVIDERS.md` (§4 schema-does-not-change vs §5 unresolved receipt/event identity), not a TZ-versus-document conflict. TD-05/TD-07 must define minimum extension points; no receipt processing or provider readiness is claimed.
- **Prisma/production:** partial-index mapping, Prisma 7 behavior, migrations, shadow database, runtime and issue #31144 have not been verified.

The owner log remains blank. Recorded owner approvals are O-1 (`ODR-A01`) and `ODR-A02` in §3, `ODR-E01`…`ODR-E08`,
`ODR-R01`…`ODR-R07`, `Q-Identity-01`…`Q-Identity-04`, `Q-Identity-06`…`Q-Identity-09` and `ODR-ADMIN-01`…`ODR-ADMIN-13` in §5 (`Q-Identity-05` is
conditional on Dealer scope only); they are technology,
operations, security or API-contract policies, so they get no §10 log row. The technical log carries eight recorded dispositions (TD-06, TD-08…TD-14) and no pending
entry without an ID. Other Proposed/Open statuses remain unchanged. No logical schema freeze, implementation, migration or runtime verification is authorized by this register. **Database Freeze — NO-GO.**

---

## 13. Telegram authentication Owner decisions (TG-AUTH-01, 2027-01-02)

### ODR-TGAUTH-01 — Primary MVP registration and login approach

- **Category:** Product / Security / Integration.
- **Status:** **Approved** — Project Owner selected Telegram-based verification as the primary MVP registration
  and login approach because initial SMS costs are high. Recorded 2027-01-02.
- **Decision authority:** Project Owner.
- **Source references:** XDealer MVP Master Execution and Autonomy Directive, §3; `docs/planning/TELEGRAM_OWNER_DECISIONS_V1.md`
  (ODT-08 remains the historical SMS-only record); `docs/architecture-review/OPEN_QUESTIONS.md` §Q-04.
- **Owner decision:** Telegram verification is the primary MVP registration and login method. SMS provider
  integration is deferred. The existing OTP system is preserved for future use and as a fallback/alternative path.
  Existing authentication safeguards are not removed.
- **Consequences:** Q-04 is partially resolved for the primary approach; SMS provider selection remains open for
  fallback. Telegram authentication still requires the dedicated architecture and security review in TG-AUTH-01
  before implementation. No live Telegram activation, credential provisioning, schema change or migration is
  authorized by this decision.
- **Not:** this decision does not approve implementation details, deep-link payloads, bot commands, database
  changes, rate-limit values, or production activation.

### ODR-TGAUTH-02 … ODR-TGAUTH-06 — Approved (2027-01-02)

The Project Owner explicitly accepted these IDs on 2027-01-02. They are no longer `Proposed`:

- **ODR-TGAUTH-02** — **Approved** (2027-01-02): Use the Telegram bot `request_contact` keyboard (client-enforced
  own-contact sharing) as the consent and contact-sharing mechanism, instead of arbitrary or forwarded contacts.
- **ODR-TGAUTH-03** — **Approved** (2027-01-02): When Telegram is unavailable or the user declines, allow the
  existing OTP flow as a fallback where it is configured; otherwise show retry and support guidance.
- **ODR-TGAUTH-04** — **Approved** (2027-01-02): If a phone number already belongs to another user or Telegram
  identity, refuse automatic linking or transfer and require an explicit support/recovery path.
- **ODR-TGAUTH-05** — **Approved** (2027-01-02): Add a `telegram_auth_challenges` table and its migration for
  short-lived, single-use verification challenges. Protected schema and migration authorization granted by the
  Project Owner on 2027-01-02 for this table only; Database Freeze remains NO-GO for all other schema work.
- **ODR-TGAUTH-06** — **Approved** (2027-01-02): Browser result delivery uses short polling for the MVP; no
  WebSocket or server-sent events.
