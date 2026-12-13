# XDealer — Rate Limiting Owner Decision Proposal

- **Status:** **Proposal — not an owner decision, not an ADR, not an Accepted architecture decision.**
  No item in this document is approved. Every question keeps `Open` status until the Owner answers it and the
  decision is recorded in `OWNER_DECISION_REGISTER.md` by a separate task.
- **Task:** 02.27 — Rate Limiting Owner Decision Package, 2026-12-13.
- **Hujjat tili:** o‘zbekcha, chunki qaror egasi `OWNER_DECISION_REGISTER.md` kartalarini o‘zbekcha o‘qiydi.
  Texnik atamalar inglizcha qoldirildi.
- **Scope:** faqat qaror tayyorlash. Bu hujjat limiter implementatsiyasiga ruxsat bermaydi.
- **Bog‘liq hujjatlar:** `api/API_CONVENTIONS.md` §9; `architecture/SECURITY_ARCHITECTURE.md` §8;
  `architecture/SYSTEM_ARCHITECTURE.md` §3; `architecture/BACKEND_ARCHITECTURE.md` §4;
  `architecture-review/SECURITY_REVIEW.md` §§7, 13, 14; `architecture-review/OWNER_DECISION_REGISTER.md`
  `ODR-A01`; `infrastructure/DEPLOYMENT.md`; `infrastructure/DOCKER.md`;
  `infrastructure/ENVIRONMENT_VARIABLES.md`; `backend/ERROR_HANDLING.md` §2.

---

## 1. Maqsad va o‘quvchi

Maqsad: owner rate limiting bo‘yicha **on gli** qaror qabul qilishi uchun dalil, variant, oqibat va tavsiya
default’larni bir joyda ko‘rishi.

O‘quvchi:

1. **Owner** — biznes chegaralarini (qaysi foydalanuvchi qancha so‘rov yuborishi mumkin, pilot cheklovi) tanlaydi.
2. **Technical Lead / Architect** — mexanizm, kalit, oyna va deployment shartlarini tanlaydi.
3. **Keyingi task muallifi** — qaysi savol qaysi implementation bosqichini bloklashini biladi.

---

## 2. Dalil bazasi

Bu bo‘limdagi har bir fakt repository faylidan olingan. Task 02.26 hisobotidagi faktlar qayta tekshirildi;
tasdiqlanmagan fakt **tasdiqlangan deb ko‘rsatilmadi**.

| # | Manba | Nimani dalillaydi | Holat |
|---|---|---|---|
| S-1 | `api/API_CONVENTIONS.md` §9 (136–146-qatorlar) | Beshta endpoint guruhi uchun raqamli limitlar; hammasi `[PROPOSED]`; 429’da `Retry-After` va’da qilingan | Hujjat, kod emas |
| S-2 | `architecture/SECURITY_ARCHITECTURE.md` §8 (131–144-qatorlar) | Limit jadvali raqamsiz (faqat `/admin/*` 300/min); fail-closed auth / fail-open catalog qoidasi; counter store tanlanmagan | Hujjat, kod emas |
| S-3 | `architecture-review/SECURITY_REVIEW.md` §7 (246–259-qatorlar) | Xuddi shu limitlar + `/admin/*` 300/min + webhook istisnosi; “shared store required before multi-instance production” | Review, kod emas |
| S-4 | `architecture-review/SECURITY_REVIEW.md` §§13, 14 (345-qator, 350–357-qatorlar) | Counter store outage — residual risk, Medium; verdt: “None requires a new service” | Review |
| S-5 | `architecture-review/OWNER_DECISION_REGISTER.md` `ODR-A01` (79–88-qatorlar) | **Approved:** MVP bootstrap’da umumiy cache ham, queue ham tanlanmaydi; “Distributed rate limiting multi-instance production’dan oldin hal qilinadi” — texnologiya nomi yo‘q | **Owner-approved** |
| S-6 | `decisions/ADR-001-TECHNOLOGY-STACK.md` §C | O-1 deferrali; distributed rate limiting multi-instance’dan oldin hal qilinadi; Redis faqat alohida asoslangan qaror bilan | Proposed ADR (O-1 qismi approved) |
| S-7 | `architecture/SYSTEM_ARCHITECTURE.md` §3 (57, 59-qatorlar) | `Cache: none selected`; `Reverse proxy: Nginx — ... rate limiting` | Hujjat |
| S-8 | `architecture/BACKEND_ARCHITECTURE.md` §4 (110-qator) | “In-memory limiter is only a development/single-process option; multi-instance production needs a shared/distributed mechanism” | Hujjat |
| S-9 | `infrastructure/DEPLOYMENT.md` §2, §4 (53-qator), §6 | Bitta server, bitta API container; Nginx `limit_req ... [PROPOSED]`; `X-Forwarded-For` Nginx vazifasi; readiness `503` | Hujjat |
| S-10 | `infrastructure/DOCKER.md` §8 (115-qator) | “Production multi-instance rate limiting must not silently fall back to per-process state” | Hujjat |
| S-11 | `infrastructure/ENVIRONMENT_VARIABLES.md` (78-qator, Redis jadvali) | Redis/queue keys — **Reserved**; rate limiting uchun **hech qanday kalit yo‘q** | Hujjat |
| S-12 | `architecture-review/IMPLEMENTATION_READINESS_GATE.md` 341-qator | `Rate limiting — **Ready** — fail-closed auth, fail-open catalog` | **Noto‘g‘ri**, bu taskda tuzatilmaydi |
| S-13 | `architecture-review/IMPLEMENTATION_READINESS_GATE.md` 326-qator | “rate limit ✅” — bir xil xato | **Noto‘g‘ri** |
| S-14 | `apps/api/src/app.factory.ts` (63-qator va atrofi) | `trust proxy` yo‘q; `exposedHeaders: [REQUEST_ID_HEADER]`; `ALLOWED_HEADERS`da rate-limit headeri yo‘q | Kod |
| S-15 | `apps/api/src/config/env.ts` | `TRUST_PROXY` ham, rate-limit kalitlari ham yo‘q; `HOST` default `127.0.0.1` | Kod |
| S-16 | `apps/api/src/common/api-error.ts` (73, 94, 125-qatorlar) | `429 → RATE_LIMITED`; catalog’da `'Too many requests.'` | Kod |
| S-17 | `apps/api/src/common/all-exceptions.filter.ts` | Filter faqat envelope va status qaytaradi; **javob headeri qo‘shmaydi** | Kod |
| S-18 | `apps/api/package.json` | `@nestjs/throttler` yo‘q; NestJS 12.6.3 | Kod |
| S-19 | Repository glob | `docker-compose*.yml`, `*.conf`, `nginx*` fayllari **yo‘q** | Repo |

