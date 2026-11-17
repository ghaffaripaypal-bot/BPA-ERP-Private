import test from "node:test";
import assert from "node:assert/strict";
import { helperMinutes, laborSummary } from "../app/lib/module-labor.mjs";

test("helper attendance supports partial shifts and midnight, rejects invalid intervals", () => {
  assert.equal(helperMinutes({ startTime: "08:30", endTime: "09:00", downtimeMinutes: 5 }, { startTime: "08:00", endTime: "09:00" }), 25);
  assert.equal(helperMinutes({ startTime: "23:00", endTime: "01:00", downtimeMinutes: 10 }, { startTime: "22:00", endTime: "02:00" }), 110);
  for (const row of [
    { startTime: "07:00", endTime: "08:30" }, { startTime: "08:00", endTime: "09:30" },
    { startTime: "08:30", endTime: "08:30" }, { startTime: "24:00", endTime: "09:00" },
    { startTime: "08:00", endTime: "09:00", downtimeMinutes: -1 },
    { startTime: "08:00", endTime: "09:00", downtimeMinutes: 60 },
  ]) assert.throws(() => helperMinutes(row, { startTime: "08:00", endTime: "09:00" }));
});

test("labor counts both people once, sums their time, and keeps one production record", () => {
  const rows = [{ operatorUserId: "A", operatorPersonnelId:"A", operatorName: "Test A", productName: "Test product", actualMinutes: 60,
    helpers: [{ personnelId: "B", verifiedPersonnelId:"B", name: "Test B", actualMinutes: 30 }] }];
  const summary = laborSummary(rows)[0];
  assert.equal(summary.uniquePeople, 2); assert.equal(summary.hours, 1.5); assert.equal(summary.records, 1);
  rows.push({ operatorUserId: "B", operatorPersonnelId:"B", operatorName: "Test B", productName: "Test product", actualMinutes: 60 });
  assert.equal(laborSummary(rows)[0].uniquePeople, 2);
  assert.equal(laborSummary(rows)[0].hours, 2.5);
  assert.equal(laborSummary([{ operatorName: "Legacy", productName: "Old", actualMinutes: 60 }])[0].hours, 1);
});
