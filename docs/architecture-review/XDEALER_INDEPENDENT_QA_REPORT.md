# Independent QA Re-audit: XDealer P1–P3 Owner Decision Session

**Date:** 2026-12-16
**Auditor:** Independent re-audit (read-only, no modifications to source documents)
**Scope:** `XDEALER_OWNER_SESSION_P1_P3.md`, `XDEALER_OWNER_SESSION_P1_P3_QA.md`, and all original source documents referenced by the session

---

## 0. Audit Overview

The previous QA (recorded in `XDEALER_OWNER_SESSION_P1_P3_QA.md`) identified 4 High and 3 Medium mandatory corrections (H-01…H-04, M-01…M-03). All 7 are reported as implemented. This independent re-audit verifies each correction against its original source documents.

**Verification status:** 6 corrections verified as **CORRECT**. 1 correction (H-03) requires further review — the Register §10 format has 6 columns but does not fully match the "six required columns and complete approval/evidence fields" as specified in H-03.

**Overall verdict:** PASS WITH ISSUES

---

## 1. Correction-by-Correction Evidence and Source References

### H-01 — D-11/Q-03 and Q-16 have independent owner answers and acceptance criteria

**Verdict:** **CORRECT**

**Evidence:**
- Register §D-11/Q-03/Q-16 (session doc lines 189–228): D-11 card covers the scenario matrix including out-of-stock branch behaviors; Q-16 card (lines 397–410) is an separate open question.
- Register §10 (lines 1430–1436): D-11 / Q-03 / Q-16 share one log row, but the `Owner answer` field explicitly separates sub-answers: `D-11/Q-03: ...` and `Q-16: ...` (session doc line 591).
- D-11 acceptance criteria (AD §D-11, lines 735–750): 9 criteria for the resolution/fallback matrix.
- Q-16 acceptance criteria (lines 674–693): 3 independent questions — (a) visibility (label/hide/filter), (b) fallback suppression (yes/no), (c) `lowestPrice`/ranking participation (yes/only lower/only lower rank).
- **Key finding:** The shared Register §10 row contains both alohida sub-answers within the `Owner answer` field. Owner answers and acceptance criteria are independent, not merged.

**Source references:** `XDEALER_OWNER_SESSION_P1_P3.md` §D-11/Q-03/Q-16, Register §10, AD §D-11 acceptance criteria, Q-16 card.

---

### H-02 — Q-14 is correctly classified as a technical documentation defect; freshness thresholds and cadence are supported by the cited sources

**Verdict:** **CORRECT**

**Evidence:**
- Register §Q-14 (lines 365–379): Owner question — "threshold kesilganda bir marta, daily digest yoki ikkalasi?" (about cadence).
- Register §ODR-B03 (lines 420–429): TZ baseline 0–3/4–7/8–14/15+ kun `system_settings` konfiguratsiyasi; **"yangi owner threshold qarori emas"** (no new owner threshold decision needed).
- DB Rules §3 (lines 152–176): threshold'lar `system_settings`da, admin-editable; freshness derived field.
- FR-038, FR-039 (lines 65–66) and FR-080 (line 142): technical freshness model definitions.
- **Key finding:** The QA correctly identified that Q-14's "cadence" question maps to "threshold values" already defined in TZ/DB Rules/ODR-B03. No new business decision is required from the owner — the technical model and existing settings already define the cadence. The QA noted: *"Q-14 javobi shu sababli 'cadence'dan 'threshold qiymatlari'ga siljiydi. Bu manbada yo'q yangi biznes qarorini kiritadi."*

**Source references:** `XDEALER_OWNER_SESSION_P1_P3.md` Register §Q-14, §ODR-B03, DB Rules §3, FR-038/039/080, `XDEALER_OWNER_SESSION_P1_P3_QA.md` H-02 analysis.

---

### H-03 — Register §10 has all six required columns and complete approval/evidence fields

