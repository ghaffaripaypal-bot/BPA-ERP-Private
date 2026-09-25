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
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}
async function eventually(read, description) {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    if (await read()) return;
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  throw Error(`Timed out waiting for ${description}`);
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
  if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || "Browser evaluation failed");
  return result.result.value;
}

test("owner audit role keeps purchased requests actionable until warehouse receipt", async t => {
  let chrome, client, profileDirectory;
  const vite = await createViteServer({ root, configFile: false, appType: "spa", logLevel: "error", server: { host: "127.0.0.1", port: 0 } });
  t.after(async () => {
    client?.close();
    if (chrome?.exitCode === null) { const exited = new Promise(resolve => chrome.once("exit", resolve)); chrome.kill(); await exited; }
    if (profileDirectory) {
      const resolved = path.resolve(profileDirectory);
      if (path.dirname(resolved) !== path.resolve(tmpdir()) || !path.basename(resolved).startsWith("bpa-purchase-audit-")) throw Error("Unsafe profile cleanup path");
      await rm(resolved, { recursive: true, force: true });
    }
    await vite.close();
  });
  await vite.listen();
  const vitePort = vite.httpServer.address().port;
  profileDirectory = await mkdtemp(path.join(tmpdir(), "bpa-purchase-audit-"));
  const chromePort = await reservePort();
  chrome = spawn(chromePath, ["--headless=new", `--remote-debugging-port=${chromePort}`, `--user-data-dir=${profileDirectory}`,
    "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--window-size=1280,900",
    `http://127.0.0.1:${vitePort}/tests/fixtures/purchase-operations.html?scenario=audit-role`], { stdio: "ignore", windowsHide: true });
  let target;
  await eventually(async () => { try { target = (await (await fetch(`http://127.0.0.1:${chromePort}/json/list`)).json()).find(row => row.type === "page"); return Boolean(target); } catch { return false; } }, "Chrome target");
  client = connect(target.webSocketDebuggerUrl); await client.ready;
  await client.send("Runtime.enable");

  for (const width of [1280, 390]) {
    await client.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    if (width === 390) await evaluate(client, "location.reload()");
    await eventually(() => evaluate(client, `document.body.innerText.includes('DRK-PURCHASED')`), "purchased request");
    assert.equal(await evaluate(client, `(() => { const row=[...document.querySelectorAll('tr')].find(row=>row.textContent.includes('DRK-PURCHASED')); return Boolean(row && [...row.querySelectorAll('button')].some(button=>button.textContent.includes('تحویل انبار'))); })()`), true);
    await evaluate(client, `(() => { const row=[...document.querySelectorAll('tr')].find(row=>row.textContent.includes('DRK-PURCHASED')); const button=[...row.querySelectorAll('button')].find(button=>button.textContent.includes('تحویل انبار')); button.focus(); button.click(); })()`);
    await eventually(() => evaluate(client, `document.querySelector('[role="dialog"] input[name="lot_0"]') !== null`), "receipt Lot dialog");
    await eventually(() => evaluate(client, `document.querySelector('[role="dialog"]')?.contains(document.activeElement)`), "receipt dialog initial focus");
    assert.equal(await evaluate(client, `document.querySelector('#fixture-posts').textContent`), "0", "opening receipt must not submit anything");
    await client.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await client.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await eventually(() => evaluate(client, `document.querySelector('[role="dialog"]') === null`), "receipt dialog close");
    assert.equal(await evaluate(client, `document.activeElement?.textContent.includes('تحویل انبار')`), true);
    assert.equal(await evaluate(client, `document.querySelector('#fixture-posts').textContent`), "0");
    await evaluate(client, `([...document.querySelectorAll('.workspace-subnav button')].find(button=>button.textContent.includes('تاریخچه و آرشیو'))).click()`);
    await eventually(() => evaluate(client, `document.querySelector('.purchase-archive') !== null`), "purchase archive");
    assert.equal(await evaluate(client, `document.querySelector('.purchase-archive').textContent.includes('DRK-PURCHASED')`), false, "unreceived purchase must stay out of owner archive");
    assert.equal(await evaluate(client, `document.querySelector('.purchase-archive').textContent.includes('DRK-REJECTED')`), true);
  }
});
