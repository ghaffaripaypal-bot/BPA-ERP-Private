import test from "node:test";
import assert from "node:assert/strict";
import { roleAllowsView } from "../app/lib/role-policy.mjs";
import { validateQcVisits } from "../app/lib/qc-visits.mjs";
test("execution roles share planning boundary while PPC and QC retain their configured access", () => {
  for (const role of ["سرپرست تولید", "کمک‌سرپرست تولید"]) {
    for (const view of ["plan", "ppc", "progress", "production-dossier", "material-needs"]) assert.equal(roleAllowsView(role, view), false);
    assert.equal(roleAllowsView(role, "work-orders"), true);
    assert.equal(roleAllowsView(role, "module"), true);
  }
  assert.equal(roleAllowsView("مسئول برنامه‌ریزی", "ppc"), true);
  assert.equal(roleAllowsView("مسئول QC", "qc-inspections"), true);
});
test("QC sampling sums visits and rejects invalid time, quantity and totals", () => {
  const visit = { inspectionDate: "1405/06/15", inspectionTime: "09:10", sampleSize: 3 };
  assert.equal(validateQcVisits([visit, {...visit, sampleSize: 2}], 10, 1).sampleSize, 5);
  for (const row of [{...visit, inspectionTime: "24:00"}, {...visit, sampleSize: 0}, {...visit, sampleSize: 1.5}, {...visit, inspectionDate: ""}]) assert.throws(() => validateQcVisits([row], 10, 0));
  assert.throws(() => validateQcVisits([visit], 2, 0));
  assert.throws(() => validateQcVisits([visit], 10, 4));
  assert.throws(() => validateQcVisits([], 10, 0));
});