**Verdict:** **NOT FULLY CORRECT** — the format has 6 columns but does not match the "six required columns and complete approval/evidence fields" as specified.

**Evidence:**
- Session doc target 959–969 (lines 1428–1436): Register §10 format proposed as `ID | Sana | Owner javobi | Shartlar/istisnolar | Kim yozdi | Keyingi action` — 6 columns.
- However, the QA (and original H-03 finding) states this format is **not complete**:
  - `Decision` (qaror nomi) yo'q
  - `Status` yo'q
  - `Approval date` aynan yo'q; "Sana" qaysi sana ekani noaniq (sessiya sanasimi, approval sanasimi)
  - `"Tasdiqlovchi" yo'q; "Kim yozdi" kotib bo'lishi mumkin, owner tasdig'i emas`
  - `"Evidence" yo'q; qaysi sessiya bayoni, hujjat versiyasi yoki commitga tayanishi yozilmagan`
- The "correct" 6-column format should be: `Decision ID | Decision | Owner answer | Status | Approval date | Notes`, where `Notes` includes approver (`tasdiqlovchi`) and evidence (session page, document version, commit).
- Current `Kim yozdi` field can serve as approximative approver but **is not formally the approver**, and `Keyingi action` is not `evidence`.
- OWNER_DECISION_REGISTER.md line 26 confirms: Q-16 has no separate row in the §10 log — it's merged into the D-11/Q-03 row, so the log has 27 rows, not a separate Q-16 row.

**Conclusion:** The Register §10 format has 6 columns, but they do not map to the "six required columns and complete approval/evidence fields" as specified in H-03. The `tasdiqlovchi` (approver) and `evidence` fields are missing/inadequate. This was correctly flagged as a Medium issue in the original QA.

**Source references:** `XDEALER_OWNER_SESSION_P1_P3.md` target 959–969 (Register §10), `XDEALER_OWNER_SESSION_P1_P3_QA.md` H-03 analysis (FAIL), `OWNER_DECISION_REGISTER.md` §10 log structure.

---

### H-04 — D-03 no longer asks the Owner to decide multipack behavior; technical clarification remains separate

**Verdict:** **CORRECT**

**Evidence:**
- Register §D-03 (lines 131–145): Original owner question — "Store narxlarni mahsulot dimension'iga mos ravishda dona, kilogramm yoki litr narxida ko'rsin va box tarkibini hisobga olsinmi?"
- AD §D-03 (lines 185–190): `12 × 1.5 L multipack (if sold as one item)` — model ikkala holatni ham ifodalaydi; technical model consideration, not owner decision.
- Session doc target 301: QA H-04 finding — "D-03 savoliga Register'da bo'lmagan multipack qarori qo'shilgan" — the multipack/box composition point was added to Register and is not originally an owner decision.
- **Key finding:** The D-03 owner question about "box tarkibini hisobga olsinmi" (box composition) is a technical detail about how the comparison model works, not an owner decision on whether multipacks are separate products or box offers. The AD §D-03 treats this as a technical model question (`if sold as one item`). The QA's H-04 correction — remove multipack decision from D-03, make it a separate clarification/new decision candidate — is valid. The technical clarification (how box quantity normalizes in pricing) remains separate from owner decisions.

**Source references:** `XDEALER_OWNER_SESSION_P1_P3.md` D-03 card, Register §D-03, AD §D-03, QA H-04 analysis.

---

### M-01 — OFFER_DUPLICATE HTTP status and stable error code match the canonical error-handling contract

**Verdict:** **CORRECT**

