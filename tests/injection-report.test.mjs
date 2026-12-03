import test from 'node:test';
import assert from 'node:assert/strict';
import { injectionReport } from '../app/lib/injection-report.mjs';

const definitions = [
  { code: 'M-1', name: 'دستگاه ۱' },
  { code: 'M-2', name: 'دستگاه ۲' },
];
const filters = { mode: 'part', machine: 'M-1', part: 'catalog:PART-A', from: '۱۴۰۵/۰۹/۰۲', to: '1405/09/03' };
const record = (id, values = {}) => ({
  id, formType: 'injection', result: '', workDate: '1405/09/02', machineCode: 'M-1',
  productName: 'نام محصول', moldCode: 'SHARED-MOLD',
  injectionOutputPart: JSON.stringify({ id: 'PART-A', code: 'CODE-A' }),
  operationDetails: JSON.stringify({ outputItemName: 'قطعه الف' }),
  ...values,
});

test('part report ignores the prior machine filter and includes both date boundaries', () => {
  const records = [
    record('first'),
    record('last', { workDate: '1405/09/03', machineCode: 'M-2' }),
    record('same-machine-alias', { machineCode: 'دستگاه ۱' }),
    record('before', { workDate: '1405/09/01' }),
    record('after', { workDate: '1405/09/04' }),
    record('cancelled', { result: 'cancelled' }),
    record('not-injection', { formType: 'qc' }),
    record('another-part-same-mold', { injectionOutputPart: JSON.stringify({ id: 'PART-B', code: 'CODE-B' }), operationDetails: '{"outputItemName":"قطعه ب"}' }),
  ];
  const result = injectionReport(records, filters, definitions);
  assert.deepEqual(result.rows.map(row => row.record.id), ['first', 'last', 'same-machine-alias']);
  assert.deepEqual(result.machines.map(machine => [machine.name, machine.rows.length]), [['دستگاه ۱', 2], ['دستگاه ۲', 1]]);
  const byMachine = injectionReport(records, { ...filters, mode: 'machine' }, definitions);
  assert.deepEqual(byMachine.rows.map(row => row.record.id), ['first', 'same-machine-alias', 'another-part-same-mold']);
  assert.deepEqual(byMachine.machines.map(machine => machine.id), ['M-1']);
});

test('explicit matching names connect legacy records across catalog renames and retain ambiguities', () => {
  const legacy = record('legacy', { workDate: '1405/09/03', machineCode: 'M-2', injectionOutputPart: null });
  const rows = [
    record('receipt'),
    record('same-id-new-label', { operationDetails: '{"outputItemName":"نام جدید الف"}' }),
    legacy,
  ];
  assert.deepEqual(injectionReport(rows, filters, definitions).rows.map(row => row.record.id), ['receipt', 'same-id-new-label', 'legacy']);
  const ambiguous = [...rows, record('different-id-same-name', { injectionOutputPart: JSON.stringify({ id: 'PART-B', code: 'CODE-B' }) })];
  const result = injectionReport(ambiguous, filters, definitions);
  assert.deepEqual(result.rows.map(row => row.record.id), ['receipt', 'same-id-new-label']);
  assert.deepEqual(
    injectionReport(ambiguous, { ...filters, part: 'legacy:قطعه الف' }, definitions).rows.map(row => row.record.id),
    ['legacy'],
  );
  assert.equal(result.partOptions.find(part => part.id === 'legacy:قطعه الف').name, 'قطعه الف · سابقهٔ بدون شناسنامه');
  assert.equal(result.partOptions.find(part => part.id === 'catalog:PART-B').name, 'قطعه الف · CODE-B');
});

test('an empty window preserves available selectors while producing no device counts', () => {
  const records = [record('first'), record('unknown', { machineCode: '' })];
  const empty = injectionReport(records, { ...filters, from: '1405/09/04', to: '1405/09/05' }, definitions);
  assert.deepEqual(empty.rows, []);
  assert.deepEqual(empty.machines, []);
  assert.equal(empty.partOptions[0].id, 'catalog:PART-A');
  const reversed = injectionReport(records, { ...filters, from: '1405/09/04' }, definitions);
  assert.ok(reversed.rangeError);
  assert.deepEqual(reversed.rows, []);
  const all = injectionReport(records, { ...filters, part: '' }, definitions);
  assert.equal(all.machines.find(machine => machine.id === '').name, 'دستگاه نامشخص');
  assert.equal(all.rows.length, 2);
});

test('mixed-width injection records stay in the selected day for all digit sets',()=>{
 const records=['۱۴۰۵/۹/۳','١٤٠٥/٠٩/٣','1405/09/10'].map((workDate,i)=>record(String(i),{workDate}));
 const result=injectionReport(records,{...filters,from:'۱۴۰۵/۹/۳',to:'1405/09/03'},definitions);
 assert.deepEqual(result.rows.map(row=>[row.record.id,row.date]),[['0','1405/09/03'],['1','1405/09/03']]);
});
