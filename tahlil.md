# XDealer arxitektura review va remediatsiya — bajarilgan ishlar tahlili

- **Sana:** 2026-12-04
- **Rol:** Principal Software Architect / Technical Lead
- **Ko'lam:** `docs/` dagi barcha Markdown hujjatlar (reviewdan oldin 65 ta) va `docs/XDealer_Texnik_Topshiriq_TZ.pdf`
- **Ish turi:** faqat dokumentatsiya — kod, migratsiya, dependency, `package.json`, infra va PDF o'zgartirilmagan
- **Yakuniy holat:** hujjatlar bazasi **shartli tayyor** (conditionally ready) — P0 qarorlari qabul qilinsa, schema implementatsiyasiga o'tish mumkin

---

## 1. Ishning maqsadi

Berilgan prompt bo'yicha quyidagilar talab qilingan edi:

1. PDF (TZ) va `docs/` dagi barcha hujjatlarni chuqur o'qib chiqish.
2. Arxitektura, database, security va search bo'yicha alohida review hujjatlarini yaratish.
3. Muammolarni finding ID bilan tasniflash (critical / high / medium / low).
4. Har bir finding uchun remediatsiya rejasi va javobgarlikni belgilash.
5. Biznes qaror talab qiladigan noaniqliklarni `[OPEN_QUESTION]` sifatida ajratish.
6. Texnik takliflarni `[PROPOSED]` deb belgilash, TZ biznes qoidalarini o'zgartirmaslik.
7. Mavjud hujjatlardagi ziddiyatlarni tuzatish va cross-document consistency ni ta'minlash.
8. Har bir "Pass" haqiqatan tekshirilgan bo'lishi; tekshirilmagan narsa pass deb yozilmasligi.

Promptda taqiqlangan: kod yozish, migratsiya yaratish, dependency yoki `package.json` o'zgartirish, infra o'zgartirish, commit/push/deploy, PDFni o'chirish yoki tahrirlash.

---

## 2. Qanday ishlandi (metod)

1. PDF `pdftotext -layout` bilan matnga aylantirilib, 22 bo'lim o'qildi — xususan §5.4 (offerlar), §7 (DB), §9 (auth), §11 (tariflar), §14.1/14.2/14.4 (filial narxlari), §15 (MVP), §17 (NFR).
2. Har bir schema da'vosi uchun bir vaqtda 4 manba solishtirildi: `DATABASE_DESIGN.md`, `DATA_DICTIONARY.md`, `DATABASE_RULES.md`, `ER_DIAGRAM.md`.
3. Har bir holat mashinasi (offer, subscription, payment, promotion, verification) uni eslatuvchi barcha hujjatlardan qayta yig'ilib, farqlar qayd etildi.
4. Har bir xavfsizlik qoidasi uchun savol berildi: *qaysi constraint, guard yoki test buni majburan ta'minlaydi?*
5. Har bir raqamli target uchun savol berildi: *qaysi datasetda, qanday o'lchov bilan?*
6. Faqat hujjatlarda ko'rinadigan ziddiyatlar finding sifatida yozildi; uslubiy didlar kiritilmadi.

Review natijasi: **4 critical, 8 high, 8 medium, 3 low** — jami **26 finding (AR-01…AR-26)**.

---

## 3. Yaratilgan hujjatlar (`docs/architecture-review/`, 8 ta)

| Fayl | Hajmi (satr) | Mazmuni |
|---|---:|---|
| `REVIEW_REPORT.md` | 570 | Ko'lam, metod, arxitektura bahosi, AR-01…AR-26, xavf tasnifi, readiness verdikti |
| `DATABASE_REVIEW.md` | 384 | Entity, jadval, FK, constraint, index, enum, precision, unit va soft-delete tahlili |
| `SECURITY_REVIEW.md` | 345 | AuthN/authZ, kompaniya izolyatsiyasi, IDOR protokoli, Telegram, sessiyalar, upload, logging, retention |
| `SEARCH_ARCHITECTURE_REVIEW.md` | 363 | Normalizatsiya, transliteratsiya, sinonim, typo tolerance, barcode, ranking, indexlar, benchmark protokoli va korpus |
| `ARCHITECTURE_DECISIONS.md` | 359 | D-01…D-08: kontekst, variantlar, qaror, oqibatlar, status |
| `REMEDIATION_PLAN.md` | 114 | RM-01…RM-38, P0–P3 guruhlari, bog'liqliklar, acceptance criteria |
| `OPEN_QUESTIONS.md` | 174 | Q-01…Q-14: nima uchun muhim, variantlar, amaldagi default, bloklanayotgan ish |
| `REVIEW_CHANGELOG.md` | 156 | O'zgargan fayllar reyestri + 23 bandlik consistency checklist + cheklovlar |

