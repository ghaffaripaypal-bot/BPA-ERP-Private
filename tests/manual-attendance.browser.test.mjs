import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {mkdir} from 'node:fs/promises';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
test('FIN13 scoped form submits pending only and fixed reviewer explicitly applies correction with visible original/history at desktop/mobile',{timeout:120000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime']}),browser=await chromium.launch({channel:'msedge',headless:true});
 try{const page=await browser.newPage();for(const width of [1440,390]){
  await page.setViewportSize({width,height:1000});await page.goto(server.url+'/tests/fixtures/manual-attendance.html');
  await page.getByLabel('پرسنل تردد').selectOption('SELF');await page.getByLabel('تاریخ تردد').fill('1405/07/20');
  await page.getByLabel('ساعت ورود دستی',{exact:true}).selectOption('07');await page.getByLabel('دقیقه ورود دستی',{exact:true}).selectOption('00');
  await page.getByLabel('ساعت خروج دستی',{exact:true}).selectOption('17');await page.getByLabel('دقیقه خروج دستی',{exact:true}).selectOption('00');
  await page.getByLabel('علت درخواست').selectOption('forgot');await page.getByLabel('توضیح درخواست').fill('نمونهٔ مصنوعی برای بررسی');await page.getByRole('button',{name:'ارسال درخواست تردد',exact:true}).click();
  await page.getByText('در انتظار تأیید',{exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'بررسی درخواست',exact:true}).count(),0);
  assert.equal(await page.evaluate(()=>window.__manualWrites[0].action),'request');assert.equal(await page.evaluate(()=>window.__manualWrites[0].firstIn),'07:00');assert.equal(await page.evaluate(()=>window.__manualWrites.filter(x=>x.action==='approve').length),0);
  await page.goto(server.url+'/tests/fixtures/manual-attendance.html?reviewer=1');await page.getByRole('button',{name:'بررسی درخواست',exact:true}).click();
  await page.getByRole('button',{name:'تأیید و اعمال تردد',exact:true}).click();await page.getByText('تأییدشده',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__manualWrites[0].action),'approve');assert.equal(await page.evaluate(()=>window.__manualWrites[0].expectedRevision),0);
  await page.getByLabel('پرسنل تردد').selectOption('SELF');await page.getByLabel('تاریخ تردد').fill('1405/07/20');
  await page.getByRole('button',{name:'درخواست اصلاح این تردد',exact:true}).click();
  await page.getByText(/^اصل تردد:/).waitFor();assert.equal(await page.getByLabel('علت درخواست').inputValue(),'');
  await page.evaluate(()=>{const original=window.fetch;window.fetch=async(input,init)=>{const response=await original(input,init);if(init?.method==='POST')return response;const body=await response.json();body.requests=body.requests.map(row=>({...row,history:[{action:'approved',actorName:'بازبین محلی',createdAt:'2026-10-29 00:30:00',note:'نمونه مصنوعی',before:{first_in:'08:00',last_out:'16:00'},after:{first_in:'07:00',last_out:'17:00'}}]}));return Response.json(body);};});
  await page.getByRole('button',{name:'تازه‌سازی تردد',exact:true}).click();await page.getByText('اصل و تاریخچهٔ بررسی',{exact:true}).click();
  const humanText=await page.getByRole('region',{name:'تردد دستی و اصلاح تردد',exact:true}).innerText();assert.doesNotMatch(humanText,/[0-9]/,'human date/time output must use Persian digits');
  await page.getByText('اصل تردد: ۰۸:۰۰ تا ۱۶:۰۰',{exact:true}).waitFor();await page.getByText(/۱۴۰۵\/۰۸\/۰۷ ۰۴:۰۰:۰۰/).waitFor();
  assert.equal(await page.getByLabel('تاریخ تردد').inputValue(),'1405/07/20');assert.equal(await page.getByLabel('ساعت ورود دستی',{exact:true}).inputValue(),'08');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.match(await page.getByRole('region',{name:'تردد دستی و اصلاح تردد',exact:true}).evaluate(el=>getComputedStyle(el).fontFamily),/BPA-Vazir/);
  const artifacts=process.env.BPA_BROWSER_ARTIFACT_ROOT||path.join(process.cwd(),'output/finance-fin02-fin15/fin13');await mkdir(artifacts,{recursive:true});await page.screenshot({path:path.join(artifacts,`manual-attendance-${width}.png`),fullPage:true});
 }}finally{await browser.close();await server.close();}
});
