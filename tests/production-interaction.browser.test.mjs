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

test("isolated production interaction correction scenarios", async (t) => {
  let chrome;
  let client;
  let profileDirectory;
  const vite = await createViteServer({
    root: repositoryRoot,
    configFile: false,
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
    server: { host: "127.0.0.1", port: 0, strictPort: false },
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
    if (profileDirectory) await rm(profileDirectory, { recursive: true, force: true });
    await vite.close();
  });
  await vite.listen();
  console.error("BROWSER_PHASE vite-ready");
  const viteAddress = vite.httpServer.address();
  assert.equal(typeof viteAddress, "object");
  const pageUrl = `http://127.0.0.1:${viteAddress.port}/tests/fixtures/production-interaction.html`;

  profileDirectory = await mkdtemp(path.join(tmpdir(), "bpa-production-correction-"));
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
  ], { stdio: "ignore" });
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

  const login = await eventually(() => evaluate(client, `(() => {
    const password = document.querySelector('input[type=password]');
    if (!password) return null;
    return {
      hasSixDigitHint: document.body.innerText.includes('۶ رقم'),
      placeholder: password.getAttribute('placeholder') || '',
    };
  })()`), "real Login component");
  assert.equal(login.hasSixDigitHint, false);
  assert.equal(login.placeholder, "");
  await evaluate(client, setValueExpression('input[autocomplete="username"]', "harness"));
  await evaluate(client, setValueExpression('input[autocomplete="current-password"]', "123456"));
  await evaluate(client, clickTextExpression("ورود به سامانه"));
  await eventually(() => evaluate(client, `document.querySelector('[data-testid="active-view"]')?.textContent === 'Dashboard'`), "fresh login Dashboard");
  await screenshot(client, "01-login-dashboard.png");
  console.error("BROWSER_PHASE login-complete");

  await evaluate(client, clickTextExpression("Open Forms View"));
  await eventually(() => evaluate(client, `document.querySelector('[data-testid="active-view"]')?.textContent === 'Forms View'`), "Forms navigation");
  await client.send("Page.reload", { ignoreCache: true });
  await eventually(() => evaluate(client, `document.querySelector('[data-testid="active-view"]')?.textContent === 'Forms View'`), "refresh-preserved Forms view");
  console.error("BROWSER_PHASE reload-complete");

  const selectOrder = async (orderId) => {
    await eventually(
      () => evaluate(client, `[...document.querySelectorAll('select')].some((select) => [...select.options].some((option) => option.value === ${JSON.stringify(orderId)}))`),
      `${orderId} order selector`,
    );
    await evaluate(client, `(() => {
      const node = [...document.querySelectorAll('select')].find((select) => [...select.options].some((option) => option.value === ${JSON.stringify(orderId)}));
      if (!node) throw new Error('order selector missing');
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(node, ${JSON.stringify(orderId)});
      node.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await eventually(() => evaluate(client, `[...document.querySelectorAll('select')].some((select) => select.value === ${JSON.stringify(orderId)})`), `${orderId} selection`);
  };

  const exerciseSharedRows = async () => {
    await evaluate(client, setValueExpression('input[type="search"]', "Operator One"));
    await evaluate(client, setValueExpression('select[name="operatorPersonnelId"]', "PER-001"));
    assert.equal(await evaluate(client, `document.querySelector('select[name="operatorPersonnelId"]').value`), "PER-001");
    assert.equal(await evaluate(client, `Boolean(document.querySelector('input[name="operatorPersonnelId"]'))`), false);
    await evaluate(client, clickTextExpression("افزودن ضایعات"));
    assert.equal(await evaluate(client, `document.querySelectorAll('.production-waste-row').length`), 1);
    await evaluate(client, clickTextExpression("افزودن بازرسی"));
    await evaluate(client, clickTextExpression("افزودن بازرسی"));
    await eventually(() => evaluate(client, `document.querySelectorAll('.production-inspection-card').length === 3`), "three inspections");
    for (const [index, time] of ["09:00", "11:00", "14:00"].entries()) {
      await evaluate(client, setValueExpression(`.production-inspection-card:nth-of-type(${index + 1}) input[type="time"]`, time));
    }
    return evaluate(client, `[...document.querySelectorAll('.production-inspection-card input[type="time"]')].map((node) => node.value).join(',')`);
  };

  await selectOrder("order-trocar");
  console.error("BROWSER_PHASE trocar-selected");
  assert.equal(await exerciseSharedRows(), "09:00,11:00,14:00");
  console.error("BROWSER_PHASE trocar-rows");
  await evaluate(client, setValueExpression("#workflow-total-count", "120"));
  await evaluate(client, setValueExpression("#inspection-cumulative-0", "30"));
  await evaluate(client, setValueExpression("#inspection-sample-0", "5"));
  await evaluate(client, setValueExpression("#inspection-healthy-0", "2"));
  await evaluate(client, setValueExpression("#inspection-rejected-0", "1"));
  assert.equal(await evaluate(client, `document.querySelector('.production-count-check').classList.contains('bad')`), true);
  await evaluate(client, setValueExpression("#inspection-healthy-0", "4"));
  assert.equal(await evaluate(client, `document.querySelector('.production-count-check').classList.contains('ok')`), true);
  assert.deepEqual(await evaluate(client, `({
    total: document.querySelector('#workflow-total-count').value,
    cumulative: document.querySelector('#inspection-cumulative-0').value,
    sample: document.querySelector('#inspection-sample-0').value,
  })`), { total: "120", cumulative: "30", sample: "5" });
  const official = await evaluate(client, `(() => {
    const rows = [...document.querySelectorAll('.production-criterion-row')];
    const required = rows.map((row) => row.querySelector('input[type=number], select')).filter(Boolean);
    return {
      template: document.querySelector('.production-criteria-results > b')?.textContent || '',
      rows: rows.length,
      allRequired: required.every((node) => node.required),
      emptyRequiredInvalid: required.every((node) => !node.checkValidity()),
    };
  })()`);
  assert.deepEqual(official, {
    template: "Official Trocar In-Process",
    rows: 6,
    allRequired: true,
    emptyRequiredInvalid: true,
  });
  await screenshot(client, "02-trocar-official-criteria.png");

  await selectOrder("order-stapler");
  console.error("BROWSER_PHASE stapler-selected");
  assert.equal(await exerciseSharedRows(), "09:00,11:00,14:00");
  assert.match(await evaluate(client, `document.querySelector('.production-criteria-results')?.textContent || ''`), /Official Stapler In-Process/);

  await selectOrder("order-clips");
  console.error("BROWSER_PHASE clips-selected");
  assert.equal(await exerciseSharedRows(), "09:00,11:00,14:00");
  const gap = await evaluate(client, `({
    message: document.querySelector('.production-qc-gap')?.textContent || '',
    criterionRows: document.querySelectorAll('.production-criterion-row').length,
  })`);
  assert.match(gap.message, /BUSINESS-DATA-GAP \/ معیار رسمی موجود نیست/);
  assert.equal(gap.criterionRows, 0);
  await screenshot(client, "03-polymer-clips-business-data-gap.png");

  const historical = await evaluate(client, `({
    loaded: document.body.innerText.includes('ORDER-HIST'),
    visibleHistoricalRows: [...document.querySelectorAll('.workflow-history tbody tr')].filter((row) => row.textContent.includes('ORDER-HIST')).length,
  })`);
  assert.deepEqual(historical, { loaded: true, visibleHistoricalRows: 1 });
  console.error("BROWSER_PHASE historical-complete");
  await screenshot(client, "04-historical-record-no-children.png");

  if (evidenceDirectory) {
    await writeFile(path.join(evidenceDirectory, "browser-results.json"), JSON.stringify({
      verdict: "PASS",
      login: { noSixDigitHint: true, freshDashboard: true, refreshPreservedForms: true },
      families: {
        Trocar: { personnelSelect: true, waste: true, inspections: ["09:00", "11:00", "14:00"], officialCriteria: true },
        Stapler: { personnelSelect: true, waste: true, inspections: ["09:00", "11:00", "14:00"], officialCriteria: true },
        "Polymer Clips": { personnelSelect: true, waste: true, inspections: ["09:00", "11:00", "14:00"], businessDataGap: true, inventedCriteria: false },
      },
      totalIndependentFromSample: true,
      healthyRejectedValidation: true,
      historicalRecordWithoutChildrenLoaded: true,
      syntheticBackfillCreated: false,
    }, null, 2), "utf8");
  }
});
