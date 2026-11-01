import test from 'node:test';
import assert from 'node:assert/strict';
import * as advances from '../app/lib/payroll-advance.mjs';

const rows = [
 {id:'B',personnelId:'P1',status:'active',firstDeductionPeriod:'1405/07',amount:200},
 {id:'A',personnelId:'P1',status:'active',firstDeductionPeriod:'1405/06',amount:100},
 {id:'F',personnelId:'P2',status:'active',firstDeductionPeriod:'1405/09',amount:400},
 {id:'Z',personnelId:'P3',status:'active',firstDeductionPeriod:'1405/07',amount:300},
 {id:'S',personnelId:'P4',status:'settled',firstDeductionPeriod:'1405/07',amount:800},
 {id:'C',personnelId:'P4',status:'cancelled',firstDeductionPeriod:'1405/07',amount:900},
];
test('summary counts advance records in API order and treats zero deduction payroll as an existing row',()=>{
 assert.equal(typeof advances.summarizePayrollAdvances,'function','shared summary helper must exist');
 const result=advances.summarizePayrollAdvances(rows,[{personnelId:'P1',periodLabel:'1405/06'},{personnelId:'P3',periodLabel:'1405/07',advanceDeduction:0}],'1405/07');
 assert.deepEqual(result,{periodLabel:'1405/07',isValidPeriod:true,activeIds:['B','A','F','Z'],activeCount:4,originalAmountAllTime:1000,missingPayrollIds:['B','A'],missingPayrollCount:2,missingPayrollPersonnelCount:1});
});
test('period changes and fresh payroll or advance revisions resolve the same cohort without mutating inputs',()=>{
 assert.equal(typeof advances.summarizePayrollAdvances,'function');
 const before=JSON.stringify(rows),summarize=advances.summarizePayrollAdvances;
 assert.deepEqual(summarize(rows,[],'1405/06').missingPayrollIds,['A']);
 assert.deepEqual(summarize(rows,[],'1405/09').missingPayrollIds,['B','A','F','Z']);
 assert.deepEqual(summarize(rows,[{personnelId:'P1',periodLabel:'1405/07'},{personnelId:'P3',periodLabel:'1405/07'}],'1405/07').missingPayrollIds,[]);
 assert.deepEqual(summarize(rows.map(row=>({...row,firstDeductionPeriod:'1405/10'})),[],'1405/07').missingPayrollIds,[]);
 assert.deepEqual(summarize(rows.map(row=>({...row,status:'settled'})),[],'1405/07').missingPayrollIds,[]);
 assert.equal(JSON.stringify(rows),before);
 for(const period of ['1405/13','1405/7','','۱۴۰۵/۰۷','1405/07\n','1405/07 ']){
  const result=summarize(rows,[],period);
  assert.equal(result.isValidPeriod,false);
  assert.deepEqual(result.missingPayrollIds,[]);
 }
});