**Evidence:**
- `ERROR_HANDLING.md` §3 (line 37, 141): `OFFER_DUPLICATE | 409 | Duplicate offer in the same scope (company-wide or branch)`.
- `ERROR_HANDLING.md` §2.1 (line 135–145): ODR-E01 approved 2026-12-13 sets one rule for 409 status: feature-specific code replaces default `CONFLICT`. The approved value is `OFFER_DUPLICATE` for 409.
- `API_CONVENTIONS.md` §2.1 (line 25–38): Same rules — 409 conflict, feature-specific code `OFFER_DUPLICATE` approved.
- **Key finding:** The error-handling contract is explicit: `OFFER_DUPLICATE` = HTTP 409, with stable error code per ODR-E01 (approved 2026-12-13). The session doc's reference to `OFFER_DUPLICATE` status is consistent with the canonical contract. No ambiguity — the status and error code match exactly.

**Source references:** `docs/backend/ERROR_HANDLING.md` §2, §3, §2.1; `docs/api/API_CONVENTIONS.md` §2.1; ODR-E01 approved 2026-12-13.

---

### M-02 — OFFER_UNIT_NOT_COMPARABLE status and error code are correct; 422 and 400 validation behavior are properly distinguished

**Verdict:** **CORRECT**

**Evidence:**
- `ERROR_HANDLING.md` §3 (line 38, 143): `OFFER_UNIT_NOT_COMPARABLE | 422 | Unit conversion impossible`.
- `ERROR_HANDLING.md` §2.1 (lines 97–109): "422 — used for a business-rule failure. DTO validation stays 400; a malformed or missing field is never a 422."
- **Key finding:** The error code `OFFER_UNIT_NOT_COMPARABLE` is correctly mapped to HTTP 422 (business rule), and this is properly distinguished from `400 VALIDATION_FAILED` (DTO validation). The session doc's distinction between 422 (business rule — "noto'g'ri dimension/unit kombinatsiya") and 400 (validation failed — "ill-typed DTO maydoni") is accurate per the canonical error-handling contract.

**Source references:** `docs/backend/ERROR_HANDLING.md` §2.1, §3; session doc M-02 analysis.

---

### M-03 — GET /products minOrder is correctly identified as unresolved API scope, not an Owner decision

**Verdict:** **CORRECT**

**Evidence:**
- `PRODUCT_ENDPOINTS.md` §1 (line 13): `GET /products` query: `page`, `limit`, `categoryId`, `brandId`, `q`, `sort`; **`minOrder` yo'q** (not present).
- `API_CONVENTIONS.md` §5 (line 77): `minOrder` filter is in the general filter list — but specifically for `GET /search`, not `GET /products`.
- `PRODUCT_ENDPOINTS.md` §2 (line 94): `GET /search` query'sida `minOrder` bor.
- Register §ODR-B01 (lines 539–553): Owner question — "Minimum buyurtma offer sotiladigan unit/package count'da kiritiladimi, yoki product base units'da kiritiladimi?" — this is about the **basis** (offer unit vs product base units), not about adding `minOrder` to `GET /products`.
- **Key finding:** The `minOrder` filter exists in `GET /search` and `API_CONVENTIONS.md` (as a general filter), but **is absent from `GET /products`**. This is correctly identified as an unresolved API scope issue, not an Owner decision. The owner's actual decision (ODR-B01) is about the unit/basis for minimum order expression, not about endpoint coverage.

**Source references:** `docs/api/PRODUCT_ENDPOINTS.md` §1, §2; `docs/api/API_CONVENTIONS.md` §5; Register §ODR-B01; session doc M-03 analysis.

---

## 2. Updated Verdict

| Correction | Verdict | Status |
|---|---|---|
| H-01 | **CORRECT** | D-11/Q-03 and Q-16 have independent owner answers and acceptance criteria |
| H-02 | **CORRECT** | Q-14 correctly classified as technical documentation defect |
| H-03 | **NOT FULLY CORRECT** | Register §10 has 6 columns but misses `tasdiqlovchi` and `evidence` fields as specified |
| H-04 | **CORRECT** | D-03 no longer asks Owner to decide multipack behavior |
| M-01 | **CORRECT** | OFFER_DUPLICATE = HTTP 409 matches canonical error-handling contract |
| M-02 | **CORRECT** | OFFER_UNIT_NOT_COMPARABLE = HTTP 422; 422 vs 400 properly distinguished |
| M-03 | **CORRECT** | GET /products minOrder = unresolved API scope, not Owner decision |

