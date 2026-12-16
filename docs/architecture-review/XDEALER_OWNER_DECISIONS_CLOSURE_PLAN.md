# XDealer — Owner Decision Closure Plan

- **Sana:** 2026-12-16
- **Maqsad:** Architecture Freeze va Database Freeze uchun zarur bo'lgan pending Owner Decision'larni yopishga tayyorlash.
- **Rol:** Principal Software Architect / Architecture Governance Analyst.
- **Rejim:** READ-ONLY. Kod, Prisma schema, migration, dependency, manifest va mavjud hujjatlar o'zgartirilmagan. Faqat shu yangi hujjat yaratilgan. Commit/push qilinmagan.
- **Manbalar:** `docs/architecture-review/XDEALER_MVP_READINESS_REPORT.md`, `OWNER_DECISION_REGISTER.md`, `IMPLEMENTATION_READINESS_GATE.md`, `IDENTITY_TENANCY_OWNER_DECISION_PROPOSAL.md`, `ARCHITECTURE_DECISIONS.md`, `REMEDIATION_PLAN.md`, `REVIEW_REPORT.md`, `OPEN_QUESTIONS.md`, `docs/decisions/ADR-001…005`, `docs/backend/MODULES.md`, `docs/api/*`, `docs/database/*`, `docs/requirements/*`, `docs/infrastructure/*`, `hisobot.md` (repository bo'yicha task tarixi).
- **Qoidalar:** Har bir bo'limda **Fakt** (hujjatda mavjud), **Taxmin** (dalildan chiqarilgan) va **Tavsiya** (taklif, qaror emas) ajratilgan. Bu hujjat hech bir qarorni tasdiqlamaydi, statusni o'zgartirmaydi va yangi ko'lam qo'shmaydi.

---

## 1. Fakt asos va pending qarorlar holati

### 1.1 Umumiy holat (Fakt)

| Ko'rsatkich | Qiymat | Manba |
|---|---:|---|
| Owner kartalari | 53 | Register §1 |
| Haqiqiy pending owner qarorlari | **29** | Register §1 |
| §10 owner approval logi | 27 qator, **barchasi bo'sh** | Register §10 |
| Approved texnik/biznes qarorlar | `ODR-A01`, `ODR-E01…E08`, `ODR-R01…R07`, `Q-Identity-01…04`, `Q-Identity-06…09` | Register §3, §5 |
| Shartli qaror | `Q-Identity-05` — Dealer scope approved, distributorga nisbatan open | Register §5 |
| ADR holati | 5/5 **Proposed** | ADR-001…005 |
| Database Freeze | **NO-GO** | Register §8, Gate §12 |
| Architecture Freeze | **NO-GO** | Gate §12 |
| Ochiq IR topilmalari | IR-02, IR-03, IR-04, IR-05, IR-08, IR-09, IR-12, IR-13 (SQL/API topilmalari: IR-06, IR-07, IR-10, IR-11, IR-15) | Gate §5.4, §6.2, §7.1, §8 |
| Mavjud Prisma draft | 10 model, DRAFT/NOT FROZEN, migration yo'q, `prisma validate` ishlamagan | Readiness report §4.1 |

### 1.2 29 ta pending qaror ID ro'yxati (Fakt)

| # | Decision ID | Status | Guruh |
|---:|---|---|---|
| 1 | D-01 | Proposed | Offer scope/uniqueness |
| 2 | D-02 | Proposed | Billing activation |
| 3 | D-03 | Proposed | Measurement/comparison |
| 4 | D-09 / Q-01 | Proposed / Open | Offer scope/uniqueness |
| 5 | D-10 / Q-02 | Proposed / Open | Currency |
| 6 | D-11 / Q-03 | Proposed / Open | Offer resolution/fallback |
| 7 | Q-04 | Open | Auth channel |
| 8 | Q-05 | Open | Moderation conflict |
| 9 | Q-06 | Open | Legal retention |
| 10 | Q-07 | Open | Ad monetization |
| 11 | Q-08 | Open | Free/trial |
| 12 | Q-09 | Open | Ops RPO/RTO |
| 13 | Q-10 | Open | Price-history retention |
| 14 | Q-11 | Open | Staff branch scope |
| 15 | Q-12 | Open | Public price history |
| 16 | Q-14 | Open | Notification cadence |
| 17 | Q-15 | Open | Branch offer ranking |
| 18 | Q-16 | Open | Out-of-stock visibility |
| 19 | ODR-P01 | Unresolved | Promotions |
| 20 | ODR-P02 | Unresolved | Promotions |
| 21 | ODR-P03 | Unresolved | Promotions |
| 22 | ODR-P04 | Unresolved | Promotions |
| 23 | ODR-P05 | Unresolved | Promotions |
| 24 | ODR-P06 | Unresolved | Promotions |
| 25 | ODR-P07 | Unresolved | Promotions |
| 26 | ODR-B01 | Unresolved | Min-order basis |
| 27 | ODR-B02 | Unresolved | Import error multiplicity |
| 28 | ODR-B03 | Unresolved | Stale offer visibility |
| 29 | Q-Identity-05 | Shartli — distribyutor scope open | Company verification |

**Fakt:** pending ro'yxatdagi IDlar soni 29. `D-09/Q-01`, `D-10/Q-02`, `D-11/Q-03` bittadan kartada yuritiladi; `Q-16` alohida pending ID, lekin `D-11` kartasidagi scenario matrix bilan birga hal qilinadi. Bu hujjatda ham shu tuzilma saqlanadi.

### 1.3 Hujjatdagi eng muhim faktik dependency signallari

1. Register §8.1: **whole-schema bloklovchilari** — D-01/D-09, D-03, D-07 (texnik), D-08/Q-06/Q-10, D-10, Q-11 (agar branch scope talab qilinsa), search projection (D-05/TD-02), hamda IR-03, IR-08, IR-09.
2. Register §8.1: **feature-specific schema bloklovchilari** — D-02 (billing), ODR-P01…P07 (promotions), ODR-B01 (offer quantity semantikasi), ODR-B02 (import error multiplicity, faqat import feature), Q-Identity-05 (STIR CHECK scope).
3. Register §8.2–8.3: IR-04/IR-05 Backend Foundation skeleton'ini bloklaydi; D-11/Q-15/Q-16 resolver va qidiruv acceptance testlarini bloklaydi, lekin yangi schema maydoni talab qilmaydi.
4. Gate §12: IR-02, IR-03, IR-08, IR-09, IR-12, IR-13 hamda D-09/D-10/D-11 tasdig'i **Database Freeze NO-GO** sabablari sifatida sanalgan.
5. Gate §6.2 va Register §5: `Q-Identity-06` approved bo'lib, `CompanyMembersModule` membership yozuvchisi, `AdminModule` platform rollari va individual grantlar yozuvchisi, `CompaniesModule` read-only deb belgilangan. IR-04 ning qolgan qismi (company_branches, export_jobs, search jadvallari, freshness/promotion_state chegaralari) hali yopilmagan.
6. Register §5: `Q-Identity-08` approved — moderator Dealer kompaniyaning egasi yoki a'zosi bo'la olmaydi. `Q-05` hali Open. Fakt: bu ikki band bir xil mavzuni qisman qamrab oladi; status o'zgartirilmagan. Tavsiya: owner `Q-05` ni `Q-Identity-08` bilan moslashtirib yopishi yoki farqni aniq yozishi kerak.
7. Register §12: D-10 manbasidagi omitted-currency ziddiyati "unresolved" bayonot bilan almashtirilgan; owner Pending qarori faqat UZS-only siyosatiga tegishli, API omitted/null/empty xatti-harakati esa alohida texnik kontrakt.

---

## 2. 29 ta pending qaror inventari (har biri uchun tahlil)

> Har bir blokda: **Status**, **Ta'sir**, **Bog'lanish**, **Kerakli qaror**, **Tavsiya (tasdiq emas)**, **Afzallik / Xavf**, **Dependency**. Status va manbalar Register'dan olingan (Fakt). Tavsiyalar hujjatdagi Technical Lead tavsiyalariga tayanadi yoki ular qatorida yangi taklif sifatida belgilanadi; barchasi tavsiya.

### 2.1 D-01 — Offer uniqueness qoidasi

- **Status (Fakt):** Proposed; owner tasdig'i kutilmoqda.
- **Ta'sir:** `dealer_offers` schema, partial unique indexlar, import duplicate handling, dealer offer CRUD, store listing.
- **Bog'lanish:** Whole logical schema blocker (Register §8.1); ADR-003; IR-04 emas, lekin OffersModule.
- **Kerakli qaror:** Bir company/product/scope uchun nechta amaldagi offer bo'ladi — bitta offer/scope, selling unit bo'yicha bir nechta, yoki bitta offer + alohida narx pog'onalari.
- **Tavsiya:** Joriy "bir offer/scope/product" qoidasi MVP uchun sodda; qadoq varianti kerak bo'lsa, keyingi bosqichda alohida `offer_price_tiers` modeli ko'rilsin (Register'dagi Technical Lead tavsiyasi).
- **Afzallik / Xavf:** Afzallik — unique index va import duplicate qoidasi sodda, store ro'yxati bir ma'noli. Xavf — bir dealer bir mahsulotni turli qadoqda sota olmaydi; keyinchalik additive migration kerak bo'ladi.
- **Dependency:** Avval D-09 tanlanishi kerak; D-11 public resolution'ga ta'sir qiladi.

### 2.2 D-02 — Paid subscription qachon faollashadi?

- **Status (Fakt):** Proposed; Q-08 bilan bog'liq.
- **Ta'sir:** Subscriptions/Payments modullari, subscription va payment state machine, entitlement API, billing jadjvallari.
- **Bog'lanish:** Feature-specific schema blocker (billing schema) (Register §8.2); ADR-003 (bilvosita).
- **Kerakli qaror:** MVP'da paid plan access'ini qaysi hodisa faollashtiradi — tasdiqlangan manual payment'mi yoki boshqa event.
- **Tavsiya:** Paid subscription faqat admin manual payment'ni tasdiqlagandan keyin `active` bo'lsin; state machine texnik qaror sifatida alohida yozilsin.
- **Afzallik / Xavf:** Afzallik — MVP'da provider integratsiyasiga bog'liq emas, audit izi aniq. Xavf — manual tasdiq kechiksa, dealer access kutadi; admin plan override (IR-11) bilan ziddiyatga tushmasligi kerak.
- **Dependency:** Q-08 (Free/trial); D-10 (currency); automated provider webhook deferred (TD-05).

### 2.3 D-03 — Narxlarni mos o'lchovda solishtirish

- **Status (Fakt):** Proposed; Accepted emas.
- **Ta'sir:** `products` measurement (`dimension`, `base_unit`, `base_quantity`), `dealer_offers` (`selling_unit`, `pack_quantity`), price comparison, DTO/import/API encoding, search/pricing.
- **Bog'lanish:** Whole logical schema blocker (Register §8.1); IR-08 (precision/formula); ADR-003; IR-06 (DTO eski modeli).
- **Kerakli qaror:** Store narxlarni qanday umumiy birlikda solishtiradi — hujjatdagi base-quantity modelimi yoki eski `units_per_box` modelimi; TZ bir xil o'lchovda taqqoslashni talab qiladi.
- **Tavsiya:** Hujjatdagi base-quantity modeli qabul qilinsin; precision/rounding (6 kasr, half-up) texnik logical-schema review'da `DATABASE_RULES` money policy bilan yopilsin.
- **Afzallik / Xavf:** Afzallik — "eng arzon" qiymati dona/kg/L bo'yicha to'g'ri hisoblanadi, mass/volume aralashmaydi. Xavf — noto'g'ri qadoq ma'lumoti yoki precision kelishmovchiligi birinchi migratsiyada muzlaydi; qayta yozish qimmat.
- **Dependency:** D-01; ODR-B01 (min-order basis mustaqil); ODR-P03 (promotion quantity); search/import; Q-15 normalized price.

### 2.4 D-09 / Q-01 — Branch-specific pricing scope

- **Status (Fakt):** Proposed; Q-01 Open; owner tasdig'i yo'q.
- **Ta'sir:** `dealer_offers.branch_id`, composite FK, partial unique indexlar, Branches API (IR-07), store resolver (D-11), import shape.
- **Bog'lanish:** Whole logical schema blocker (Register §8.1); ADR-003; Offers/Branches modullari; IR-07.
- **Kerakli qaror:** Diler faqat company-wide narxmi, branch-mandatory narxmi yoki ikkalasimi (hybrid optional branch override).
- **Tavsiya:** Variant C — hybrid: company-wide offer har doim mumkin, branch-specific offer ixtiyoriy narx override.
- **Afzallik / Xavf:** Afzallik — bir joyli dealer branch yaratmasdan sota oladi, distribyutor filial narxini farqlay oladi; TZ §14.4 ruxsatiga mos. Xavf — branch CRUD kontrakti (IR-07) va resolver murakkablashadi; branch noto'g'ri ishlatilsa duplicate/narx chalkashligi.
- **Dependency:** D-01 (keyingi qadam); D-11; Q-11 (staff branch scope); IR-07.

### 2.5 D-10 / Q-02 — MVP currency policy

- **Status (Fakt):** Proposed; Q-02 Open; manba D-10'dagi omitted-currency ziddiyati register §12 da "unresolved" qilingan.
- **Ta'sir:** `dealer_offers.currency`, `CHECK (currency='UZS')` [PROPOSED], DTO/import validation, price filter/comparison, payment currency.
- **Bog'lanish:** Whole logical schema blocker (Register §8.1); ADR-003; IR-08/DB constraints; API contract (omitted/null/empty technical).
- **Kerakli qaror:** MVP'da offer narxi faqat UZS'dami, UZS+USD conversion'sizmi yoki FX qoidali multi-currencymi.
- **Tavsiya:** UZS-only MVP; currency ustuni saqlansin, FX yo'q, silent conversion yo'q. Omitted/null/empty uchun API xatti-harakati alohida texnik qaror sifatida rad etish (reject) yo'nalishida yozilsin (server-side default taxmin qilinmasin).
- **Afzallik / Xavf:** Afzallik — mixed-currency taqqoslash muammosi yo'q, schema va validation sodda. Xavf — kelajakda USD kerak bo'lsa additive emas, policy o'zgarishi va migration kerak; omitted currency bo'yicha hujjatdagi ziddiyat texnik yozuvsiz implementatsiyaga xavf.
- **Dependency:** D-03 (comparison); D-02 (payment currency); import/API contract.

### 2.6 D-11 / Q-03 — Offer resolution va fallback policy

- **Status (Fakt):** Proposed; Q-03 Open; Q-16 bilan birga hal qilinadi.
- **Ta'sir:** Yagona offer resolver (product card, search list, comparison, dealer count), region/freshness/expiry/availability filter, `offer_regions`.
- **Bog'lanish:** Database Freeze verdict bloklovchisi (Gate §12); Register §8.1 da schema contract bilan bog'liq; Q-15/Q-16 display testlari; ADR-003.
- **Kerakli qaror:** D-11/Q-16 scenario matrix'dagi barcha qatorlar bo'yicha visibility va fallback policy (branch override, out-of-stock, expired, stale, region mismatch, company fallback, unavailable sabablar).
- **Tavsiya:** Eligible branch offer birinchi, u bo'lmasa eligible region-matching company-wide fallback; availability va stale qarorlari Q-16 va ODR-B03 bilan birga tasdiqlansin.
- **Afzallik / Xavf:** Afzallik — resolver bir joyda, "eng arzon" va dealer count izchil. Xavf — matrix to'liq yopilmasa 5 joyda turlicha xatti-harakat; keyin o'zgartirish qimmat.
- **Dependency:** D-09; D-03; D-10; ODR-B03; Q-15; Q-16.

### 2.7 Q-04 — SMS va Telegram contact verification

- **Status (Fakt):** Open.
- **Ta'sir:** AuthModule (OTP/registration), TelegramModule (agar Mini App/requestContact bo'lsa), env/secretlar, SMS vendor shartnomasi.
- **Bog'lanish:** Module/API behavior blocker (Register §8.3); Auth implementatsiyasi (Gate §11 stage 5); Mini App optional/deferred (ADR-004, D-06).
- **Kerakli qaror:** MVP'da Telegram `requestContact` SMS OTP o'rnini bosadimi, SMS bilan birga qo'shimcha kanal bo'ladimi yoki MVP'dan chiqariladimi; SMS vendor tanlovi alohida procurement/technical item.
- **Tavsiya:** SMS registration asosiy bo'lib qolsin; Telegram contact faqat Mini App scope tasdiqlansa qo'shimcha yo'l bo'lsin. Mini App hozir deferred bo'lgani uchun `requestContact` MVP talabi qilinmasin.
- **Afzallik / Xavf:** Afzallik — web va Telegram parity saqlanadi, auth ishini vendor tanlovidan mustaqil boshlash mumkin. Xavf — SMS xarajati/frikshen; vendor kechiksa auth implementatsiyasi kalitni kutadi (schema butunlay bloklanmaydi).
- **Dependency:** Mini App scope (D-06/ADR-004); vendor contract; IR-10 (Telegram unlink).

### 2.8 Q-05 — Moderatorning dealer company bilan manfaatlar to'qnashuvi

- **Status (Fakt):** Open. Diqqat: `Q-Identity-08` 2026-12-14 da approved bo'lib, moderator Dealer kompaniya egasi/a'zosi bo'la olmaydi va server-side enforcement talab qiladi. `Q-05` hali Open statusida.
- **Ta'sir:** Authorization/RBAC guards, moderation/verification oqimi, audit, AdminModule.
- **Bog'lanish:** Module/API behavior blocker (Register §8.3); Q-Identity-06/07/08 bilan bog'liq; IR-13 guard egasi.
- **Kerakli qaror:** Moderator dealer company owner/member bo'lishi mumkinmi; ruxsat bo'lsa qaysi action'lar ikkinchi approver talab qiladi; `Q-Identity-08` bilan qanday farq qoladi.
- **Tavsiya:** Owner avval `Q-05` ni `Q-Identity-08` approved qoidasi bilan moslashtirsin: prohibition qabul qilingan; qo'shimcha ikkinchi approver faqat boshqa dual-role holatlariga kerakmi — yozilsin. `Q-Identity-08` allaqachon nisbatan kuchli variant (prohibition); `Q-05` ni shu asosda yopish materiali tuzilsin.
- **Afzallik / Xavf:** Afzallik — bitta aniq policy, RBAC va moderation oqimi ziddiyatsiz. Xavf — `Q-05` ochiq qolsa ikki xil qoida ("prohibit" va "ikkinchi approver") implementatsiyada chalkashadi.
- **Dependency:** Q-Identity-08 (approved); platform role/staff membership; moderation flows.

### 2.9 Q-06 — Personal data retention va legal basis

- **Status (Fakt):** Open; legal counsel input talab qilinadi.
- **Ta'sir:** Barcha personal-data jadvallari, retention jobs, soft-delete/FK, audit, `searches`/`contact_events` retention, privacy compliance.
- **Bog'lanish:** Whole schema uchun retention qiymatlari keyinga qoldirilishi mumkin, lekin schema deletion/anonymization yo'lini saqlashi shart (Register §8.1); production retention jobs va legal release uchun majburiy.
- **Kerakli qaror:** Data class bo'yicha lawful basis, saqlash muddati, deletion/anonymization qoidasi (counsel matrix asosida).
- **Tavsiya:** Counsel tayyorlagan matrix owner tomonidan tasdiqlansin; muddatlar tasdiqlanmaguncha `[PROPOSED]` qiymatlar (masalan 180 kun/24 oy/5 yil) legal talab sifatida ishlatilmasin. MVP schema tartibsiz retention qiymatlarini muzlatmasin, lekin deletion/anonymization yo'lini saqlasin.
- **Afzallik / Xavf:** Afzallik — legal risk va keyin puri job'larni qayta yozish xavfi kamayadi. Xavf — counsel/owner kechiksa production legal/privacy release bloklanadi; jadval ma'lumotlari noaniq muddat bilan to'planadi.
- **Dependency:** Q-10 (price history); D-08 (deletion mechanics, technical); legal counsel.

### 2.10 Q-07 — Advertisement monetization

- **Status (Fakt):** Open.
- **Ta'sir:** Advertisements moduli, admin workflow, payment linkage (agar paid bo'lsa), reporting, `is_paid` maydoni.
- **Bog'lanish:** Module/API behavior blocker (Register §8.3); legal/advertising review; ODR-P/deferred billing bilan bog'liq emas (feature-specific).
- **Kerakli qaror:** MVP'da sponsored placement pullik sotiladimi, house/barter inventory bo'ladimi yoki ikkalasi; label talabi har variantda saqlanadi.
- **Tavsiya:** Har sponsored placement aniq label qilinsin; billing faqat owner paid placement tanlasa qo'shilsin. MVP uchun eng sodda variant — house/barter yoki pullik bo'lsa ham manual billing; qaysi biri tanlanishi owner ishi.
- **Afzallik / Xavf:** Afzallik — labeling talabi baribir bajariladi, billing scope keraksiz kengaymaydi. Xavf — monetization modeli kechiksa ad booking/reporting ochiq qoladi; paid placement tanlansa payment integratsiyasi kerak bo'ladi.
- **Dependency:** advertising/legal review; admin workflow.

