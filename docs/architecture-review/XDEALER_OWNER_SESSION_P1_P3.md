# XDealer — Birinchi Project Owner Decision Session: P1, P2 va P3

- **Hujjat maqsadi:** birinchi Owner Decision Session uchun P1, P2 va P3 paketlaridagi 9 ta qarorni bittalab muhokama qilishga tayyorlash.
- **Sana:** 2026-12-16
- **Rejim:** READ-ONLY audit. Bu hujjat hech qanday qarorni tasdiqlamaydi va statusni o‘zgartirmaydi.
- **Manbalar:** `OWNER_DECISION_REGISTER.md` (keyingi o‘rinlarda **Register**), `ARCHITECTURE_DECISIONS.md` (**AD**), `OPEN_QUESTIONS.md` (**OQ**), `IMPLEMENTATION_READINESS_GATE.md` (**Gate**), `DATABASE_RULES.md` (**DB Rules**), `BUSINESS_LOGIC.md` (**BL**), `DATA_DICTIONARY.md` (**DD**), `DEALER_ENDPOINTS.md`, `PRODUCT_ENDPOINTS.md`, `API_CONVENTIONS.md`, `FUNCTIONAL_REQUIREMENTS.md` (**FR**), `BUSINESS_REQUIREMENTS.md` (**BR**), `XDEALER_MVP_READINESS_REPORT.md` va `XDEALER_OWNER_DECISIONS_CLOSURE_PLAN.md`.
- **Statuslar:** barcha 9 kartaning joriy holati o‘zgarishsiz qoldirilgan. Quyida **Fakt**, **Taxmin** va **Tavsiya** alohida belgilangan.
- **Muhim cheklov:** hujjatlarda javobi yo‘q biznes talablari to‘ldirilmagan. Ularning har biri “ochiq biznes savol” sifatida ko‘rsatilgan.

---

## 0. Qisqa xulosa

| Paket | ID | Joriy status (Fakt) | Hujjatdagi tavsiya (Tavsiya, tasdiq emas) | Asosiy bloklashi |
|---|---|---|---|---|
| P1 | **D-09 / Q-01** | Proposed; Q-01 Open | Variant C — hybrid: company-wide + ixtiyoriy branch override | DB Freeze, Offers, Branches (IR-07) |
| P1 | **D-01** | Proposed | Bir company/product/scope uchun bitta offer | DB Freeze, offers uniqueness |
| P2 | **D-03** | Proposed | Dimension + base unit + base/pack quantity; read-time normalize | DB Freeze, IR-08/IR-06, Catalog/Offers/Search |
| P2 | **ODR-B01** | Unresolved | Owner ma’noni tanlaydi; Technical Lead keyin storage/validation belgilaydi | IR-08, offers DTO/import/min-order filter |
| P3 | **ODR-B03** | Unresolved | Stale offerni warning bilan ko‘rsatish (TZ ruxsat beradi) | D-11 eligibility/fallback, search UX |
| P3 | **D-11 / Q-03** | Proposed; Q-03 Open | Eligible branch birinchi, keyin scope-limited company-wide fallback | DB Freeze verdict (D-11), resolver/search |
| P3 | **Q-16** | Open | Out-of-stock label bilan ko‘rsatish, fallback yo‘q | D-11 bilan birga, search visibility/count |
| P3 | **Q-15** | Open | Eng past normalized price; keyin latest timestamp, keyin offer ID | Search ranking, resolver testlari |
| P3 | **Q-14** | Open | Threshold kesilganda bir marta yuborish | Notification job/UX, DB Freeze emas |

**Sessiya verdikti (Fakt):** bu 9 qarorning hech biri hozir tasdiqlangan emas. P1–P3 bo‘yicha owner javoblari Register §10 logiga alohida yozilishi kerak; `D-11 / Q-03 / Q-16` uchun bitta qator mavjud.

---

## 1. Paketlar va tavsiya etilgan muhokama tartibi

| Qadam | Paket | Qaror | Nega shu tartibda |
|---|---|---|---|
| 1 | P1 | D-09 / Q-01 | Offer scope’i (company-wide/branch/hybrid) boshqa offer qoidalarining asosi. |
| 2 | P1 | D-01 | Uniqueness qoidasi D-09 scope javobiga bog‘liq. |
| 3 | P2 | D-03 | O‘lchov va solishtirish tushunchasi minimum-order birligi uchun unit vocabulary beradi. |
| 4 | P2 | ODR-B01 | Minimum-order ma’nosi D-03 birlik lug‘atiga tayanadi, lekin undan mustaqil savol. |
| 5 | P3 | ODR-B03 | Stale ko‘rinishi D-11 eligibility/fallback va Q-14 uchun kirish siyosati. |
| 6 | P3 | D-11 / Q-03 + Q-16 | Bitta scenario matrix sifatida birga yopiladi. |
| 7 | P3 | Q-15 | Branch-vs-branch tanlovi D-11 resolver va D-03 normalized price’ga tayanadi. |
| 8 | P3 | Q-14 | ODR-B03 bilan bog‘liq, lekin alohida va mustaqil yopilishi mumkin. |

**Ketma-ketlik tekshiruvi (Fakt):** Register §9 dagi tartib `D-09 → D-01 → D-03 → ODR-B01 → ODR-B03 → D-11/Q-16 → Q-15`; `Q-14` mustaqil. Bu sessiya paketlari shu tartibga mos. Batafsil tekshiruv §11 da.

---

## 2. P1 — Offer scope va uniqueness

### 2.1 D-09 / Q-01 — Branch-level pricing scope

#### 1. Original savol va manba

- **ID:** D-09 (Recommendation) / Q-01 (Open Question).
- **Register savoli:** “diler company-wide price, branch price, yoki ikkalasini ham ishlata oladimi?”
- **Manbalar:** Register §D-09/Q-01; AD §D-09; OQ §Q-01; DB Rules §10, §13.1; DD `dealer_offers`, `company_branches`; TZ §§5.4, 14.4; FR-015, FR-032; Gate IR-07.
- **Owner approval question (Register):** “MVP’da company-wide offer har doim mumkin bo‘lib, branch-specific offer faqat ixtiyoriy narx override sifatida ishlatiladimi?”

#### 2. Mavjud hujjatlardagi faktlar

- TZ §14.4 distribyutorga bir nechta filial va “zarur bo‘lsa” branch-linked price imkonini beradi; bu ruxsat, majburiyat emas `[FROM_TZ §14.4]`.
- FR-015: kompaniya bir nechta filialga ega bo‘lishi mumkin; har filialning o‘z manzili va hududlari bor.
- FR-032: dealer `(product, scope)` uchun bitta offer yaratadi — company-wide yoki branch.
- DD `dealer_offers.branch_id` nullable; `NULL` = company-wide offer. `company_id` — offer egaligi.
- DB Rules §13.1 va DD: ikkita partial unique index **specified, not implemented**:
  - `(company_id, product_id) WHERE branch_id IS NULL AND status <> 'archived'`;
  - `(branch_id, product_id) WHERE branch_id IS NOT NULL AND status <> 'archived'`.
- Composite FK `(branch_id, company_id) → company_branches(id, company_id)` cross-company branch’ni bloklaydi (specified, not implemented).
- D-09 tavsiyasi Variant C: company-wide default, branch offer ixtiyoriy override; branch `offer_regions` bo‘yicha amal qiladi, filialning fizik joylashuvi emas.
- Gate IR-07 (HIGH): branch CRUD API (`GET/POST/PATCH /dealer/branches`) hujjatlarda yo‘q. D-09 Variant C tanlansa, IR-07 yopilmasa branch offer amalda yaratilmaydi.

#### 3. Hal qilinmagan biznes savollari

- TZ §14.4 dagi “zarur bo‘lsa” barcha dealerlar uchun ixtiyoriymi yoki distribyutor segmenti uchun majburiymi? (AD `[ASSUMPTION]`: ixtiyoriy.)
- Branch pricing MVP pilotida birinchi kunda kerakmi yoki capability sifatida schema’da saqlanib, UI keyinroq ochiladimi? Hujjatlarda bu scope qarori yo‘q.
- Branch offer qaysi hududlarda amal qiladi: faqat `offer_regions`mi yoki filialning `region_id/district_id` ham cheklovmi? Hujjat `offer_regions`ni authority deb belgilagan (AD `[ASSUMPTION]`), owner tasdig‘i yo‘q.
- Bir joyli dealer uchun branch yaratmaslik standart oqimmi? Hujjat shuni tavsiya qiladi, owner tasdig‘i yo‘q.

#### 4. Variantlar taqqoslanishi

| Mezon | A — company-wide only | B — branch mandatory | C — hybrid (company-wide + ixtiyoriy branch) |
|---|---|---|---|
| Biznes natija | Bir kompaniya uchun bitta narx; branch narxi yo‘q | Har filial alohida narx; har dealer filial yaratishi shart | Company-wide standart; branch faqat farq bo‘lsa |
| TZ §14.4 mosligi | Ruxsat berilgan capability olib tashlanadi | Ruxsatni majburiyatga aylantiradi | Ruxsatni saqlaydi, majbur qilmaydi |
| DB sxema | Bitta partial unique index, `branch_id` ishlatilmaydi | `branch_id NOT NULL`, har offerda filial | Ikkita partial unique + composite FK (hozirgi draftda bor) |
| Backend/API | Eng sodda; branch selector yo‘q | Har yozuvda branch tekshiruvi va branch maydoni | Ixtiyoriy `branchId`; D-11 resolver kerak |
| Import/UI | Branch ustuni yo‘q | Importda branch shart | Branch ustuni ixtiyoriy; selector default “all branches” |
| Search | Precedence kerak emas | Branch’larni company’ga yig‘ish kerak | D-11 bo‘yicha bitta resolved offer |

*Manba: AD §D-09 “Available options”.*

#### 5. Tavsiya etilgan variant va sabablari

**Tavsiya: Variant C — hybrid.** Sabablar:

- TZ §14.4 bergan capability’ni saqlaydi va uni barcha dealer uchun onboarding shartiga aylantirmaydi.
- Bir joyli dealer branch yaratmasdan ishlaydi; distribyutor keyin branch narxini migration’siz qo‘shadi.
- DB shakli Variant B bilan bir xil; C tanlansa ham dealer amalda B kabi ishlashi mumkin.
- Hozirgi `dealer_offers` drafti allaqachon `branch_id` nullable va ikki partial index’ni nazarda tutadi.

Bu — Register va AD’dagi Technical Lead tavsiyasining takrori, tasdiq emas.

#### 6. Qabul qilinmasa yuzaga keladigan xavflar

- **Texnik:** branch pricing scope’i noaniq qolsa, `branch_id`, partial unique indexlar, composite FK, D-11 resolver va import shape’ni final qilib bo‘lmaydi; Database Freeze bloklanadi.
- **API:** `POST /dealer/offers` dagi `branchId` semantikasi va `OFFER_DUPLICATE` qoidasi noaniq qoladi.
- **Biznes:** A tanlansa TZ §14.4 capability yo‘qoladi va kelajakda distributor uchun schema/API o‘zgaradi; B tanlansa bir joyli dealerlar ortiqcha filial yaratishga majbur bo‘ladi.
- **IR-07:** C tanlanib, IR-07 yopilmasa branch offer yaratishning API yo‘li bo‘lmaydi.

#### 7. Bog‘liq qarorlar

- **Oldin:** yo‘q (P1 ning birinchi qarori).
- **Keyin:** D-01 (uniqueness shu scope’ga tayanadi); D-11 (resolution va fallback); Q-11 (branch-scoped staff, agar branch scope kerak bo‘lsa); IR-07 (branch CRUD API).
- **Bilvosita:** ODR-B01 va import shape; Q-15 (branch-vs-branch).

#### 8. Prisma schema va API contract’ga ta’siri

- **Prisma:** hozirgi `apps/api/prisma/schema.prisma` faqat 10 ta Identity/Tenancy modelini saqlaydi; `dealer_offers` hali draftda yo‘q. Kelajakda `DealerOffer` modelida `branchId` nullable, `companyId` owner FK va composite relation kerak bo‘ladi. Ikki partial unique index PSL’da to‘liq ifodalanmasligi mumkin; Prisma 7 va custom SQL replay tekshirilmagan (TD-03).
- **API:** `POST /dealer/offers` ixtiyoriy `branchId` qabul qiladi; `null`/yo‘q = company-wide. Response company-wide uchun branch uydirmaydi. `GET /products/:id/offers` va search resolved offerning `scope` (`company`/`branch`) va `branchId` maydonlarini qaytarishi kerak (D-11 bilan birga).
- **Error contract:** bir xil scope/product uchun ikkinchi active offer HTTP `409` `OFFER_DUPLICATE` bilan rad etiladi (`docs/backend/ERROR_HANDLING.md` §2 va §3; ODR-E01 409 approved). Bu status allaqachon hujjatlarda belgilangan.

#### 9. Owner javob berishi kerak bo‘lgan aniq savol

> “MVP’da company-wide offer har doim mumkin bo‘lib, branch-specific offer faqat ixtiyoriy narx override sifatida ishlatiladimi? Agar yo‘q bo‘lsa, qaysi dealer segmenti uchun branch pricing majburiy bo‘ladi?”

Qo‘shimcha aniqlashtirish (agar C tanlansa): “Branch offer faqat `offer_regions` bo‘yicha amal qiladimi yoki filialning o‘z hududi ham qo‘shimcha cheklov bo‘ladimi?”

#### 10. Qaror qabul qilingandan keyin acceptance criteria

1. D-09/Q-01 javobi Register §10 logiga sana va aniq variant nomi bilan yozilgan; AD §D-09 va OQ §Q-01 statuslari owner tomonidan yangilangan (bu hujjat o‘zi o‘zgartirmaydi).
2. Variant C bo‘lsa:
   - filiali yo‘q dealer company-wide offer yarata oladi va u o‘z `offer_regions`ida qidiruvda ko‘rinadi;
   - ikki filiali dealer bitta company-wide va ikki xil branch offerni bir mahsulotga yarata oladi;
   - ikkinchi company-wide offer va bir branch+product uchun ikkinchi offer `OFFER_DUPLICATE` bilan rad etiladi;
   - boshqa kompaniyaning branch’iga murojaat API 4xx va DB composite FK bilan rad etiladi;
   - company-wide offerda `branch_id IS NULL`; API response branch uydirmaydi.
3. Variant B bo‘lsa: branch majburiyligi, import/API validatsiyasi va yangi unique index talabi alohida hujjatlashtiriladi; IR-07 shartga aylanadi.
4. Variant A bo‘lsa: `branch_id` va branch-specific unique index olib tashlanadi; IR-07 shart emasligi yoziladi; D-11 branch qismi qayta yoziladi.
5. IR-07 holati D-09 javobiga muvofiq yangilanadi: C/B uchun branch CRUD kontrakti talab; A uchun talab emas.

