import test from 'node:test';
import assert from 'node:assert/strict';
import * as activity from '../app/lib/production-activity.mjs';
import * as context from '../app/lib/module-context.mjs';
import { STAPLER_STAGES, stageOutputCode } from '../app/lib/stapler-pilot.mjs';

const canula = { part: 'canula', totalCount: 12, leakCount: 2 };
const ultrasonic = { part: 'ultrasonic', totalCount: 3, leakCount: 1 };
const counts5 = { moduleName: 'تست نشتی', totalCount: 12, healthyCount: 10, repairPendingCount: 2 };
const defects5 = [{ reason: 'نشتی کانولا', count: 2 }];

test('size-five leak testing accepts the cannula denominator without an ultrasonic row', () => {
  const result = activity.validateModuleOperation({ leakTests: [canula], defectRows: defects5 }, counts5, { productName: 'تروکار ۵ دوقلو' });
  assert.deepEqual(result.leakTests, [canula]);
  assert.deepEqual(result.defectRows, defects5);
});

test('new size-five leak testing rejects ultrasonic rows and defects even when their count is zero', () => {
  for (const productName of ['تروکار 5', 'تروکار ۵ سینگل', 'تروکار ٥ دوقلو']) {
    assert.throws(() => activity.validateModuleOperation({ leakTests: [canula, { ...ultrasonic, totalCount: 0, leakCount: 0 }], defectRows: defects5 }, counts5, { productName }), /کانولا/);
    assert.throws(() => activity.validateModuleOperation({ defectRows: [{ reason: 'نشتی اولتراسونیک', count: 1 }] }, counts5, { productName }), /نشتی/);
  }
});

test('size-five leak parts and defects are scoped while larger and legacy operations retain both components', () => {
  assert.equal(typeof activity.leakTestParts, 'function');
  assert.deepEqual(activity.leakTestParts('تروکار 5 دوقلو'), ['canula']);
  for (const name of ['تروکار 10', 'تروکار 12', '']) assert.deepEqual(activity.leakTestParts(name), ['canula', 'ultrasonic']);
  assert.deepEqual(activity.leakDefectReasons('تست نشتی', ['ترک', 'نشتی اولتراسونیک', 'نشتی کانولا'], 'تروکار 5'), ['نشتی کانولا', 'ترک']);
  assert.deepEqual(activity.leakDefectReasons('تست نشتی', [], 'تروکار 10'), ['نشتی کانولا', 'نشتی اولتراسونیک']);
  assert.deepEqual(activity.leakDefectReasons('مونتاژ', ['ترک'], 'تروکار 5'), ['ترک']);
});

test('legacy size-five ultrasonic details remain editable only through the explicit historical compatibility option', () => {
  const input = { leakTests: [canula, ultrasonic], defectRows: [...defects5, { reason: 'نشتی اولتراسونیک', count: 1 }] };
  const counts = { ...counts5, totalCount: 15, healthyCount: 12, repairPendingCount: 3 };
  assert.throws(() => activity.validateModuleOperation(input, counts, { productName: 'تروکار 5' }), /نشتی|کانولا/);
  assert.deepEqual(activity.validateModuleOperation(input, counts, { productName: 'تروکار 5', allowLegacyLeakTests: true }).leakTests, input.leakTests);
  assert.deepEqual(activity.validateModuleOperation(input, counts, { productName: 'تروکار 10' }).leakTests, input.leakTests);
  assert.deepEqual(input.leakTests, [canula, ultrasonic]);
});

test('size-five leak validation still rejects wrong denominators, totals, defects and duplicate rows', () => {
  const options = { productName: 'تروکار 5' }, input = { leakTests: [canula], defectRows: defects5 };
  assert.throws(() => activity.validateModuleOperation({ ...input, leakTests: [{ ...canula, leakCount: 13 }] }, counts5, options), /کانولا/);
  assert.throws(() => activity.validateModuleOperation(input, { ...counts5, totalCount: 15 }, options), /جمع/);
  assert.throws(() => activity.validateModuleOperation({ ...input, defectRows: [{ reason: 'نشتی کانولا', count: 1 }] }, counts5, options), /تطابق/);
  assert.throws(() => activity.validateModuleOperation({ ...input, leakTests: [canula, canula] }, counts5, options), /کانولا/);
});