### 2.11 Q-08 — Free plan va trial policy

- **Status (Fakt):** Open; hozirgi limit/trial qiymatlari Proposed.
- **Ta'sir:** `plans` seed, subscriptions entitlement, onboarding, limit enforcement, `system_settings`.
- **Bog'lanish:** Feature-specific billing seed (Register §8.2); Q-08 seed limitlari alohida hal qilinishi mumkin; IR-17 (seed spetsifikatsiyasi yo'q); D-02.
- **Kerakli qaror:** Free plan'dan tashqari time-limited trial bormi yoki faqat Free plan; keyin trial duration/frequency va Free limit qiymatlari (masalan Gate §14: 14 kun + `{products:10, staff:1, import:false}` — bu tavsiya).
- **Tavsiya:** Free va trial bitta statusga aralashtirilmasin; avval "trial bormi" tanlansin, keyin limit/duration qiymatlari owner tomonidan alohida tasdiqlansin. Gate'dagi 14 kun + `{products:10, staff:1, import:false}` taklifi variant sifatida ko'rsatilsin.
- **Afzallik / Xavf:** Afzallik — seed va entitlement aniq; onboarding acceptance tayyor. Xavf — qiymatlar taxmin qilinsa limit enforcement noto'g'ri bo'ladi; trial bo'lmasa D-02 activation soddalashadi.
- **Dependency:** D-02 (activation policy).

### 2.12 Q-09 — Recovery maqsadlari (RPO/RTO)

- **Status (Fakt):** Open; schema blocker emas.
- **Ta'sir:** Backup cadence, WAL, hosting/storage, monitoring, restore drill, operational SLA.
- **Bog'lanish:** Implementation/production gate (Register §8.4 — keyinga qoldirilishi mumkin); TZ daily backup talabi saqlanadi.
- **Kerakli qaror:** MVP uchun maksimal data loss (RPO) va tiklanish vaqti (RTO) necha soat.
- **Tavsiya:** Cost/recovery exercise bilan raqamli maqsad tanlansin; TZ'dagi kunlik backup/restore testing talabi saqlansin. Gate §14 dagi "24h/4h, [ASSUMPTION]" faqat taxmin ekani yozilsin, tasdiq sifatida emas.
- **Afzallik / Xavf:** Afzallik — backup/restore design va SLA aniq. Xavf — maqsadsiz backup arxitekturasini tekshirib bo'lmaydi; pilotdan keyin production readiness ochiq qoladi.
- **Dependency:** Hosting/recovery platform; Q-06.

