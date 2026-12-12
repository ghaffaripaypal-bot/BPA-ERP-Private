import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {mkdir} from 'node:fs/promises';
import XLSX from 'xlsx-js-style';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
const origin=process.env.BPA_REPORT_PREVIEW||'http://127.0.0.1:4173';
const base=origin+'/tests/fixtures/management-reports.html?weighted&rates&report=performance&person=id:A';
const artifactRoot=process.env.BPA_BROWSER_ARTIFACT_ROOT||'output/rate-history';
const sheet=(workbook,name)=>XLSX.utils.sheet_to_json(workbook.Sheets[name]);
const readBook=async(page,width)=>{
  const event=page.waitForEvent('download');
  await page.getByRole('button',{name:'اکسل کل بازه',exact:true}).click();
  const file=join(artifactRoot,'rates-'+width+'.xlsx');
  await (await event).saveAs(file);
  return XLSX.readFile(file);
};
const noOverflow=async page=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));

for(const width of [1440,390])test('Dated rate preview, controls, supervisor filter and report totals '+width,{timeout:60000},async()=>{
 const browser=await chromium.launch({headless:true});
 try {
  await mkdir(artifactRoot,{recursive:true});
  const page=await browser.newPage({viewport:{width,height:990}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const summary=page.locator('.module-performance-summary');
  const panel=page.locator('.module-rate-panel');
  const image=async(locator,key)=>{
   await noOverflow(page);
   await page.evaluate(()=>document.fonts.ready);
   await locator.screenshot({path:join(artifactRoot,key+'-'+width+'.png')});
  };
  const open=async(extra='')=>{
   await page.goto(base+'&rateManager'+extra);
   await summary.waitFor();
   assert.equal(await panel.count(),1,'expected the authorized hourly rate editor');
   await panel.locator('summary').click();
   await panel.locator('[name=rateProduct]').selectOption('محصول الف');
   await panel.locator('[name=rateModule]').selectOption('مرحله مشترک');
   assert.match(await panel.innerText(),/مدیر نمونه/);
  };
  await open();
  const date=panel.locator('[name=effectiveFrom]');
  const min=panel.locator('[name=minPerHour]'),max=panel.locator('[name=maxPerHour]');
  const preview=panel.getByRole('button',{name:'پیش‌نمایش نرخ',exact:true});
  const save=panel.getByRole('button',{name:'تأیید و ثبت نرخ',exact:true});
  await min.fill('۱۱۰');
  await max.fill('۱۲۰');
  for(const dateText of ['1405/08/31','1299/09/01','1500/09/01','1405/08/01']){
   await date.fill(dateText);
   await preview.click();
   assert.ok(await panel.getByRole('alert').count(),dateText);
   assert.equal(await save.count(),0);
  }
  await date.fill('1405/09/01');
  await panel.getByRole('button',{name:'باز کردن تقویم تاریخ اجرا'}).click();
  await panel.getByRole('dialog').waitFor();
  await noOverflow(page);
  await page.keyboard.press('Escape');
  assert.equal(await panel.getByRole('dialog').count(),0);
  for(const low of ['-2','0','0.00000000001']){
   await min.fill(low);
   await preview.click();
   assert.ok(await panel.getByRole('alert').count(),low);
   assert.equal(await save.count(),0);
  }
  await min.fill('۱۱۰');
  await preview.click();
  assert.ok(await save.isVisible());
  assert.equal(await page.evaluate(()=>window.localRate),undefined);
  await max.fill('۱۰۹');
  assert.equal(await save.count(),0);
  await preview.click();
  assert.ok(await panel.getByRole('alert').count());
  await max.fill('۱۲۰');
  await preview.click();
  await image(panel,'preview');
  await save.click();
  await panel.getByText('مدیر دوم',{exact:true}).waitFor();
  const {body,key}=await page.evaluate(()=>window.localRate);
  assert.ok(key);
  assert.deepEqual(body,{action:'set-module-rate',productName:'محصول الف',moduleName:'مرحله مشترک',minPerHour:110,maxPerHour:120,effectiveFrom:'1405/09/01',expectedRevision:1});
  await image(panel,'history');
  await panel.locator('[name=rateProduct]').selectOption('محصول ب');
  await panel.locator('[name=rateModule]').selectOption('مرحله مشترک');
  assert.doesNotMatch(await panel.innerText(),/مدیر نمونه|مدیر دوم/);
  await panel.locator('summary').click();
  const book=await readBook(page,width);
  assert.deepEqual(sheet(book,'گزارش').map(r=>[r['شناسه ثبت'],r['خالص']]).sort(),[['AFTER',0],['BEFORE',-6],['PENDING','—'],['UNRATED','—']]);
  const check=async period=>{
   await summary.getByRole('button',{name:period,exact:true}).click();
   const entries=sheet(book,period);
   assert.equal(entries.length,2);
   const fields=['قابل ارزیابی','منفی','در انتظار','بدون نرخ','راندمان (درصد)'];
   for(const entry of entries){
    const values=fields.map(k=>entry[k]);
    assert.deepEqual(values,entry['دوره'].startsWith('1405/08')?[120,6,0,0,95]:[120,0,120,120,100]);
    const fa=x=>String(x).replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[d]);
    const row=summary.locator('tbody tr').filter({hasText:fa(entry['دوره'])});
    if(width<600)await row.getByRole('button',{name:'نمایش جزئیات',exact:true}).click();
    for(const [i,label] of ['قابل ارزیابی','منفی','در انتظار','بدون نرخ','راندمان'].entries()){
     const cell=row.locator('[data-label="'+label+'"]');
     assert.ok(await cell.isVisible(),label);
     assert.equal(await cell.textContent(),fa(values[i])+(i===4?'٪':''));
    }
   }
  };
  await check('ماهانه');
  await image(summary,'management');
  await check('روزانه');
  await page.goto(base+'&review&reviewReported');
  await summary.waitFor();
  assert.equal(await panel.count(),0);
  await check('ماهانه');
  await check('روزانه');
  await page.locator('[name=reviewStatus]').selectOption('no_standard');
  assert.deepEqual(await page.locator('[data-workbench-record]').evaluateAll(rows=>rows.map(r=>r.dataset.workbenchRecord)),['UNRATED']);
  assert.match(await summary.innerText(),/بدون نرخ ۱۲۰/);
  assert.equal(await page.locator('[data-workbench-record]').getByRole('button',{name:'تأیید',exact:true}).count(),0);
  await image(summary,'supervisor-filter');
  await image(page.locator('.report-review-filters'),'status');
  await open('&stale');
  await date.fill('1405/09/01');
  await min.fill('۰٫۰۰۰۰۰۰۰۰۰۱');
  await max.fill('۱۲۰٫۱۲۵');
  await preview.click();
  assert.match(await panel.locator('.rate-preview').innerText(),/۰٫۰۰۰۰۰۰۰۰۰۱ تا ۱۲۰٫۱۲۵/);
  await save.click();
  await panel.getByRole('alert').waitFor();
  assert.equal(await save.count(),0);
  assert.match(await panel.innerText(),/سابقه تغییر کرده است/);
  assert.equal(await page.evaluate(()=>window.reportCalls.filter(url=>url.includes('rateHistory')&&url.includes('productName')).length),2);
  await page.goto(base.split('?')[0]+'?review&reviewReported&unknownTime');
  await page.locator('[name=reviewStatus]').selectOption('no_standard');
  assert.equal(await panel.count(),0);
  assert.deepEqual(await page.locator('[data-workbench-record]').evaluateAll(rows=>rows.map(r=>r.dataset.workbenchRecord)),['REVIEW-OPEN']);
  assert.match(await summary.innerText(),/بدون نرخ نامشخص/);
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});

for(const width of [1440,390])test('Module form selects the rate by work date '+width,{timeout:40000},async()=>{
 const browser=await chromium.launch({headless:true});
 try {
  const page=await browser.newPage({viewport:{width,height:990}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const moduleName='ربات پوشر';
  let month;
  await page.route('**/api/**',route=>{
   const url=new URL(route.request().url());
   if(url.searchParams.has('optionsFor'))return route.fulfill({json:{
    active:true,routes:[{label:moduleName,title:moduleName,group:'main',parts:[],observationOnly:true}],
    rateHistory:[{moduleName,effectiveFrom:month+'01',minPerHour:120,maxPerHour:130},
      {moduleName,effectiveFrom:month+'02',minPerHour:110,maxPerHour:120}],
   }});
   return route.fulfill({json:{personnel:[],shifts:[],definitions:[],records:[],items:[],products:[],warehouses:[],events:[],policy:{}}});
  });
  await page.goto(origin+'/tests/fixtures/assembly-module-form.html?actor=azizi');
  const form=page.locator('.module-form');
  const date=form.locator('input[name=workDate]');
  month=(await date.inputValue()).slice(0,8).replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
  await form.getByLabel('محصول',{exact:true}).selectOption('استپلر 60P');
  await form.locator('select[name=moduleName]').selectOption(moduleName);
  const assessment=form.locator('.balance-check').filter({hasText:'ارزیابی عملکرد با ساعت مفید'});
  for(const [day,rate] of [['۱','۱۲۰ تا ۱۳۰'],['۲','۱۱۰ تا ۱۲۰'],['۱','۱۲۰ تا ۱۳۰']]){
   await date.click();
   await form.locator('.calendar-days').getByRole('button',{name:day,exact:true}).click();
   assert.ok((await assessment.innerText()).includes(rate),'expected work date band '+rate);
  }
  await noOverflow(page);
  await assessment.screenshot({path:join(artifactRoot,'module-form-'+width+'.png')});
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