---

### 2.2 D-01 — Offer uniqueness qoidasi

#### 1. Original savol va manba

- **ID:** D-01.
- **Register savoli:** “bitta kompaniya/product/scope uchun nechta amaldagi offer bo‘lishi mumkin?”
- **Manbalar:** Register §D-01; AD §D-01; DB Rules §13.1; DB Design §3 `dealer_offers`; DD `dealer_offers`; TZ §§5.4, 14.4; FR-032; AR-01, AR-02.
- **Owner approval question (Register):** “Bir company/product uchun har bir tanlangan scope’da bitta amaldagi offer bo‘lsinmi, yoki selling unit/package bo‘yicha bir necha offerga ruxsat berilsinmi?”

#### 2. Mavjud hujjatlardagi faktlar

- Hujjatdagi qoida: bitta active company-wide offer/company/product va bitta active offer/branch/product.
- `selling_unit` (avvalgi `price_type`) uniqueness key’iga kiritilmagan: bitta scope/product uchun bitta narx.
- Partial unique indexlar **Specified, not implemented**; Prisma 7 ifodalash va SQL replay tekshirilmagan.
- Archived offerlar partial predicate’dan tashqarida: arxivdan keyin o‘sha scope/product uchun yangi offer yaratish mumkin.
- FR-032 aynan “one offer per (product, scope)”ni MVP talabi deb yozadi.
- AD §D-01 Option 4 (bir nechta `price_type` bo‘yicha offer) rad etilgan: bir dealer ikki marta sanalishi, eng past narx noaniqligi va ziddiyatli narxlar xavfi.
- `price_type` `selling_unit`ga o‘zgartirilgan va keydan chiqarilgan; bir dealer bir mahsulotni bir vaqtda piece ham box sifatida ikki offer qilib bera olmaydi. Bu D-03 `pack_quantity` bilan bir selling unit doirasida ifodalanadi.

#### 3. Hal qilinmagan biznes savollari

- Dealer bir mahsulotni bir vaqtda turli qadoqda (masalan, dona va quti) alohida offer sifatida sotishi business uchun kerakmi? Hujjat “MVP’da yo‘q” deb tavsiya qiladi, owner tasdig‘i yo‘q.
- Turli `selling_unit`dagi bitta offerni keyingi bosqichda `offer_price_tiers` bilan kengaytirish qabul qilinadimi? Hujjat bu kelajakdagi additive migration deb yozadi, owner qarori emas.
- Qaysi holat “amaldagi” hisoblanadi: `status <> 'archived'`mi yoki faqat `status = 'active'`mi? Hozirgi predicate `status <> 'archived'`; freshest/expired holat uniqueness’ga kirmaydi (Fakt). Owner biznes istagi alohida savol emas, lekin tasdiqda aynan shu predicate yozilishi kerak.

#### 4. Variantlar taqqoslanishi

| Mezon | 1 — bir scope/product uchun bitta offer (tavsiya) | 2 — selling unit/package bo‘yicha bir nechta offer | 3 — bitta offer + alohida narx pog‘onalari modeli |
|---|---|---|---|
| Biznes mosligi | FR-032 va “one dealer one price” tamoyiliga mos | Bir mahsulot uchun dona/quti narxini alohida ko‘rsatadi | Bir offer ostida bir nechta qadoq narxi; murakkabroq |
| Store ko‘rinishi | Bir dealer bir marta, bitta resolved narx | Bir dealer bir necha offer bilan chiqishi mumkin; count/precedence qiyinlashadi | Resolver tier tanlashi kerak; hozir MVP scope’dan tashqarida |
| DB murakkabligi | Ikki partial unique index (specified) | Key scope/product/unit bo‘yicha unique; D-11 qayta yoziladi | Yangi jadval, FK, CRUD, import |
| Import/CRUD | Duplicate aniqlash sodda | Har unit uchun duplicate qoidasi | Tier boshqaruvi qo‘shiladi |
| MVP uchun xavf | Qadoq bo‘yicha alohida offer kerak bo‘lsa, keyin additive migration | Hozir D-11, count va import kontrakti qayta yoziladi | MVP’da ortiqcha murakkablik |

*Manba: Register §D-01 “Options”; AD §D-01.*

#### 5. Tavsiya etilgan variant va sabablari

**Tavsiya: 1-variant — bir company/product/scope uchun bitta offer.** Sabablar:

- FR-032 talabiga bevosita mos; store’da “bir dealer — bir narx” va dealer count aniq.
- Partial unique indexlar duplicate’ni DB darajasida to‘sadi; import duplicate handling sodda.
- Turli qadoq ehtiyoji hozircha D-03 `selling_unit` + `pack_quantity` bilan bitta offer ichida ifodalanadi.
- Kelajakda haqiqiy price-tier ehtiyoji tug‘ilsa, additive `offer_price_tiers` migratsiyasi mumkin.

#### 6. Qabul qilinmasa yuzaga keladigan xavflar

- **Texnik:** uniqueness predicate yakunlanmasa, partial unique indexlar va import duplicate rule muzlatilmaydi; concurrent write’da ikki active offer paydo bo‘lishi mumkin.
- **Biznes:** dealer bir mahsulotni ikki qadoqda sota olmasligi savdoni cheklashi mumkin; aksincha, multi-offer tanlansa store bir dealerning qaysi narxini ko‘rishi noaniq bo‘ladi.
- **Resolver:** D-11 “one offer per scope”ga tayanadi; ko‘p offer ruxsat etilsa resolver, count va lowestPrice qayta yoziladi.
- **Muvofiqlik:** FR-032 bilan ziddiyat yuzaga keladi.

#### 7. Bog‘liq qarorlar

- **Oldin:** D-09 (scope tanlanishi shart).
- **Keyin:** D-11 (resolution/fallback); D-03 (o‘lchov va `pack_quantity`); ODR-B01 (min-order birligi); import duplicate handling.
- **Parallel:** D-03 matn jihatidan mustaqil, lekin bir xil offer schema’siga ta’sir qiladi.

#### 8. Prisma schema va API contract’ga ta’siri

- **Prisma:** `DealerOffer` modeli (hozirgi draftda yo‘q) `companyId`, optional `branchId`, `productId`, `status` va `sellingUnit` maydonlarini oladi, lekin `sellingUnit` key’ga kirmaydi. Ikki partial unique index (`WHERE branch_id IS NULL` / `IS NOT NULL` va `status <> 'archived'`) uchun custom SQL migratsiya talab qilinishi mumkin; bu TD-03 bo‘yicha tekshirilishi kerak. `branchId+companyId` composite FK ham kerak.
- **API:** `POST /dealer/offers` duplicate holatda HTTP `409` `OFFER_DUPLICATE` qaytaradi; `PATCH` mavjud offerni yangilaydi, yangi offer yaratmaydi; `DELETE` archive qiladi va keyin o‘sha scope’da yangi offer yaratishga yo‘l ochadi. Import preview duplicate’ni confirm oldidan ko‘rsatishi kerak.
- **Response:** bir company/product/scope uchun bitta active/resolved offer; archived offer public response’da ko‘rinmaydi.

#### 9. Owner javob berishi kerak bo‘lgan aniq savol

> “Bir company/product uchun har bir tanlangan scope’da (company-wide yoki branch) faqat bitta arxivlanmagan offer bo‘lsinmi, yoki selling unit/package bo‘yicha bir nechta offerga ruxsat berilsinmi?”

#### 10. Qaror qabul qilingandan keyin acceptance criteria

1. Owner javobi Register §10 logiga yozilgan; D-01 statusi owner tomonidan yangilangan.
2. Tanlangan variant uchun uniqueness predicate aniq hujjatlashtirilgan (`scope`, `status` sharti va NULL semantikasi bilan).
3. Bir xil scope/product uchun ikkinchi arxivlanmagan offer DB constraint va API’da rad etiladi (`OFFER_DUPLICATE`).
4. Turli scope (company-wide va branch, yoki ikki branch) uchun offerlar muvaffaqiyatli yaratiladi.
5. Archived offer yangi offer yaratishni bloklamaydi; archived offer o‘zi public ko‘rinmaydi.
6. `selling_unit` uniqueness key’iga kirmasligi yoki kiritilgani tanlovga mos schema/migration va import testida tasdiqlanadi.
7. Multi-offer tanlansa, D-11 resolution/count/lowestPrice va import duplicate qoidalari qayta yozilgan acceptance bilan tasdiqlanadi.

---

## 3. P2 — Measurement va minimum order

### 3.1 D-03 — Narxlarni mos o‘lchovda solishtirish

#### 1. Original savol va manba

- **ID:** D-03.
- **Register savoli:** “store turli qadoqdagi offer’larni qanday umumiy birlikda taqqoslaydi?”
- **Manbalar:** Register §D-03; AD §D-03; DB Rules §§1–2; BL §2; DD `products`, `dealer_offers`; DEALER_ENDPOINTS §3; PRODUCT_ENDPOINTS §1; TZ §§4.5, 5.3–5.4, 14.1; FR-034, FR-035; BR-015; AR-04, AR-13; IR-08, IR-06.
- **Owner approval question (Register):** “Store narxlarni mahsulot dimension’iga mos ravishda dona, kilogramm yoki litr narxida ko‘rsin va box tarkibini hisobga olsinmi?”

#### 2. Mavjud hujjatlardagi faktlar

- TZ §4.5 va §5.4 narxlarni bir xil o‘lchovda solishtirishni talab qiladi; dona narxini quti narxi bilan to‘g‘ridan-to‘g‘ri solishtirish mumkin emas `[FROM_TZ §4.5]`.
- Hujjatlardagi taklif modeli:
  - `products`: `dimension ∈ {count, mass, volume}`, `base_unit ∈ {piece, gram, milliliter}`, `base_quantity NUMERIC(12,3)`.
  - `dealer_offers`: `selling_unit ∈ {piece, gram, kilogram, milliliter, liter, box}`, `pack_quantity NUMERIC(12,3)` faqat `box` uchun.
  - `box` o‘lchov birligi emas; u mahsulotga xos qadoq va `pack_quantity` allaqachon butun qutidagi base birliklar soni.
  - `q_base = pack_quantity` (box), `product.base_quantity` (piece), `1` (gram/ml), `1000` (kg/L); keyin dimension bo‘yicha piece/kg/L ga aylantiriladi.
  - `normalized_price = ROUND_HALF_UP(price / quantity_in_comparison_units, 6)`; `NUMERIC(20,6)`; saqlanmaydi, read-time hisoblanadi.
- Oldingi `unit`, `volume_value`, `volume_unit`, `units_per_box` modeli AR-04 bo‘yicha olib tashlangan; hozirgi hujjatlar yangi modelni `[PROPOSED]` deb belgilaydi.
- `min_order_qty` va `min_order_unit` normalized price’ga ta’sir qilmaydi; ularning ma’nosi ODR-B01 da ochiq (DB Rules §2.5, BL §2).
- IR-08 (HIGH) va IR-06 (HIGH) shu modelga bog‘liq; D-03 Accepted bo‘lmaguncha quantity contract va product/offer DTOlar yakunlanmaydi.
- DB Rules §1 money policy: money `DECIMAL(14,2)`, derived 6 decimals half-up, JSON’da decimal string.

#### 3. Hal qilinmagan biznes savollari

- Store “eng arzon”ni qaysi birlikda ko‘radi: dona, kg yoki L? Hujjat taklifi dimension bo‘yicha piece/kg/L, owner tasdig‘i yo‘q.
- Mahsulotni dealer emas, moderator qanday measurement bilan yaratadi va `base_quantity`ni kim tasdiqlaydi? Bu business/vazifa taqsimoti hujjatda ochiq.
- Bir xil mahsulotning multipack’i alohida canonical product bo‘ladimi yoki bitta mahsulotning box offer’imi? AD misolida multipack “if sold as one item” deyiladi; qaysi holatda alohida product yaratilishi owner qarori emas, hujjatda ochiq.
- `pack_quantity` o‘zgarishi (product packaging o‘zgarsa) faqat dealer review promptimi yoki eski offer avtomatik yangilanadimi? Hujjat snapshot va prompt deydi, owner tasdig‘i yo‘q.
- “Eng arzon” display rounding 2 decimalmi yoki 6 decimalmi? Hujjat 2 decimal display va 6 decimal comparison deydi; bu texnik, lekin owner ko‘radigan format sifatida tasdiqlanishi kerak.

#### 4. Variantlar taqqoslanishi

| Mezon | 1 — faqat `units_per_box` | 2 — normalized price’ni saqlash | 3 — dimension + base unit + base/pack quantity, read-time normalize (tavsiya) |
|---|---|---|---|
| Qadoq ifodasi | Oddiy dona/quti; `12 × 1.5 L` kabi multipack’ni to‘g‘ri ifodalamaydi | Qadoq ifodasi tanlangan modelga bog‘liq | `box` + `pack_quantity` (base birliklarda) har qanday qadoqni ifodalaydi |
| Mass/volume | Bitta `unit`/`units_per_box` bilan aralashib ketishi mumkin | Modelga bog‘liq | Dimension ajratilgan; kg va L hech qachon solishtirilmaydi |
| Source of truth | Bitta, lekin noto‘g‘ri | Normalized price ikkinchi manba; product packaging o‘zgarsa eskiradi | Faqat xom price va quantity; normalized read-time |
| Hisoblash murakkabligi | Eng sodda | Eng tez o‘qish | Bitta service funksiyasi; biroz murakkabroq |
| Import/API | Eski format | Qo‘shimcha sinxronizatsiya | `packQuantity` shartli; DTO/migratsiya yangilanadi |
| MVP tavsiyasi | Rad etilgan (AR-04) | Rad etilgan | Hujjatdagi taklif |

*Manba: AD §D-03 “Options considered”; DB Rules §2.*

#### 5. Tavsiya etilgan variant va sabablari

**Tavsiya: 3-variant — dimension + base unit + base/pack quantity, read-time normalization.** Sabablar:

- Bir xil mahsulot doirasida dona/kg/L bo‘yicha to‘g‘ri va tushunarli taqqoslash beradi.
- Multipack va suyuqliklar (12 × 1.5 L) kabi holatlarni `box` + `pack_quantity` bilan ifodalaydi.
- Mass va volume aralashishini structurally oldini oladi; normalized price ikkinchi source of truth bo‘lmaydi.
- D-11, Q-15 va search price filter’lar bitta `normalized_price` kontraktiga tayanadi.

**Texnik eslatma (Tavsiya):** 6 decimal / half-up, `NUMERIC(12,3)` va `NUMERIC(20,6)` qiymatlari owner biznes javobi emas — ular IR-08 logical-schema review’da DB Rules money policy bilan yopilishi kerak.

