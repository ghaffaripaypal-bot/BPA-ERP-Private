import test from 'node:test';
import assert from 'node:assert/strict';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
import {draftStorageKey} from '../app/lib/form-draft-store.mjs';

const {chromium} = await import(process.env.BPA_PLAYWRIGHT_MODULE || 'playwright');
const fixturePath = '/tests/fixtures/warehouse-first-receipt.html';
const invoiceLabel = 'شماره فاکتور/قبض';
const draftKey = draftStorageKey('opening-fixture-user', 'warehouse:movement');
const ordinaryDraft = JSON.stringify({
  version: 1, fields: {warehouseId: 'TEST-RAW', centralItemId: 'TEST-OTHER', quantity: '987.654'},
  native: {lotNumber: {value: 'ORDINARY-LOT'}, referenceNo: {value: 'ORDINARY-REF'}, notes: {value: 'علت پیش‌نویس قبلی'}},
});

test('Settings opens the normal first receipt with the exact raw catalog and a separate blank draft', {timeout: 120000}, async t => {
  const server = await startPushFixtureServer({
    dependencyEntries: ['react', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'xlsx-js-style', 'qrcode', 'xlsx'],
  });
  t.after(() => server.close());
  const browser = await chromium.launch({channel: 'msedge', headless: true});
  try {
    for (const [width, id, code] of [[1440, 'TEST-PPA2', 'EW061'], [390, 'TEST-OTHER', 'TEST-RAW-OTHER']]) {
      const page = await browser.newPage({viewport: {width, height: 880}});
      page.setDefaultTimeout(12000);
      let pageError;
      page.on('pageerror', error => { pageError ??= error; });
      await page.addInitScript(({key, draft}) => localStorage.setItem(key, draft), {key: draftKey, draft: ordinaryDraft});
      await page.goto(server.url + fixturePath + '?view=inventory-adjustments');
      await page.getByRole('option', {name: 'انبار مواد اولیه', exact: true}).waitFor({state: 'attached'});
      await page.getByLabel('انبار', {exact: true}).selectOption('TEST-RAW');
      await page.getByLabel('کالای کددار').selectOption(id);
      await page.getByRole('button', {name: 'ثبت اولین موجودی', exact: true}).click();
      const form = page.locator('.warehouse-movement-form');
      await form.waitFor();
      assert.equal(await form.locator('[name=warehouseId]').inputValue(), 'TEST-RAW');
      assert.equal(await form.locator('[name=catalogItemId]').inputValue(), id);
      assert.match(await form.textContent(), new RegExp(code, 'u'));
      assert.equal(await form.locator('[name=quantity]').inputValue(), '');
      assert.equal(await form.locator('[name=lotNumber]').inputValue(), '');
      assert.equal(await form.locator('[name=notes]').inputValue(), '');
      const invoice = form.getByRole('textbox', {name: invoiceLabel, exact: true});
      assert.equal(await invoice.count(), 1);
      assert.equal(await invoice.inputValue(), '');
      assert.equal(await invoice.getAttribute('required'), null);
      await page.waitForFunction(() => document.activeElement?.getAttribute('name') === 'lotNumber');
      assert.equal(await page.locator('body').getAttribute('data-fixture-movement'), null);

      await form.locator('[name=quantity]').fill('2.125');
      await form.locator('[name=lotNumber]').fill('TEST-LOT-UI');
      await form.locator('[name=notes]').fill('علت آزمایشی شمارش اولیه');
      await invoice.fill('0008-OPEN');
      await form.getByRole('button', {name: 'ثبت اولین موجودی', exact: true}).click();
      await page.waitForFunction(() => Boolean(document.body.dataset.fixtureMovement));
      const movement = JSON.parse(await page.locator('body').getAttribute('data-fixture-movement'));
      assert.deepEqual(
        [movement.action, movement.movementType, movement.firstReceipt, movement.warehouseId, movement.catalogItemId, movement.quantity, movement.lotNumber, movement.notes],
        ['record-movement', 'in', true, 'TEST-RAW', id, 2.125, 'TEST-LOT-UI', 'علت آزمایشی شمارش اولیه'],
      );
      assert.equal(movement.referenceNo, '0008-OPEN');
      assert.equal(await page.evaluate(key => localStorage.getItem(key), draftKey), ordinaryDraft);
      assert.equal(pageError, undefined);
      await page.close();
    }

    const page = await browser.newPage();
    page.setDefaultTimeout(12000);
    let pageError;
    page.on('pageerror', error => { pageError ??= error; });
    await page.goto(server.url + fixturePath + '?view=inventory-adjustments&reader=1');
    await page.getByRole('option', {name: 'انبار مواد اولیه', exact: true}).waitFor({state: 'attached'});
    await page.getByLabel('انبار', {exact: true}).selectOption('TEST-RAW');
    await page.getByLabel('کالای کددار').selectOption('TEST-PPA2');
    await page.getByText('هنوز ردیف موجودی', {exact: false}).waitFor();
    assert.equal(await page.getByRole('button', {name: 'ثبت اولین موجودی', exact: true}).count(), 0);
    await page.goto(server.url + fixturePath + '?view=warehouse&section=in&reader=1&receiptWarehouse=TEST-RAW&receiptCatalog=TEST-PPA2');
    await page.getByText('ثبت اولین موجودی برای این کالا و انبار در دسترس نیست', {exact: false}).waitFor();
    assert.equal(await page.locator('.warehouse-movement-form').count(), 0);
    await page.goto(server.url + fixturePath + '?view=warehouse&section=in&receiptWarehouse=TEST-RAW&receiptCatalog=NOT-ASSIGNED');
    await page.getByText('ثبت اولین موجودی برای این کالا و انبار در دسترس نیست', {exact: false}).waitFor();
    assert.equal(await page.locator('.warehouse-movement-form').count(), 0);
    assert.equal(await page.locator('body').getAttribute('data-fixture-movement'), null);
    assert.equal(pageError, undefined);
  } finally {
    await browser.close();
  }
});

