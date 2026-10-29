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

test("isolated production interaction correction scenarios", async (t) => {
  let chrome;
  let client;
  let profileDirectory;
  const vite = await createViteServer({
    root: repositoryRoot,
    configFile: false,
    cacheDir: path.join(repositoryRoot, "output/browser-remediation-cache/production-interaction"),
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
    if (profileDirectory) await rm(profileDirectory, { recursive: true, force: true });
    await vite.close();
  });
  await vite.listen();
  await vite.warmupRequest("/tests/fixtures/production-interaction-harness.tsx");
  await vite.waitForRequestsIdle();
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
  await reloadFixture(client);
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

  const exerciseCurrentOutputForm = async (productName) => {
    const state = await evaluate(client, `(() => ({
      productDetails: document.body.innerText.includes("مشخصات محصول: " + ${JSON.stringify(productName)}),
      counter: Boolean(document.querySelector('input[name="counter"]')),
      lot: Boolean(document.querySelector('input[name="outputLotNumber"]')),
      output: [...document.querySelectorAll("label")].some(label => label.textContent.includes("مسیر تحویل") && label.querySelector("input:disabled")?.value.length > 0),
      moduleNotice: document.body.innerText.includes('اپراتور و ضایعات در آمار ماژول ثبت می‌شوند'),
    }))()`);
    assert.deepEqual(state, { productDetails: true, counter: true, lot: true, output: true, moduleNotice: true });
  };

  await selectOrder("order-trocar");
  console.error("BROWSER_PHASE trocar-selected");
  await exerciseCurrentOutputForm("Trocar 10D");
  await screenshot(client, "02-trocar-output-form.png");

  await selectOrder("order-stapler");
  console.error("BROWSER_PHASE stapler-selected");
  await exerciseCurrentOutputForm("Stapler 60");

  await selectOrder("order-clips");
  console.error("BROWSER_PHASE clips-selected");
  await exerciseCurrentOutputForm("Polymer Clips M");
  await screenshot(client, "03-polymer-clips-output-form.png");

  await evaluate(client, `[...document.querySelectorAll("[role=tab]")].find(button=>button.textContent.includes("سوابق ثبت‌ها")).click()`);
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
        Trocar: { productDetails: true, counter: true, outputLot: true, moduleNotice: true },
        Stapler: { productDetails: true, counter: true, outputLot: true, moduleNotice: true },
        "Polymer Clips": { productDetails: true, counter: true, outputLot: true, moduleNotice: true },
      },
      outputFormKeepsQcAndModuleResponsibilitiesSeparate: true,
      historicalRecordWithoutChildrenLoaded: true,
      syntheticBackfillCreated: false,
    }, null, 2), "utf8");
  }
});
