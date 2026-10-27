import test from 'node:test';
import assert from 'node:assert/strict';
import {mergePayrollImport,PAYROLL_REQUIRED_INPUTS,PAYROLL_INPUT_COLUMNS} from '../app/lib/payroll-input-template.mjs';
test('missing columns preserve same period values while explicit zero and blank notes replace',()=>{
 const previous={lunch_cost:15,disciplinary_fine:20,base_salary:30,notes:'keep',overtime_minutes:95};
 assert.deepEqual(mergePayrollImport({lunchCost:0,notes:''},previous),{lunchCost:0,notes:'',disciplinaryFine:20,baseSalary:30,overtimeMinutes:95});
});
test('new month requires complete money inputs and never pulls prior month',()=>{
 assert.throws(()=>mergePayrollImport({personnelName:'آزمون'},null),/حقوق پایه.*مبلغ اضافه/);
 const row=Object.fromEntries(PAYROLL_REQUIRED_INPUTS.map(key=>[key,0]));
 assert.deepEqual(mergePayrollImport(row,null),row);
 assert.equal(PAYROLL_INPUT_COLUMNS.filter(c=>PAYROLL_REQUIRED_INPUTS.includes(c.key)).length,PAYROLL_REQUIRED_INPUTS.length);
});
