import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import ts from 'typescript';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const pageSource = ts.createSourceFile('page.tsx', readFileSync(new URL('../app/page.tsx', import.meta.url), 'utf8'),
  ts.ScriptTarget.ESNext, true, ts.ScriptKind.TSX);
const tapEffects = [];
function visit(node) {
  if (ts.isExpressionStatement(node) && ts.isCallExpression(node.expression)
    && node.expression.expression.getText(pageSource) === 'useEffect') {
    const source = node.getText(pageSource);
    if (source.includes("'bpa:native-notice'") || source.includes("'/api/native-push/destination?'")) tapEffects.push(source);
  }
  ts.forEachChild(node, visit);
}
visit(pageSource);
assert.equal(tapEffects.length, 2);

const script = ts.transpileModule(`
import { createElement, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { pushAppLocation, replaceAppLocation } from '/app/lib/app-history.mjs';
import { nativeNoticeDestination } from '/app/lib/native-notice-kinds.ts';
function Shell() {
  const [nativeNotice,setNativeNotice] = useState('');
  const [navigationNotice,setNavigationNotice] = useState('');
  const [opened,setOpened] = useState('');
  const [acknowledged,acknowledgeNativeNotice] = useState('');
  const loggedIn = true;
  const currentUser = {id:'authorized-fixture'};
  const historyPermission = { current: () => !document.querySelector('[data-deny]') };
  const historyConfirm = { current: async () => false };
  const applyNativeUrlView = {current: () => setOpened(location.search)};
  ${tapEffects.join('\n')}
  return createElement('main',{},
    createElement('span',{id:'mounted'},'ready'),
    createElement('output',{id:'notice'},navigationNotice),
    createElement('output',{id:'opened'},opened),
    createElement('output',{id:'acknowledged'},acknowledged));
}
createRoot(document.querySelector('#root')).render(createElement(Shell));
`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;

test('the actual app effects handle cold and warm digest taps and explain a declined destination', { timeout: 60000 }, async t => {
  const playwrightModule = process.env.BPA_PLAYWRIGHT_MODULE || pathToFileURL(process.env.USERPROFILE +
    '/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs').href;
  const { chromium } = await import(playwrightModule);
  const vite = await createServer({ root, configFile: false, logLevel: 'error',
    plugins: [{ name: 'native-notice-effects-fixture', resolveId(id) {
      if (id === '/native-notice-fixture.js') return id;
    }, load(id) {
      if (id === '/native-notice-fixture.js') return script;
    } }],
    optimizeDeps: { noDiscovery: true, include: ['react', 'react-dom/client'] },
    server: { host: '127.0.0.1', port: 0, hmr: false, ws: false, watch: null } });
  await vite.listen();
  t.after(() => vite.close());
  const browser = await chromium.launch({ channel: process.env.BPA_BROWSER_CHANNEL || 'msedge', headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const origin = 'http://127.0.0.1:' + vite.httpServer.address().port;
  await page.route(url => url.origin === origin && url.pathname === '/', route =>
    route.fulfill({ contentType: 'text/html', body: '<div id="root"></div><script type="module" src="/native-notice-fixture.js"></script>' }));
  const first = '14b58a8a-db96-4172-87b4-7b2f7995476c';
  const second = '5c92ef66-afb2-4c79-9415-3deb94cffc6a';
  const denied = '91e8e894-ebc6-44f6-bc65-7c1f122e34dd';
  const target = '/?view=daily-reports&dailyReportTab=missing&dailyReportDate=2026-11-25';
  await page.route('**/api/native-push/destination?*', route => route.fulfill({
    json: { target: new URL(route.request().url()).searchParams.get('eventId') === denied ? '/?view=warehouse' : target },
  }));
  await page.goto(origin + '/?nativeNotice=' + first, { waitUntil: 'commit' });
  await page.waitForFunction(id => document.querySelector('#acknowledged')?.textContent === id, first);
  assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, target);

  async function tap(id) {
    await page.evaluate(eventId => {
      const url = new URL(location.href);
      url.searchParams.set('nativeNotice', eventId);
      history.replaceState(history.state, '', url);
      window.dispatchEvent(new CustomEvent('bpa:native-notice', { detail: { eventId } }));
    }, id);
    await page.waitForFunction(value => document.querySelector('#acknowledged')?.textContent === value, id);
  }
  await tap(second);
  assert.equal(await page.locator('#opened').textContent(), new URL(target, origin).search);
  await tap(denied);
  assert.equal(await page.locator('#notice').textContent(), 'این اعلان دیگر در دسترس نیست.');
  assert.equal(new URL(page.url()).pathname + new URL(page.url()).search, target);
});
