import test from 'node:test';
import assert from 'node:assert/strict';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
import {draftStorageKey} from '../app/lib/form-draft-store.mjs';

const {chromium} = await import(process.env.BPA_PLAYWRIGHT_MODULE || 'playwright');
const fixturePath = '/tests/fixtures/warehouse-first-receipt.html';
const draftKey = draftStorageKey('opening-fixture-user', 'warehouse:movement');
const ordinaryDraft = JSON.stringify({
  version: 1, fields: {warehouseId: 'TEST-RAW', centralItemId: 'TEST-OTHER', quantity: '987.654'},
  native: {lotNumber: {value: 'ORDINARY-LOT'}, notes: {value: 'علت پیش‌نویس قبلی'}},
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
      await page.waitForFunction(() => document.activeElement?.getAttribute('name') === 'lotNumber');
      assert.equal(await page.locator('body').getAttribute('data-fixture-movement'), null);

      await form.locator('[name=quantity]').fill('2.125');
      await form.locator('[name=lotNumber]').fill('TEST-LOT-UI');
      await form.locator('[name=notes]').fill('علت آزمایشی شمارش اولیه');
      await form.getByRole('button', {name: 'ثبت اولین موجودی', exact: true}).click();
      await page.waitForFunction(() => Boolean(document.body.dataset.fixtureMovement));
      const movement = JSON.parse(await page.locator('body').getAttribute('data-fixture-movement'));
      assert.deepEqual(
        [movement.action, movement.movementType, movement.firstReceipt, movement.warehouseId, movement.catalogItemId, movement.quantity, movement.lotNumber, movement.notes],
        ['record-movement', 'in', true, 'TEST-RAW', id, 2.125, 'TEST-LOT-UI', 'علت آزمایشی شمارش اولیه'],
      );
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