Muhim qoida: **barcha D-01…D-08 qarorlar `Proposed` holatida qoldirilgan** — agent hech birini `Accepted` qilmagan, bu egasining vakolati.

---

## 4. Asosiy topilmalar (critical)

| ID | Muammo | Nega muhim |
|---|---|---|
| **AR-01** | `dealer_offers` dagi global `UNIQUE (dealer_id, product_id, price_type)` filial narxini imkonsiz qiladi | TZ §14.4 filialga bog'langan narxni ochiq ruxsat etadi; ikkinchi filial bir xil mahsulotni e'lon qila olmaydi. Yechim: ikki qismli partial unique index (`WHERE branch_id IS NULL` / `IS NOT NULL`) |
| **AR-02** | `dealer_id` bir vaqtda `companies.id` va `dealers` profil jadvali uchun ishlatiladi | ER diagramma va data dictionary ikki xil schemani tasvirlaydi; tenancy ildizi `companies` qilib yagonalashtirildi |
| **AR-03** | Subscription lifecycle da "so'ralgan, lekin to'lanmagan" holat yo'q; `pending_payment` payment statusi bo'lsa-da, 3 hujjatda subscription statusi sifatida ishlatilgan | To'lov oqimi va obuna holati bir-biriga zid; `pending_activation` + payment `pending` modeli kiritildi |
| **AR-04** | Unit modeli bitta `unit` + erkin `units_per_box` bilan "12 × 1.5 L quti" ni ifodalay olmaydi, massa va hajmni bir guruh deb qaraydi, precision/rounding qoidasi yo'q | O'lchov modeli `dimension` / `base_unit` / `base_quantity` / `pack_quantity` ga o'tkazildi; massa↔hajm solishtirish taqiqlandi |

High darajadagi topilmalar orasida: `X-Company-Id` qoidasining uch xil talqini (AR-05), Telegram `initData` replay/link/revocation bo'shlig'i (AR-06), search uchun o'lchanadigan acceptance yo'qligi (AR-07), `user_permissions` jadvalining yo'qligi (AR-08), offer scope/region invariantlari (AR-09), merge algoritmining aniqlanmagani (AR-10) va boshqalar.

---

## 5. Tuzatilgan mavjud hujjatlar

### 5.1 Root darajasi

| Fayl | Nima o'zgardi | Nega |
|---|---|---|
| `docs/README.md` | Modul soni 25 → **27** (search — Products ichidagi servis); hujjatlar xaritasiga architecture-review qatori; status **1.1** va shartli readiness | Eskirgan raqam va review uchun kirish nuqtasi yo'qligi |
| `docs/AI_CONTEXT.md` | Unit qoidasi yangi modelga o'tdi; delete siyosati global soft delete → **per-table**; barcode ko'p-per-mahsulot + bitta primary; hujjat soni va review havolalari | Agent kirish nuqtasi reviewdan oldingi schemani tasvirlardi |
| `docs/CHANGELOG.md` | `[1.1.0] — 2026-12-04` yozuvi | O'zgarishlar tarixi talabi |
| `docs/DOCUMENTATION_AUDIT.md` | 73 hujjat / 14 papka; verdict reviewga bog'landi | Raqamlar va verdikt eskirgan edi |
| `docs/GLOSSARY.md` | "Price type" → "Selling unit"; FTS ta'rifi texnologiyadan ajratildi | Texnologiya tanlovi ta'rif sifatida berilgan edi |

### 5.2 Database