### 2.1 Task matnidagi yo‘l xatosi

Task 02.27 ikki faylni `docs/architecture-review/` ostida ko‘rsatadi. Ular u yerda yo‘q:

| Task’dagi yo‘l | Haqiqiy yo‘l |
|---|---|
| `docs/architecture-review/SECURITY_ARCHITECTURE.md` | `docs/architecture/SECURITY_ARCHITECTURE.md` |
| `docs/architecture-review/SYSTEM_ARCHITECTURE.md` | `docs/architecture/SYSTEM_ARCHITECTURE.md` |

Bu hujjat haqiqiy yo‘llardan foydalanadi. Hujjat mazmuni o‘sha-o‘sha, havola yo‘li boshqacha.

---

## 3. Hozirgi holat — faktlar

| # | Fakt | Dalil |
|---|---|---|
| F-1 | Kodda **hech qanday limiter yo‘q**. Birorta guard, middleware, interceptor yoki dependency rate limit qilmaydi. | S-14, S-18 |
| F-2 | `@nestjs/throttler` o‘rnatilmagan va NestJS 12 bilan mosligi **tekshirilmagan**. | S-18 |
| F-3 | Barcha raqamli limitlar `[PROPOSED]`. Tasdiqlangan qiymat yo‘q. | S-1, S-2 |
| F-4 | 429 javob qobig‘i tayyor: `RATE_LIMITED` code va `Too many requests.` matni catalog’da bor. | S-16 |
| F-5 | 429 javobida **`Retry-After` header yo‘q**, chunki filter header qo‘shmaydi. | S-17 |
| F-6 | `Retry-After` CORS `exposedHeaders`da yo‘q, ya’ni brauzer JS uni o‘qiy olmaydi. | S-14 |
| F-7 | `AUTH_TOO_MANY_ATTEMPTS` mavjud, lekin u **OTP urinishlar chegarasi** uchun (401/429), HTTP so‘rov tezligi limiti uchun emas. | S-16, `backend/ERROR_HANDLING.md` §3 |
| F-8 | `trust proxy` sozlanmagan, `TRUST_PROXY` env kaliti yo‘q. | S-14, S-15 |
| F-9 | `req.ip` bugun socket manzilini beradi. Nginx ortida bu **proxy manzili**, real client IP emas. | S-14, S-9 |
| F-10 | Nginx va Compose konfiguratsiyasi repository’da yo‘q; topologiya faqat hujjat. | S-19 |
| F-11 | Docker Compose namunasi API portini host’ga chiqaradi (`4000:4000`). Production’da bu port yopiqligi hujjatlashtirilmagan. | `infrastructure/DOCKER.md` §2 |
| F-12 | Environment’da rate-limit uchun hech qanday kalit yo‘q (limit, oyna, trust proxy). | S-11, S-15 |
| F-13 | Readiness `GET /health/ready` doim `503` qaytaradi (DB client yo‘q). U himoyalanmagan va limitlanmagan. | S-9 |
| F-14 | Alerting mexanizmi tanlanmagan (Sentry O-2 open). “Fail open **with alert**” bugun bajarib bo‘lmaydigan va’da. | S-2, `SECURITY_REVIEW` §13 |

---

## 4. Qarama-qarshiliklar va noaniqliklar

Har biri alohida qayd etildi; hech biri bu taskda tuzatilmaydi.

