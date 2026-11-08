import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startPushFixtureServer } from './fixtures/push-vite-server.mjs';

await import('../scripts/browser-test-runtime.mjs');
const { chromium } = await import(process.env.BPA_PLAYWRIGHT_MODULE);

test('active sessions in RTL at 1440/390 show Tehran instants and require explicit cancelable confirmation for all/current revokes', { timeout: 90_000 }, async () => {
  const server = await startPushFixtureServer({
    stableRun: true,
    dependencyEntries: ['react', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
  });
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const output = process.env.BPA_BROWSER_ARTIFACT_ROOT || fileURLToPath(new URL('../output/active-sessions/', import.meta.url));
    await mkdir(output, { recursive: true });

    for (const width of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 1000 } });
      page.setDefaultTimeout(15_000);
      try {
        await page.goto(server.url + '/tests/fixtures/active-sessions.html');
        const panel = page.locator('[data-active-sessions]');
        const sessions = panel.locator('[data-managed-session]');
        const confirmation = panel.locator('[data-session-confirmation]');
        const confirm = confirmation.locator('[data-session-confirm]');
        const revokeOthers = panel.locator('[data-revoke-others]');
        const posts = () => page.evaluate(() => window.sessionPosts);
        await sessions.nth(1).waitFor({ timeout: 45_000 });
        assert.equal(await sessions.count(), 2);
        assert.equal(await panel.evaluate(element => getComputedStyle(element).direction), 'rtl');
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        await panel.getByText(/۰۸:۳۰:۰۰/).waitFor();
        await panel.getByText('نشست فعلی', { exact: true }).waitFor();
        await panel.getByText(/نامشخص/).first().waitFor();

        await revokeOthers.click();
        await confirmation.waitFor();
        assert.deepEqual(await posts(), []);
        await confirmation.locator('[data-session-cancel]').click();
        await confirmation.waitFor({ state: 'hidden' });
        assert.deepEqual(await posts(), []);
        await revokeOthers.click();
        await confirm.click();
        await sessions.nth(1).waitFor({ state: 'detached' });
        assert.equal(await sessions.count(), 1);
        assert.equal((await posts())[0].confirmed, true);

        await sessions.first().locator('[data-session-revoke]').click();
        await confirmation.getByText(/همین مرورگر/).first().waitFor();
        assert.equal((await posts()).length, 1);
        assert.ok((await confirm.boundingBox()).height < 70, 'confirmation label fits without letter wrapping');
        await page.screenshot({ path: path.join(output, 'sessions-' + width + '.png') });
        await confirm.click();
        await page.locator('body[data-logged-out="yes"]').waitFor();
        assert.equal((await posts()).length, 2);
      } finally {
        await page.close();
      }
    }
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
});