### 2.13 Q-10 — Offer price history retention

- **Status (Fakt):** Open; TZ oldingi narx saqlanishini talab qiladi, muddatni emas.
- **Ta'sir:** `offer_price_history` (append-only), archive/purge/partition/query design, Q-12 endpoint, storage.
- **Bog'lanish:** Whole schema uchun retention qiymatlari keyinga qoldirilishi mumkin, lekin append-only va deletion siyosati aniq bo'lishi shart (Register §8.1); feature schema `offer_price_history`.
- **Kerakli qaror:** Oldingi narxlar qancha muddat queryable bo'ladi va undan keyin original row'lar saqlanadimi, archive qilinadimi yoki aggregate qilinadimi.
- **Tavsiya:** TZ talab qilgan tarix saqlansin; owner "queryable muddat + undan keyingi siyosat" ni tanlasin; D-08 mexanikasi va Q-06 legal matrix bilan muvofiqlashtirilsin.
- **Afzallik / Xavf:** Afzallik — price dynamics va audit uchun tarix yo'qolmaydi; append-only bilan ziddiyat oldini olinadi. Xavf — "forever" taxmin qilinsa jadval cheksiz o'sadi va personal-data minimisation riski paydo bo'ladi.
- **Dependency:** D-08; Q-06; Q-12.

### 2.14 Q-11 — Staff permissions branch scope'i

- **Status (Fakt):** Open; company-wide model current proposal.
- **Ta'sir:** `company_members` (optional `branch_id`), authorization query, permission API, branch manager stsenariylari.
- **Bog'lanish:** Whole schema bloklovchisi **agar** branch-scoped staff MVP talabi bo'lsa; aks holda company-wide scope tanlangan constraint sifatida yoziladi (Register §8.1). Q-Identity-06, IR-04 bilan bog'liq.
- **Kerakli qaror:** Staff member kompaniyaning barcha branch'larida ishlay oladimi yoki faqat tanlangan branch'larda cheklanadimi.
- **Tavsiya:** MVP'da company-wide scope, chunki TZ §5.8 branch-scope talab qilmaydi; limitation hujjatda ko'rsatilsin. Kelajakda branch isolation kerak bo'lsa, alohida schema o'zgarishi sifatida ko'rilsin (RM-31).
- **Afzallik / Xavf:** Afzallik — schema va authorization sodda, TZ bilan mos. Xavf — distribyutor filiallari bo'lsa branch manager boshqa branch narxini o'zgartira oladi; keyin qo'shish migration va permission query o'zgarishini talab qiladi.
- **Dependency:** D-09 (branch offer scope); CompanyMembersModule; Q-Identity-06.

### 2.15 Q-12 — Public price history visibility

- **Status (Fakt):** Open.
- **Ta'sir:** `GET /products/:id/price-history` endpoint authorization/aggregation, dealer privacy, API contract.
- **Bog'lanish:** Module/API behavior blocker (Register §8.3); Q-10; D-08; product endpoint contract.
- **Kerakli qaror:** Store narx dinamikasini kimning identifikatori bilan ko'radi — public history yo'q, public aggregate, yoki to'liq dealer-specific public history.
- **Tavsiya:** Public API'da faqat aggregate price history; dealer-identifying history dealer/admin rollariga cheklansin.
- **Afzallik / Xavf:** Afzallik — dealer price-scraping va privacy riski kamayadi, store'ga foydali trend qoladi. Xavf — aggregate hisoblash qoidasi/query design kerak; owner boshqa variantni tanlasa endpoint authorization qayta yoziladi.
- **Dependency:** Q-10 (retention); D-08; pricing/analytics modullari.

### 2.16 Q-14 — Freshness notification cadence

- **Status (Fakt):** Open; notification dedup proposal mavjud.
- **Ta'sir:** Notifications/Scheduler (background jobs), dealer notification dedup key, Telegram/SMS xabar yuborish, UX.
- **Bog'lanish:** Module/API behavior blocker (Register §8.3); DB Freeze blocker emas; ODR-B03 va D-07 bilan bog'liq.
- **Kerakli qaror:** Dealerga narx yangilash ogohlantirishi qanchalik tez-tez yuboriladi — threshold crossing'da bir marta, daily digest yoki ikkisi.
- **Tavsiya:** Threshold crossing'da bir marta yuborishdan boshlash; digest faqat keyin talab bo'lsa qo'shilsin; dedup key owner policy'dan kelib chiqib texnik belgilanadi.
- **Afzallik / Xavf:** Afzallik — spam kamayadi, scheduler/dedup sodda. Xavf — dealer bir necha threshold o'tishini bir kun ichida ko'rsa ko'p xabar olishi mumkin; digest kerak bo'lsa keyin qo'shimcha job kerak.
- **Dependency:** ODR-B03 (stale visibility); notification preferences/provider; D-07 (threshold config).

### 2.17 Q-15 — Bir region'ga mos bir nechta branch offer

- **Status (Fakt):** Open; ranking default Proposed.
- **Ta'sir:** Search ranking, offer card/resolver, pagination, dealer count, acceptance testlar.
- **Bog'lanish:** Module/API behavior blocker (Register §8.3); D-11 supply; DB Freeze blocker emas (yangi maydon talab qilmaydi).
- **Kerakli qaror:** Bir company'ning bir nechta eligible branch offer'i bo'lsa, store'ga qaysi branch offer ko'rsatiladi (eng past narx, eng yaqin branch, yoki branch'lar alohida).
- **Tavsiya:** Business default — eng past normalized price; technical tie-break — eng so'nggi `last_price_updated_at`, so'ng offer ID (Gate §14 default); company bir marta sanaladi. Masofa/logistika ma'lumoti hozir yo'q, shuning uchun nearest branch hozircha asossiz.
- **Afzallik / Xavf:** Afzallik — deterministik sort va test, store "eng arzon"ni ko'radi. Xavf — eng arzon branch uzoqroq bo'lishi mumkin; bir kompaniya bir marta sanalishi dealer count qoidasiga ta'sir qiladi.
- **Dependency:** D-09; D-11; D-03; D-10; Q-16 (count/fallback).

### 2.18 Q-16 — Out-of-stock visibility

- **Status (Fakt):** Open; D-11 bilan birga hal qilinadi.
- **Ta'sir:** Public search visibility predicate, resolver order, dealer count, availability filter, UI label.
- **Bog'lanish:** Database Freeze verdict bloklovchisi D-11 bilan birga (Gate §12); module/API behavior blocker; D-11/Q-16 scenario matrix.
- **Kerakli qaror:** Out-of-stock offer store search'da ko'rinsinmi (label bilan / yashirilsin / explicit filter bilan) va u branch borligida company-wide fallback'ni to'sadimi yoki yo'qmi.
- **Tavsiya:** Out-of-stock offer label bilan ko'rsatilsin va branch-declared stock yo'qligi company-wide narx bilan yashirilmasin; ya'ni branch ko'rinsa, fallback talab qilinmaydi. Owner bu variantni yoki matrix'dagi boshqa variantni tanlashi shart.
- **Afzallik / Xavf:** Afzallik — store inventar signalini ko'radi, dealer offer'i yashirin qolmaydi. Xavf — out-of-stock branch ko'rinsa, store eng past mavjud narxni emas, mavjud bo'lmagan narxni ko'radi; yashirish tanlansa fallback qoidasi matrix bo'yicha qayta belgilanishi kerak.
- **Dependency:** D-11 scenario matrix; Q-15 (count/resolution); ODR-B03 (stale — alohida attribute).

### 2.19 ODR-P01 — Promotion target

- **Status (Fakt):** Unresolved.
- **Ta'sir:** `promotions` FK (`offer_id` yoki `product_id`), API `offerId/productId`, region, price validation, store display.
- **Bog'lanish:** Feature-specific schema blocker (promotions, Register §8.2); IR-12 (promotions schema/API mismatch); ADR-003.
- **Kerakli qaror:** Model A — bitta offer target; Model B — product target, eligible offerlar keyin aniqlanadi. TZ/FR product deydi, FR-069 offer price'ga ishora qiladi.
- **Tavsiya:** Model A texnik jihatdan narx validatsiyasi uchun soddaroq, lekin TZ/FR product target va'zini o'zgartirishi mumkin; owner tanlamaguncha tanlov qilinmasin (Register'dagi tavsiya).
- **Afzallik / Xavf:** Afzallik (A) — offer price va promotion price o'rtasida to'g'ridan-to'g'ri solishtirish oson; FK oddiy. Xavf (A) — FR product target bilan nomuvofiqlik; (B) — targetdan eligible offerlarni topish resolver va promotion state murakkablashtiradi.
- **Dependency:** Birinchi promotion qarori; P02/P06/P07 shunga bog'liq.

### 2.20 ODR-P02 — `new_product` semantics

- **Status (Fakt):** Unresolved.
- **Ta'sir:** Promotion target/type, `new_price` requiredness, offer FK, public visibility.
- **Bog'lanish:** Feature-specific schema blocker (promotions); IR-12; ODR-P06.
- **Kerakli qaror:** `new_product` katalog announcement'mi (chegirmasiz) yoki offer/discount talab qiluvchi promotion'mi.
- **Tavsiya:** `new_product` announcement'ga narxni avtomatik majbur qilmaslik; owner semantics tanlasin.
- **Afzallik / Xavf:** Afzallik — announcement variantida ma'lumot kiritish yengil va `new_price` null bo'lishi mumkin. Xavf — discount deb qaralsa, `new_price` va offer validatsiyasi majburiy bo'ladi; keyin type qayta ishlanishi kerak.
- **Dependency:** P01 target; P06 pricing; P07 active offer.

### 2.21 ODR-P03 — `min_quantity` basis and unit

- **Status (Fakt):** Unresolved; precision/scale ataylab tanlanmagan.
- **Ta'sir:** `promotions.min_quantity` tip/label, eligibility, import, API contract.
- **Bog'lanish:** Feature-specific schema blocker (promotions); IR-12; IR-08 (quantity precision); ODR-B01; D-03.
- **Kerakli qaror:** Minimum threshold offer selling unit/package count'da (masalan box) yoki product base units'da (piece/g/kg/L) yoki type-specific; store qaysi unit label ko'rsatadi.
- **Tavsiya:** Avval P01 target aniqlansin, keyin har bir applicable promotion type uchun basis/unit tanlansin; ma'no aniqlanmaguncha precision belgilanmasin.
- **Afzallik / Xavf:** Afzallik — correct eligibility va import. Xavf — precision/unit noto'g'ri muzlatsa promotion hisoblari buziladi; type-specific bo'lsa schema/validation murakkablashadi.
- **Dependency:** P01; D-03; ODR-B01.

### 2.22 ODR-P04 — Promotion region scope and cardinality

- **Status (Fakt):** Unresolved.
- **Ta'sir:** Promotion-region relation (`region_id` yoki promotion_regions), geography filter, API contract.
- **Bog'lanish:** Feature-specific schema blocker (promotions); IR-12 (`promotions.region_id` yo'q); D-11/offer_regions.
- **Kerakli qaror:** Promotion target'ning regionlarini inherit qiladimi yoki alohida region set'i bo'ladimi; alohida bo'lsa bitta yoki bir nechta.
- **Tavsiya:** Target relation aniqlangandan keyin qaror qilinsin; inherit "bir xil yoki torroq scope" degani taxmin qilinmasin. Agar alohida set kerak bo'lsa, ko'p regionli relation (join table) soddaroq; qaror owner'da.
- **Afzallik / Xavf:** Afzallik — region filter butunlik. Xavf — `region_id` bitta ustun bo'lsa bir nechta regionni ifodalay olmaydi; inherit noto'g'ri talqin qilinsa promotion boshqa regionda ko'rinadi.
- **Dependency:** P01 target; D-09; D-11.