| Fayl | Nima o'zgardi |
|---|---|
| `DATABASE_DESIGN.md` | `companies` yagona tenancy ildizi va FK targeti; offer scope bo'yicha ikki partial unique index; kompozit branch FK; `selling_unit`; offer `status` va derived `freshness` ajratildi; dimension/base/pack modeli; subscription `pending_activation` + one-live index; `user_sessions.auth_method`; `user_permissions`; `offer_regions` invariant; merge qoidalari; yetishmayotgan check va indexlar; phantom jadval olib tashlandi; `cities` deferred |
| `DATA_DICTIONARY.md` | Yuqoridagi har bir o'zgarishning field darajasidagi aksi; pul precision/rounding; per-table delete siyosati; barcode primary/partial unique; retention izohlari |
| `DATABASE_RULES.md` | §1 pul solishtirish/rounding; §2 o'lchov va qadoqlash; §3 lifecycle va derived freshness; §5 merge; §6 verification; §7 rol saqlash; §8 per-table delete; §9 yagona status enum ro'yxati; §10 region invariant; §11 subscription/payment mashinalari; §12 tarif limitlari; §14 search data qoidalari; §15 migration qoidalari |
| `ER_DIAGRAM.md` | Kompaniyaga tegishli bog'lanishlar qayta chizildi; measurement va session enumlari; one-live subscription index sifatida |
| `ENTITY_RELATIONSHIPS.md` | FK targetlari `companies` ga; offer-region subset invariant; subscription kardinalligi |

### 5.3 Backend va architecture

| Fayl | Nima o'zgardi |
|---|---|
| `backend/MODULES.md` | 27 modul; search Products ichida, phantom Search moduli yo'q; offer scope, permission, region, merge va session qoidalari; Telegram payload saqlanmaydi |
| `backend/BUSINESS_LOGIC.md` | §1 merge algoritmi (barcode konfliktlari bilan); §2/§3 unit normalizatsiyasi; §4 yagona visibility predicate; §9 transaksional tarif limitlari; §10 subscription lifecycle; §11 promotion validatsiyasi |
| `backend/AUTHENTICATION.md` | §6 `auth_method`, `expires_at`/`revoked_at`, HMAC tekshiruv, freshness oynasi, replay cache, unlink/block da revocation; `initData` hech qachon saqlanmaydi va loglanmaydi |
| `backend/AUTHORIZATION.md` | `X-Company-Id` uchun bitta normativ qoida; statik permission + `user_permissions` resolution tartibi va deny default |
| `backend/BACKGROUND_JOBS.md` | Freshness hisoblash, subscription cleanup va grace expiry, import retry/idempotency |
| `backend/ERROR_HANDLING.md` | `OFFER_DUPLICATE` matni `price_type` dan tozalandi; dublikat scope bo'yicha |
| `architecture/SYSTEM_ARCHITECTURE.md` | 27 modul; Search modul emas; favorites egasi tuzatildi |
| `architecture/SECURITY_ARCHITECTURE.md` | Company selector moslashtirildi; `initData` saqlanmaydi; audit redaction ro'yxati; upload magic-byte tekshiruvi va export formula-injection himoyasi; retention siyosati |
| `architecture/TELEGRAM_ARCHITECTURE.md` | HMAC, freshness, replay cache, link tasdiqlash, unlink revocation, payload saqlamaslik |
| `architecture/DATA_FLOW.md` | Subscription oqimi `pending_activation` + payment `pending`; Telegram sessiyasi faqat `auth_method` saqlaydi |

### 5.4 API, requirements, integrations, testing, decisions