#### 6. Qabul qilinmasa yuzaga keladigan xavflar

- **Texnik:** product/offer measurement maydonlari, DTO, import va search formula bir xil ma’noda bo‘lmaydi; IR-08 va IR-06 yopilmaydi; Database Freeze bloklanadi.
- **Biznes:** noto‘g‘ri qadoq yoki noto‘g‘ri birlik “eng arzon”ni buzadi; store noto‘g‘ri narxga tayanib qaror qabul qilishi mumkin.
- **Migratsiya:** measurement modeli birinchi migratsiyada muzlaydi; keyin o‘zgartirish offer history bilan birga qayta yozishga olib keladi (Gate §13 risk 1).
- **Search:** normalized price’siz price filter/sort raw `price` bo‘yicha ishlaydi va turli qadoqlarni noto‘g‘ri taqqoslaydi.

#### 7. Bog‘liq qarorlar

- **Oldin:** D-01 (offer uniqueness modeli) va D-09 (offer scope).
- **Keyin:** ODR-B01 (minimum-order birligi D-03 unit vocabulary’siga tayanadi); Q-15 (eng past normalized price); search price filter/sort; import; ODR-P03 (promotion quantity) bilvosita; D-10 currency comparison.
- **Texnik:** IR-08, IR-06, D-05/TD-02 search projection.

#### 8. Prisma schema va API contract’ga ta’siri

- **Prisma:** `Product` modelida `dimension`, `baseUnit`, `baseQuantity Decimal @db.Decimal(12,3)`; `DealerOffer` modelida `sellingUnit`, `packQuantity Decimal? @db.Decimal(12,3)`, `price Decimal @db.Decimal(14,2)`, `currency`. Hozirgi schema draftida bu modellar yo‘q. `normalizedPrice` saqlanmaydi. CHECKlar (`base_quantity > 0`, `(selling_unit='box') = (pack_quantity IS NOT NULL)`, dimension/base-unit mosligi) PSL yoki custom SQL bilan yozilishi kerak; Prisma 7 imkoniyati tekshirilmagan.
- **API:** `POST /dealer/offers` `sellingUnit`, `packQuantity` (faqat `box` uchun), `price` string qabul qiladi. Mos kelmaydigan dimension/unit kombinatsiyasi uchun: **HTTP status** `422`; **stable error code** `OFFER_UNIT_NOT_COMPARABLE` (`docs/backend/ERROR_HANDLING.md` §2 va §3); **biznes xatti-harakat** — unit conversion impossible bo‘lgan offer rad etiladi va saqlanmaydi. Noto‘g‘ri yoki ill-typed DTO maydoni `400 VALIDATION_FAILED` bilan rad etiladi. `packQuantity` `box` bo‘lmaganda yuborilsa rad etiladi; `box` bo‘lib yetishmasa `OFFER_PACK_QUANTITY_REQUIRED`.
- **Public response:** `normalizedPrice` decimal string 6 xona bilan (`"13333.333333"`), `lowestPrice.amount` display uchun 2 xona half-up, `basis` doim `per_piece|per_kilogram|per_liter`; `unit`/`unitsPerBox` kabi eski maydonlar qaytmaydi. Product DTO’lari IR-06 bo‘yicha yangilanadi.

#### 9. Owner javob berishi kerak bo‘lgan aniq savol

> “Store narxlarni mahsulot dimension’iga mos ravishda dona, kilogramm yoki litr narxida ko‘rsin va box tarkibini hisobga olsinmi?”

**Texnik aniqlashtirish / yangi qaror nomzodi (D-03 javobiga kirmaydi):** bir xil mahsulotning multipack’i alohida canonical product’mi yoki bitta mahsulotning box offer’imi — bu ochiq savol. Register’dagi D-03 owner savolida bu yo‘q; owner D-03 javobida unga javob bermaydi. Agar owner bu masalani hal qilmoqchi bo‘lsa, alohida ID yaratiladi.

#### 10. Qaror qabul qilingandan keyin acceptance criteria

1. Owner javobi Register §10 logiga yozilgan; D-03 statusi owner tomonidan yangilangan.
2. Product measurement maydonlari (`dimension`, `base_unit`, `base_quantity`) va offer maydonlari (`selling_unit`, `pack_quantity`) tanlangan modelga mos tasdiqlangan.
3. `box` offer `pack_quantity`ning umumiy base quantity ekani va `product.base_quantity`ga ko‘paytirilmasligi test bilan tasdiqlangan (DB Rules worked example A/B).
4. `pack_quantity` box bo‘lmaganda rad etiladi; box bo‘lib yetishmasa `OFFER_PACK_QUANTITY_REQUIRED`.
5. Mass va volume hech qachon bitta lowest-price/ranking ro‘yxatida aralashmaydi; bir xil mahsulot doirasida piece/kg/L bo‘yicha normalize qilinadi.
6. Normalized price saqlanmaydi va read-time 6 decimal half-up hisoblanadi; floating point ishlatilmaydi.
7. API’da `normalizedPrice`, `basis` va product measurement maydonlari contract testida tekshiriladi; eski `units_per_box`/`volume_*` maydonlari qaytmasligi tasdiqlanadi.
8. Precision/rounding va CHECK ifodalari IR-08 logical-schema review’da yozma yopiladi.

---

### 3.2 ODR-B01 — `min_order_qty` va `min_order_unit`

#### 1. Original savol va manba

- **ID:** ODR-B01.
- **Register savoli:** “minimum order offer selling units yoki product base units’da ifodalanadimi?”
- **Manbalar:** Register §ODR-B01; DB Rules §2.3–2.5; DD `dealer_offers`; OQ §Q-01 (faqat offer-scope dependency sifatida, quantity basis uchun dalil emas); TZ §§4.5, 5.4–5.5; FR-031, FR-032, FR-050; BR-002, BR-014, BR-016, BR-022, BR-024; DEALER_ENDPOINTS §3.
- **Owner approval question (Register):** “Minimum buyurtma offer sotiladigan unit/package count’da kiritiladimi yoki product base units’da kiritiladimi?”

#### 2. Mavjud hujjatlardagi faktlar

- TZ va BR store’ga minimum buyurtma miqdorini ko‘rsatishni talab qiladi, lekin uning o‘lchov asosini belgilamaydi (Register; BR-002, BR-014, BR-022).
- Hujjatlarda hozircha maydonlar bor: `min_order_qty NUMERIC(12,3) NOT NULL`, `min_order_unit` enum `selling_unit` bilan bir xil lug‘atda (`piece, gram, kilogram, milliliter, liter, box`); CHECK `min_order_qty > 0`.
- DD: “minimum-order unit semantics unresolved”; DB Rules §2.5: `min_order_qty` normalized price’ga ta’sir qilmaydi, faqat store buyurtma hajmi eligibility’siga xizmat qiladi.
- Hozirgi API misolida `minOrderQty: "3.000"`, `minOrderUnit: "box"` bor; `GET /search` query’sida (`docs/api/PRODUCT_ENDPOINTS.md` §2) va `docs/api/API_CONVENTIONS.md` umumiy filter ro‘yxatida `minOrder` bor; `GET /products` query’sida hozircha `minOrder` yo‘q (`PRODUCT_ENDPOINTS.md` §1). Bu misol semantikani yakunlamaydi.
- `min_order_qty` precision `NUMERIC(12,3)` deb belgilangan (IR-08 doirasida); lekin birlik ma’nosi ochiq.
- UI landing static demo’sida “1 quti (12 dona)” ko‘rinishi bor; bu mahsulot talabi emas, demo ma’lumot (Fakt emas, dalil sifatida ishlatilmaydi).

#### 3. Hal qilinmagan biznes savollari

- Minimum order mahsulot sotiladigan birlikda (`2 quti`), base birlikda (`24 dona`) yoki uchinchi aniq nomlangan buyurtma birligida ifodalanadimi? Hujjat javobni owner’ga qoldiradi.
- `min_order_qty` butun son yoki kasr bo‘lishi mumkinmi (masalan, `0.5 kg`)? Hujjat integer-multiple qoidasini belgilamaydi (D-03 buni aniq aytadi).
- `min_order_unit` offerning `selling_unit`iga teng bo‘lishi shartmi yoki boshqa compatible unit bo‘la oladimi? Hujjat “same vocabulary” deydi, lekin tenglik/compatiblelik qoidasini belgilamaydi.
- Store’da minimum order qanday ko‘rsatiladi: kiritilgan birlikdami yoki base birlikka aylantirilib, ikkalasi bilanmi? Hujjat aniq emas.
- Minimum-order filter (`minOrder`) qaysi birlikda kiritiladi va qanday solishtiriladi? Hujjat ochiq. `GET /products` da bu filter yo‘q; uning qo‘shilishi unresolved API scope — owner savoli emas, alohida API contract change.
- `min_order_qty` offer scope (company-wide/branch) bo‘yicha farq qilishi mumkinmi? Hozirgi schema offer darajasida, lekin business tasdiq yo‘q.

#### 4. Variantlar taqqoslanishi

| Mezon | A — offer selling unit/package count | B — product base units | C — boshqa aniq nomlangan order unit |
|---|---|---|---|
| Dealer kiritishi | “2 quti” yoki “1 kg” — sotuv birligiga yaqin | “24 dona” — qadoqni aylantirish kerak | Qo‘shimcha birlik tanlash; murakkabroq |
| Store ko‘rinishi | Dealer aytgan sotuv birligi bilan tabiiy | Barcha offerlar uchun bir xil base birlik | Maxsus qoidalar kerak |
| Conversion | Selling unit ↔ base unit `pack_quantity`/`base_quantity` orqali | Base unitdan sotuv birligiga qaytarish | Aniq lug‘at va conversion jadvali kerak |
| Import/filter | Import ustuni sotuv birligiga mos | Importda konvertatsiya talab qilinadi | Qo‘shimcha validatsiya |
| Tavsiya | Hozirgi API/UI misoliga mos, sodda | Solishtirish oson, lekin dealer uchun sun’iy | Aniq biznes talab bo‘lmasa ortiqcha |

#### 5. Tavsiya etilgan variant va sabablari

**Tavsiya: A — minimum order offerning sotiladigan birligi/qadoq sonida kiritiladi.** Sabablar:

- Dealer o‘zini qiziqtirgan savdo birligida (“2 quti”, “1 kg”) kiritadi; `min_order_unit` enum hozirgi `selling_unit` lug‘ati bilan ifodalanadi.
- Hozirgi API misoli (`minOrderQty: 3.000`, `minOrderUnit: box`) faqat illustrativ; manbada bu yo‘nalish uchun tavsiya yoki tasdiq yo‘q. A varianti — yangi arxitektura tavsiyasi; dealer offer formasi hozirgi manbalarda mavjud emas.
- Store uchun `min_order_qty` normalized price’dan alohida qoladi; hisoblash formuli o‘zgarmaydi.
- B base birlik variantidan farqli, qadoqni qo‘shimcha aylantirish xatosini kamaytiradi.

**Shart (Tavsiya):** `minOrderUnit` uchun ruxsat etilgan qiymatlar va `sellingUnit` bilan moslik qoidasi (masalan, `box` uchun `packQuantity` mavjudligi) Technical Lead tomonidan tanlangan variant asosida yozilishi kerak; bu hujjat aniq validation qoidasini o‘zgartirmaydi.

#### 6. Qabul qilinmasa yuzaga keladigan xavflar

- **Texnik:** saqlangan `min_order_qty`/`min_order_unit` qiymatlari turli ma’noda talqin qilinadi; IR-08 ochiq qoladi; offer DTO/import/min-order filter yakunlanmaydi.
- **Biznes:** dealer “2” deb kiritadi, store uni “2 dona” yoki “2 quti” deb noto‘g‘ri tushunishi mumkin; noto‘g‘ri minimum-order filter natijalari.
- **Data migration:** noto‘g‘ri variant tanlansa, keyingi o‘zgartirish mavjud qiymatlarni qayta hisoblash migratsiyasini talab qiladi.
- **Import:** Excel template’dagi minimum order ustuni ma’nosi noaniq qoladi.

#### 7. Bog‘liq qarorlar

- **Oldin:** D-03 unit vocabulary va conversion qoidalari (lekin biznes javob mustaqil).
- **Bog‘liq:** D-09 offer scope (min order offer darajasida bo‘lsa); D-11 resolved offer; import; search `minOrder` filter; ODR-P03 promotion quantity (alohida).
- **Texnik:** IR-08, DD `dealer_offers`, API DTO.

#### 8. Prisma schema va API contract’ga ta’siri

- **Prisma:** `DealerOffer.minOrderQty Decimal @db.Decimal(12,3)`, `minOrderUnit` enum; CHECK `min_order_qty > 0`. Agar tanlov base unit bo‘lsa yoki boshqa order unit bo‘lsa, validation/conversion servisda yoki qo‘shimcha ustun/qoida orqali ifodalanadi; bu hujjat aniq schema o‘zgarishini tanlamaydi. `DealerOffer` hozirgi Prisma draftida yo‘q.
- **API:** `POST/PATCH /dealer/offers` `minOrderQty` string va `minOrderUnit` enum qabul qiladi; DTO tanlangan ma’noga mos validatsiya qiladi. Public `GET /products/:id/offers` `minOrderQty` va `minOrderUnit`ni qaytaradi. `GET /search` query’sida va `API_CONVENTIONS.md` umumiy filterlarida `minOrder` bor; `GET /products` query’sida yo‘q. `minOrder` filterining tanlangan birlik va solishtirish qoidasiga moslanishi hamda `GET /products` ga qo‘shilishi unresolved API scope — alohida API contract change da yopiladi.
- **Import:** Excel template minimum-order ustuni va validatsiya xatosi (`IMPORT_ROW_INVALID` yoki feature-specific kod) tanlovga mos bo‘lishi kerak.

#### 9. Owner javob berishi kerak bo‘lgan aniq savol

> “Minimum buyurtma offer sotiladigan unit/package count’da (masalan, 2 quti yoki 1 kg) kiritiladimi, yoki product base units’da (masalan, 24 dona yoki 1000 ml) kiritiladimi?”

#### 10. Qaror qabul qilingandan keyin acceptance criteria

