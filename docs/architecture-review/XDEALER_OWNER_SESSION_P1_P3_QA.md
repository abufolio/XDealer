# XDealer — P1–P3 Owner Session hujjati mustaqil QA tekshiruvi

- **Tekshirilgan hujjat:** `docs/architecture-review/XDEALER_OWNER_SESSION_P1_P3.md` (988 satr, 2026-12-16).
- **QA sanasi:** 2026-12-16
- **Rol:** mustaqil Principal Software Architect / Architecture Governance Reviewer.
- **Rejim:** READ-ONLY. Faqat shu QA hujjati yaratildi; tekshirilgan hujjat, ADR, schema, migration, source code va boshqa hujjatlar o‘zgartirilmadi. Owner qarorlari tasdiqlanmadi.
- **Asosiy manbalar:** `OWNER_DECISION_REGISTER.md` (keyingi o‘rinlarda **Register**), `ARCHITECTURE_DECISIONS.md` (**AD**), `OPEN_QUESTIONS.md` (**OQ**), `IMPLEMENTATION_READINESS_GATE.md` (**Gate**), `DATABASE_RULES.md` (**DB Rules**), `BUSINESS_LOGIC.md` (**BL**), `DATA_DICTIONARY.md` (**DD**), `DEALER_ENDPOINTS.md`, `PRODUCT_ENDPOINTS.md`, `API_CONVENTIONS.md`, `ERROR_HANDLING.md`, `FUNCTIONAL_REQUIREMENTS.md` (**FR**), `BUSINESS_REQUIREMENTS.md` (**BR**), `XDEALER_OWNER_DECISIONS_CLOSURE_PLAN.md` va `XDEALER_MVP_READINESS_REPORT.md`.

---

## 0. Yakuniy baho

| Bo‘lim | Natija |
|---|---|
| Umumiy QA verdikti | **PASS WITH ISSUES** |
| Critical topilmalar | **0** |
| High topilmalar | **4** |
| Medium topilmalar | **7** |
| Low topilmalar | **4** |
| Owner sessiyasiga tayyorlik | **NOT READY AS-IS** — quyidagi majburiy tuzatishlar sessiyadan oldin bajarilishi kerak |

**Qisqa xulosa:** hujjat 9 qarorning IDlari, asl savollari, asosiy faktlari, variantlari va acceptance criteria bo‘yicha kuchli tayyorlangan. Lekin `D-11/Q-03/Q-16` bo‘yicha owner savoli qo‘shma va Q-16 qarorini D-11 ichiga singdirgan; Q-14 noto‘g‘ri ravishda yangi threshold qarorini owner’ga yuklaydi; D-03 savoliga Register’da bo‘lmagan multipack qarori qo‘shilgan; Register §10 uchun taklif qilingan formatda `Decision`, `Status`, `Approval date`, tasdiqlovchi va evidence maydonlari to‘liq emas. Shuningdek ikkita API xato statusi manbaga zid ko‘rsatilgan. Shu sababli hujjat hozirgi holatida sessiyaga bevosita qo‘yilmasligi kerak.

---

## 1. 10 ta tekshiruv bo‘yicha natija

