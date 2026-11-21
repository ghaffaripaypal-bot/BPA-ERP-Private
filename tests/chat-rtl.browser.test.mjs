import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('RTL chat keeps own bubbles right and received bubbles left across the CSS cascade', async t => {
  const vite = await createServer({ root, configFile: false, appType: 'spa', logLevel: 'error',
    cacheDir: path.join(root, `output/browser-fixture-cache/chat-rtl-${process.pid}`),
    css: { postcss: { plugins: [] } },
    optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime'] },
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
  let browser;
  t.after(async () => { await browser?.close(); await vite.close(); });
  await vite.listen();
  const { chromium } = await import(process.env.BPA_PLAYWRIGHT_MODULE || 'playwright');
  browser = await chromium.launch({ headless: true, channel: process.env.BPA_BROWSER_CHANNEL || 'chrome' });
  await mkdir(path.join(root, 'output/chat-rtl'), { recursive: true });

  for (const width of [1440, 390]) await t.test(`${width}px`, async () => {
    const page = await browser.newPage({ viewport: { width, height: 900 }, isMobile: width < 600 });
    try {
      await page.goto(`http://127.0.0.1:${vite.httpServer.address().port}/tests/fixtures/chat-release.html`);
      await page.locator('.chat-conversations > button').first().click();
      await page.locator('.chat-bubble').first().waitFor();
      await page.getByRole('textbox', { name: 'متن پیام' }).fill('پیام خودم');
      await page.locator('.chat-send-button').click();
      await page.locator('.chat-bubble.mine').waitFor();
      // Also put both global sheets last: their lower specificity must not undo the section.
      for (const order of ['fixture', 'globals-last']) {
        if (order === 'globals-last') await page.evaluate(() => {
          for (const name of ['/app/globals.css', '/app/release-theme.css']) {
            const style = [...document.querySelectorAll('style[data-vite-dev-id]')]
              .find(node => node.dataset.viteDevId.replaceAll('\\', '/').endsWith(name));
            if (!style) throw new Error(`Missing real stylesheet ${name}`);
            document.head.append(style);
          }
        });
        const layout = await page.evaluate(() => {
          const container = document.querySelector('.chat-messages');
          const bounds = container.getBoundingClientRect();
          const padding = getComputedStyle(container);
          const measure = selector => {
            const element = container.querySelector(selector);
            const rect = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            return { left: rect.left, right: rect.right, width: rect.width, align: style.alignSelf,
              corners: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius] };
          };
          return { direction: padding.direction, left: bounds.left + parseFloat(padding.paddingLeft),
            right: bounds.right - parseFloat(padding.paddingRight),
            own: measure('.chat-bubble.mine'), other: measure('.chat-bubble:not(.mine)'),
            overflow: document.documentElement.scrollWidth > innerWidth };
        });
        const context = `${width}px ${order}: ${JSON.stringify(layout)}`;
        assert.equal(layout.direction, 'rtl', context);
        // Chrome reports align-self:flex-start/flex-end as flow-start/flow-end.
        assert.match(layout.own.align, /^(?:flex|flow)-start$/, context);
        assert.match(layout.other.align, /^(?:flex|flow)-end$/, context);
        assert.ok(Math.abs(layout.own.right - layout.right) <= 1, context);
        assert.ok(Math.abs(layout.other.left - layout.left) <= 1, context);
        assert.ok(layout.own.left > layout.other.left && layout.own.right > layout.other.right, context);
        assert.deepEqual(layout.own.corners, ['12px', '12px', '3px', '12px'], context);
        assert.deepEqual(layout.other.corners, ['12px', '12px', '12px', '3px'], context);
        assert.equal(layout.overflow, false, context);
      }
      await page.screenshot({ path: path.join(root, `output/chat-rtl/chat-${width}.png`) });
    } finally { await page.close(); }
  });
});