| Fayl | Nima o'zgardi |
|---|---|
| `api/API_CONVENTIONS.md` | `X-Company-Id` normativ qoidaga havola; `Idempotency-Key` talabi |
| `api/DEALER_ENDPOINTS.md` | Offer create/update scope (`company`/`branch`) va `selling_unit`/`pack_quantity`; subscription `202` + `pending_activation`; import confirm idempotency; region shrink xatti-harakati |
| `api/ADMIN_ENDPOINTS.md` | Product merge algoritmi va barcode konflikt holatlari; aktivatsiya faqat tasdiqlangan to'lov orqali |
| `api/PRODUCT_ENDPOINTS.md` | Comparison da `dimension` + `comparisonBasis`; price-history ko'rinish qoidasi |
| `requirements/USER_ROLES_AND_PERMISSIONS.md` | Per-user grant (`user_permissions`) va resolution tartibi |
| `requirements/FUNCTIONAL_REQUIREMENTS.md` | FR-032/034/035 yangi o'lchov/qadoq modelida (biznes ma'no o'zgarmagan) |
| `integrations/PAYMENT_PROVIDERS.md` | Manual oqim `pending_activation` + payment `pending`; `pending_payment` hech qachon subscription statusi emasligi qoidasi |
| `testing/TEST_CASES.md` | TC-B1/B2 `base_quantity`/`pack_quantity` ga; pack quantity'siz quti rad etiladi |
| `testing/QUALITY_GATES.md` | IDOR gate, search p95 gate va Telegram testlariga havolalar |
| `decisions/ADR-003-DATABASE-DESIGN.md` | Company ownership, partial unique indexlar, dimension/packaging modeli, read-time normalizatsiya |
| `decisions/ADR-005-SEARCH-STRATEGY.md` | Query pipeline, normalizatsiya, sinonimlar va o'lchanadigan performance target |

---

## 6. Ataylab o'zgartirilmagan hujjatlar

| Fayl | Sabab |
|---|---|
| `XDealer_Texnik_Topshiriq_TZ.pdf` | Manba (source of truth) — hech qachon tahrirlanmaydi |
| `requirements/BUSINESS_REQUIREMENTS.md` | Biznes bayonotlar TZ dan olingan; faqat konflikt reyestri ko'rildi, qayta yozilmadi |
| `requirements/MVP_SCOPE.md`, `ACCEPTANCE_CRITERIA.md` | Tuzatilgan schema bilan ziddiyat topilmadi; o'zgartirish scope o'zgarishi bo'lardi |
| `roadmap/*` | Sanalar va bosqichlar egasining planning kiritmasi; faqat schema ishi P0 dan keyin boshlanishi qayd etildi |
| `infrastructure/*` | Bu review infra o'zgarishini taklif qilmaydi |

---

## 7. Bajarilgan tekshiruvlar (consistency checklist)

`REVIEW_CHANGELOG.md` §4 da 23 ta tekshiruv hujjatlashtirilgan. Asosiylari:

