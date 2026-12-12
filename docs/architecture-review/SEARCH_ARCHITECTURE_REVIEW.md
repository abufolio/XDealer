# Search Architecture Review

Scope: the store-side search (`[FROM_TZ §4.2]`) and its supporting schema, ranking and performance claims. This
document defines the target design; it does not change the chosen technology (PostgreSQL + `pg_trgm` + FTS,
per ADR-005).

## 1. Requirements as stated

| Requirement | Source | Verifiable? |
|---|---|---|
| Search by product name | `[FROM_TZ §4.2]` | Yes |
| Search by brand | `[FROM_TZ §4.2]` | Yes |
| Search by category | `[FROM_TZ §4.2]` | Yes |
| Search by barcode | `[FROM_TZ §4.2]` | Yes |
| Search by synonyms ("sinonim nomlari") | `[FROM_TZ §4.2]` | **No artifact existed** |
| Partial typo correction | `[FROM_TZ §4.2]` | Partially |
| Uzbek, Russian and Latin spellings | `[FROM_TZ §4.2]` | **No artifact existed** |
| Results within 300–500 ms ("intiylish") | `[FROM_TZ §4.2]` | **No dataset/protocol** |
| Add a dedicated search service when the catalog grows | `[FROM_TZ §4.2]` | Allowed, not required |
| Record every search in statistics | `[FROM_TZ §4.2]` | Yes |

Two wording notes that matter for implementation:

- The TZ says "intiylish" (strive for), not "must". The documentation had turned it into a hard acceptance
  criterion. This review keeps it as a target with a **defined benchmark**; the acceptance criterion becomes
  "meets the target on the defined dataset", which is testable.
- The TZ permits a dedicated search service; it does not require one. Adding one now would be a technology change
  needing an ADR and operational cost for an MVP with a single launch region.

## 2. Failure modes that were not addressed

| Query | Expected | Old design's behavior | Cause |
|---|---|---|---|
| `Кока-кола` | Coca-Cola products | Nothing (Cyrillic has no Latin terms) | No transliteration, no Cyrillic aliases |
| `koka kola` | Coca-Cola | Nothing or weak trigram match | No alias |
| `Coca Cola 1.5` | 1.5 L products | Weak: `1.5` vs `1,5` vs `1.5 L` not normalized | No numeric/unit normalization |
| `1500 ml` | 1.5 L products | Nothing | Units not parsed |
| `кола 0,5 л` | 0.5 L products | Nothing | Same |
| `cocacola` | Coca-Cola | Trigram similarity likely, rank unreliable | No exact alias |
| `coca-cola` vs `coca cola` | Same result | Depends on punctuation handling | No stored normalized form |
| Barcode with leading zero | Product | Miss | No barcode normalization |
| `non` (3-letter) | Products containing "non" | Full scan or poor trigram plan | Short-query strategy undefined |
| `энергетик` | Energy drinks | Category not matched | Category terms not indexed for text search |

The root cause of all of them is the same: the design indexed the **raw display name** and deferred normalization to
"the application" without specifying it.

## 3. Target architecture

Still one datastore. Five layers:

```
input
  └─ normalize()            application, pure function, unit-tested
       └─ parse intent       barcode? quantity? category term?
            └─ SQL query     exact → alias → prefix → trigram → FTS
                 └─ rank     deterministic score
                      └─ hydrate offers (visibility predicate)
                           └─ record search statistic (async)
```

### 3.1 Normalization (one function, both sides)

Applied identically to stored text and query text. Written once in `common/search/normalize.ts`, unit-tested with
the corpus in §7.

```
normalize(s):
  1. Unicode NFKC
  2. lowercase (locale-independent; Uzbek and Russian both handled by case folding)
  3. replace ё→е, й→и only for the Cyrillic index form (keeps Russian matching sane)
  4. Cyrillic → Latin transliteration (table in §3.2)
  5. remove diacritics (unaccent)
  6. collapse punctuation and whitespace to single spaces
  7. normalize decimal comma to dot: "1,5" → "1.5"
  8. normalize unit spellings: "л","l","litr","литр" → "l"; "мл","ml" → "ml"; "кг","kg" → "kg"; "г","g" → "g";
     "дона","dona","шт","pcs" → "piece"
  9. attach unit to number: "1.5 l" → "1.5l"; "1500 ml" → "1500ml"
 10. strip leading zeros in barcode-like tokens of 8/12/13/14 digits
```