| # | Tekshiruv | Natija | Izoh |
|---|---|---|---|
| 1 | 9 qaror ID va asl savollari Register bilan mosligi | **PASS** | D-09/Q-01, D-01, D-03, ODR-B01, ODR-B03, D-11/Q-03, Q-16, Q-15, Q-14 — barchasi Register’da mavjud va asl savollar to‘g‘ri keltirilgan. D-11/Q-03/Q-16 bitta §10 qatorida yuritilishi ham Register’ga mos. |
| 2 | Faktlarni manba hujjat bilan solishtirish | **PASS WITH ISSUES** | Asosiy faktlar to‘g‘ri, lekin `OFFER_DUPLICATE` statusi, `OFFER_UNIT_NOT_COMPARABLE` statusi va `GET /products` dagi `minOrder` filteri bo‘yicha faktik xatolar bor (M-01…M-03). |
| 3 | Tavsiya va savollarga manbada yo‘q biznes talabi kiritilmaganligi | **PASS WITH ISSUES** | D-03 savoliga multipack qarori qo‘shilgan (H-04); Q-14 savoliga threshold qarori qo‘shilgan (H-02); ODR-B01 tavsiya A manbada tavsiya emas (M-03). |
| 4 | Variantlar aniq farqlanishi va muhim variantlar tashlanmaganligi | **PASS WITH ISSUES** | Barcha 9 qarorda 3 tadan variant bor. D-11 da manbada muhokama qilingan “no fallback” varianti alohida taqqoslanmagan (M-05). |
| 5 | Dependency tartibi | **PASS WITH ISSUES** | D-09 → D-01, D-03 → ODR-B01, ODR-B03 → D-11/Q-16 → Q-15, Q-14 bog‘liqligi to‘g‘ri ko‘rsatilgan. Lekin D-11 va Q-16 o‘rtasidagi ikki tomonlama bog‘liqlik va “D-11/Q-03 → Q-16” ketma-ketligi grafikda va matnda bir xil emas (M-04). P1 → P2 majburiy emasligi to‘g‘ri izohlangan. |
| 6 | Prisma schema va API contract ta’siri; taxminlarni fakt sifatida ko‘rsatish | **PASS WITH ISSUES** | Prisma draftida tegishli modellar yo‘qligi to‘g‘ri aytilgan. API ta’sirida 3 ta ortiqcha yoki xato tasdiq bor (M-01…M-03, M-06, M-07). |
| 7 | Acceptance criteria o‘lchanadigan va tekshiriladiganligi | **PASS WITH ISSUES** | Aksariyat mezonlar test qilinadigan. D-11/Q-16 mezonlari bir-biriga bog‘langan va Q-16 javobiga shartli; Register yozuvi mezonlari to‘liq emas (H-01, H-03). |
| 8 | 9 ta ziddiyatning manbaga mosligi | **PASS WITH ISSUES** | 9 ta ziddiyatning hammasi manbada izlanadi. 6.6 dagi xulosaning qismi noto‘g‘ri — threshold’ni owner qaroriga aylantiradi (H-02). 6.9 kontekst, qat’iy ziddiyat emas. |
| 9 | Owner savollari bitta ma’noli va javob berishga yaroqli ekani | **PASS WITH ISSUES** | D-09, D-01, ODR-B01, ODR-B03, Q-15 savollari yaroqli. D-11, Q-16, Q-14, D-03 savollari qo‘shma yoki qo‘shimcha qaror kiritadi (H-01, H-02, H-04). |
| 10 | Register §10 yozuvlari uchun ID, javob, sana, tasdiqlovchi, evidence | **FAIL** | Taklif qilingan format Register §10 ustunlariga to‘liq mos emas; tasdiqlovchi va evidence maydonlari yo‘q (H-03). |

---

## 2. Critical topilmalar

**Yo‘q.** Hujjatda noto‘g‘ri yoki xavfli darajada qarorni oldindan tasdiqlaydigan topilma aniqlanmadi. Barcha qarorlar Proposed/Open/Unresolved holatida qoldirilgan.

---

## 3. High topilmalar (sessiyadan oldin majburiy tuzatish)

### H-01 — D-11, Q-03 va Q-16 uchun owner savollari qo‘shma; alohida javob va acceptance ajratilmagan

- **Joy:** `XDEALER_OWNER_SESSION_P1_P3.md` 496, 518, 579, 587–597, 674, 693-satrlar.
- **Manba:**
  - Register §D-11/Q-03/Q-16 (189–228) — D-11 card “Q-16 bilan birga hal qilinishi kerak” deydi; Q-16 card (397–410) alohida savolga ega.
  - Register §10 (1430–1436) — `D-11 / Q-03 / Q-16` uchun bitta log qatori bor.
  - Register §12 (1492) — “no final outcome until owner completes relevant scenario rows. Hidden out-of-stock offer’s effect on fallback is expressly unresolved.”
  - AD §D-11 acceptance criteria 1–9 (735–750).
- **Dalil:** target 579-satrdagi owner savoli bitta “ha/yo‘q” ichida 4 ta qarorni birlashtiradi: branch override; expired/region/stale-hide fallback; out-of-stock branch label + no fallback; both invalid. Target 674-satrdagi Q-16 savoli esa 3 ta alohida savol beradi: visibility, fallback suppression, `lowestPrice`/`cheapest` sort. Target 593-satrdagi D-11 acceptance criterion “branch A `out_of_stock` → label bilan branch narxi, company fallback yo‘q” Q-16 qaroriga bog‘liq. Agar owner Q-16 bo‘yicha “hide”ni tanlasa, D-11 acceptance criterion 2 avtomatik bajarilmaydi.
- **Nega muhim:** Register bitta log qatorini talab qiladi, lekin bu D-11 va Q-16 alohida qaror emas degani emas. Bitta qo‘shma “ha” javobi qaysi matrix qatoriga tegishli ekanini aniqlab bo‘lmaydi. Keyinchalik bu noaniqlik resolver, search va count testlarida ziddiyatga olib keladi.
- **To‘g‘ri shakl:**
  - Logda bitta `D-11 / Q-03 / Q-16` qatori saqlansin, lekin `Owner answer` ichida alohida sub-javoblar yozilsin: `D-11/Q-03: ...`, `Q-16: ...`.
  - D-11 savoli: “D-11 matrix’ining out-of-stockdan tashqari qatorlari bo‘yicha qoida tasdiqlansinmi: eligible branch company-wide’ni override qiladi; branch expired/region’dan tashqarida/stale-hide bo‘lsa eligible company-wide company attribution bilan fallback bo‘ladi; ikkala scope invalid bo‘lsa dealer ko‘rinmaydi?”
  - Q-16 savoli alohida: (a) visibility — label bilan / default hide / explicit filter; (b) out-of-stock branch company-wide fallback’ni to‘sadimi — ha/yo‘q; (c) `lowestPrice`/ranking’da qatnashadimi — ha/yo‘q/faqat pastroq rank.
  - Acceptance: D-11 mezonlari Q-16 javobiga shartli yozilsin; Q-16 o‘z mezonlariga ega bo‘lsin.