1. Owner javobi Register §10 logiga yozilgan; ODR-B01 holati owner tomonidan yopilgan.
2. Tanlangan birlik ma’nosi `min_order_qty` va `min_order_unit` uchun yozma ta’riflangan; `min_order_unit` qaysi qiymatlarni qabul qilishi aniqlangan.
3. Dealer create/update va Excel import bir xil ma’noda validatsiya qiladi; noto‘g‘ri birlik yoki mos kelmaydigan unit rad etiladi.
4. Public offer response `minOrderQty` va `minOrderUnit`ni bir ma’noda qaytaradi; store label’i tanlangan birlik bilan mos.
5. `GET /search` dagi `minOrder` filteri tanlangan birlik bo‘yicha to‘g‘ri natija beradi; `GET /products` da filter yo‘qligi va qo‘shish zarurati unresolved API scope sifatida qayd etilgan.
6. `min_order_qty` normalized price’ni o‘zgartirmasligi test bilan tasdiqlanadi.
7. IR-08 doirasidagi qolgan ochiq punkt (precision/formula) bilan birga yopilish holati hujjatlashtiriladi.

---

## 4. P3 — Visibility, freshness va resolution

### 4.1 ODR-B03 — Stale offer visibility

#### 1. Original savol va manba

- **ID:** ODR-B03.
- **Register savoli:** “stale price public search’da qanday ko‘rsatiladi?”
- **Manbalar:** Register §ODR-B03; TZ §5.4(4), §21-03, §14.3; AD §D-07; DB Rules §§3, 3.1; BL §4; OQ §§Q-14, Q-16; DD `dealer_offers`; FR-039, FR-040; BR-023.
- **Owner approval question (Register):** “Stale offer warning bilan public search’da ko‘rinsinmi yoki yashirilsinmi?”

#### 2. Mavjud hujjatlardagi faktlar

- TZ §5.4(4): “Eskirgan taklif foydalanuvchiga alohida ogohlantirish bilan ko‘rsatiladi yoki sozlamaga muvofiq qidiruvdan chiqariladi.” TZ ikkala variantni ochiq qoldiradi.
- TZ §21-03: “Eskirgan narxlar yashirilishi yoki aniq ogohlantirilishi kerak.”
- TZ §14.3: platforma kiritilgan narxni avtomatik haqiqat deb tasdiqlamaydi; taklifning faol yoki eskirganligi ko‘rsatiladi.
- TZ baseline: 0–3 kun fresh; 4–7 update_recommended; 8–14 stale; 15+ excluded. Bu qiymatlar admin panelda o‘zgartiriladi va `system_settings` orqali sozlanadi.
- DB Rules §3: `freshness` derived field; `stale` — “shown with a clear warning, or hidden per `freshness.hide_stale`”; platform stale narxni current deb ko‘rsatmaydi.
- `publicly_visible` predicate stale’ni chiqarib tashlamaydi, faqat `excluded`ni chiqaradi. `stale` offer eligible hisoblanadi; `hide_stale` yoqilsa display candidate bo‘lmaydi (D-11).
- AD §D-11 edge-case 2: stale + `hide_stale` off → branch offer with stale warning, ranked lower. 2b: stale + `hide_stale` on → company-wide fallback (agar eligible bo‘lsa), company attribution.

#### 3. Hal qilinmagan biznes savollari

- Owner stale’ni warning bilan ko‘rsatishni yoki default yashirishni tanlaydimi? TZ ikkalasiga ruxsat beradi.
- Tanlov qat’iy policy’mi yoki admin o‘zgartira oladigan setting’mi? Hujjatlarda `freshness.hide_stale` setting sifatida yozilgan, lekin owner hali stale policy’ni tanlamagan. Bu ikki tushuncha o‘rtasida aniqlashtirish kerak.
- Agar “warning” tanlansa, stale offer `lowestPrice` va search ranking’da qatnashadimi yoki faqat pastroq rankda ko‘rinadimi? AD §D-11 “ranked lower” deydi; DB Rules/`lowestPrice` qoidasi bilan qanday bog‘lanishi ochiq.
- Agar “hide” tanlansa, hidden stale branch offer company-wide fallback’ni ochadimi? AD §D-11 2b “ha” deydi; owner tasdig‘i kerak.
- 4–7 kunlik `update_recommended` offer public’da qanday belgilanadi? TZ “dealer’ga yangilash tavsiya etiladi” deydi; store’ga ko‘rinishi hujjatda aniq emas.
- `excluded` (15+) avtomatik active search’dan chiqarilishi mahsulot talabi (BR-023), lekin threshold admin tomonidan o‘zgartirilganda owner tasdig‘i kerakmi? Hujjat threshold’larni TZ baseline deb, yangi owner qarori emas deb belgilagan.

#### 4. Variantlar taqqoslanishi

| Mezon | A — warning bilan ko‘rsatish | B — default yashirish | C — explicit filter bilan ko‘rsatish |
|---|---|---|---|
| Store ishonchi | Narx ko‘rinadi, lekin “stale” ogohlantirishi bilan | Faqat yangi narxlar ko‘rinadi; eski dealer’lar yo‘qoladi | Default yashirin; user so‘rasa ko‘radi |
| Dealer ko‘rinishi | Dealer offer’i saqlanadi, yangilashga chorlaydi | Yangilamagan dealer ko‘rinmaydi | Faqat filter orqali |
| D-11 bilan bog‘liqlik | Stale branch override bo‘lib qoladi, warning bilan | Stale branch candidate bo‘lmaydi; fallback mumkin | Stale candidate faqat explicit filter’da |
| UX murakkabligi | Warning badge/banner | Eng sodda | Qo‘shimcha filter va holat |
| Hujjatdagi tavsiya | Register va D-11 tavsiyasi | TZ ruxsat beradi, lekin hujjat tavsiya qilmaydi | TZ ruxsat beradi; hujjatda alohida tavsiya yo‘q |

*Manba: Register §ODR-B03 “Options”; DB Rules §3; AD §D-11.*

#### 5. Tavsiya etilgan variant va sabablari

**Tavsiya: A — stale offerni warning bilan ko‘rsatish.** Sabablar:

- TZ §5.4(4) va §21-03 “warning yoki hide” dan warning’ni birinchi variant sifatida ruxsat beradi.
- Platforma stale narxni current deb ko‘rsatmaydi; warning trust’ni saqlaydi va dealer offer’i yo‘qolib ketmaydi.
- Store “eski narx”ni ko‘radi va yangilanganini kutishi mumkin; bu TZ §14.3 transparency talabiga mos.
- `stale`ni `out_of_stock`dan alohida attribute sifatida saqlaydi (Register tavsiyasi).

**Shart (Tavsiya):** Agar owner warning’ni tanlasa, admin setting orqali keyinchalik hide’ga o‘tkazish mumkinmi yoki yo‘qmi — alohida yozilsin. Hozirgi `freshness.hide_stale` setting hujjatda mavjud; uning default qiymati owner qaroriga bog‘liq.

#### 6. Qabul qilinmasa yuzaga keladigan xavflar

- **Texnik:** stale visibility predicate va D-11 eligibility/fallback aniq bo‘lmaydi; search resolver testlari yozilmaydi.
- **Biznes:** noto‘g‘ri tanlov dealer’lar offer’ini kutilmaganda yashiradi yoki store eski narxni current deb qabul qiladi; trust pasayadi.
- **D-11:** stale hide/warn choice without owner answer means D-11 scenario 2/2b cannot close; Q-14 notification trigger ham noaniq qoladi.
- **Q-14:** stale bo‘lgan offer’ga notification qachon yuborilishi visibility policy bilan bog‘liq.

#### 7. Bog‘liq qarorlar

- **Oldin:** yo‘q; lekin D-11 dan oldin ko‘rilishi tavsiya qilinadi.
- **Keyin:** D-11 / Q-03 (stale eligibility/fallback); Q-16 (availability alohida attribute); Q-14 (notification cadence); D-07 texnik freshness representation.
- **Texnik:** DB Rules §3.1 visibility predicate, `system_settings` `freshness.hide_stale`.

#### 8. Prisma schema va API contract’ga ta’siri

- **Prisma:** yangi maydon talab qilmaydi (Register: “bu karta schema field tanlamaydi”). `DealerOffer.freshness` enum va `lastPriceUpdatedAt` mavjud bo‘lishi kerak; `DealerOffer` hozirgi draftda yo‘q. `SystemSetting` qiymati `freshness.hide_stale` uchun ishlatiladi.
- **API:** Public offer response’da `freshness` (stale/update_recommended) va warning uchun maydon/label qaytadi (PRODUCT_ENDPOINTS misolida `freshness` bor). Stale offer `lowestPrice`/ranking’da qanday qatnashishi tanlovga mos hujjatlashtiriladi. `GET /products` va `GET /search` stale’ni hide qilsa uni qaytarmaydi; warn bo‘lsa warning bilan qaytaradi.
- **Config:** `system_settings` orqali admin o‘zgartirishi mumkin bo‘lsa, API/admin contract’da bu setting ko‘rinishi kerak; default owner javobiga bog‘liq.

#### 9. Owner javob berishi kerak bo‘lgan aniq savol

> “Stale offer public search’da aniq warning bilan ko‘rsatilsinmi yoki default yashirilsinmi (yoki faqat explicit filter bilan ko‘rsatilsinmi)? Agar warning tanlansa, bu qat’iy policy’mi yoki admin sozlamasi orqali o‘zgartirilishi mumkinmi?”

Qo‘shimcha aniqlashtirish: “Stale offer `lowestPrice` va ranking’da qatnashadimi yoki faqat pastroq rankda ko‘rinadimi?”

#### 10. Qaror qabul qilingandan keyin acceptance criteria

1. Owner javobi Register §10 logiga yozilgan; ODR-B03 holati owner tomonidan yopilgan.
2. Tanlangan variant `freshness` va visibility predicate’da aniq ifodalangan: stale warn’da eligible, hide’da candidate emas.
3. Stale offer uchun UI warning’i yoki yashirilishi testda tasdiqlangan (TC-10 va D-11 edge-case 2/2b).
4. Stale offer hech qachon “current” yoki verification belgisi bilan ko‘rsatilmaydi (TZ §14.3).
5. `hide_stale` setting’ining default qiymati va admin tomonidan o‘zgartirilish mumkinligi owner javobiga mos yozilgan.
6. Stale’ning `lowestPrice`/ranking’da qatnashishi bo‘yicha alohida javob hujjatlashtirilgan va testga aylantirilgan.
7. Stale va out-of-stock alohida attribute sifatida saqlanishi; biri ikkinchisini yashirmasligi tasdiqlangan.

---

### 4.2 D-11 / Q-03 — Offer resolution va fallback policy

#### 1. Original savol va manba

- **ID:** D-11 / Q-03. Q-16 bilan dependency bog‘liqligi bor va Register §10 da bitta `D-11 / Q-03 / Q-16` qatorida yuritiladi; lekin owner savoli, javobi va acceptance criteria alohida (Q-16 — §4.3).
- **Register savoli:** “store region’ida branch offer’lar mos kelmasa, company-wide fallback qachon ko‘rsatiladi?”
- **Manbalar:** Register §D-11/Q-03 va D-11/Q-16 scenario matrix; AD §D-11; OQ §Q-03, §Q-16; BL §3; DB Rules §§3.1, 10; PRODUCT_ENDPOINTS §1; TZ §§4.5–4.6, 5.4, 14.3; AR-01, AR-09, AR-11; Gate §12.
- **Owner approval question (Register):** “D-11/Q-16 scenario matrix’dagi visibility va fallback policy’ni tasdiqlang.” Register matrix’ni birga ko‘rsatadi; bu hujjat D-11/Q-03 savolini out-of-stockdan tashqari qatorlar bilan ajratadi, out-of-stock qismi Q-16 da alohida savol.

#### 2. Mavjud hujjatlardagi faktlar

- D-09 hybrid bo‘lsa, bitta kompaniya bitta mahsulotga company-wide va branch offer’larga ega bo‘lishi mumkin; store bitta narx ko‘rishi va dealer bir marta sanalishi kerak.
- D-11 eligibility rule (yagona ta’rif):
  - `status = 'active'`;
  - `freshness <> 'excluded'`;
  - `price_valid_until IS NULL OR price_valid_until >= today`;
  - store region’i `offer_regions`da;
  - company `verified` va `type IN ('dealer','distributor')`.
- D-11 resolution algorithm: eligible branch candidates bo‘lsa, eng past normalized price (tie: latest `last_price_updated_at`, keyin offer ID); bo‘lmasa eligible company-wide candidate; u ham bo‘lmasa natija yo‘q.
- `stale` avtomatik ineligible emas: warning bilan ko‘rsatiladi yoki `freshness.hide_stale` yoqilsa candidate bo‘lmaydi.
- `out_of_stock` va `on_order` availability attribute, eligibility gate emas: out-of-stock branch offer o‘z scope’ini saqlaydi va label bilan ko‘rsatiladi, company narxiga fallback qilmaydi.
- Region coverage `offer_regions` only; branch fizik joylashuvi emas.
- Dealer count resolution’dan keyin `count(distinct company_id)`; bitta company/product uchun bitta price.
- D-11 acceptance criteria (9 ta) AD §D-11 da yozilgan; hozirgi status **Proposed**.
- Gate §12 D-11 ni Database Freeze verdict bloklovchisi sifatida sanaydi; Gate §14 uni “Search/Offer resolver” qarori sifatida ko‘rsatadi.
- AD §D-11 schema o‘zgarishi talab qilmaydi: eligibility mavjud maydonlardan o‘qiladi, resolved price saqlanmaydi.

#### 3. Hal qilinmagan biznes savollari

Register §D-11/Q-16 scenario matrix’dagi barcha ochiq qatorlar:

1. **Eligible branch offer:** branch company-wide offer’ni override qiladimi? (Tavsiya: ha.)
2. **Branch `out_of_stock`:** branch label bilan ko‘rinsinmi; fallback to‘silsinmi? (Q-16 bilan; Tavsiya: ko‘rinsin, fallback yo‘q.)
3. **Branch expired:** company-wide fallback bo‘ladimi? (Tavsiya: ha, agar eligible bo‘lsa.)
4. **Branch stale:** stale ko‘rinsinmi (ODR-B03) va hide bo‘lsa fallback ochilsinmi? (Tavsiya: warn ko‘rinsin; hide bo‘lsa fallback.)
5. **Branch region’dan tashqarida:** fallback region-matching company offer’ga o‘tadimi? (Tavsiya: ha.)
6. **Branch offer yo‘q:** company-wide fallback ko‘rinsinmi? (Tavsiya: ha, agar eligible bo‘lsa.)
7. **Company offer bor va eligible:** branch eligible bo‘lsa fallback emas; aks holda fallback varianti.
8. **Company offer unavailable (out-of-stock, expired, archived, region mismatch, stale-hide):** qaysi holat fallback’ni bekor qiladi? (Tavsiya: mavjud branch eligible bo‘lsa u ko‘rinadi; aks holda natija yo‘q.)
- **Fallback attribution:** company-wide fallback store branch nomini olmasligi kerak; company nomi bilan ko‘rinishi (AD/tavsiya, owner tasdig‘i kerak).
- **Branch va company-wide bir vaqtda ko‘rsatilishi:** “show both” rad etilgan (D-11 Option 2), lekin owner tasdig‘i kerak.
- `on_order` availability’si out_of_stock bilan bir xilmi yoki alohida? Hujjat ikkalasini availability attribute deydi; owner ko‘rinish siyosatini aniqlashtirishi kerak (bu Q-16 doirasida).