test('ordinary inbound uses one optional invoice field for raw and consumable stock and rereads the correct movement', {timeout: 120000}, async t => {
  const server = await startPushFixtureServer({
    dependencyEntries: ['react', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'xlsx-js-style', 'qrcode', 'xlsx'],
  });
  t.after(() => server.close());
  const browser = await chromium.launch({channel: 'msedge', headless: true});
  t.after(() => browser.close());

  for (const width of [1440, 390]) {
    const page = await browser.newPage({viewport: {width, height: 880}});
    page.setDefaultTimeout(12000);
    await page.goto(server.url + fixturePath + '?view=warehouse&section=in');
    const form = page.locator('.warehouse-movement-form');
    const invoice = form.getByRole('textbox', {name: invoiceLabel, exact: true});
    const receipts = [
      {warehouseId: 'TEST-RAW', itemCode: 'EW061', referenceNo: '0007-F', lot: 'TEST-RAW-LOT'},
      {warehouseId: 'TEST-CONS', itemCode: 'TEST-CONS-ITEM', referenceNo: width === 390 ? '' : '۰۰۴۸/ق', lot: ''},
    ];
    for (const {warehouseId, itemCode, referenceNo, lot} of receipts) {
      await form.locator('select[name=warehouseId]').selectOption(warehouseId);
      assert.equal(await invoice.count(), 1);
      assert.equal(await invoice.getAttribute('required'), null);
      assert.equal(await invoice.inputValue(), '');
      await form.getByRole('button', {name: 'انتخاب کالای مرکزی انبار'}).click();
      await form.getByRole('option', {name: new RegExp(itemCode, 'u')}).click();
      await form.locator('[name=quantity]').fill('2');
      if (lot) await form.locator('[name=lotNumber]').fill(lot);
      else assert.equal(await form.locator('[name=lotNumber]').count(), 0);
      await invoice.fill(referenceNo);
      await form.getByRole('button', {name: 'ثبت ورود کالا', exact: true}).click();
      await page.waitForFunction(id => JSON.parse(document.body.dataset.fixtureMovement || '{}').warehouseId === id, warehouseId);
      const payload = JSON.parse(await page.locator('body').getAttribute('data-fixture-movement'));
      assert.equal(payload.referenceNo, referenceNo);
      assert.equal(payload.lotNumber || '', lot);
      await page.waitForFunction(() => !document.querySelector('.warehouse-movement-form fieldset').disabled);
    }

    await page.goto(server.url + fixturePath + '?view=warehouse&section=history');
    for (const [index, receipt] of receipts.entries()) {
      const id = 'FIXTURE-MOV-' + String(index + 1);
      const documentNumber = receipt.referenceNo || id;
      await page.locator('[data-movement-id="' + id + '"]').getByRole('button', {name: 'جزئیات سند ' + documentNumber, exact: true}).click();
      const detail = page.getByRole('region', {name: 'جزئیات گردش'});
      assert.equal(await detail.getByRole('heading').textContent(), 'جزئیات سند ' + documentNumber);
      await detail.getByRole('button', {name: 'بستن جزئیات سند'}).click();
    }
    // The warehouse history endpoint returns an independent invoice field for
    // specialized receipts whose reference is already the system document.
    await page.evaluate(() => {
      const key = 'fixture-warehouse-inbound-history';
      const rows = JSON.parse(sessionStorage.getItem(key));
      rows.push({...rows[0], id:'FIXTURE-FINAL', warehouseName:'محصول نهایی',
        referenceNo:'QC-TEST-1', invoiceNo:'00051/ب'});
      sessionStorage.setItem(key,JSON.stringify(rows));
    });
    await page.reload();
    await page.getByRole('button', {name:'جزئیات سند QC-TEST-1', exact:true}).click();
    const finished = page.getByRole('region', {name:'جزئیات گردش'});
    assert.equal(await finished.getByRole('heading').textContent(),'جزئیات سند QC-TEST-1');
    await finished.getByText('شماره فاکتور/قبض',{exact:true}).waitFor();
    await finished.getByText('00051/ب',{exact:true}).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    await page.close();
  }
});
