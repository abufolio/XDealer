# Glossary

Domain and technical vocabulary used across XDealer documentation.
Terms are given in Uzbek (Latin) with Russian and English equivalents where relevant.

## Business terms

| Term | Uzbek | Russian | English | Definition |
|---|---|---|---|---|
| Diler | Diler | Дилер | Dealer | Company that distributes FMCG goods to stores. Owns offers, prices and service regions. |
| Distribyutor | Distribyutor | Дистрибьютор | Distributor | Large supplier that may have several branches and many dealers. |
| Do'kon | Do'kon | Магазин | Store | Retail outlet (grocery, minimarket, retail point) that searches and compares. |
| Chakana savdo nuqtasi | Chakana savdo nuqtasi | Розничная точка | Retail point | Physical retail location. |
| Minimal buyurtma | Minimal buyurtma | Минимальный заказ | Minimum order | Smallest quantity a dealer accepts for an offer. |
| Taklif | Taklif | Предложение | Offer | A dealer's commercial terms for one canonical product. **Not** a product. |
| Umumiy mahsulot katalogi | Umumiy mahsulot katalogi | Единый каталог товаров | Canonical product catalog | Single catalog of products with one ID per product. |
| Narx yangiligi | Narx yangiligi | Актуальность цены | Price freshness | Age-based state of an offer price (new / update recommended / stale / excluded). |
| Eskirgan narx | Eskirgan narx | Устаревшая цена | Stale price | Offer price older than the stale threshold. |
| Aksiya | Aksiya | Акция | Promotion | Time-limited discount or special price published by a dealer. |
| Hudud | Hudud | Регион | Region | Oblast-level geography (e.g. Namangan). |
| Tuman | Tuman | Район | District | District within a region. |
| Shahar | Shahar | Город | City | City within a district. |
| Xizmat ko'rsatish hududi | Xizmat ko'rsatish hududi | Зона обслуживания | Service region | Region/district a dealer delivers to. |
| Kontakt hodisasi | Kontakt hodisasi | Событие контакта | Contact event | Record of a store pressing call/Telegram on an offer. |
| Tekshiruv | Tekshiruv | Проверка | Verification | Admin review of a dealer before it becomes visible. |
| Tasdiqlangan diler | Tasdiqlangan diler | Подтверждённый дилер | Verified dealer | Dealer approved by admin and visible in the public catalog. |
| Tarif | Tarif | Тариф | Plan / subscription plan | Paid dealer plan. |
| Obuna | Obuna | Подписка | Subscription | Active plan subscription of a dealer. |
| Shikoyat | Shikoyat | Жалоба | Complaint | Report submitted by a store or dealer about content. |
| Moderator | Moderator | Модератор | Moderator | Role that reviews dealers and products. |
| STIR | STIR | ИНН / СТИР | Tax ID | Uzbek taxpayer identification number. |
| FMCG | FMCG | FMCG | Fast-moving consumer goods | Groceries, drinks, household goods, hygiene. |
| B2B | B2B | B2B | Business-to-business | Business model here. |
| Quti | Quti | Коробка | Box / case | Packaging unit containing N pieces. |
| Qutidagi dona soni | Qutidagi dona soni | Количество в коробке | Units per box | Number of pieces in one box. |
| O'lchov birligi | O'lchov birligi | Единица измерения | Unit of measure | piece / box / kg / liter. |
| Qadoqlanish turi | Qadoqlanish turi | Тип упаковки | Packaging type | PET, glass, sachet, etc. |
| Shtrix-kod | Shtrix-kod | Штрих-код | Barcode | Product barcode; must be unique per product. |
| Brend | Brend | Бренд | Brand | Manufacturer brand. |
| Kategoriya | Kategoriya | Категория | Category | Product category (with subcategories). |

## Technical terms

| Term | Meaning in XDealer |
|---|---|
| Canonical product | The single stored product entity. All dealers attach offers to it. |
| Dealer offer | `dealer_offers` row: dealer + product + price + unit + regions + validity. |
| Selling unit | Unit in which an offer's price is stated: piece, box, gram, kilogram, milliliter, liter (`selling_unit`). |
| Price freshness state | Derived state: `fresh`, `update_recommended`, `stale`, `excluded`. |
| Offer region | Region/district a specific offer serves (`offer_regions`). |
| Service region | Region/district a dealer serves overall (may differ from offer regions). |
| Modular monolith | One deployable NestJS backend with strict module boundaries. |
| Company | Legal entity. A user can be a member of multiple companies with separate permissions. |
| Company member | Membership of a user in a company with a company-scoped role. |
| Company branch | Sub-division of a company with its own address and regions. |
| Tenant / multi-tenancy | Isolation of company data. Never cross-company reads. |
| IDOR | Insecure Direct Object Reference — accessing another company's object by ID. |
| RBAC | Role-Based Access Control. |
| Object-level authorization | Per-resource ownership/company check on top of RBAC. |
| OTP | One-time password sent by SMS for phone verification and login. |
| Refresh token rotation | Each refresh invalidates the previous refresh token. |
| initData | Telegram-signed payload proving the Mini App user's identity. |
| Mini App | Telegram web app launched inside Telegram, reusing the Next.js frontend. |
| Canonical name | Normalized name used for dedupe/match (e.g. "coca cola 1.5"). |
| Match candidate | Import row that likely matches an existing product; moderator confirms. |
| Soft delete | `deleted_at` marker instead of physical deletion. |
| Audit log | Immutable record of significant actions with actor, entity and before/after. |
| Price history | Append-only record of every offer price change. |
| Export (Excel/CSV) | Dealer export of products/statistics; admin export of reports. |
| Import job | Background job processing an Excel upload. |
| Background job | Async work for imports, notifications and exports. The execution mechanism is deferred (ADR-001). |
| Full-text search | Search across product name, brand, category, barcode and synonyms. Implemented with PostgreSQL FTS + `pg_trgm` `[ARCHITECTURE_DECISION]` (ADR-005) — the technology is not the definition. |
| Pagination | Server-side paged list responses. |
| Rate limiting | Per-IP / per-user request throttling. |
| Staging / production | Separated deployment environments. |
