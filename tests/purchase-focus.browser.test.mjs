import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const chromePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

async function reservePort() {
  const server = createNetServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

async function eventually(read, description, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  let lastValue;
  while (Date.now() < deadline) {
    lastValue = await read();
    if (lastValue) return lastValue;
    await new Promise((resolve) => setTimeout(resolve, 25));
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
      socket.close();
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

test("purchase focus and multi-plan/multi-order contexts require explicit interaction", async (t) => {
  const vite = await createViteServer({
    root: repositoryRoot,
    logLevel: "error",
    plugins: [
      {
        name: "expose-purchase-view-for-browser-regression",
        enforce: "pre",
        transform(source, id) {
          if (!id.replaceAll("\\", "/").endsWith("/app/page.tsx")) return null;
          return ["PurchaseView", "ProductionOrdersView", "ProductionDossierView"]
            .reduce(
              (result, name) =>
                result.replace(`function ${name}(`, `export function ${name}(`),
              source,
            ).replace('const ProductionDossierView = lazy(', 'export const ProductionDossierView = lazy(');
        },
      },
    ],
    server: { host: "127.0.0.1", port: 0, strictPort: false },
  });
  await vite.listen();
  t.after(async () => vite.close());

  const viteAddress = vite.httpServer.address();
  assert.equal(typeof viteAddress, "object");
  const pageUrl = `http://127.0.0.1:${viteAddress.port}/tests/fixtures/purchase-focus.html`;
  const htmlPlugin = {
    name: "purchase-focus-test-html",
  };
  void htmlPlugin;

  const profileDirectory = await mkdtemp(path.join(tmpdir(), "bpa-purchase-focus-"));
  const debuggingPort = await reservePort();
  const chrome = spawn(
    chromePath,
    [
      "--headless=new",
      `--remote-debugging-port=${debuggingPort}`,
      `--user-data-dir=${profileDirectory}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      pageUrl,
    ],
    { stdio: "ignore" },
  );
  t.after(async () => {
    chrome.kill();
    await new Promise((resolve) => {
      if (chrome.exitCode !== null) resolve();
      else chrome.once("exit", resolve);
    });
    for (let attempt = 0; attempt < 10; attempt += 1) {
      try {
        await rm(profileDirectory, { recursive: true, force: true });
        break;
      } catch (error) {
        if (attempt === 9) throw error;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }
  });

  const target = await eventually(async () => {
    try {
      const response = await fetch(`http://127.0.0.1:${debuggingPort}/json/list`);
      const targets = await response.json();
      return targets.find((entry) => entry.type === "page");
    } catch {
      return null;
    }
  }, "headless Chrome page target");
  const client = connectToPage(target.webSocketDebuggerUrl);
  await client.ready;
  t.after(() => client.close());

  await client.send("Runtime.enable");
  await eventually(
    () => evaluate(client, "document.readyState === 'complete' && Boolean(document.querySelector('button.primary'))"),
    "rendered PurchaseView",
  );
  await evaluate(
    client,
    `globalThis.__purchaseScrollCalls = 0;
     Element.prototype.scrollIntoView = function () {
       globalThis.__purchaseScrollCalls += 1;
     };`,
  );

  const clickNewRequest = `(() => {
    const button = [...document.querySelectorAll('button')]
      .find((node) => node.textContent.includes('درخواست خرید جدید'));
    if (!button) throw new Error('new purchase request button not found');
    button.click();
    return true;
  })()`;
  await evaluate(client, clickNewRequest);
  const opened = await eventually(
    () =>
      evaluate(
        client,
        `(() => {
          const form = document.getElementById('purchase-new-request');
          if (!form || globalThis.__purchaseScrollCalls < 1) return null;
          const active = document.activeElement;
          return {
            formVisible: Boolean(form.offsetWidth || form.offsetHeight || form.getClientRects().length),
            scrollCalls: globalThis.__purchaseScrollCalls,
            activeTag: active?.tagName || '',activeText:active?.childNodes?.[0]?.textContent?.trim()||'',activeInReview:Boolean(active?.closest('.form-review')),activeHtml:active?.outerHTML?.slice(0,500),firstHtml:[...form.querySelectorAll('input,select,textarea,button')].find(node=>!node.matches(':disabled')&&node.getClientRects().length>0)?.outerHTML?.slice(0,500),
            activeInside: form.contains(active),
            activeVisible: Boolean(active?.getClientRects().length),
            activeIsFirst: active === [...form.querySelectorAll('input,select,textarea,button')].find(node=>!node.matches(':disabled')&&node.getClientRects().length>0),
            activeDisabled: Boolean(active?.disabled),
          };
        })()`,
      ),
    "post-commit purchase form scroll",
  );
  console.log('FOCUS_OPENED',JSON.stringify(opened));
  assert.equal(opened.formVisible, true, "the new-request form is visibly mounted");
  assert.equal(opened.activeDisabled, false, "focus never targets a disabled control");
  assert.equal(
    opened.activeTag,
    "BUTTON",
    "post-commit focus targets the first visible enabled form control",
  );

  await evaluate(client, clickNewRequest);
  const repeated = await eventually(
    () =>
      evaluate(
        client,
        `globalThis.__purchaseScrollCalls >= 2 && ({
          scrollCalls: globalThis.__purchaseScrollCalls,
          activeTag: document.activeElement?.tagName || '',
          activeText: document.activeElement?.childNodes?.[0]?.textContent?.trim()||'',
          activeInReview: Boolean(document.activeElement?.closest('.form-review')),
          activeInside: document.getElementById('purchase-new-request').contains(document.activeElement),
          activeVisible: Boolean(document.activeElement?.getClientRects().length),
          activeDisabled: Boolean(document.activeElement?.disabled),
          activeIsFirst: document.activeElement === [...document.querySelectorAll('#purchase-new-request input,#purchase-new-request select,#purchase-new-request textarea,#purchase-new-request button')].find(node=>!node.matches(':disabled')&&node.getClientRects().length>0),
        })`,
      ),
    "already-open repeated click scroll and focus",
  );
  assert.equal(repeated.activeTag, "BUTTON");

  await evaluate(
    client,
    `(() => {
      const form = document.getElementById('purchase-new-request');
      const cancel = [...form.querySelectorAll('button')]
        .find((node) => node.textContent.includes('انصراف'));
      cancel.click();
      return true;
    })()`,
  );
  await eventually(
    () => evaluate(client, "!document.getElementById('purchase-new-request')"),
    "purchase form close",
  );
  await evaluate(client, clickNewRequest);
  const reopened = await eventually(
    () =>
      evaluate(
        client,
        `globalThis.__purchaseScrollCalls >= 3 && ({
          mounted: Boolean(document.getElementById('purchase-new-request')),
          activeTag: document.activeElement?.tagName || '',
          activeText: document.activeElement?.childNodes?.[0]?.textContent?.trim()||'',
          activeInReview: Boolean(document.activeElement?.closest('.form-review')),
          activeInside: document.getElementById('purchase-new-request').contains(document.activeElement),
          activeVisible: Boolean(document.activeElement?.getClientRects().length),
          activeDisabled: Boolean(document.activeElement?.disabled),
          activeIsFirst: document.activeElement === [...document.querySelectorAll('#purchase-new-request input,#purchase-new-request select,#purchase-new-request textarea,#purchase-new-request button')].find(node=>!node.matches(':disabled')&&node.getClientRects().length>0),
        })`,
      ),
    "reopened purchase form scroll and focus",
  );
  assert.equal(reopened.mounted, true);
  assert.equal(reopened.activeTag, "BUTTON");
  for(const state of [opened,repeated,reopened]){assert.equal(state.activeInside,true);assert.equal(state.activeVisible,true);assert.equal(state.activeDisabled,false);assert.equal(state.activeIsFirst,true);assert.equal(state.activeInReview,true);assert.equal(state.activeText,'ردیف ۱: نام و واحد کالا را وارد کنید یا کالای پایه را انتخاب کنید.');}

  const operationalUrl = `http://127.0.0.1:${viteAddress.port}/tests/fixtures/operational-selection.html`;
  await client.send("Page.navigate", { url: operationalUrl });
  const initialSelections = await eventually(
    () =>
      evaluate(
        client,
        `(() => {
          const workSelect = document.querySelector('#work-orders-harness .production-plan-form select');
          const dossierSelect = [...document.querySelectorAll('#dossier-harness select')]
            .find((select) => select.options[0]?.textContent.includes('انتخاب دستور تولید'));
          if (!workSelect || !dossierSelect) return null;
          const submit = document.querySelector('#work-orders-harness .production-plan-form button.primary');
          return {
            workValue: workSelect.value,
            workOptions: workSelect.options.length,
            workSubmitDisabled: Boolean(submit?.disabled),
            dossierValue: dossierSelect.value,
            dossierOptions: dossierSelect.options.length,
            dossierHeading: document.querySelector('#dossier-harness h1')?.textContent || '',
          };
        })()`,
      ),
    "multi-plan and multi-order controls",
  );
  assert.equal(initialSelections.workOptions, 3, "blank plus two active plans are rendered");
  assert.equal(initialSelections.workValue, "", "no active plan is implicitly selected");
  assert.equal(initialSelections.workSubmitDisabled, true, "new work order remains blocked without explicit plan selection");
  assert.equal(initialSelections.dossierOptions, 3, "blank plus two released orders are rendered");
  assert.equal(initialSelections.dossierValue, "", "no released order is implicitly selected");
  assert.doesNotMatch(initialSelections.dossierHeading, /ORDER-[AB]/);

  await evaluate(
    client,
    `(() => {
      const select = [...document.querySelectorAll('#dossier-harness select')]
        .find((node) => node.options[0]?.textContent.includes('انتخاب دستور تولید'));
      select.value = 'order-2';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`,
  );
  const explicitOrderHeading = await eventually(
    () =>
      evaluate(
        client,
        "document.querySelector('#dossier-harness h1')?.textContent.includes('ORDER-B') || false",
      ),
    "explicit production-order selection",
  );
  assert.equal(explicitOrderHeading, true);
});