### 2.23 ODR-P05 — Offer change transition matrix

- **Status (Fakt):** Unresolved.
- **Ta'sir:** Promotions lifecycle (`promotion_state`), offer price/status o'zgarishlarida atomic transition, event/invalidation, audit.
- **Bog'lanish:** Feature-specific schema/behavior (promotions); IR-12 (`promotion_state` derivatsiyasi aniqlanmagan); D-11 resolver; Offers/Promotions modullari (IR-05).
- **Kerakli qaror:** Offer price changed, archived, suspended/inactive, unavailable (`out_of_stock`/`on_order`) triggerlarida promotion keep active / revalidate / pause-review / invalidate-cancel qaysi outcome bo'ladi; type bo'yicha farq bormi.
- **Tavsiya:** Owner har bir trigger uchun matrix'dagi bitta outcome'ni to'ldirsin; Technical Lead tanlangan transitionni offer write bilan atomik qilsin. Hozir hech qanday outcome taxmin qilinmaydi.
- **Afzallik / Xavf:** Afzallik — promotion va offer narxi ziddiyati oldini olinadi, audit aniq. Xavf — tanlov bo'lmasa promo "eskirgan narx" bo'lib qoladi yoki offer o'zgarganda kutilmagan holat; transaction locking keyin murakkablashadi.
- **Dependency:** P01, P02, P06, P07; D-11 resolver.

### 2.24 ODR-P06 — Price-bearing promotion types / FR-069

- **Status (Fakt):** Unresolved; FR-069 requirement saqlanadi.
- **Ta'sir:** `new_price` nullability, validations, UI savings display, percent formula, DB CHECK.
- **Bog'lanish:** Feature-specific schema blocker (promotions); IR-12; D-03 money comparison; FR-069.
- **Kerakli qaror:** Qaysi types (`percent`, `special`, `qty_discount`, `limited`, `new_product`) promotional price oladi va regular offer price'dan past bo'lishi shart; percent discount formula alohida kerakmi.
- **Tavsiya:** FR-069 faqat promotion price mavjud bo'lgan type'larga qo'llansin, owner per-type mapping berguncha; unconditional DB CHECK qo'yilmasin. Percent formula owner talab qilsa alohida belgilanadi.
- **Afzallik / Xavf:** Afzallik — validatsiya aynan narxli type'larga qo'llanadi, noto'g'ri CHECK yo'q. Xavf — mapping kechiksa nullability va API contract ochiq qoladi; percent formula noaniq bo'lsa UI hisob-kitobi farq qiladi.
- **Dependency:** P01, P02; D-03.

### 2.25 ODR-P07 — Active offer: create eligibility versus public visibility

- **Status (Fakt):** Unresolved.
- **Ta'sir:** Promotion create validation, FK/state check, public search visibility, `promotion_state` va D-11 resolver.
- **Bog'lanish:** Feature-specific behavior (promotions); IR-12; D-11.
- **Kerakli qaror:** Promotion yaratishda active offer majburiymi; bog'langan offer keyin inactive/archive bo'lsa promotion public ko'rinishda qoladimi.
- **Tavsiya:** Creation validation va keyingi visibility alohida qoidalar sifatida qaralsin; target FK'dan birini ikkinchisiga xulosa qilinmasin. Owner ikkala savolga alohida javob bersin.
- **Afzallik / Xavf:** Afzallik — create va runtime visibility aralashmaydi, D-11 resolver bilan izchillik. Xavf — archive offer bilan promo ko'rinsa, foydalanuvchi haqiqiy bo'lmagan taklifga ishora qilishi mumkin.
- **Dependency:** P01/P02 target/type; P05 transitions; D-11 resolver.

### 2.26 ODR-B01 — `min_order_qty` and `min_order_unit`

- **Status (Fakt):** Unresolved.
- **Ta'sir:** `dealer_offers.min_order_qty`/`min_order_unit` ma'nosi, dealer input, store display, import, minimum-order filter, offer DTO.
- **Bog'lanish:** Feature-specific schema blocker (Register §8.2); IR-08 (`min_order_qty` birlik semantikasi ochiq); D-03; OffersModule.
- **Kerakli qaror:** Minimum buyurtma offer sotiladigan unit/package count'da (masalan 2 box) yoki product base units'da (masalan 24 dona) kiritiladi.
- **Tavsiya:** Owner ma'noni tanlasin; Technical Lead storage, conversion va validation'ni undan keyin belgilaydi. Normalized price denominator'idan alohida saqlansin.
- **Afzallik / Xavf:** Afzallik — dealer kiritishi va store label bir xil ma'noda. Xavf — noto'g'ri tanlov saqlangan qiymatlarni izohsiz qoldiradi; qayta hisoblash migration kerak.
- **Dependency:** D-03 (unit vocabulary); D-09 (offer scope); ODR-P03.

### 2.27 ODR-B02 — Generic import errors where `column_name IS NULL`

- **Status (Fakt):** Unresolved.
- **Ta'sir:** `import_job_errors` multiplicity, import result UI/API, error identity/unique index (texnik keyin).
- **Bog'lanish:** Feature-specific (import), whole-schema blocker emas (Register §8.2); IR-09 (`import_job_errors.column_name` multiplicity unresolved).
- **Kerakli qaror:** Bir import job va row uchun `column_name=NULL` bo'lgan bir nechta alohida umumiy xato userga ko'rsatilishi kerakmi.
- **Tavsiya:** Owner faqat user-visible multiplicity'ni tanlasin; error identity, unique key/index va duplicate-suppression texnik qaror sifatida keyin belgilanadi.
- **Afzallik / Xavf:** Afzallik — umumiy xatolar UX'i aniq, keyin NULL-distinct teshigi to'g'ri index bilan yopiladi. Xavf — multiplicity noaniq qolsa duplicate error suppression va'da qilib bo'lmaydi.
- **Dependency:** Import review UI/error contract; IR-09; Prisma/index tanlovi (TD-02/IR-09 keyingi).

### 2.28 ODR-B03 — Stale offer visibility

- **Status (Fakt):** Unresolved; D-07 implementation decision Proposed qoladi.
- **Ta'sir:** Public search visibility predicate, freshness warning/hide, dealer offer ko'rinishi, trust UX.
- **Bog'lanish:** Module/API behavior blocker (Register §8.3); D-11 eligibility/fallback; Q-14; TZ §5.4(4), §21-03, §14.3.
- **Kerakli qaror:** Stale offer public search'da warning bilan ko'rinsinmi yoki default yashirilsinmi yoki explicit filter bilan ko'rinsinmi.
- **Tavsiya:** Warning bilan ko'rsatish; stale'ni out-of-stock'dan alohida tutish. TZ baseline qiymatlari (0–3/4–7/8–14/15+ kun) `system_settings` konfiguratsiyasi sifatida qoladi, yangi owner threshold qarori emas.
- **Afzallik / Xavf:** Afzallik — eski narx ko'rinadi, lekin ogohlantirish bilan; store trust saqlanadi. Xavf — warning ko'p bo'lsa foydalanuvchi e'tiborsiz qolishi; yashirish tanlansa D-11 fallback qoidasi bilan birga qayta ishlanishi kerak.
- **Dependency:** D-11 eligibility/fallback; Q-14; Q-16 (availability alohida attribute); D-07 (technical).

### 2.29 Q-Identity-05 — Distribyutor uchun STIR talabi

