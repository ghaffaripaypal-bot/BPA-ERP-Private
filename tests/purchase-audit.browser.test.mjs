import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
async function eventually(read, description, timeout = 12000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await read()) return;
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  throw Error(`Timed out waiting for ${description}`);
}
async function evaluate(client, expression) {
  const result = await client.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || "Browser evaluation failed");
  return result.result.value;
}

test("owner sees purchases pending warehouse receipt; only receiver opens the receipt dialog", async t => {
  const vite = await createViteServer({ root, configFile: path.join(root,"tests/fixtures/operation-vite.config.mjs"), appType: "spa", logLevel: "error", cacheDir:path.join(root,"output/purchase05-receipts/ui/audit-cache-"+process.pid), css:{postcss:{plugins:[]}}, optimizeDeps:{noDiscovery:true,include:["react","react-dom","react-dom/client","react/jsx-runtime","react/jsx-dev-runtime"]}, server: { host: "127.0.0.1", port: 0, hmr:false, watch:null } });
  t.after(() => vite.close());
  await vite.listen();
  const vitePort = vite.httpServer.address().port;
  const { chromium } = await import(process.env.BPA_PLAYWRIGHT_MODULE || "playwright");
  const browser = await chromium.launch({ headless: true, channel: process.env.BPA_BROWSER_CHANNEL || "chrome" });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const client = await context.newCDPSession(page);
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