- **Majburiy tuzatish:** H-01 sessiyadan oldin bajarilishi shart.

### H-02 — Q-14 owner savoli cadence o‘rniga yangi freshness threshold qarorini kiritadi

- **Joy:** `XDEALER_OWNER_SESSION_P1_P3.md` 844, 868–870, 934–937-satrlar.
- **Manba:**
  - Register §Q-14 (365–379) — savol faqat cadence: “threshold kesilganda bir marta, daily digest yoki ikkalasi?”
  - Register §ODR-B03 (420–429) — TZ baseline 0–3/4–7/8–14/15+ kun `system_settings` konfiguratsiyasi; “yangi owner threshold qarori emas”.
  - DB Rules §3 (152–176) — threshold’lar `system_settings`da, admin-editable; freshness derived field.
  - FR-038, FR-039 (65–66) va FR-080 (142).
- **Dalil:** target 844-satrda owner’dan “qaysi threshold’larda (masalan, yangilash tavsiya etilganda, stale bo‘lganda, excluded arafasida)” yuborilishini so‘raydi. Target 868-satrda “Owner qaysi threshold’larda xabar olishni aniq belgilashi kerak (masalan, 4-kun, 8-kun, 14-kun yoki 7/14)” deydi. Target 935-satrda esa “Bu owner javobida aniq yozilishi kerak” deydi.
- **Nega muhim:** Bu ODR-B03/freshness age siyosati va D-07 texnik modelini aralashtiradi. Hujjat o‘zi boshqa joyda threshold’larni “yangi owner qarori emas” deb to‘g‘ri yozgan (target ODR-B03 bo‘limi). Q-14 javobi shu sababli “cadence”dan “threshold qiymatlari”ga siljiydi. Bu manbada yo‘q yangi biznes qarorini kiritadi.
- **To‘g‘ri shakl:**
  - Owner savoli: “Freshness ogohlantirishi dealer’ga qanday cadence’da yuborilsin: har threshold kesilganda bir marta, kunlik digest, yoki ikkisi? Bir offer bir threshold uchun takror yuborilmasinmi?”
  - Threshold’lar bilan bog‘liq nomuvofiqlik (OQ Q-14 “7/14” vs FR-039/DB Rules 3/7/14) alohida **technical documentation defect** sifatida yozilsin: Technical Lead FR-080, FR-039 va `system_settings`ga mos trigger mapping’ni yopadi; agar owner threshold siyosatini o‘zgartirmoqchi bo‘lsa, alohida qaror/change record kerak.
  - Acceptance criterion 2: “notification trigger’lari mavjud FR-039/TZ baseline va `system_settings`ga moslangan”; yangi threshold qiymatlari tasdiqlangan degan da’vo bo‘lmasin.
- **Majburiy tuzatish:** H-02 sessiyadan oldin bajarilishi shart.

### H-03 — Register §10 uchun taklif qilingan yozuv formati to‘liq emas

- **Joy:** `XDEALER_OWNER_SESSION_P1_P3.md` 959–969-satrlar.
- **Manba:** Register §10 (1428–1436) — jadval ustunlari: `Decision ID | Decision | Owner answer | Status | Approval date | Notes`.
- **Dalil:** target jadvali: `ID | Sana | Owner javobi | Shartlar/istisnolar | Kim yozdi | Keyingi action`.
  - `Decision` (qaror nomi) yo‘q.
  - `Status` yo‘q.
  - `Approval date` aynan yo‘q; “Sana” qaysi sana ekani noaniq (sessiya sanasimi, approval sanasimi).
  - “Tasdiqlovchi” yo‘q; “Kim yozdi” kotib bo‘lishi mumkin, owner tasdig‘i emas.
  - “Evidence” yo‘q; qaysi sessiya bayoni, hujjat versiyasi yoki commitga tayanishi yozilmagan.
