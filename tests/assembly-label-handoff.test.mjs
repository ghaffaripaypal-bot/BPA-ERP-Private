import test from 'node:test';
import assert from 'node:assert/strict';
const handoff = await import('../app/lib/assembly-label-handoff.mjs').catch(error => { if (error.code === 'ERR_MODULE_NOT_FOUND') return {}; throw error; });
const marker = { rule: 'labels-at-danesh-14050803-v1', source: 'تأیید مدیر۱۴۰۵/۰۸/۰۳؛ تحویل بدون لیبل به دانش', sourceModuleId: 'MOD-SOURCE', deferredInputs: [] };
const source = { productCode: 'STP-60P', productName: 'استپلر 60P', labelHandoff: marker };
const line = (id, itemName, itemCode = '', quantity = '1', unit = 'عدد') => ({ id, section: 'بسته‌بندی', itemName, itemCode, catalogItemId: '', quantity, unit });

test('deferred handoff splits actual label and container names without deferring prepacked materials by section', () => {
  assert.equal(typeof handoff.moduleDeferredInputs, 'function');
  const inputs = [{ name: 'لیبل سایز کارتن مادر' }, { name: 'Cلیبل اصالت استپلر' }, { name: 'جعبه استپلر AZ' }, { name: 'کارتن مادر استپلر' }, { name: 'بلیستر', section: 'بسته‌بندی و لیبل' }, { name: 'تایوک' }, { name: 'اندیکاتور' }, { name: 'محافظ قفل' }];
  const before = structuredClone(inputs), result = handoff.moduleDeferredInputs(inputs);
  assert.deepEqual(result.labels, inputs.slice(0, 2));
  assert.deepEqual(result.containers, inputs.slice(2, 4));
  assert.deepEqual(result.deferred, inputs.slice(0, 4));
  assert.deepEqual(result.kept, inputs.slice(4));
  assert.equal(handoff.isDaneshDeferredLine({ itemName: 'قطعه', section: 'لیبل و جعبه' }), false);
  assert.deepEqual(inputs, before);
});

test('only the exact server provenance marker activates deferred packaging and historical data remains legacy', () => {
  assert.equal(typeof handoff.readLabelHandoff, 'function');
  assert.equal(handoff.readLabelHandoff(marker), marker);
  assert.deepEqual(handoff.readLabelHandoff(JSON.stringify({ labelsDeferred: marker })), marker);
  for (const invalid of [null, '{}', '{broken', { ...marker, rule: 'other' }, { ...marker, source: '' }, { ...marker, sourceModuleId: '' }]) assert.equal(handoff.readLabelHandoff(invalid), null);
});

test('new marked Stapler hands only labels and containers to Danesh with the exact C authenticity identity', () => {
  assert.equal(typeof handoff.packagingHandoffLines, 'function');
  const original = [line('BL', 'بلیستر استپلر'), line('TY', 'تایوک استپلر'), line('IN', 'اندیکاتور'), line('PR', 'محافظ قفل'), line('L8', 'لیبل محصول', 'EL009', '1.175'), line('L4', 'لیبل چهار تکه', 'EL012')];
  const before = structuredClone(original), result = handoff.packagingHandoffLines(source, original);
  assert.deepEqual(result.map(row => row.id), ['L8', 'L4', 'STP-PACK-BOX-6', 'STP-PACK-CARTON-120', 'STP-PACK-AUTH-C-EL004']);
  assert.equal(result.at(-1).catalogItemId, 'CAT-AO-EL004');
  assert.equal(result.at(-1).itemCode, 'EL004');
  assert.equal(result.at(-1).quantity, '1');
  assert.ok(result.at(-1).ruleSource);
  assert.deepEqual(original, before);
  assert.ok(handoff.packagingHandoffLines({ ...source, labelHandoff: undefined }, original).some(row => row.id === 'BL'));
  assert.equal(handoff.packagingHandoffLines({ ...source, labelHandoff: undefined }, original).some(row => row.itemCode === 'EL004'), false);
});

test('existing authenticity BOM quantity wins without a duplicate or a C-to-J substitution', () => {
  assert.equal(typeof handoff.packagingHandoffLines, 'function');
  const auth = { ...line('AUTH', 'Cلیبل اصالت استپلر', 'EL004', '2'), catalogItemId: 'CAT-AO-EL004' };
  const rows = handoff.packagingHandoffLines(source, [auth]);
  assert.equal(rows.filter(row => /اصالت/.test(row.itemName)).length, 1);
  assert.equal(rows.find(row => row.id === 'AUTH').quantity, '2');
  assert.throws(() => handoff.packagingHandoffLines(source, [{ ...auth, itemCode: 'EL005', catalogItemId: 'CAT-AO-EL005' }]), /اصالت|EL004|C/);
  assert.equal(handoff.packagingHandoffLines({ ...source, productCode: 'JNJ' }, []).some(row => row.itemCode === 'EL004'), false);
});

test('marked label quantities use chosen BOM and existing approved stock-unit conversion, never the client count', () => {
  assert.equal(typeof handoff.calculateHandoffLabelQuantity, 'function');
  const catalogs = [{ id: 'C8', code: 'EL009', baseUnit: 'رول' }, { id: 'C4', code: 'EL012', baseUnit: 'رول' }, { id: 'CA', code: 'EL004', baseUnit: 'عدد' }];
  assert.equal(handoff.calculateHandoffLabelQuantity({ ...line('L8', 'لیبل محصول', 'EL009', '1.175'), catalogItemId: 'C8',el009LinePolicy:'owner-500-v1' }, 13, catalogs, source.productName).quantity, 0.026);
  assert.equal(handoff.calculateHandoffLabelQuantity({ ...line('L4', 'لیبل چهار تکه', 'EL012'), catalogItemId: 'C4' }, 13, catalogs, source.productName).unit, 'رول');
  assert.equal(handoff.calculateHandoffLabelQuantity({ ...line('AUTH', 'Cلیبل اصالت استپلر', 'EL004', '2'), catalogItemId: 'CA' }, 13, catalogs, source.productName).quantity, 26);
  assert.throws(() => handoff.calculateHandoffLabelQuantity(line('BAD', 'لیبل', '', ''), 13), /ضریب|مقدار/);
});