| # | Qarama-qarshilik | Manbalar | Nega muhim |
|---|---|---|---|
| C-1 | Readiness gate rate limiting’ni **“Ready”** deydi. Kodda limiter yo‘q. | S-12, S-13 vs F-1 | Owner “tayyor” deb o‘ylashi mumkin; production gate noto‘g‘ri ochiladi |
| C-2 | `SECURITY_REVIEW` §7 har bir limitni **“Correct”** deb baholaydi, `API_CONVENTIONS` esa `[PROPOSED]` deydi. | S-1 vs S-3 | Review taklif qiymatlarni tasdiqlangan talab kabi o‘qiydi |
| C-3 | `SECURITY_ARCHITECTURE` §8 limitlarni raqamsiz beradi; `API_CONVENTIONS` §9 raqam beradi; ikkala jadvalda guruhlar bir xil emas (`/admin/*` faqat birida). | S-1 vs S-2 | Bitta “rasmiy” jadval yo‘q; implementatsiya qaysi jadvalga tayanishi noaniq |
| C-4 | `SYSTEM_ARCHITECTURE` §3 Nginx’ni “rate limiting” egasi deb ko‘rsatadi, `BACKEND_ARCHITECTURE` esa application limitini talab qiladi. | S-7 vs S-8 | Qatlamlar vazifasi ajratilmagan (Q-5) |
| C-5 | “Fail open with alert” deyiladi, alert kanali tanlanmagan. | F-14 | Fail-open amalda “jimgina o‘chiq” bo‘lib qoladi |
| C-6 | `/contact-events` va `/dealer/import/excel` uchun failure policy **hech qayerda yozilmagan**; faqat auth va catalog uchun yozilgan. | S-2 | Ikkita yozuv-amali yuzasi qoidasiz qolgan (Q-3) |
| C-7 | `Retry-After` hujjatda va’da qilingan, lekin kodda yo‘q va CORS’da ochilmagan. | S-1 vs F-5, F-6 | Client kutgan header kelmaydi; contract buziladi |
| C-8 | `/contact-events` limiti “per user/IP” — ikkita kalit, tanlov qoidasi yo‘q. | S-1 | Authenticated va anonim so‘rov bir xil hisoblanadimi — noaniq |
| C-9 | `SECURITY_REVIEW` §14 “hech biri yangi service talab qilmaydi” deydi, §7 esa multi-instance uchun shared store talab qiladi. | S-3, S-4 | “Yangi service” iborasi shared store’ni inkor qilmaydi, lekin o‘quvchi shunday tushunadi |
| C-10 | Webhook uchun “per-IP limit qo‘llanmasin” deyilgan, lekin umumiy `/api/*` IP limiti haqida qaror yo‘q. | S-3 | Umumiy IP limit webhook’ni buzishi mumkin |

---

## 5. Arxitektura variantlari (A–E)

Baholash mezoni: bitta instansiya, multi-instance, O-1 muvofiqligi, failure behavior, operatsion xarajat,
DB/pool yuklamasi, security/bypass, MVP pilot murakkabligi.

| Mezon | **A. In-process** | **B. PostgreSQL-backed** | **C. Shared Redis-compatible** | **D. Nginx edge** | **E. Hybrid edge + application** |
|---|---|---|---|---|---|
| Bitta instansiya | ✅ ishlaydi | ✅ | ✅ | ✅ | ✅ |
| Multi-instance | ❌ har process o‘z counter’i — limit N marta ko‘payadi | ✅ umumiy jadval | ✅ | ⚠️ faqat edge’da bitta counter bo‘lsa | ✅ ikki qatlam, lekin counterlar alohida |
| O-1 (`ODR-A01`) | ✅ yangi infra yo‘q | ✅ yangi infra yo‘q (mavjud DB) | ❌ O-1’ni qayta ochish kerak | ✅ Nginx topologiyada bor | ✅ |
| Failure behavior | Tashqi bog‘liqlik yo‘q → deyarli ishlamay qolmaydi; restart’da counter yo‘qoladi | DB down → DB allaqachon majburiy, readiness yopiladi; limiter ham yopiladi | Store down → fail-open yoki fail-closed tanlovi; yangi outage yuzasi | Nginx down → butun sayt down; limiter alohida buzilmaydi | App store down → edge limit ishlab turadi |
| Operatsion xarajat | Past | Past–o‘rta (jadval, tozalash job, monitoring) | O‘rta–yuqori (yangi servis, backup, monitoring) | Past | O‘rta |
| DB / pool yuklamasi | Yo‘q | **Yuqori**: har oyna uchun yozuv; `DATABASE_POOL_SIZE` default 10 | Yo‘q | Yo‘q | App qismi tanlovga bog‘liq |
| Security / bypass | Har replika mustaqil; instansiyaga to‘g‘ridan-to‘g‘ri kirish bypass beradi | Yaxshi (umumiy holat) | Yaxshi | Faqat IP; identity yo‘q; origin ochiq bo‘lsa bypass | Yaxshi, ikki qatlam |
| MVP pilot murakkabligi | **Eng past** | O‘rta | Yuqori | Past | O‘rta |

**Muhim:** bu jadval hech bir variantni tanlamaydi. “✅” — “mumkin”, “tanlangan” emas.

### 5.1 Variantlar bo‘yicha izoh

- **A** bugungi kodga eng yaqin: bitta process, qo‘shimcha servis yo‘q. Lekin multi-instance’da jim ravishda
  noto‘g‘ri ishlaydi — `DOCKER.md` §8 aynan shu fallback’ni taqiqlaydi.
- **B** O-1’ni buzmaydi, chunki yangi servis emas. Lekin har so‘rovda DB yozuvi pool va lattency’ga tegadi.
  Bu taxmin emas — o‘lchanishi kerak (load test bu task scope’ida emas).
- **C** eng kuchli texnik variant, lekin O-1’ni qayta ochadi va alohida asoslangan qaror talab qiladi.
- **D** identity bilmaydi. `5/min per phone` yoki `5/hour per dealer` kabi qoidalarni bajara olmaydi.
- **E** amaliy jihatdan A/B/C dan birini D bilan juftlaydi. “Ikki qatlam = bitta counter” emas; ular alohida.

---

## 6. Owner qaror savollari (Q-1 … Q-7)

Har savol uchun: scope, dalil, variantlar, tavsiya, risk, bloklaydigan bosqich, owner tasdig‘i.

### Q-1 — Pilot limiter arxitekturasi

**Savol.** Bitta API instansiyasi ishlaydigan pilot uchun **process-local (in-process) limiter** vaqtinchalik
qabul qilinadimi, yoki faqat **edge (Nginx) limiting** tanlanadimi?

**Scope.** Faqat bitta instansiya, bitta server, Namangan piloti. Multi-instance bu savolga kirmaydi (Q-2).

