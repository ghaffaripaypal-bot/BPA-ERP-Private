import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);

test('real injection row arrays, QC visits/results, and daily-report hydration survive refresh',{timeout:120000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime']}),browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>console.log('draft fixture page error',e.message));await page.goto(server.url+'/tests/fixtures/form-draft-production.html');
  await page.getByText('＋ برنامهٔ جدید تزریق',{exact:true}).click();
  const injection=page.locator('[data-draft-id="injection-batch"]');
  await injection.locator('[name="weekLabel"]').fill('برنامهٔ نیمه‌کامل');
  await injection.getByLabel('تعداد هدف ردیف ۱',{exact:true}).fill('123');
  await injection.getByRole('button',{name:'＋ افزودن قطعه',exact:true}).click();
  await injection.getByLabel('تعداد هدف ردیف ۲',{exact:true}).fill('456');
  const qc=page.locator('[data-draft-id="qc-workspace:final"]');
  await qc.getByLabel('محصول',{exact:true}).selectOption('SYN-P1');
  await qc.getByLabel('پارامتر آزمون نوبت 1',{exact:true}).selectOption('pass');
  await qc.getByRole('button',{name:'افزودن نوبت بازرسی',exact:true}).click();
  await qc.getByLabel('یادداشت پارامتر آزمون نوبت 2',{exact:true}).fill('یادداشت نوبت دوم محفوظ');
  const daily=page.locator('[data-draft-id^="daily-report:"]');
  await daily.locator('textarea').fill('گزارش نیمه‌کامل محفوظ');
  await page.reload();
  await page.getByText('＋ برنامهٔ جدید تزریق',{exact:true}).click();
  assert.equal(await injection.locator('[name="weekLabel"]').inputValue(),'برنامهٔ نیمه‌کامل');
  assert.equal(await injection.getByLabel('تعداد هدف ردیف ۲',{exact:true}).inputValue(),'456');
  assert.equal(await qc.getByLabel('پارامتر آزمون نوبت 1',{exact:true}).inputValue(),'pass');
  assert.equal(await qc.getByLabel('یادداشت پارامتر آزمون نوبت 2',{exact:true}).inputValue(),'یادداشت نوبت دوم محفوظ');
  assert.equal(await daily.locator('textarea').inputValue(),'گزارش نیمه‌کامل محفوظ');
  const fillProgram=async()=>{
   for(const [index,n] of ['۱','۲'].entries()){
    const row=injection.locator('.injection-batch-line').nth(index);
    await row.locator('select').nth(0).selectOption('SYN-MOLD');
    await row.locator('select').nth(1).selectOption('ماده آزمایشی');
    await injection.getByLabel(`تاریخ شروع قطعهٔ ${n}`,{exact:true}).fill('1405/08/14');
    await injection.getByLabel(`تاریخ پایان قطعهٔ ${n}`,{exact:true}).fill('1405/08/14');
   }
  };
  await fillProgram();await injection.getByRole('button',{name:'ثبت و ارسال برای تأیید یزدان',exact:true}).click();
  await injection.getByRole('alert').waitFor();
  assert.equal(await injection.getByLabel('تعداد هدف ردیف ۲',{exact:true}).inputValue(),'456');
  await page.reload();await page.getByText('＋ برنامهٔ جدید تزریق',{exact:true}).click();
  assert.equal(await injection.getByLabel('تعداد هدف ردیف ۲',{exact:true}).inputValue(),'456');
  await page.evaluate(()=>window.__allowProductionSave=true);
  await injection.getByRole('button',{name:'ثبت و ارسال برای تأیید یزدان',exact:true}).click();
  await page.waitForFunction(()=>!Object.keys(localStorage).some(key=>key.endsWith(':injection-batch')));
  await page.reload();await page.getByText('＋ برنامهٔ جدید تزریق',{exact:true}).click();
  assert.equal(await injection.locator('.injection-batch-line').count(),1);
  assert.equal(await injection.locator('[name="weekLabel"]').inputValue(),'');
  assert.equal(await qc.getByLabel('یادداشت پارامتر آزمون نوبت 2',{exact:true}).inputValue(),'یادداشت نوبت دوم محفوظ');
  const policies=page.locator('.qc-incoming-policies');await policies.locator('summary').click();
  const openPolicy=async(name)=>policies.getByRole('row').filter({hasText:name}).getByRole('button',{name:'تعیین / اصلاح',exact:true}).click();
  await openPolicy('قطعه آزمون الف');await policies.locator('textarea').fill('دلیل نیمه‌کامل الف');
  await policies.getByRole('button',{name:'انصراف',exact:true}).click();await openPolicy('قطعه آزمون ب');
  assert.equal(await policies.locator('textarea').inputValue(),'');
  await policies.getByRole('button',{name:'انصراف',exact:true}).click();await openPolicy('قطعه آزمون الف');
  assert.equal(await policies.locator('textarea').inputValue(),'دلیل نیمه‌کامل الف');
 }finally{await browser.close();await server.close();}
});

