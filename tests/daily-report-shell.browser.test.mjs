import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
const output=fileURLToPath(new URL('../output/operational-fixes-02273/mobile/',import.meta.url));
const fixture='/tests/fixtures/daily-report-shell.html?manager&longlist';
async function setup(t,width){
 const origin=process.env.BPA_REPORT_PREVIEW;
 if(origin&&!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))throw Error('Local preview only');
 const server=origin?null:await createServer({configFile:fileURLToPath(new URL('./fixtures/daily-report-shell-vite.config.mjs',import.meta.url)),server:{host:'127.0.0.1',port:0}});
 await server?.listen();
 const browser=await chromium.launch({headless:true,channel:'msedge'});
 t.after(async()=>{await browser.close();await server?.close();});
 const page=await browser.newPage({viewport:{width,height:900}});
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto((origin||`http://127.0.0.1:${server.httpServer.address().port}`)+fixture);
 await page.locator('.dr-report-list>button').first().waitFor();
 return {page,errors};
}
for(const width of [390,1440]){
 test(`daily report filters never create an unsaved business draft at ${width}`,async t=>{
  const {page,errors}=await setup(t,width);
  await page.locator('[aria-label="جست‌وجوی گزارش‌ها"]').fill('واحدی');
  await page.getByRole('button',{name:'اعمال فیلتر',exact:true}).click();
  await page.locator('.dr-report-list>button').first().waitFor();
  await page.waitForTimeout(100);
  assert.equal(await page.locator('#dirty-state').innerText(),'false','search→Apply must allow home navigation without a false unsaved warning');
  await page.locator('[aria-label="محدودهٔ تاریخ"]').selectOption('range');
  await page.locator('[aria-label="گزارش‌ها از تاریخ"]').fill('۱۴۰۵/۰۸/۰۱');
  await page.getByRole('button',{name:'پاک‌کردن فیلترها',exact:true}).click();
  await page.locator('.dr-report-list>button').first().waitFor();
  await page.waitForTimeout(100);
  assert.equal(await page.locator('#dirty-state').innerText(),'false');
  assert.deepEqual(errors,[]);
 });
 test(`daily report conversation keeps real reply drafts guarded and notification bell actionable at ${width}`,async t=>{
  const {page,errors}=await setup(t,width);
  await page.locator('.dr-report-list>button').first().click();
  const reply=page.locator('textarea[name=reportReply]');await reply.waitFor();
  await reply.fill('پیش‌نویس پاسخ واقعی');
  await page.waitForFunction(()=>document.querySelector('#dirty-state').textContent==='true');
  assert.equal(await reply.inputValue(),'پیش‌نویس پاسخ واقعی');
  await page.getByRole('button',{name:'اعلان‌ها',exact:true}).click();
  const panel=page.locator('#notifications-panel');await panel.waitFor();
  assert.equal(await panel.evaluate(element=>{const rect=element.getBoundingClientRect();return element.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+30));}),true,'notification panel must receive touch events');
  assert.equal(await reply.inputValue(),'پیش‌نویس پاسخ واقعی');
  await page.getByRole('button',{name:'بستن اعلان‌ها',exact:true}).click();
  await page.getByRole('button',{name:'ارسال پاسخ',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#dirty-state').textContent==='false');
  assert.equal(await reply.inputValue(),'');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await mkdir(output,{recursive:true});await page.screenshot({path:output+`conversation-${width}.png`,fullPage:true});
  assert.deepEqual(errors,[]);
 });
}