**Dalil.** F-1 (limiter yo‘q), F-8/F-9 (`trust proxy` yo‘q), S-9 (topologiya bitta API container), S-10
(per-process fallback taqiqi multi-instance uchun), S-8 (in-memory faqat dev/single process).

**Variantlar.**

| Variant | Afzallik | Kamchilik |
|---|---|---|
| A1. In-process, faqat auth/OTP | Identity (phone) bo‘yicha hisoblash mumkin; qo‘shimcha infra yo‘q; eng tez | **Restart’da barcha counter yo‘qoladi**; process xotirasida state; ikkinchi instansiya qo‘shilsa limit ikki barobar bo‘ladi; memory limit qo‘lda boshqariladi |
| A2. Faqat Nginx edge | Bitta joyda, restart’da counter saqlanadi (Nginx `limit_req_zone` shared memory); API kodi o‘zgarmaydi | Faqat IP; telefon yoki company bo‘yicha hisoblab bo‘lmaydi; `trust proxy` va real IP muammosi (Q-6) qoladi |
| A3. A1 + A2 (E-lite) | Auth identity darajasida, qo‘pol IP chegarasi edge’da; ikki qatlam bir-birini to‘ldiradi | Ikki joyda sozlash; hujjatlashtirilmasa “bir xil limit ikki marta” xatosi |

**Tavsiya etilgan default.** **A3**, ya’ni: Nginx edge’da qo‘pol per-IP chegara + ilova ichida in-process limiter
faqat auth/OTP uchun, **bitta instansiya va aniq `trust proxy` sharti bilan**.

Sabab: identity bo‘yicha limit faqat ilova ichida mumkin; edge esa ilova buzilganda ham ishlaydi. A1 yolg‘iz
multi-instance’ga jimgina o‘tib ketadi.

**Restart oqibati (ochiq yoziladi).** Process qayta ishga tushsa, barcha counter nolga tushadi. Ya’ni restart
paytida `5/min` chegarasi amalda bir marta “sovg‘a” oladi. Bu pilot uchun qabul qilinadigan kamchilik, lekin
hujjatda yozilishi shart.

**Scale-out cheklovi.** Ikkinchi instansiya qo‘shilsa, in-process limiter **avtomatik noto‘g‘ri** bo‘ladi
(limit × N). Shu sababli Q-2 javobi olinmaguncha ikkinchi instansiya ishga tushirilmaydi.

**Qaror qilinmasa risk.** Auth/OTP ochiq qoladi: SMS bombing, OTP brute force, Telegram initData urinishlari
cheklanmagan. Bu **High** darajadagi risk.

**Qaysi bosqichdan oldin.** Auth moduli implementatsiyasidan oldin (OTP endpointlari).

**Owner tasdig‘i.** **Kerak** — pilot cheklovi (restart’da counter yo‘qolishi) biznes qabul qiladigan kamchilik.

---

### Q-2 — Multi-instance talabi

**Savol.** `ODR-A01` talab qilgan “distributed rate limiting multi-instance production’dan oldin” qanday
ta’minlanadi?

**Scope.** Ikkinchi API instansiyasi yoki load balancer ortidagi bir necha container qo‘shilganda.

**Dalil.** S-5 (`ODR-A01`: “Distributed rate limiting multi-instance production’dan oldin hal qilinadi”),
S-6 (ADR-001 §C: Redis faqat alohida asoslangan qaror bilan), S-10 (per-process fallback taqiqi).

**Muhim cheklov.** `ODR-A01` **Redis yoki Redis-compatible store nomini aytmaydi**. Shuning uchun bu talabni
“Redis majburiy” deb o‘qish noto‘g‘ri. O-1 deferrali kuchda qoladi.

**Variantlar.**

| Variant | Afzallik | Kamchilik |
|---|---|---|
| B1. PostgreSQL-backed counter | Yangi servis yo‘q; O-1 buzilmaydi; umumiy holat | DB yozuv yuklamasi; pool (default 10) bosimi; tozalash job kerak; DB outage’da limiter ham to‘xtaydi |
| B2. Edge/distributed enforcement (masalan, bitta Nginx ingress + `limit_req_zone`) | Instansiyalar soni muhim emas; ilova state’siz qoladi | Faqat IP; identity limit yo‘qoladi; ingress bitta nuqta |
| B3. Shared Redis-compatible store | Kuchli, tez, TTL tabiiy | O-1’ni qayta ochish; yangi servis, monitoring, backup, xarajat |
| B4. B1 + B2 (edge IP + DB identity) | Identity va IP ikkalasi; yangi servis yo‘q | Ikki mexanizm; DB yuklamasi o‘lchanishi kerak |

**Tavsiya etilgan default.** Multi-instance’ga o‘tishdan oldin **B1 yoki B4** ni baholash; tanlov load test
natijasiga bog‘lanadi. **B3 faqat alohida asoslangan qaror bilan**, O-1 qayta ochilganda.

Sabab: O-1 yangi backend qo‘shilishini cheklaydi; PostgreSQL allaqachon majburiy va mavjud. Lekin B1’ning DB
yuklamasi **o‘lchanmagan**, shuning uchun “B1 tanlandi” deb oldindan aytib bo‘lmaydi.

**Ochiq texnik savol.** B1’da yozuv yuklamasi qancha? Pool 10 ta connection bilan yetadimi? Bu load test
talab qiladi — bu taskda o‘tkazilmaydi.

**Qaror qilinmasa risk.** Ikkinchi instansiya qo‘shilganda limitlar jimgina N marta bo‘shashadi yoki
`DOCKER.md` §8 taqiqi buziladi.