- **Nega muhim:** Owner sessiyasidan keyin qaror qayta topilmasa yoki kim tasdiqlagani noma’lum bo‘lsa, governance izi buziladi. Register §10 ning mavjud ustunlarini o‘zgartirish alohida register o‘zgarishi; hozirgi format unga mos emas.
- **To‘g‘ri shakl:**
  - Register §10 dagi aynan 6 ustun ishlatilsin: `Decision ID`, `Decision`, `Owner answer`, `Status`, `Approval date`, `Notes`.
  - `Notes` ichida: tasdiqlovchi (`Project Owner` yoki owner vakili), evidence (sessiya bayoni sanasi/raqami, ko‘rilgan hujjat versiyasi yoki commit, manba karta), shartlar va keyingi action yozilsin.
  - Agar alohida approval akti bo‘lsa, `Notes`da unga havola berilsin; “Kim yozdi” faqat kotib sifatida qo‘shimcha qayd bo‘lishi mumkin, tasdiqlovchi o‘rnida emas.
- **Majburiy tuzatish:** H-03 sessiyadan oldin bajarilishi shart.

### H-04 — D-03 owner savoliga Register’da bo‘lmagan multipack qarori qo‘shilgan

- **Joy:** `XDEALER_OWNER_SESSION_P1_P3.md` 301-satr (shuningdek 266–268-satrlardagi ochiq savol).
- **Manba:**
  - Register §D-03 (131–145) — yagona owner savoli: “Store narxlarni mahsulot dimension’iga mos ravishda dona, kilogramm yoki litr narxida ko‘rsin va box tarkibini hisobga olsinmi?”
  - AD §D-03 (185–190) — `12 × 1.5 L multipack (if sold as one item)` alohida product bo‘lishi mumkin; model ikkala holatni ham ifodalaydi.
  - Gate §5.4 / IR-08 — D-03 biznes ma’nosi va texnik formula/precision alohida.
- **Dalil:** target 301-satrda asl savolga ikkinchi jumla qo‘shilgan: “Bir xil mahsulotning multipack’i alohida mahsulot sifatida emas, box offer sifatida ifodalanishi qabul qilinadimi?” Bu Register’dagi D-03 savolida yo‘q. Hujjatning o‘zi 266-satrda multipack alohida product yoki box offer ekanini ochiq savol deb belgilagan.
- **Nega muhim:** Owner “ha” desa, bu D-03 comparison javobi bilan birga alohida katalog modeli qarorini ham tasdiqlagan bo‘ladi. Keyinchalik bu yangi biznes talab sifatida iqtibos qilinishi mumkin. D-03 card bunday javobni so‘ramaydi.
- **To‘g‘ri shakl:**
  - D-03 owner savoli Register’dagi shaklda qoldirilsin: “Store narxlarni mahsulot dimension’iga mos ravishda dona, kilogramm yoki litr narxida ko‘rsin va box tarkibini hisobga olsinmi?”
  - Multipack product-vs-offer savoli alohida “technical clarification / new decision candidate” sifatida yozilsin; owner D-03 javobida unga javob bermasin. Agar owner uni hal qilmoqchi bo‘lsa, alohida ID yaratilsin.
- **Majburiy tuzatish:** H-04 sessiyadan oldin bajarilishi shart.

---

## 4. Medium topilmalar

### M-01 — `OFFER_DUPLICATE` HTTP statusi manbaga zid tarzda “hali tasdiqlanmagan” deb ko‘rsatilgan

- **Joy:** `XDEALER_OWNER_SESSION_P1_P3.md` 119-satr.
- **Manba:** `docs/backend/ERROR_HANDLING.md` 37 va 141-satrlar — `OFFER_DUPLICATE | 409 | Duplicate offer in the same scope (company-wide or branch)`. `API_CONVENTIONS.md` §2.1 ODR-E01…E08 approved; 409 default `CONFLICT`. Gate / readiness report ODR-E01…E07 implemented.
- **Dalil:** target “aniq HTTP status ODR-E contract bilan yakuniy tasdiqlanadi” deydi. Aslida status allaqachon `409` deb hujjatlashtirilgan.
- **Ta’sir:** API contract review’da allaqachon yopilgan statusni qayta ochadi; owner hujjatiga noto‘g‘ri dalil tushadi.
- **Tuzatish:** “`OFFER_DUPLICATE` = HTTP 409 (ERROR_HANDLING §3; ODR-E contract)” deb yozilsin; “kelajakda tasdiqlanadi” iborasi olib tashlansin.

### M-02 — D-03 API ta’sirida noto‘g‘ri error varianti ko‘rsatilgan

- **Joy:** `XDEALER_OWNER_SESSION_P1_P3.md` 296-satr.
- **Manba:** `docs/backend/ERROR_HANDLING.md` 38 va 143-satrlar — `OFFER_UNIT_NOT_COMPARABLE | 422 | Unit conversion impossible`. `OFFER_PRICE_INVALID | 422`. `API_CONVENTIONS.md` §2.1: DTO validation 400 `VALIDATION_FAILED`; business rule 422.
- **Dalil:** target “noto‘g‘ri dimension/unit kombinatsiyasi `400 VALIDATION_FAILED` yoki `422` business rule bilan rad etiladi” deydi. Manbada aniq feature code bor: `OFFER_UNIT_NOT_COMPARABLE` (422).
- **Ta’sir:** Implementator 400 yoki umumiy 422 ishlatishi mumkin; API contract va error katalogi ziddiyatga tushadi.
- **Tuzatish:** “Mos kelmaydigan dimension/unit kombinatsiyasi `422 OFFER_UNIT_NOT_COMPARABLE` bilan rad etiladi; noto‘g‘ri/ill-typed DTO maydoni `400 VALIDATION_FAILED`” deb ajratilsin.

