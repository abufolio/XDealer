# ADR-005 — Search Strategy

- **Status:** Proposed (awaiting project-owner approval)
- **Date:** 2026-12-03
- **Related:** [DATABASE_DESIGN](../database/DATABASE_DESIGN.md),
  [NON_FUNCTIONAL_REQUIREMENTS](../requirements/NON_FUNCTIONAL_REQUIREMENTS.md), [PRODUCT_ENDPOINTS](../api/PRODUCT_ENDPOINTS.md)

## Context

Search is the core store experience `[FROM_TZ §4.2]`. Required behavior:

- search by name, brand, category, barcode and synonyms;
- typo tolerance;
- Uzbek Latin, Cyrillic and Russian names;
- target 300–500 ms `[FROM_TZ §4.2, §17.1]`;
- scale to 100,000+ offers `[FROM_TZ §17.2]`;
- record every search `[FROM_TZ §4.2]`.

The TZ allows PostgreSQL full-text now and a dedicated search service later `[FROM_TZ §4.2]`.

## Problem

What search implementation should the MVP use to meet latency and relevance without adding operational
complexity?

## Considered alternatives

1. **PostgreSQL Full-Text Search + `pg_trgm` + targeted indexes (chosen).**
2. Elasticsearch/OpenSearch from day one.
3. Meilisearch/Typesense.
4. Naive `ILIKE '%q%'`.

## Decision

Use PostgreSQL as the search engine at the MVP stage:

1. `pg_trgm` extension; GIN indexes on `products.canonical_name` and `product_translations.name`.
2. `tsvector` full-text column/index for ranked term matching (language configuration per locale).
3. Query pipeline: exact barcode → exact normalized match → trigram similarity → FTS rank.
4. Filters (region, brand, category, price, min order) applied in SQL joins over offers.
5. Server-side pagination; an optional short-TTL cache for hot queries. No cache backend is selected (ADR-001).
6. Every query recorded in `searches`.
7. A dedicated engine is added only if measured latency fails NFR-002.

## Rationale

- Zero additional infrastructure; PostgreSQL is already required.
- `pg_trgm` handles typos and transliteration variants reasonably.
- FTS + trigram covers the MVP catalog size comfortably.
- Avoids the operational cost of a second datastore for a 12–16 week MVP.
- The TZ explicitly permits this path.

## Consequences

**Positive:** one datastore, simpler ops, transactional consistency with catalog data, low cost.

**Negative / trade-offs:**
- Complex relevance tuning is harder than with a dedicated engine.
- Very large catalogs may eventually need a separate index.
- Cyrillic/Latin normalization must be handled in the application or via `unaccent` + custom dictionaries.

## Implementation notes

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX products_name_trgm
  ON products USING gin (canonical_name gin_trgm_ops);

CREATE INDEX product_translations_name_trgm
  ON product_translations USING gin (name gin_trgm_ops);
```

- Normalize input (lowercase, punctuation, Cyrillic mapping) before querying.
- Rank: exact > prefix > trigram similarity > FTS rank.
- Always filter to verified dealers and non-excluded offers.

## Risks

| Risk | Mitigation |
|---|---|
| p95 > 500 ms at 100k offers | Load test at stage 5; add composite indexes; optional short-TTL cache (backend not selected) |
| Poor typo tolerance for Cyrillic | Normalization dictionary; test corpus |
| Relevance feels wrong | Weighted ranking + curated synonyms table `[PROPOSED]` |
| Index bloat/write cost | Monitor; tune `pg_trgm` settings |

## Revisit trigger

Revisit if, at the agreed test load, search p95 exceeds 500 ms after index and query tuning, or if relevance
requirements grow beyond what SQL ranking can express.