The normalized string is stored, indexed, and never shown to users.

### 3.2 Transliteration table

Deterministic, bidirectional-friendly, and **not** a full academic standard — it is tuned for brand names as typed
by Uzbek and Russian speakers:

| Cyrillic | Latin | Cyrillic | Latin |
|---|---|---|---|
| а | a | р | r |
| б | b | с | s |
| в | v | т | t |
| г | g | у | u |
| д | d | ф | f |
| е/э | e | х | h |
| ж | j | ц | ts |
| з | z | ч | ch |
| и | i | ш | sh |
| й | y | щ | sh |
| к | k | ъ/ь | (dropped) |
| л | l | ы | i |
| м | m | ю | yu |
| н | n | я | ya |
| о | o | ў | o |
| п | p | қ | q |
| ғ | g | ҳ | h |

Both the Cyrillic original and the transliterated form are indexed, so a Russian-typing user matches a Latin product
name and vice versa. This is why both forms are stored rather than only the transliteration: "Кока-кола" must match
"Coca-Cola" and "Кола" must still match a Russian-only entry.

### 3.3 Data model additions

Nullable `locale` uniqueness in the two tables below is specified, not implemented: ordinary UNIQUE permits multiple
NULL scopes in PostgreSQL. The intended separate partial indexes for NULL and non-NULL locales are listed in
[DATABASE_RULES §13.1](../database/DATABASE_RULES.md). Prisma 7 representation and migration replay remain unverified.

```sql
-- Per-product searchable document (maintained on write, not a generated column:
-- it aggregates translations, brand and aliases)
products.search_text        text NOT NULL DEFAULT ''
products.search_text_ru     text NOT NULL DEFAULT ''
products.normalized_name    text NOT NULL DEFAULT ''

create table product_search_terms (
  id           uuid primary key,
  product_id   uuid not null references products(id) on delete cascade,
  term         text not null,          -- raw alias as entered
  term_normalized text not null,       -- normalize(term)
  locale       varchar(8) null,        -- uz-Latn | ru | null = any
  weight       smallint not null default 10,  -- 100 exact brand, 50 alias, 10 derived
  source       enum('moderator','dealer','system') not null default 'system',
  created_at   timestamptz not null
  -- Logical unique scope; nullable locale requires the two partial indexes specified in DATABASE_RULES §13.1.
);

create table search_synonyms (             -- global query rewriting
  id         uuid primary key,
  term_from  text not null,                -- normalized
  term_to    text not null,                -- normalized
  locale     varchar(8) null,
  is_active  boolean not null default true
  -- Logical unique scope; nullable locale requires the two partial indexes specified in DATABASE_RULES §13.1.
);
```

Why a table and not a `text[]` column: aliases need provenance (moderator vs dealer), weight, locale and an index
that supports trigram matching on the alias itself. A `text[]` cannot be trigram-indexed per element efficiently.

`search_synonyms` handles the general case (`кока кола → coca cola`, `энергетик → energetik`) and is curated by a
moderator; `product_search_terms` handles per-product aliases (`Кока-Кола`, `Coke`, `кока кола 1.5`).

### 3.4 FTS configuration

- Use the `simple` configuration, not `russian` and not `english`.
  - There is no Uzbek stemmer in PostgreSQL. `russian` would stem Uzbek words incorrectly and would not match Latin
    input. `simple` lowercases and splits — which is exactly what is needed once the application has normalized the
    text.
- FTS provides **ranking and multi-term AND matching**; `pg_trgm` provides **typo tolerance**. Neither is sufficient
  alone: FTS misses typos, trigram has poor relevance ordering on large sets.