### M-03 — ODR-B01 bo‘yicha `GET /products` filtri xato va “dealer formasi” manbada yo‘q

- **Joy:** `XDEALER_OWNER_SESSION_P1_P3.md` 330, 358-satrlar.
- **Manba:**
  - `docs/api/PRODUCT_ENDPOINTS.md` 13-satr — `GET /products` query: `page`, `limit`, `categoryId`, `brandId`, `q`, `sort`; `minOrder` yo‘q.
  - `PRODUCT_ENDPOINTS.md` 94-satr — `GET /search` query’sida `minOrder` bor.
  - `API_CONVENTIONS.md` 77-satr — umumiy filter ro‘yxatida `minOrder` bor.
  - Readiness report §4.4 / 4.3 — dealer cabinet sahifalari yo‘q; faqat landing mavjud; dealer offer formasi implementatsiya qilinmagan.
  - Register §ODR-B01 (539–553) — manbada tavsiya yo‘q; owner ma’noni tanlaydi, Technical Lead keyin storage/conversion/validation belgilaydi.
- **Dalil:** target 330-satr “`GET /search` va `GET /products` query’sida `minOrder` filteri bor” deydi; `GET /products` da yo‘q. Target 358-satr “dealer formasi shu yo‘nalishda” deydi; bunday forma hozir mavjud emas. Shuningdek target ODR-B01 uchun A variantini tavsiya qiladi, holbuki manbada hech qanday tavsiya yo‘q va API misoli faqat illustrativ.
- **Ta’sir:** Owner’ga “ma’lumot shu yo‘nalishni ko‘rsatmoqda” degan taassurot beradi; aslida bu arxitektorning yangi taklifi. Noto‘g‘ri endpoint contract ham keyingi API taskka o‘tishi mumkin.
- **Tuzatish:** “`GET /search` va `API_CONVENTIONS` umumiy filterlarida `minOrder` bor; `GET /products` da hozircha yo‘q” deb yozilsin. “Dealer formasi” iborasi olib tashlansin yoki “kelajakdagi dealer offer formasi uchun mo‘ljal” deb aniq belgilansin. A varianti “yangi arxitektura tavsiyasi, manbada tasdiq yo‘q” deb belgilansin.

### M-04 — D-11 va Q-16 dependency grafigi so‘ralgan ketma-ketlikni aniq ko‘rsatmaydi

- **Joy:** `XDEALER_OWNER_SESSION_P1_P3.md` 876–895-satrlar (mermaid), 897–908-satrlar (jadval).
- **Manba:** Register §D-11/Q-03/Q-16 (189–228); Register §9 (1400); Register §10 (1436) — bitta qator; AD §D-11; OQ §Q-16.
- **Dalil:** mermaid’da `ODRB03 --> D11`, `ODRB03 --> Q16`, `D11 <--> Q16` bor; matnda esa “ODR-B03 → D-11/Q-16 → Q-15” deb yozilgan. So‘ralgan tekshiruv ketma-ketligi `ODR-B03 → D-11/Q-03 → Q-16 → Q-15`. Hujjat D-11 va Q-16 ni bir vaqtda ko‘rsatadi, lekin Q-16 alohida qaror sifatida D-11 eligibility qaroridan keyin javob berilishini aniq ajratmaydi.
- **Ta’sir:** Sessiya tartibi noaniq bo‘ladi; Q-16 javobi D-11 out-of-stock qatoriga ta’sir qilishi mumkin.
- **Tuzatish:** Matnda: “D-11/Q-03 eligibility va fallback qoidasi avval muhokama qilinadi; Q-16 shu qoida doirasida out-of-stock visibility/fallback uchun alohida javob beradi; Q-15 ikkalasidan keyin.” Mermaid’da `D11 --> Q16`, `Q16 --> Q15` va Q-16 ning D-11’ga qayta ta’siri izoh bilan ko‘rsatilsin.

### M-05 — D-11 variantlar jadvalida manbadagi “no fallback” varianti yo‘q

