# Namangan Region and District Catalog Recommendation

Status: recommendation only. No schema or migration changes are made by this task.

## Current usage

- `companies.region_id` is a nullable UUID scalar with no foreign key.
- `company_branches.region_id` and `district_id` are required UUID scalars with no foreign key.
- `stores.district_id` is a nullable UUID scalar with no foreign key.
- Store search matches a dealer to a store only when both companies have the same non-null `region_id`.
- No `regions` or `districts` tables exist in the authorized schema.

## Recommendation

1. Create a separate reference schema outside the company transaction tables:
   - `regions(id uuid, code text unique, name_uz text, name_ru text, status text, created_at, updated_at)`
   - `districts(id uuid, region_id uuid, code text unique within region, name_uz text, name_ru text, status text, created_at, updated_at)`
2. Use stable business codes as the integration key, not UUIDs:
   - Region code example: `UZ-NM` for Namangan region.
   - District code example: `UZ-NM-CHUST` for Chust district.
   Keep UUIDs as surrogate primary keys only.
3. Add foreign keys in a later migration after the reference data is loaded:
   - `companies.region_id -> regions.id`
   - `company_branches.region_id -> regions.id`
   - `company_branches.district_id -> districts.id`
   - `stores.district_id -> districts.id`
4. Require districts to belong to exactly one region. Use a unique constraint on `(region_id, code)` and a foreign key from `districts.region_id` to `regions.id`.
5. Keep existing company and store rows valid during migration:
   - Add nullable foreign keys first.
   - Backfill from an approved source or leave null where the source is unknown.
   - Do not fabricate UUIDs or district rows.
6. Authoritative source data required:
   - Uzbekistan administrative division list from an official government or standards source.
   - Namangan region and all district names in Uzbek and Russian.
   - Stable codes agreed by the product owner.
   - Any pilot-specific district grouping approved by operations.

## Compatibility impact

- Existing `region_id` values are UUIDs without a reference table. They cannot be validated until the catalog is loaded and backfilled.
- Store search continues to work with the current equality rule; a future foreign key does not change search behavior.
- No application code change is required for this recommendation.
- Company and store records with null region or district remain allowed unless a later policy makes them required.

## Explicitly not done

- No `regions` or `districts` tables are created.
- No migration is added.
- No district UUIDs are invented.
- No seed data is inserted.