#### 4. Variantlar taqqoslanishi

| Mezon | 1 — company-wide always wins | 2 — branch wins unconditionally | 3 — most-specific eligible wins; scope-limited company fallback (tavsiya) |
|---|---|---|---|
| Branch pricing mantiqi | Branch pricing ma’nosiz qoladi; D-09 bilan zid | Branch noto‘g‘ri/expired bo‘lsa ham ko‘rinadi | Branch eligible bo‘lsagina override qiladi |
| Invalid branch | Company offer ko‘rinadi | Store mumkin bo‘lmagan narxni ko‘radi | Company fallback’ga o‘tadi |
| Store attribution | Har doim company | Branch | Branch yoki company, scope/branchId bilan |
| Dealer count | Bir marta | Bir marta | Resolution’dan keyin bir marta |
| Murakkablik | Eng sodda | Sodda, lekin noto‘g‘ri | Bitta resolver, eligibility filter |
| Hujjatdagi tavsiya | Rad etilgan | Rad etilgan (Option 2) | D-11 tavsiyasi |

*Manba: AD §D-11 “Available options”; Register §D-11.*

#### 5. Tavsiya etilgan variant va sabablari

**Tavsiya: 3-variant — eligible branch offer birinchi, keyin scope-limited company-wide fallback.** Sabablar:

- D-09 hybrid’ni mazmunli qiladi: branch narxi faqat eligible bo‘lganda ustunlik qiladi.
- Invalid/expired/region mismatch branch offer store’ga noto‘g‘ri narx ko‘rsatmaydi; lekin dealer’ning amaldagi company-wide narxi yo‘qolmaydi.
- Fallback company attribution bilan ko‘rsatiladi; store branch A narxi deb adashmaydi.
- Dealer count va lowest price bitta resolved offer asosida deterministic bo‘ladi.
- Schema o‘zgarishi talab qilmaydi; bitta resolver service’da implementatsiya qilinadi.

**Shart (Tavsiya):** Owner D-11/Q-03 qatorlarini alohida, out-of-stock qatorini esa Q-16 savolida alohida tasdiqlaydi; stale-hide qatori ODR-B03 javobiga bog‘lanadi. D-11/Q-03 va Q-16 bir sessiyada ketma-ket yopiladi, lekin alohida javob va acceptance bilan.

#### 6. Qabul qilinmasa yuzaga keladigan xavflar

- **Texnik:** product card, offer list, comparison, search va dealer count turlicha resolution ishlatishi mumkin; test acceptance noaniq; Gate §12 Database Freeze bloklangan qoladi.
- **Biznes:** store eligible bo‘lmagan branch narxini ko‘rishi yoki amaldagi company narxidan mahrum bo‘lishi mumkin; bitta dealer ikki marta sanalishi yoki ikki xil narx ko‘rsatilishi mumkin.
- **Fallback:** noto‘g‘ri fallback qarori dealer’ning boshqa filial narxini noto‘g‘ri branchga bog‘lashi mumkin; attribution buziladi.
- **Q-15/Q-16:** ular D-11 matrix’iga tayanishi sababli ochiq qoladi.

#### 7. Bog‘liq qarorlar

- **Oldin:** D-09; D-03 (normalized comparison); D-10 (currency equality, Proposed); ODR-B03 (stale visibility).
- **Bog‘liq (alohida javob):** Q-16 (out-of-stock visibility/fallback); Register §10 da bitta qator, lekin alohida savol va acceptance.
- **Keyin:** Q-15 (branch-vs-branch tie-break); Q-14 (provider notification policy bilvosita); search/offer resolver acceptance testlari.
- **Texnik:** DB Rules §3.1/§10; BL §3; PRODUCT_ENDPOINTS §1; Gate §12.

#### 8. Prisma schema va API contract’ga ta’siri

- **Prisma:** yangi ustun talab qilmaydi. Resolver `DealerOffer` (`status`, `freshness`, `priceValidUntil`, `branchId`), `OfferRegion`, `Company` (`status`, `type`) maydonlaridan o‘qiydi; hozirgi schema draftida bu modellar yo‘q. `dealer_offers(product_id, status, freshness)` va `offer_regions(region_id, district_id)` indekslari mavjud dizaynga tayanadi; qo‘shimcha `offer_regions(offer_id, region_id)` indeksi faqat kerak bo‘lsa additive deb yozilgan.
- **API:** `GET /products`, `GET /products/:id`, `GET /products/:id/offers`, `GET /search`, `GET /offers` bir xil resolver natijasini qaytaradi. Har bir resolved offerda `scope` (`company`/`branch`) va `branchId` (company uchun null) ko‘rsatiladi; company-wide fallback branch nomini olmaydi. `lowestPrice` va price filter resolved offerning normalized price’i bo‘yicha ishlaydi; dealer count resolution’dan keyin bir marta.
- **Error/empty:** ikkala scope invalid bo‘lsa dealer ko‘rinmaydi va count’ga kirmaydi; “price on request” placeholder yo‘q.

#### 9. Owner javob berishi kerak bo‘lgan aniq savol

> “D-11/Q-03 bo‘yicha quyidagi qoidalar (out-of-stockdan tashqari matrix qatorlari) tasdiqlansinmi: eligible branch offer company-wide offer’ni override qiladi; branch expired/region’dan tashqarida/stale-hide bo‘lsa, eligible company-wide offer company attribution bilan fallback bo‘ladi; ikkala scope ham invalid bo‘lsa dealer ko‘rinmaydi?”

Agar biror qatorga boshqacha javob bo‘lsa, qaysi qator va qaysi qoida alohida yozilishi kerak. Out-of-stock qatori bu savolga kirmaydi; u Q-16 da alohida javob oladi.

- **D-11 / Q-03 owner javobi:** ____________________
- **Q-16 owner javobi (alohida, §4.3):** ____________________
- **Register §10 qatori:** `D-11 / Q-03 / Q-16`; `Owner answer` ichida `D-11/Q-03: ...` va `Q-16: ...` sub-javoblari alohida yoziladi.

#### 10. Qaror qabul qilingandan keyin acceptance criteria

1. Owner javobi Register §10 logidagi `D-11 / Q-03 / Q-16` qatorida `Owner answer` ichida `D-11/Q-03:` va `Q-16:` sub-javoblari alohida yozilgan; statuslar owner tomonidan yangilangan (bu hujjat o‘zgartirmaydi).
2. `D-11 / Q-03` owner javobi out-of-stockdan tashqari matrix qatorlari uchun olingan; Q-16 javobi alohida olingan va ikkalasi bir-biriga zid emas.
3. D-11 AD acceptance criteria 9 tasidan out-of-stockdan tashqari 8 tasi owner tomonidan tasdiqlangan versiyada (AD’dagi matn yoki owner yozma tuzatishi; tuzatish bo‘lsa alohida qayd etiladi) qabul qilingan:
   - company 15 000, branch A 14 000, ikkisi valid va region covered → 14 000 branch A attributi, dealer bir marta;
   - branch A `excluded` → 15 000 company-wide, company attribution, branch A narxi ko‘rinmaydi;
   - branch A expired → company-wide eligible bo‘lsa ko‘rinadi; bo‘lmasa dealer yo‘q va count’ga kirmaydi;
   - branch A region’dan tashqarida → company-wide eligible bo‘lsa ko‘rinadi, aks holda dealer yo‘q;
   - branch offer yo‘q, company-wide valid → company-wide ko‘rinadi;
   - ikkisi invalid → dealer natijada va count’da yo‘q, “price on request” yo‘q;
   - fixed input uchun resolver deterministic (bir xil offer ID);
   - bir company/product uchun natijada bitta price va dealer count = companies soni.
4. `branch A out_of_stock` acceptance criterion Q-16 javobiga shartli: Q-16 visibility/fallback javobi tasdiqlangandan keyin shu javobga mos yoziladi va test qilinadi; D-11/Q-03 javobi uni oldindan belgilamaydi.
5. Scenario matrix’dagi D-11/Q-03 qatorlari owner javobiga mos; stale/ODR-B03 qatori ODR-B03 javobiga mos; out-of-stock/Q-16 qatori Q-16 javobiga mos.
6. Resolver product card, offer list, comparison, search va dealer count’da bir xil ishlatilishi acceptance testida tekshirilgan.

---

### 4.3 Q-16 — Out-of-stock visibility

#### 1. Original savol va manba

- **ID:** Q-16. D-11/Q-03 bilan dependency bog‘liqligi bor va Register §10 da bitta `D-11 / Q-03 / Q-16` qatorida yuritiladi; lekin alohida owner savoli, javobi va acceptance criteria (§4.2) mavjud.
- **Register savoli:** “out-of-stock offer store search’da ko‘rinsinmi va fallback’ni to‘sadimi?”
- **Manbalar:** Register §Q-16; AD §D-11; OQ §Q-16; DB Rules §3.1; BL §3; PRODUCT_ENDPOINTS §1; TZ §§4.5–4.6, 5.4, 21; FR-044, FR-050; Gate §12.
- **Owner approval question (Register):** “D-11 matrix’dagi out-of-stock row uchun visibility hamda company-wide fallback suppression’ni tasdiqlang.”

#### 2. Mavjud hujjatlardagi faktlar

- `dealer_offers.availability_status ∈ {in_stock, out_of_stock, on_order}` dealer-declared `[FROM_TZ §5.4]`.
- Availability public visibility predicate’ga kirmaydi (DB Rules §3.1), ya’ni hozirgi default bo‘yicha out-of-stock offer ko‘rinadi.
- D-11 proposed: out-of-stock availability gate emas; out-of-stock branch offer o‘z scope’ida yutadi va label bilan ko‘rsatiladi, company-wide fallback’ga o‘tmaydi.
- OQ §Q-16 tavsiyasi: (a) label bilan ko‘rsatish va pastroq rank; (b) default yashirish, availability filter bilan qo‘shish; (c) doim yashirish. Default (a) `[PROPOSED]`.
- OQ §Q-16 eksplicit aytadi: availability display attribute, eligibility gate emas; D-11 out-of-stock branch’dan company-wide’ga fallback qilmaydi.
- D-11 edge-case 4: `out_of_stock` availability, not eligibility; branch offer “out of stock” label bilan ko‘rinadi; “Yes (filterable)”.
- **Hujjatdagi nomuvofiqlik (Fakt):** D-11 “filterable” deydi, lekin `PRODUCT_ENDPOINTS.md` `GET /search` va `GET /products/:id/offers` query ro‘yxatida availability filteri yo‘q; `SEARCH_ARCHITECTURE_REVIEW.md` filterlar ro‘yxatida availability bor. API contract’da bu filter hali yozilmagan.
- **Hujjatdagi nomuvofiqlik (Fakt):** AD §D-11 edge-case jadvalida out-of-stock branch offered “ranked lower” emas, faqat label/filter deyilgan; OQ §Q-16 (a) “rank lower” deydi. Ranking va `lowestPrice`ga ta’siri aniq emas.
- `on_order` availability holati Q-16 javobida alohida ko‘rsatilmagan; hujjat uni ham availability attribute deb yozadi.

#### 3. Hal qilinmagan biznes savollari

- Out-of-stock offer public search’da label bilan ko‘rinsinmi, default yashirilsinmi yoki faqat explicit filter bilan ko‘rinsinmi? Hujjat (a)ni tavsiya qiladi, owner tasdig‘i yo‘q.
- Out-of-stock branch offer company-wide fallback’ni to‘sinmi? D-11 tavsiyasi “ha, to‘sin”, owner tasdig‘i kerak.
- Out-of-stock offer `lowestPrice` va “cheapest” sort’da qatnashadimi? Hujjatlarda ziddiyat bor; owner javobi kerak.
- “rank lower” qanday darajada? Boshqa ranking factor’lar bilan qanday vaznlanadi? Bu biznes/ranking policy, hujjatda aniq emas.
- `on_order` ham out-of-stock bilan bir xil ko‘rinadimi yoki alohida label/filter bilanmi?
- Availability filter API’da bo‘ladimi (agar “filterable” tanlansa)? Hozir `GET /search` va `GET /products/:id/offers` query’sida yo‘q; contract qo‘shimchasini talab qiladi.

#### 4. Variantlar taqqoslanishi

| Mezon | A — label bilan ko‘rsatish (tavsiya) | B — default yashirish, filter bilan ko‘rsatish | C — doim yashirish |
|---|---|---|---|
| Store ko‘rishi | Mavjud bo‘lmagan offer ham ko‘rinadi, “out of stock” belgisi bilan | Default faqat mavjud; filter bilan to‘liq ro‘yxat | Mavjud bo‘lmagan offer umuman yo‘q |
| Inventar signali | Aniq; dealer “yo‘q” deganini yashiradi? yo‘q, ko‘rsatadi | Default ko‘rinmaydi; filterda ko‘rinadi | Yo‘qoladi; store dealer borligini bilmaydi |
| Fallback | Out-of-stock branch company fallback’ni to‘sadi (label bilan) | Hide bo‘lsa fallback ochilishi mumkin; qoida kerak | Hide bo‘lsa fallback ochilishi mumkin; qoida kerak |
| Dealer count/lowest price | Out-of-stock offer count/lowest price’ga ta’sir qiladi; alohida qoida kerak | Default count’dan chiqadi; filterda qo‘shiladi | Count’dan butunlay chiqadi |
| API/UX | Availability badge + filter (contract qo‘shilmali) | Default filter + explicit include | Eng sodda, lekin dealer signali yo‘qoladi |

*Manba: OQ §Q-16; AD §D-11 edge-case 4; Register §Q-16.*

#### 5. Tavsiya etilgan variant va sabablari

**Tavsiya: A — out-of-stock offerni label bilan ko‘rsatish; branch out-of-stock bo‘lsa company-wide fallback qilmaslik.** Sabablar:

- D-11 va OQ §Q-16 dagi hozirgi tavsiyaga mos; store inventar signalini ko‘radi.
- Branch “out of stock” degani “narx yo‘q” emas; uni company narxi bilan yashirish store’ga mavjud bo‘lmagan stockni va’da qilishi mumkin (D-11 izohi).
- Dealer offer’i butunlay yashirin qolmaydi; dealer keyin stock yangilaganda offer qaytadi.