- **Joy:** `XDEALER_OWNER_SESSION_P1_P3.md` D-11 bo‘limi 4-jadval (taxminan 537–545-satrlar).
- **Manba:** AD §D-11 “Fallback policy — business consequences” (690–710) — “The alternative (no fallback) would hide a dealer that still sells...”; “The alternative (show both) would break one price per dealer...”. OQ §Q-03 alternativalari (74–82).
- **Dalil:** target jadvalida 3 variant: company-wide always; branch unconditional; eligible branch + scope-limited fallback. Manbada alohida muhokama qilingan “eligible branch wins, company-wide fallback yo‘q” varianti alohida qator sifatida ko‘rsatilmagan. “Show both” ham matnda bor, lekin jadvalda yo‘q.
- **Ta’sir:** Owner fallback’siz qat’iyroq variantni ko‘rmaydi; qaror taqqoslash to‘liq bo‘lmaydi.
- **Tuzatish:** Jadvalga “3b — eligible branch only, no fallback” va “3c — show both” qatorlarini yoki tavsiya etilgan variant izohida ularning nega rad etilganini qo‘shish.

### M-06 — Q-15 API ta’sirida product summary endpointlari resolved offer qaytaradi deb ortiqcha da’vo

- **Joy:** `XDEALER_OWNER_SESSION_P1_P3.md` Q-15 §8 (taxminan 735-satr).
- **Manba:** `docs/api/PRODUCT_ENDPOINTS.md` 9–38 (`GET /products`, `GET /products/:id` product summary: dealerCount, lowestPrice, lastPriceUpdatedAt; `scope`/`branchId` yo‘q); 49–78 (`GET /products/:id/offers` resolved offers with scope/branchId); AD §D-11 (725–740) API exposes scope/branchId of resolved offer.
- **Dalil:** target “`GET /products/:id/offers`, `GET /products/:id`, `GET /search`, `GET /offers` bir company uchun bitta resolved offer qaytaradi; `scope`/`branchId` tanlangan branch’ni ko‘rsatadi” deydi. `GET /products` va `GET /products/:id` hozirgi contractda product summary qaytaradi, alohida resolved offer ro‘yxati emas.
- **Ta’sir:** Frontend/backend `GET /products/:id` dan `branchId` kutishi mumkin; contract o‘zgarmagan holda test buziladi.
- **Tuzatish:** Endpointlar bo‘yicha ajratilsin: summary endpointlarda `lowestPrice`/`dealerCount` resolved offerdan hisoblanadi, `scope`/`branchId` hozirgi contractda faqat offer ro‘yxatida; qo‘shish kerak bo‘lsa alohida API contract change.

### M-07 — D-01 import preview va duplicate handling manbada talab sifatida yozilmagan

- **Joy:** `XDEALER_OWNER_SESSION_P1_P3.md` 204-satr.
- **Manba:** `DEALER_ENDPOINTS.md` import §6 (130–140) — confirm errors `IMPORT_ROW_INVALID`, `PLAN_LIMIT_REACHED`; duplicate preview talabi yo‘q. `BL §8` import pipeline — duplicate product matching, price/units/min order validation; offer duplicate preview aniq yozilmagan. `DB Rules §5.1` merge conflict `PRODUCT_MERGE_CONFLICT` boshqa holat.
- **Dalil:** target “Import preview duplicate’ni confirm oldidan ko‘rsatishi kerak” deydi. Bu D-01 uniqueness’dan kelib chiqadigan mantiqiy texnik taklif, lekin manbada requirement/contract sifatida yo‘q.
- **Ta’sir:** Texnik taklif hujjatdagi talabdek o‘qilishi mumkin.
- **Tuzatish:** “Texnik tavsiya: import preview duplicate’ni confirm oldidan ko‘rsatishi kerak; bu API contractda hali yozilmagan” deb belgilansin; yoki implementatsiya oldidan alohida contract task ochilsin.

---

## 5. Low topilmalar

### L-01 — 6.1 dagi savol-uslub faktik ko‘rinishga aralashgan

- **Joy:** `XDEALER_OWNER_SESSION_P1_P3.md` 913-satr.
- **Manba:** AD §D-11 edge-case 4 (677–685); OQ §Q-16 (206–218).
- **Dalil:** “...lekin ‘rank lower’ deydi? Yo‘q — D-11 jadvalida faqat ‘Yes (filterable)’ bor...” — bu ritorik savol; fakt satri sifatida aniq emas.
- **Tuzatish:** “AD §D-11 edge-case 4 out-of-stock branch offer’ni label bilan, fallback’siz va ‘filterable’ deb ko‘rsatadi; ‘rank lower’ iborasi D-11 jadvalida yo‘q, u faqat OQ §Q-16 (a) variantida bor.” deb yozilsin.

### L-02 — Q-14 manba iqtibosi zaif