- Store the document in a `tsvector` column maintained by a trigger or by the service on write, so the GIN index is
  on a stable column rather than on an expression that must be recomputed identically in every query.

```sql
create index products_search_fts on products using gin (search_vector);
create index products_name_trgm on products using gin (normalized_name gin_trgm_ops);
create index product_terms_trgm on product_search_terms using gin (term_normalized gin_trgm_ops);
```

### 3.5 Query pipeline and ranking

```
1. barcode?          → exact barcode lookup, score 1000
2. rewrite synonym   → apply search_synonyms (longest match first)
3. exact alias       → product_search_terms exact, score 900 + weight
4. exact name        → normalized_name equality, score 800
5. prefix            → normalized_name LIKE 'q%', score 700
6. trigram           → similarity(normalized_name, q) >= 0.30, score 300 + 300 * similarity
7. FTS               → ts_rank_cd(search_vector, query), score 100 + 100 * rank
UNION ALL, keep max score per product, ORDER BY score DESC, product_id
```

Rules:

- Filters (region, brand, category, price range, min order, availability, freshness) are applied **before** ranking
  on the offer join, so a product with no visible offer cannot rank.
- Only `companies.status='verified'`, `dealer_offers.status='active'`, `freshness<>'excluded'` offers participate.
- The product's `lowestPrice` is computed within the product's dimension only (see [DATABASE_REVIEW](DATABASE_REVIEW.md) §9).
- Ranking is deterministic for a fixed input: all ties break on `product_id`. This is a testability requirement, not
  a preference.
- Short queries (1–2 characters) use prefix matching only; trigram on 2 characters produces too many candidates and
  is a cheap DoS vector.

### 3.6 Barcode search

- Separate endpoint semantics (`GET /search/barcode`) with exact normalized match; never fuzzy.
- Normalization: digits only, strip spaces and dashes, strip a single leading zero when the remaining length is a
  valid GTIN length (8/12/13/14).
- Store both `barcode` (as printed) and `barcode_normalized`; unique on `barcode`, index on `barcode_normalized` (not
  unique: EAN-13 `0` + UPC-A can normalize to the same value, which is legitimate).
- Check digits are **not** enforced on input (dealer-printed internal codes exist); they are used only to rank an
  exact-length match above a zero-stripped match.

### 3.7 Filters, pagination, sorting

| Concern | Rule |
|---|---|
| Filters | `regionId`, `districtId`, `brandId`, `categoryId`, `minPrice`, `maxPrice`, `minOrder`, `hasDelivery`, `hasPromotion`, `updatedWithin` |
| Price filters | Applied to the normalized comparison price, not the raw `price` (otherwise a box offer is filtered out by a per-piece range) |
| Pagination | Offset for MVP; `limit` default 20, max 100; `page * limit ≤ 10 000` (deeper pages return `400 PAGINATION_TOO_DEEP`) |
| Sort | `relevance` (default), `price_asc`, `price_desc`, `newest`, `most_contacted` |
| Stable ordering | Every sort appends `product_id` as the final tie-break |
| Total count | `COUNT(*) OVER()` on the window, or a separate count query with a cap; exact totals beyond the cap are approximate and labelled `totalIsExact: false` |

Keyset pagination is the correct long-term answer and is documented as `[DEFERRED]`; it changes the API contract and
is not justified until a real page-depth problem is measured.

### 3.8 Caching

- No cache backend is selected (ADR-001). If a cache is added later, a provisional key is `search:v1:<sha1(normalized_query|filters|locale)>` with a 60 s TTL.
- Cache only the **id list**, never the offer prices (freshness is a correctness signal).
- Invalidate by TTL, not by event: price updates are too frequent to invalidate precisely, and 60 s of stale
  ordering is acceptable while prices themselves are re-read.
- A cache outage degrades latency, not correctness.

## 4. Index strategy

