import test from 'node:test';
import assert from 'node:assert/strict';
import { startPushFixtureServer } from './fixtures/push-vite-server.mjs';

await import('../scripts/browser-test-runtime.mjs');
const { chromium } = await import(process.env.BPA_PLAYWRIGHT_MODULE);

test('bank panel handles explicit grouped confirmation, history/revoke, read-only controls and 390px layout', { timeout: 120_000 }, async () => {
  const server = await startPushFixtureServer({
    stableRun: true,
    dependencyEntries: ['react', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
  });
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const url = server.url + '/tests/fixtures/bank-reconciliation.html';

    for (const width of [1280, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      page.setDefaultTimeout(15_000);
      try {
        await page.goto(url);
        const account = page.getByLabel('حساب تطبیق بانکی');
        await account.waitFor({ timeout: 45_000 });
        await account.selectOption('A');
        await page.getByText('TRACK-123').waitFor();
        const writes = () => page.evaluate(() => window.bankWrites);
        assert.deepEqual(await writes(), []);
        await page.getByText('دقیق', { exact: false }).first().waitFor();
        await page.getByText('انتخاب مبهم', { exact: false }).waitFor();

        await page.getByRole('button', { name: 'تطبیق دستی یک یا چند گردش' }).click();
        const choices = page.locator('[data-bank-manual]');
        await choices.getByRole('checkbox', { name: /عضو اول/ }).check();
        await choices.getByRole('checkbox', { name: /عضو دوم/ }).check();
        await choices.getByRole('button', { name: 'بررسی انتخاب' }).click();
        const confirmation = page.locator('[data-bank-confirm]');
        await confirmation.waitFor();
        assert.deepEqual((await writes()).map(row => row.action), ['preview-group']);
        await confirmation.getByRole('button', { name: 'تأیید نهایی و ثبت تطبیق' }).click();
        await page.getByText(/تأییدشده · تأییدکننده/).waitFor();
        assert.deepEqual((await writes()).find(row => row.action === 'confirm').transactionIds, ['T1', 'T2']);

        await page.getByRole('button', { name: 'لغو تطبیق' }).click();
        await page.getByLabel('دلیل لغو').fill('اشتباه');
        await page.getByRole('button', { name: 'ثبت لغو دلیل‌دار' }).click();
        await page.getByText(/لغوشده · تأییدکننده/).waitFor();
        assert.equal((await writes()).find(row => row.action === 'revoke').reason, 'اشتباه');
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      } finally {
        await page.close();
      }
    }

    const readOnly = await browser.newPage();
    try {
      await readOnly.goto(url + '?readonly');
      const account = readOnly.getByLabel('حساب تطبیق بانکی');
      await account.waitFor({ timeout: 45_000 });
      await account.selectOption('A');
      await readOnly.getByText('TRACK-123').waitFor();
      assert.equal(await readOnly.getByRole('button', { name: 'تطبیق دستی یک یا چند گردش' }).isDisabled(), true);
      assert.equal(await readOnly.locator('input[type=file]').isDisabled(), true);
      assert.deepEqual(await readOnly.evaluate(() => window.bankWrites), []);
    } finally {
      await readOnly.close();
    }
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
});