**Qaysi bosqichdan oldin.** Ikkinchi API instansiyasi yoki LB qo‘shilishidan oldin; production scale-out
qaroridan oldin.

**Owner tasdig‘i.** **Kerak** — agar yechim yangi xarajat (yangi servis) talab qilsa. Faqat mavjud DB bilan
yechilsa, texnik qaror yetarli, owner faqat xabardor qilinadi.

---

### Q-3 — Failure policy (yuzalar bo‘yicha)

**Savol.** Har bir yuzada limiter ishlamay qolsa nima bo‘ladi: fail-closed (so‘rovni rad etish) yoki fail-open
(so‘rovni o‘tkazish)?

**Scope.** Auth/OTP, search/catalog, contact-events, import. Holatlar: process restart, memory exhaustion,
timeout, counter store unavailable.

**Dalil.** S-2 (faqat auth va catalog uchun qoida bor), C-6 (contact-events va import qoidasiz), F-14
(alert kanali yo‘q).

**Tavsiya etilgan default.**

| Yuza | Tavsiya | Sabab |
|---|---|---|
| Auth / OTP | **Fail-closed** | SMS xarajati, brute force, akkaunt egallash — rad etish arzon |
| Search / catalog (read-only) | **Fail-open**, lekin edge IP limiti ishlab turishi shart | Do‘kon tajribasi to‘xtamasin; edge qatlam ilova store’iga bog‘liq emas |
| Contact-events | **Fail-open + edge IP limiti**, agar edge limit mavjud bo‘lmasa **fail-closed** | Dealer’ga spam — yozuv amali; lekin store uchun asosiy funksiya |
| Import (`/dealer/import/excel`) | **Fail-closed** | Eng qimmat amal, bir vaqtda bitta import qoidasi bilan bog‘liq |

**Holatlar bo‘yicha ajratish.**

| Holat | Auth/OTP | Catalog | Contact-events | Import |
|---|---|---|---|---|
| Process restart | Counter yo‘qoladi → limit vaqtincha bo‘shashadi; fail-closed emas, **reset** | reset | reset | reset |
| Memory exhaustion | Yangi kalit saqlanmaydi → **fail-closed** | fail-open | edge’ga tayan | fail-closed |
| Timeout (counter store) | **fail-closed** | fail-open + alert | edge’ga tayan | fail-closed |
| Counter store unavailable | **fail-closed** | fail-open + alert | edge’ga tayan | fail-closed |

**Muhim.** “Fail open **with alert**” bugun bajarib bo‘lmaydigan va’da (F-14). Alert kanali tanlanmaguncha
“fail-open” deb yoziladi, “fail-open with alert” deb yozilmaydi.

**Qaror qilinmasa risk.** Contact-events va import qoidasiz qoladi; har implementator o‘zi tanlaydi va
xatti-harakat hujjatga zid bo‘ladi.

**Qaysi bosqichdan oldin.** Auth (OTP), Contacts (contact-events) va Imports modullaridan oldin.

**Owner tasdig‘i.** **Kerak** — fail-open catalog va contact-events uchun biznes oqibati bor (abuse oynasi).

---

### Q-4 — Kvotalar va algoritmlar

**Savol.** Qaysi limit, qaysi kalit, qaysi oyna va qaysi algoritm?

**Scope.** `API_CONVENTIONS.md` §9 dagi barcha qiymatlar. **Hammasi `[PROPOSED]` — tasdiqlangan talab emas.**

**Dalil.** S-1, S-2, S-3. Raqamlar hujjatlarda bor, lekin owner tasdig‘i yo‘q; algoritm va oyna hech qayerda
tanlanmagan.

**Jadval (barchasi `[PROPOSED]`).**

| # | Yuza | Limit `[PROPOSED]` | Kalit | Taklif oyna | Taklif algoritm | NAT / false-positive xavfi |
|---|---|---|---|---|---|---|
| L-1 | `/auth/*` | 5/min | Telefon (E.164) | 60 s | Sliding window yoki token bucket | Past — telefon NAT’dan mustaqil |
| L-2 | `/auth/*` | 20/min | Client IP | 60 s | Fixed window yetarli | **Yuqori** — mobil CGNAT ortida minglab user bitta IP’da |
| L-3 | `/search` | 60/min | Client IP | 60 s | Fixed window | Yuqori — maktab/ofis tarmog‘i |
| L-4 | `/contact-events` | 30/min | User ID (auth bo‘lsa), aks holda IP | 60 s | Fixed window | O‘rta |
| L-5 | `/dealer/import/excel` | 5/hour | Company ID | 3600 s | Fixed window + 1 concurrent import | Past |
| L-6 | `/telegram/session` | 20/min | Client IP | 60 s | Fixed window | Yuqori — Mini App foydalanuvchilari |
| L-7 | `/admin/*` | 300/min | User ID | 60 s | Fixed window | Past; 429 audit qilinadi |

**Nega auth uchun sliding/token bucket.** Fixed window chegarasida ikki oyna tutashgan joyda 2× burst
mumkin (60 s oxirida 5 + keyingi 60 s boshida 5 = 10 ta). Auth uchun bu muhim.

**Nega boshqa yuzalar uchun fixed window.** Oddiy, arzon, o‘lchash oson. MVP uchun yetarli; keyin
almashtirish mumkin.

**Tavsiya etilgan default.** Yuqoridagi jadvalni **proposal sifatida** saqlash; hech bir qiymatni tasdiqlangan
deb e’lon qilmaslik. Owner quyidagini tasdiqlaydi: raqamlar biznes uchun maqbulmi.

