import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const evidenceDirectory = process.env.BPA_BROWSER_EVIDENCE_DIR || "";

async function eventually(read, description, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  let lastValue;
  while (Date.now() < deadline) {
    lastValue = await read();
    if (lastValue) return lastValue;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error(`Timed out waiting for ${description}; last value: ${String(lastValue)}`);
}

async function evaluate(client, expression) {
  const result = await client.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description || "Browser evaluation failed");
  }
  return result.result.value;
}

async function reloadFixture(client) {
  const previousOrigin = await evaluate(client, "performance.timeOrigin");
  await client.send("Page.reload", { ignoreCache: true });
  await eventually(() => evaluate(client, `performance.timeOrigin !== ${previousOrigin} && document.readyState === "complete"`), "new fixture document after reload");
}

async function screenshot(client, name) {
  if (!evidenceDirectory) return;
  await mkdir(evidenceDirectory, { recursive: true });
  const result = await client.send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
  });
  await writeFile(path.join(evidenceDirectory, name), Buffer.from(result.data, "base64"));
}

const setValueExpression = (selector, value) => `(() => {
  const node = document.querySelector(${JSON.stringify(selector)});
  if (!node) throw new Error('missing control: ' + ${JSON.stringify(selector)});
  const prototype = node instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value').set.call(node, ${JSON.stringify(value)});
  node.dispatchEvent(new Event(node instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  return true;
})()`;

const clickTextExpression = (text) => `(() => {
  const node = [...document.querySelectorAll('button')].find((button) => button.textContent.includes(${JSON.stringify(text)}));
  if (!node) throw new Error('missing button: ' + ${JSON.stringify(text)});
  node.click();
  return true;
})()`;

async function pointerClick(client, selector) {
  const point = await evaluate(client, `(() => { const el=document.querySelector(${JSON.stringify(selector)}); if(!el) throw new Error('Missing click target'); el.scrollIntoView({block:'center'}); const r=el.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`);
  await client.send("Input.dispatchMouseEvent", {type:"mousePressed",button:"left",clickCount:1,...point});
  await client.send("Input.dispatchMouseEvent", {type:"mouseReleased",button:"left",clickCount:1,...point});
}