- **Status (Fakt):** Shartli — Dealer scope'i TZ §5.1 bilan tasdiqlangan (2026-12-14); distribyutor scope'i **open**.
- **Ta'sir:** `companies.stir` CHECK scope, company registration/verification, CompaniesModule, STIR validatsiya qoidalari (texnik).
- **Bog'lanish:** Feature-specific schema blocker (companies STIR CHECK, Register §8.2); Identity technical correction §4.6; TZ §5.1.
- **Kerakli qaror:** STIR faqat dealer'lar uchunmi (A), dealer + distribyutormi (B), yoki barcha kompaniya turlari uchunmi (C). Asosiy missing clarification: distribyutor TZ ma'nosida Dealer kategoriyasi (type) mi yoki alohida kompaniya/subyekt mi.
- **Tavsiya:** Hujjat matni TZ §5.1 ni tom ma'noda Dealer'ga bog'laydi, shuning uchun A (Dealer only) joriy hujjatlarni aynan aks ettiradi. Agar distribyutor tijoriy jihatdan dealer kabi ishlasa, B (Dealer + distributor) kuchliroq tekshiruv beradi; evidence alone biri ikkinchisidan ustun emas — owner tanlashi kerak. Distribyutor = Dealer kategoriyasi bo'lsa, qaror yopiladi.
- **Afzallik / Xavf:** Afzallik (A) — hujjat va TZ literaliga mos, distribyutor onboarding yengil. Xavf (A) — distribyutor hujjatsiz qolishi. Afzallik (B) — B2B seller tekshiruvi kuchli. Xavf (B) — TZ'da distribyutor uchun maydon talab qilinmaganini qo'shimcha majburiyat sifatida kiritish. (C) store onboarding og'irlashadi va TZ store oqimiga zid bo'lishi mumkin.
- **Dependency:** TZ §5.1; Companies verification; technical correction §4.6 (`CHECK (type NOT IN ('dealer') OR stir IS NOT NULL)` scope shu javobga bog'liq).

---

## 3. IR-04 — Modul egaligi uchun aniq taklif

**Fakt (Gate §6.1–6.2, Register §5):** Hozir uchta hujjat uch xil egalik modelini beradi: `MODULES.md`, `SYSTEM_ARCHITECTURE.md` §6, `Q-Identity-06` approved matni. `company_members` CompaniesModule va CompanyMembersModule'da; `company_branches` CompaniesModule va BranchesModule'da; `export_jobs` egasi yo'q; `user_permissions` yozuvchisi yo'q (Q-Identity-06 da AdminModule etib belgilandi); `product_search_terms`/`search_synonyms` ProductsModule entities ro'yxatida yo'q; `dealer_offers.freshness` OffersModule jadvali + PricingModule yozuvi; `promotions.promotion_state` PromotionsModule va OffersModule derivatsiyasi chegarasi noaniq.

### 3.1 Taklif — table ownership disposition (Tavsiya, tasdiq emas)

| Jadval / maydon | Yozuvchi (owner) | O'qish / cheklov | Asos |
|---|---|---|---|
| `company_members` | **CompanyMembersModule** | CompaniesModule read-only; authorization resolution o'qiydi | `Q-Identity-06` approved; Gate §6.2 talabi; MODULES §4 |
| `company_branches` | **BranchesModule** | CompaniesModule read-only; OffersModule faqat ID bo'yicha tekshiradi (repository orqali) | Gate §6.2 talabi; MODULES §5; IR-07 kontrakti bilan birga |
| `user_roles` | **AdminModule** (platform assignment) | CompaniesModule/Auth resolution o'qiydi | `Q-Identity-06` approved |
| `roles`, `permissions`, `role_permissions` (katalog/matritsa) | **AdminModule** (platform cataloglari; bootstrap seed shu yo'l bilan yoki alohida deploy-time seed sifatida hujjatlashtiriladi) | Barcha modullar o'qiydi | `Q-Identity-06` qisman; katalog/matritsa egaligi texnik dizayn savoli (TD-01 bilan yopiladi). Bootstrap seed ownership alohida yozilsin |
| `user_permissions` (individual grantlar) | **AdminModule** | Authorization service o'qiydi | `Q-Identity-07` approved (faqat Super Admin grant, reason+expiry+audit); Gate §6.2 |
| `export_jobs` | **ImportsModule** (MVP; agar keyin export alohida modul talab qilsa, `ExportsModule`ga ajratish) | — | Gate §6.2 tavsiyasi; ODR-A01 durable job talabi; yengil MVP |
| `product_search_terms`, `search_synonyms` | **ProductsModule** (search service shu modul ichida) | Boshqa modullar search service orqali o'qiydi | Gate §6.2; ADR-005; MODULES §8 matni |
| `dealer_offers.freshness` | **OffersModule** (yagona writer) | PricingModule faqat OffersService interfeysi orqali o'qiydi/trigger qiladi; bevosita yozmaydi | Gate §6.1; Offers/Pricing cycle #5 |
| `promotions` va `promotion_state` | **PromotionsModule** (yagona writer) | OffersModule `promotion_state`ni faqat PromotionsService/event orqali oladi; bevosita yozmaydi | Gate §6.1; IR-12; cycle #6 |
| `users` | **UsersModule** | AuthModule sessionlar orqali; Telegram/Auth Users'ni o'qiydi | Gate §6.1 |
| `otp_codes`, `refresh_tokens`, `user_sessions` | **AuthModule** | TelegramModule faqat AuthService interfeysi orqali session yaratadi; `users`ga to'g'ridan-to'g'ri yozmaydi | Gate §6.1; cycle #1 |
| `companies` | **CompaniesModule** | Boshqa modullar service orqali o'qiydi | MODULES §3; tenancy root |

### 3.2 Qo'shimcha shartlar (Tavsiya)

1. `SYSTEM_ARCHITECTURE.md` §6, `MODULES.md` va `Q-Identity-06` matnlari yagona ownership jadvaliga moslashtirilsin (hujjat tahriri — alohida task; bu auditda o'zgartirilmadi).
2. Har bir modul "owns its tables" qoidasi `dependency-cruiser` va cross-module write testlari bilan qo'llab-quvvatlansin; repository'lar faqat owning modulda import qilinsin (ADR-002 Enforcement).
3. `dealer_offers.freshness` uchun yozuv egasi OffersModule, lekin hisoblash/formula PricingModule service/event orqali chaqirilsin — ikki tomonlama import emas.
4. `CompaniesModule.addMember`/`addBranch` operatsiyalari CompaniesModule'dan olib tashlansin yoki faqat CompanyMembers/Branches service delegatsiyasi sifatida qoldirilsin (IR-05 #9 potensial cycle).
5. IR-04 yopilishi uchun dalil: MODULES ownership jadvali yagona versiyaga keltirilgani, 4 ta ziddiyatli jadval yopilgani, egasiz jadvallar tayinlangani va `depcruise` 0 cycle natijasi.

**Boundary violation xavfi (Tavsiya):** `export_jobs` egasiz qolsa Imports va Admin/Frontend ikki joyda yozadi; `product_search_terms` Products'dan tashqarida yozilsa catalog/search projection sinxronizmi buziladi; `user_permissions` AdminModule'dan boshqa modulda yozilsa approved grant qoidasi (reason/expiry/audit) chetlab o'tilishi mumkin.

---

## 4. IR-05 — 8 ta circular dependency tahlili

**Fakt (Gate §7.1):** `MODULES.md` Dependencies satrlarida 8 juftlik ikki tomonlama dependency e'lon qilgan; mermaid grafik faqat downstream strelkalarni ko'rsatib, teskari strelkalarni yashirgan. ADR-002 "No circular imports — dependency-cruiser" va NFR-015 buni taqiqlaydi. Qo'shimcha potensial cycle: Companies ↔ CompanyMembers/Branches (agar `addMember`/`addBranch` Companies ichida qolsa).

Har bir juftlik uchun tavsiya — Gate §7.1 va §7.2 dagi yo'nalish. Barchasi **Tavsiya**.

### 4.1 Auth ↔ Telegram

- **Dependency manbasi (Fakt):** `MODULES.md` §1 Auth (Auth → Telegram) va §26 Telegram (Telegram → Auth) — import darajasida cycle.
- **Muammo sababi (Taxmin):** Auth Telegram session/verify funksiyasini chaqiradi, Telegram esa session yaratish uchun Auth'ga murojaat qiladi; session creation yo'li bitta interfeysga ajratilmagan.
- **Tavsiya etilgan yo'nalish:** `TelegramVerifier` (HMAC/freshness tekshiruvi) `common/` yoki shared contract'ga chiqarilsin; Telegram → Auth session creation faqat bitta yo'nalishda `AuthService` interfeysi orqali; Auth Telegram'ni import qilmasin. Mini App deferred bo'lsa ham yo'nalish hozir belgilansin.
- **Qaysi modul o'zgarishi kerak:** AuthModule (Telegram'ga direct dependency olib tashlash), TelegramModule (AuthService interfeysi orqali session yaratish), yangi `common/telegram-verifier` yoki shared contract.
- **Boundary violation xavfi:** Telegram Users/`user_sessions` jadvalini to'g'ridan-to'g'ri yozsa Auth ownership buziladi (Gate §6.1); HMAC tekshiruvi ikki joyda takrorlansa security drift.

### 4.2 Telegram ↔ Notifications

- **Dependency manbasi (Fakt):** `MODULES.md` §18 Notifications → Telegram va §26 Telegram → Notifications.
- **Muammo sababi (Taxmin):** Telegram xabar yuborish uchun NotificationService'ni, Notifications esa Telegram transportni chaqiradi.
- **Tavsiya etilgan yo'nalish:** Telegram xabar yuborish uchun `NotificationService` interfeysini ishlatsin; Notifications Telegram'ni to'g'ridan-to'g'ri import qilmasin — Telegram outbound adapter Notifications interfeysi orqali chaqiriladi yoki event orqali xabar yuboriladi.
- **Qaysi modul o'zgarishi kerak:** TelegramModule (Notifications'ga importni olib tashlash/interface), NotificationsModule (Telegram adapter contract orqali).
- **Boundary violation xavfi:** Xabar yuborish logikasi ikki joyda; `telegram` token/HTTP chaqiruvlari Notifications ichida paydo bo'lsa boundary buziladi; notification dedup (Q-14) ikki joyda bajarilishi mumkin.

### 4.3 Products ↔ Brands

- **Dependency manbasi (Fakt):** `MODULES.md` §8 Products → Brands va §10 Brands → Products.
- **Muammo sababi (Taxmin):** Brands merge Products jadvallarini o'zgartiradi; Products esa brand ma'lumotini o'qiydi.
- **Tavsiya etilgan yo'nalish:** Brands merge **event** orqali (`brand.merged`); Products eventni qabul qilib o'z jadvallarini yangilaydi; Products Brands'ni faqat read-only o'qiydi (yoki shared brand ID contract). Brands Products jadvallariga bevosita yozmasin.
- **Qaysi modul o'zgarishi kerak:** BrandsModule (merge'ni event/Products service interfeysi orqali), ProductsModule (event handler).
- **Boundary violation xavfi:** Brands Products jadvallariga yozsa repository chegarasi buziladi; merge atomicity va idempotency (DATABASE_RULES §5) bo'linib ketishi mumkin.

### 4.4 Products ↔ Imports

- **Dependency manbasi (Fakt):** `MODULES.md` §8 Products → Imports va §17 Imports → Products.
- **Muammo sababi (Taxmin):** Imports product match/create uchun Products'ga murojaat qiladi; Products esa "Imports"ni import qiladi — ehtimol shared DTO yoki duplicate helper uchun.
- **Tavsiya etilgan yo'nalish:** Imports → Products (match service/ProductsService interfeysi) bo'lsin; Products Imports'ni import qilmasin. Umumiy match/validation funksiyalari shared contract'da yoki Products ichida bo'lsin.
- **Qaysi modul o'zgarishi kerak:** ProductsModule (Imports importini olib tashlash), ImportsModule (Products service interfeysidan foydalanish).
- **Boundary violation xavfi:** Imports Products jadvallariga to'g'ridan-to'g'ri yozsa catalog ownership buziladi; match/merge qoidalari ikki joyda takrorlanishi mumkin.

### 4.5 Offers ↔ Pricing

- **Dependency manbasi (Fakt):** `MODULES.md` §11 Offers → Pricing va §12 Pricing → Offers; Gate §6.1: `dealer_offers.freshness` Offers jadvali + Pricing "freshness on offers".
- **Muammo sababi (Taxmin):** Pricing `offer_price_history` yozadi va freshness recompute ni Offers ustida bajaradi; Offers esa pricing history/price recompute uchun Pricing'ga murojaat qiladi.
- **Tavsiya etilgan yo'nalish:** Offers → Pricing** event** orqali (`offer.price_changed`); Pricing Offers jadvalini bevosita yozmasin, `recordChange`/`recomputeFreshness`ni OffersService interfeysi orqali chaqirsin yoki Offers eventni iste'mol qilsin. Yozuv egasi: `dealer_offers.freshness` — OffersModule; `offer_price_history` — PricingModule.
- **Qaysi modul o'zgarishi kerak:** PricingModule (Offers repository importini olib tashlash, service interfeysi/event), OffersModule (event publish, OffersService).
- **Boundary violation xavfi:** Pricing Offers jadvalini to'g'ridan-to'g'ri update qilsa ownership buziladi; freshness va price history yozuvi atomik bo'lmasa price/history nomuvofiqligi.

### 4.6 Offers ↔ Promotions

- **Dependency manbasi (Fakt):** `MODULES.md` §11 Offers → Promotions va §13 Promotions → Offers; `promotions.promotion_state` derivatsiyasi chegarasi noaniq (Gate §6.1, IR-12).
- **Muammo sababi (Taxmin):** Offers promotion_state'ni derivatsiya qiladi, Promotions esa offer price/status va regionlarni tekshiradi.
- **Tavsiya etilgan yo'nalish:** `promotion_state` PromotionsModule tomonidan owned va event bilan yangilanadi (`promotion.created/expired`); Offers Promotions'ni import qilmasin, faqat PromotionsService/event interfeysidan o'qiydi. P05 transition matrix owner qaroridan keyin atomik yoziladi.
- **Qaysi modul o'zgarishi kerak:** PromotionsModule (yozuv egasi, event publish), OffersModule (Promotions importini olib tashlash, promotion ma'lumotini service/event orqali olish).
- **Boundary violation xavfi:** Offers `promotions` jadvalini yozsa/hisoblasa promotion lifecycle ikki joyda; P05 qarori bilan ziddiyat yuzaga kelishi mumkin.

### 4.7 Contacts ↔ Analytics

- **Dependency manbasi (Fakt):** `MODULES.md` §16 Contacts → Analytics va §23 Analytics → Contacts.
- **Muammo sababi (Taxmin):** Contacts contact eventni Analytics'ga yozadi; Analytics esa Contacts ma'lumotlarini o'qiydi yoki `recordContact`ni chaqiradi.
- **Tavsiya etilgan yo'nalish:** Analytics raw event'lardan (yoki `contact_events` read model) o'qiydi; Contacts Analytics'ni chaqirmasin. Contact event yozuvi ContactsModule tomonidan yoki Analytics read-model service orqali bitta yo'nalishda bo'lsin.
- **Qaysi modul o'zgarishi kerak:** ContactsModule (Analytics importini olib tashlash, event/write yagona yo'l), AnalyticsModule (read-only o'qish/event iste'moli).
- **Boundary violation xavfi:** Contacts Analytics jadvallariga yozsa analytics ownership buziladi; contact statistikasi ikki manbadan hisoblanib raqamlar farq qilishi mumkin.

### 4.8 Subscriptions ↔ Payments

