import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer as createNetServer } from "node:net";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const profileParent = path.resolve(root,"output/purchase05-receipts/ui/audit-profiles");
const chromePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
async function reservePort() {
  const server = createNetServer();
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}
async function eventually(read, description, timeout = 12000) {
  const deadline = Date.now() + timeout;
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
    if(data.error)callback.reject(new Error(data.error.message));else callback.resolve(data.result);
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

test("owner sees purchases pending warehouse receipt; only receiver opens the receipt dialog", async t => {
  let chrome, client, profileDirectory;
  const vite = await createViteServer({ root, configFile: path.join(root,"tests/fixtures/operation-vite.config.mjs"), appType: "spa", logLevel: "error", cacheDir:path.join(root,"output/purchase05-receipts/ui/audit-cache-"+process.pid), css:{postcss:{plugins:[]}}, optimizeDeps:{noDiscovery:true,include:["react","react-dom","react-dom/client","react/jsx-runtime","react/jsx-dev-runtime"]}, server: { host: "127.0.0.1", port: 0, hmr:false, watch:{ignored:candidate=>{const resolved=path.resolve(candidate);return resolved===profileParent||resolved.startsWith(profileParent+path.sep);}} } });
  t.after(async () => {
    if (chrome?.exitCode === null) {
      const exited = new Promise(resolve => chrome.once("exit", resolve));
      const boundedWait = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
      if (client) await Promise.race([client.send("Browser.close").catch(() => {}), boundedWait(1000)]);
      if (chrome.exitCode === null) await Promise.race([exited, boundedWait(2000)]);
      if (chrome.exitCode === null) {chrome.kill();await Promise.race([exited, boundedWait(2000)]);}
    }
    client?.close();
    try {
      if (profileDirectory) {
        const resolved = path.resolve(profileDirectory);
        if (path.dirname(resolved) !== profileParent || !path.basename(resolved).startsWith("bpa-purchase-audit-")) throw Error("Unsafe profile cleanup path");
        // Antivirus browser-profile protection (ESET) can deny deleting a just-closed Chromium profile; that is cleanup, not a test result.
        await rm(resolved, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(error => { if (!["EPERM","EBUSY"].includes(error?.code)) throw error; console.warn("profile cleanup deferred: " + error.code); });
      }
    } finally {await vite.close();}
  });
  await vite.listen();
  const vitePort = vite.httpServer.address().port;
  await mkdir(profileParent,{recursive:true});
  profileDirectory = await mkdtemp(path.join(profileParent, "bpa-purchase-audit-"));
  const chromePort = await reservePort();
  chrome = spawn(chromePath, ["--headless=new", `--remote-debugging-port=${chromePort}`, `--user-data-dir=${profileDirectory}`,
    "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--window-size=1280,900",
    `http://127.0.0.1:${vitePort}/tests/fixtures/purchase-operations.html?scenario=audit-role`], { stdio: "ignore", windowsHide: true });
  let target;
  await eventually(async () => { try { target = (await (await fetch(`http://127.0.0.1:${chromePort}/json/list`)).json()).find(row => row.type === "page"); return Boolean(target); } catch { return false; } }, "Chrome target");
  client = connect(target.webSocketDebuggerUrl); await client.ready;
  await client.send("Runtime.enable");

  try {for (const width of [1280, 390]) {
    await client.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    await client.send("Page.navigate", {url:`http://127.0.0.1:${vitePort}/tests/fixtures/purchase-operations.html?scenario=audit-role`});
    await eventually(() => evaluate(client, `document.querySelector("tbody")?.textContent.includes("DRK-PURCHASED")`), "purchased request", 60000);
    await evaluate(client, `([...document.querySelectorAll("tr")].find(row=>row.textContent.includes("DRK-PURCHASED"))).scrollIntoView({block:"center"})`);
    assert.equal(await evaluate(client, `(() => { const row=[...document.querySelectorAll('tr')].find(row=>row.textContent.includes('DRK-PURCHASED')); return Boolean(row && [...row.querySelectorAll('button')].some(button=>button.textContent.includes('تحویل انبار'))); })()`), false, "audit owner does not acquire warehouse receipt permission");
    await evaluate(client, `(() => { const row=[...document.querySelectorAll('tr')].find(row=>row.textContent.includes('DRK-PURCHASED')); row.querySelector('button.small-action').click(); })()`);
    await eventually(() => evaluate(client, `document.querySelector('.detail-drawer') !== null`), "read-only purchase detail");
    assert.equal(await evaluate(client, `document.querySelector('#fixture-posts').textContent`), "0");
    await evaluate(client, `document.querySelector('.detail-drawer-head button').click()`);
    await eventually(() => evaluate(client, `document.querySelector('.detail-drawer') === null`), "detail close");
    await evaluate(client, `([...document.querySelectorAll('.workspace-subnav button')].find(button=>button.textContent.includes('تاریخچه و آرشیو'))).click()`);
    await eventually(() => evaluate(client, `document.querySelector('.purchase-archive') !== null`), "purchase archive");
    assert.equal(await evaluate(client, `document.querySelector('.purchase-archive').textContent.includes('DRK-PURCHASED')`), false, "unreceived purchase must stay out of owner archive");
    assert.equal(await evaluate(client, `document.querySelector('.purchase-archive').textContent.includes('DRK-REJECTED')`), true);
    await client.send("Page.navigate", {url: `http://127.0.0.1:${vitePort}/tests/fixtures/purchase-operations.html?scenario=receiver-role`});
    await eventually(() => evaluate(client, `document.querySelector('tbody')?.textContent.includes('DRK-PURCHASED')`), "receiver purchase", 60000);
    await evaluate(client, `(() => { const row=[...document.querySelectorAll('tr')].find(row=>row.textContent.includes('DRK-PURCHASED')); const button=[...row.querySelectorAll('button')].find(button=>button.textContent.includes('تحویل انبار')); button.focus(); button.click(); })()`);
    await eventually(() => evaluate(client, `document.querySelector('[role="dialog"] input[name="receiptLot_0"]') !== null`), "receiver receipt editor");
    await eventually(() => evaluate(client, `document.querySelector('[role="dialog"]')?.contains(document.activeElement)`), "receipt focus");
    assert.equal(await evaluate(client, `document.querySelector('#fixture-posts').textContent`), "0");
    await client.send("Input.dispatchKeyEvent", {type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
    await client.send("Input.dispatchKeyEvent", {type:"keyUp",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
    await eventually(() => evaluate(client, `document.querySelector('[role="dialog"]') === null`), "receipt close");
    assert.equal(await evaluate(client, `document.activeElement?.textContent.includes('تحویل انبار')`), true);
    // Return to the owner fixture for the next width, preserving role distinctions.

  }} catch(error) {console.error("PURCHASE AUDIT FAILURE",error?.stack||String(error));throw error;}
});
