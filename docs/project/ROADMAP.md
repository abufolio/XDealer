# Delivery sequence

Execution index for the [MVP](../roadmap/MVP.md) and [remediation register](../planning/PRODUCTION_REMEDIATION_ROADMAP_V1.md). Module presence indicates implementation, not end-to-end acceptance.

1. Preserve the monorepo, CI, health checks and module boundaries. Finish Telegram 1B.8A offline authorization, recovery and mocked transport tests. Gate staging separately under [ODT-11](../planning/TELEGRAM_OWNER_DECISIONS_V1.md).
2. Exercise the Namangan store journey. API modules cover auth, company membership, products, dealer offers, store search and contacts. Web features cover auth, companies, dealer offers and store search. Verify identity, tenant permissions, verified dealer visibility, regional filters, comparable units, price freshness and contact attribution together.
3. Close supply-side gaps. Check dealer publishing and admin moderation against the API, then verify approved Excel import requirements. Confirm export scope before implementation. Do not assume admin UI or bulk operations are complete.
4. Validate security, reliability, recovery and operations against the remediation register. Require evidence for outstanding P0/P1 items and Owner release decisions before pilot. Keep later Telegram linking, Mini App and payments separate.
