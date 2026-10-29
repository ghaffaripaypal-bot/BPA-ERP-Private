import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const chromePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const evidenceDirectory = process.env.BPA_BROWSER_EVIDENCE_DIR || "";

async function reservePort() {
  const server = createNetServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return typeof address === "object" && address ? address.port : 0;
}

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

function connectToPage(webSocketDebuggerUrl) {
  const socket = new WebSocket(webSocketDebuggerUrl);
  const pending = new Map();
  let sequence = 0;
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (!message.id || !pending.has(message.id)) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
  });
  return {
    ready: new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", reject, { once: true });
    }),
    send(method, params = {}) {
      const id = ++sequence;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
    close() {
      if (socket.readyState === WebSocket.CLOSED) return Promise.resolve();
      const closed = new Promise((resolve, reject) => {
        socket.addEventListener("close", resolve, { once: true });
        socket.addEventListener("error", reject, { once: true });
      });
      if (socket.readyState !== WebSocket.CLOSING) socket.close();
      return closed;
    },
  };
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

test("module helper controls add, remove, select and submit on desktop and mobile", async (t) => {
  let chrome;
  let client;
  let profileDirectory;
  const vite = await createViteServer({
    root: repositoryRoot,
    configFile: false,
    cacheDir: path.join(repositoryRoot, "output/browser-remediation-cache/module-helper"),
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
    if (client) await client.close();
    if (chrome?.exitCode === null) {
      const exited = new Promise((resolve, reject) => {
        chrome.once("exit", resolve);
        chrome.once("error", reject);
      });
      if (!chrome.kill()) throw new Error("Failed to terminate headless Chrome");
      await exited;
    }
    if (profileDirectory) {
      const resolved = path.resolve(profileDirectory);
      if (path.dirname(resolved) !== path.resolve(tmpdir()) || !path.basename(resolved).startsWith("bpa-module-helper-")) throw new Error("Unsafe temporary profile path");
      await rm(resolved, { recursive: true, force: true });
    }
    await vite.close();
  });
  await vite.listen();
  await vite.warmupRequest("/tests/fixtures/module-regression-harness.tsx");
  await vite.waitForRequestsIdle();
  console.error("BROWSER_PHASE vite-ready");
  const viteAddress = vite.httpServer.address();
  assert.equal(typeof viteAddress, "object");
  const pageUrl = `http://127.0.0.1:${viteAddress.port}/tests/fixtures/module-regression.html`;

  profileDirectory = await mkdtemp(path.join(tmpdir(), "bpa-module-helper-"));
  const debuggingPort = await reservePort();
  chrome = spawn(chromePath, [
    "--headless=new",
    `--remote-debugging-port=${debuggingPort}`,
    `--user-data-dir=${profileDirectory}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--window-size=1440,1100",
    pageUrl,
  ], { stdio: "ignore", windowsHide: true });
  const target = await eventually(async () => {
    try {
      const response = await fetch(`http://127.0.0.1:${debuggingPort}/json/list`);
      const targets = await response.json();
      return targets.find((entry) => entry.type === "page");
    } catch {
      return null;
    }
  }, "headless Chrome page target");
  console.error("BROWSER_PHASE chrome-target");
  client = connectToPage(target.webSocketDebuggerUrl);
  await client.ready;
  await client.send("Runtime.enable");
  await client.send("Page.enable");

  for (const width of [1440, 390]) {
    await client.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    await eventually(() => evaluate(client, `document.querySelector('[data-personnel-picker="پرسنل"] button:not(:disabled)') !== null`), "personnel options");
    await evaluate(client, setValueExpression('.module-form select:has(option[value="هموکلیپس Large"])', "هموکلیپس Large"));
    await evaluate(client, `document.querySelector('[data-personnel-picker="پرسنل"] .personnel-picker-trigger').click()`);
    await eventually(() => evaluate(client, `document.querySelector('[data-personnel-id="PERSON-1"]') !== null`), "primary picker open");
    await evaluate(client, setValueExpression('[data-personnel-picker="پرسنل"] input[type="search"]', "TEST-1"));
    assert.equal(await evaluate(client, `document.querySelector('[data-personnel-id="PERSON-2"]') === null`), true);
    await evaluate(client, `document.querySelector('[data-personnel-id="PERSON-1"]').click()`);
    assert.equal(await evaluate(client, `(() => { const h=document.querySelector('.module-helpers'); const time=document.querySelector('input[name="startTime"]'); return Boolean(h.compareDocumentPosition(time) & Node.DOCUMENT_POSITION_FOLLOWING); })()`), true);
    assert.match(await evaluate(client, `document.querySelector('[data-personnel-picker="پرسنل"] .personnel-picker-trigger').innerText`), /اپراتور آزمایشی/);
    await evaluate(client, setValueExpression('select[aria-label="ساعت شروع کار"]', "08"));
    await evaluate(client, setValueExpression('select[aria-label="ساعت پایان کار"]', "09"));
    await evaluate(client, setValueExpression('#module-total-count', "10"));
    await evaluate(client, setValueExpression('#module-healthy-count', "10"));
    await evaluate(client, clickTextExpression("افزودن نفر کمکی"));
    await eventually(() => evaluate(client, `document.querySelectorAll('.module-helper-card').length === 1`), "helper row added");
    await evaluate(client, `document.querySelector('.module-helper-card .personnel-picker-trigger').click()`);
    assert.equal(await evaluate(client, `document.querySelector('.module-helper-card [data-personnel-id="PERSON-1"]').disabled`), true);
    await evaluate(client, `document.querySelector('.module-helper-card [data-personnel-id="PERSON-2"]').click()`);
    await eventually(() => evaluate(client, `document.querySelector('.module-helper-card .personnel-picker-trigger')?.textContent.includes('نفر کمکی آزمایشی')`), "first helper selected");
    await evaluate(client, setValueExpression('.module-helper-card select[aria-label="ساعت شروع کمک"]', "08"));
    await evaluate(client, setValueExpression('.module-helper-card select[aria-label="دقیقه شروع کمک"]', "30"));

    await evaluate(client, clickTextExpression("افزودن نفر کمکی"));
    await eventually(() => evaluate(client, `document.querySelectorAll('.module-helper-card').length === 2`), "second helper row");
    await evaluate(client, `document.querySelectorAll('.module-helper-card .personnel-picker-trigger')[1].click()`);
    await eventually(() => evaluate(client, `document.querySelectorAll('.module-helper-card')[1].querySelector('[data-personnel-id="PERSON-2"]')?.disabled === true`), "duplicate helper unavailable");
    await evaluate(client, `document.querySelectorAll('.module-helper-card .row-delete')[1].click()`);
    await eventually(() => evaluate(client, `document.querySelectorAll('.module-helper-card').length === 1`), "helper row removed");
    assert.equal(await evaluate(client, `document.querySelector('.module-helper-card').innerText.includes('۳۰ دقیقه')`), true);
    await evaluate(client, `document.querySelector('.module-helpers').scrollIntoView({block:'start'})`);
    const overflow = await evaluate(client, `(() => { const box=document.querySelector('.module-helper-card').getBoundingClientRect(); return [...document.querySelectorAll('.module-helper-card input,.module-helper-card select,.module-helper-card button')].some(node=>{const r=node.getBoundingClientRect();return r.width>0 && (r.right>box.right+1||r.left<box.left-1);}); })()`);
    assert.equal(overflow, false);
    await screenshot(client, `module-helper-${width}.png`);
    await evaluate(client, clickTextExpression("ذخیره پیش‌نویس"));
    await eventually(() => evaluate(client, `document.querySelector('.module-draft-actions')?.textContent.includes('حذف پیش‌نویس')`), "draft actions");
    assert.equal(await evaluate(client, `JSON.parse(localStorage.getItem('bpa-module-draft-TEST')).total`), 10);
    await evaluate(client, setValueExpression('#module-total-count', "11"));
    await evaluate(client, clickTextExpression("بازیابی پیش‌نویس"));
    await eventually(() => evaluate(client, `document.querySelector('#module-total-count')?.value === '10'`), "draft restored");
    await evaluate(client, clickTextExpression("حذف پیش‌نویس"));
    await eventually(() => evaluate(client, `document.querySelector('.action-dialog [type="submit"]')?.textContent.includes('حذف پیش‌نویس')`), "draft deletion confirmation");
    assert.equal(await evaluate(client, `document.querySelector('.module-layout').inert`), true, "module form must be inert behind confirmation");
    await evaluate(client, `document.querySelector('.action-dialog [type="submit"]').click()`);
    await eventually(() => evaluate(client, `!document.querySelector('.module-draft-actions')`), "draft actions removed");
    assert.equal(await evaluate(client, `document.querySelector('.module-layout').inert`), false, "module form must resume after confirmation");
    assert.equal(await evaluate(client, `localStorage.getItem('bpa-module-draft-TEST')`), null);
    await evaluate(client, clickTextExpression("ثبت نهایی فرم"));
    await eventually(() => evaluate(client, `JSON.parse(sessionStorage.getItem('module-regression-records')||'[]').some(row=>row.helpers?.length===1)`), "helper submitted with production");
    const record = await evaluate(client, `JSON.parse(sessionStorage.getItem('module-regression-records'))[0]`);
    assert.equal(record.operatorPersonnelId, "PERSON-1");
    assert.equal(record.helpers[0].personnelId, "PERSON-2");
    assert.equal(record.helpers[0].startTime, "08:30");
    assert.equal(record.totalCount, 10);
    // Use a fresh local page for the second viewport, keeping all real sessions untouched.
    if (width === 1440) {
      await evaluate(client, `sessionStorage.removeItem('module-regression-records')`);
      await reloadFixture(client);
      await eventually(() => evaluate(client, `document.querySelectorAll('.module-helper-card').length === 0 && document.querySelector('[data-personnel-picker="پرسنل"] .personnel-picker-trigger')?.innerText.includes('انتخاب پرسنل')`), "fresh module form");
    }
  }
  // U11: the observation-only module table must remain a readable card at
  // phone and small-tablet widths, including long labels and nested details.
  await evaluate(client, `sessionStorage.removeItem('module-regression-records')`);
  await reloadFixture(client);
  await eventually(() => evaluate(client, `document.querySelector('button')?.textContent.includes('حالت مشاهده مدیر')`), "fresh read-only fixture");
  await evaluate(client, clickTextExpression("حالت مشاهده مدیر"));
  for (const width of [390, 760]) {
    await client.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    await eventually(() => evaluate(client, `document.querySelector('.table-wrap .mobile-card-table tbody tr')?.textContent.includes('نفر کمکی آزمایشی دوم')`), "read-only module card");
    const card = await evaluate(client, `(() => {
      const table = document.querySelector('.table-wrap .mobile-card-table');
      const row = table?.querySelector('tbody tr');
      const cells = [...(row?.querySelectorAll('td') || [])];
      const wrapper = table?.parentElement;
      return { width: innerWidth, documentWidth: document.documentElement.scrollWidth,
        tableWidth: table?.getBoundingClientRect().width, wrapperWidth: wrapper?.getBoundingClientRect().width,
        cardMode: getComputedStyle(row).display === 'block',
        labels: cells.map(cell => getComputedStyle(cell,'::before').content),
        helpers: row?.textContent.includes('نفر کمکی آزمایشی اول') && row?.textContent.includes('نفر کمکی آزمایشی دوم'),
        nested: row?.textContent.includes('مشاهده جزئیات') };
    })()`);
    assert.ok(card.documentWidth <= width + 1, `U11 document overflow at ${width}: ${JSON.stringify(card)}`);
    assert.ok(card.tableWidth <= card.wrapperWidth + 1, `U11 table overflow at ${width}: ${JSON.stringify(card)}`);
    assert.equal(card.cardMode, true, `U11 card layout at ${width}`);
    assert.equal(card.helpers, true);
    assert.equal(card.nested, true);
    assert.ok(card.labels.every(label => label !== 'none' && label !== '""'), `U11 labels at ${width}: ${JSON.stringify(card)}`);
    await evaluate(client, `(() => { const details=document.querySelector('.table-wrap .mobile-card-table tbody tr details'); if (!details.open) details.querySelector('summary').click(); return details.open; })()`);
    const details = await evaluate(client, `(() => {
      const row=document.querySelector('.table-wrap .mobile-card-table tbody tr');
      const bounds=row.getBoundingClientRect();
      const notes=[...row.querySelectorAll('details p')];
      const detail= row.querySelector('details');
      const cell=detail.closest('td');
      return { notes:notes.map(note=>note.textContent.trim()), outside:notes.some(note=>{const r=note.getBoundingClientRect();return r.left<bounds.left-1||r.right>bounds.right+1;}),
        fullWidth:detail.getBoundingClientRect().width >= cell.getBoundingClientRect().width - 1 };
    })()`);
    assert.ok(details.notes.some(note => note.includes('جزئیات ضایعات قابل خواندن')), `U11 waste detail at ${width}`);
    assert.ok(details.notes.some(note => note.includes('مرجوعی مرحله قبل')), `U11 return detail at ${width}`);
    assert.equal(details.outside, false, `U11 nested detail overflow at ${width}`);
    assert.equal(details.fullWidth, true, `U11 full-width details at ${width}`);
    await screenshot(client, `module-readonly-${width}.png`);
  }
});