**Shart (Tavsiya):** Owner `lowestPrice`/ranking va `on_order` bo‘yicha alohida javob berishi kerak; hujjatlardagi “rank lower” va D-11 “label only” ziddiyati yopilmasa, acceptance testi noaniq qoladi. Availability filter API’ga qo‘shilishi kerakmi — tanlovga bog‘liq.

#### 6. Qabul qilinmasa yuzaga keladigan xavflar

- **Texnik:** Public visibility predicate, resolver order, dealer count va search ranking bir-biriga mos kelmaydi; Q-16 D-11 bilan yopilmasa Gate §12 blokeri qoladi.
- **Biznes:** default hide tanlansa dealerlar stock tugaganda katalogdan yo‘qoladi; label tanlansa store mavjud bo‘lmagan narxni ko‘rishi mumkin (ayniqsa `lowestPrice`da).
- **API:** “filterable” deyilib, filter contract’da bo‘lmasa frontend/backend kelishmovchiligi yuzaga keladi.
- **Q-15:** out-of-stock branch offer branch-vs-branch tanlovida qanday qatnashishi noaniq qoladi.

#### 7. Bog‘liq qarorlar

- **Oldin:** D-11 eligibility va scenario matrix’i bilan bir vaqtda; ODR-B03 (stale alohida attribute).
- **Keyin:** Q-15 (branch tanlovi va count); search ranking; lowestPrice definition; availability filter contract.
- **Bilvosita:** FR-050 availability filter, FR-044 availability state; TZ §5.4.

#### 8. Prisma schema va API contract’ga ta’siri

- **Prisma:** yangi maydon talab qilmaydi; `DealerOffer.availabilityStatus` enum mavjud bo‘lishi kerak. Agar filter uchun index kerak bo‘lsa, alohida query performance review; hozirgi draftda `DealerOffer` yo‘q.
- **API:** `GET /search`, `GET /products`, `GET /products/:id/offers`, `GET /offers` out-of-stock offerni label/`availability` bilan qaytaradi yoki yashiradi (tanlovga mos). Response’da `availability` maydoni allaqachon misolda bor (`"availability": "in_stock"`); out_of_stock/on_order uchun label va filter query parametri (masalan, availability) contract’ga qo‘shilishi kerak, chunki hozirgi query ro‘yxatida yo‘q.
- **Ranking/count:** Tanlangan qoidaga mos `lowestPrice`, dealer count va sort yangilanadi; “label bilan ko‘rsatish” tanlansa, `lowestPrice` out-of-stock narxni o‘z ichiga olishi yoki olmasligi alohida hujjatlashtiriladi.

#### 9. Owner javob berishi kerak bo‘lgan aniq savol

> “Q-16 bo‘yicha uchta alohida javob bering: (a) Visibility — out-of-stock offer public search’da ‘out of stock’ label bilan ko‘rinsinmi, default yashirilsinmi yoki faqat explicit availability filter bilan ko‘rinsinmi? (b) Fallback suppression — out-of-stock branch offer company-wide fallback’ni to‘ssinmi (ha/yo‘q)? (c) `lowestPrice` va ‘cheapest’ sort — out-of-stock offer qatnashsinmi (ha/yo‘q/faqat pastroq rank)?”

- **Q-16 owner javobi:** (a) ____________________ (b) ____________________ (c) ____________________
- **Register §10 qatori:** `D-11 / Q-03 / Q-16`; `Owner answer` ichida `Q-16:` sub-javobi sifatida yoziladi.

#### 10. Qaror qabul qilingandan keyin acceptance criteria

1. Owner javobi Register §10 logidagi `D-11 / Q-03 / Q-16` qatorida `Q-16:` sub-javobi sifatida (a) visibility, (b) fallback suppression, (c) `lowestPrice`/ranking alohida yozilgan; Q-16 statusi owner tomonidan yopilgan.
2. Tanlangan visibility qoidasi `publicly_visible`/resolver predicate’da aniq ifodalangan va bitta joyda qo‘llangan.
3. Out-of-stock branch offer bo‘lsa, fallback suppression owner javobiga mos ishlaydi: ko‘rsatilsa fallback yo‘q; yashirilsa fallback qoidasi alohida yozilgan.
4. Store response’ida out-of-stock/on-order holati label yoki `availability` maydoni bilan to‘g‘ri ko‘rinadi; filter tanlansa API query contract’da mavjud va testda tekshirilgan.
5. `lowestPrice`, sort va dealer count owner javobiga mos; out-of-stock offer’ning `lowestPrice`ga ta’siri aniq test bilan tasdiqlangan.
6. `on_order` holati uchun ham ko‘rinish/filter qoidasi yozilgan yoki ochiq qoldirilgani qayd etilgan.
7. Q-16 `stale`dan (ODR-B03) alohida attribute sifatida tekshiriladi; biri ikkinchisini yashirmaydi.

---

### 4.4 Q-15 — Bir region’ga mos bir nechta branch offer

#### 1. Original savol va manba

- **ID:** Q-15.
- **Register savoli:** “bir company’dan qaysi branch offer store’ga ko‘rsatilishi kerak?”
- **Manbalar:** Register §Q-15; OQ §Q-15; AD §D-11; BL §3; TZ §§4.5–4.6, 14.4; DD `dealer_offers`, `offer_regions`; PRODUCT_ENDPOINTS §1.
- **Owner approval question (Register):** “Bir company’ning bir nechta eligible branch offer’i bo‘lsa, store uchun eng past narxni ko‘rsatamizmi yoki boshqa branch tanlash policy’si kerakmi?”

#### 2. Mavjud hujjatlardagi faktlar

- Bir kompaniyaning ikki filiali (masalan, Namangan va Chust) `offer_regions` orqali bitta store districtini qamrashi mumkin; har birida o‘z narxi bo‘ladi.
- D-11 “branch wins” qoidasi branch-vs-branch holatini hal qilmaydi; Q-15 shu uchun ochilgan.
- Hujjatdagi Proposed default: bitta company/product uchun bitta offer ko‘rsatish; eligible branch offer’lar orasidan eng past `normalized_price`; tie-break: eng so‘nggi `last_price_updated_at`, keyin offer `id` (deterministic).
- Company bir marta sanaladi (`count(distinct company_id)`); bir kompaniyani har branch uchun ko‘rsatish rad etilgan (OQ §Q-15 option c).
- “Nearest branch” varianti masofa/logistika ma’lumotini talab qiladi; bu ma’lumot MVP’da yo‘q (Register va OQ).
- DB Rules §1 comparison precision: tie `last_price_updated_at DESC`, keyin `company_id` — Q-15 taklifidagi “offer ID”dan farq qiladi. Bu texnik tie-break nomuvofiqligi; owner biznes savoli “lowest price yoki boshqa policy”dir.
- Q-15 schema’ga ta’sir qilmaydi; search-resolution testlariga ta’sir qiladi (Register, Gate §14).

#### 3. Hal qilinmagan biznes savollari

- Eng past narx business uchun maqbulmi, yoki store’ga eng yaqin filial muhimroqmi? “Nearest” uchun ma’lumot yo‘q; owner buni MVP scope’ga qo‘shishi mumkin emas yoki qo‘shishi mumkin (yangi scope).
- Bir nechta branch offer’dan biri `out_of_stock` bo‘lsa, tanlovda qatnashadimi? Q-16 javobiga bog‘liq; hujjatda alohida emas.
- Branchlar geografik jihatdan bir-biriga yaqin bo‘lsa, store qaysi filialni ko‘rishi kerak? Faqat narxmi yoki boshqa business ustuvorlik (masalan, asosiy filial) bormi? Hujjat javob bermaydi.
- Bir xil narx va bir xil timestamp bo‘lsa, deterministic tie-break sifatida offer ID’mi yoki boshqa maydonmi? Hujjat “offer ID” tavsiya qiladi; DB Rules `company_id` deydi. Bu texnik kelishmoq, owner biznesiga ta’sir qilmaydi, lekin acceptance’da yopilishi kerak.

#### 4. Variantlar taqqoslanishi

| Mezon | A — eng past normalized price (tavsiya) | B — eng yaqin branch | C — branch’larni alohida ko‘rsatish |
|---|---|---|---|
| Store foydasi | Store eng arzon narxni ko‘radi | Store’ga qulay joylashuv, lekin ma’lumot yo‘q | Store barcha filiallarni ko‘radi |
| Deterministikligi | Yuqori: price + timestamp + ID | Masofa manbai/geolokatsiya kerak | Ro‘yxat uzunligi/count chalkash |
| Dealer count | Company bir marta | Company bir marta | Company bir necha marta — TZ “one dealer”ga zid, rad etilgan |
| MVP mosligi | Hozirgi ma’lumot bilan ishlaydi | Yangi geodata/logistika scope | Katta UI/API o‘zgarish |
| Hujjatdagi tavsiya | Ha (Proposed) | Yo‘q (ma’lumot yo‘q) | Rad etilgan |

*Manba: OQ §Q-15 “Alternatives”; Register §Q-15; BL §3.*

#### 5. Tavsiya etilgan variant va sabablari

**Tavsiya: A — eng past normalized price; tie-break latest `last_price_updated_at`, keyin offer `id` (yoki texnik review’da kelishilgan deterministic tie-break).** Sabablar:

- Hozirgi ma’lumot bilan deterministic va test qilish oson; store eng arzon taklifni ko‘radi.
- Company bir marta sanaladi; dealer count saqlanadi.
- “Nearest branch” hozir masofa/logistika ma’lumotisiz asossiz; MVP scope’da geodata yo‘q.
- D-11 resolver bilan to‘g‘ridan-to‘g‘ri integratsiyalanadi.

#### 6. Qabul qilinmasa yuzaga keladigan xavflar

- **Texnik:** resolver query planiga bog‘liq tartib; bir xil store so‘rovida turlicha branch natijasi; search acceptance testi yozilmaydi.
- **Biznes:** eng past narxli branch uzoqroq bo‘lishi mumkin; store yetkazib berish masofasini noto‘g‘ri baholashi mumkin; aksincha nearest tanlansa, eng arzon narx ko‘rinmaydi.
- **Count:** noto‘g‘ri variant company’ni bir necha marta ko‘rsatib dealer count’ni buzadi.
- **Q-16:** out-of-stock branch tanlovda qatnashishi noaniq qoladi.

#### 7. Bog‘liq qarorlar

- **Oldin:** D-09; D-11/Q-16; D-03; D-10 (currency); ODR-B03 (stale branch candidate).
- **Keyin:** search ranking va product card acceptance testlari; `lowestPrice` va sort.
- **Texnik:** BL §3; DB Rules §1 tie-break; PRODUCT_ENDPOINTS §1.

#### 8. Prisma schema va API contract’ga ta’siri

- **Prisma:** yangi maydon talab qilmaydi. Query resolved candidates bo‘yicha `normalizedPrice` (read-time), `lastPriceUpdatedAt`, `id` bo‘yicha saralaydi; `DealerOffer` va `OfferRegion` hozirgi draftda yo‘q. Indekslar D-11 resolution query’siga tayanadi.
- **API:** `GET /products/:id/offers`, `GET /products/:id`, `GET /search`, `GET /offers` bir company uchun bitta resolved offer qaytaradi; `scope`/`branchId` tanlangan branch’ni ko‘rsatadi. Sort deterministic; company bir marta count’da. `lowestPrice` resolved offer asosida; tie-break hujjatlashtirilgan.
- **Test/contract:** fixed input uchun repeated run bir xil offer ID qaytarishi acceptance testida tekshiriladi.

#### 9. Owner javob berishi kerak bo‘lgan aniq savol

> “Bir company’ning bir nechta eligible branch offer’i bo‘lsa, store uchun eng past normalized narx ko‘rsatilsinmi (teng narxda texnik tie-break bilan), yoki boshqa branch tanlash policy’si kerakmi (masalan, eng yaqin filial — bu MVP’ga yangi geodata talab qiladi)?”

#### 10. Qaror qabul qilingandan keyin acceptance criteria

1. Owner javobi Register §10 logiga yozilgan; Q-15 statusi owner tomonidan yopilgan.
2. Bir company’ning ikki eligible branch offer’i (turli narx) berilganda eng past normalized price tanlanadi; company bir marta sanaladi.
3. Teng narxda tie-break deterministic va hujjatlashtirilgan (latest `last_price_updated_at`, keyin kelishilgan ID/tie-break); bir xil input qayta ishga tushirilganda bir xil offer ID.
4. Out-of-stock yoki stale branch offer’ning tanlovdagi roli Q-16/ODR-B03 javobiga mos; alohida test mavjud.
5. `branchId` va `scope` response’da to‘g‘ri ko‘rsatiladi; store boshqa branch narxini ko‘rmaydi.
6. Dealer count, `lowestPrice` va sort Q-15 javobiga mos testda tasdiqlangan.

---

### 4.5 Q-14 — Freshness notification cadence

#### 1. Original savol va manba

- **ID:** Q-14.
- **Register savoli:** “dealerga narx yangilash ogohlantirishi qanchalik tez-tez yuboriladi?”
- **Manbalar:** Register §Q-14; OQ §Q-14; BL §4; DB Rules §3; FR-080, FR-083; BR-023; Gate §14; TZ §§5.4, 10.
- **Owner approval question (Register):** “Freshness ogohlantirishi threshold kesilganda bir marta yuborilsinmi, daily digest bo‘lsinmi yoki ikkalasi ham ishlatilsinmi?”

#### 2. Mavjud hujjatlardagi faktlar

- TZ/Register Q-14 va FR-080 dealer’ni “price nearing stale” / “price stale” haqida ogohlantirishni talab qiladi, lekin qanchalik tez-tez yuborilishini belgilamaydi.
- FR-080: dealerga “price nearing stale, price stale” va boshqa hodisalar bo‘yicha notification yuboriladi.
- TZ baseline freshness: 0–3 fresh; 4–7 update_recommended (dealerga yangilash tavsiya etiladi); 8–14 stale (warning/hide); 15+ excluded (active search’dan chiqariladi). Thresholds admin-editable (`system_settings`).
- DB Rules §3: `update_recommended` “shown with an update prompt to the dealer”; stale “shown with clear warning or hidden”; hourly cron freshness’ni qayta hisoblaydi; price update fresh’ga qaytaradi.
- OQ §Q-14 default: (a) once per threshold crossing (7 d, 14 d), dedup threshold+offer.
- **Nomuvofiqlik (Fakt):** OQ §Q-14 “7 d, 14 d” crossing’ni yozadi, lekin DB Rules/FR-039 transition’lari 3/4 kun, 7/8 kun va 14/15 kun atrofida; FR-080 “price nearing stale” va “price stale” deydi. Qaysi threshold’larda notification yuborilishi hujjatlarda aniq emas.
- Notification model: `notifications.channel ∈ {sms, telegram, push, in_app}`, `status ∈ {queued, sent, failed, read}`; FR-083 user notification settings; AR-17 notification payload/type va preference modeli ochiq deb qayd etilgan.
- DB Rules §8: notifications hard delete after retention; Q-14 DB Freeze blocker emas (Register), lekin notification job/UX contract’iga ta’sir qiladi.
- ADR-001 `ODR-A01`: MVP bootstrap uchun umumiy cache/queue backend tanlanmagan; durable job execution, retries, idempotency talablari saqlanadi. Notification delivery DB transaction’dan tashqarida.