**Ochiq savol.** L-2, L-3, L-6 uchun 20/60/20 per minut CGNAT’da yetarlimi? Buni **o‘lchash** kerak; hozir
dalil yo‘q. O‘lchanmaguncha bu raqamlar taxmin.

**Qaror qilinmasa risk.** Implementatsiya tasodifiy raqamlar bilan ketadi, keyin ular “shunday qaror” bo‘lib
qoladi.

**Qaysi bosqichdan oldin.** Har bir modul implementatsiyasidan oldin o‘sha modulning qatori.

**Owner tasdig‘i.** **Kerak** — barcha raqamlar biznes qarori.

---

### Q-5 — Edge va application qatlamlari

**Savol.** Nginx va ilova limiteri qaysi vazifani bajaradi?

**Dalil.** S-7 (Nginx “rate limiting”), S-8 (application limit talab), C-4 (vazifa ajratilmagan),
S-9 (`limit_req` faqat auth/search uchun `[PROPOSED]`).

**Taklif etilgan vazifa taqsimoti.**

| Qatlam | Vazifa | Kalit | Nima qilmaydi |
|---|---|---|---|
| Nginx (edge) | Qo‘pol per-IP so‘rov/sekund chegarasi butun `/api/*` uchun; `client_max_body_size`; connection limiti | Client IP (real, `trust proxy` bilan aniqlangan) | Telefon, user, company bo‘yicha hisoblamaydi |
| Application | Identity-aware limit: telefon, user ID, company ID; biznes kvotalar (`5/hour per dealer`) | Auth konteksti + IP (anonim uchun) | Umumiy per-IP DDoS chegarasini takrorlamaydi |

**Muhim qoidalar.**

- Ikki qatlamda **bir xil limit takrorlanmaydi**. Edge’da 20/min per IP, ilovada yana 20/min per IP — bu
  bitta limitning ikki nusxasi, chalkashlik manbai.
- Ikki qatlam **bitta counter emas**. Ular mustaqil; biri ikkinchisining holatini bilmaydi.
- Webhook uchun per-IP limit qo‘llanmasligi kerak (Telegram retry qiladi) — edge istisnosi hujjatlashtirilishi
  shart (C-10).

**Qaror qilinmasa risk.** Ikkala qatlam bir xil limitni qo‘llaydi va foydalanuvchi kutilmagan 429 oladi;
yoki ikkalasi ham “boshqasi qiladi” deb kutadi va hech biri qilmaydi.

**Qaysi bosqichdan oldin.** Deployment/Nginx konfiguratsiyasi yozilishidan oldin.

**Owner tasdig‘i.** **Shart emas** — bu texnik qaror. Owner faqat edge limit uchun qo‘shimcha xarajat
(masalan, WAF) talab qilinsa xabardor qilinadi.

---

### Q-6 — Trusted proxy va client IP

**Savol.** Limiter yozishdan oldin qaysi xavfsizlik shartlari bajarilishi shart?

**Dalil.** F-8 (`trust proxy` yo‘q), F-9 (`req.ip` = proxy manzili), F-10 (Nginx conf yo‘q), F-11 (API porti
host’ga chiqarilgan), S-14 (`exposedHeaders` faqat `X-Request-ID`), S-9 (`X-Forwarded-For` — Nginx vazifasi).

**Majburiy shartlar (preconditions).**

| # | Shart | Sabab |
|---|---|---|
| P-1 | `trust proxy` faqat **aniq ishonchli manzil/CIDR** bilan sozlanadi | `true` har qanday `X-Forwarded-For` qiymatiga ishonadi → limit bypass |
| P-2 | `trust proxy = true` **hech qachon** ishlatilmaydi | Client o‘z IP’sini yozib, limitni chetlab o‘tadi |
| P-3 | Nginx `X-Forwarded-For`ni **qayta yozadi** (append emas, ishonchli qiymat) | Eski header’ni saqlash spoofing beradi |
| P-4 | API origin’ga faqat ishonchli proxy kira oladi (port yopiq, firewall, private network) | F-11: bugun port host’ga chiqarilgan; to‘g‘ridan-to‘g‘ri kirish har qanday limitni chetlab o‘tadi |
| P-5 | `req.ip` **real deployment’da** tekshiriladi (log + test so‘rovi) | Sozlanmagan proxy = hamma user bitta IP’da |
| P-6 | IPv4-mapped IPv6 (`::ffff:1.2.3.4`) normallashtiriladi | Aks holda bir client ikki kalit yaratadi |
| P-7 | Proxy hop soni **taxmin qilinmaydi** | Repository’da Nginx conf yo‘q; hop sonini tanlash asossiz bo‘ladi |

**Nima tanlanmaydi.** Bu hujjat hech qanday IP, CIDR yoki hop sonini **tanlamaydi**. Ular deployment
konfiguratsiyasi bilan birga aniqlanadi — hozir conf fayli yo‘q.

**Qaror qilinmasa risk.** Limiter yoziladi, lekin noto‘g‘ri kalit bilan ishlaydi: barcha foydalanuvchi bitta
“proxy IP” ostida yoki har bir spoof qilingan IP yangi kalit. Ikkalasi ham limitni yaroqsiz qiladi.

**Qaysi bosqichdan oldin.** Har qanday IP-based limiter kodidan oldin.

**Owner tasdig‘i.** **Shart emas** — texnik qaror. Lekin P-4 (origin’ni yopish) deployment o‘zgarishi, shuning
uchun operatsion tomondan tasdiqlanishi kerak.

---

### Q-7 — HTTP 429 va retry contract

**Savol.** 429 javobi qanday ko‘rinadi va client qanday qayta urinadi?

