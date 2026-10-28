# PUR04 — partial purchase coverage, selected backlog task5

Date: 2026-10-28. Local uncommitted implementation only. Owner decision: bpa_erp-apk.8.11 (read-only `bd show`): shortage1000/open400 permits another request up to600; pending purchase is not physical stock. No commit, deploy, SMS or real business mutation performed.

## Implemented contract

- Exact catalog/unit/order coverage replaces one-open-request blocking. `purchase_shortage_coverage` stores explicit requested and received decimal strings beside unchanged historical9-column claims.
- Single-order input uses its exact requested quantity. Multi-order input must explicitly provide every order allocation; sum must exactly equal requested quantity. Zero shares are valid. No proportional, sorted or name-based allocation, invented unit precision, cap or physical-stock deduction.
- Physical production-supply revision CAS plus exact per-catalog/unit/order active-claim and raw coverage-row snapshot guards reject stale reads under the atomic operation batch. Coverage changes do not bump global physical revision: this prevents false conflicts between independent orders. Existing canonical API prohibits duplicate catalog lines across warehouses; actual API test proves no aggregate bypass.
- Edit excludes only its original request when recalculating available coverage; rejection/terminal receipt releases active claims. Partial actual receipt reduces only explicitly selected order shares.
- Immutable `purchase_shortage_receipt_coverage` rows attach each split to its actual receipt-line ID. Replay creates neither another receipt split nor another stock movement. Readback rejects missing/mismatched cumulative evidence or per-receipt split totals.
- Pending requests never change stock, reservations or finance. Actual receipts retain the existing physical receipt/cleanroom custody workflow and informational QC.
- Genuine historical single-order claims may be read from their exact original quantity and complete linked receipt ledger only with receipt_tracking_version1. No backfill is written. Untracked0 or ambiguous multi-order legacy coverage remains explicitly blocked until the original request is rebased/determined; missing sidecars on a newly explicitly split request are corruption, not legacy.
- Exact authorized receiver (`usr-ghavamzadeh` with purchase.record) receives separate minimal receiptAllocationSlots when material-needs.view is absent. Production work-order references, expected shortage, revision and split history remain redacted; minimal slot IDs/codes/remaining support receipt input without granting material access.

## Integration delivered to root

Owned source: purchase-shortage-source.mjs; new purchase-shortage-coverage.mjs; purchase-coverage-backup.mjs; migration0112; focused tests. Root applied reviewed shared API/page/receipt/supply-summary/selection patches and registered112/runtime/schema/backup tables.

Backup helper requires the purchase source+claims+bothcoverage+receipt group together, preserves legacy unknowns as empty sidecars, checks exact original allocation sums, actual per-receipt split sums and cumulative received totals. Actual prepareBackupRestore integration tests cover valid restore, tampered allocation rejection before writes and historical restore retaining old claims without inventing allocation.

Superseded test expectations modernized explicitly: arbitrary overbuy and blanket overlapping-request rejection; implicit multi-order quantity; count rounding of3.2to4; edits reusing an old supply revision after coverage changed. Permission, canonical identity, stale read, historical snapshot, retained-line removal, replay, rollback and viewport assertions remain.

## Verification

- Old source API25/25 PASS after contract modernization.
- Existing source restore9/9 PASS.
- New focused helper/backup/API suite and final1440/390 browser run: see final appended verification below.
- Browser retains anonymous-purchase redaction, exact authorized destination filtering, edit rebase with local text/attachment removal, no horizontal overflow at1440/390, plus explicit decimal split and overcoverage error/correction.
- No full suite/build performed by this worker; root owns package-wide verification and independent review.

## Remaining acceptance

Independent review, root whole-branch checks and actual operational-role live acceptance remain separate. Live97 was not changed. Owner publication phase is not authorized by this report.

## Final local handoff evidence