| Index | Purpose | Notes |
|---|---|---|
| `products.search_vector` GIN | FTS rank | `simple` config |
| `products.normalized_name` GIN `gin_trgm_ops` | Typo tolerance on names | Requires `pg_trgm` |
| `product_search_terms.term_normalized` GIN `gin_trgm_ops` | Alias/typo | |
| `product_search_terms(product_id)` | Document rebuild | |
| `product_barcodes(barcode_normalized)` | Exact lookup | Non-unique by design |
| `products(status, category_id)` partial `WHERE status='active'` | Category browse | |
| `dealer_offers(product_id, status, freshness)` partial `WHERE status='active'` | Offer hydration | The hot join |
| `offer_regions(region_id, district_id)` | Region filter | |
| `searches(created_at)` BRIN | Statistics | Append-only |

Deliberately absent: a trigram index on `products.description` (never searched), a GIN index on `search_text_ru` as a
separate document (Russian text is folded into the main document after transliteration), and any index on
`dealer_offers.price` alone (price filters operate on the normalized expression, and a bare index would not be used).

## 5. Performance: from claim to benchmark

The documentation previously repeated "300–500 ms" without a dataset. This section defines the measurement. The
numbers below are **targets to be verified**, not measured results.

### 5.1 Benchmark dataset

| Entity | Volume | Rationale |
|---|---|---|
| Products | 50 000 | Namangan + national expansion headroom |
| Product translations | 150 000 | uz-Latn + ru average 3 per product |
| Product search terms | 100 000 | ~2 aliases per product |
| Dealers (companies) | 300 | Regional reality |
| Dealer offers | 120 000 | ~2.4 offers per product |
| Offer regions | 300 000 | Multi-region |
| Searches (history) | 1 000 000 | 6 months at expected volume |

Synthetic data must include: 30 % Cyrillic-only names, 20 % mixed-script, 10 % with no alias, realistic duplicate
name stems (five cola variants), and 5 % of products with no active offer.

### 5.2 Protocol

1. Seed the dataset into a PostgreSQL instance sized like production (2 vCPU, 4 GB, SSD).
2. Run `ANALYZE`; record index sizes.
3. Warm 100 queries; then run each of the 40 benchmark queries 50 times with 20 concurrent clients.
4. Record p50, p95, p99, and `EXPLAIN (ANALYZE, BUFFERS)` for the slowest 5.
5. Repeat with a cold cache (restart, no warm) to measure the worst realistic case.
6. If a cache is later selected, run once more with it disabled to isolate SQL cost.

### 5.3 Targets `[PROPOSED]`

| Scenario | Target | Failure action |
|---|---|---|
| Exact barcode | p95 ≤ 50 ms | Index/plan check |
| Exact/alias name, warm cache | p95 ≤ 120 ms | — |
| Trigram typo query, warm cache | p95 ≤ 350 ms | Add index, tune `pg_trgm.similarity_threshold` |
| Trigram typo query, cold cache | p95 ≤ 500 ms | Acceptable ceiling |
| Broad query (`non`) | p95 ≤ 500 ms with 20 results | Cap candidates, prefix-only for short queries |
| Full search endpoint (hydration included) | p95 ≤ 500 ms | This is the acceptance criterion |
| Error rate under load | < 0.1 % 5xx | — |

If the full endpoint exceeds 500 ms p95 **after** index and query tuning on this dataset, the ADR-005 revisit trigger
fires and a dedicated engine (Meilisearch or Typesense, compared in D-05) is evaluated. It is not adopted pre-emptively.

### 5.4 Why not claim more

The TZ's 300 ms lower bound is achievable for name/alias queries and not for broad trigram scans on 50 000 products
without an in-memory index. The honest statement is: *target p95 ≤ 500 ms for the full endpoint on the dataset above;
typical name searches are expected well below that*. Documentation must not promise 300 ms as a guarantee.

## 6. Acceptance criteria (measurable)

