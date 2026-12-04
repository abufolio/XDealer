# D-09, D-10, D-11 — batafsil arxitektura tahlili (hujjat + bajarilgan ish hisoboti)

- **Sana:** 2026-12-04
- **Rol:** Principal Software Architect / Technical Lead
- **Ko'lam:** `docs/architecture-review/ARCHITECTURE_DECISIONS.md` (D-09, D-10, D-11), `docs/architecture-review/OPEN_QUESTIONS.md` (Q-01, Q-02, Q-03, Q-15, Q-16), `docs/architecture-review/DATABASE_REVIEW.md`, `docs/database/*`
- **Ish turi:** faqat tahlil va hisobot. Kod yozilmagan, migration yaratilmagan, `docs/` dagi hech bir hujjat o'zgartirilmagan
- **Maqom:** **hech bir qaror `Accepted` qilinmagan.** D-09, D-10, D-11 — uchalasi ham `[PROPOSED]`; qabul qilish faqat loyiha egasining vakolati
- **Manba qoidasi:** faqat mavjud hujjatlarga asoslanildi. Hujjatda yo'q narsa taxmin qilinib, tasdiqlangan fakt sifatida ko'rsatilmadi; taxminlar `[ASSUMPTION]`, takliflar `[PROPOSED]` tegi bilan berildi

---

## 0. Bajarilgan ish — metodika va tafsilotlar

Bu bo'lim "nima qilindi va qanday qilindi" ni aniq qayd etadi, shunda tahlil qayta tekshiriladigan bo'ladi.

### 0.1 O'qilgan manbalar

| Manba | Nima uchun o'qildi | Nima olindi |
|---|---|---|
| `ARCHITECTURE_DECISIONS.md` | Uch qaror matni, variantlari, acceptance criteria, status lug'ati | D-09 §350–466, D-10 §467–585, D-11 §586–719 to'liq o'qildi; "no decision may be marked Accepted by an agent" qoidasi |
| `OPEN_QUESTIONS.md` | Q-01/Q-02/Q-03 ildiz savollari va Q-15/Q-16 yangi savollari | Har bir savolning Blocks / Owner / Default maydonlari; Q-15 default (a), Q-16 default (a) |
| `DATABASE_REVIEW.md` | Schema oqibatlarini mustaqil tekshirish | AR-01 (branch unique), AR-09 (scope/region invariant), AR-13 (currency), §4.1 partial unique indexlar, §5 check constraints, §7 enum lug'ati, §9 precision, §11 soft delete, §13 verdict |
| `docs/database/DATABASE_DESIGN.md`, `DATA_DICTIONARY.md`, `DATABASE_RULES.md` | Uch qarorning hujjatdagi aksi bilan solishtirish | `dealer_offers.branch_id`, `offer_regions`, `company_branches(id, company_id)` kompozit kalit, `price_valid_until`, `freshness` |
| `docs/backend/BUSINESS_LOGIC.md` §3, `docs/api/PRODUCT_ENDPOINTS.md`, `docs/api/DEALER_ENDPOINTS.md` | Backend/API ta'sirini aniqlash | Resolver joyi, offer scope maydonlari, dealer count hisobi |
| `docs/architecture-review/REMEDIATION_PLAN.md` | Qarorlar qaysi RM bandga bog'lanishi | RM-37 (currency CHECK ni olib tashlash tartibi) |

### 0.2 Tahlil qanday bajarildi

