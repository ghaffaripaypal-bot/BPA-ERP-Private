import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
async function eventually(read, description) {
  const deadline = Date.now() + 18000;
  while (Date.now() < deadline) {
    if (await read()) return;
    await new Promise(resolve => setTimeout(resolve, 35));
  }
  throw new Error(`Timed out waiting for ${description}`);
}
async function evaluate(client, expression) {
  const result = await client.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || "Browser evaluation failed");
  return result.result.value;
}
async function pressKey(client, key, modifiers = 0) {
  await client.send("Input.dispatchKeyEvent", { type: "keyDown", key, code: key, windowsVirtualKeyCode: key === "Tab" ? 9 : 27, modifiers });
  await client.send("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: key === "Tab" ? 9 : 27, modifiers });
}

test("chat reveals older messages without losing them on polls or room changes", async t => {
  let browser, client;
  const vite = await createViteServer({ root, configFile: false, appType: "spa", logLevel: "error", cacheDir: path.join(root, `output/browser-fixture-cache/chat-history-${process.pid}`), css: { postcss: { plugins: [] } }, optimizeDeps: { noDiscovery: true, include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime"] }, server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
  t.after(async () => { await browser?.close(); await vite.close(); });
  await vite.listen();
  const address = vite.httpServer.address();
  const { chromium } = await import(process.env.BPA_PLAYWRIGHT_MODULE || 'playwright');
  browser = await chromium.launch({ headless: true, channel: process.env.BPA_BROWSER_CHANNEL || 'chrome' });
  const page = await browser.newPage();
  client = await page.context().newCDPSession(page);
  await page.goto(`http://127.0.0.1:${address.port}/tests/fixtures/chat-release.html`);
  await client.send("Runtime.enable");

  for (const width of [1200, 390]) {
    await client.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    if (width === 390) await evaluate(client, `location.reload()`);
    await eventually(() => evaluate(client, `document.querySelectorAll('.chat-conversations > button').length === 2`), "conversation list");
    await evaluate(client, `document.querySelector('.chat-conversations > button').click()`);
    await eventually(() => evaluate(client, `document.querySelectorAll('.chat-bubble').length === 50`), "first message page");
    assert.equal(await evaluate(client, `document.querySelector('.chat-history-more button')?.textContent.includes('قدیمی‌تر')`), true);
    await evaluate(client, `document.querySelector('.chat-messages').scrollTop = 0; document.querySelector('.chat-history-more button').click()`);
    await eventually(() => evaluate(client, `document.querySelectorAll('.chat-bubble').length === 100`), "second message page");
    const scrollMetrics = await evaluate(client, `(() => { const node=document.querySelector('.chat-messages'); return {top:node.scrollTop,height:node.scrollHeight,client:node.clientHeight}; })()`);
    assert.equal(scrollMetrics.top > 0, true, JSON.stringify(scrollMetrics));
    await evaluate(client, `document.querySelector('.chat-history-more button').click()`);
    await eventually(() => evaluate(client, `document.querySelectorAll('.chat-bubble').length === 125`), "last message page");
    assert.equal(await evaluate(client, `document.querySelector('.chat-history-more') === null`), true);
    assert.equal(await evaluate(client, `document.querySelector('.chat-messages')?.textContent.includes('پیام 1 الف')`), true);
    await new Promise(resolve => setTimeout(resolve, 5200));
    assert.equal(await evaluate(client, `document.querySelectorAll('.chat-bubble').length`), 125);
    await evaluate(client, `(() => { const node=document.querySelector('.chat-compose textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(node,'پیام آزمایشی'); node.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await eventually(() => evaluate(client, `document.querySelector('.chat-compose .primary')?.disabled === false`), "send enabled");
    await evaluate(client, `document.querySelector('.chat-compose .primary').click()`);
    await eventually(() => evaluate(client, `document.querySelectorAll('.chat-bubble').length === 126`), "new message without lost history");
    assert.equal(await evaluate(client, `document.querySelector('.chat-messages')?.textContent.includes('پیام 1 الف')`), true);
    await evaluate(client, `document.querySelector('.chat-bubble.mine .chat-actions-menu').open=true`);
    const messageActions = await evaluate(client, `([...document.querySelectorAll('.chat-bubble.mine .chat-message-actions button')].map(button=>({height:button.getBoundingClientRect().height,fontSize:parseFloat(getComputedStyle(button).fontSize)})))`);
    assert.equal(messageActions.length, 2);
    assert.equal(messageActions.every(action => action.height >= 44 && action.fontSize >= 13), true, JSON.stringify(messageActions));
    if (width === 390) {
      const backButton = await evaluate(client, `(() => { const button=document.querySelector('.chat-mobile-back'); return {height:button.getBoundingClientRect().height,fontSize:parseFloat(getComputedStyle(button).fontSize)}; })()`);
      assert.equal(backButton.height >= 44 && backButton.fontSize >= 13, true, JSON.stringify(backButton));
    }
    await evaluate(client, `(() => { const button=document.querySelector('.chat-bubble.mine .chat-message-actions button'); button.focus(); button.click(); })()`);
    await eventually(() => evaluate(client, `document.querySelector('[role="dialog"] textarea') !== null`), "chat edit dialog");
    await eventually(() => evaluate(client, `document.querySelector('[role="dialog"]')?.contains(document.activeElement)`), "chat dialog initial focus");
    assert.equal(await evaluate(client, `document.querySelector('.chat-layout').inert`), true, "chat background must be inert while dialog is open");
    await pressKey(client, "Tab", 8);
    assert.equal(await evaluate(client, `document.querySelector('[role="dialog"]').contains(document.activeElement)`), true, "Shift+Tab escaped chat dialog");
    await pressKey(client, "Tab");
    assert.equal(await evaluate(client, `document.querySelector('[role="dialog"]').contains(document.activeElement)`), true, "Tab escaped chat dialog");
    await pressKey(client, "Escape");
    await eventually(() => evaluate(client, `document.querySelector('[role="dialog"]') === null`), "chat dialog close");
    assert.equal(await evaluate(client, `document.querySelector('.chat-layout').inert`), false, "chat background must resume after dialog close");
    assert.equal(await evaluate(client, `document.activeElement?.textContent === 'ویرایش'`), true, "chat dialog did not restore trigger focus");
    await evaluate(client, `document.querySelectorAll('.chat-conversations > button')[1].click()`);
    await eventually(() => evaluate(client, `document.querySelectorAll('.chat-bubble').length === 1 && document.querySelector('.chat-messages')?.textContent.includes('پیام مخصوص ب')`), "other room");
    assert.equal(await evaluate(client, `document.querySelector('.chat-messages')?.textContent.includes('پیام 1 الف')`), false);
  }
});