#### 3. Hal qilinmagan biznes savollari

- **Texnik hujjat nomuvofiqligi (owner savoli emas):** OQ §Q-14 “7 d, 14 d” crossing’ni yozadi, lekin FR-039/TZ baseline 0–3/4–7/8–14/15+ va DB Rules/FR-039 transition’lari 3/4, 7/8 va 14/15 kun atrofida; FR-080 “price nearing stale” va “price stale” deydi. Notification trigger mapping’ni Technical Lead FR-080, FR-039 va `system_settings`ga moslab yopadi.
- Cadence: threshold kesilganda bir marta, kunlik digest yoki ikkisi?
- Dedup: bir offer bir threshold uchun bir martami; dealer bir nechta offerga ega bo‘lsa bitta digest’dami yoki har offer uchun alohida xabarmi?
- Dealer price’ni yangilagach, keyingi thresholdlar uchun notification qaytadan yuboriladimi? Hujjat freshness reset deydi, notification reset aytilmaydi.
- Notification qaysi kanal(lar) orqali yuboriladi (in-app, Telegram, SMS)? Q-04 SMS/Telegram channel’i alohida ochiq; FR-083 user settings mavjud.
- Dealer notification preference’ni o‘chirsa, freshness warning’i butunlay to‘xtaydimi yoki critical stale notification majburiymi?
- `excluded` bo‘lgach dealer’ga alohida notification yuboriladimi yoki faqat oldindan ogohlantirishmi?

#### 4. Variantlar taqqoslanishi

| Mezon | A — threshold crossing’da bir marta (tavsiya) | B — daily digest | C — ikkisi ham |
|---|---|---|---|
| Dealer signali | Har muhim o‘tishda darhol xabar | Kuniga bir marta jamlangan ro‘yxat | Darhol + kunlik takror |
| Spam xavfi | Past; har threshold/offer uchun bir marta | Past, lekin kunlik ortiqcha bo‘lishi mumkin | Yuqori |
| Scheduler/dedup | Oddiy dedup key (offer + threshold) | Kunlik batch + digest content | Ikkita job va dedup murakkab |
| MVP mosligi | Eng sodda; ayni damda durable job talabi | O‘rtacha | Eng murakkab |
| Hujjatdagi tavsiya | Ha (Register, OQ) | Yo‘q | Yo‘q |

*Manba: Register §Q-14; OQ §Q-14 “Alternatives”; FR-080; BR-023.*

#### 5. Tavsiya etilgan variant va sabablari

**Tavsiya: A — threshold kesilganda bir marta yuborish (offer + threshold dedup bilan).** Sabablar:

- Dealer offer excluded bo‘lishidan oldin o‘z vaqtida ogohlantiriladi; spam kamayadi.
- Scheduler va dedup key sodda; ADR-001 deferred queue sharoitida durable job bilan amalga oshirish osonroq.
- Hujjatlardagi hozirgi tavsiyaga mos.
- Daily digest keyinroq alohida feature sifatida qo‘shilishi mumkin.

**Shart (Tavsiya):** Threshold qiymatlari TZ baseline va `system_settings` konfiguratsiyasi bo‘lib qoladi; OQ §Q-14 (7/14) va FR-039/DB Rules (3/7/14) nomuvofiqligi owner qarori emas, technical documentation defect sifatida Technical Lead tomonidan FR-080/FR-039/`system_settings` trigger mapping bilan yopiladi. Agar owner threshold siyosatini o‘zgartirmoqchi bo‘lsa, alohida qaror yoki change record kerak.

#### 6. Qabul qilinmasa yuzaga keladigan xavflar

- **Texnik:** notification job trigger’lari, dedup key va payload contract’i noaniq qoladi; Q-14 DB Freeze blocker bo‘lmasa ham Notifications/Telegram implementatsiyasini bloklaydi.
- **Biznes:** dealer stale bo‘lib qolganini bilmaydi va offer’i search’dan chiqib ketadi; yoki kunlik spam oladi.
- **Data:** yuborilgan notification’larni tejash/retention qoidasi (Q-06 bilan bog‘liq) noaniq qoladi.
- **Q-04:** notification kanali tanlanmasa, cadence ham amalda ishlamaydi.

#### 7. Bog‘liq qarorlar

- **Oldin:** ODR-B03 (stale visibility); D-07 texnik freshness thresholds; FR-080.
- **Bog‘liq:** Q-04 (SMS/Telegram channel); Q-06 (notification retention); Q-16 (availability notification’dan alohida); D-11 (stale fallback).
- **Texnik:** `notifications` jadvali, `system_settings` threshold’lari, `BACKGROUND_JOBS.md` notification worker, AR-17 payload/preferences modeli.

#### 8. Prisma schema va API contract’ga ta’siri

- **Prisma:** yangi majburiy maydon talab qilmaydi, lekin dedup uchun notification identity qanday saqlanishi texnik review’da belgilanadi (masalan, `type`, `offer_id`, `threshold` yoki alohida dedup yozuvi); hozirgi hujjatlarda AR-17 bo‘yicha `type` va `payload` untyped, preference modeli yo‘q. `Notification` modeli hozirgi Prisma draftida yo‘q.
- **API:** Dealer notification settings endpoint’i (`SCREEN_INVENTORY` da `GET/PUT /notifications/settings`) contract’i kerak; `GET /notifications` kabi ro‘yxat endpoint’i API_OVERVIEW’da `/notifications` guruhi sifatida bor. Notification response’da freshness warning turi va offer havolasi bo‘ladi.
- **Job contract:** threshold crossing event’idan notification yaratish, dedup va retry qoidasi yozilishi kerak; kanal tanlovi Q-04 ga bog‘liq.

#### 9. Owner javob berishi kerak bo‘lgan aniq savol

> “Freshness ogohlantirishi dealer’ga qanday cadence’da yuborilsin: har threshold kesilganda bir marta, kunlik digest, yoki ikkisi? Bir offer bir threshold uchun takror yuborilmasinmi?”

#### 10. Qaror qabul qilingandan keyin acceptance criteria

1. Owner javobi Register §10 logiga yozilgan; Q-14 statusi owner tomonidan yopilgan.
2. Notification trigger’lari mavjud FR-039/TZ baseline va `system_settings`ga moslangan; yangi threshold qiymatlari owner tomonidan tasdiqlangan degan da’vo yozilmaydi. `system_settings` qiymatlari o‘zgarganda xatti-harakat Technical Lead tomonidan hujjatlashtirilgan.
3. Dedup key tanlangan cadence’ga mos: bir offer + bir threshold uchun takror yuborilmasligi testda tasdiqlangan.
4. Price yangilangandan keyin keyingi sikl uchun notification qayta ishlashi yoki ishlamasligi owner javobiga mos test qilingan.
5. Notification kanali(lar)i va preference sozlamasi Q-04/FR-083 bilan bog‘langan; owner o‘chirsa xatti-harakat aniq.
6. Notification job failure/retry durable execution talabiga mos (ADR-001/ODR-A01) va DB transaction’dan tashqarida ishlashi hujjatlashtirilgan.
7. Q-14 DB Freeze blokeri emasligi saqlanadi; lekin notification contract’i implementatsiya oldidan yopilgan.

---

## 5. P1 → P2 → P3 dependency tekshiruvi

### 5.1 Grafik

```mermaid
graph TD
  D09["D-09 / Q-01<br/>branch pricing scope"] --> D01["D-01<br/>offer uniqueness"]
  D09 --> D11["D-11 / Q-03<br/>offer resolution"]
  D01 --> D11
  D03["D-03<br/>measurement & comparison"] --> B01["ODR-B01<br/>min order basis"]
  D03 --> D11
  D03 --> Q15["Q-15<br/>branch-vs-branch ranking"]
  ODRB03["ODR-B03<br/>stale visibility"] --> D11
  ODRB03 --> Q16["Q-16<br/>out-of-stock visibility"]
  D11 <--> Q16
  D11 --> Q15
  Q16 --> Q15
  D09 --> Q15
  ODRB03 --> Q14["Q-14<br/>notification cadence"]
  D10["D-10 / Q-02<br/>currency policy"] -.-> D11
  D10 -.-> Q15
  Q14 -.-> Q04["Q-04<br/>notification channel"]
```

### 5.2 Tekshiruv natijasi

| Bog‘liqlik | Holat | Izoh |
|---|---|---|
| D-09 → D-01 | **To‘g‘ri tartib** | D-01 uniqueness scope’i D-09 javobiga bog‘liq. |
| D-01 → D-11 | **To‘g‘ri tartib** | D-11 bir company/product/scope’da bitta resolved offerga tayanadi. |
| D-03 → ODR-B01 | **To‘g‘ri tartib** | ODR-B01 unit vocabulary’si D-03 modeliga tayanadi; biznes javob mustaqil. |
| D-03 → D-11 / Q-15 | **P2 P3 uchun old shart** | D-11 normalized price va Q-15 ranking D-03 javobisiz yakunlanmaydi. |
| ODR-B03 → D-11 / Q-16 | **To‘g‘ri tartib** | Stale visibility D-11 eligibility/fallback va Q-16 matrix’iga kiradi. |
| D-11 ↔ Q-16 | **Birga yopiladi** | Register: D-11 va Q-16 bitta matrix; Q-16 D-11 bilan birga hal qilinadi. |
| D-11 → Q-15 | **To‘g‘ri tartib** | Q-15 branch-vs-branch tanlovi D-11 resolverga tayanadi. |
| ODR-B03 → Q-14 | **Bog‘liq, lekin mustaqil yopilishi mumkin** | Notification cadence stale policy bilan bog‘liq; Register Q-14 ni mustaqil deydi. |
| P1 → P2 | **Majburiy emas, tavsiya etiladi** | D-03 matn jihatidan D-01/D-09 dan mustaqil, lekin bir xil schema’ga ta’sir qiladi; P1 birinchi ko‘rilishi mantiqiy. |
| P2 → P3 | **Majburiy** | D-11 va Q-15 D-03 ga tayanadi; ODR-B01 P3 ni bloklamaydi. |

**Xulosa (Fakt):** P1 → P2 → P3 ketma-ketligi hujjatlardagi dependency’larga mos. P3 ichida `ODR-B03 → D-11/Q-16 → Q-15`; `Q-14` parallel yoki oxirida yopilishi mumkin. P2 dagi `ODR-B01` P3 qarorlariga kirish sharti emas, lekin Offers/import DTO uchun D-03 bilan bir sessiyada yopilishi tavsiya qilinadi.

---

## 6. Qarorlar orasidagi ziddiyatlar va aniqlashtirishlar

Quyidagilar hujjatlarda mavjud nomuvofiqliklar yoki bir qarorning ikkinchisiga ta’siri. Ular **owner javobini talab qiladi**; bu hujjat ularni o‘zgartirmaydi.

### 6.1 Q-16 “rank lower” vs D-11 label-only

- **Fakt:** AD §D-11 edge-case 4 out-of-stock branch offer’ni label bilan, fallback’siz ko‘rsatadi, lekin “rank lower” deydi? Yo‘q — D-11 jadvalida faqat “Yes (filterable)” bor; “ranked lower” faqat stale row 2 uchun yozilgan.
- **Fakt:** OQ §Q-16 option (a) “show with label and rank lower” deydi.
- **Qaror kerak:** out-of-stock offer ranking va `lowestPrice`da qatnashadimi? Agar rank lower qilinsa, qanday? Aks holda, store “cheapest” ro‘yxatida mavjud bo‘lmagan narxni eng arzon deb ko‘rishi mumkin.

### 6.2 Q-16 “filterable” vs API contract’da availability filter yo‘q

- **Fakt:** AD §D-11 va OQ §Q-16 availability filter’ni tilga oladi; `SEARCH_ARCHITECTURE_REVIEW.md` filterlar ro‘yxatida availability bor.
- **Fakt:** `PRODUCT_ENDPOINTS.md` `GET /search` va `GET /products/:id/offers` query ro‘yxatida availability filteri yo‘q.
- **Qaror kerak:** Q-16 javobi “filter bilan” bo‘lsa, API contract’ga availability query parametri qo‘shiladi; bu owner javobi va texnik contract review’da yopiladi.

### 6.3 ODR-B03 warning vs `freshness.hide_stale` admin setting

- **Fakt:** TZ §5.4(4) “warning yoki sozlamaga muvofiq hide” deydi; DB Rules §3 stale’ni `freshness.hide_stale` setting sifatida yozadi; AD §D-11 edge-case 2/2b hide/warn’ni setting orqali modellaydi.
- **Fakt:** ODR-B03 owner’dan warning yoki hide tanlashni so‘raydi; hujjatda bu setting’ning default qiymati hali owner tasdig‘i emas.
- **Qaror kerak:** Owner qat’iy policy’ni tanlaydimi yoki default setting’ni belgilab, admin o‘zgartirishi mumkinmi? Javob D-11 2b fallback’iga kiradi.

### 6.4 D-11 stale branch + hide → company-wide fallback

- **Fakt:** AD §D-11 2b: stale branch + `hide_stale` on → company-wide offer, company attribution, fallback yes.
- **Bog‘liqlik:** Bu ODR-B03 tanloviga bog‘liq; agar ODR-B03 “hide”ni tanlasa, fallback’ning company-wide’ga o‘tishi owner tomonidan bir vaqtda tasdiqlanishi kerak. Aks holda stale branch butunlay yo‘qoladi va company offer’i ko‘rinmaydi.

### 6.5 D-01 bir offer per scope/product vs D-03 turli selling unit

- **Fakt:** D-01 uniqueness key’iga `selling_unit` kirmaydi; bir dealer bitta mahsulotga bitta scope’da faqat bitta selling unit bilan offer bera oladi.
- **Fakt:** D-03 `selling_unit`da `box`, `piece`, `kg`, `L` va boshqa birliklarni qo‘llab-quvvatlaydi; bitta offer faqat bitta selling unit va bitta price’ga ega.
- **Natija:** Dealer bir mahsulotni bir vaqtda dona va quti narxida alohida offer qilib bera olmaydi. Bu ziddiyat emas, lekin business cheklovi; owner D-01 javobida buni tasdiqlashi yoki D-01 variantini o‘zgartirishi kerak.

