import test from 'node:test';import assert from 'node:assert/strict';
import {startPushFixtureServer} from './fixtures/push-vite-server.mjs';
const {chromium}=await import('file:///C:/Users/milad/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
test('BASE14 matrix has seven operations, unavailable actions, approval explanation and sensitive output warning',{timeout:120000},async t=>{
 const server=await startPushFixtureServer({dependencyEntries:['react','react-dom/client','react/jsx-dev-runtime','xlsx-js-style','qrcode']});t.after(()=>server.close());
 const browser=await chromium.launch({headless:true,channel:'msedge'});t.after(()=>browser.close());
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:950}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(server.url+'/tests/fixtures/base14-access.html',{waitUntil:'networkidle'});
  await page.locator('summary').filter({hasText:'عمومی'}).click();
  for(const name of ['مشاهده','ثبت','ویرایش','تأیید','حذف','خروجی','چاپ'])assert.equal(await page.getByRole('columnheader',{name,exact:true}).count(),1);
  assert.equal(await page.getByRole('checkbox',{name:'حذف داشبورد',exact:true}).isDisabled(),true);
  assert.match(await page.locator('[data-access-scope="backup"] b').getAttribute('title'),/بازیابی/);
  const dialog=page.waitForEvent('dialog');const click=page.getByRole('checkbox',{name:'خروجی حقوق',exact:true}).click();
  const warning=await dialog;assert.match(warning.message(),/حساس/);await warning.accept();await click;
  await page.getByRole('button',{name:'ذخیره دسترسی نقش',exact:true}).click();
  await page.getByText('دسترسی‌ها ذخیره شدند',{exact:false}).waitFor();
  assert.equal(await page.evaluate(()=>window.base14Saves[0].rows.find(r=>r.viewId==='payroll').canExport),1);
  await page.goto(server.url+'/tests/fixtures/payroll-leave.html',{waitUntil:'networkidle'});
  assert.equal(await page.getByRole('button',{name:'خروجی Excel',exact:true,includeHidden:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'چاپ / PDF',exact:true,includeHidden:true}).count(),0);
  await page.goto(server.url+'/tests/fixtures/base14-access.html?stockOnly',{waitUntil:'networkidle'});
  const prepare=page.getByRole('button',{name:'آماده‌کردن فقط مشاهدهٔ موجودی انبار',exact:true});
  const save=page.getByRole('button',{name:'ذخیره دسترسی همین کاربر',exact:true});
  await prepare.click();
  assert.equal(await page.getByRole('checkbox',{name:'مشاهده موجودی انبار',exact:true}).isChecked(),true);
  assert.equal(await page.getByRole('checkbox',{name:'مشاهده ورود به انبار',exact:true}).isChecked(),false);
  assert.equal(await page.getByRole('checkbox',{name:'ثبت درخواست مواد تزریق',exact:true}).isChecked(),true);
  await page.getByRole('button',{name:'لغو آماده‌سازی مشاهدهٔ موجودی',exact:true}).click();
  assert.equal(await save.isDisabled(),true);
  assert.equal(await page.evaluate(()=>window.base14Saves.length),0);
  await prepare.click();await page.reload({waitUntil:'networkidle'});assert.equal(await save.isDisabled(),true);
  await prepare.click();await save.click();
  await page.getByText('دسترسی‌ها ذخیره شدند',{exact:false}).waitFor();
  const posted=await page.evaluate(()=>window.base14Saves[0]);
  assert.equal(posted.kind,'user');assert.equal(posted.revision,1);
  for(const id of ['warehouse','warehouse:stock']){
   const grant=posted.rows.find(row=>row.viewId===id);
   assert.equal(grant.canView,1);assert.ok(Object.entries(grant).every(([field,value])=>!field.startsWith('can')||field==='canView'||value===0));
  }
  assert.equal(posted.rows.find(row=>row.viewId==='warehouse:in').canView,0);
  assert.equal(posted.rows.find(row=>row.viewId==='warehouse:injection').canRecord,1);
  await page.goto(server.url+'/tests/fixtures/base14-access.html?protected=1',{waitUntil:'networkidle'});
  await page.locator('summary').filter({hasText:'مدیریت'}).click();
  assert.equal(await page.getByRole('checkbox',{name:'مشاهده مدیریت کارخانه',exact:true}).isChecked(),true);
  assert.equal(await page.getByRole('checkbox',{name:'ثبت مدیریت کارخانه',exact:true}).isDisabled(),true);
  await page.locator('summary').filter({hasText:'عمومی'}).click();
  await page.getByRole('checkbox',{name:'ویرایش حقوق',exact:true}).click();
  await page.getByRole('button',{name:'ذخیره دسترسی نقش',exact:true}).click();
  await page.getByText('دسترسی‌ها ذخیره شدند',{exact:false}).waitFor();
  assert.equal(await page.evaluate(()=>window.base14Saves[0].rows.find(r=>r.viewId==='factory-manager').canView),1);
  assert.deepEqual(errors,[]);await page.close();
 }
});