**Dalil.** F-4 (`RATE_LIMITED` tayyor), F-5 (`Retry-After` yo‘q), F-6 (CORS’da ochilmagan),
F-7 (`AUTH_TOO_MANY_ATTEMPTS` — OTP urinishlari uchun), S-1 (hujjat `Retry-After` va’da qiladi).

**Alohida qarorlar.**

| # | Savol | Tavsiya | Sabab |
|---|---|---|---|
| D-1 | `Retry-After` majburiymi? | **Ha**, har 429’da | Client kutish vaqtini biladi; hujjat allaqachon va’da bergan (C-7) |
| D-2 | Qiymat semantikasi | **Sekundlarda butun son** = joriy oyna tugashigacha qolgan vaqt | HTTP sanaga qaraganda oddiy; limiter oynani biladi |
| D-3 | `AUTH_TOO_MANY_ATTEMPTS` qachon? | Faqat **OTP urinishlar chegarasi** (bir kod uchun noto'g'ri urinishlar) tugaganda | Bu HTTP tezlik limiti emas (F-7) |
| D-4 | `RATE_LIMITED` qachon? | **Default** — har qanday HTTP tezlik limiti uchun, shu jumladan auth endpointidagi tezlik limiti | Envelope va catalog tayyor (F-4) |
| D-5 | `X-RateLimit-*` headerlari | **MVP’da yo‘q** | Qo‘shimcha contract yuzasi; client hozir talab qilmaydi. Keyin additive qo‘shish mumkin |

**Cheklovlar.**

- Mavjud error envelope **o‘zgarmaydi**: `{ error: { code, message, details?, requestId, timestamp } }`.
- `message` faqat server catalog’idan: `Too many requests.` / `Too many attempts. Try again later.`
  (`ODR-E03`, `ODR-E04`).
- `Retry-After` javob **headeri**, body emas. `details` ichiga vaqt yozilmaydi.
- Brauzer JS uchun `Retry-After` `exposedHeaders`ga qo‘shilishi kerak (F-6), aks holda frontend uni o‘qiy
  olmaydi.

**Qaror qilinmasa risk.** 429 keladi, lekin client qachon qayta urinishni bilmaydi → tajriba buziladi;
yoki frontend `Retry-After`ni o‘qiy olmay, o‘zi taxminiy backoff qiladi.

**Qaysi bosqichdan oldin.** Birinchi limiter implementatsiyasi bilan birga (auth).

**Owner tasdig‘i.** **Qisman** — header mexanikasi texnik qaror; lekin 429 foydalanuvchiga qanday ko‘rinishi
(message matni, bloklash tajribasi) mahsulot qarori, owner tasdig‘i kerak.

---

## 7. Qo‘shimcha texnik mulohazalar

Bular alohida qaror emas — implementation paytida bajarilishi shart bo‘lgan texnik shartlar.

| # | Masala | Talab |
|---|---|---|
| T-1 | Telefon raqami kalit sifatida | Raw E.164 qiymati log yoki saqlashda **saqlanmaydi**. Keyed HMAC (server secret) variantini baholash kerak; HMAC ishlatilsa, secret rotation counter’larni nolga tushiradi — bu oqibat yozilishi shart |
| T-2 | IPv4-mapped IPv6 | `::ffff:a.b.c.d` → `a.b.c.d` normallashtiriladi; bir client bir kalit |
| T-3 | IPv6 prefix | `/64` ni **universal tasdiqlangan qoida deb ko‘rsatib bo‘lmaydi**. Prefix uzunligi alohida qaror; hozircha to‘liq manzil yoki hujjatlashtirilgan prefix |
| T-4 | Authenticated so‘rov | User ID limiti identity uchun; IP limiti tarmoq/abuse uchun. Ikkalasi **bir-birini almashtirmaydi** |
| T-5 | `X-Company-Id` | Faqat **membership tekshirilgandan keyin** identity key sifatida ishlatiladi. Tekshirilmagan header hech qachon kalit bo‘lmaydi |
| T-6 | Key cardinality | Har kalit uchun TTL va maksimal yozuv soni; memory limit. Cheksiz Map = memory exhaustion. Aniq raqamlar load test bilan |
| T-7 | TTL eviction | Oyna tugagach kalit o‘chadi; tozalash strategiyasi (lazy yoki periodic) tanlanishi va hujjatlashtirilishi kerak |
| T-8 | Health/readiness himoyasi | `GET /api/v1/health` va `GET /health/ready` monitorlar uchun ochiq, lekin limit ostida bo‘lishi kerak. Monitorlar bloklanmasligi uchun alohida, keng limit yoki ichki tarmoq cheklovi |
| T-9 | Loglash | Limiter logida kalit qiymati (telefon, to‘liq IP) yozilmaydi; `requestId`, route, code yoziladi. `SECURITY_REVIEW` §11 qoidasi amal qiladi |

---

## 8. Implementation uchun majburiy preconditions

Limiter kodi yozilishidan oldin bajarilishi shart:

1. **Q-1 va Q-2 javoblari** — arxitektura tanlangan (owner + Technical Lead).
2. **Q-3 javobi** — har yuza uchun failure policy yozilgan.
3. **Q-4 javobi** — har limit uchun kalit, oyna, algoritm tasdiqlangan.
4. **Q-6 P-1…P-7** — `trust proxy` aniq CIDR bilan, origin yopiq, `req.ip` real deployment’da tekshirilgan.
5. **Q-7 D-1…D-5** — 429 contract, `Retry-After`, CORS `exposedHeaders`.
6. **Alert kanali** — fail-open “with alert” deyilishi uchun monitoring tanlangan bo‘lishi kerak (F-14).
7. **Environment kalitlari** — limit, oyna, trust proxy uchun kalitlar `ENVIRONMENT_VARIABLES.md`da
   hujjatlashtirilgan (hozir yo‘q, F-12).