### 6.6 Q-14 threshold 7/14 vs freshness transition 3/7/14

- **Fakt:** OQ §Q-14 default “once per threshold crossing (7 d, 14 d)”; DB Rules §3 transition: fresh >3d → update_recommended, >7d → stale, >14d → excluded; FR-039 0–3, 4–7, 8–14, 15+; FR-080 “price nearing stale, price stale”.
- **Classification (Fakt):** Bu owner qarori emas — technical documentation defect. Threshold qiymatlari TZ baseline va `system_settings` konfiguratsiyasi (Register §ODR-B03: “yangi owner threshold qarori emas”). Technical Lead FR-080, FR-039 va `system_settings`ga mos trigger mapping’ni yopadi; owner faqat cadence’ni tanlaydi.

### 6.7 D-03 tie-break vs Q-15/DB Rules tie-break

- **Fakt:** DB Rules §1 comparison tie-break: `last_price_updated_at DESC`, keyin `company_id`.
- **Fakt:** OQ §Q-15 va D-11: latest `last_price_updated_at`, keyin offer `id`.
- **Qaror kerak:** Bu texnik tie-break nomuvofiqligi; owner Q-15 business tanlovini beradi, technical review bitta deterministic tie-break’ni tanlaydi va barcha hujjatlarda bir xil qiladi.

### 6.8 D-09 Variant C va IR-07 branch CRUD API yo‘qligi

- **Fakt:** D-09 C tanlansa branch offer yaratish uchun branch yaratish yo‘li kerak; Gate IR-07 branch CRUD API yo‘qligini HIGH deb ko‘rsatadi.
- **Natija:** C tanlansa, IR-07 yopilishi Offers module uchun prerequisite bo‘ladi. Bu owner qarori emas, lekin owner C’ni tanlaganidan keyin darhol architecture/API task ochilishi kerak.

### 6.9 D-09 “branch pricing ixtiyoriy” va Q-11 branch-scoped staff

- **Fakt:** Q-11 `company_members.branch_id` (branch-scoped staff) Open va `[DEFERRED]` deb yozilgan; D-09 branch scope bilan bog‘liq.
- **Natija:** Branch offerlar mavjud bo‘lsa ham, MVP’da staff huquqi company-wide qolishi mumkin. Bu D-09 javobini bloklamaydi, lekin branch CRUD va staff scope bir-biridan mustaqil ekani owner xulosasida yozilishi kerak.

---

## 7. Owner sessiyasi uchun qaror yozish formati (Register §10)

Register §10 dagi rasmiy format o‘zgartirilmaydi. Har bir qaror uchun aynan shu 6 ustun ishlatiladi:

| Decision ID | Decision | Owner answer | Status | Approval date | Notes |
|---|---|---|---|---|---|
| D-10 / Q-02 | MVP currency policy | APPROVED — Option A (UZS-Only MVP; Currency Column Retained) | Accepted | 2026-12-16 | Approver: Project Owner (scoped to D-10 / Q-02 only); evidence: Explicit Project Owner approval in the Owner Session conversation dated 2026-12-16. No formal session ID was assigned. Document version was not captured. Do not invent identifiers or references. Approved business rules: 1. MVP supports UZS as its only accepted currency. 2. The `currency` field is retained in the documented monetary records, including `dealer_offers`, `offer_price_history`, `plans`, and `subscription_payments`. 3. Retaining the currency field does not mean that multi-currency support is enabled in MVP. 4. Non-UZS amounts are not accepted under the MVP currency policy. 5. No automatic FX conversion or silent conversion of non-UZS values to UZS is allowed. 6. MVP price comparison and ranking operate on a single UZS currency scale; cross-currency comparison is not supported. 7. Supporting additional currencies later requires a separate policy decision and deliberate technical changes. |

| D-09 / Q-01 | Branch-specific pricing scope | APPROVED — Option C | Accepted | 2026-12-16 | Approver: Project Owner; kim yozdi = recording author, not approver; evidence: Explicit Owner approval in the Owner Session conversation dated 2026-12-16. No formal session ID was assigned. Document version was not captured. Do not invent identifiers or references. |
| D-01 | Offer Ownership & Uniqueness | APPROVED — Option A | Accepted | 2026-12-16 | Approver: Project Owner; evidence: Explicit Project Owner approval in the Owner Session conversation dated 2026-12-16. No formal session ID was assigned. Document version was not captured. Do not invent identifiers or references. Business rules: 1. One active company-wide offer per canonical product per company (branch_id IS NULL). 2. One active branch-specific offer per canonical product per branch (branch_id IS NOT NULL). 3. Different branches of the same company may publish separate offers for the same product. 4. Archived offers are excluded from active-offer uniqueness. 5. price_type is excluded from the uniqueness key. 6. Multiple simultaneous selling-unit offers for the same product within the same scope (for example, piece and box prices) are not allowed in MVP. Price tiers are deferred. 7. The company is the ownership root. A branch referenced by an offer must belong to the same company. |
| D-03 | Measurement & Price Comparison | APPROVED — Option A (Canonical Measurement & Normalized Price) | Accepted | 2026-12-16 | Approver: Project Owner; evidence: Explicit Project Owner approval in the Owner Session conversation dated 2026-12-16. No formal session ID was assigned. Document version was not captured. Do not invent identifiers or references. Business semantics: 1. Products are represented by dimension, base_unit, and base_quantity. 2. Offers are represented by selling_unit and pack_quantity where applicable. 3. Comparison units: Count → piece, Mass → kilogram, Volume → liter. 4. Only offers for the same canonical product and dimension are comparable. 5. Minimum-order quantity is a separate threshold and does not enter the normalized-price formula. 6. D-01 remains authoritative: multiple simultaneous selling-unit offers for the same product within the same scope are not allowed in MVP. Price tiers are deferred. 7. Normalized price is a derived comparison value. Read-time calculation is the approved technical direction, subject to Technical Lead verification. |
| ODR-B01 | Minimum Order Quantity Basis | APPROVED — Option A (Offer Selling Unit) | Accepted | 2026-12-16 | Approver: Project Owner; evidence: Explicit Project Owner approval in the Owner Session conversation dated 2026-12-16. No formal session ID was assigned. Document version was not captured. Do not invent identifiers or references. Business rules: 1. min_order_qty is expressed in the offer's selling_unit. 2. The value represents how many selling units the buyer must purchase at minimum. 3. No automatic conversion to product base units or another selling unit is performed. 4. Examples: 3 box means 3 boxes. If one box contains 12 pieces, 3 boxes physically contain 36 pieces. 3 piece means 3 pieces. For a 1.5 L product sold by piece, 3 pieces represent 4.5 L. 5 kg means 5 kilograms. 5. Minimum-order quantity is a separate offer threshold and does not enter normalized-price calculation. |
| ODR-B03 | Stale offer visibility |  |  |  | tasdiqlovchi (approver): Project Owner yoki formally authorized delegate; kim yozdi = recording author, not approver | evidence: session ID, document version, source map/reference; remains blank until actual approval |
| D-11 / Q-03 / Q-16 | Offer resolution and out-of-stock matrix | D-11 / Q-03: APPROVED — Recommended Option (Most-Specific Branch Offer with Company-Wide Fallback); Q-16: APPROVED — Option A (Show Out-of-Stock Offers with Availability Label) | D-11 / Q-03: Accepted; Q-16: Accepted | D-11 / Q-03: 2026-12-16; Q-16: 2026-12-16 | Approver: Project Owner (scoped to D-11 / Q-03 only); evidence: Explicit Project Owner approval in the Owner Session conversation dated 2026-12-16. No formal session ID was assigned. Document version was not captured. Do not invent identifiers or references. Business rules for D-11 / Q-03 only: 1. The most-specific eligible branch-specific offer takes precedence for the applicable user region/branch context. 2. If no eligible branch-specific offer is available, an eligible company-wide offer may be shown as a fallback. 3. A company-wide fallback must be clearly attributed as a company-wide offer, not presented as a branch-specific offer. 4. Multiple branch offers belonging to the same company must not cause that company to be counted as multiple distinct companies in the result. 5. The tie-break rule when multiple eligible branch offers exist remains a separate Q-15 decision. Approver for Q-16: Project Owner; evidence for Q-16: Explicit Project Owner approval in the Owner Session conversation dated 2026-12-16. No formal session ID was assigned. Document version was not captured. Do not invent identifiers or references. Q-16 business rules (scoped to Q-16 only): 1. Offers with `availability_status = out_of_stock` remain visible in public search results. 2. Such offers must display a clear "Out of stock" availability label. 3. Out-of-stock offers rank below offers with `in_stock` and `on_order` availability. This does not establish an ordering between `in_stock` and `on_order`. 4. An out-of-stock offer counts as a dealer result for dealer counting, while each distinct company is counted at most once for the applicable product/region result. 5. An out-of-stock offer is excluded from the lowest available price calculation. Its declared price may still be displayed with the out-of-stock label. 6. If a branch-specific offer explicitly declares `out_of_stock`, do not replace it with a company-wide fallback offer. Preserve the actual branch offer and its availability attribution. 7. This decision governs out-of-stock visibility, display, ranking, and counting. Do not change other offer eligibility rules or the D-11 / Q-03 and Q-15 selection policies. |
| Q-15 | Multiple Eligible Branch Offers / Branch Tie-Break | APPROVED — Option A (Lowest Normalized Price, then Newest Price Update, then Offer ID) | Accepted | 2026-12-16 | Approver: Project Owner; evidence: Explicit Project Owner approval in the Owner Session conversation dated 2026-12-16. No formal session ID was assigned. Document version was not captured. Do not invent identifiers or references. Approved business rules: 1. When multiple eligible branch-specific offers from the same company exist for the same canonical product and applicable user region, select exactly one winning offer for that company. 2. The primary selection criterion is the lowest normalized price. 3. If normalized prices are equal, select the offer with the newest `last_price_updated_at`. 4. If normalized prices and update timestamps are still equal, select the offer with the lowest offer `id` in ascending order (`ASC`) as the deterministic final tie-break. 5. This rule selects one branch offer per company for the applicable product/region result. It does not combine or suppress offers belonging to different companies. 6. The winning offer retains its actual branch attribution. 7. The decision does not change D-11 / Q-03 company-wide fallback semantics. 8. Q-16 out-of-stock visibility and counting behavior remain a separate decision and are not approved or changed by Q-15. |
| Q-14 | Freshness notification cadence |  |  |  | tasdiqlovchi (approver): Project Owner yoki formally authorized delegate; kim yozdi = recording author, not approver | evidence: session ID, document version, source map/reference; remains blank until actual approval |

- **`Decision ID`:** Register §10 dagi ID; `D-11 / Q-03 / Q-16` uchun bitta qator saqlanadi.
- **`Decision`:** Register §10 dagi qaror nomi (yuqoridagi jadvaldagi kabi).
- **`Owner answer`:** tanlangan variant va qisqa mazmun; `D-11 / Q-03 / Q-16` qatorida `D-11/Q-03: ...` va `Q-16: ...` sub-javoblari alohida yoziladi.
- **`Status`:** owner tomonidan yangilangan status (Register’dagi joriy status Proposed/Open/Unresolved bo‘lib qoladi; faqat owner o‘zgartiradi).
- **`Approval date`:** owner tasdig‘i sanasi; sessiya sanasi bilan bir xil bo‘lmasa, owner tasdig‘i sanasi yoziladi.
- **`Notes`:** tasdiqlovchi (`Project Owner` yoki owner vakili) va evidence (sessiya bayoni sanasi/raqami, ko‘rilgan hujjat versiyasi yoki commit, manba karta), shartlar/istisnolar hamda keyingi action shu ustunda yoziladi. “Kim yozdi” faqat kotib qaydi sifatida qo‘shilishi mumkin; u tasdiqlovchi o‘rnida emas.

**Muhim:** bu hujjat hech bir qatorni to‘ldirmaydi; Register §10 log hozircha bo‘sh va owner javohlari yozilmagan.

---

## 8. Ochiq dalillar va cheklovlar

1. **Source code va schema o‘zgartirilmagan:** faqat shu yangi hujjat yozildi; `apps/api/prisma/schema.prisma`, migration, ADR statuslari va boshqa hujjatlarga tegilmadi.
2. **Prisma drafti:** hozirgi draft faqat 10 ta Identity/Tenancy modelini saqlaydi; `Product`, `DealerOffer`, `OfferRegion`, `SystemSetting`, `Notification` modellari yo‘q. Shuning uchun §2–§4 dagi Prisma ta’siri kelajakdagi model uchun tavsiya, hozirgi draftda o‘zgarish emas.
3. **TZ asl PDF repository’da yo‘q:** TZ iqtiboslari Register/AD/DB Rules/FR/BR orqali olingan. TZ §5.4(4) va §14.4 matni Register va hujjatlarda keltirilgan; to‘liq PDF bu auditda ochilmadi.
4. **Ba’zi savollar hujjatlarda ochiq:** Q-15 “nearest branch” ma’lumoti yo‘qligi; Q-14 threshold’lar nomuvofiqligi; Q-16 ranking/`lowestPrice` va availability filter API’si; ODR-B03 setting vs policy — bular owner javobisiz to‘ldirilmadi.
5. **Status o‘zgarmadi:** barcha 9 karta joriy statusida qoldi (D-09, D-01, D-03, D-11, Q-03 Proposed; Q-15, Q-16, Q-14 Open; ODR-B01, ODR-B03 Unresolved).

---

## 9. Sessiyadan keyingi keyingi 3 task (Tavsiya)

1. **Owner javoblarini Register §10 logiga o‘tkazish va hujjatlarni sinxronlash:** P1–P3 bo‘yicha 9 ID, shu jumladan `D-11 / Q-03 / Q-16` bitta qator; AD/OQ statuslari va ziddiyatlar §6 bo‘yicha tuzatishlar owner tomonidan tasdiqlansin.
2. **Technical closure uchun P1–P3 natijalarini kirish qilish:** D-09/D-01 bo‘yicha uniqueness + branch contract; D-03/ODR-B01 bo‘yicha measurement + min-order contract; ODR-B03/D-11/Q-15/Q-16 bo‘yicha resolver + visibility + ranking contract; IR-07 (agar C/B), IR-08, IR-06 bilan bog‘lash.
3. **Database Freeze precondition yangilash:** D-01, D-03, D-09, D-11 va ODR-B01 yopilgach, qolgan blokerlar (IR-02, IR-03, IR-08, IR-09, IR-12, IR-13, D-07, D-10, Q-11, Q-06/Q-10, search projection) bo‘yicha aniq holatni qayta baholash; Database Freeze verdictini o‘zgartirmasdan oldin barcha precondition’lar yozma tasdiqlansin.
