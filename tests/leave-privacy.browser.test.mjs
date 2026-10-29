import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const pw=process.env.BPA_PLAYWRIGHT_MODULE||'playwright';
const {chromium}=await import(pw);
const base=process.env.BPA_REPORT_PREVIEW||'http://127.0.0.1:4185';
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Local fixture only');
const output='output/warehouse-qc-20261022';await mkdir(output,{recursive:true});
async function open(browser,width,query){const page=await browser.newPage({viewport:{width,height:1000}});page.setDefaultTimeout(30000);const errors=[];page.on('pageerror',error=>errors.push(error.message));await page.goto(base+'/tests/fixtures/payroll-leave.html?'+query,{waitUntil:'commit',timeout:90000});await page.locator('.payroll-page').waitFor({timeout:90000});return {page,errors};}
async function finish(page,errors,label){assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);await page.screenshot({path:`${output}/${label}.png`,fullPage:true});await page.close();}

test('leave privacy selectors and history enforce own scope, unlinked denial and both fixed managerial accounts at 1440/390',{timeout:300000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{for(const width of [1440,390])for(const actor of ['employee','unlinked','manager','rostami']){
  const {page,errors}=await open(browser,width,`leaveOnly&privacyCases&actor=${actor}`);
  const form=page.locator('#payroll-leave-form'),history=page.locator('.payroll-leave-history');await history.waitFor();
  const values=await form.locator('select[name=personnelId] option').evaluateAll(options=>options.map(o=>o.value).filter(Boolean));
  assert.deepEqual(values,actor==='employee'?['P1']:actor==='unlinked'?[]:['P1','P2','P10']);
  const text=await history.textContent();
  if(['employee','unlinked'].includes(actor)){assert.equal(text.includes('نفر دو'),false);assert.equal(text.includes('توضیح خصوصی دیگری'),false);}
  if(actor==='employee'){
   assert.equal(text.includes('نفر یک'),true);assert.equal(await form.locator('fieldset').isDisabled(),false);
   if(width===390)await history.getByRole('button',{name:'نمایش جزئیات'}).first().click();
   await history.getByRole('button',{name:'ویرایش مرخصی نفر یک 1405/07/01',exact:true}).click();
   await form.locator('input[name=notes]').fill('اصلاح فقط پرونده خود');await form.getByRole('button',{name:'ذخیره ویرایش',exact:true}).click();
   await page.waitForFunction(()=>{const text=document.querySelector('#last-payload')?.textContent;if(!text)return false;const p=JSON.parse(text);return p.action==='update-leave'&&p.personnelId==='P1';});
  }else if(actor==='unlinked'){assert.notEqual(await form.locator('fieldset').getAttribute('disabled'),null);assert.equal(await form.getByRole('button',{name:'ثبت مرخصی',exact:true}).isDisabled(),true);assert.equal(await history.getByRole('button',{name:/ویرایش مرخصی/}).count(),0);}
  else{assert.equal(text.includes('نفر یک'),true);assert.equal(text.includes('نفر دو'),true);assert.equal(text.includes('توضیح خصوصی دیگری'),true);if(width===390)await history.locator('tbody tr').filter({hasText:'نفر دو'}).getByRole('button',{name:'نمایش جزئیات'}).click();await history.getByRole('button',{name:'ویرایش مرخصی نفر دو 1405/07/01',exact:true}).click();assert.equal(await form.locator('select[name=personnelId]').inputValue(),'P2');}
  await finish(page,errors,`leave-privacy-${actor}-${width}`);
 }}finally{await browser.close();}
});

test('foreign personnel summary shows denial without false zero or baseline editor and keeps advance information at 1440/390',{timeout:300000},async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{for(const width of [1440,390])for(const actor of ['employee','manager','rostami']){
  const {page,errors}=await open(browser,width,`tab=summary&privacyCases&actor=${actor}`),summary=page.locator('.personnel-summary');await summary.waitFor();
  await summary.locator('select').selectOption('P2');await summary.getByRole('textbox',{name:'از تاریخ شمسی',exact:true}).fill('1405/07/01');await summary.getByRole('textbox',{name:'تا تاریخ شمسی',exact:true}).fill('1405/07/30');await summary.getByRole('button',{name:'نمایش گزارش',exact:true}).click();
  await summary.getByRole('heading',{name:/نفر دو —/}).waitFor();
  if(actor==='employee'){
   assert.equal(await summary.getByText('به اطلاعات مرخصی این پرسنل دسترسی ندارید.',{exact:true}).count(),1);
   assert.equal(await summary.locator('.success-message').count(),0);assert.equal(await summary.locator('input[name=usedDays]').count(),0);
   assert.equal(await summary.locator('th').filter({hasText:'مصرف مبنا'}).count(),0);assert.equal(await summary.locator('td[data-label="مبلغ (ریال)"]').filter({hasText:'۱۲۳٬۴۵۶'}).isVisible(),true);
  }else{assert.equal(await summary.locator('.success-message').count(),1);assert.equal(await summary.locator('input[name=usedDays]').count(),1);assert.equal((await summary.innerText()).includes('دسترسی ندارید'),false);}
  await finish(page,errors,`leave-summary-${actor}-${width}`);
 }}finally{await browser.close();}
});
