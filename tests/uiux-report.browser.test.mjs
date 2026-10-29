import assert from "node:assert/strict";
import XLSX from "xlsx-js-style";
import { spawn } from "node:child_process";
import { mkdtemp, rm, mkdir, writeFile, readFile } from "node:fs/promises";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const chromePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
async function reservePort() {
  const server = createNetServer();
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}
async function eventually(read, description) {
  const deadline = Date.now() + 12000;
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
    if(data.method === "Runtime.exceptionThrown") console.error("Fixture exception:",JSON.stringify(data.params.exceptionDetails));
    const callback = pending.get(data.id); if (!callback) return;
    pending.delete(data.id);
    data.error ? callback.reject(new Error(data.error.message)) : callback.resolve(data.result);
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

test('PDF findings: real typing, loading, denied access, long collections, QC and purchase in both widths',async t=>{
  let chrome,client,profileDirectory;
  const vite=await createViteServer({root,configFile:path.join(root,'tests/fixtures/operation-vite.config.mjs'),server:{host:'127.0.0.1',port:0}});
  t.after(async()=>{client?.close();if(chrome?.exitCode===null){const exited=new Promise(resolve=>chrome.once('exit',resolve));chrome.kill();await exited;}if(profileDirectory){const resolved=path.resolve(profileDirectory);if(path.dirname(resolved)!==path.resolve(tmpdir())||!path.basename(resolved).startsWith('bpa-uiux-report-'))throw Error('Unsafe profile cleanup path');await rm(resolved,{recursive:true,force:true,maxRetries:10,retryDelay:100});}await vite.close();});
  await vite.listen();const port=vite.httpServer.address().port;
  profileDirectory=await mkdtemp(path.join(tmpdir(),'bpa-uiux-report-'));const chromePort=await reservePort();
  chrome=spawn(chromePath,['--headless=new',`--remote-debugging-port=${chromePort}`,`--user-data-dir=${profileDirectory}`,'--no-first-run','--no-default-browser-check','--disable-extensions','about:blank'],{stdio:'ignore',windowsHide:true});
  let target;await eventually(async()=>{try{target=(await(await fetch(`http://127.0.0.1:${chromePort}/json/list`)).json()).find(row=>row.type==='page');return Boolean(target);}catch{return false;}},'Chrome target');
  client=connect(target.webSocketDebuggerUrl);await client.ready;await client.send('Runtime.enable');await client.send('Page.enable');
  const downloads=path.join(profileDirectory,'test-downloads');await mkdir(downloads,{recursive:true});await client.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
  const navigate=async(scenario,extra='')=>{await evaluate(client,"document.querySelectorAll('form').forEach(form=>form.dispatchEvent(new Event('bpa:form-saved',{bubbles:true})))");await client.send('Page.navigate',{url:`http://127.0.0.1:${port}/tests/fixtures/uiux-report.html?scenario=${scenario}${extra}`});await eventually(()=>evaluate(client,"document.querySelector('.content') !== null"),'fixture root');};
  const type=async(selector,value)=>{await evaluate(client,`document.querySelector(${JSON.stringify(selector)}).focus()`);for(const char of value)await client.send('Input.insertText',{text:char});};
  const click=selector=>evaluate(client,`document.querySelector(${JSON.stringify(selector)}).click()`);
  const screenshot=async(label)=>{const dir=path.join(root,'output/release-02224/evidence');await mkdir(dir,{recursive:true});const shot=await client.send('Page.captureScreenshot',{format:'png'});await writeFile(path.join(dir,label+'.png'),Buffer.from(shot.data,'base64'));};
  for(const [name,width,height] of [['desktop',1280,900],['mobile',390,844]]){
    await client.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});
    await navigate('injection');await click('.injection-create > summary');
    await type('input[name=weekLabel]','هفتهٔ آزمون');
    await evaluate(client,"document.querySelector('[name=machineCode]').value='TEST-M2';document.querySelector('[name=machineCode]').dispatchEvent(new Event('change',{bubbles:true}))");
    await evaluate(client,`(() => {const row=document.querySelector('.injection-batch-line');row.querySelector('select').value='TEST-A';row.querySelector('select').dispatchEvent(new Event('change',{bubbles:true}));const material=row.querySelectorAll('select')[1];material.value='ABS';material.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await type('.injection-batch-line input[inputmode=numeric]','۱۰۰');
    await evaluate(client,"[...document.querySelectorAll('button')].find(b=>b.textContent.includes('افزودن قطعه')).click()");
    await evaluate(client,`(() => {const row=document.querySelectorAll('.injection-batch-line')[1];row.querySelector('select').value='TEST-B';row.querySelector('select').dispatchEvent(new Event('change',{bubbles:true}));const material=row.querySelectorAll('select')[1];material.value='PC';material.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await type('.injection-batch-line:nth-child(2) input[inputmode=numeric]','۲۰۰');
    await evaluate(client,"[...document.querySelectorAll('button')].find(b=>b.textContent.includes('افزودن قطعه')).click()");
    await evaluate(client,`(() => {const row=document.querySelectorAll('.injection-batch-line')[2];row.querySelector('select').value='TEST-C';row.querySelector('select').dispatchEvent(new Event('change',{bubbles:true}));const material=row.querySelectorAll('select')[1];material.value='ABS';material.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await type('.injection-batch-line:nth-child(3) input[inputmode=numeric]','۳۰۰');
    const setDate=async(row,field,value)=>{const selector=`.injection-batch-line:nth-child(${row}) input[name^=${field}-]`;await evaluate(client,`document.querySelector(${JSON.stringify(selector)}).select()`);await type(selector,value);};
    await setDate(1,'endDate','1405/07/22');await setDate(2,'startDate','1405/07/23');await setDate(2,'endDate','1405/07/24');await setDate(3,'startDate','1405/07/25');await setDate(3,'endDate','1405/07/27');
    await screenshot(`injection-batch-${name}`);
    await click('.injection-batch-form button.primary');await eventually(()=>evaluate(client,"document.body.innerText.includes('برای آقای یزدان ارسال شد')"),'batch success before list refresh');
    assert.equal(await evaluate(client,"document.querySelector('.injection-batch-form button.primary').disabled"),false,'slow history refresh never holds saving');
    const payload=await evaluate(client,"JSON.parse(document.body.dataset.batchPayload)");assert.equal(payload.lines.length,3);assert.deepEqual(payload.lines.map(r=>[r.startDate,r.endDate]),[['1405/07/21','1405/07/22'],['1405/07/23','1405/07/24'],['1405/07/25','1405/07/27']]);assert.equal(payload.lines[0].targetCount,100);assert.equal(payload.lines[1].materialName,'PC');
    assert.equal(await evaluate(client,"document.querySelector('[name=machineCode]').value"),'TEST-M2');assert.equal(await evaluate(client,"document.querySelector('input[name^=startDate-]').value"),'۱۴۰۵/۰۷/۲۱','date context retained after saving');
    assert.equal(await evaluate(client,"document.querySelectorAll('.injection-batch-line').length"),1);assert.equal(await evaluate(client,"document.documentElement.scrollWidth<=innerWidth+1"),true);
    await navigate('injection-failure');await click('.injection-create > summary');await type('input[name=weekLabel]','خطای آزمون');
    await evaluate(client,`(() => {const row=document.querySelector('.injection-batch-line');row.querySelector('select').value='TEST-A';row.querySelector('select').dispatchEvent(new Event('change',{bubbles:true}));const material=row.querySelectorAll('select')[1];material.value='ABS';material.dispatchEvent(new Event('change',{bubbles:true}));})()`);await type('.injection-batch-line input[inputmode=numeric]','۱۰۰');await click('.injection-batch-form button.primary');
    await eventually(()=>evaluate(client,"document.querySelector('.injection-batch-form [role=alert]')!==null"),'Persian server rejection');assert.match(await evaluate(client,"document.querySelector('.injection-batch-form [role=alert]').textContent"),/بازهٔ تاریخ/);assert.equal(await evaluate(client,"document.querySelector('.injection-batch-line input[inputmode=numeric]').value"),'۱۰۰');assert.equal(await evaluate(client,"document.querySelector('.injection-batch-form button.primary').disabled"),false);
    await navigate('injection-approval');await eventually(()=>evaluate(client,"document.querySelectorAll('tbody tr').length===2"),'complete batch approval list');
    assert.equal(await evaluate(client,"document.querySelector('tbody tr').getAttribute('data-workbench-record')"),'INJ-1','batch rows remain ordered together');
    assert.equal(await evaluate(client,"[...document.querySelectorAll('tbody button')].filter(b=>b.textContent.includes('تأیید کل برنامه')).length"),1,'one approval for the complete batch');
    await evaluate(client,"[...document.querySelectorAll('tbody button')].find(b=>b.textContent.includes('تأیید کل برنامه')).click()");await eventually(()=>evaluate(client,"document.body.innerText.includes('وضعیت برنامه ثبت شد')"),'batch approval acknowledgment');assert.equal(await evaluate(client,"JSON.parse(document.body.dataset.batchPayload).action"),'approve-batch');assert.equal(await evaluate(client,"[...document.querySelectorAll('tbody button')].filter(b=>b.textContent.includes('تأیید کل برنامه')).length"),0,'committed row states update before history refresh');
    await navigate('input');await type('[aria-label="ورودی کنترل‌شده"]','TD050507001');assert.equal(await evaluate(client,"document.querySelector('input').value"),'TD050507001',`${name}: guarded inputs retain first character`);
    await navigate('ppc');assert.equal(await evaluate(client,"document.querySelector('.ppc-page tbody')===null"),true,'PPC never renders fake zero rows while loading');
    await eventually(()=>evaluate(client,"document.querySelector('.ppc-page tbody')!==null"),'complete plan totals');
    assert.match(await evaluate(client,"document.querySelector('.ppc-page tbody').textContent"),/۱۰۴٫۲٪.*مازاد ۶/,'PPC shows exact overproduction in Persian');
    await navigate('ppc-error');await eventually(()=>evaluate(client,"document.querySelector('[role=alert]')!==null"),'PPC failed totals');assert.equal(await evaluate(client,"document.querySelector('.ppc-page tbody')===null"),true,'PPC failures do not become zero production');
    await navigate('lot');await eventually(()=>evaluate(client,"document.querySelector('[aria-label=\"شماره Lot\"]') !== null"),'Lot input');await type('[aria-label="شماره Lot"]','TD050507001');assert.equal(await evaluate(client,"document.querySelector('[aria-label=\"شماره Lot\"]').value"),'TD050507001');
    await eventually(()=>evaluate(client,"[...document.querySelectorAll('.lot-recent button')].length===2"),'recent Lots');
    await click('.lot-recent button:nth-of-type(1)');await click('.lot-recent button:nth-of-type(2)');
    await eventually(()=>evaluate(client,"document.body.innerText.includes('دستور آزمایشی')"),'newer Lot response');await new Promise(resolve=>setTimeout(resolve,650));
    assert.equal(await evaluate(client,"document.querySelector('[aria-label=\"شماره Lot\"]').value"),'NEW');assert.equal(await evaluate(client,"document.querySelector('.lot-empty')===null"),true,'old response cannot replace a new trace');
    await screenshot(`lot-${name}`);
    await navigate('lot','&lot=OLD');await type('[aria-label="شماره Lot"]','X');await eventually(()=>evaluate(client,"document.querySelector('.lot-empty')!==null"),'initial Lot response');assert.equal(await evaluate(client,"document.querySelector('[aria-label=\"شماره Lot\"]').value"),'OLDX','late initial response preserves edits');
    await navigate('ncr');assert.equal(await evaluate(client,"document.body.innerText.includes('عدم انطباقی ثبت نشده')"),false);assert.equal(await evaluate(client,"document.querySelector('.warehouse-kpis')===null"),true);await eventually(()=>evaluate(client,"document.body.innerText.includes('NCR-LOCAL')"),'NCR response');assert.equal(await evaluate(client,"document.querySelector('.warehouse-kpis')!==null"),true);
    await navigate('sterile');await eventually(()=>evaluate(client,"document.querySelector('[role=alert]')!==null"),'denial');assert.equal(await evaluate(client,"document.body.innerText.includes('هنوز خروجی برای استریل ثبت نشده')"),false);assert.match(await evaluate(client,"document.querySelector('[role=alert]').textContent"),/مجوز مشاهده/);
    await navigate('sterile-draft');await eventually(()=>evaluate(client,"document.querySelector('[name=destinationName]')!==null"),'dispatch draft');await type('[name=destinationName]','مقصد آزمایشی');await click('#refresh-stock');assert.equal(await evaluate(client,"document.querySelector('[name=destinationName]').value"),'مقصد آزمایشی');assert.equal(await evaluate(client,"document.querySelector('fieldset').disabled"),true);await eventually(()=>evaluate(client,"!document.querySelector('fieldset').disabled"),'stock refresh');assert.equal(await evaluate(client,"document.querySelector('[name=destinationName]').value"),'مقصد آزمایشی','background refresh retains entered form fields');
    await navigate('table');await eventually(()=>evaluate(client,"document.querySelectorAll('tbody tr').length===25"),'paged rows');
    const exported=path.join(downloads,'قطعات آزمایشی.xlsx');await rm(exported,{force:true});await click('.collection-tools button');await eventually(async()=>{try{return (await readFile(exported)).length>100;}catch{return false;}},'all-row workbook');const book=XLSX.read(await readFile(exported),{type:'buffer'});assert.equal(book.Sheets[book.SheetNames[0]]['!ref'],'A1:C90','Excel contains all 89 rows, not the 25-row page');assert.match(book.Sheets[book.SheetNames[0]].B90.v,/خاص کریمی/);assert.equal(book.Sheets[book.SheetNames[0]].C90.t,'n');assert.equal(book.Sheets[book.SheetNames[0]].C90.v,89);
    await type('input[type=search]','کریمی ۸۹');assert.equal(await evaluate(client,"document.querySelectorAll('tbody tr').length"),1);assert.match(await evaluate(client,"document.querySelector('tbody').textContent"),/خاص کریمی/);
    await screenshot(`table-${name}`);
    assert.equal(await evaluate(client,"document.documentElement.scrollWidth<=innerWidth+1"),true,`${name}: no horizontal page overflow`);
    await navigate('qc');await eventually(()=>evaluate(client,"document.querySelectorAll('.qc-template-row').length===25"),'paged QC templates');assert.equal(await evaluate(client,"document.querySelectorAll('.qc-template-row tbody tr').length"),0,'closed templates do not construct 1100 rows');
    assert.equal(await evaluate(client,"document.querySelector('.qc-template-admin').open"),true,'definitions are visible on their dedicated route');assert.equal(await evaluate(client,"document.body.innerText.includes('سوابق کنترل کیفیت')"),false,'definitions do not show the inspection history');await click('.qc-template-row > summary');await eventually(()=>evaluate(client,"document.querySelectorAll('.qc-template-row tbody tr').length===10"),'expanded criteria');await click('.qc-template-row > summary');assert.equal(await evaluate(client,"document.querySelectorAll('.qc-template-row tbody tr').length"),10,'closed draft is retained');
    await evaluate(client, `document.querySelector('input[placeholder="نام محصول، ماژول یا قالب"]').focus()`);await type('input[placeholder="نام محصول، ماژول یا قالب"]','۱۱۰');await eventually(()=>evaluate(client,"document.querySelectorAll('.qc-template-row').length===1"),'QC search across all pages');assert.match(await evaluate(client,"document.querySelector('.qc-template-row').textContent"),/110/);
    await navigate('purchase');await eventually(()=>evaluate(client,"document.querySelector('tbody')?.textContent.includes('DRK-LOCAL')"),'purchase row');assert.equal(await evaluate(client,"[...document.querySelectorAll('tbody button')].some(button=>['تأیید','رد'].includes(button.textContent.trim()))"),false,'row has no immediate approval or rejection');
    await evaluate(client, `[...document.querySelectorAll('thead th')].find(th=>th.textContent.includes('درخواست‌کننده')).querySelector('button').click()`);
    assert.equal(await evaluate(client,`document.querySelector('tbody tr td[data-sort-value="آیدا آزمایشی"]')!==null`),true,'ascending sort starts with the real requester');
    assert.match(await evaluate(client,"document.querySelector('tbody tr').textContent"),/آیدا آزمایشی/);
    await evaluate(client, `[...document.querySelectorAll('thead th')].find(th=>th.textContent.includes('درخواست‌کننده')).querySelector('button').click()`);
    assert.match(await evaluate(client,"document.querySelector('tbody tr').textContent"),/زهرا آزمایشی/,'descending sort changes the rendered row');
    await click('tbody .small-action');await eventually(()=>evaluate(client,"document.querySelector('.detail-drawer[role=dialog]')!==null"),'detail drawer');
    assert.equal(await evaluate(client,"document.querySelector('.detail-drawer').getBoundingClientRect().right<=innerWidth+1"),true);
    await screenshot(`purchase-${name}`);
    await click('.purchase-decision-actions .row-delete');await eventually(()=>evaluate(client,"document.querySelector('.action-dialog textarea[required]')!==null"),'rejection reason');assert.equal(await evaluate(client,"Number(document.body.dataset.posts||0)"),0,'opening rejection never commits');
    await client.send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await client.send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await eventually(()=>evaluate(client,"document.querySelector('.action-dialog')===null"),'close nested decision');assert.equal(await evaluate(client,"document.querySelector('.detail-drawer[role=dialog]')!==null"),true,'Escape closes decision before its drawer');
    await click('.detail-drawer-head button');assert.equal(await evaluate(client,"document.querySelector('.detail-drawer')===null"),true);
    await navigate('date');await eventually(()=>evaluate(client,"document.querySelector('input[name=date]')!==null"),'date input');assert.equal(await evaluate(client,"document.querySelector('input[name=date]').value"),'۱۴۰۵/۰۷/۲۱');await click('#date-form button[type=submit]');assert.equal(await evaluate(client,"JSON.parse(document.body.dataset.datePayload).date"),'1405/07/21','Persian date is serialized canonically');
    await navigate('finance');await type('input[name=debit]','1234567');assert.equal(await evaluate(client,"document.querySelector('input[name=debit]').value"),'۱٬۲۳۴٬۵۶۷');
    await click('input[value=credit]');assert.equal(await evaluate(client,"document.querySelector('input[name=debit]').type"),'hidden');assert.equal(await evaluate(client,"document.querySelector('input[name=debit]').value"),'0');assert.equal(await evaluate(client,"document.querySelector('input[name=credit]').value"),'۱٬۲۳۴٬۵۶۷');
    assert.equal(await evaluate(client,"document.documentElement.scrollWidth<=innerWidth+1"),true);
  }
});
