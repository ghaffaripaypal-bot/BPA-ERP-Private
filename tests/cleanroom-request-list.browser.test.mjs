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
    if(message.method==='Runtime.exceptionThrown'||message.method==='Log.entryAdded')console.error('BROWSER_EVENT',JSON.stringify(message.params));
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
    captureBeyondViewport: false,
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

test('Vahedi list exposes all statuses and filters/sorts the complete collection at desktop and mobile widths',async(t)=>{
 let chrome,client,profileDirectory;
 const vite=await createViteServer({root:repositoryRoot,cacheDir:path.resolve(repositoryRoot,'output/operational-fixes-02273/cleanroom/vite-cache'),configFile:false,appType:'spa',logLevel:'error',optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','qrcode','xlsx','xlsx-js-style']},server:{host:'127.0.0.1',port:0,watch:null}});
 t.after(async()=>{
  if(client)await client.close();
  if(chrome?.exitCode===null)chrome.kill();
  await vite.close();
 });
 await vite.listen();
 const pageUrl=`http://127.0.0.1:${vite.httpServer.address().port}/tests/fixtures/cleanroom-request-list.html`;
 profileDirectory=await mkdtemp(path.join(tmpdir(),'bpa-cleanroom-list-'));
 const debuggingPort=await reservePort();
 chrome=spawn(chromePath,['--headless=new',`--remote-debugging-port=${debuggingPort}`,`--user-data-dir=${profileDirectory}`,'--no-first-run','--no-default-browser-check','--disable-extensions','--window-size=1440,1100','about:blank'],{stdio:'ignore',windowsHide:true});
 const target=await eventually(async()=>{try{return (await (await fetch(`http://127.0.0.1:${debuggingPort}/json/list`)).json()).find(row=>row.type==='page');}catch{return null;}},'browser target');
 client=connectToPage(target.webSocketDebuggerUrl);await client.ready;await client.send('Runtime.enable');await client.send('Page.enable');await client.send('Log.enable');
 await client.send('Page.navigate',{url:pageUrl});
 for(const width of [1440,390]){
  await client.send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<600});
  await eventually(()=>evaluate(client,"document.querySelector('select[aria-label=\"وضعیت درخواست‌ها\"]')!==null"),'request list ready',45000);
  if(width===390)await evaluate(client,setValueExpression('select[aria-label="ترتیب درخواست‌ها"]','created-desc'));
  await eventually(()=>evaluate(client,`document.querySelectorAll('.cleanroom-request-card').length===${width===390?20:100} && document.querySelector('.cleanroom-request-card')?.id==='cleanroom-request-REQ-250'`),'responsive card limit and sort settled');
  assert.equal(await evaluate(client,"document.querySelector('select[aria-label=\"وضعیت درخواست‌ها\"]').value"),'all');
  assert.equal(await evaluate(client,"document.querySelector('.cleanroom-request-card').id"),'cleanroom-request-REQ-250');
  assert.match(await evaluate(client,"document.querySelector('.cleanroom-request-card summary').textContent"),/ثبت:/);
  assert.equal(await evaluate(client,"document.querySelectorAll('.cleanroom-request-card').length"),width===390?20:100);
  await evaluate(client,setValueExpression('.cleanroom-filters input[type=search]','PART-٤٢'));
  await eventually(()=>evaluate(client,"document.querySelectorAll('.cleanroom-request-card').length===1"),'old item beyond initial limit found');
  assert.equal(await evaluate(client,"document.querySelector('.cleanroom-request-card').id"),'cleanroom-request-REQ-000');
  await evaluate(client,clickTextExpression('نمایش همه درخواست‌ها'));
  await evaluate(client,setValueExpression('select[aria-label="وضعیت درخواست‌ها"]','closed'));
  await eventually(()=>evaluate(client,"document.querySelector('.cleanroom-request-card')?.id==='cleanroom-request-REQ-250'"),'closed request visible');
  await evaluate(client,clickTextExpression('نمایش همه درخواست‌ها'));
  await evaluate(client,setValueExpression('select[aria-label="ترتیب درخواست‌ها"]','needed-asc'));
  await eventually(()=>evaluate(client,"document.querySelector('.cleanroom-request-card')?.id==='cleanroom-request-REQ-000'"),'Persian need date sorted before display limit');
  await screenshot(client,`complete-list-${width}.png`);
 }
 // Paths are verified before deleting the temporary Chrome profile.
 t.after(async()=>{const resolved=path.resolve(profileDirectory);if(path.dirname(resolved)===path.resolve(tmpdir())&&path.basename(resolved).startsWith('bpa-cleanroom-list-'))await rm(resolved,{recursive:true,force:true,maxRetries:5,retryDelay:100});});
});