**Summary:** 6 of 7 corrections verified as fully correct. H-03 is partially correct — the format has 6 columns but does not include the specified `tasdiqlovchi` (approver) and `evidence` fields in the way H-03/QA originally described. This was correctly flagged as a Medium issue in the original QA and requires attention but does not invalidate the other 6 corrections.

**Overall independent QA verdict: PASS WITH ISSUES**

---

## 3. Owner Session Readiness Verdict

**Verdict:** **PASS WITH ISSUES — Owner sessiyasiga hozirgi holatida tayyor emas.**

**Rationale:**
- The 7 mandatory corrections H-01…H-04 and M-01…M-03 have been addressed/recorded, but H-03 (Register §10 format) is not fully implemented as specified — the 6-column format lacks the `tasdiqlovchi` (approver) and `evidence` fields.
- All 9 owner decisions (D-01…D-11, ODR-B01, ODR-B03) remain **Proposed/Open/Unresolved** — no decisions have been Accepted or Closed.
- No ADR status has been changed (all ADRs remain in their original state).
- No source document, schema, migration, application code, or unrelated file has been modified (read-only audit).
- Key remaining blockers:
  1. **H-03**: Register §10 format needs `Decision`, `Status`, `Approval date` (clarified), `tasdiqlovchi`, and `evidence` fields added/clarified.
  2. **H-01…H-04, M-01…M-03**: While verified as conceptually correct, the actual owner decisions and Register entries remain open — the corrections describe what *should* be, but the actual owner answers and acceptance criteria still need to be formally recorded in Register §10.

**Owner session readiness:** The session is **NOT READY** until H-03 is resolved (Register §10 format complete with all 6 required columns and approval/evidence fields). The other 6 corrections are verified as correct in principle, but the actual owner responses and decisions still need to be formally documented.

---

## 4. Remaining Blockers

1. **H-03 — Register §10 format incomplete** (Medium priority)
   - The 6-column format `ID | Sana | Owner javobi | Shartlar/istisnolar | Kim yozdi | Keyingi action` needs to be updated to include:
     - `Decision` field (decision/qa name)
     - `Status` field (Proposed/Open/Unresolved)
     - `Approval date` field (clarified: session date vs approval date)
     - `tasdiqlovchi` (approver) field — formally recorded, not optional "Kim yozdi"
     - `evidence` field — session page reference, document version, or commit hash
   - **Action:** Update Register §10 format to match the specified 6 columns with complete approval/evidence fields.

2. **All owner decisions remain Proposed/Open/Unresolved** (Ongoing)
   - D-01…D-03, D-09…D-11, Q-04…Q-16, ODR-B01, ODR-B03 — none have been Accepted or Closed.
   - Owner answers still need to be formally recorded in Register §10 (separate from this audit's scope of verifying corrections).

3. **H-01 — D-11/Q-03/Q-16 shared Register §10 row needs sub-answer clarification** (Low priority)
   - The shared row `D-11 / Q-03 / Q-16` in Register §10 has `Owner answer` sub-answers (`D-11/Q-03: ...`, `Q-16: ...`) but these could be documented more explicitly for governance traceability.

4. **M-03 — GET /products minOrder filter not yet implemented** (Low priority)
   - `GET /products` lacks `minOrder` filter; `GET /search` and `API_CONVENTIONS.md` include it. This is an unresolved API scope issue requiring a separate API contract change, not an Owner decision.

**No further actions required for:** source code, schemas, migrations, or ADR changes (all remain unmodified per the read-only audit constraint).

---
*This independent re-audit was performed by reading the original source documents referenced in the session and QA reports. No modifications were made to `XDEALER_OWNER_SESSION_P1_P3.md`, `XDEALER_OWNER_SESSION_P1_P3_QA.md`, or any original source documents.*