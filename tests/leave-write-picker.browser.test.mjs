import test from 'node:test';
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||'playwright');
const origin=process.env.BPA_REPORT_PREVIEW||'http://127.0.0.1:4185';
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))throw Error('Local fixture only');
const base=origin+'/tests/fixtures/leave-write.html';

test('FIN17 leave picker limits writes to self while preserving readable team history at desktop and mobile',{timeout:90000},async()=>{
 const browser=await chromium.launch({headless:true,channel:process.env.BPA_BROWSER_CHANNEL||'msedge'});
 try{for(const width of [1440,390])for(const actor of ['employee','supervisor','unlinked']){
  const page=await browser.newPage({viewport:{width,height:1100}});await page.goto(base+'?actor='+actor);
  const form=page.locator('#payroll-leave-form'),select=form.locator('select[name=personnelId]');await select.waitFor();
  assert.deepEqual(await select.locator('option').evaluateAll(items=>items.map(item=>item.value)),actor==='unlinked'?['']:['','SELF']);
  assert.equal(await select.inputValue(),'');assert.equal(await form.locator('input[aria-label="جست‌وجوی پرسنل مرخصی"]').count(),1);
  if(actor==='supervisor'){
   const history=page.locator('.payroll-leave-history');assert.ok((await history.innerText()).includes('عضو تیم'));
   assert.equal(await history.getByRole('button',{name:/ویرایش مرخصی عضو تیم/}).count(),0);assert.equal(await history.getByRole('button',{name:/حذف مرخصی عضو تیم/}).count(),0);
  }
  if(actor==='unlinked')assert.notEqual(await form.locator('fieldset').getAttribute('disabled'),null);
  assert.equal(await page.evaluate(()=>window.__leaveWrites.length),0);await page.close();
 }}finally{await browser.close();}
});

test('FIN17 fixed all-person writers search name and Persian code without choosing first or losing pending fields',{timeout:90000},async()=>{
 const browser=await chromium.launch({headless:true,channel:process.env.BPA_BROWSER_CHANNEL||'msedge'});
 try{for(const width of [1440,390])for(const actor of ['manager','rostami']){
  const page=await browser.newPage({viewport:{width,height:1100}});await page.goto(base+'?actor='+actor);
  const form=page.locator('#payroll-leave-form'),select=form.locator('select[name=personnelId]'),search=form.getByRole('searchbox',{name:'جست‌وجوی پرسنل مرخصی'});await select.waitFor();
  assert.deepEqual(await select.locator('option').evaluateAll(items=>items.map(item=>item.value)),['','SELF','TEAM']);
  await form.locator('input[name=notes]').fill('پیش‌نویس محفوظ');await search.fill('عضو تیم');
  assert.deepEqual(await select.locator('option').evaluateAll(items=>items.map(item=>item.value)),['','TEAM']);assert.equal(await select.inputValue(),'');
  await select.selectOption('TEAM');await search.fill('۰۰۱۲۳');
  assert.equal(await select.inputValue(),'TEAM');assert.equal(await form.locator('input[name=notes]').inputValue(),'پیش‌نویس محفوظ');
  assert.ok((await select.innerText()).includes('00123 · شخص خود'));assert.equal(await select.locator('option[value=INACTIVE]').count(),0);
  const start=form.locator('input[name=leaveDate]'),end=form.locator('input[name=leaveEndDate]');
  assert.equal(await start.isEditable(),false);
  assert.equal(await end.isEditable(),false);
  const today=await start.inputValue();
  await form.getByRole('button',{name:'باز کردن تقویم از تاریخ'}).click();
  const calendar=form.getByRole('dialog',{name:'تقویم از تاریخ'});
  await calendar.getByRole('button',{name:'ماه بعد'}).click();
  await calendar.getByRole('button',{name:'۱',exact:true}).click();
  const selected=await start.inputValue();
  assert.ok(selected>today);assert.equal(await end.inputValue(),selected);
  await form.getByRole('button',{name:'ارسال درخواست مرخصی',exact:true}).click();await page.waitForFunction(()=>window.__leaveWrites.length===1);
  const payload=await page.evaluate(()=>window.__leaveWrites[0]);assert.equal(payload.personnelId,'TEAM');assert.equal(payload.notes,'پیش‌نویس محفوظ');assert.equal(await select.inputValue(),'');
  assert.equal(payload.leaveDate,selected.replace(/[۰-۹]/g,digit=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))));assert.equal(payload.leaveEndDate,payload.leaveDate);
  const history=page.locator('.payroll-leave-history');if(width===390)await history.locator('tbody tr').filter({hasText:'شخص بایگانی'}).getByRole('button',{name:'نمایش جزئیات'}).click();
  await history.getByRole('button',{name:/ویرایش مرخصی شخص بایگانی/}).click();assert.equal(await select.inputValue(),'INACTIVE');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.close();
 }}finally{await browser.close();}
});

test('FIN17 edit-only permission enables own historical edit without exposing new registration',{timeout:60000},async()=>{
 const browser=await chromium.launch({headless:true,channel:process.env.BPA_BROWSER_CHANNEL||'msedge'});
 try{const page=await browser.newPage();await page.goto(base+'?actor=editonly');const form=page.locator('#payroll-leave-form');await form.waitFor();
  assert.notEqual(await form.locator('fieldset').getAttribute('disabled'),null);assert.equal(await form.getByRole('button',{name:'ارسال درخواست مرخصی',exact:true}).count(),0);
  await page.getByRole('button',{name:/ویرایش مرخصی شخص خود/}).click();assert.equal(await form.locator('fieldset').getAttribute('disabled'),null);
  await form.locator('input[name=notes]').fill('اصلاح با مجوز قبلی');await form.getByRole('button',{name:'ذخیره ویرایش',exact:true}).click();await page.waitForFunction(()=>window.__leaveWrites.length===1);
  assert.equal((await page.evaluate(()=>window.__leaveWrites[0])).action,'update-leave');
 }finally{await browser.close();}
});
