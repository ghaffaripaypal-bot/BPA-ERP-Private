import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const chromePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
async function reservePort() {
  const server = createNetServer();
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return address.port;
}
async function eventually(read, description) {
  const deadline = Date.now() + 18000;
  while (Date.now() < deadline) {
    if (await read()) return;
    await new Promise(resolve => setTimeout(resolve, 35));
  }
  throw new Error(`Timed out waiting for ${description}`);
}
function connect(url) {
  const socket = new WebSocket(url);
  const pending = new Map(); let sequence = 0;
  socket.addEventListener("message", event => {
    const data = JSON.parse(event.data);
    const callback = pending.get(data.id); if (!callback) return;
    pending.delete(data.id);
    data.error ? callback.reject(new Error(data.error.message)) : callback.resolve(data.result);
  });
  return {
    ready: new Promise((resolve, reject) => { socket.addEventListener("open", resolve, { once: true }); socket.addEventListener("error", reject, { once: true }); }),
    send(method, params = {}) { const id = ++sequence; return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); }); },
    close() { socket.close(); },
  };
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
  let chrome, client, profileDirectory;
  const vite = await createViteServer({ root, configFile: false, appType: "spa", logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
  t.after(async () => {
    client?.close();
    if (chrome?.exitCode === null) { const exited = new Promise(resolve => chrome.once("exit", resolve)); chrome.kill(); await exited; }
    if (profileDirectory) {
      const resolved = path.resolve(profileDirectory);
      if (path.dirname(resolved) !== path.resolve(tmpdir()) || !path.basename(resolved).startsWith("bpa-chat-history-")) throw Error("Unsafe profile cleanup path");
      await rm(resolved, { recursive: true, force: true });
    }
    await vite.close();
  });
  await vite.listen();
  const address = vite.httpServer.address();
  profileDirectory = await mkdtemp(path.join(tmpdir(), "bpa-chat-history-"));
  const port = await reservePort();
  chrome = spawn(chromePath, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profileDirectory}`,
    "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--window-size=1200,900",
    `http://127.0.0.1:${address.port}/tests/fixtures/chat-release.html`], { stdio: "ignore", windowsHide: true });
  let target;
  await eventually(async () => { try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(row => row.type === "page"); return Boolean(target); } catch { return false; } }, "Chrome target");
  client = connect(target.webSocketDebuggerUrl); await client.ready;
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