test('IndexedDB quota fallback restores real QC rows and report text before hydration effects run',{timeout:120000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime']}),browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage();page.setDefaultTimeout(12000);
  await page.addInitScript(()=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(key.startsWith('bpa-form-draft-v1:'))throw new DOMException('Synthetic quota exceeded','QuotaExceededError');return original.call(this,key,value);};});
  await page.goto(server.url+'/tests/fixtures/form-draft-production.html');
  const qc=page.locator('[data-draft-id="qc-workspace:final"]');
  await qc.getByLabel('محصول',{exact:true}).selectOption('SYN-P1');
  await qc.getByLabel('پارامتر آزمون نوبت 1',{exact:true}).selectOption('pass');
  await qc.getByRole('button',{name:'افزودن نوبت بازرسی',exact:true}).click();
  await qc.getByLabel('یادداشت پارامتر آزمون نوبت 2',{exact:true}).fill('متن دوم در IndexedDB');
  const daily=page.locator('[data-draft-id^="daily-report:"]');await daily.locator('textarea').fill('متن گزارش در IndexedDB');
  await page.waitForFunction(async()=>{const {readDraftFiles}=await import('/app/lib/form-draft-files.mjs');const snapshot=await readDraftFiles('bpa-form-draft-v1:SYN-DRAFT-USER:qc-workspace%3Afinal:fields');return snapshot?.fields?.visits?.length===2&&JSON.stringify(snapshot?.fields?.results).includes('متن دوم در IndexedDB');});
  await page.reload();
  assert.equal(await qc.getByLabel('پارامتر آزمون نوبت 1',{exact:true}).inputValue(),'pass');
  assert.equal(await qc.getByLabel('یادداشت پارامتر آزمون نوبت 2',{exact:true}).inputValue(),'متن دوم در IndexedDB');
  assert.equal(await daily.locator('textarea').inputValue(),'متن گزارش در IndexedDB');
 }finally{await browser.close();await server.close();}
});

test('report approval and discussion restore hook-only IndexedDB drafts without native field backup',{timeout:120000},async()=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-runtime']}),browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage();page.setDefaultTimeout(12000);
  await page.goto(server.url+'/tests/fixtures/form-draft-production.html');
  await page.evaluate(async()=>{
   const {writeDraftFiles}=await import('/app/lib/form-draft-files.mjs');
   for(const [form,field,value]of [['daily-report-approval:SYN-RPT','reply','پاسخ مدیر بازیابی شود'],['daily-report-discussion:SYN-RPT','body','پاسخ گفتگو بازیابی شود']]){
    const key='bpa-form-draft-v1:SYN-DRAFT-USER:'+encodeURIComponent(form);
    await writeDraftFiles(key+':fields',{version:1,updatedAt:Date.now()+1000,fields:{[field]:value},native:{}});localStorage.removeItem(key);
   }
  });
  await page.reload();
  const approval=page.locator('[data-draft-id="daily-report-approval:SYN-RPT"] textarea'),discussion=page.locator('[data-draft-id="daily-report-discussion:SYN-RPT"] textarea');
  await page.waitForFunction(()=>document.querySelector('[data-draft-id="daily-report-approval:SYN-RPT"] textarea')?.value==='پاسخ مدیر بازیابی شود');
  assert.equal(await approval.inputValue(),'پاسخ مدیر بازیابی شود');
  assert.equal(await discussion.inputValue(),'پاسخ گفتگو بازیابی شود');
 }finally{await browser.close();await server.close();}
});