- **Joy:** `XDEALER_OWNER_SESSION_P1_P3.md` 780-satr (Q-14 §2 birinchi fakt).
- **Manba:** BR-023 price freshness display’ni yozadi; FR-080 dealer notification’ni aniq talab qiladi; Register Q-14 TZ va dealer notification talabini qayd etadi.
- **Dalil:** target “TZ va BR-023 dealer’ni offer excluded bo‘lishidan oldin ogohlantirishni talab qiladi” deydi. BR-023 da dealer notification haqida aniq gap yo‘q; bu FR-080 va Register Q-14 orqali asoslanadi.
- **Tuzatish:** “TZ/Register Q-14 va FR-080 dealer’ni price nearing stale / price stale haqida ogohlantirishni talab qiladi” deb manba aniqlashtirilsin.

### L-03 — D-11 acceptance criteria tahriri noaniq

- **Joy:** `XDEALER_OWNER_SESSION_P1_P3.md` 587-satr.
- **Manba:** AD §D-11 acceptance criteria 1–9 (735–750).
- **Dalil:** “D-11 AD acceptance criteria 9 tasi o‘zgartirilmasdan yoki owner tuzatishi bilan qabul qilingan” — “o‘zgartirilmasdan yoki o‘zgartirish bilan” bir vaqtda noaniq.
- **Tuzatish:** “Owner tomonidan tasdiqlangan versiya (AD’dagi 9 mezon yoki owner yozma tuzatishi) qabul qilinadi; tuzatish bo‘lsa, u alohida qayd etiladi.” deb yozilsin.

### L-04 — 6.9 Q-11 D-09 uchun qat’iy ziddiyat emas

- **Joy:** `XDEALER_OWNER_SESSION_P1_P3.md` 947-satr.
- **Manba:** DD `company_members` (126–145) `[DEFERRED] branch_id ... see Q-11`; Register §Q-11 (OQ va Register).
- **Dalil:** target Q-11 ni D-09 bilan ziddiyat ro‘yxatiga qo‘shgan, lekin o‘zi “D-09 javobini bloklamaydi” deydi. Bu kontekstual bog‘liqlik, ziddiyat emas.
- **Tuzatish:** Uni “ziddiyat” ro‘yxatidan “muhokamada aytilishi kerak bo‘lgan bog‘liqlik” bo‘limiga o‘tkazish.

---

## 6. Owner savollarining to‘g‘ri shakllari (qisqacha)

| ID | Target’dagi muammo | To‘g‘ri savol shakli |
|---|---|---|
| D-09 / Q-01 | Asosiy savol yaroqli; qo‘shimcha hudud savoli alohida aniqlashtirish | “MVP’da company-wide offer har doim mumkin bo‘lib, branch-specific offer faqat ixtiyoriy narx override sifatida ishlatiladimi? Agar yo‘q bo‘lsa, qaysi dealer segmenti uchun branch pricing majburiy?” Qo‘shimcha hudud savoli alohida clarifications’da. |
| D-01 | Yaroqli, lekin “active” o‘rniga “arxivlanmagan” aniqroq | “Bir company/product uchun har bir tanlangan scope’da (company-wide yoki branch) faqat bitta arxivlanmagan offer bo‘lsinmi, yoki selling unit/package bo‘yicha bir nechta offerga ruxsat berilsinmi?” |
| D-03 | Multipack savoli qo‘shilgan | “Store narxlarni mahsulot dimension’iga mos ravishda dona, kilogramm yoki litr narxida ko‘rsin va box tarkibini hisobga olsinmi?” Multipack alohida clarification. |
| ODR-B01 | Savol yaroqli; tavsiya A yangi taklif ekani aniq yozilishi kerak | “Minimum buyurtma offer sotiladigan unit/package count’da (masalan, 2 quti yoki 1 kg) kiritiladimi, yoki product base units’da (masalan, 24 dona yoki 1000 ml) kiritiladimi?” |
| ODR-B03 | Savol yaroqli; ikkinchi jumla setting clarifications uchun | Asosiy: “Stale offer public search’da warning bilan ko‘rsatilsinmi yoki yashirilsinmi?” Qo‘shimcha: “Bu qat’iy policy’mi yoki admin sozlamasimi?” |
| D-11 / Q-03 | Q-16 bilan qo‘shib yuborilgan | D-11 matrix’ining out-of-stockdan tashqari qatorlari bo‘yicha visibility/fallback qoidasi tasdiqlansinmi? |
| Q-16 | Uchta savol bitta blokda | (a) visibility: label / hide / filter; (b) fallback suppression: ha/yo‘q; (c) `lowestPrice`/ranking: ha/yo‘q/pastroq rank. |
| Q-15 | Yaroqli; tie-break texnik ekani aniqlashtirilgan | “Bir company’ning bir nechta eligible branch offer’i bo‘lsa, eng past normalized narx ko‘rsatilsinmi yoki boshqa branch policy’si (masalan, eng yaqin filial — yangi geodata talab qiladi) kerakmi?” |
| Q-14 | Threshold savoli qo‘shilgan | “Ogohlantirish cadence’i: har threshold kesilganda bir marta, kunlik digest yoki ikkisi? Bir offer bir threshold uchun takror yuborilmasinmi?” |