test('Stapler packing control is a record-only packaging operation with no physical output or inputs', () => {
  const stages = STAPLER_STAGES.filter(stage => stage.name === 'کنترل بسته‌بندی');
  assert.equal(stages.length, 1);
  assert.equal(stages[0].qualityOnly, true);
  assert.deepEqual(stages[0].inputs, []);
  assert.equal(stages[0].output, '');
  assert.equal(stageOutputCode(stages[0].name), '');
  const modules = context.buildModuleContext([{ family: 'stapler', label: 'legacy', parts: [] }]);
  assert.equal(modules.find(row => row.label === 'کنترل بسته‌بندی')?.group, 'packaging');
});

test('Trocar performance testing reuses the existing operation name in packaging and has no invented inputs', () => {
  for (const family of ['trocar5', 'trocar1012', 'trocar']) {
    const modules = context.buildModuleContext([{ family, label: 'بسته‌بندی', parts: ['تایوک'] }]);
    const tests = modules.filter(row => /تست عملکرد/.test(row.label));
    assert.equal(tests.length, 1);
    assert.equal(tests[0].label, 'تست عملکرد 1');
    assert.equal(tests[0].group, 'packaging');
    assert.deepEqual(tests[0].parts, []);
  }
});

test('record-only operation validation keeps observational work in its own product family', () => {
  assert.equal(typeof context.isRecordOnlyModule, 'function');
  for (const name of ['تروکار 5', 'تروکار 10', 'تروکار 12']) assert.equal(context.isRecordOnlyModule(name, 'تست عملکرد 1'), true);
  assert.equal(context.isRecordOnlyModule('استپلر 60P', 'کنترل بسته‌بندی'), true);
  assert.equal(context.isRecordOnlyModule('تروکار 10', 'کنترل بسته‌بندی'), false);
  assert.equal(context.isRecordOnlyModule('هموکلیپس XLarge', 'تست عملکرد 1'), false);
  assert.equal(context.isRecordOnlyModule('تروکار 10', 'مونتاژ ناخنی'), false);
});

test('valve press display names reuse the exact approved route and component identity', () => {
  const routes = [
    { family: 'trocar', label: 'پیش تولید ولو یک تکه', title: 'پیش تولید ولو یک تکه', entityKey: 'trocar:پیش تولید ولو یک تکه', parts: ['سیلیکون ناخنی'] },
    { family: 'trocar', label: 'پیش تولید ولو 4 تکه', title: 'پیش تولید ولو 4 تکه', entityKey: 'trocar:پیش تولید ولو 4 تکه', parts: ['سیلیکون 4 تکه'] },
    { family: 'trocar', label: 'ماندرن سایز 10', title: 'ماندرن سایز 10', parts: [] },
  ];
  const before = structuredClone(routes), modules = context.buildModuleContext(routes);
  const one = modules.filter(row => row.title === 'پیش‌تولید ولو یک‌تکه');
  const four = modules.filter(row => row.title === 'پیش‌تولید ولو چهارتکه');
  assert.equal(one.length, 1);
  assert.equal(four.length, 1);
  assert.equal(one[0].label, 'پیش تولید ولو یک تکه');
  assert.equal(one[0].entityKey, routes[0].entityKey);
  assert.deepEqual(one[0].parts, ['سیلیکون ناخنی']);
  assert.equal(four[0].label, 'پیش تولید ولو 4 تکه');
  assert.equal(modules.some(row => row.label === 'ولو یک‌تکه'), false);
  assert.deepEqual(routes, before);
});

