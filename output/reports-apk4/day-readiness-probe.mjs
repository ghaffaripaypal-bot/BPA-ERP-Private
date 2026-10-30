// Local synthetic API only. Controlled response gate investigates the real form.
import {createServer} from 'vite';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const {chromium}=await import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
const server=await createServer({configFile:fileURLToPath(new URL('../../tests/fixtures/report-performance-vite.config.mjs',import.meta.url)),server:{host:'127.0.0.1',port:0}});
await server.listen();const browser=await chromium.launch({channel:'msedge',headless:true});
const proof={syntheticOnly:true,productionChanged:false,scenarios:[]};
try{
 for(const picker of [false,true]){
  const page=await browser.newPage({viewport:{width:390,height:1000}}),calls=[];
  const target='2026-10-25';let release,responseReady;
  const gate=new Promise(resolve=>{release=resolve;}),intercepted=new Promise(resolve=>{responseReady=resolve;});
  await page.route('**/api/daily-reports?**',async route=>{
   const url=new URL(route.request().url());calls.push(url.searchParams.get('date'));
   assert.equal(route.request().method(),'GET');const response=await route.fetch();
   if(url.searchParams.get('date')===target){responseReady();await gate;}
   await route.fulfill({response});
  });
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/fixtures/report-performance.html?view=performance&normal&self${picker?'&picker':''}`);
  const body=page.locator('textarea[name=reportBody]');await body.waitFor();
  const original=page.url();
  await page.evaluate(()=>{
   window.readiness=[];
   new MutationObserver(()=>{const form=document.querySelector('.dr-form'),meta=document.querySelector('.dr-meta');window.readiness.push({date:meta?.textContent,form:!!form,body:document.querySelector('textarea[name=reportBody]')?.value,loading:[...document.querySelectorAll('[role=status]')].some(e=>e.textContent.includes('در حال دریافت گزارش'))});}).observe(document.querySelector('.daily-work-reports')||document.body,{subtree:true,childList:true,attributes:true,characterData:true});
  });
  async function choose(day){if(picker){await page.getByRole('button',{name:'باز کردن تقویم تاریخ گزارش',exact:true}).click();await page.getByRole('dialog',{name:'تقویم تاریخ گزارش',exact:true}).locator('.calendar-days button').filter({hasText:new RegExp('^'+day.toLocaleString('fa-IR')+'$')}).click();}else{await page.getByLabel('تاریخ شمسی',{exact:true}).fill('۱۴۰۵/۰۸/'+String(day).padStart(2,'0').replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[d]));await page.getByRole('button',{name:'نمایش',exact:true}).click();}}
  await choose(3);await intercepted;
  await page.getByRole('status').filter({hasText:'در حال دریافت گزارش‌ها'}).waitFor();
  const held={formCount:await page.locator('.dr-form').count(),bodyCount:await body.count(),loading:true};
  assert.equal(held.formCount,0);assert.equal(held.bodyCount,0);
  let editableWhilePending=false;try{await body.fill('نباید هنگام بارگیری قابل ویرایش باشد',{timeout:300});editableWhilePending=true;}catch(error){assert.equal(error.name,'TimeoutError');}
  assert.equal(editableWhilePending,false);
  const fulfilled=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/daily-reports'&&new URL(r.url()).searchParams.get('date')===target);
  release();const response=await fulfilled;await response.finished();
  await page.getByRole('status').filter({hasText:'در حال دریافت گزارش‌ها'}).waitFor({state:'hidden'});await body.waitFor();
  assert.equal(await body.isEditable(),true);assert.equal((await response.json()).date,target);
  await body.fill('پیش‌نویس حفظ شود');await page.locator('form[data-bpa-unsaved=true]').waitFor();const before=calls.length;
  await choose(4);assert.equal(await body.inputValue(),'پیش‌نویس حفظ شود');assert.equal(calls.length,before);assert.equal(page.url(),original);
  proof.scenarios.push({picker,held,editableWhilePending,settledDate:target,dirty:true,draftRetained:true,contextRequestBlocked:true,urlUnchanged:true,mutations:await page.evaluate(()=>window.readiness)});
  await page.close();
 }
}finally{await browser.close();await server.close();}
writeFileSync(new URL('day-readiness-probe.json',import.meta.url),JSON.stringify(proof,null,2)+'\n');
console.log(JSON.stringify(proof,null,2));
