import test from 'node:test';import assert from 'node:assert/strict';import {createServer} from 'vite';import {fileURLToPath,pathToFileURL} from 'node:url';import {join} from 'node:path';import {mkdirSync} from 'node:fs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright').catch(()=>import(pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href));
let server,base;test.before(async()=>{server=await createServer({configFile:fileURLToPath(new URL('./fixtures/report-performance-vite.config.mjs',import.meta.url)),server:{host:'127.0.0.1',port:0}});await server.listen();base=`http://127.0.0.1:${server.httpServer.address().port}/tests/fixtures/report-performance.html?view=performance`;mkdirSync('output/reports-apk4/rpt06/fix1',{recursive:true});});test.after(async()=>{await server?.close();});
async function choose(page,picker,value,nextMonth=false){if(picker){await page.getByRole('button',{name:'باز کردن تقویم تاریخ گزارش',exact:true}).click();const calendar=page.getByRole('dialog',{name:'تقویم تاریخ گزارش',exact:true});if(nextMonth)await calendar.locator('.calendar-head button').first().click();await calendar.locator('.calendar-days button').filter({hasText:new RegExp('^'+Number(value.slice(-2).replace(/[۰-۹]/g,d=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))).toLocaleString('fa-IR')+'$')}).click();}else{await page.getByLabel('تاریخ شمسی',{exact:true}).fill(value);await page.getByRole('button',{name:'نمایش',exact:true}).click();}}
const effective=(page,date)=>page.locator('.dr-effective-range').filter({hasText:`${date} تا ${date}`}).waitFor();
const jalaliMonths=['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند'];
async function chooseAbanDay(page,day){
 const calendarButton=page.getByRole('button',{name:'باز کردن تقویم تاریخ گزارش',exact:true});
 await calendarButton.click();
 const calendar=page.getByRole('dialog',{name:'تقویم تاریخ گزارش',exact:true});
 const latin=text=>text.replace(/[۰-۹]/g,digit=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
 for(let step=0;step<24;step++){
  const title=latin(await calendar.locator('.calendar-head b').innerText());
  const month=jalaliMonths.findIndex(name=>title.includes(name))+1;
  const year=Number(title.match(/\d+/)?.[0]);
  if(year===1405&&month===8)break;
  if(step===23)assert.fail('calendar did not reach Aban 1405');
  await calendar.getByRole('button',{name:year>1405||(year===1405&&month>8)?'ماه قبل':'ماه بعد',exact:true}).click();
 }
 await calendar.locator('.calendar-days button').filter({hasText:new RegExp('^'+day+'$')}).click();
}
for(const width of [1440,390])for(const picker of [false,true])test(`single-day ${picker?'production JalaliDatePicker':'text Show'} keeps applied date in share URL, reload and Back at ${width}`,{timeout:90000},async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'});try{for(const self of [false,true]){const page=await browser.newPage({viewport:{width,height:1000},timezoneId:'America/Los_Angeles'}),errors=[],calls=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().includes('/api/daily-reports?'))calls.push(new URL(r.url()).searchParams);});const extra=(picker?'&picker':'')+(self?'&self':'');
 await page.goto(base+extra+'&performancePeriod=day&performanceDate=2026-10-23');await effective(page,'۱۴۰۵/۰۸/۰۱');await choose(page,picker,'۱۴۰۵/۰۸/۰۲');await effective(page,'۱۴۰۵/۰۸/۰۲');assert.equal(new URL(page.url()).searchParams.get('performanceDate'),'2026-10-24');assert.equal(calls.at(-1).get('date'),'2026-10-24');assert.equal(await page.locator('.dr-people-table tbody tr').count(),1);assert.match(await page.locator('.dr-people-table').innerText(),/الف/);
 const share=page.url();await page.reload();await effective(page,'۱۴۰۵/۰۸/۰۲');const shared=await browser.newPage();await shared.goto(share);await effective(shared,'۱۴۰۵/۰۸/۰۲');assert.equal(new URL(shared.url()).searchParams.get('performanceDate'),'2026-10-24');await shared.close();await page.goBack();await effective(page,'۱۴۰۵/۰۸/۰۱');assert.equal(new URL(page.url()).searchParams.get('performanceDate'),'2026-10-23');
 await page.goto(base+extra+'&performancePeriod=day&performanceDate=2026-10-22');await effective(page,'۱۴۰۵/۰۷/۳۰');await choose(page,picker,'۱۴۰۵/۰۸/۰۱',true);await effective(page,'۱۴۰۵/۰۸/۰۱');assert.equal(new URL(page.url()).searchParams.get('performanceDate'),'2026-10-23');await page.goBack();await effective(page,'۱۴۰۵/۰۷/۳۰');
 await page.goto(base+extra+'&performancePeriod=day&performanceDate=2026-03-20');await effective(page,'۱۴۰۴/۱۲/۲۹');await choose(page,picker,'۱۴۰۵/۰۱/۰۱',true);await effective(page,'۱۴۰۵/۰۱/۰۱');assert.equal(new URL(page.url()).searchParams.get('performanceDate'),'2026-03-21');await page.reload();await effective(page,'۱۴۰۵/۰۱/۰۱');await page.goBack();await effective(page,'۱۴۰۴/۱۲/۲۹');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);await page.close();}
 }finally{await browser.close();}
});
for(const picker of [false,true])test(`ordinary daily report ${picker?'calendar':'Show'} retains draft context guard and does not write archive URL`,{timeout:45000},async()=>{
 const browser=await chromium.launch({headless:true,channel:'msedge'});let releaseDay=()=>{};
 try{const page=await browser.newPage({viewport:{width:390,height:1000}}),calls=[];
  page.on('request',r=>{if(r.url().includes('/api/daily-reports?'))calls.push(new URL(r.url()).searchParams);});
  let receivedDay;const held=new Promise(resolve=>{releaseDay=resolve;}),received=new Promise(resolve=>{receivedDay=resolve;});
  await page.route('**/api/daily-reports?**',async route=>{
   assert.equal(route.request().method(),'GET');const response=await route.fetch();
   if(new URL(route.request().url()).searchParams.get('date')==='2026-10-25'){receivedDay();await held;}
   await route.fulfill({response});
  });
  await page.goto(base+'&normal&self'+(picker?'&picker':''));const body=page.locator('textarea[name=reportBody]');await body.waitFor();const original=page.url();
  const responseReady=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/daily-reports'&&new URL(r.url()).searchParams.get('date')==='2026-10-25');
  if(picker)await chooseAbanDay(page,'۳');else await choose(page,false,'۱۴۰۵/۰۸/۰۳');
  await received;
  // Metadata can change before the load effect. Hold the real synthetic API
  // response to prove pending data has no editable form, then await its commit.
  const loading=page.getByRole('status').filter({hasText:'در حال دریافت گزارش‌ها'});await loading.waitFor();
  assert.equal(await page.locator('.dr-form').count(),0);assert.equal(await body.count(),0);
  releaseDay();const response=await responseReady;await response.finished();assert.equal(response.status(),200);
  const loaded=await response.json();assert.equal(loaded.date,'2026-10-25');assert.equal(loaded.userId,'a');
  await loading.waitFor({state:'hidden'});await body.waitFor();assert.equal(await body.isEditable(),true);
  await page.locator('.dr-meta').filter({hasText:'۱۴۰۵/۰۸/۰۳'}).waitFor();assert.equal(calls.at(-1).get('date'),'2026-10-25');assert.equal(page.url(),original);
  await body.fill('پیش‌نویس حفظ شود');await page.locator('form[data-bpa-unsaved=true]').waitFor();const count=calls.length;
  await choose(page,picker,'۱۴۰۵/۰۸/۰۴');assert.equal(await body.inputValue(),'پیش‌نویس حفظ شود');assert.equal(calls.length,count);assert.equal(page.url(),original);
 }finally{releaseDay();await browser.close();}
});