- **Dependency manbasi (Fakt):** `MODULES.md` §19 Subscriptions → Payments va §20 Payments → Subscriptions.
- **Muammo sababi (Taxmin):** Payments payment tasdig'idan keyin subscription holatini yangilaydi; Subscriptions esa payment holati/limitlarini tekshiradi.
- **Tavsiya etilgan yo'nalish:** Payments → Subscriptions (bitta yo'nalish); Subscriptions payment natijasini **event** bilan oladi (`payment.verified` / `subscription.activated`) yoki Payments SubscriptionsService interfeysi orqali yangilaydi; Subscriptions Payments'ni import qilmasin. D-02 va IR-11 (admin plan override yo'li) bilan birga yopilsin.
- **Qaysi modul o'zgarishi kerak:** SubscriptionsModule (Payments importini olib tashlash, event/interface), PaymentsModule (SubscriptionsService/event contract).
- **Boundary violation xavfi:** `subscription_payments` va `subscriptions` holatini ikki modul yozsa one-live index va audit/revenue hisoboti buziladi (Gate §13 risk #4); admin plan override Payments'ni chetlab o'tsa ikkinchi "plan" manbai paydo bo'ladi.

### 4.9 Qo'shimcha — 9-potensial cycle: Companies ↔ CompanyMembers/Branches

- **Dependency manbasi (Fakt):** CompaniesModule `addMember`/`addBranch` operatsiyalarini e'lon qiladi, lekin Q-Identity-06 va IR-04 bo'yicha membership/branch yozuvchisi alohida modul.
- **Tavsiya:** Companies'dan bu operatsiyalar olib tashlansin; Companies faqat read/tenancy root bo'lib qolsin. Aks holda IR-04 yopilgandan keyin ham import cycle paydo bo'ladi.
- **Boundary violation xavfi:** Companies `company_members`/`company_branches` jadvallariga yozsa IR-04 qayta buziladi.

---

## 5. Database Freeze precondition matritsasi

> Manba: Register §8.1–8.5, Gate §5, §12. Har bir precondition bitta asosiy guruhga joylashtirilgan; bir xil item bir nechta guruhda takrorlanmaydi. "Whole-schema" — to'liq model; "feature" — faqat o'sha feature jadvallari.

### 5.1 Owner decision talab qiladiganlar

| Precondition | Turi | Nima kerak | Bog'liq qaror |
|---|---|---|---|
| Offer scope/uniqueness | Whole-schema | Branch scope va offer cardinality yozilishi | D-09/Q-01 → D-01 |
| Measurement/comparison contract | Whole-schema | Base-quantity model va comparison meaning tasdiqlanishi | D-03 |
| Currency policy | Whole-schema | UZS-only yoki boshqa policy; CHECK va API policy | D-10/Q-02 |
| Offer resolution/fallback | Verdict blocker | Scenario matrix (D-11/Q-16) bo'yicha visibility va fallback | D-11/Q-03, Q-16 |
| Stale visibility | Behavior | Stale warning/hide policy | ODR-B03 |
| Staff branch scope | Whole-schema (shartli) | Branch-scoped staff kerakmi yoki company-wide | Q-11 |
| Retention legal matrix | Whole-schema (shartli keyinga qoldirish mumkin) | Q-06/Q-10 qiymatlari; schema deletion/anonymization yo'lini saqlashi shart | Q-06, Q-10 |
| Distributor STIR scope | Feature (companies CHECK) | STIR faqat dealer yoki dealer+distributor/all | Q-Identity-05 |
| Subscription/payment activation | Feature (billing) | Manual payment activation policy | D-02 |
| Promotions target/type/quantity/region/transition | Feature (promotions) | P01…P07 ketma-ket javoblar | ODR-P01…P07 |
| Minimum order basis | Feature (offers DTO/storage) | Min-order unit/package yoki base unit | ODR-B01 |
| Import error multiplicity | Feature (import) | `column_name=NULL` uchun user-visible multiplicity | ODR-B02 |

**Owner direct bo'lmagan (schema bloklamaydi):** Q-04 (auth channel), Q-05 (moderation policy — `Q-Identity-08` bilan moslashtirish), Q-07 (ad monetization), Q-08 (plan seed — billing schema uchun alohida, seed keyin), Q-09 (RPO/RTO — ops), Q-12 (public price history — endpoint), Q-14 (notification cadence), Q-15 (ranking — search acceptance, schema maydoni emas).

### 5.2 Architecture clarification talab qiladiganlar

| Precondition | Turi | Nima kerak | Manba |
|---|---|---|---|
| IR-03 — `products` search ustunlari | Whole-schema | `search_vector`, `normalized_name` (yoki faqat `product_translations.normalized_name`) qarori; indekslar mosligi | Gate §5.4; D-05/TD-02 |
| IR-08 — quantity precision va formula | Whole-schema | Base/pack/min-order `NUMERIC(12,3)` yagona qarori; promotion quantity precision va `min_order_qty` unit semantikasi; formula bir xil o'qilishi | Gate §5.4; DATABASE_RULES §2 |
| IR-09 — NULL-distinct unique | Whole-schema/Initial Migration | `search_synonyms`, `product_search_terms`, `import_job_errors` uchun unique key yondashuvi; Prisma 7/SQL replay | Gate §5.4; DATABASE_REVIEW §4.3 |
| IR-12 — promotions schema/API mosligi | Feature | `region_id` (yoki join table), `offer_id` qarori, `promotion_state` mexanizmi | Gate §8; ODR-P01/P04/P05 |
| IR-13 — cross-table/enum guard egasi | Module/behavior | Har bir invariant uchun service/trigger egasi + test case | Gate §5.4 |
| D-07 — lifecycle/freshness representation | Whole-schema (texnik) | `active/archived` va derived freshness ajratilishi; visibility predicate | Register §8.1; D-07 |
| D-05/TD-02 — search projection | Whole-schema | Direct translation query vs projection vs searchable fields; refresh/rebuild yo'li; aniq indekslar | Register §8.1 |
| D-10 API omitted/null/empty behavior | API contract | Bitta hujjatlashtirilgan xatti-harakat (rad etish/default taxmin qilinmaydi) | Register §12 |
| IR-04 / IR-05 | Foundation (DB dan oldin emas, lekin module skeleton) | Ownership va dependency yo'nalishlari yozilishi | Gate §6–7 |
| TD-01 — `user_permissions` writer | Feature/technical | Yozuvchi modul (Q-Identity-06 asosida) hujjatlarda rasmiylashtirilishi | Register §8.2 |

### 5.3 Technical implementation talab qiladiganlar

| Precondition | Nima kerak | Holat (Fakt) |
|---|---|---|
| Identity schema delta (Task 02.44) | 02.43 audit C1–C3, H1–H4, M1–M3, L1 tuzatishlari; `user_roles`, `role_permissions`, `user_permissions`, `otp_codes`, `audit_logs` draftga kiritilishi | Hali bajarilmagan; draft 10 model |
| Prisma config va workflow | `apps/api/prisma.config.ts`, schema/migrations/generated output, `DATABASE_URL`/`SHADOW_DATABASE_URL`, explicit Client generation | TD-10/11 proposed; fayl yo'q, `prisma` package yo'q |
| `prisma validate` va migration replay | Schema validatsiyasi, shadow DB, `migrate diff`, extension/pg_trgm, partial index/CHECK custom SQL replay | Ishlamagan; Prisma 7 Preview predicate/round-trip tekshirilmagan (TD-03) |
| IR-01 runtime verification | Prisma Migrate + reviewed custom SQL chegarasi implementatsiyada tekshirilishi | Hujjat darajasida yozilgan, runtime tasdiq yo'q |
| IR-09 technical mapping | NULL-distinct uchun partial unique/expression index yoki service guard; replay test | Implementatsiya stage |
| IR-13 technical guard + test | Service/trigger guard va test case | Guard egasi aniqlanmagan |
| Initial migration foundation | PostgreSQL 18 dev muhit, extension strategy, seed skriptlar | Compose/shadow DB hujjatda, implementatsiya yo'q |
| Q-08 plan seed (billing uchun) | Free/trial limit qiymatlari tasdiqlansa `plans` seed yozilishi | Q-08 Open; IR-17 seed spetsifikatsiyasi yo'q |
| TD-03/IR-01 gate | Prisma #31144 production safety alohida gate; patch tanlovi | Ochiq; production safety tasdiqlanmagan |

### 5.4 Audit / evidence talab qiladiganlar

| Precondition | Nima kerak | Holat (Fakt) |
|---|---|---|
| IR-02 — noma'lum topilma | Topilma mavzusi, severity'si va bosqichi dalil bilan aniqlanishi; ro'yxatni o'zgartirish vakolati UNDEFINED | Mavzusi repositoryda yo'q; Database Freeze ro'yxatida turadi |
| IR-03/08/09/12/13 closure evidence | Har bir topilma uchun yozilgan qaror/hujjat yangilanishi va tekshirish dalili | Ochiq |
| 02.43 schema audit closure evidence | C1–C3, H1–H4, M1–M3, L1 tuzatilgani va qayta audit natijasi | Open; 02.44 dan keyin |
| Logical schema review | Barcha whole-schema qarorlari yagona schema hujjatida izchil ekani | Hali o'tkazilmagan |
| Migration replay/shadow DB evidence | Toza bazada migration history takrorlanishi, extension va custom SQL | O'lchanmagan |
| Q-06/Q-10 legal evidence | Counsel data-class retention matrix | Counsel input talab qilinadi |
| Q-09 recovery evidence | Backup/restore drill natijasi va tanlangan RPO/RTO | Tayinlanmagan |
| ADR acceptance evidence | Har bir ADR uchun owner qayd etgan status va sana | Barchasi Proposed |

---

## 6. ADR'larning Proposed → Accepted o'tish mezonlari

**Fakt (ADR fayllari, Register §6.0, Gate §3, TD-06):** Statusni faqat Project Owner `Accepted` qila oladi; agent yoki Technical Lead bu statusni o'zgartira olmaydi. ADR acceptance Database Freeze yoki implementation gate'larini avtomatik ochmaydi. TD-06 ADR closure evidence'ni yuritadi, ruxsat bermaydi.

### 6.1 Umumiy mezonlar (barcha ADR'lar uchun)

1. **Qaror to'liqligi:** ADR'dagi barcha ochiq tanlovlar yozilgan yoki ochiq qolganlari uchun aniq owner qarori (accept/defer/reject) bor.
2. **Dependency holati:** ADR bog'liq bo'lgan owner/technical qarorlar yopilgan yoki ochiq dependency aniq qayd etilgan va owner tomonidan qabul qilingan.
3. **Hujjat izchilligi:** ADR qarori `OWNER_DECISION_REGISTER`, `ARCHITECTURE_DECISIONS`, database/backend hujjatlari bilan ziddiyatsiz; `[PROPOSED]` yozuvlar qaysi biri Accepted ekanini ko'rsatadi.
4. **Status yozuvi:** ADR faylida `Status: Accepted` (yoki tegishli holat), sana va qaror qabul qiluvchi (Project Owner) yozilishi; boshqa hujjatlarda ham bir xil holat.
5. **Chegaralar saqlanishi:** ADR'da implementation gate, Database Freeze, migration, production safety gate'lari alohida qolishi yozilgan.
6. **Dalil:** ADR closure yozuvi (register §11 TD-06 yoki alohida log) mavjud; faqat "hujjat tayyor" degan yozuv yetarli emas.

### 6.2 ADR bo'yicha aniq mezonlar (Tavsiya)

| ADR | Accepted uchun nima kerak | Qanday bloklar hozir | Eslatma |
|---|---|---|---|
| **ADR-001 Technology Stack** | Owner-approved (Prisma, Prisma 7.x Stable, Node.js 24 LTS, ODR-A01) saqlanadi; qolgan Technical Lead tanlovlari (NestJS 12, PostgreSQL 18, pnpm 12/Workspace, Vitest/Supertest/Testcontainers/Playwright, Prisma Migrate + reviewed SQL, Docker/Nginx/Ubuntu, Swagger, grammY, GitHub Actions) rasmiy closure yozuvi bilan qabul qilinadi yoki ochiq qoldiriladi; O-2 Sentry, O-3 storage vendor, O-4 delegation hal qilinadi yoki aniq defer qilinadi; exact Node patch va Prisma patch pinlari alohida implementation gate sifatida qayd etiladi | Technical Lead selections closure pending; O-2/O-3/O-4 open; dependency compatibility unverified | ADR-001 acceptance Database Freeze yoki #31144 gate'ini ochmaydi (TD-06). Prisma #31144 alohida production safety gate bo'lib qoladi |
| **ADR-002 Modular Monolith** | IR-04 ownership disposition yozilgan; IR-05 8 cycle yo'nalishlari yozilgan; "module owns its tables", "no circular imports", dependency-cruiser qoidalari qabul qilingan; Companies ↔ CompanyMembers/Branches potensial cycle yopilgan | IR-04 CRITICAL; IR-05 HIGH; MODULES.md va SYSTEM_ARCHITECTURE.md ziddiyati | Acceptance faqat arxitektura qarorini yopadi; module skeleton implementation gate alohida |
| **ADR-003 Database Design** | Model darajasidagi qarorlar (canonical products, company-owned offers, partial unique, measurement model, lifecycle/freshness, append-only history) owner tomonidan tasdiqlanadi; IR-03, IR-08, IR-09 uchun yozilgan yechim yoki aniq deferred precondition bilan bog'lanish; D-09/D-10/D-11 va D-03 owner yozuvlari yoki ochiq dependency qaydi | IR-03, IR-08, IR-09, IR-12 ochiq; D-09/D-10/D-11 Proposed | Gate §3: ADR-003 tasdig'i **va** IR-03/08/09 yopilishi birga talab qilinadi. Acceptance Database Freeze'ni avtomatik ochmaydi |
| **ADR-004 Telegram Mini App** | Owner hozirgi scope qarorini (Mini App optional/deferred, MVP majburiy emas) yozadi; TZ talab qiladigan Telegram contact/notifications MVP scope'da saqlanishi qayd etiladi; Mini App yoqilsa D-06 security shartlari qabul qilinadi; Q-04 `requestContact` alohida owner qarori sifatida ochiq qoladi (agar Mini App deferred bo'lsa bloklamaydi) | Proposed; Q-04 open | MVP bloklovchisi emas; Proposed qolishi mumkin; acceptance Mini App'ni MVP talabiga aylantirmaydi |
| **ADR-005 Search Strategy** | PostgreSQL FTS + `pg_trgm` + normalization yondashuvi owner tomonidan tasdiqlanadi; IR-03/search projection (D-05/TD-02) logical review natijasi bilan bog'lanadi; benchmark (RM-18) search bosqichidan oldin o'lchanishi qayd etiladi | Proposed; IR-03; search fields yo'q | Acceptance benchmark o'lchanganini anglatmaydi; performance gate search bosqichida saqlanadi |

