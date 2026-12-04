# Acceptance Criteria

The TZ states that a working UI alone is not enough for acceptance `[FROM_TZ §18]`. The system must pass every
scenario below, plus the mandatory delivery conditions in §18.1.

## 1. Scenario acceptance table `[FROM_TZ §18]`

| # | Scenario | Expected result | Maps to |
|---|---|---|---|
| AC-01 | A store registers | A profile is created | FR-010, TC-01 |
| AC-02 | A dealer registers | It enters the verification queue | FR-011/012, TC-02 |
| AC-03 | Admin approves the dealer | The dealer appears in the catalog | FR-013/074, TC-03 |
| AC-04 | A dealer adds a product | An offer is created | FR-024/032, TC-04 |
| AC-05 | A second dealer adds the same product | **No** new product is created; a new offer is created | FR-020/026, TC-05 |
| AC-06 | A store searches a product | Relevant results appear | FR-045, TC-06 |
| AC-07 | A store compares prices | Prices are shown in the correct unit | FR-035, TC-07 |
| AC-08 | A store calls a dealer | A contact event is recorded | FR-054/055, TC-08 |
| AC-09 | A dealer updates a price | The new price and timestamp are stored | FR-036/037, TC-09 |
| AC-10 | A price expires | The offer is marked stale | FR-039/040, TC-10 |
| AC-11 | A dealer uploads Excel | Data is validated and imported | FR-059–063, TC-11 |
| AC-12 | A dealer creates a promotion | The promotion appears during its period | FR-066, TC-12 |
| AC-13 | A plan expires | Plan restrictions apply | FR-088, TC-13 |
| AC-14 | A user tries to access another dealer's data | Access is denied | FR-042, TC-14 |
| AC-15 | Admin archives a product | Historical data is preserved | FR-029, TC-15 |

## 2. Mandatory delivery conditions `[FROM_TZ §18.1]`

- [ ] All main functions work.
- [ ] Mobile and desktop layouts are tested.
- [ ] The admin panel works fully.
- [ ] Database migrations are delivered.
- [ ] API documentation (Swagger) is delivered.
- [ ] Test results are delivered.
- [ ] The backup and restore mechanism is tested.
- [ ] No critical security defects remain.
- [ ] Code and deploy documentation are handed over to the client.

## 3. Quality gates (must pass before acceptance)

| Gate | Criterion |
|---|---|
| Typecheck | No TypeScript errors. |
| Lint | No blocking lint errors. |
| Unit tests | All module unit tests pass. |
| Integration tests | All critical API flows pass (auth, offer, search, import). |
| E2E | The six MVP success steps from `MVP_SCOPE §4` pass. |
| Security | IDOR test suite passes; no critical vulnerability. |
| Performance | Search p95 ≤ 500 ms at the agreed test load. |
| Docs | Swagger generated and current; user guides delivered. |

Details in [testing/QUALITY_GATES.md](../testing/QUALITY_GATES.md).

## 4. Definition of Done for a feature

A feature is done when:

1. Backend endpoint implemented with DTO validation and authorization.
2. DB migration added (if schema changed).
3. Unit + integration tests pass.
4. Swagger updated.
5. UI screen exists in `ui-ux/SCREEN_INVENTORY.md` and works on mobile and desktop.
6. Relevant documentation updated.
7. No new `[OPEN_QUESTION]` blocked correctness.

## 5. Non-goals for acceptance

- Having 20,000 stores live is not an MVP acceptance criterion; architectural readiness is `[FROM_TZ §17.2]`.
- Automatic payment integration is phase 2; manual confirmation satisfies the MVP.
- Android/iOS apps are not acceptance items for the MVP.
