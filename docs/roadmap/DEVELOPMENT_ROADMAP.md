# Development Roadmap

Estimates from the TZ `[FROM_TZ §19]` for a small experienced team: **12–16 weeks** across 10 stages. These are
planning estimates, not commitments; real duration depends on team size and design readiness.

## 1. Stages

| Stage | Work | Estimate | Exit criteria |
|---|---|---|---|
| 1 | Architecture and UI/UX design | 1–2 weeks | Approved architecture + screen inventory |
| 2 | Database and backend foundation | 2 weeks | Schema migrated; auth skeleton; health checks |
| 3 | Auth and user cabinets | 1 week | OTP login, store profile, dealer profile |
| 4 | Product catalog and search | 2 weeks | Canonical catalog, search, filters, product detail |
| 5 | Dealer offers and pricing | 2 weeks | Offers, comparison, price history, freshness |
| 6 | Excel import and promotions | 1–2 weeks | Import pipeline, promotions module |
| 7 | Admin panel | 1–2 weeks | Verification, catalog admin, complaints, plans |
| 8 | Analytics and plans | 1 week | Dealer/admin analytics, subscription limits |
| 9 | Testing and security | 1–2 weeks | Test suites, security review, IDOR tests |
| 10 | Namangan launch | 1 week | Deployment, backup drill, onboarding |

Total: 12–16 weeks.

## 2. Stage dependencies

```mermaid
flowchart LR
    S1["1. Architecture/UI"] --> S2["2. DB/Backend"]
    S2 --> S3["3. Auth"]
    S3 --> S4["4. Catalog/Search"]
    S4 --> S5["5. Offers/Pricing"]
    S5 --> S6["6. Import/Promotions"]
    S6 --> S7["7. Admin"]
    S7 --> S8["8. Analytics/Plans"]
    S8 --> S9["9. Testing/Security"]
    S9 --> S10["10. Launch"]
```

Stages 5 and 4 can partially overlap after the schema and product model are fixed. Stage 6 depends on the
offer model.

## 3. Weekly demo rule

The TZ requires a working version every week, reviewed by the client `[FROM_TZ §19]`. Each stage ends with a
demo and feedback, which may adjust later estimates.

## 4. Team shape `[ASSUMPTION]`

| Role | Count |
|---|---|
| Backend engineer | 1–2 |
| Frontend engineer | 1–2 |
| Designer | 1 (stage 1 + ongoing) |
| QA | 1 (from stage 4) |
| DevOps | part-time |

## 5. Risks to the schedule

| Risk | Impact | Mitigation |
|---|---|---|
| Telegram Mini App scope grows | +1–2 weeks | Reuse web; verify initData early |
| Product matching is harder than expected | +1–2 weeks | Moderator queue as a safety net |
| Search performance at scale | +1 week | Indexes early; load test at stage 5 |
| Payment integration pulled into MVP | Uncertain | Keep manual confirmation |
| Legal review delays launch | 1–3 weeks | Start legal review in stage 1 |

## 6. Launch readiness

Namangan launch (stage 10) requires: verified dealers ready, catalog populated, backup tested, monitoring live,
support process defined, and acceptance scenarios passing.

## 7. Post-MVP

See [FUTURE_PHASES.md](FUTURE_PHASES.md).