**Muhim fakt:** Hozir hech bir ADR Accepted shartini to'liq bajarmagan. Owner ADR acceptance'ni alohida governance akti sifatida yozishi kerak; bu 29 pending biznes qarorlarning o'rnini bosmaydi.

---

## 7. Optimal ketma-ketlik (dependency bo'yicha)

Register §9 dagi owner sequence va Register §8.1–8.3 precondition'lari asosida. Bu — **Tavsiya**, hujjatdagi sequence'ni aynan takrorlaydi va bir nechta mustaqil tarmoqlarni ko'rsatadi.

### Bosqich 0 — Scope va asosni tasdiqlash (pending qaror emas, lekin kirish sharti)

1. Q-13 MVP'dan tashqarida ekani tasdiqlansin; MVP scope o'zgarishi bo'lsa aniq ro'yxat bilan qayd etilsin (TZ §15).
2. Mini App deferred ekani va Telegram contact/notifications MVP scope'da qolishi tasdiqlansin.
3. Q-Identity-05 uchun distribyutor TZ ma'nosida Dealer kategoriyasi ekani yoki alohida subyekt ekani haqidagi business clarification o'linsin (kichik, ammo Companies STIR CHECK'ni ochadi).

### Bosqich 1 — Offer scope va uniqueness

4. **D-09 / Q-01** — branch pricing scope (hybrid tavsiya).
5. **D-01** — offer cardinality (D-09 javobiga bog'liq).

### Bosqich 2 — Measurement va minimum order

6. **D-03** — price comparison business contract.
7. **ODR-B01** — min-order basis/unit (D-03 vocabulary bilan mustahkamlanadi; alohida javob).
   - Eslatma: D-03 va ODR-B01 bitta uchrashuvda ko'rilishi mumkin, lekin alohida yoziladi.

### Bosqich 3 — Visibility, freshness va fallback

8. **ODR-B03** — stale offer visibility.
9. **D-11 / Q-03 + Q-16** — yagona scenario matrix (visibility + fallback); Q-16 D-11 bilan birga yopiladi.
10. **Q-15** — branch offer business ranking (D-11 va D-03'ga bog'liq).
11. **Q-14** — notification cadence (ODR-B03 bilan bog'liq, lekin mustaqil yopilishi mumkin).

### Bosqich 4 — Promotions (ketma-ket, feature schema uchun)

12. **ODR-P01** → **ODR-P02** → **ODR-P06** → **ODR-P07** → **ODR-P03** (P01 dan keyin P04 bilan parallel bo'lishi mumkin, agar type-specific semantika yo'qligi tasdiqlansa) → **ODR-P04** → **ODR-P05**.

### Bosqich 5 — Currency, billing va company basics

13. **D-10 / Q-02** — UZS-only siyosati (mustaqil; D-03 comparison bilan bog'liq).
14. **D-02** — paid activation policy (Q-08 va D-10 bilan bog'liq).
15. **Q-08** — Free/trial policy va keyingi limit/duration qiymatlari (D-02 bilan bog'liq).
16. **Q-Identity-05** — distributor STIR scope (agar Bosqich 0 da yopilmagan bo'lsa).
17. **Q-11** — staff branch scope (D-09 bilan bog'liq; whole-schema shartli bloklovchi).

### Bosqich 6 — Security, legal, ops va qolgan policy (parallel tarmoqlar)

18. **Q-04** — SMS/Telegram channel (vendor ma'lumoti bilan; Mini App deferred bo'lsa SMS-only tavsiyasi).
19. **Q-05** — moderator/dealer conflict (`Q-Identity-08` approved bilan moslashtirish; legal/security input).
20. **Q-06** — retention/legal matrix (counsel; boshqa legal qarorlarga kirish).
21. **Q-10** — price history retention (Q-06 counsel va D-08 bilan).
22. **Q-12** — public price history visibility (Q-10 va D-08 bilan).
23. **Q-07** — ad monetization (advertising/legal review bilan; mustaqil).
24. **Q-09** — RPO/RTO (ops/platform bilan; mustaqil).
25. **ODR-B02** — import error multiplicity (import feature uchun; kech ham mumkin, lekin import API/UX dan oldin).

### Bosqich 7 — Technical dispositions va ADR closure (owner biznes qarorlaridan keyin/parallel)

26. **D-04, D-05, D-06, D-07, D-08** — Technical Lead/Architect disposition (D-05/D-07 schema precondition'lari; D-06 Mini App deferred bo'lsa security note).
27. **TD-01…TD-11** — technical disposition/evidence (TD-01 writer, TD-02 projection, TD-03 Prisma mapping, TD-04 idempotency, TD-05/TD-07 extension boundary, TD-06 ADR/#31144 gate, TD-08…TD-11 pinlar/config).
28. **IR-04 va IR-05** — ownership/dependency disposition (ADR-002 acceptance oldidan).
29. **ADR-001, ADR-002, ADR-003, ADR-005** acceptance paketlari tayyorlansin; **ADR-004** owner scope qaroriga ko'ra Proposed/deferred yozilsin.
30. **IR-02** evidence aniqlansin; IR-03/08/09/12/13 logical schema review bilan yopilsin; keyin **Task 02.44** identity schema delta va Prisma foundation.

### Parallel bo'lishi mumkin bo'lgan juftliklar (Register §9 asosida)

- D-10 va Q-07.
- Q-09 va Q-14.
- Q-12 va Q-05 (bir-biridan mustaqil, lekin Q-12 Q-10 ga bog'liq).
- D-03 va D-09 (D-09 birinchi tavsiya qilinadi, lekin D-03 matn jihatidan mustaqil).
- ODR-P03 va ODR-P04 — P01 dan keyin, type-specific semantika yo'q bo'lsa.
- D-04…D-08 va TD-01…TD-11 — owner biznes dependency'lari yopilgach parallel.
- Q-06 counsel ishi eng boshida boshlanishi mumkin, qaror keyinroq yopiladi.

### Majburiy ketma-ketliklar (qisqa)

- `D-09 → D-01 → D-11` (D-11 D-01/D-09/D-03/D-10/ODR-B03/Q-15/Q-16 ga bog'liq).
- `ODR-B03 → D-11/Q-16 → Q-15` (Q-16 D-11 bilan bir vaqtda).
- `D-03 → ODR-B01`, `D-03 → Q-15`, `D-03 → ODR-P03`.
- `D-02 ↔ Q-08`, `D-10 → D-02`.
- `Q-06 → Q-10 → Q-12`.
- `ODR-P01 → ODR-P02 → ODR-P06 → ODR-P07 → ODR-P03 → ODR-P04 → ODR-P05` (P03/P04 P01 dan keyin parallel, shartli).
- `Q-10 → Q-12`; `Q-10 → D-08` va `Q-06 → D-08` (texnik mexanizm).
- `Q-11` D-09 ga bog'liq; branch-scope kerak bo'lsa schema qarori oldin.
- `IR-04/IR-05 → ADR-002 acceptance → module skeleton`.
- Owner qarorlari + IR-03/08/09/12/13 → Database Freeze → Initial Migration.

---

## 8. Qarorlar paketlari

Quyidagi paketlar bir owner uchrashuvida birgalikda ko'rilishi mumkin. Paket ichidagi tartib muhim bo'lgan joylarda ko'rsatilgan. Har bir qaror alohida `Owner answer` sifatida §10 logga yoziladi. Bu — **Tavsiya**.

| Paket | Qarorlar | Bog'liqlik / izoh | Taxminiy davomiylik |
|---|---|---|---|
| **P0 — Scope gate** | Q-13 tasdig'i, Mini App deferred tasdig'i, Q-Identity-05 uchun distribyutor ta'rifi | Pending qaror emas; barcha keyingi paketlarga kirish | Qisqa |
| **P1 — Offer scope & uniqueness** | D-09/Q-01 → D-01 | D-01 D-09 javobiga tayanadi; bir uchrashuvda ketma-ket | 1 sessiya |
| **P2 — Unit & min order** | D-03, ODR-B01 | Alohida yoziladi, bir sessiyada; D-03 comparison semantikasi | 1 sessiya |
| **P3 — Visibility & resolution** | ODR-B03 → D-11/Q-03 + Q-16 → Q-15; Q-14 ixtiyoriy | D-11/Q-16 bitta matrix; Q-15 D-11/D-03 dan keyin | 1–2 sessiya |
| **P4 — Promotions** | P01 → P02 → P06 → P07 → P03 → P04 → P05 | Ketma-ket; P03/P04 P01 dan keyin parallel shartli | 1–2 sessiya |
| **P5 — Commercial & company basics** | D-10/Q-02, D-02, Q-08, Q-Identity-05, Q-11 | D-10 va D-02/Q-08 bir sessiyada; Q-Identity-05 kichik; Q-11 offer scope bilan bog'liq | 1 sessiya |
| **P6 — Legal/security/ops policies** | Q-04, Q-05, Q-06, Q-07, Q-09, Q-10, Q-12, ODR-B02 | Parallel tarmoqlar; Q-06/Q-10 counsel input talab qiladi; Q-05 Q-Identity-08 bilan moslashtiriladi; Q-12 Q-10 dan keyin | Bir necha sessiya |
| **P7 — Technical closure** | IR-04, IR-05, D-04…D-08, TD-01…TD-11, IR-02 evidence | Owner biznes qarori emas; Technical Lead/Architect yozadi; ADR acceptance paketiga tayyorlaydi | Alohida ish oqimi |
| **P8 — ADR acceptance** | ADR-001…ADR-005 owner acceptance/closure | P7 va zarur owner qarorlaridan keyin; statusni faqat owner o'zgartiradi | Governance akti |

**Birlashtirish mumkin bo'lgan paketlar:** P1+P2+P3 bitta "offer/price core" sessiyasida ketma-ket ko'rilishi mumkin (lekin javoblar alohida). P4 o'z sessiyasida ketma-ket. P5 bir sessiyada. P6 parallel. P1 va P5 ni ham bitta sessiyada ko'rish mumkin, chunki ular o'zaro bog'liq (D-09/D-11 va Q-11).

**Ajratilishi shart bo'lganlar:** P4 ichida P01 birinchi javob bo'lishi shart; P5 ichida D-10 va D-02 alohida; Q-06/Q-10 counsel javobisiz yozilmasligi kerak; ADR acceptance owner tomonidan alohida akt sifatida.

---

## 9. Qarorlar dependency grafigi

### 9.1 Mermaid (Tavsiya — hujjatlardagi dependency'lardan tuzilgan)

```mermaid
flowchart TD
  SCOPE[Scope gate: Q-13, Mini App deferred] --> D09
  D09[D-09 / Q-01 branch scope] --> D01[D-01 offer uniqueness]
  D09 --> D11
  D09 --> Q11[Q-11 staff branch scope]
  D03[D-03 measurement/comparison] --> ODRB01[ODR-B01 min order]
  D03 --> D11
  D03 --> Q15[Q-15 branch ranking]
  D03 --> P03[ODR-P03 promotion quantity]
  D03 --> D10
  D10[D-10 / Q-02 currency] --> D02[D-02 activation]
  D10 --> D11
  Q08[Q-08 Free/trial] --> D02
  D02 --> D11
  D01 --> D11[D-11 / Q-03 + Q-16 resolution]
  ODRB03[ODR-B03 stale visibility] --> D11
  Q16[Q-16 out-of-stock] <--> D11
  Q15 --> D11
  D11 --> Q14[Q-14 notification cadence]
  ODRB03 --> Q14
  P01[ODR-P01 target] --> P02[ODR-P02 new_product]
  P01 --> P03
  P01 --> P04[ODR-P04 region scope]
  P01 --> P06[ODR-P06 price types]
  P02 --> P06
  P02 --> P07[ODR-P07 active offer]
  P06 --> P05[ODR-P05 transition matrix]
  P07 --> P05
  P03 --> P06
  P04 --> D11
  Q06[Q-06 legal retention] --> Q10[Q-10 price history retention]
  Q10 --> Q12[Q-12 public history]
  Q06 --> D08[D-08 deletion mechanics]
  Q10 --> D08
  D08 --> Q10
  Q05[Q-05 moderator conflict] -.moslashtirish.-> QI08[Q-Identity-08 approved]
  QI05[Q-Identity-05 distributor STIR] --> QI05T[companies STIR CHECK]
  Q11 --> QI06[Q-Identity-06 approved]
  IR04[IR-04 ownership] --> ADR002[ADR-002 acceptance]
  IR05[IR-05 dependency directions] --> ADR002
  D05[D-05 search architecture] --> IR03[IR-03 search fields]
  D07[D-07 lifecycle/freshness] --> D11
  IR02[IR-02 evidence gap] --> DBFREEZE[Database Freeze]
  IR03 --> DBFREEZE
  IR08[IR-08 quantity precision] --> DBFREEZE
  IR09[IR-09 NULL unique] --> DBFREEZE
  IR12[IR-12 promotions schema] --> DBFREEZE
  IR13[IR-13 guard owner] --> DBFREEZE
  D01 --> DBFREEZE
  D03 --> DBFREEZE
  D09 --> DBFREEZE
  D10 --> DBFREEZE
  D11 --> DBFREEZE
  ADR001[ADR-001 acceptance] --> ARCHFREEZE[Architecture Freeze]
  ADR002 --> ARCHFREEZE
  ADR003[ADR-003 acceptance] --> ARCHFREEZE
  ADR005[ADR-005 acceptance] --> ARCHFREEZE
  DBFREEZE --> MIGRATION[Initial Migration]
```

### 9.2 Matn ko'rinishidagi asosiy zanjirlar

1. `D-09 → D-01 → D-11/Q-16 → Q-15` (offer modeli va resolver).
2. `D-03 → ODR-B01`; `D-03 → ODR-P03`; `D-03 → Q-15` (o'lchov semantikasi).
3. `ODR-B03 → D-11/Q-16 → Q-15`; `ODR-B03 → Q-14`.
4. `P01 → P02 → P06 → P07 → P03/P04 → P05` (promotions).
5. `D-10 → D-02`; `Q-08 → D-02` (billing/currency).
6. `Q-06 → Q-10 → Q-12`; `Q-06/Q-10 → D-08` (retention va deletion).
7. `Q-11 → CompanyMembers/authorization`; `Q-Identity-05 → companies STIR CHECK`.
8. `IR-04 + IR-05 → ADR-002 acceptance → Backend Foundation module skeleton`.
9. `IR-02/03/08/09/12/13 + owner qarorlari → Database Freeze → Initial Migration`.
10. `ADR-001…005 acceptance → Architecture Freeze`.

**Dependency grafigi bo'yicha faktik cheklov:** D-11 bir nechta tarmoqlarning birlashish nuqtasi (fan-in) — D-09, D-01, D-03, D-10, ODR-B03, Q-15, Q-16. Shuning uchun D-11 ni erta yopishga urinish uning kirish qarorlarisiz mumkin emas; eng samarali yo'l — P1, P2, P3 ni ketma-ket yopish.

---

## 10. Owner tomonidan tasdiqlanishi kerak bo'lgan masalalar

### 10.1 Pending 29 owner qarorlari (asosiy ro'yxat)

- **Offer/pricing:** D-09/Q-01, D-01, D-03, D-10/Q-02, D-11/Q-03, Q-15, Q-16, ODR-B01, ODR-B03.
- **Billing:** D-02, Q-08.
- **Promotions:** ODR-P01…P07.
- **Company/identity:** Q-Identity-05 (distribyutor scope), Q-11.
- **Security/legal/ops/features:** Q-04, Q-05, Q-06, Q-07, Q-09, Q-10, Q-12, Q-14, ODR-B02.

### 10.2 Pending qarorlardan tashqari owner tasdig'i talab qiladigan governance masalalari

| Masala | Nima uchun owner | Manba |
|---|---|---|
| ADR-001 closure / Accepted status | Statusni faqat owner o'zgartira oladi; Technical Lead selections closure | ADR-001; Gate §14 |
| ADR-002 Accepted status | IR-04/IR-05 dispositiondan keyin owner tasdig'i | ADR-002; Gate §3 |
| ADR-003 Accepted status | Model tasdig'i + IR-03/08/09 yopilishi | ADR-003; Gate §3 |
| ADR-005 Accepted status | Search yondashuvi tasdig'i | ADR-005 |
| ADR-004 scope qarori | Mini App optional/deferred saqlanishi yoki scope o'zgarishi | ADR-004 |
| O-2 Sentry tanlovi | Register §2: open owner decision | Register §2; ADR-001 |
| O-3 storage vendor | Register §2: open owner decision | Register §2; ADR-001 |
| O-4 Technical Lead delegation | Register §2: open owner decision | Register §2; ADR-001 |
| MVP scope / pilot sanasi | Readiness report §6: pilot sanasi qayta rejalashtirilishi yoki scope toraytirilishi owner qarori | Readiness report §6 |
| Q-13 scope qarori | MVP'dan tashqarida ekani tasdig'i | Register §7; TZ §15 |

### 10.3 Owner tasdig'i talab qilmaydigan (technical) masalalar

D-04…D-08 va TD-01…TD-11 — Technical Lead/Architect disposition, owner biznes qarori emas. Ammo:
- Ularning natijasi biznes talabini o'zgartiradigan bo'lsa, escalation kerak (Register §6).
- ADR status acceptance baribir owner tomonidan yoziladi.
- Prisma #31144 production safety gate (TD-06) alohida gate bo'lib qoladi va owner/Technical Lead tomonidan qabul qilingan xavfsizlik dalilini talab qiladi.

### 10.4 Owner xat qabul qilishi mumkin bo'lgan yopilish dalili

Har bir pending qaror uchun Register §10 jadvalida:
- `Owner answer` — tanlangan variant va qisqa natija.
- `Status` — `Approved` yoki `Deferred` (agar owner ataylab keyinga qoldirsa).
- `Approval date` — sana.
- `Notes` — shart/variant chegarasi.

**Fakt:** §10 log hozir 27 qator va barchasi bo'sh. Q-16 alohida qator emas, `D-11 / Q-03 / Q-16` qatorida yuritiladi. `ODR-A01`, `ODR-E`, `ODR-R`, `Q-Identity` qarorlari pretsedent bo'yicha §10 logda alohida qator olmaydi (Register §10).

---

## 11. Keyingi 3 ta eng muhim task

1. **Owner qarorlari sessiyasi — Paket P1 + P2 + P3 (offer/price yadrosi):** D-09/Q-01 → D-01, D-03 + ODR-B01, ODR-B03 → D-11/Q-03 + Q-16 → Q-15, shuningdek Q-11 va Q-Identity-05 uchun business clarification. Har bir javob Register §10 logga yozilsin. Bu Database Freeze'ning asosiy whole-schema blokerlarini ochadi.
2. **Promotions va billing owner paketi — P4 + P5:** ODR-P01…P07 ketma-ketligi handa D-10/Q-02, D-02, Q-08. Bu MVP feature schema blokerlarini (promotions, billing) yopadi. Q-06/Q-10 uchun counsel ishi parallel boshlansin.
3. **Technical closure paketi — P7:** IR-04 ownership disposition (3-bo'lim taklifi asosida) va IR-05 8 cycle yo'nalishlari (4-bo'lim asosida) MODULES/SYSTEM_ARCHITECTURE hujjatlarida rasmiylashtirilsin; IR-02 evidence gap aniqlansin; IR-03/IR-08/IR-09/IR-12/IR-13 logical schema review tayyorlansin; shundan keyin ADR-001/002/003/005 acceptance paketlari va Task 02.44 (Identity schema delta + Prisma foundation) boshlansin.

---

## 12. Cheklovlar va ochiq dalil bo'shliqlari

1. **READ-ONLY:** Bu ishda source code, schema, migration, manifest, lockfile va mavjud hujjatlar o'zgartirilmadi; faqat shu yangi hujjat yaratildi.
2. **Tasdiqlanmagan taxminlar:** Prisma 7 partial index/CHECK round-trip, shadow DB replay, benchmark va runtime xatti-harakati tekshirilmagan (TD-03, TD-06, IR-01). Bu hujjatda ular fakt sifatida ko'rsatilmadi.
3. **IR-02:** Mavzusi, severity'si va bosqichi repositoryda yo'q. Bu hujjat uni taxmin qilmadi; evidence aniqlash alohida ish.
4. **Q-05 va Q-16 takroriyligi:** Q-05 `Q-Identity-08` approved qoidasi bilan qisman qoplanadi, lekin status o'zgartirilmadi. Q-16 alohida pending ID bo'lib, D-11 matrix bilan birga yopiladi.
5. **Legal input:** Q-06 va Q-10 bo'yicha counsel input talab qilinadi; bu hujjatda hech qanday retention muddati tasdiqlanmadi.
6. **Owner log:** Register §10 hozircha bo'sh. Bu reja qarorlarni yopmaydi — faqat ularni tayyorlaydi.
7. **Hujjat izchilligi:** `AI_CONTEXT.md`/`README.md` "kod yo'q" kabi eskirgan jumlalar bu ish doirasida tuzatilmadi (Readiness report §2 da qayd etilgan).
