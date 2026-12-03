import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";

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
  const point = await evaluate(client, `(async () => {
    const el=document.querySelector(${JSON.stringify(selector)});
    if(!el) throw new Error('Missing click target');
    el.scrollIntoView({block:'center',inline:'center',behavior:'instant'});
    await new Promise(requestAnimationFrame);
    const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
    const hit=document.elementFromPoint(x,y);
    if(!el.contains(hit)) throw new Error('Pointer did not reach '+el.textContent.trim()+' / '+hit?.tagName+' '+hit?.className);
    return {x,y};
  })()`);
  await client.send("Input.dispatchMouseEvent", {type:"mousePressed",button:"left",clickCount:1,...point});
  await client.send("Input.dispatchMouseEvent", {type:"mouseReleased",button:"left",clickCount:1,...point});
}

test("cleanroom preparation removes and restores draft quantities then sends only omission IDs locally", {timeout:60000,skip:!process.env.BPA_BROWSER_BASE_URL}, async (t) => {
  const pageUrl = `${process.env.BPA_BROWSER_BASE_URL || 'http://localhost:4185'}/tests/fixtures/module-regression.html`;

  const { chromium } = await import(process.env.BPA_PLAYWRIGHT_MODULE || "playwright");
  const browser = await chromium.launch({ headless: true, channel: process.env.BPA_BROWSER_CHANNEL || "chrome" });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
  const page = await context.newPage();
  const client = await context.newCDPSession(page);
  await page.goto(pageUrl);
  await client.send("Runtime.enable");
  await client.send("Page.enable");

  const quantity='input[aria-label="تعداد واقعی تحویل چسب"]';
  const deliveryCell='[data-review-target="delivery-CRL-TEST"]';
  const omittedState=(label,value,disabled)=>evaluate(client,`(() => {
    const cell=document.querySelector(${JSON.stringify(deliveryCell)});
    const button=cell?.querySelector('button');
    return Boolean(button?.getClientRects().length && button.textContent.trim()===${JSON.stringify(label)}
      && cell.querySelector('input[name="omitted-CRL-TEST"]')?.value===${JSON.stringify(value)}
      && cell.querySelector(${JSON.stringify(quantity)})?.disabled===${disabled});
  })()`);

  for (const width of [1440,390]) {
    await client.send("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:width<600});
    await eventually(()=>evaluate(client,`[...document.querySelectorAll('button')].some(b=>b.textContent==='تست درخواست کلین‌روم')`),'fixture ready');
    await evaluate(client,clickTextExpression('تست درخواست کلین‌روم'));
    await evaluate(client,clickTextExpression('نقش انبار'));
    await pointerClick(client,'.cleanroom-request-card summary');
    await evaluate(client,setValueExpression(quantity,'12'));
    await pointerClick(client,deliveryCell+' button');
    await eventually(()=>omittedState('بازگرداندن ردیف','1',true),'first omission rendered');
    await pointerClick(client,deliveryCell+' button');
    await eventually(()=>omittedState('حذف ردیف از تحویل','0',false),'restored row rendered');
    assert.equal(await evaluate(client,`document.querySelector(${JSON.stringify(quantity)}).value`),'12');
    await evaluate(client,setValueExpression(quantity,'7'));
    await pointerClick(client,deliveryCell+' button');
    await eventually(()=>omittedState('بازگرداندن ردیف','1',true),'second omission rendered');
    await screenshot(client,`cleanroom-preparation-removed-${width}.png`);
    await pointerClick(client,'.cleanroom-request-card button[type="submit"]');
    const sent=await eventually(()=>evaluate(client,`document.querySelector('[data-testid="cleanroom-sent-payload"]')?.textContent`),'rendered local payload');
    const payload=JSON.parse(sent);
    assert.deepEqual(payload.fulfillments,[]);
    assert.deepEqual(payload.omittedLineIds,['CRL-TEST']);
    await screenshot(client,`cleanroom-preparation-submitted-${width}.png`);
    if(width===1440)await client.send('Page.reload',{ignoreCache:true});
  }
});