| ID | Criterion | Method |
|---|---|---|
| SR-01 | `Coca Cola 1.5`, `coca-cola 1,5 l`, `Coca-Cola 1500 ml`, `Кока кола 1.5л` return the same product set | Automated corpus test |
| SR-02 | `Кока-кола` returns Coca-Cola products | Corpus |
| SR-03 | `koka kola` returns Coca-Cola products via alias/synonym | Corpus |
| SR-04 | A single-character typo in a name still returns the product in the top 5 | Corpus (edit-distance-1 generation) |
| SR-05 | Barcode with and without a leading zero returns the same product | Corpus |
| SR-06 | `1500 ml` and `1.5 l` return the same products | Corpus |
| SR-07 | A product with only an excluded offer does not appear | Fixture |
| SR-08 | A product from a suspended dealer does not appear | Fixture |
| SR-09 | Ranking is identical across two runs on the same data | Determinism test |
| SR-10 | p95 ≤ 500 ms on the §5.1 dataset | Benchmark script |
| SR-11 | Every query inserts one `searches` row (no PII) | Integration test |
| SR-12 | `EXPLAIN` shows no sequential scan on `products` for a name query | Plan assertion in CI |

SR-12 is the cheapest guard against a silent relevance/performance regression and should run as a test, not a manual
review.

## 7. Test corpus

Fourteen query cases, expanded to ~120 variants in the automated test. Expected product ids are asserted, not just
"some results".

| # | Query | Expected intent |
|---|---|---|
| 1 | `Coca Cola 1.5` | Coca-Cola 1.5 L family |
| 2 | `coca-cola 1,5 l` | Same as 1 |
| 3 | `Coca-Cola 1500 ml` | Same as 1 |
| 4 | `Кока кола 1.5л` | Same as 1 |
| 5 | `кока-кола` | Coca-Cola (any size) |
| 6 | `koka kola` | Coca-Cola |
| 7 | `cocacola` | Coca-Cola |
| 8 | `cocca cola` | Coca-Cola (typo) |
| 9 | `энергетик` | Energy drinks category |
| 10 | `non` | Bread products |
| 11 | `shakar 1 kg` | Sugar 1 kg |
| 12 | `o'simlik yog'i 5l` | Vegetable oil 5 L (apostrophe variant) |
| 13 | `4780000000000` (barcode) | Exact product |
| 14 | `suv 0.5` | Water 0.5 L |

Case 12 is included deliberately: Uzbek Latin uses `oʻ`/`o'`, and apostrophe handling is a common failure.

## 8. Operational considerations

| Concern | Decision |
|---|---|
| Index maintenance | `search_vector` updated in the same transaction as product/translation/alias writes; a nightly job rebuilds all documents and reports drift |
| Reindex cost | `REINDEX CONCURRENTLY` documented; trigram indexes are the largest objects in the DB |
| Relevance tuning | `search_synonyms` is data, not code: a moderator can fix a bad query without a deployment |
| Analytics | `searches` rows power "no results" reporting, which is the input for synonym curation |
| Abuse | Query length ≤ 100 chars, ≤ 6 filters, rate limited; short queries prefix-only |
| Multi-locale | One document per locale, one search path; no per-locale endpoints |

## 9. Alternatives (for completeness)

| Option | Why not now |
|---|---|
| Elasticsearch/OpenSearch | A second datastore, JVM heap tuning, index sync, backup, monitoring — for a 50 k-product catalog. Revisit only on measured failure. |
| Meilisearch | Excellent typo tolerance and simple ops, but a second write path and a second consistency problem. The strongest fallback if the benchmark fails. |
| Typesense | Similar trade-off; good relevance, extra infrastructure. |
| `ILIKE '%q%'` | Sequential scan, no ranking, no typo tolerance. Not an option. |
| `pg_trgm` only | Relevance ordering is poor at scale; FTS rank is needed for multi-term queries. |

## 10. Verdict

The chosen technology is **appropriate for the MVP**. What was missing was the linguistic layer and a measurement
definition. With the normalization pipeline, alias/synonym tables, barcode normalization, deterministic ranking and
the benchmark protocol above, search has measurable acceptance criteria for the first time.

Residual risk: Uzbek morphology (agglutinative suffixes, e.g. `shakarning`) is not stemmed. Prefix matching covers
most of it; a suffix-stripping step is `[DEFERRED]` until real query logs show the need.