1. **Uch qaror alohida-alohida o'qildi**, keyin har biri uchun bir xil 11 bandli shablon qo'llanildi (ID, muammo, sabab, taklif, muqobil, afzallik, kamchilik/xavf, schema, backend, kengayish, qaror qilinmasa nima bo'ladi). Shablon bir xil bo'lgani uchun uch qarorni yonma-yon solishtirish mumkin bo'ldi.
2. **Har bir texnik da'vo hujjat bilan solishtirildi.** Masalan D-11 dagi "eligible" shartlar ro'yxati `DATABASE_RULES.md` §3.1 dagi visibility predicate bilan va `DATABASE_REVIEW.md` §7 enum lug'ati bilan tekshirildi — uch manbada bir xil natija olindi.
3. **Har bir qaror uchun "schema o'zgaradimi?" degan savol berildi**, chunki loyiha egasi uchun asosiy amaliy savol shu: qaysi qaror schema freeze'ni bloklaydi, qaysi biri yo'q. Natija: D-09/D-10 → schema (constraint/index), D-11 → faqat read-time resolver. Bu farq 4-bo'limda zanjir sifatida ko'rsatilgan.
4. **Har bir variant uchun "keyin nima buziladi" savoli berildi**, nafaqat "hozir qancha ish". Shu sabab D-09 da Variant A "arzon bugun, qimmat ertasiga" deb baholandi.
5. **Edge-case jadvali tuzildi** (D-11, 7 holat): branch offer va company-wide offer ning barcha mantiqiy kombinatsiyalari ko'rib chiqildi, "fallback bo'ladimi / search'da ko'rinadimi" ustunlari bilan.
6. **Bloklanish tahlili:** Q-15/Q-16 uchun "schema'ni bloklaydimi yoki yo'qmi" alohida tekshirildi — ikkalasi ham schema'ni bloklamaydi, faqat resolver testi va display semantikasini bloklaydi.
7. **Natija chatda berildi, keyin shu faylga yozildi.** `docs/` ichidagi hech bir fayl tahrirlanmadi; bu fayl `docs/` to'plamining bir qismi emas.

### 0.3 Nima qilinmadi (ataylab)

| Qilinmadi | Sabab |
|---|---|
| Hech bir qarorni `Accepted` deb belgilash | Qaror egasiniki; `ARCHITECTURE_DECISIONS.md` status lug'ati agentga buni taqiqlaydi |
| `REVIEW_CHANGELOG.md` ga yozuv qo'shish | Faqat egasi tasdig'idan keyin, alohida ruxsat bilan |
| `docs/decisions/` ga yangi ADR ko'chirish | Xuddi shu sabab |
| Prisma schema / migration yaratish | Topshiriq taqiqlagan; schema hali freeze qilinmagan |
| Kod yoki test yozish | Repo da kod yo'q; topshiriq taqiqlagan |
| Hujjatdagi `[ASSUMPTION]` larni faktga aylantirish | Ular egasi tasdig'ini kutmoqda |

---

## 1. D-09 — Filial darajasidagi narx ixtiyoriy (hybrid model)

### 1.1 ID va nom

**D-09 — Branch-level pricing is optional (hybrid model).** Bog'liq savol: **Q-01**. Bog'liq findinglar: **AR-01, AR-09**. Status: `[PROPOSED]`.

### 1.2 Muammo

TZ §14.4 distributorga filialga bog'langan narxni ("branch-linked prices if necessary") ochiq ruxsat beradi. Lekin ikki narsa aniqlanmagan edi:

1. **Texnik to'siq:** `dealer_offers` dagi global `UNIQUE (dealer_id, product_id, price_type)` ikkinchi filialning bir xil mahsulotni e'lon qilishini imkonsiz qilardi (AR-01).
2. **Biznes savol:** filial narxi **majburiy**mi yoki **ixtiyoriy**mi? TZ "if necessary" deydi — bu ruxsat, talab emas. Lekin bu o'qish loyiha egasining qarori.

### 1.3 Nima uchun kerak

Bu qaror ikkita narsani bir vaqtda hal qiladi: schema shaklini (bitta yoki ikkita unique index) va dealer onboarding oqimini (filial tanlash majburiymi). Qaror qilinmasa, `dealer_offers` ning unique constraint'i va offer form UI'si ikkalasi ham noaniq qoladi.

### 1.4 Taklif

**Variant C — hybrid.** `branch_id IS NULL` → kompaniya miqyosidagi doimiy narx. `branch_id` to'ldirilgan → ixtiyoriy filial narxi, faqat shu filial qamragan regionlarda amal qiladi va o'sha regionlarda kompaniya narxidan ustun. Offer formada "Branch" selektori ixtiyoriy, default — "All branches (company-wide)".

### 1.5 Muqobil variantlar

| Mezon | A — faqat kompaniya | B — filial majburiy | C — hybrid (tavsiya) |
|---|---|---|---|
| Biznes ta'sir | Bitta narx; filial narxi imkonsiz; TZ §14.4 bergan imkoniyatga zid | Har filial mustaqil narxlaydi; bitta joyli dealer ham filial yaratishga majbur | Kompaniya narxi — default; filial narxi faqat farq bo'lganda; TZ imkoniyati saqlanadi |
| DB murakkabligi | Eng past: bitta partial index, `branch_id` ishlatilmaydi | O'rta: `branch_id NOT NULL`, bitta index, har offerga filial qatori | O'rta: ikkita partial index + kompozit FK (D-01 da bor) |
| Backend murakkabligi | Eng past: kompaniya/mahsulot bo'yicha bitta lookup | O'rta: create/import da filial majburiy, har yozuvda validatsiya | O'rta: bitta deterministik resolver + fallback siyosati (D-11) |
| UX ta'siri | Filial selektori yo'q; dealer farqni ifodalay olmaydi | Selektor majburiy; importda filial ustuni shart | Selektor ixtiyoriy, "all branches" default; bitta qo'shimcha maydon |
| Search ta'siri | Bitta offer; precedence kerak emas | Filial offerlarini kompaniyaga yig'ish kerak | Filial offerlarini D-11 bilan kompaniya darajasida yig'ish kerak |
| MVP ta'siri | TZ imkoniyatini toraytiradi | Onboarding ishqalanishini oshiradi | MVP ichida: TZ tasvirlagan imkoniyat, eng kichik default workflow |

### 1.6 Afzalliklar

- TZ §14.4 va'dasini saqlaydi, uni **shartga** aylantirmaydi: kichik dealer bitta kompaniya narxi bilan launch qiladi, distribyutor keyin filial narxini migratsiyasiz qo'shadi.
- B va C bir xil schema shakliga ega — C tanlansa ham, har filialni narxlaydigan dealer o'zini B kabi tuta oladi.
- MVP da yangi ekran yoki modul yo'q: bitta ixtiyoriy maydon, bitta selektor, bitta resolver qoidasi.

### 1.7 Kamchiliklar va xavflar

- Dealer "all branches" ni "bu narx har filialda kafolatlangan" deb tushunishi mumkin → UI matni aniq bo'lishi shart: bu kompaniya narxi, filial narxi bo'lsa u ustun.
- Filial-vs-filial to'qnashuv bu qaror bilan hal bo'lmaydi — Q-15 ga o'tadi.
- Agar distribyutor segmenti uchun filial narxi haqiqatan majburiy bo'lib chiqsa, **workflow** o'zgaradi (schema emas).
- `[ASSUMPTION]` "if necessary" = ruxsat, talab emas. Egasi buni talab deb o'qisa, D-09 Variant B ga aylanishi kerak.

### 1.8 Schema ta'siri

- `dealer_offers.branch_id` **nullable** bo'lib qoladi; egalik FK — `company_id` (D-01).
- Ikkita partial unique index: `(company_id, product_id) WHERE branch_id IS NULL` va `(branch_id, product_id) WHERE branch_id IS NOT NULL`, ikkalasi `status='archived'` ni chiqarib tashlaydi.
- Kompozit FK `(branch_id, company_id) → company_branches(id, company_id)` — boshqa kompaniya filialiga havolani DB darajasida to'sadi.
- Yangi ustun ham, yangi jadval ham kerak emas.

### 1.9 Backend ta'siri

- Offer create/update ixtiyoriy `branchId` qabul qiladi; berilgan bo'lsa chaqiruvchining kompaniyasiga tegishliligi tekshiriladi.
- Bitta mahsulot uchun ikkinchi kompaniya offeri → `OFFER_DUPLICATE`; bir filial + mahsulot uchun ikkinchi offer → xuddi shu kod.
- D-11 dagi resolver — yagona implementatsiya; modullar o'z precedence'ini yozmasligi kerak.

### 1.10 Kelajakdagi kengayish

Filial soni cheklanmagan; yangi filial qo'shish — yangi `company_branches` qatori, migratsiya emas. Filial bo'yicha analytics va filial-scoped xodimlar (Q-11) shu poydevorda qo'shiladi.

### 1.11 Qaror qilinmasa nima bo'ladi

`dealer_offers` ning unique constraint'i noaniq qoladi: AR-01 ochiq turadi, Prisma schema yozilmaydi (`DATABASE_REVIEW.md` §13 verdikti), offer form UI'si va import formati bloklanadi. Amalda bu **schema freeze'ni to'xtatuvchi** qaror.

---

## 2. D-10 — MVP faqat UZS; `currency` ustuni qoladi

### 2.1 ID va nom

**D-10 — MVP is UZS-only; the currency column stays.** Bog'liq savol: **Q-02**. Bog'liq finding: **AR-13**. Status: `[PROPOSED]`.

### 2.2 Muammo

Har pul saqlaydigan qatorda `currency char(3)` bor (TZ §7.2) — bu to'g'ri schema tili. Lekin **qaysi valyutalarni yozish mumkinligi** siyosati aniqlanmagan edi. Ko'p valyuta FX siyosatisiz faqat constraint savoli; FX bilan esa yangi mahsulot xususiyati (kurs manbasi, yangilanish, tarixiy kurs) — TZ buni talab qilmaydi.

### 2.3 Nima uchun kerak

Valyuta aralashsa, "eng past narx" va saralash ma'nosiz bo'ladi: do'kon bitta ro'yxatdagi "14 000" va "$1.20" ni solishtira olmaydi. Bu qaror solishtirish mantiqini, import validatsiyasini va reja/to'lov narxlarini bir valyutaga bog'laydi.

### 2.4 Taklif

**Variant A — MVP da faqat UZS.**

1. `currency` ustuni **qoladi** — `dealer_offers`, `offer_price_history`, `plans`, `subscription_payments` da.
2. Faqat UZS ga ruxsat, **uch qatlamda**: DB `CHECK (currency = 'UZS')`, yozish endpointlarida DTO validatsiyasi, importda qator darajasidagi validatsiya. `plans` va `subscription_payments` ham kiritiladi, shunda reja narxi va to'lov offer valyutasi bilan ziddiyatga tushmaydi.
3. Boshqa valyutalar: API `UNSUPPORTED_CURRENCY` qaytaradi (qator/qiymat bilan), tranzaksiya rollback bo'ladi. **Jimgina UZS ga konvertatsiya yo'q**, yo'q valyutani default qilish yo'q.

### 2.5 Muqobil variantlar

| Mezon | A — faqat UZS (tavsiya) | B — UZS + USD | C — to'liq multi-currency |
|---|---|---|---|
| Narx kiritish | Bitta valyuta, selektorsiz | Ikki valyuta, dealer tanlashi va izchil saqlashi kerak | Istalgan valyuta, kiritish paytida kurs kerak |
| Do'kon solishtiruvi | Har doim like-for-like | UZS va USD ni hech qachon solishtirmaslik; natijalar bo'linadi/filterlanadi | Belgilangan kurs bo'yicha konvertatsiya |
| Precision | `DECIMAL(14,2)`, solishtirish 6 dp, ko'rsatish 2 dp | Har valyuta uchun xuddi shu | Xuddi shu + kurs precision va yaxlitlash tartibi |
| Konvertatsiya | Yo'q | Yo'q (cross-currency solishtirish yo'q) | Majburiy: yo'nalish va yaxlitlash qoidalari |
| Kurs manbasi | Kerak emas | Solishtirilmasa kerak emas | Majburiy: provayder, yangilanish davri, tarixiy kurs |
| Search/saralash | Bitta shkala, saralash total | Saralash valyuta bo'yicha ajratilishi kerak | Konvertatsiya qilingan qiymat bo'yicha; eskirgan kurs rankingni buzadi |
| Kelajak | Ustun saqlanadi; CHECK ni olib tashlash migratsiyasi + yangi talab | Qisman: ikki valyuta, FX yo'q | Dizayn bo'yicha to'liq, eng qimmat |
| MVP ta'siri | Minimal; launch bozoriga mos | Foydasiz UI va validatsiya | Scope tashqarisida |

### 2.6 Afzalliklar

- Launch bozori UZS da narxlaydi; valyuta selektori har offerga foydasiz qaror qo'shardi.
- Aralash valyutali natija natijasizlikdan yomonroq — buni butun sinf xatolardan oldini oladi.
- Ustunni saqlash hech narsa turmaydi va TZ schema'sini saqlaydi; haqiqiy multi-currency talabi kelganda constraint — bir qatorli migratsiya.

### 2.7 Kamchiliklar va xavflar

- USD da savdo qiladigan dealer siyosat o'zgarmaguncha USD narx kirita olmaydi → xato xabari "tizim nosozligi" kabi emas, aniq tushunarli bo'lishi kerak.
- CHECK ni keyin olib tashlash — migratsiya **va** yangi talab (RM-37), konfiguratsiya o'zgarishi emas. Bu ataylab.
- `[ASSUMPTION]` MVP launch bozori O'zbekiston va hech bir launch dealer kontrakt bo'yicha USD kotirovka qilishi shart emas. Aks bo'lsa, schema freeze oldidan Variant B ko'rib chiqilishi kerak.
- `[ASSUMPTION]` Obuna reja narxlari ham MVP da UZS da.

### 2.8 Schema ta'siri

- Yangi ustun **yo'q**. Har pul jadvaliga bitta `CHECK`, barchasi qaror qabul qilinmaguncha `[PROPOSED]`.
- Umumiy format guard `^[A-Z]{3}$` ikkinchi himoya sifatida qoladi.
- Kurs jadvali, kurs tarixi, konvertatsiya qilingan narx ustuni — **yo'q**. Indexlar ta'sirlanmaydi: bir qiymatli `currency` o'z indexini talab qilmaydi.

### 2.9 Backend ta'siri

- DTO `currency` ni ixtiyoriy konstanta (`UZS`) sifatida qabul qiladi, erkin enum emas; berilmasa server `UZS` qo'yadi va buni **aniq yozib qo'yadi**.
- Import UZS bo'lmagan katakni `UNSUPPORTED_CURRENCY` bilan rad etadi va qator raqamini ko'rsatadi; qiymatni hech qachon qayta yozmaydi.
- Qo'lda to'lov tasdiqlashda to'lov valyutasi reja valyutasiga teng bo'lishi shart (ikkalasi UZS).
- Comparison servisi himoya sifatida baribir valyuta bo'yicha filtrlaydi — CHECK keyin olib tashlansa ham aralash ro'yxat paydo bo'lmaydi.

### 2.10 Kelajakdagi kengayish

Multi-currency kelganda: CHECK ni olib tashlash (RM-37) → yangi talab → kurs manbasi va konvertatsiya siyosati → cross-currency solishtirishni taqiqlash yoki kurs bo'yicha solishtirish. Ustun borligi sababli bu **breaking migration emas**.

### 2.11 Qaror qilinmasa nima bo'ladi

Hujjatdagi `CHECK` `[PROPOSED]` bo'lib qoladi va Prisma schemaga ko'chirilmaydi; import validatsiyasi va solishtirish semantikasi noaniq qoladi. Ammo bu **tor** blok: faqat bitta constraint va validatsiya qatlami, qolgan schema davom eta oladi.

---

## 3. D-11 — Offer precedence: eligible filial offeri, keyin scope-limited fallback

### 3.1 ID va nom

**D-11 — Offer precedence: eligible branch offer, then scope-limited fallback.** Bog'liq savollar: **Q-03** (asosiy), **Q-15** (branch-vs-branch). Bog'liq findinglar: **AR-01, AR-09, AR-11**. Status: `[PROPOSED]`.

### 3.2 Muammo

D-09 bilan bitta kompaniya bir mahsulot uchun kompaniya offeri **va** har filial uchun bittadan offer e'lon qila oladi. Ikkalasi ham do'kon regionini qamrasa, do'kon **aniq bitta** narx ko'rishi va dealer **bir marta** sanalishi kerak. Qoida deterministik bo'lishi va yaroqsiz offerni "joriy" deb ko'rsatmasligi shart.

Misol (hujjatdan): kompaniya narxi 15 000 UZS; filial A narxi 14 000 UZS; ikkalasi ham do'kon regionini qamraydi → do'kon 14 000 UZS ni, filial A atributsiyasi bilan ko'radi, chunki bu aniqroq va yaroqli offer.

### 3.3 Nima uchun kerak

Busiz "eng past narx" va dealer soni query plan tartibiga bog'liq bo'lib qoladi — ya'ni bir xil qidiruv har safar boshqa natija berishi mumkin. Bu search'ning ishonchliligiga bevosita ta'sir qiladi.

### 3.4 Taklif

**3-variant: eng aniq *eligible* offer ustun; kompaniya offeri — scope-limited fallback.** Precedence faqat eligibility'dan o'tgan offerlarga qo'llaniladi; yaroqsiz filial offeri yaroqli kompaniya offerini **to'smaydi**, lekin fallback kompaniyaga atributsiya qilinadi, filialga emas.

**Eligibility — yagona ta'rif** (offer `R` regionidagi do'kon uchun yaroqli, agar hammasi bajarilsa):

```text
eligible(offer, R) =
      offer.status = 'active'
  AND offer.freshness <> 'excluded'
  AND (offer.price_valid_until IS NULL OR offer.price_valid_until >= today)
  AND R ∈ offer_regions(offer)
  AND company.status = 'verified'
  AND company.type IN ('dealer','distributor')
```

Aniqlashtirishlar:

- "Offer tasdiqlangan" — **kompaniya darajasidagi** gate (`companies.status='verified'`). TZ da offer darajasidagi tasdiqlash yo'q; bu qaror uni o'ylab topmaydi.
- `stale` avtomatik yaroqsiz emas: ogohlantirish bilan ko'rsatiladi yoki `freshness.hide_stale` yoqilganda yashiriladi.
- `out_of_stock` va `on_order` — **availability atributlari, eligibility gate emas** (Q-16). Out-of-stock filial offeri o'z scope'ida yutadi va yorliq bilan ko'rsatiladi.
- Region qamrovi — har doim `offer_regions`, filialning jismoniy joylashuvi emas.
- Valyuta tengligi D-10 dan kelib chiqadi; resolver baribir himoya sifatida filtrlaydi.

### 3.5 Muqobil variantlar

1. **Kompaniya offeri doim yutadi.** Oddiy, lekin filial narxini ma'nosiz qiladi va D-09 ga zid.
2. **Filial offeri shartsiz yutadi.** Filial offeri muddati o'tgan, `excluded` yoki regiondan tashqarida bo'lsa buziladi — do'kon filial taklif qilmayotgan narxni ko'radi.
3. **Eng aniq eligible offer yutadi; kompaniya offeri scope-limited fallback (tavsiya).** Yuqoridagi ta'rif.

### 3.6 Afzalliklar

- Deterministik: bir xil ma'lumot → bir xil natija.
- Yaroqsiz offer hech qachon "joriy narx" sifatida ko'rsatilmaydi.
- Dealer soni `count(distinct company_id)` bo'lib qoladi — bitta dealer bir marta.
- Fallback tufayli muddati o'tgan filial override'i uchun dealer katalogdan butunlay tushib qolmaydi.

### 3.7 Kamchiliklar va xavflar

- Do'kon filial bo'yicha filtrlab, kompaniya narxini filial narxi deb o'ylashi mumkin → himoya: fallback **kompaniya nomi bilan**, filial nomisiz ko'rsatiladi.
- Filial-vs-filial holati bu qaror bilan hal bo'lmaydi — Q-15 (tie-break default (a)).
- Fallback **tavsiya**, tasdiqlangan biznes qoida emas. Egasi qattiqroq siyosatni xohlasa, faqat algoritmning `else` tarmog'i o'zgaradi — schema emas.

### 3.8 Schema ta'siri

- Yangi ustun **yo'q**: eligibility `status`, `freshness`, `price_valid_until`, `offer_regions`, kompaniyaning `status`/`type` maydonlarini o'qiydi.
- Resolution — **read-time query**; resolved-price ustuni saqlanmaydi (ikkinchi source of truth yo'q).
- Mavjud qo'llab-quvvatlash: ikkita partial unique index scope'ni ta'minlaydi; `dealer_offers(product_id, status, freshness)` nomzodlarni oladi; `offer_regions(region_id, district_id)` region bo'yicha filtrlaydi. Yangi index **shart emas**; region filtri sekin bo'lsa, `offer_regions(offer_id, region_id)` keyinroq qo'shiladigan additive o'zgarish (`[PROPOSED]`, bu yerda taxmin qilinmagan).

### 3.9 Backend ta'siri

- Business Logic §3 dagi **bitta** resolver funksiyasi product card, offer list, comparison, lowest price va dealer count uchun ishlatiladi. Modullar o'z precedence'ini yozmasligi kerak.
- Resolver offerni **scope** (`company` yoki `branch`) va ixtiyoriy `branchId` bilan qaytaradi; API scope'ni ochib beradi, shunda client narxni to'g'ri atributsiya qiladi.
- Archived va `excluded` offerlar **query'da** filtrlanadi, view qatlamida emas.

### 3.10 Kelajakdagi kengayish

- Q-15 hal bo'lsa, tie-break qoidasi resolverga qo'shiladi (distance-based variant MVP da yo'q — masofa ma'lumoti mavjud emas).
- Q-16 hal bo'lsa, availability filteri display qatlamiga qo'shiladi; eligibility predicate o'zgarmaydi.
- Per-offer moderation (agar biznes keyin talab qilsa) eligibility'ga qo'shimcha shart bo'ladi — bu yangi talab, hozirgi qaror doirasida emas.

### 3.11 Qaror qilinmasa nima bo'ladi

Schema bloklanmaydi (resolver — read-time), lekin **search resolution testi** yozilmaydi va "eng past narx" / dealer count natijasi deterministik emas. Ya'ni bu qaror schema freeze'ni emas, **search'ning to'g'riligini** bloklaydi.

### 3.12 Edge-case jadvali (hujjatdan)

| # | Filial offeri | Kompaniya offeri | Ko'rsatiladi | Fallback? | Search'da? |
|---|---|---|---|---|---|
| 1 | Yaroqli (`active`, `fresh`/`update_recommended`, muddat ichida, region qamralgan) | Har qanday | **Filial offeri**, filial atributsiyasi | Yo'q | Ha |
| 2 | `stale`, `hide_stale` o'chiq | Yaroqli | **Filial offeri** + stale ogohlantirish | Yo'q | Ha, pastroq rank |
| 2b | `stale`, `hide_stale` yoqilgan | Yaroqli | **Kompaniya offeri**, kompaniya atributsiyasi | Ha | Ha |
| 3 | `price_valid_until` o'tgan | Yaroqli | **Kompaniya offeri** | Ha | Ha (kompaniya offeri) |
| 4 | `out_of_stock` | Har qanday | **Filial offeri** + "out of stock" yorlig'i | Yo'q | Ha (filterlanadi); Q-16 |
| 5 | Region `R` ni qamramaydi | `R` ni qamraydi va yaroqli | **Kompaniya offeri** | Ha | Ha |
| 6 | Filial offeri yo'q | Yaroqli | **Kompaniya offeri** | N/A | Ha |
| 7 | Har qanday yaroqsiz (archived, `excluded`, muddati o'tgan, region mos emas) | Ham yaroqsiz | **Hech narsa — dealer bu mahsulotda ko'rinmaydi** | Yo'q | Yo'q |

Jadval izohlari:

- **4-qator ataylab fallback emas:** filial "zaxirada yo'q" dedi, "narx yo'q" demadi; kompaniya narxiga almashtirish filial e'lon qilmagan zaxirani reklama qilgan bo'lardi.
- **7-qator** kompaniya verifikatsiyadan o'tmagan yoki suspend qilingan holatni ham qamraydi: dealer ommaviy natijalardan yo'qoladi va sanalmaydi. MVP da "price on request" placeholder kiritilmaydi.
- `archived` — qaytarib olingan offer, har ikki scope'da hech qachon yaroqli emas.

---

## 4. Uch qarorning o'zaro bog'liqligi

```text
D-09  (filial narxi ixtiyoriy)
  │  filial + kompaniya offeri birga mavjud bo'lishini yaratadi
  ▼
D-11  (qaysi offer yutadi, fallback qanday)
  │  bitta valyuta shkalasini va valyuta filtrini talab qiladi
  ▼
D-10  (faqat UZS)
        solishtirish/saralashni bir shkalada ushlab turadi
```

| Bog'liqlik | Tabiati | Amaliy ma'nosi |
|---|---|---|
| D-10 → D-11 | **Precondition** | D-11 dagi "lowest normalized price" faqat bitta valyuta shkalasida ma'noga ega. Aralash valyutada "eng past narx" ta'rifsiz |
| D-09 → D-11 | **Holat yaratadi** | D-11 aynan D-09 yaratgan ko'p-offer holatini hal qiladi; D-09 A varianti tanlansa, D-11 umuman kerak bo'lmaydi |
| D-09 → D-10 | Bog'liq emas | Valyuta siyosati filial scope'idan mustaqil |
| D-11 → Q-15 | **Qisman** | D-11 branch-vs-company ni hal qiladi; branch-vs-branch ni Q-15 hal qiladi |

**Muhim kuzatuv:** D-09 va D-10 schema shaklini belgilaydi (index, FK, CHECK), D-11 esa faqat read-time xatti-harakatni. Shuning uchun D-11 ni schema freeze'dan keyin ham yakunlash mumkin, D-09/D-10 ni esa yo'q.

**Tavsiya etilgan tasdiqlash tartibi:** **D-10 → D-09 → (D-11 + Q-15) → Q-16.**

- **D-10 birinchi**, chunki qamrovi eng tor (bitta constraint + validatsiya), mustaqil, va D-11 uchun precondition.
- **D-09 ikkinchi**, chunki u schema shaklini (ikkita partial index, kompozit FK) yakunlaydi va D-11 holatini yaratadi.
- **D-11 va Q-15 birga**, chunki Q-15 — D-11 algoritmining tie-break bandi; ularni alohida tasdiqlash resolverning yarim qoidalar to'plamini beradi.
- **Q-16 oxirida**, chunki u eligibility'ni emas, faqat display/filtrlashni o'zgartiradi.

---

## 5. Q-15 — Ikki filial bir regionni qamrasa qaysi offer yutadi?

- **Blocks:** BE (search resolution). **Owner:** product owner. **Default:** (a) `[PROPOSED]`.
- **Muammo:** D-11 "branch over company-wide" ni hal qiladi, lekin branch-vs-branch ni emas. Bitta kompaniyaning ikki filiali (masalan Namangan va Chust) `offer_regions` da bir xil tumanni qamrab, har biri o'z narxini e'lon qilsa, tie-break bo'lmasa ko'rsatilgan narx query plan tartibiga bog'liq bo'ladi.
- **Variantlar:**
  - (a) kompaniya uchun **bitta** offer qoldirish va eligible filial offerlari orasidan **eng past normalized narx**ni tanlash; teng bo'lsa — eng so'nggi `last_price_updated_at`, keyin offer `id` (determinizm uchun).
  - (b) do'konga eng yaqin filialni ko'rsatish — masofa MVP da yo'q.
  - (c) kompaniyani har filial uchun sanash — dealer count va "one dealer" taqdimotini buzadi, rad etilgan.
- **Nega schema'ni bloklamaydi:** tie-break — resolverning `ORDER BY` qismi; hech qanday ustun, index yoki constraint talab qilmaydi. Mavjud `last_price_updated_at` va `id` yetarli.
- **Nima bloklanadi:** yakuniy **search-resolution testi** va "eng past narx" raqamining deterministik ekanini isbotlash.

---

## 6. Q-16 — `out_of_stock` offerlar search'da ko'rinishi kerakmi?

- **Blocks:** BE, FE (faqat display). **Owner:** product owner. **Default:** (a) `[PROPOSED]`.
- **Muammo:** `availability_status ∈ {in_stock, out_of_stock, on_order}` — dealer e'lon qiladi (TZ §5.4) va **ommaviy visibility predicate'ga kirmaydi** (`DATABASE_RULES` §3.1). Ya'ni hozir out-of-stock offer ko'rinadi. Agar biznes "mavjud bo'lmagan mahsulot yo'qolsin" deb kutsa, visibility predicate va u bilan birga dealer count o'zgaradi.
- **Variantlar:** (a) yorliq bilan ko'rsatish va pastroq rank; (b) default yashirish, availability filtri bilan qaytarish; (c) doim yashirish.
- **Nega schema'ni bloklamaydi:** bu `WHERE` shartiga qo'shimcha filtr yoki view qatlamidagi yorliq; `availability_status` allaqachon mavjud.
- **Diqqat:** D-11 out-of-stock filial offeridan kompaniya offeriga **fallback qilmaydi** — bu filial e'lon qilmagan zaxirani ko'rsatgan bo'lardi.
- **Nima bloklanadi:** display semantikasi va search'dagi dealer count bo'yicha qabul testi.

---

## 7. Texnik tavsiya (umumiy)

1. **D-10 ni tasdiqlang** — eng arzon, mustaqil, D-11 uchun precondition. Tasdiqlash bilan bir vaqtda `UNSUPPORTED_CURRENCY` xato matni va import qator raqami xatti-harakati hujjatlashtirilsin.
2. **D-09 ni Variant C da tasdiqlang**, agar egasi TZ §14.4 "if necessary" ni ruxsat deb o'qisa. Talab deb o'qisa — B, lekin bunda onboarding ishqalanishi oshishi ochiq qayd etilsin.
3. **D-11 ni Q-15 default (a) bilan birga tasdiqlang**, shunda resolver to'liq deterministik bo'ladi. Fallback siyosati "tavsiya" ekanini hujjatda saqlang.
4. **Q-16 ni oxirida hal qiling** — u schema'ga tegmaydi, faqat display va dealer count semantikasini belgilaydi.
5. **Tasdiqdan keyin** (alohida ruxsat bilan): `REVIEW_CHANGELOG.md` ga yozuv, `docs/decisions/` ga ADR ko'chirish, `[PROPOSED]` teglarini olib tashlash.

**Nima qilmaslik kerak:** D-09 A variantini tanlab, keyin birinchi ikki filialli distribyutor kelganda schema va API ni qayta ochish — bu TZ allaqachon va'da qilgan imkoniyatni keyinga surish bo'ladi.

---

## 8. Loyiha egasi tasdiqlashi kerak bo'lgan masalalar

### A. D-09

- [ ] TZ §14.4 dagi "if necessary" — **ruxsat**mi yoki **talab**mi? (ruxsat → Variant C; talab → Variant B)
- [ ] Kichik (bitta joyli) dealer filial yaratmasdan kompaniya narxi bilan launch qila oladimi?
- [ ] Offer formada "All branches (company-wide)" default bo'lishi ma'qulmi?
- [ ] Importda filial ustuni ixtiyoriy bo'lishi tasdiqlanadimi?

### B. D-10

- [ ] MVP launch bozori faqat O'zbekiston va barcha narxlar UZS dami?
- [ ] Hech bir launch dealer kontrakt bo'yicha USD kotirovka qilishi shart emasmi?
- [ ] Obuna reja narxlari ham UZS dami?
- [ ] `currency` ustuni saqlanadi, lekin `CHECK (currency='UZS')` qo'yiladi — tasdiqlanadimi?
- [ ] CHECK ni olib tashlash keyin RM-37 (migratsiya + yangi talab) bo'lishi qabul qilinadimi?

### C. D-11

- [ ] "Eng aniq eligible offer yutadi" qoidasi tasdiqlanadimi?
- [ ] Yaroqsiz filial offeri uchun **kompaniya narxiga fallback** qilish ma'qulmi, yoki dealer butunlay yashirilsinmi?
- [ ] Fallback narxi **kompaniya nomi bilan**, filial nomisiz ko'rsatilishi tasdiqlanadimi?
- [ ] `stale` narx ogohlantirish bilan ko'rsatilishi (`hide_stale` o'chiq bo'lsa) tasdiqlanadimi?
- [ ] `out_of_stock` offer o'z scope'ida yutishi (kompaniya narxiga almashtirilmasligi) tasdiqlanadimi?

### D. Q-15

- [ ] Default (a): eligible filial offerlari orasidan **eng past normalized narx** → eng so'nggi `last_price_updated_at` → offer `id` — tasdiqlanadimi?
- [ ] Yoki boshqa tie-break (masalan, birinchi yaratilgan, yoki filial ustuvorligi ro'yxati) kerakmi?

### E. Q-16

- [ ] `out_of_stock` offerlar search'da yorliq bilan ko'rinadimi (a), default yashiriladimi (b), yoki doim yashiriladimi (c)?
- [ ] Tanlov dealer count va "eng past narx" ga ta'sir qilishi qabul qilinadimi?

### F. Jarayon

- [ ] Tasdiqdan keyin `REVIEW_CHANGELOG.md` ga yozish va ADR ko'chirish uchun ruxsat beriladimi?
- [ ] Tasdiqlash tartibi **D-10 → D-09 → D-11 + Q-15 → Q-16** ma'qulmi?

---

## 9. Cheklovlar va halollik qaydlari

- Bu tahlil **hujjatga asoslangan**; kod, migration va o'lchov mavjud emas — hech qanday ishlash tekshiruvi bajarilmagan.
- `[ASSUMPTION]` teglari bilan berilgan taxminlar **fakt emas**; ular egasi tasdig'ini kutmoqda.
- Hech bir qaror `Accepted` qilinmagan; `docs/` dagi hech bir fayl o'zgartirilmagan.
- Bu fayl hisobot maqsadida yaratildi va `docs/` hujjatlar to'plamining bir qismi emas — u review hujjatlaridagi qoidalarni o'zgartirmaydi.
