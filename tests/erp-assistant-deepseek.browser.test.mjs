import assert from 'node:assert/strict';
import test from 'node:test';
import '../scripts/browser-test-runtime.mjs';
import { startErpAssistantPreview } from './fixtures/erp-assistant-preview-server.mjs';

const { chromium } = await import(process.env.BPA_PLAYWRIGHT_MODULE || 'playwright');

test('authenticated mobile assistant identifies the configured provider', {timeout: 60000}, async t => {
  const provider = { identity: 'deepseek', async *respond() { yield { type: 'delta', text: 'پاسخ آزمایشی' }; } };
  const server = await startErpAssistantPreview({ provider, withHistory: true });
  t.after(() => server.close());
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(server.origin+'/?demo=planner&mode=chat');
  await page.getByRole('button', { name: 'دستیار ERP', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'دستیار ERP', exact: true });
  await panel.getByText('DeepSeek', { exact: true }).waitFor();
  await panel.getByRole('textbox', { name: 'پیام', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});
