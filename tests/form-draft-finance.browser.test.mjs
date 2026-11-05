import test from 'node:test';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import(process.env.BPA_PLAYWRIGHT_MODULE||pathToFileURL(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs')).href);
test('actual finance form retains amount/direction/native fields on server error and refresh; success clears only its own user/form draft',{timeout:180000},async()=>{
 const server=await startPushFixtureServer({stableRun:true,dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']}),browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  for(const width of [1440,390]){
   const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
   const url=server.url+'/tests/fixtures/form-draft-finance.html?user=finance-'+width;
   await page.goto(url);const form=page.getByRole('form',{name:'ثبت گردش مالی'});await form.locator('[name=description]').fill('شرح پیش‌نویس');
   await form.getByRole('radio',{name:'پرداخت',exact:true}).check();await form.getByLabel('پرداخت (ریال)',{exact:true}).fill('3500');await form.locator('[name=counterparty]').fill('طرف پیش‌نویس');await form.locator('[name=notes]').fill('یادداشت پیش‌نویس');
   await form.locator('button.primary').click();await page.getByRole('alert').filter({hasText:'خطای آزمایشی سرور'}).waitFor();await page.reload();
   await page.waitForFunction(()=>document.querySelector('[name=description]')?.value==='شرح پیش‌نویس');assert.equal(await form.getByLabel('پرداخت (ریال)',{exact:true}).inputValue(),'۳٬۵۰۰');assert.equal(await form.locator('[name=notes]').inputValue(),'یادداشت پیش‌نویس');assert.equal(await form.getByRole('radio',{name:'پرداخت',exact:true}).isChecked(),true);
   await page.goto(url+'&mode=profile');const profile=page.locator('.profile-form');await profile.locator('[name=username]').fill('independent');
   await page.goto(url.replace('user=finance-','user=other-'));await page.getByRole('form',{name:'ثبت گردش مالی'}).waitFor();assert.equal(await page.locator('[name=description]').inputValue(),'');
   await page.goto(url);await page.waitForFunction(()=>document.querySelector('[name=description]')?.value==='شرح پیش‌نویس');await page.evaluate(()=>window.__draftSuccess=true);await form.locator('button.primary').click();await page.getByText(/تغییرات ذخیره شد/).waitFor();await page.reload();await form.locator('[name=description]').waitFor();assert.equal(await form.locator('[name=description]').inputValue(),'');
   await page.goto(url+'&mode=profile');await profile.locator('[name=username][value=independent]').waitFor();assert.deepEqual(errors,[]);await page.close();
  }
 }finally{await browser.close();await server.close();}
});
test('profile controlled fields survive refresh and fresh server hydration while credentials never persist; explicit clear resets input',{timeout:180000},async()=>{
 const server=await startPushFixtureServer({stableRun:true,dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']}),browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage();await page.goto(server.url+'/tests/fixtures/form-draft-finance.html?mode=profile');const form=page.locator('.profile-form');await form.locator('[name=username]').fill('restored');await form.getByLabel('ایمیل',{exact:true}).fill('draft@example.test');
  await form.locator('[name=currentPin]').fill('never-save-current');await form.locator('[name=newPin]').fill('never-save-new');await form.locator('[name=confirmPin]').fill('never-save-new');
  await form.locator('button.primary').click();await page.getByRole('alert').filter({hasText:'خطای آزمایشی سرور'}).waitFor();const storage=await page.evaluate(()=>JSON.stringify(localStorage));assert.doesNotMatch(storage,/never-save/);
  await page.reload();await form.locator('[name=username][value=restored]').waitFor();assert.equal(await form.getByLabel('ایمیل',{exact:true}).inputValue(),'draft@example.test');assert.equal(await form.locator('[name=currentPin]').inputValue(),'');assert.equal(await form.locator('[name=newPin]').inputValue(),'');
  await form.getByRole('button',{name:'پاک کردن پیش‌نویس',exact:true}).click();assert.equal(await form.locator('[name=username]').inputValue(),'original');await page.reload();assert.equal(await form.locator('[name=username]').inputValue(),'original');
 }finally{await browser.close();await server.close();}
});
test('access edits, leave basis, bank tolerances and API connection inputs restore with fresh server authority and survive rejected saves',{timeout:180000},async()=>{
 const server=await startPushFixtureServer({stableRun:true,dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']}),browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage(),base=server.url+'/tests/fixtures/form-draft-finance.html?';
  await page.goto(base+'mode=access');const access=page.locator('.detailed-access'),record=access.getByRole('checkbox',{name:'ثبت مالی',exact:true});await access.locator('details').first().waitFor({state:'attached'});await access.locator('details').first().evaluate(element=>element.open=true);await record.waitFor();await record.check();await access.getByRole('button',{name:'ذخیره دسترسی نقش',exact:true}).click();await page.getByRole('alert').filter({hasText:'خطای آزمایشی سرور'}).waitFor();await page.reload();await access.locator('details').first().waitFor({state:'attached'});await access.locator('details').first().evaluate(element=>element.open=true);await record.waitFor();assert.equal(await record.isChecked(),true);
  await page.goto(base+'mode=access&record=role-B');await access.locator('details').first().waitFor({state:'attached'});await access.locator('details').first().evaluate(element=>element.open=true);await record.waitFor();assert.equal(await record.isChecked(),false);await page.goto(base+'mode=access');await access.locator('details').first().waitFor({state:'attached'});await access.locator('details').first().evaluate(element=>element.open=true);await record.waitFor();assert.equal(await record.isChecked(),true);await page.evaluate(()=>window.__draftSuccess=true);await access.getByRole('button',{name:'ذخیره دسترسی نقش',exact:true}).click();await page.getByText('دسترسی‌ها ذخیره شدند و از درخواست بعدی کاربر اعمال می‌شوند.',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.__draftPosts.at(-1).revision),7);
  await page.goto(base+'mode=entitlement');await page.getByRole('button',{name:'ویرایش مبنای دستی',exact:true}).click();const entitlement=page.locator('[data-draft-id="leave-entitlement:P1"]');await entitlement.getByLabel('تاریخ مبنا',{exact:true}).fill('1405/08/01');await entitlement.getByLabel('مانده افتتاحیه (دقیقه)',{exact:true}).fill('30');await entitlement.getByLabel('سهم سالانه (دقیقه)',{exact:true}).fill('540');await entitlement.getByLabel('انتقالی (دقیقه)',{exact:true}).fill('0');await entitlement.getByRole('button',{name:'ذخیره مبنای دستی',exact:true}).click();await page.getByRole('alert').filter({hasText:'خطای آزمایشی سرور'}).waitFor();await page.reload();await page.getByRole('button',{name:'ویرایش مبنای دستی',exact:true}).click();assert.equal(await entitlement.getByLabel('مانده افتتاحیه (دقیقه)',{exact:true}).inputValue(),'30');
  await page.goto(base+'mode=bank');await page.getByRole('combobox',{name:'حساب تطبیق بانکی',exact:true}).selectOption('A1');const bank=page.locator('[data-draft-id="bank-settings:A1"]');await bank.getByLabel('تلورانس تاریخ (روز تقویمی)',{exact:true}).fill('6');await bank.getByLabel('تلورانس مبلغ (ریال)',{exact:true}).fill('800');await bank.getByRole('button',{name:'ثبت تلورانس حساب',exact:true}).click();await page.getByRole('alert').filter({hasText:'خطای آزمایشی سرور'}).waitFor();await page.reload();await bank.waitFor();assert.equal(await bank.getByLabel('تلورانس تاریخ (روز تقویمی)',{exact:true}).inputValue(),'۶');assert.equal(await bank.getByLabel('تلورانس مبلغ (ریال)',{exact:true}).inputValue(),'800');
  await page.goto(base+'mode=api');const api=page.locator('[data-draft-id="settings-api-connection:new"]');await api.getByLabel('نام اتصال',{exact:true}).fill('اتصال پیش‌نویس');await api.locator('input[type=checkbox]').nth(1).check();await api.getByRole('button',{name:'ساخت کلید',exact:true}).click();await page.getByRole('alert').waitFor();await page.reload();await api.waitFor();assert.equal(await api.getByLabel('نام اتصال',{exact:true}).inputValue(),'اتصال پیش‌نویس');assert.equal(await api.locator('input[type=checkbox]').nth(1).isChecked(),true);await page.evaluate(()=>window.__draftSuccess=true);await api.getByRole('button',{name:'ساخت کلید',exact:true}).click();await page.locator('.api-secret').waitFor();assert.doesNotMatch(await page.evaluate(()=>JSON.stringify(localStorage)),/bpa_live_[a-f0-9]{48}/);await page.reload();await api.waitFor();assert.equal(await api.getByLabel('نام اتصال',{exact:true}).inputValue(),'اتصال گزارش‌گیری');
 }finally{await browser.close();await server.close();}
});
test('restored access delta uses fresh revoked export and revision, then clears the existing editor dirty state on success',{timeout:120000},async()=>{
 const server=await startPushFixtureServer({stableRun:true,dependencyEntries:['react','react-dom/client','react/jsx-runtime','xlsx-js-style','qrcode']}),browser=await chromium.launch({channel:'msedge',headless:true});
 try{
  const page=await browser.newPage(),url=server.url+'/tests/fixtures/form-draft-finance.html?mode=access&accessRow=1&user=access-delta';
  const form=page.locator('.detailed-access'),record=form.getByRole('checkbox',{name:'ثبت مالی',exact:true}),exportBox=form.getByRole('checkbox',{name:'خروجی مالی',exact:true});
  const open=async()=>{await form.locator('details').first().waitFor({state:'attached'});await form.locator('details').first().evaluate(element=>element.open=true);};
  await page.goto(url+'&export=1&revision=7');await open();assert.equal(await exportBox.isChecked(),true);await record.check();
  const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('bpa-form-draft-v1:access-delta:settings-access%3Arole%3Arole-A')));
  assert.deepEqual(stored.fields.fieldChanges,{finance:{canRecord:1}});
  await page.goto(url+'&export=0&revision=8');await open();assert.equal(await record.isChecked(),true);assert.equal(await exportBox.isChecked(),false);
  await page.evaluate(()=>window.__draftSuccess=true);const save=form.getByRole('button',{name:'ذخیره دسترسی نقش',exact:true});await save.click();await form.getByText('دسترسی‌ها ذخیره شدند و از درخواست بعدی کاربر اعمال می‌شوند.',{exact:true}).waitFor();
  const payload=await page.evaluate(()=>window.__draftPosts.at(-1));assert.equal(payload.revision,8);assert.equal(payload.rows.find(row=>row.viewId==='finance').canExport,0);assert.equal(payload.rows.find(row=>row.viewId==='finance').canRecord,1);
  assert.equal(await form.getAttribute('data-access-dirty'),'false');assert.equal(await save.isDisabled(),true);assert.equal(await form.locator('[data-draft-notice]').count(),0);
 }finally{await browser.close();await server.close();}
});