test("cleanroom requester selects parts without quantities; keeper supplies actual quantities on desktop and mobile", async (t) => {
  let browser;
  let context;
  let client;
  const vite = await createViteServer({
    root: repositoryRoot,
    configFile: false,
    cacheDir: path.join(repositoryRoot, "output/browser-remediation-cache/cleanroom-delivery"),
    css: { postcss: { plugins: [] } },
    optimizeDeps: { noDiscovery: true, include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime", "qrcode", "xlsx-js-style", "xlsx"] },
    appType: "spa",
    logLevel: "error",
    plugins: [{
      name: "expose-production-harness-components",
      enforce: "pre",
      transform(source, id) {
        if (!id.replaceAll("\\", "/").endsWith("/app/page.tsx")) return null;
        return ["Login", "FormsView"].reduce(
          (result, name) => result.includes(`export function ${name}(`)
            ? result
            : result.replace(`function ${name}(`, `export function ${name}(`),
          source,
        );
      },
    }],
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null, strictPort: false },
  });
  t.after(async () => {
    try {
      await context?.close();
    } finally {
      try { await browser?.close(); }
      finally { await vite.close(); }
    }
  });
  await vite.listen();
  await vite.warmupRequest("/tests/fixtures/module-regression-harness.tsx");
  await vite.waitForRequestsIdle();
  console.error("BROWSER_PHASE vite-ready");
  const viteAddress = vite.httpServer.address();
  assert.equal(typeof viteAddress, "object");
  const pageUrl = `http://127.0.0.1:${viteAddress.port}/tests/fixtures/module-regression.html`;

  const { chromium } = await import(process.env.BPA_PLAYWRIGHT_MODULE || "playwright");
  browser = await chromium.launch({ channel: "chrome", headless: true, timeout: 15_000 });
  context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
  const page = await context.newPage();
  client = await context.newCDPSession(page);
  await page.goto(pageUrl, { waitUntil: "load", timeout: 15_000 });
  console.error("BROWSER_PHASE chrome-target");
  await client.send("Runtime.enable");
  await client.send("Page.enable");

  for (const width of [1440, 390]) {
    await client.send("Emulation.setDeviceMetricsOverride", { width, height:900,deviceScaleFactor:1,mobile:width<600 });
    await eventually(() => evaluate(client, `document.querySelector('.module-form') !== null`), "fixture ready");
    await evaluate(client, clickTextExpression("تست درخواست کلین‌روم"));
    await eventually(() => evaluate(client, `document.querySelector('.cleanroom-requests-view') !== null`), "cleanroom view ready");
    for (const role of ["نقش یزدان","نقش عزیزی"]) {
      await evaluate(client, clickTextExpression(role));
      await eventually(() => evaluate(client, `document.querySelector('.cleanroom-request-row select') !== null`), "cleanroom requester form ready");
      assert.equal(await evaluate(client, `document.querySelectorAll('.cleanroom-request-rows input[type="number"]').length`),0);
      await evaluate(client, setValueExpression('.cleanroom-request-row select', 'I-1'));
      await evaluate(client, clickTextExpression("افزودن ردیف قطعه"));
      await evaluate(client, setValueExpression('.cleanroom-request-row:last-child select', 'I-2'));
      await evaluate(client, clickTextExpression("ارسال درخواست به کلین‌روم"));
      await eventually(() => evaluate(client, `document.querySelectorAll('.cleanroom-request-row').length === 1`), "request sent");
      const sent=await evaluate(client, `JSON.parse(sessionStorage.getItem('cleanroom-regression-payload'))`);
      assert.equal(sent.lines.length,2);
      assert.ok(sent.lines.every(line=>!('requestedQty' in line)));
      assert.equal(await evaluate(client, `document.querySelector('input[aria-label^="تعداد واقعی تحویل"]') === null`),true);
    }
    await screenshot(client, `cleanroom-requester-${width}.png`);
    await evaluate(client, clickTextExpression("نقش انبار"));
    assert.equal(await evaluate(client, `document.querySelector('.cleanroom-request-rows') === null`),true);
    await pointerClick(client, '.cleanroom-request-card summary');
    assert.equal(await evaluate(client, `[...document.querySelectorAll('button')].find(b=>b.textContent.includes('ثبت تحویل به مونتاژ')).disabled`),true);
    await evaluate(client, setValueExpression('select[aria-label="قلم تحویلی چسب"]', 'I-1'));
    await evaluate(client, setValueExpression('input[aria-label^="تعداد واقعی تحویل"]', '7'));
    await screenshot(client, `cleanroom-keeper-${width}.png`);
    await evaluate(client, clickTextExpression("ثبت تحویل به مونتاژ"));
    await eventually(() => evaluate(client, `JSON.parse(sessionStorage.getItem('cleanroom-regression-payload')).action === 'deliver'`), "delivery sent");
    const sent=await evaluate(client, `JSON.parse(sessionStorage.getItem('cleanroom-regression-payload'))`);
    assert.equal(sent.fulfillments[0].quantity,7);
    assert.equal(sent.fulfillments[0].inventoryItemId,'I-1');
    await evaluate(client, clickTextExpression("شبیه‌سازی بارگیری کارپوشه"));
    assert.match(await evaluate(client, `document.querySelector('p[role="status"]')?.textContent || ''`), /در حال دریافت درخواست‌های کلین‌روم/);
    await evaluate(client, clickTextExpression("شبیه‌سازی خطای کارپوشه"));
    assert.match(await evaluate(client, `document.querySelector('p[role="status"]')?.textContent || ''`), /فهرست فعلی قابل اتکا نیست/);
    assert.equal(await evaluate(client, `document.querySelector('p[role="status"]')?.textContent.includes('پیدا نشد')`), false);
    await evaluate(client, clickTextExpression("بازگشت دادهٔ کارپوشه"));
    if(width===1440) {
      await reloadFixture(client);
    }
  }
});