- `node --test tests/purchase-shortage-coverage.test.mjs tests/purchase-shortage-coverage-api.test.mjs tests/purchase-shortage-api.test.mjs`:42 PASS /0 FAIL after exact source-key CAS refinement. The newly appended explicit CAS mutation test separately PASS (coverage changes under lock while physical revision stays unchanged).
- `node --test tests/purchase-cold-schema-api.test.mjs`:30 PASS /0 FAIL. Independent nonoverlapping orders both201. Repeated cold/warm aggregate-overcap races201/409. All six nonmatching DDL failures still500 and clean retry passes; no schema bootstrap implementation changed by this worker.
- `node --test tests/purchase-shortage-ui.browser.test.mjs`:1 PASS /0 FAIL, both1440/390; screenshot directory `output/purchase04-selected/ui/`. Invalid2.3/0.9 split against2.2/1 capacity produces the real coverage error, corrected2.2/1 succeeds; mock rejection includes actual idempotency rejected headers so correction does not bypass unknown-operation recovery.
- Existing restore9 PASS; updated custody backup/legacy subset5 PASS; finance counterparty/cancellation restore subset6 PASS. Backup fixture updates include both112 sidecars from the same snapshot and assert exact preservation.
- `git diff --check` on all modified tracked owned files: exit0.
- Additional source permission hardening: material-view-denied request/history omits expectedShortage/readRevision alongside production references; exact receiver slots remain available only with its purchase.record permission.
- Final SQL authority: `drizzle/0112_purchase_shortage_coverage.sql`; root must resync copied runtime SQL to this final version. Global coverage/claim revision triggers were removed in favor of per-source-key CAS, preventing false conflicts between independent orders while retaining physical projection revision checks.

Stable handoff: no worker code changes remain pending. Root owns independent review, full-suite/type/build verification, final package and any later explicitly authorized publication. No commit/live change occurred.

## Independent-review P1 correction — physical eligibility and pooled-stock capacity

The earlier local handoff exposed two real cross-flow defects; its previous per-order receipt coverage claim is superseded by this section. A vendor receipt in Ghavam staging is not available CLEAN stock, and order-attributed receipt evidence does not change the production allocator's shared physical stock pool.

The final admission rule now enforces BOTH the original per-order bound and an additional server-only exact catalog/unit factory bound:

`factory remaining = sum(current canonical projected shortages) - sum(original requested - vendor received + received not yet physically eligible)`

The edited request is excluded before substituting its new quantity. The full internal stock projection enforces the factory cap without returning other warehouses' data. Staged receipt transit equals receipt quantity minus actual linked Vahedi counts; terminal vendor status `received` does not erase transit. Direct receipts outside active WH-CLEAN/WH-ASSEMBLY remain conservatively covered until attributable eligibility is established; an unrelated/unlinked generic transfer is not guessed into receipt evidence.

Per-order staged credit uses the mathematically guaranteed lower bound `max(0, counted quantity - (receipt quantity - explicit order share))`. Single-order counts are exact; full receipt counts prove each complete share. Partial multi-order counts are not assigned proportionally, by order, or to a guessed order. No new count-allocation ledger/UI or migration was added.

| Actual isolated API reproduction | Final result |
|---|---|
| Need4; requested4; staged vendor receipt2; no counts | pending2 + transit2 remain4; another2 rejected409 |
| Full staged vendor receipt4, purchase statusreceived/claimsactive0 | transit4 remains4; another1 rejected409 |
| Vahedi counts1 of staged4 | physical shortage3 and transit3; another1 rejected409 |
| Other order still needs6 while first order has staged4 | repeat first-order purchase rejected; independent remaining order6 allowed |
| Needs4+6; requested10 split4/6; receipt2 attributedO2 but pooled stock goesO1 | global shortage8 already covered by pending8; anotherO2quantity2 rejected409 |
| Multi-order staged receipt4 split2/2; actual count3 then4 | proven credit1/1 then exact2/2; replay adds no count or stock |

Exact catalog/unit-wide raw coverage/original-document snapshot CAS prevents cross-order races from exceeding the factory cap. The route permits at most two automatic retries (three attempts), only after operation.run confirms rollback with matching rejected idempotency headers, the physical revision remains unchanged, and the captured coverage snapshot changed. Every attempt retains the same operation/key/request ID and revalidates source authority. Attachment storage promises are cached under original name/type/data and fixed owner/request context. Unknown failures and lost replies are not resent; committed lookup uses the existing replay path. No generic operation-guard changes were made.

Latest verification after this correction:

- Broader `purchase-shortage-coverage`, new coverage API, old source API and actual host cold-schema command: **84 PASS /0 FAIL**.
- Added actual pooled staged multi-order count-credit/replay test, run separately: **1 PASS /0 FAIL**.
- Included tests prove independent orders both201, scarce cross-order global capacity201/409, known rollback attachment1/SMS1 with replay unchanged, unknown500 no retry, lost commit reply confirmed replay, and constant coverage churn stopping at exactly3attempts with one attachment/zeroSMS.
- All SMS/file providers in these tests are synthetic counters; no real SMS or private object write occurred.

Product core is stable for root independent re-review and final whole-branch verification. No new schema changes, commit or live publication were performed during this correction.
