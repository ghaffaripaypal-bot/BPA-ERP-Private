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



test('Vahedi list exposes all statuses and filters/sorts the complete collection at desktop and mobile widths',async(t)=>{
 let browser,context,client;
 const vite=await createViteServer({root:repositoryRoot,cacheDir:path.resolve(repositoryRoot,'output/operational-fixes-02273/cleanroom/vite-cache'),configFile:false,appType:'spa',logLevel:'error',optimizeDeps:{noDiscovery:true,include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime','qrcode','xlsx','xlsx-js-style']},server:{host:'127.0.0.1',port:0,watch:null}});
 t.after(async()=>{
  const errors=[];
  for(const cleanup of [()=>context?.close(),()=>browser?.close(),()=>vite.close()]){
   try{await cleanup();}catch(error){errors.push(error);}
  }
  if(errors.length)throw new AggregateError(errors,'Cleanroom list fixture cleanup failed');
 });
 await vite.listen();
 const pageUrl=`http://127.0.0.1:${vite.httpServer.address().port}/tests/fixtures/cleanroom-request-list.html`;
 const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
 browser=await chromium.launch({channel:process.env.BPA_BROWSER_CHANNEL||'chrome',headless:true});
 context=await browser.newContext();const page=await context.newPage();client=await context.newCDPSession(page);
 client.on('Runtime.exceptionThrown',event=>console.error('BROWSER_EVENT',JSON.stringify(event)));
 await client.send('Runtime.enable');await client.send('Page.enable');await client.send('Log.enable');
 await page.goto(pageUrl);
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
});
