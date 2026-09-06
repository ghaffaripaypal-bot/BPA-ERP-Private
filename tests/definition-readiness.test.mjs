import assert from "node:assert/strict";
import test from "node:test";
import { bomReadiness, traceEvidenceGaps } from "../app/lib/definition-readiness.mjs";
import { buildModuleContext } from "../app/lib/module-context.mjs";

test("BOM readiness separates missing catalog, WIP relations and unsafe units without changing data", () => {
  const lines = [
    { id: "1", section: "مونتاژ", itemName: "قطعه", catalogItemId: "PART", quantity: "۰", unit: "عدد" },
    { id: "2", section: "بسته‌بندی", itemName: "مونتاژ", catalogItemId: "", quantity: "1", unit: "عدد" },
    { id: "3", section: "بسته‌بندی", itemName: "برچسب", catalogItemId: "LABEL", quantity: "1/400 رول", unit: "عدد" },
    { id: "4", section: "بسته‌بندی", itemName: "نامشخص", catalogItemId: "", quantity: "1/0", unit: "" },
  ];
  const before = JSON.stringify(lines);
  const issues = bomReadiness(lines, [{ id: "PART", baseUnit: "عدد" }, { id: "LABEL", baseUnit: "رول" }]);
  assert.deepEqual(issues.map(row => row.id), ["3", "4"]);
  assert.equal(issues[0].reasons.length, 2);
  assert.equal(JSON.stringify(lines), before);
});

test("spelling-equivalent stages collapse while distinct or ambiguous stages remain", () => {
  const rows = buildModuleContext([
    { label: "ماژول ۱", parts: ["الف"] }, { label: "ماژول 1", parts: ["ب"] },
    { label: "ماژول ١", parts: ["ب"] },
    { label: "ماژول ۱۰", parts: [] }, { label: "مونتاژ", parts: [] }
  ], []);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0].parts, ["الف", "ب"]);
});

test("LOT gaps distinguish missing consumption evidence from zero consumption", () => {
  const gaps = traceEvidenceGaps({ productName: "نامشخص", hasProduction: false, hasMovements: true, hasConsumption: false });
  assert.equal(gaps.length, 3);
  assert.match(gaps[2], /به معنی مصرف صفر نیست/);
  assert.deepEqual(traceEvidenceGaps({ productName: "محصول", hasProduction: true, hasMovements: true, hasConsumption: true }), []);
});