8. **`IMPLEMENTATION_READINESS_GATE.md` 341/326-qatorlari tuzatilgan** — alohida task, bu taskda emas.
9. **Nginx/Compose konfiguratsiyasi mavjud** — hozir repository’da yo‘q (F-10); edge limitni tekshirib
   bo‘lmaydi.
10. **`@nestjs/throttler` mosligi tekshirilgan** — NestJS 12 bilan mosligi tasdiqlanmagan (F-2). Muqobil:
    dependency’siz in-process limiter.

Bu 10 bandning istalgan biri bajarilmasa, limiter “yozilgan lekin ishonchsiz” bo‘ladi.

---

## 9. O-1 / `ODR-A01` bilan muvofiqlik

| `ODR-A01` bandi | Bu proposalda | Holat |
|---|---|---|
| MVP bootstrap’da umumiy cache backend tanlanmaydi | Barcha tavsiyalar yangi cache servissiz ishlaydi (A, B, D, E) | ✅ Muvofiq |
| Umumiy queue backend tanlanmaydi | Limiter queue ishlatmaydi | ✅ Muvofiq |
| Redis/BullMQ faqat alohida asoslangan qaror bilan | Variant C (shared Redis) **tanlanmagan**, faqat taqqoslashda ko‘rsatilgan | ✅ Muvofiq |
| Distributed rate limiting multi-instance production’dan oldin hal qilinadi | Q-2 aynan shu talabni qondirish uchun | ✅ Muvofiq (hal qilinmagan, faqat tayyorlangan) |
| Monitoring va readiness Redis’ga bog‘lanmaydi | Hech bir tavsiya readiness’ni yangi servisga bog‘lamaydi | ✅ Muvofiq |
| Bu qaror ADR-001’ni `Accepted` qilmaydi | Bu hujjat ham hech qanday statusni o‘zgartirmaydi | ✅ Muvofiq |

**Xulosa:** proposal O-1 doirasida qoladi. Redis nomi faqat taqqoslash jadvalida, “majburiy” ma’nosida emas.

---

## 10. Tasdiqlanmagan qiymatlar va ochiq texnik savollar

### 10.1 Tasdiqlanmagan qiymatlar (hammasi `[PROPOSED]`)

`5/min`, `20/min` (auth IP), `60/min` (search), `30/min` (contact-events), `5/hour` (import),
`20/min` (telegram), `300/min` (admin), `1 concurrent import`, oyna uzunliklari, `Retry-After` formati,
`/admin/*` audit qoidasi.

### 10.2 Ochiq texnik savollar

1. B1 (PostgreSQL counter) DB pool’ga qancha yuk beradi? Load test kerak.
2. CGNAT ortida `20/min per IP` yetarlimi? O‘lchanmagan.
3. IPv6 uchun prefix uzunligi qancha? `/64` tasdiqlanmagan.
4. Telefon kaliti HMAC qilinadimi? Secret rotation counter’larni nolga tushiradi — qabul qilinadimi?
5. `@nestjs/throttler` NestJS 12 bilan ishlaydimi? Tekshirilmagan.
6. Alert kanali qaysi (Sentry O-2 open)?
7. Health endpointlar uchun alohida limit yoki ichki tarmoq cheklovi?
8. Webhook umumiy per-IP limitdan qanday chiqariladi (C-10)?
9. Ikki qatlam (edge + app) uchun yagona hujjat qaysi bo‘ladi?

---

## 11. Owner javob varag‘i

Bu jadval owner uchrashuvida to‘ldiriladi. Bo‘sh qatorlar **qaror qilinmagan** degani.

| Savol | Mavzu | Tavsiya | Owner javobi | Sana |
|---|---|---|---|---|
| Q-1 | Pilot limiter arxitekturasi | A3: edge + in-process, faqat auth/OTP, bitta instansiya | | |
| Q-2 | Multi-instance talabi | B1 yoki B4 ni baholash; Redis faqat alohida qaror bilan | | |
| Q-3 | Failure policy | Auth/import fail-closed; catalog fail-open; contact-events edge’ga tayanadi | | |
| Q-4 | Kvotalar va algoritmlar | §6 Q-4 jadvali (barchasi `[PROPOSED]`) | | |
| Q-5 | Edge va app qatlamlari | Edge: qo‘pol per-IP; app: identity-aware; takrorlanmaydi | | |
| Q-6 | Trusted proxy | P-1…P-7 majburiy; `trust proxy = true` taqiqlanadi | | |
| Q-7 | 429 va retry | `Retry-After` majburiy, sekundda; `X-RateLimit-*` yo‘q | | |

---

## 12. Bu hujjat nima emas

- **Owner qarori emas.** Hech bir savol yopilgan emas.
- **ADR emas.** Yangi ADR yaratilmagan; ADR statuslari o‘zgarmagan.
- **`Accepted` arxitektura emas.** Barcha variantlar teng ko‘rsatilgan, biri tanlanmagan.
- **Implementatsiya ruxsati emas.** Kod, test, config, dependency va deployment bu hujjatdan kelib
  chiqmaydi.
- **Readiness gate tuzatishi emas.** `IMPLEMENTATION_READINESS_GATE.md` 341-qatori noto‘g‘ri qoladi;
  tuzatish alohida task.

**Keyingi qadam:** owner javob varag‘ini to‘ldiradi. Keyin alohida task javoblarni
`OWNER_DECISION_REGISTER.md`ga yangi kartalar sifatida yozadi va readiness gate’dagi noto‘g‘ri yozuvni
tuzatadi.