---

## 7. Owner sessiyasidan oldin majburiy tuzatishlar

1. **H-01:** D-11/Q-03 va Q-16 uchun alohida owner javoblari va alohida/conditional acceptance yozilsin; Register’da bitta qator qolsin, lekin sub-javoblar aniq bo‘linsin. D-11 savolidan out-of-stock qismi chiqarilsin.
2. **H-02:** Q-14 savolidan threshold tanlash olib tashlansin; faqat cadence so‘ralsin. Threshold nomuvofiqlik Technical Lead/documentation fix sifatida ajratilsin.
3. **H-03:** Register §10 format aynan 6 ustunga moslansin; `Decision`, `Status`, `Approval date`, tasdiqlovchi va evidence qo‘shilsin.
4. **H-04:** D-03 savolidan multipack qarori olib tashlansin; u alohida clarification yoki yangi decision candidate bo‘lsin.
5. **M-01:** `OFFER_DUPLICATE` = 409 (ERROR_HANDLING §3) deb tuzatilsin.
6. **M-02:** Dimension/unit xatosi `422 OFFER_UNIT_NOT_COMPARABLE` deb tuzatilsin.
7. **M-03:** `GET /products` da `minOrder` yo‘qligi, “dealer formasi” manbada yo‘qligi va ODR-B01 A varianti yangi tavsiya ekani tuzatilsin.

**Shart:** bu 7 ta tuzatish bajarilmaguncha Owner Session readiness **NOT READY**. Qolgan Medium/Low topilmalar sessiyadan oldin yoki sessiya davomida muhokama uchun tuzatilishi mumkin, lekin M-04…M-07 hujjat aniqligini oshiradi.

---

## 8. Tuzatish talab qilmaydigan, lekin muhokamada aytilishi kerak bo‘lgan masalalar

1. **D-01 va D-03 tradeoff:** bir offer per scope/product qoidasi dealer’ga bir mahsulotni bir vaqtda dona va quti sifatida alohida offer qilib berishga ruxsat bermaydi. Bu xato emas, lekin owner buni bila turib tanlashi kerak.
2. **D-11 no fallback varianti:** owner “eligible branch wins, company-wide fallback yo‘q” variantini so‘rashi mumkin; hujjat uni alohida variant sifatida ko‘rsatishi kerak.
3. **Q-15 “nearest branch”:** masofa/geodata MVP’da yo‘q; agar owner eng yaqin filialni xohlasa, bu yangi scope va ma’lumot talabi.
4. **Q-16 availability filter:** `GET /search` va `GET /products/:id/offers` contractida availability filteri yo‘q; “filterable” tanlansa API contract qo‘shimchasi kerak.
5. **Q-14 kanal va dedup:** cadence javobi Q-04 (SMS/Telegram channel), FR-083 preference va AR-17 payload/preference modeliga bog‘liq; bular alohida ochiq.
6. **Tie-break nomuvofiqligi:** DB Rules §1 `company_id`, D-11/Q-15 `offer id` deydi; bu bir xil company branch offerlarida tie-break bermaydi. Technical review bitta deterministic qoidani tanlashi kerak.
7. **TZ PDF repository’da yo‘q:** target buni §8 da to‘g‘ri tan olgan; TZ iqtiboslari Register/AD/FR/BR orqali olingan. Owner sessiyasida TZ matni bilan solishtirish imkoni bo‘lsa, foydali.
8. **Prisma drafti:** hozirgi draftda `DealerOffer`, `Product`, `OfferRegion`, `Notification` yo‘q; barcha Prisma ta’sirlari kelajakdagi model uchun tavsiya, hozirgi draftda o‘zgarish emas. Target buni to‘g‘ri ko‘rsatgan.

---

## 9. Yakuniy Owner Session readiness verdict

**PASS WITH ISSUES — Owner sessiyasiga hozirgi holatida tayyor emas.**

Hujjatning tuzilishi, 9 qarorning qamrovi, dependency tahlili va acceptance criteria darajasi yaxshi. Lekin H-01…H-04 va M-01…M-03 tuzatilmasa:
- Owner D-11/Q-16 bo‘yicha aniq ajratilmagan javob berishi;
- Q-14 bo‘yicha manbada yo‘q threshold qarorini tasdiqlashi;
- D-03 bo‘yicha Register’da yo‘q multipack qarorini qo‘shib yuborishi;
- Register §10 da tasdiqlovchi va evidence izi yo‘qolishi;
- API contractda noto‘g‘ri error statuslari qolishi mumkin.

**Shartli natija:** yuqoridagi 7 ta majburiy tuzatish bajarilib, QA qayta tekshirilgach, hujjat Owner sessiyasiga **READY** bo‘lishi mumkin. Bu QA hujjati hech qanday owner qarorini tasdiqlamaydi va statuslarni o‘zgartirmaydi.