| # | Tekshiruv | Natija |
|---:|---|---|
| 1 | Buzuq nisbiy Markdown linklar | **0** (avval 2 ta edi — ikkalasi shu changelogning o'zi) |
| 2 | `dealers.status` qoida sifatida ishlatilmaydi | Pass — faqat izoh va review yozuvlarida |
| 3 | `dealer_id` kompaniya jadvallarida ustun emas | Pass — 0 moslik; egalik `company_id` |
| 4 | Offer unikalligi ikki partial index | Pass — design, dictionary va ADR-003 da bir xil matn |
| 5 | `price_type` jonli schemada yo'q | Pass — faqat o'zgarish izohlarida |
| 6 | `stale` lifecycle statusi emas | Pass — faqat "status emas" jumlalarida |
| 7 | Subscription statuslari mos | Pass — `pending_activation` hamma qatlamda bir xil |
| 8 | `pending_payment` subscription statusi emas | Pass — faqat payment tili va tuzatish izohida |
| 9 | `telegram_init` yo'q | Pass — faqat removal note; hamma joyda `auth_method` |
| 10 | Sessiya expiry va revocation birga hujjatlangan | Pass |
| 11 | O'lchov modeli izchil | Pass — `units_per_box` faqat removal note |
| 12 | Massa va hajm solishtirilmaydi | Pass — §2 taqiqlaydi |
| 13 | Yagona normativ company-selector qoidasi | Pass |
| 14 | `user_permissions` hamma qatlamda | Pass |
| 15 | Region invariant bir joyda | Pass |
| 16 | Modul soni izchil | Pass — 25 modul haqida 0 moslik, hamma joyda 27 |
| 17 | Phantom Search moduli yo'q | Pass |
| 18 | Hujjat soni aktualligi | Pass — 73 ta |
| 19 | Pul decimal va solishtirish aniqlangan | Pass |
| 20 | Tarif limitlari shakl va race qoidasiga ega | Pass |
| 21 | Audit redaction va upload nazorati bayon etilgan | Pass |
| 22 | Har bir review hujjati README dan linklangan | Pass |
| 23 | ADR lar `Proposed` holatida qolgan | Pass |

Qo'shimcha tekshirilgan raqamlar: Markdown hujjatlar — **73**, architecture-review hujjatlari — **8**, buzuq linklar — **0**.

### Ataylab "Pass" qilinmagan bandlar

Bular kod yoki egasining fazasiga tegishli, shuning uchun bajarilgan deb yozilmadi:

| Band | Holat | Havola |
|---|---|---|
| IDOR, Telegram replay va merge uchun avtomatik testlar | Yo'q — repo da kod mavjud emas | RM-19, RM-20 |
| Search latency o'lchovi | O'lchanmagan — faqat protokol va dataset hujjatlashtirilgan | RM-18 |
| ADR tasdiqlash | Egasi qarorini kutmoqda | RM-12, RM-14…RM-16 |
| Legal retention qarori | Yuridik kiritmani kutmoqda | Q-06, RM-24 |

---

## 8. Bloklovchi ochiq savollar

Uchta biznes qarori schema implementatsiyasini bloklaydi (RM-14…RM-16):

| ID | Savol | Amaldagi `[PROPOSED]` default |
|---|---|---|
| **Q-01** | Launchda filial darajasidagi narx majburiymi? | (a) ixtiyoriy branch scope; company-wide offer `branch_id IS NULL` |
| **Q-02** | MVP faqat UZS mi? | (a) UZS-only + `CHECK`, ustun kelajak uchun saqlanadi; cross-currency solishtirish taqiqlanadi |
| **Q-03** | Company-wide va branch offer birga qo'llansa, qaysi biri ustun? | (a) eng aniq scope ustun — branch offer o'z regionida yutadi |

Qolgan savollar: Q-04 (SMS provayder / Telegram `requestContact`), Q-05 (moderator va dealer egaligi), Q-06 (legal retention), Q-07 (reklama), Q-08…Q-14.

---

## 9. Cheklovlar

- Repo da `.git` yo'q — o'zgarishlar commit bo'yicha emas, hujjat va finding bo'yicha qayd etilgan; diff ko'rsatib bo'lmaydi.
- Tekshiruv strukturaviy (matn, link, enum, raqamlar), 73 hujjatdagi har bir jumlaning semantik isboti emas. 23 tekshiruv aynan review topgan ziddiyatlarni qamraydi.
- Hech qanday benchmark, test suite yoki migratsiya ishga tushirilmagan — ular mavjud emas.
- Search performance raqamlari — target va test protokoli, o'lchov emas.
- O'zbekiston personal-data va reklama qonunchiligi bo'yicha yuridik review qilinmagan.

---

## 10. Kod va infratuzilma holati

- **Kod o'zgartirilmagan.** Hech qanday `.ts`, `.js`, migratsiya fayli yaratilmagan yoki tahrirlanmagan.
- **Dependency va `package.json` o'zgartirilmagan.**
- **Infra konfiguratsiyasi o'zgartirilmagan.**
- **PDF tegilmagan** va o'chirilmagan.
- **Commit / push / deploy qilinmagan** (repo da Git yo'q).

---

## 11. Keyingi qadamlar

1. **P0 qarorlari:** Q-01/Q-02/Q-03 bo'yicha `[PROPOSED]` defaultlarni tasdiqlash yoki o'zgartirish — shundan keyin P0 exit criteria yopiladi.
2. **Stage 1 schema rejasi:** RM-01…RM-13 asosida database implementatsiyasi rejasini tuzish (bu review doirasidan tashqari, alohida topshiriq).
3. **ADR tasdiqlash:** D-01…D-08 ni egasi `Accepted` holatiga o'tkazishi.
4. **Kod fazasidagi tekshiruvlar:** IDOR/replay testlari, search benchmark, migration dry-run — kod paydo bo'lgach.

---

*Bu fayl faqat hisobot maqsadida yaratildi; u `docs/` hujjatlar to'plamining bir qismi emas va review hujjatlaridagi qoidalarni o'zgartirmaydi.*