test('valve aliases resolve only to an actual offered approved route', () => {
  assert.equal(typeof context.resolveModuleOperation, 'function');
  assert.equal(typeof context.moduleOperationTitle, 'function');
  const one = { label: 'پیش تولید ولو یک تکه', entityKey: 'trocar:پیش تولید ولو یک تکه', parts: ['سیلیکون ناخنی'] };
  const four = { label: 'پیش تولید ولو 4 تکه', entityKey: 'trocar:پیش تولید ولو 4 تکه', parts: ['سیلیکون 4 تکه'] };
  assert.equal(context.resolveModuleOperation('پیش‌تولید ولو یک‌تکه', [one, four]), one);
  assert.equal(context.resolveModuleOperation('پیش‌تولید ولو چهارتکه', [one, four]), four);
  assert.equal(context.resolveModuleOperation('پیش تولید ولو ۴ تکه', [one, four]), four);
  assert.equal(context.resolveModuleOperation('پیش‌تولید ولو یک‌تکه', []), null);
  assert.equal(context.resolveModuleOperation('مونتاژ ناخنی', [one, four]), null);
  assert.equal(context.moduleOperationTitle(one.label), 'پیش‌تولید ولو یک‌تکه');
  assert.equal(context.moduleOperationTitle(four.label), 'پیش‌تولید ولو چهارتکه');
  assert.equal(context.moduleOperationTitle('ماندرن سایز 10'), 'ماندرن سایز 10');
});

test('nail assembly is offered for sizes ten and twelve but requires a physical approved BOM route', () => {
  for (const size of [5, 10, 12]) {
    const modules = context.buildModuleContext([{ family: size === 5 ? 'trocar5' : 'trocar1012', label: `ماندرن سایز ${size}`, parts: [] }]);
    const nail = modules.filter(row => row.label === 'مونتاژ ناخنی');
    assert.equal(nail.length, size === 5 ? 0 : 1);
    if (size !== 5) {
      assert.equal(nail[0].needsBomRoute, true);
      assert.deepEqual(nail[0].parts, []);
      assert.equal(nail[0].group, 'main');
      assert.equal(context.isRecordOnlyModule(`تروکار ${size}`, nail[0].label), false);
    }
  }
  const source = [{ family: 'trocar1012', label: 'مونتاژ ناخنی', entityKey: 'approved-nail-route', parts: ['قطعهٔ مصوب'] }];
  assert.equal(context.buildModuleContext(source).filter(row => row.label === 'مونتاژ ناخنی').length, 1);
  assert.equal(context.buildModuleContext(source)[0].entityKey, 'approved-nail-route');
  assert.deepEqual(source[0].parts, ['قطعهٔ مصوب']);
});
test('trocar module 1 dismantling is available in each size as a record-only operation', () => {
  for (const [family, product] of [['trocar5','تروکار 5'],['trocar1012','تروکار 10'],['trocar1012','تروکار 12']]) {
    const rows = context.buildModuleContext([{ family, label: 'ماژول ۱', parts: [] }], [{section:'ماژول 1',itemName:'قطعهٔ مصرفی نمونه'}]);
    const entry = rows.find(row => row.label === 'دمونتاژ پیش تولید ماژول 1');
    assert.ok(entry);
    assert.deepEqual(entry.parts, []);
    assert.equal(context.isRecordOnlyModule(product, entry.label), true);
  }
  assert.equal(context.isRecordOnlyModule('استپلر 60P', 'دمونتاژ پیش تولید ماژول 1'), false);
});

test('stapler QC performance has one historical identity and a clear label', () => {
  const rows = context.displayModuleOperations('استپلر 60P', [{label:'تست عملکرد 1',title:'تست عملکرد 1'}]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].label, 'تست عملکرد 1');
  assert.equal(rows[0].title, 'QC تست عملکرد ۱');
  assert.equal(context.isRecordOnlyModule('استپلر 60P', rows[0].label), true);
  assert.equal(context.displayModuleOperations('تروکار 5', [{label:'تست عملکرد 1',title:'تست عملکرد 1'}])[0].title,'تست عملکرد 1');
});
