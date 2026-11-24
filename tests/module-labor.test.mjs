import test from "node:test";
import assert from "node:assert/strict";
import { helperMinutes, laborSummary, moduleLaborMinutes, productLaborRecords } from "../app/lib/module-labor.mjs";

test('person-product reports share one daily shift break before product filtering and preserve the source',()=>{
  const shift={workDate:'1405/09/02',laborShiftStart:'07:00',laborShiftEnd:'17:00',laborShiftBreak:90};
  const records=[
    {...shift,id:'A',productName:'A',operatorUserId:'p1',actualMinutes:300,helpers:[{personnelId:'p2',actualMinutes:120}]},
    {...shift,id:'B',productName:'B',operatorUserId:'p2',actualMinutes:180,helpers:[{personnelId:'p1',actualMinutes:300}]},
    {...shift,id:'C',workDate:'1405/09/03',operatorUserId:'p1',actualMinutes:600}
  ];
  const rows=productLaborRecords(records);
  assert.deepEqual(rows.map(moduleLaborMinutes),[357,408,510]);
  assert.deepEqual(laborSummary(rows.filter(r=>r.productName==='B')).map(g=>g.minutes),[408]);
  assert.equal(rows[0].actualMinutes+rows[1].helpers[0].actualMinutes,510);
  assert.equal(rows[0].helpers[0].actualMinutes+rows[1].actualMinutes,255);
  assert.deepEqual(records.map(moduleLaborMinutes),[420,480,600]);
});

test('allocation rounds to whole minutes once, caps a long day and respects other shift definitions',()=>{
  const base={workDate:'1405/09/02',operatorUserId:'p',laborShiftStart:'07:00',laborShiftEnd:'17:00',laborShiftBreak:90};
  const short=[{...base,id:'a',actualMinutes:3},{...base,id:'b',actualMinutes:3}];
  assert.deepEqual(productLaborRecords(short).map(r=>r.actualMinutes),[2,3]);
  assert.deepEqual(productLaborRecords([...short].reverse()).map(r=>r.actualMinutes),[3,2]);
  const groups=productLaborRecords([
    {...base,id:'a',actualMinutes:700},
    {...base,id:'b',operatorUserId:'q',laborShiftStart:'17:00',laborShiftEnd:'20:00',laborShiftBreak:30,actualMinutes:180},
    {...base,id:'legacy',operatorUserId:'',actualMinutes:600},
    {...base,id:'missing-shift',laborShiftBreak:null,actualMinutes:90}
  ]);
  assert.deepEqual(groups.map(r=>r.actualMinutes),[610,150,600,90]);
});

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
